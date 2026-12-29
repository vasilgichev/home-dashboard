// Tests for the dashboard, in a plain browser page: a pretend Home Assistant, and the real
// index.html in a frame that talks to it. Nothing here is used by the dashboard itself.

// In memory, so a test never touches the real login saved in this browser.
function memoryStore(seed) {
  const data = new Map(Object.entries(seed));
  return {
    getItem: (key) => (data.has(String(key)) ? data.get(String(key)) : null),
    setItem: (key, value) => { data.set(String(key), String(value)); },
    removeItem: (key) => { data.delete(String(key)); },
  };
}

/** mode: 'up', 'down' (refuses connections), 'badauth' (rejects the login), 'loadfail' (no states). */
export class FakeHA {
  constructor() {
    this.mode = 'up';
    this.attempts = 0; // sockets opened so far
    this.states = new Map();
    this.todos = [];
    this.sockets = new Set();
    this.subs = [];
    this.calls = []; // every service call but the dashboard's own log lines
    this.onCall = null; // runs for each of those, before the page gets its answer
  }

  /** Adds an entity without telling the page (before it loads). */
  entity(id, state, attributes = {}) {
    const now = new Date().toISOString();
    const entry = { entity_id: id, state, attributes, last_changed: now, last_updated: now };
    this.states.set(id, entry);
    return entry;
  }

  /** Adds or changes an entity and tells the page. */
  set(id, state, attributes = {}) {
    this.broadcast({ entity_id: id, new_state: this.entity(id, state, attributes) });
  }

  remove(id) {
    this.states.delete(id);
    this.broadcast({ entity_id: id, new_state: null });
  }

  /** What the page gets as its WebSocket. */
  socketClass() {
    const ha = this;
    return class FakeWebSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;

      constructor() {
        this.readyState = 0;
        this.onopen = null;
        this.onmessage = null;
        this.onclose = null;
        this.onerror = null;
        ha.attempts += 1;
        ha.sockets.add(this);
        // Like a real socket, it opens or fails a moment later.
        setTimeout(() => {
          if (this.readyState === 3) return; // the page already gave up on it
          if (ha.mode === 'down') { ha.drop(this); return; }
          this.readyState = 1;
          this.onopen?.({});
          ha.deliver(this, { type: 'auth_required' });
        }, 0);
      }

      send(text) {
        if (this.readyState === 1) ha.answer(this, JSON.parse(text));
      }

      close() { ha.drop(this); }
    };
  }

  /** Cuts every connection, as when Home Assistant stops. */
  dropAll() {
    [...this.sockets].forEach((socket) => this.drop(socket));
  }

  drop(socket) {
    if (socket.readyState === 3) return;
    socket.readyState = 3;
    this.sockets.delete(socket);
    this.subs = this.subs.filter((sub) => sub.socket !== socket);
    socket.onclose?.({});
  }

  broadcast(data) {
    for (const { socket, id } of this.subs) {
      this.deliver(socket, { id, type: 'event', event: { event_type: 'state_changed', data } });
    }
  }

  deliver(socket, msg) {
    setTimeout(() => {
      if (socket.readyState === 1) socket.onmessage?.({ data: JSON.stringify(msg) });
    }, 0);
  }

  answer(socket, msg) {
    const { id, type } = msg;
    const result = (value) => ({ id, type: 'result', success: true, result: value });
    let reply;
    switch (type) {
      case 'auth':
        reply = this.mode === 'badauth' ? { type: 'auth_invalid', message: 'bad' } : { type: 'auth_ok' };
        break;
      case 'ping':
        reply = { id, type: 'pong' };
        break;
      case 'subscribe_events':
        if (msg.event_type === 'state_changed') this.subs.push({ socket, id });
        reply = result(null);
        break;
      case 'get_states':
        reply = this.mode === 'loadfail'
          ? { id, type: 'result', success: false, error: { message: 'starting' } }
          : result([...this.states.values()]);
        break;
      case 'todo/item/list':
        reply = result({ items: this.todos });
        break;
      case 'get_config':
        reply = result({});
        break;
      case 'call_service':
        if (msg.domain !== 'system_log') {
          const call = { domain: msg.domain, service: msg.service, entity_id: msg.target?.entity_id };
          this.calls.push(call);
          this.onCall?.(call);
        }
        if (msg.service === 'add_item') {
          this.todos.push({ uid: String(this.todos.length + 1), summary: msg.service_data?.item, status: 'needs_action' });
        }
        reply = result(null);
        break;
      default:
        reply = result([]);
    }
    this.deliver(socket, reply);
  }
}

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits until check() gives something truthy, and returns it. */
export async function until(check, what, ms = 8000) {
  const started = Date.now();
  for (;;) {
    let value = null;
    try { value = await check(); } catch { /* not there yet */ }
    if (value) return value;
    if (Date.now() - started > ms) throw new Error(`Timed out: ${what}`);
    await wait(20);
  }
}

async function openDashboard(ha, { page = 'home' } = {}) {
  const html = await (await fetch('../index.html', { cache: 'no-store' })).text();
  const frame = document.createElement('iframe');
  frame.width = 1024;
  frame.height = 768;
  document.querySelector('#stage').appendChild(frame);

  // The fakes go into the empty frame and index.html is written into it after, so they are
  // always there before the dashboard's scripts run. (With frame.src they could be too late.)
  const swap = (name, value) => Object.defineProperty(frame.contentWindow, name, { value, writable: true, configurable: true });
  swap('WebSocket', ha.socketClass());
  swap('localStorage', memoryStore({ 'hd.settings': JSON.stringify({ token: 'fake', hassUrl: 'http://ha.test' }) }));
  swap('sessionStorage', memoryStore({ 'hd.page': page }));
  frame.contentDocument.open();
  frame.contentDocument.write(html.replace('<head>', '<head><base href="../">'));
  frame.contentDocument.close();

  const $ = (selector) => frame.contentDocument.querySelector(selector);
  return {
    get win() { return frame.contentWindow; },
    get doc() { return frame.contentDocument; },
    $,
    status: () => { const el = $('#status'); return !el || el.hidden ? '' : el.textContent; },
    close: () => frame.remove(),
  };
}

const tests = [];

export function test(name, run) {
  tests.push({ name, run });
}

/** Runs the tests whose name includes `only`, one after the other. */
export async function runAll(only = '') {
  const results = [];
  for (const { name, run } of tests.filter((t) => t.name.includes(only))) {
    const ha = new FakeHA();
    const opened = [];
    const open = async (options) => {
      const dash = await openDashboard(ha, options);
      opened.push(dash);
      return dash;
    };
    let error = null;
    try { await run(ha, open); } catch (err) { error = err?.message || String(err); }
    opened.forEach((dash) => dash.close());
    const row = document.createElement('div');
    row.className = error ? 'fail' : 'pass';
    row.textContent = error ? `✗ ${name}: ${error}` : `✓ ${name}`;
    document.querySelector('#results').appendChild(row);
    results.push({ name, ok: !error, error });
  }
  return results;
}

export function equal(actual, expected, what) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${what}: expected ${b}, got ${a}`);
}

export function ok(value, what) {
  if (!value) throw new Error(`Not true: ${what}`);
}
