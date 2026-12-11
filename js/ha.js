// Minimal Home Assistant WebSocket client + authentication helpers.
// No build step and no dependencies, so it can be dropped into /config/www.

const SETTINGS_KEY = 'hd.settings';
const TOKENS_KEY = 'hd.oauth';
const NONCE_KEY = 'hd.oauth.nonce';

export function loadSettings() {
  try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { return {}; }
}

export function saveSettings(settings) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* private mode */ }
}

export function clearAuth() {
  try { localStorage.removeItem(TOKENS_KEY); } catch { /* ignore */ }
}

export function normalizeUrl(url) {
  return (url || location.origin).trim().replace(/\/+$/, '');
}

/**
 * Work out how to authenticate, in this order:
 *  1. Running inside Home Assistant (as a "Webpage" dashboard) -> reuse HA's own login.
 *  2. A long-lived access token saved in this browser's settings.
 *  3. The normal Home Assistant login page (OAuth), same as the HA app uses.
 * Resolves to { hassUrl, getToken }.
 */
export async function resolveAuth(config) {
  const settings = loadSettings();
  const hassUrl = normalizeUrl(settings.hassUrl || config.hassUrl);

  try {
    if (window.parent !== window && window.parent.hassConnection) {
      const { auth } = await window.parent.hassConnection;
      return {
        hassUrl: normalizeUrl(auth.data.hassUrl),
        getToken: async () => {
          if (auth.expired) await auth.refreshAccessToken();
          return auth.accessToken;
        },
      };
    }
  } catch { /* cross-origin parent; fall through */ }

  if (settings.token) {
    return { hassUrl, getToken: async () => settings.token };
  }

  return oauth(hassUrl);
}

function readTokens(hassUrl) {
  try {
    const t = JSON.parse(localStorage.getItem(TOKENS_KEY));
    return t && t.hassUrl === hassUrl ? t : null;
  } catch { return null; }
}

function writeTokens(tokens) {
  try { localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens)); } catch { /* ignore */ }
}

function redirectUri() {
  return location.origin + location.pathname;
}

function clientId() {
  return location.origin + '/';
}

function redirectToLogin(hassUrl) {
  const nonce = Math.random().toString(36).slice(2);
  try { localStorage.setItem(NONCE_KEY, nonce); } catch { /* ignore */ }
  const state = btoa(JSON.stringify({ hassUrl, nonce }));
  const url = `${hassUrl}/auth/authorize?response_type=code`
    + `&client_id=${encodeURIComponent(clientId())}`
    + `&redirect_uri=${encodeURIComponent(redirectUri())}`
    + `&state=${encodeURIComponent(state)}`;
  location.replace(url);
  return new Promise(() => {}); // page is navigating away
}

async function tokenRequest(hassUrl, body) {
  const res = await fetch(`${hassUrl}/auth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId(), ...body }),
  });
  if (!res.ok) {
    const err = new Error(`Token request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  return {
    hassUrl,
    access_token: data.access_token,
    refresh_token: data.refresh_token || body.refresh_token,
    expires: Date.now() + data.expires_in * 1000,
  };
}

async function oauth(hassUrl) {
  const params = new URLSearchParams(location.search);
  let tokens = readTokens(hassUrl);

  if (params.has('code') && params.has('state')) {
    let state = {};
    try { state = JSON.parse(atob(params.get('state'))); } catch { /* ignore */ }
    const expected = localStorage.getItem(NONCE_KEY);
    history.replaceState(null, '', redirectUri());
    if (state.nonce && state.nonce === expected) {
      hassUrl = state.hassUrl || hassUrl;
      try {
        tokens = await tokenRequest(hassUrl, { grant_type: 'authorization_code', code: params.get('code') });
        writeTokens(tokens);
      } catch (err) {
        // A stale or already-used sign-in code: start the sign-in again (once, so a
        // problem on Home Assistant's side can't send the page round in circles).
        clearAuth();
        if (!sessionStorage.getItem('hd.signin.retry')) {
          sessionStorage.setItem('hd.signin.retry', '1');
          return redirectToLogin(hassUrl);
        }
        throw err;
      }
    }
  }

  if (!tokens) return redirectToLogin(hassUrl);
  try { sessionStorage.removeItem('hd.signin.retry'); } catch { /* ignore */ }

  return {
    hassUrl,
    getToken: async () => {
      if (Date.now() < tokens.expires - 60_000) return tokens.access_token;
      try {
        tokens = await tokenRequest(hassUrl, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token });
        writeTokens(tokens);
        return tokens.access_token;
      } catch (err) {
        if (err.status === 400 || err.status === 403) {
          clearAuth();
          return redirectToLogin(hassUrl);
        }
        throw err;
      }
    },
  };
}

