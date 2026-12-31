import asyncio
import json
import os
import shutil
import tempfile
import time
import unittest
from unittest import mock

from aiohttp import web

import matter_nudge as mn


def available(nid):
    return {"node_id": nid, "available": True}


def unavailable(nid):
    return {"node_id": nid, "available": False}


class FakeServer:
    """A Matter-Server-like WebSocket: sends server info, an unrelated event
    with a non-matching message_id, then replies to each request."""

    def __init__(self, nodes, ping_results=None, errors=None, unrelated=True,
                 silent=()):
        self.nodes = nodes
        self.ping_results = ping_results or {}
        self.errors = errors or {}
        self.unrelated = unrelated
        self.silent = silent
        self.received = []
        self._app = web.Application()
        self._app.router.add_get("/ws", self._handler)
        self._runner = None
        self.url = None

    async def start(self):
        self._runner = web.AppRunner(self._app)
        await self._runner.setup()
        self._site = web.TCPSite(self._runner, "127.0.0.1", 0)
        await self._site.start()
        port = self._site._server.sockets[0].getsockname()[1]
        self.url = f"ws://127.0.0.1:{port}/ws"

    async def stop(self):
        if self._runner is not None:
            await self._runner.cleanup()

    async def _handler(self, request):
        ws = web.WebSocketResponse(max_msg_size=0)
        await ws.prepare(request)
        await ws.send_json({"server": "fake", "message_id": None})
        async for msg in ws:
            if msg.type != web.WSMsgType.TEXT:
                break
            try:
                req = json.loads(msg.data)
            except ValueError:
                continue
            self.received.append(req)
            command = req.get("command")
            message_id = req.get("message_id")
            if self.unrelated:
                await ws.send_json({"event": "unrelated", "message_id": "ignore-me", "data": {}})
            if command == "get_nodes":
                await ws.send_json({"message_id": message_id, "result": self.nodes})
            elif command == "ping_node":
                nid = str((req.get("args") or {}).get("node_id"))
                if nid in self.silent:
                    continue
                if nid in self.errors:
                    await ws.send_json({
                        "message_id": message_id,
                        "error_code": self.errors[nid],
                        "details": "injected error",
                    })
                else:
                    result = self.ping_results.get(nid, {"10.0.0.1": True})
                    await ws.send_json({"message_id": message_id, "result": result})
            else:
                await ws.send_json({
                    "message_id": message_id,
                    "error_code": -32601,
                    "details": f"unsupported: {command}",
                })
        return ws


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.dir = os.path.join(self.tmp, "matter_nudge")
        os.makedirs(self.dir, exist_ok=True)
        self.addCleanup(shutil.rmtree, self.tmp, True)

    def run_async(self, coro):
        return asyncio.run(coro)

    def run_run(self, url, directory, dry=False):
        return self.run_async(mn._run(url, directory, dry))

    def read_log(self):
        path = os.path.join(self.dir, "nudge.log")
        if not os.path.exists(path):
            return []
        with open(path, encoding="utf-8") as fh:
            return [json.loads(line) for line in fh if line.strip()]

    def read_state(self):
        path = os.path.join(self.dir, "state.json")
        if not os.path.exists(path):
            return None
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)

    def write_state(self, state):
        with open(os.path.join(self.dir, "state.json"), "w", encoding="utf-8") as fh:
            json.dump(state, fh)

    def pings(self, server):
        return [r for r in server.received if r.get("command") == "ping_node"]


