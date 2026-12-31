#!/usr/bin/env python3
"""Nudge Matter nodes that dropped off the network so they come back sooner.

One short pass per invocation: read node state, log returns/missing/gone,
ping a couple of overdue nodes, persist state, print a summary and exit.
Only ``get_nodes`` and ``ping_node`` are ever sent.
"""
from __future__ import annotations

import argparse
import asyncio
import fcntl
import json
import os
import sys
import time
from datetime import datetime

import aiohttp

DEFAULT_URL = "ws://core-matter-server:5580/ws"
DEFAULT_DIR = "/config/matter_nudge"
STATE_FILE = "state.json"
LOG_FILE = "nudge.log"
LOCK_FILE = "lock"

ALLOWED_COMMANDS = frozenset({"get_nodes", "ping_node"})

RUN_TIMEOUT = 50.0
REQUEST_TIMEOUT = 20.0
OUTAGE_THRESHOLD = 60.0
NUDGE_INTERVAL = 300.0
MAX_UNANSWERED = 6
LONG_INTERVAL = 1800.0
MIN_REMAINING = 22.0
MAX_PINGS_PER_RUN = 2
MANY_MISSING = 8
LOG_MAX_BYTES = 500 * 1024

NAMES = {
    1: "UFH Family Room",
    2: "UFH Kitchen",
    3: "UFH Living Room",
    5: "Master Bath",
    6: "MB Big",
    7: "MB Small",
    8: "Second Bath",
    9: "Second Bedroom",
    10: "Office",
    11: "Garage radiator",
    12: "Guest",
    13: "Garden weather station",
    14: "Garage door sensor",
    15: "Laundry",
    16: "Bottom Stairs",
}


def node_name(node_id) -> str:
    try:
        return NAMES[int(node_id)]
    except (KeyError, TypeError, ValueError):
        return f"node {node_id}"


def _num(value, default):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return default
    return value


def _clamp(t, now):
    if t is None:
        return None
    return t if t <= now else now


def _iso(now):
    return datetime.fromtimestamp(now).astimezone().isoformat()


def new_state():
    return {"outages": {}, "many_missing": False}


def _coerce_state(data):
    if not isinstance(data, dict):
        data = {}
    outages = {}
    raw = data.get("outages")
    if isinstance(raw, dict):
        for key, val in raw.items():
            if not isinstance(val, dict):
                continue
            outages[str(key)] = {
                "offline_since": _num(val.get("offline_since"), None),
                "nudges": int(_num(val.get("nudges"), 0)),
                "last_nudge": _num(val.get("last_nudge"), None),
                "unanswered": int(_num(val.get("unanswered"), 0)),
                "answered": bool(val.get("answered", False)),
            }
    return {"outages": outages, "many_missing": bool(data.get("many_missing", False))}


def load_state(directory):
    try:
        with open(os.path.join(directory, STATE_FILE), encoding="utf-8") as fh:
            return _coerce_state(json.load(fh))
    except (OSError, ValueError):
        return new_state()


def save_state(directory, state):
    os.makedirs(directory, exist_ok=True)
    tmp = os.path.join(directory, STATE_FILE + ".tmp")
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(state, fh)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, os.path.join(directory, STATE_FILE))


def is_available(node):
    return bool(node.get("available")) if isinstance(node, dict) else False


def missing_count(nodes):
    if not isinstance(nodes, list):
        return 0
    return sum(1 for n in nodes if not is_available(n))


def _wait_interval(outage):
    if int(_num(outage.get("unanswered"), 0)) >= MAX_UNANSWERED:
        return LONG_INTERVAL
    return NUDGE_INTERVAL


def outage_due(outage, now):
    if not isinstance(outage, dict):
        return False
    offline_since = _clamp(_num(outage.get("offline_since"), None), now)
    if offline_since is None:
        offline_since = now
    if now - offline_since < OUTAGE_THRESHOLD:
        return False
    last_nudge = _clamp(_num(outage.get("last_nudge"), None), now)
    if last_nudge is None:
        return True
    return now - last_nudge >= _wait_interval(outage)


def _priority_key(item, now):
    _nid, outage = item
    last = _clamp(_num(outage.get("last_nudge"), None), now)
    since = float("inf") if last is None else now - last
    return (-since, _nid)