/** WebSocket connection with request/response matching and auto-reconnect. */
export class HAConnection extends EventTarget {
  constructor(hassUrl, getToken) {
    super();
    this.hassUrl = hassUrl;
    this.getToken = getToken;
    this.nextId = 1;
    this.pending = new Map();
    this.subscriptions = new Map();
    this.ws = null;
    this.closedByUser = false;
    this.retry = 0;
    this.suspect = false; // woke up: not sure the socket still works until a ping answers
  }

  async connect() {
    const token = await this.getToken();
    const wsUrl = this.hassUrl.replace(/^http/, 'ws') + '/api/websocket';

    await new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      let authed = false;
      this.ws = ws;

      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        switch (msg.type) {
          case 'auth_required':
            ws.send(JSON.stringify({ type: 'auth', access_token: token }));
            break;
          case 'auth_ok':
            authed = true;
            this.retry = 0;
            resolve();
            break;
          case 'auth_invalid': {
            const err = new Error(msg.message || 'Invalid authentication');
            err.code = 'auth_invalid';
            reject(err);
            break;
          }
          case 'result': {
            const p = this.pending.get(msg.id);
            if (!p) break;
            this.pending.delete(msg.id);
            if (msg.success) p.resolve(msg.result);
            else p.reject(Object.assign(new Error(msg.error?.message || 'Request failed'), msg.error));
            break;
          }
          case 'event': {
            const cb = this.subscriptions.get(msg.id);
            if (cb) cb(msg.event);
            break;
          }
          case 'pong': {
            const p = this.pending.get(msg.id);
            if (p) { this.pending.delete(msg.id); p.resolve(); }
            break;
          }
          default:
            break;
        }
      };

      ws.onerror = () => { /* onclose follows */ };