class TestDecisionFunctions(Base):
    def test_names(self):
        self.assertEqual(mn.node_name(6), "MB Big")
        self.assertEqual(mn.node_name(999), "node 999")

    def test_outage_due_threshold(self):
        now = 1000.0
        # too young
        self.assertFalse(mn.outage_due({"offline_since": now - 30, "last_nudge": None}, now))
        # old enough, never nudged
        self.assertTrue(mn.outage_due({"offline_since": now - 61, "last_nudge": None}, now))

    def test_five_minute_wait(self):
        now = 1000.0
        base = {"offline_since": now - 1000, "unanswered": 0}
        self.assertFalse(mn.outage_due({**base, "last_nudge": now - 299}, now))
        self.assertTrue(mn.outage_due({**base, "last_nudge": now - 300}, now))

    def test_thirty_minutes_after_six_unanswered(self):
        now = 1000.0
        base = {"offline_since": now - 100000, "last_nudge": now}
        # not yet at the limit -> normal interval
        self.assertFalse(mn.outage_due({**base, "unanswered": 5}, now))
        # at the limit -> long interval
        six = {**base, "unanswered": 6, "last_nudge": now - 299}
        self.assertFalse(mn.outage_due(six, now))
        six2 = {**base, "unanswered": 6, "last_nudge": now - 1801}
        self.assertTrue(mn.outage_due(six2, now))

    def test_select_order_and_limit(self):
        now = 1000.0
        state = {"outages": {
            "1": {"offline_since": now - 100, "last_nudge": None},
            "2": {"offline_since": now - 100, "last_nudge": None},
            "3": {"offline_since": now - 100, "last_nudge": None},
        }}
        # never nudged -> all first; only two taken
        self.assertEqual(mn.select_nudge_targets(state, [], now), [1, 2])

    def test_longest_since_last_nudge_first(self):
        now = 1000.0
        state = {"outages": {
            "5": {"offline_since": now - 100, "last_nudge": now - 350},
            "7": {"offline_since": now - 100, "last_nudge": now - 500},
        }}
        # node 7 waited longer since its last nudge
        self.assertEqual(mn.select_nudge_targets(state, [], now), [7, 5])

    def test_eight_missing_blocks_pings(self):
        now = 1000.0
        nodes = [unavailable(i) for i in range(8)]
        state = {"outages": {"1": {"offline_since": now - 100, "last_nudge": None}}}
        self.assertEqual(mn.select_nudge_targets(state, nodes, now), [])

    def test_missing_count(self):
        nodes = [available(1), unavailable(2), unavailable(3)]
        self.assertEqual(mn.missing_count(nodes), 2)