def due_node_ids(state, nodes, now):
    outages = state.get("outages", {}) if isinstance(state, dict) else {}
    due = []
    for key, outage in outages.items():
        if outage_due(outage, now):
            try:
                nid = int(key)
            except (TypeError, ValueError):
                continue
            due.append((nid, outage))
    due.sort(key=lambda it: _priority_key(it, now))
    return [nid for nid, _ in due]


def select_nudge_targets(state, nodes, now):
    if missing_count(nodes) >= MANY_MISSING:
        return []
    return due_node_ids(state, nodes, now)[:MAX_PINGS_PER_RUN]


def _rotate_if_needed(directory):
    path = os.path.join(directory, LOG_FILE)
    try:
        if os.path.getsize(path) < LOG_MAX_BYTES:
            return
    except OSError:
        return
    try:
        os.replace(path, os.path.join(directory, LOG_FILE + ".1"))
    except OSError:
        pass


def _append_log(directory, entry):
    _rotate_if_needed(directory)
    with open(os.path.join(directory, LOG_FILE), "a", encoding="utf-8") as fh:
        fh.write(json.dumps({"time": _iso(time.time()), **entry}) + "\n")


def _message_text(msg):
    if isinstance(msg, (bytes, bytearray, memoryview)):
        return bytes(msg).decode("utf-8", "replace")
    if isinstance(msg, str):
        return msg
    data = getattr(msg, "data", None)
    if isinstance(data, (bytes, bytearray, memoryview)):
        return bytes(data).decode("utf-8", "replace")
    if isinstance(data, str):
        return data
    return None


class MatterConnection:
    def __init__(self, url):
        self.url = url
        self._session = None
        self._ws = None
        self._counter = 0

    async def __aenter__(self):
        self._session = aiohttp.ClientSession()
        try:
            self._ws = await self._session.ws_connect(self.url, max_msg_size=0)
        except BaseException:
            await self._session.close()
            raise
        return self

    async def __aexit__(self, *exc):
        try:
            if self._ws is not None:
                await self._ws.close()
        finally:
            if self._session is not None:
                await self._session.close()

    async def _await_reply(self, message_id, timeout):
        async with asyncio.timeout(timeout):
            async for msg in self._ws:
                text = _message_text(msg)
                if not text:
                    continue
                try:
                    data = json.loads(text)
                except ValueError:
                    continue
                if isinstance(data, dict) and data.get("message_id") == message_id:
                    return data
        raise RuntimeError(f"no reply with message_id={message_id!r}")

    async def request(self, command, args, timeout):
        if command not in ALLOWED_COMMANDS:
            raise ValueError(f"command not allowed: {command!r}")
        self._counter += 1
        message_id = str(self._counter)
        await self._ws.send_json(
            {"message_id": message_id, "command": command, "args": args}
        )
        return await self._await_reply(message_id, timeout)


def _event(event, node_id, **fields):
    return {"event": event, "node_id": node_id, "name": node_name(node_id), **fields}


def _elapsed(t, now):
    t = _clamp(t, now)
    if t is None:
        return 0.0
    return round(max(0.0, now - t), 1)


def _since_nudge(outage, now):
    """Seconds since the last nudge, or None when there was none."""
    if outage.get("last_nudge") is None:
        return None
    return _elapsed(outage["last_nudge"], now)


async def _get_nodes(conn):
    reply = await conn.request("get_nodes", {}, REQUEST_TIMEOUT)
    if not isinstance(reply, dict) or "error_code" in reply:
        raise RuntimeError("get_nodes failed")
    nodes = reply.get("result")
    if not isinstance(nodes, list) or not nodes:
        # An empty list means the server is still starting, not that every node was removed.
        raise RuntimeError("get_nodes returned no nodes")
    return nodes


def _ping_answered(result):
    if not isinstance(result, dict):
        return False
    return any(bool(v) for v in result.values())


async def _bounded_run(url, directory, dry):
    async with asyncio.timeout(RUN_TIMEOUT):
        return await _run(url, directory, dry)