      ws.onclose = () => {
        for (const p of this.pending.values()) p.reject(new Error('Connection lost'));
        this.pending.clear();
        this.subscriptions.clear();
        if (!authed) {
          reject(Object.assign(new Error('Could not connect to Home Assistant'), { code: 'connect_failed' }));
          return;
        }
        this.dispatchEvent(new Event('disconnected'));
        if (!this.closedByUser) this.scheduleReconnect();
      };
    });
  }

  scheduleReconnect(now = false) {
    const delay = now ? 0 : Math.min(30_000, 1000 * 2 ** this.retry++);
    setTimeout(async () => {
      try {
        await this.connect();
        this.suspect = false;
        this.dispatchEvent(new Event('ready'));
        this.dispatchEvent(new Event('reconnected'));
      } catch {
        this.scheduleReconnect();
      }
    }, delay);
  }

  get connected() {
    return this.ws && this.ws.readyState === WebSocket.OPEN;
  }

  send(message) {
    if (!this.connected) return Promise.reject(new Error('Not connected'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ ...message, id }));
    });
  }

  async ping(ms = 5000) {
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));
    await Promise.race([this.send({ type: 'ping' }), timeout]);
  }

  /**
   * The iPad woke up: the socket may be dead without knowing it. Until a ping answers,
   * commands wait (callService) rather than vanish into it; no answer → a new socket at once.
   */
  async checkAlive() {
    if (this.suspect) return;
    this.suspect = true;
    try {
      await this.ping(2000);
      this.suspect = false;
      this.dispatchEvent(new Event('ready'));
    } catch {
      this.reconnectNow();
    }
  }

  /** Connected and known to work, or after `ms` whatever the state (the caller then fails). */
  ready(ms = 8000) {
    if (this.connected && !this.suspect) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => { clearTimeout(t); this.removeEventListener('ready', done); resolve(); };
      const t = setTimeout(done, ms);
      this.addEventListener('ready', done);
    });
  }

  /** Force a fresh connection now (e.g. the iPad woke up and the socket is stale). */
  reconnectNow() {
    const old = this.ws;
    if (!old) return;
    // Don't wait for a dead socket to finish closing (that can take a long time): drop it.
    old.onclose = null;
    old.onmessage = null;
    try { old.close(); } catch { /* already gone */ }
    this.ws = null;
    for (const p of this.pending.values()) p.reject(new Error('Connection lost'));
    this.pending.clear();
    this.subscriptions.clear();
    this.suspect = true;
    this.dispatchEvent(new Event('disconnected'));
    if (!this.closedByUser) this.scheduleReconnect(true);
  }

  async subscribeEvents(eventType, callback) {
    const id = this.nextId;
    this.subscriptions.set(id, callback);
    await this.send({ type: 'subscribe_events', event_type: eventType });
  }

  getStates() { return this.send({ type: 'get_states' }); }
  /** Home Assistant's own settings: location, units, time zone. */
  getConfig() { return this.send({ type: 'get_config' }); }

  /** Recorded values since `start` (a Date): { entity_id: [{ s, lu }] }. */
  history(entityIds, start) {
    return this.send({
      type: 'history/history_during_period', start_time: start.toISOString(), entity_ids: entityIds,
      minimal_response: true, no_attributes: true, significant_changes_only: false,
    });
  }
  /** A to-do list's items: { items: [{ uid, summary, status }] }. */
  todoItems(entityId) { return this.send({ type: 'todo/item/list', entity_id: entityId }); }
  /** A live HLS stream for a camera: { url: '/api/hls/<token>/master_playlist.m3u8' }. */
  cameraStream(entityId) { return this.send({ type: 'camera/stream', entity_id: entityId, format: 'hls' }); }
  /**
   * A message that answers with a stream of events (e.g. camera/webrtc/offer).
   * Resolves once Home Assistant accepts it, to a function that stops the stream.
   */
  async subscribeMessage(message, callback) {
    const id = this.nextId;
    this.subscriptions.set(id, callback);
    try {
      await this.send(message);
    } catch (err) {
      this.subscriptions.delete(id);
      throw err;
    }
    return () => {
      this.subscriptions.delete(id);
      if (this.connected) this.send({ type: 'unsubscribe_events', subscription: id }).catch(() => {});
    };
  }
  /** Live WebRTC (go2rtc): sends the browser's offer; events are session / answer / candidate / error. */
  cameraWebRtc(entityId, offer, callback) {
    return this.subscribeMessage({ type: 'camera/webrtc/offer', entity_id: entityId, offer }, callback);
  }
  cameraWebRtcCandidate(entityId, sessionId, candidate) {
    return this.send({ type: 'camera/webrtc/candidate', entity_id: entityId, session_id: sessionId, candidate });
  }
  getAreas() { return this.send({ type: 'config/area_registry/list' }); }
  getDevices() { return this.send({ type: 'config/device_registry/list' }); }
  getEntityRegistry() { return this.send({ type: 'config/entity_registry/list' }); }

  /** A speaker's own library (e.g. Sonos favourites). Without type/id: its top level. */
  browseMedia(entityId, type, id) {
    const msg = { type: 'media_player/browse_media', entity_id: entityId };
    if (type != null) Object.assign(msg, { media_content_type: type, media_content_id: id ?? '' });
    return this.send(msg);
  }

  /** Home Assistant's media sources, e.g. media-source://radio_browser. */
  browseSource(id) { return this.send({ type: 'media_source/browse_media', media_content_id: id }); }

  /** A playable address for a media source item (for the iPad's own player). */
  resolveSource(id) { return this.send({ type: 'media_source/resolve_media', media_content_id: id, expires: 3600 }); }

  /** A signed address for a Home Assistant picture that otherwise needs a login. */
  async signPath(path) { return (await this.send({ type: 'auth/sign_path', path, expires: 86400 })).path; }

  /** A service that answers with data (e.g. music_assistant.search). */
  async callServiceResponse(domain, service, serviceData = {}) {
    await this.ready();
    const r = await this.send({ type: 'call_service', domain, service, service_data: serviceData, return_response: true });
    return r?.response;
  }

  /**
   * A tap's command. Right after waking it waits for a working connection instead of being
   * lost, and if the connection drops before Home Assistant answers it's sent once more on
   * the new one (a socket that died never delivered it).
   */
  async callService(domain, service, data = {}) {
    const { entity_id, ...serviceData } = data;
    const msg = { type: 'call_service', domain, service, service_data: serviceData, target: entity_id ? { entity_id } : undefined };
    await this.ready();
    try {
      return await this.send(msg);
    } catch (err) {
      if (!['Connection lost', 'Not connected'].includes(err.message)) throw err;
      await this.ready(10000);
      return this.send(msg);
    }
  }

  close() {
    this.closedByUser = true;
    if (this.ws) this.ws.close();
  }
}