class TestRunBehaviours(Base):
    def test_nothing_missing_leaves_no_log(self):
        srv = FakeServer([available(1), available(2)])

        async def go():
            await srv.start()
            try:
                await mn._run(srv.url, self.dir, False)
            finally:
                await srv.stop()

        self.run_async(go())
        self.assertFalse(os.path.exists(os.path.join(self.dir, "nudge.log")))

    def test_new_outage_not_pinged_first_run(self):
        srv = FakeServer([unavailable(6)])

        async def go():
            await srv.start()
            try:
                await mn._run(srv.url, self.dir, False)
            finally:
                await srv.stop()

        self.run_async(go())
        # outage started but no ping in this run
        self.assertEqual(self.pings(srv), [])
        state = self.read_state()
        self.assertIn("6", state["outages"])
        self.assertEqual(state["outages"]["6"]["nudges"], 0)

    def test_ping_after_sixty_seconds(self):
        # outage older than the threshold, never nudged -> due -> ping
        old = time.time() - 120
        self.write_state({"outages": {"6": {
            "offline_since": old, "nudges": 0, "last_nudge": None,
            "unanswered": 0, "answered": False}}})
        srv = FakeServer([unavailable(6)], ping_results={"6": {"10.0.0.1": True}})

        async def go():
            await srv.start()
            try:
                await mn._run(srv.url, self.dir, False)
            finally:
                await srv.stop()

        self.run_async(go())
        pings = self.pings(srv)
        self.assertEqual(len(pings), 1)
        self.assertEqual(pings[0]["args"], {"node_id": 6, "attempts": 1})
        logged = [e for e in self.read_log() if e["event"] == "nudged"]
        self.assertTrue(logged[0]["answered"])

    def test_five_minute_wait_blocks(self):
        # last nudge only 4 minutes ago -> not due
        recent = time.time() - 240
        self.write_state({"outages": {"6": {
            "offline_since": recent - 1000, "nudges": 1, "last_nudge": recent,
            "unanswered": 1, "answered": False}}})
        srv = FakeServer([unavailable(6)])

        async def go():
            await srv.start()
            try:
                await mn._run(srv.url, self.dir, False)
            finally:
                await srv.stop()

        self.run_async(go())
        self.assertEqual(self.pings(srv), [])

    def test_thirty_minutes_after_six_unanswered(self):
        now = time.time()
        # six unanswered nudges, last one 4 minutes ago -> long interval not yet met
        self.write_state({"outages": {"6": {
            "offline_since": now - 100000, "nudges": 6, "last_nudge": now - 240,
            "unanswered": 6, "answered": False}}})
        srv = FakeServer([unavailable(6)])

        async def go():
            await srv.start()
            try:
                await mn._run(srv.url, self.dir, False)
            finally:
                await srv.stop()

        self.run_async(go())
        # 4 min < 30 min -> no ping
        self.assertEqual(self.pings(srv), [])

    def test_at_most_two_pings_and_order(self):
        now = time.time()
        # three due nodes; only two should be pinged, longest-waited first
        self.write_state({"outages": {
            "7": {"offline_since": now - 1000, "last_nudge": now - 1000, "nudges": 1, "unanswered": 0},
            "5": {"offline_since": now - 1000, "last_nudge": now - 10, "nudges": 1, "unanswered": 0},
            "8": {"offline_since": now - 1000, "last_nudge": None, "nudges": 0, "unanswered": 0},
        }})
        srv = FakeServer([unavailable(5), unavailable(7), unavailable(8)])

        async def go():
            await srv.start()
            try:
                await mn._run(srv.url, self.dir, False)
            finally:
                await srv.stop()

        self.run_async(go())
        pings = self.pings(srv)
        self.assertEqual(len(pings), 2)
        # never-nudged (8) first, then longest since last nudge (7)
        self.assertEqual([p["args"]["node_id"] for p in pings], [8, 7])

    def test_eight_missing_sends_no_ping(self):
        nodes = [unavailable(i) for i in range(1, 9)]
        srv = FakeServer(nodes)

        async def go():
            await srv.start()
            try:
                await mn._run(srv.url, self.dir, False)
            finally:
                await srv.stop()

        self.run_async(go())
        self.assertEqual(self.pings(srv), [])
        events = [e["event"] for e in self.read_log()]
        self.assertIn("many_missing", events)

    def test_returned_line_and_numbers(self):
        # node was in an outage, now available again
        self.write_state({"outages": {"6": {
            "offline_since": time.time() - 500, "nudges": 3,
            "last_nudge": time.time() - 100, "unanswered": 2, "answered": True}}})
        srv = FakeServer([available(6)])

        async def go():
            await srv.start()
            try:
                await mn._run(srv.url, self.dir, False)
            finally:
                await srv.stop()

        self.run_async(go())
        events = [e for e in self.read_log() if e["event"] == "returned"]
        self.assertEqual(len(events), 1)
        e = events[0]
        self.assertEqual(e["node_id"], 6)
        self.assertEqual(e["name"], "MB Big")
        self.assertEqual(e["nudges"], 3)
        self.assertTrue(e["answered"])
        # outage removed from state
        self.assertNotIn("6", self.read_state()["outages"])

    def test_removed_node_gone(self):
        self.write_state({"outages": {"6": {
            "offline_since": time.time() - 500, "nudges": 1,
            "last_nudge": time.time() - 100, "unanswered": 1, "answered": False}}})
        # node 6 no longer reported by get_nodes
        srv = FakeServer([available(1)])

        async def go():
            await srv.start()
            try:
                await mn._run(srv.url, self.dir, False)
            finally:
                await srv.stop()

        self.run_async(go())
        events = [e for e in self.read_log() if e["event"] == "gone"]
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]["node_id"], 6)
        self.assertNotIn("6", self.read_state()["outages"])

    def test_damaged_state_file(self):
        with open(os.path.join(self.dir, "state.json"), "w") as fh:
            fh.write("{not json")
        srv = FakeServer([available(1)])

        async def go():
            await srv.start()
            try:
                await mn._run(srv.url, self.dir, False)
            finally:
                await srv.stop()

        self.run_async(go())
        # damaged state counts as empty; run still succeeds
        self.assertEqual(self.read_state()["outages"], {})

    def test_empty_ping_result(self):
        self.write_state({"outages": {"6": {
            "offline_since": time.time() - 500, "nudges": 0, "last_nudge": None,
            "unanswered": 0, "answered": False}}})
        srv = FakeServer([unavailable(6)], ping_results={"6": {}})

        async def go():
            await srv.start()
            try:
                await mn._run(srv.url, self.dir, False)
            finally:
                await srv.stop()

        self.run_async(go())
        logged = [e for e in self.read_log() if e["event"] == "nudged"]
        self.assertFalse(logged[0]["answered"])
        # unanswered incremented
        self.assertEqual(self.read_state()["outages"]["6"]["unanswered"], 1)

    def test_error_reply(self):
        self.write_state({"outages": {"6": {
            "offline_since": time.time() - 500, "nudges": 0, "last_nudge": None,
            "unanswered": 0, "answered": False}}})
        srv = FakeServer([unavailable(6)], errors={"6": -32603})

        async def go():
            await srv.start()
            try:
                await mn._run(srv.url, self.dir, False)
            finally:
                await srv.stop()

        self.run_async(go())
        # error reply -> not answered, run still exits 0
        logged = [e for e in self.read_log() if e["event"] == "nudged"]
        self.assertFalse(logged[0]["answered"])

    def test_server_unreachable_exit_1(self):
        self.write_state({"outages": {"6": {
            "offline_since": time.time() - 500, "nudges": 0, "last_nudge": None,
            "unanswered": 0, "answered": False}}})
        rc = mn.main(["--url", "ws://127.0.0.1:1/ws", "--dir", self.dir])
        self.assertEqual(rc, 1)
        # state unchanged
        self.assertEqual(self.read_state()["outages"]["6"]["nudges"], 0)

    def test_dry_run_sends_no_ping_and_writes_nothing(self):
        self.write_state({"outages": {"6": {
            "offline_since": time.time() - 500, "nudges": 0, "last_nudge": None,
            "unanswered": 0, "answered": False}}})
        srv = FakeServer([unavailable(6)])

        async def go():
            await srv.start()
            try:
                await mn._run(srv.url, self.dir, True)
            finally:
                await srv.stop()

        self.run_async(go())
        self.assertEqual(self.pings(srv), [])
        # no log or state written by a dry run
        self.assertFalse(os.path.exists(os.path.join(self.dir, "nudge.log")))
        # state file untouched
        self.assertEqual(self.read_state()["outages"]["6"]["nudges"], 0)

    def test_disallowed_command_raises(self):
        sent = []

        class Socket:
            async def send_json(self, data):
                sent.append(data)

        conn = mn.MatterConnection("ws://example.invalid/ws")
        conn._ws = Socket()
        with self.assertRaises(ValueError):
            self.run_async(conn.request("remove_node", {}, 1.0))
        self.assertEqual(sent, [])

    def test_ping_without_reply_is_counted_and_not_repeated(self):
        self.write_state({"outages": {"6": {
            "offline_since": time.time() - 500, "nudges": 0, "last_nudge": None,
            "unanswered": 0, "answered": False}}})
        srv = FakeServer([unavailable(6)], silent={"6"})

        async def go():
            await srv.start()
            try:
                with mock.patch.object(mn, "REQUEST_TIMEOUT", 0.3):
                    await mn._run(srv.url, self.dir, False)
                    await mn._run(srv.url, self.dir, False)
            finally:
                await srv.stop()

        self.run_async(go())
        self.assertEqual(len(self.pings(srv)), 1)
        outage = self.read_state()["outages"]["6"]
        self.assertEqual((outage["nudges"], outage["unanswered"]), (1, 1))
        self.assertIn("time", self.read_log()[0])

    def test_whole_run_is_bounded_and_keeps_the_try(self):
        self.write_state({"outages": {"6": {
            "offline_since": time.time() - 500, "nudges": 0, "last_nudge": None,
            "unanswered": 0, "answered": False}}})
        srv = FakeServer([unavailable(6)], silent={"6"})

        async def go():
            await srv.start()
            try:
                with mock.patch.object(mn, "RUN_TIMEOUT", 0.5), mock.patch.object(mn, "MIN_REMAINING", 0):
                    with self.assertRaises(TimeoutError):
                        await mn._bounded_run(srv.url, self.dir, False)
            finally:
                await srv.stop()

        self.run_async(go())
        self.assertEqual(self.read_state()["outages"]["6"]["nudges"], 1)

    def test_empty_node_list_is_an_error_and_keeps_the_state(self):
        self.write_state({"outages": {"6": {
            "offline_since": time.time() - 500, "nudges": 2, "last_nudge": None,
            "unanswered": 0, "answered": False}}})
        srv = FakeServer([])

        async def go():
            await srv.start()
            try:
                with self.assertRaises(RuntimeError):
                    await mn._run(srv.url, self.dir, False)
            finally:
                await srv.stop()

        self.run_async(go())
        self.assertEqual(self.read_state()["outages"]["6"]["nudges"], 2)

    def test_second_run_while_locked_exits_0(self):
        # hold the lock, then a second run must exit 0 quietly
        lock_path = os.path.join(self.dir, "lock")
        with open(lock_path, "w") as fh:
            import fcntl
            fcntl.flock(fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            srv = FakeServer([available(1)])

            async def go():
                await srv.start()
                try:
                    return await mn._run(srv.url, self.dir, False)
                finally:
                    await srv.stop()

            rc = self.run_async(go())
        self.assertEqual(rc, 0)


if __name__ == "__main__":
    unittest.main()