async def _run(url, directory, dry):
    started = time.monotonic()

    def remaining():
        return RUN_TIMEOUT - (time.monotonic() - started)

    lock_fd = None
    if not dry:
        os.makedirs(directory, exist_ok=True)
        try:
            lock_fd = open(os.path.join(directory, LOCK_FILE), "w")
            fcntl.flock(lock_fd.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            if lock_fd is not None:
                lock_fd.close()
            return 0
    try:
        state = load_state(directory)
        now = time.time()
        names = {"missing": [], "nudged": [], "returned": []}

        async with MatterConnection(url) as conn:
            nodes = await _get_nodes(conn)
            index = {}
            for node in nodes:
                if isinstance(node, dict):
                    nid = _num(node.get("node_id"), None)
                    if nid is not None:
                        index[int(nid)] = node

            events = []

            for key in list(state["outages"].keys()):
                outage = state["outages"][key]
                try:
                    nid = int(key)
                except (TypeError, ValueError):
                    del state["outages"][key]
                    continue
                node = index.get(nid)
                if node is not None and is_available(node):
                    events.append(_event(
                        "returned", nid,
                        outage_length=_elapsed(outage.get("offline_since"), now),
                        nudges=outage.get("nudges", 0),
                        since_last_nudge=_since_nudge(outage, now),
                        answered=bool(outage.get("answered", False)),
                    ))
                    names["returned"].append(node_name(nid))
                    del state["outages"][key]
                elif node is None:
                    events.append(_event(
                        "gone", nid,
                        outage_length=_elapsed(outage.get("offline_since"), now),
                        nudges=outage.get("nudges", 0),
                        since_last_nudge=_since_nudge(outage, now),
                        unanswered=outage.get("unanswered", 0),
                    ))
                    del state["outages"][key]

            for nid, node in index.items():
                if not is_available(node) and str(nid) not in state["outages"]:
                    state["outages"][str(nid)] = {
                        "offline_since": now,
                        "nudges": 0,
                        "last_nudge": None,
                        "unanswered": 0,
                        "answered": False,
                    }
                    events.append(_event("missing", nid))
                if not is_available(node):
                    names["missing"].append(node_name(nid))

            count = missing_count(nodes)
            current = count >= MANY_MISSING
            previous = bool(state.get("many_missing", False))
            if current and not previous:
                events.append(_event("many_missing", None, missing=count, threshold=MANY_MISSING))
            state["many_missing"] = current

            for entry in events:
                if dry:
                    print(json.dumps(entry))
                else:
                    _append_log(directory, entry)

            if not dry:
                save_state(directory, state)

            for nid in select_nudge_targets(state, nodes, now):
                if remaining() < MIN_REMAINING:
                    break
                if dry:
                    print(json.dumps({"would_nudge": node_name(nid)}))
                    names["nudged"].append(node_name(nid))
                    continue
                # Count the try before sending it, so a lost reply or a timeout can't cause a ping every run.
                outage = state["outages"][str(nid)]
                outage["nudges"] += 1
                outage["last_nudge"] = time.time()
                outage["unanswered"] += 1
                save_state(directory, state)
                try:
                    reply = await conn.request(
                        "ping_node", {"node_id": nid, "attempts": 1}, REQUEST_TIMEOUT
                    )
                    answered = _ping_answered(reply.get("result"))
                except TimeoutError:
                    answered = False
                if answered:
                    outage["unanswered"] = 0
                    outage["answered"] = True
                _append_log(directory, _event("nudged", nid, answered=answered))
                save_state(directory, state)
                names["nudged"].append(node_name(nid))

        print(json.dumps(names))
        return 0
    finally:
        if lock_fd is not None:
            try:
                fcntl.flock(lock_fd.fileno(), fcntl.LOCK_UN)
                lock_fd.close()
            except OSError:
                pass


def main(argv=None):
    parser = argparse.ArgumentParser(description="Nudge missing Matter nodes.")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--url", default=DEFAULT_URL)
    parser.add_argument("--dir", default=DEFAULT_DIR)
    args = parser.parse_args(argv)
    try:
        rc = asyncio.run(_bounded_run(args.url, args.dir, args.dry_run))
    except Exception as exc:
        print(f"matter_nudge: error: {type(exc).__name__}: {exc}", file=sys.stderr)
        rc = 1
    return rc


if __name__ == "__main__":
    sys.exit(main())
