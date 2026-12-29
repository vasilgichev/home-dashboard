// HomeView-style dashboard: swipeable "faces" (clock, home, rooms, cameras)
// made of large liquid-glass tiles over an abstract wallpaper.

// Pass on this file's "?v=" (see index.html) so every module updates together.
const v = new URL(import.meta.url).search;
const { resolveAuth, HAConnection, loadSettings, saveSettings, clearAuth, normalizeUrl } = await import(`./ha.js${v}`);
const { DemoConnection, DEMO_GROUPS, DEMO_GARAGE, DEMO_MUSIC, DEMO_APPLIANCES, DEMO_HEALTH, DEMO_TVS, DEMO_NETWORK } = await import(`./demo.js${v}`);
const M = await import(`./model.js${v}`);
const { initSheet, openSheet, closeSheet, updateSheet, openPanel } = await import(`./sheet.js${v}`);
const { WALLPAPERS, wallpaperCss, isLightWallpaper } = await import(`./wallpaper.js${v}`);
const { initMusic, musicTile, musicEnabled, musicStateChanged } = await import(`./music.js${v}`);
const { initAppliances, appliancesTile, appliancesEnabled, appliancesStateChanged } = await import(`./appliances.js${v}`);
const { initNetwork, networkTile, networkEnabled, networkStateChanged } = await import(`./network.js${v}`);
const { initTVs, tvTile, tvsEnabled, tvStateChanged } = await import(`./tv.js${v}`);
const { initHealth, healthEnabled, healthCards, healthStateChanged } = await import(`./health.js${v}`);
const { initShopping, shoppingEnabled, shoppingPage, shoppingStateChanged, keepShoppingDraft, restoreShoppingDraft } = await import(`./shopping.js${v}`);
const { initPower, powerStateChanged, powerLoaded } = await import(`./power.js${v}`);
const { initWeather, weatherTile: forecastTile, weatherStrip, STRIP_H, weatherEnabled, weatherStateChanged } = await import(`./weather.js${v}`);

const config = {
  title: 'My Home',
  hassUrl: '',
  demo: false,
  wallpaper: 'starlight',
  photos: [],
  photoSeconds: 60,
  faces: ['clock', 'home', 'climate', 'lights', 'security', 'cameras', 'media', 'water', 'other'],
  startFace: 'clock',
  idleSeconds: 120,
  clock24h: null,
  homeShows: 'auto',
  garage: null,
  music: null,
  appliances: [],
  tvs: [],
  network: null,
  health: [],
  favorites: [],
  primaryThermostat: null,
  thermostatGroups: [],
  climateLast: [],
  sensorLabels: {},
  weatherEntity: null,
  hiddenEntities: [],
  hiddenAreas: [],
  areaOrder: [],
  extraEntities: [],
  showCameras: true,
  keepScreenOn: false,
  hideUnavailable: false,
  showOrphaned: false,
  unassignedName: 'Default Room',
  ...(window.DASHBOARD_CONFIG || {}),
};

const store = {
  conn: null,
  hassUrl: '',
  states: {},
  areas: [],
  entityArea: {},
  entityDevice: {},
  hiddenByRegistry: new Set(),
  pages: [],
  pageIndex: 0,
  capacity: 18,
};

const $ = (sel, root = document) => root.querySelector(sel);
const h = (tag, cls, html) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (html != null) el.innerHTML = html;
  return el;
};

/* ---------------- data helpers ---------------- */

const state = (id) => (isGroup(id) ? groupState(id) : store.states[id]);
const areaName = (areaId) => (areaId === '__none' ? config.unassignedName : store.areas.find((a) => a.area_id === areaId)?.name || '');
const areaOfEntity = (id) => store.entityArea[id] || null;
const roomOf = (id) => areaName(areaOfEntity(id) || '__none');

function url(path) {
  if (!path) return '';
  if (/^(https?:|data:|blob:)/.test(path)) return path;
  return store.hassUrl + path;
}

function cameraUrl(e) {
  const pic = e.attributes.entity_picture;
  if (!pic) return '';
  if (pic.startsWith('data:')) return pic;
  return `${url(pic)}${pic.includes('?') ? '&' : '?'}_=${Date.now()}`;
}

function visible(e, { includeUnavailable = false } = {}) {
  if (!e) return false;
  const id = e.entity_id;
  if (config.hiddenEntities.includes(id)) return false;
  if (config.extraEntities.includes(id)) return true;
  if (store.hiddenByRegistry.has(id)) return false;
  if (!config.showOrphaned && M.isOrphaned(e)) return false;
  if (config.hideUnavailable && !includeUnavailable && e.state === 'unavailable') return false;
  const area = areaOfEntity(id);
  if (area && config.hiddenAreas.includes(area)) return false;
  return true;
}

const allVisible = () => Object.values(store.states).filter((e) => visible(e));

function tileEntities() {
  const groups = groupIds().map(groupState).filter(Boolean);
  const grouped = new Set(groups.flatMap((g) => groupMembers(g.entity_id).map((m) => m.entity_id)));
  return [...groups, ...allVisible().filter((e) => !grouped.has(e.entity_id)
    && (config.extraEntities.includes(e.entity_id) || M.isTileEntity(e)))];
}

/* ---------------- thermostat groups ----------------
   Several thermostats shown as one (config.thermostatGroups). The group looks like a
   climate entity to the rest of the dashboard; call() passes its commands to the members. */

const GROUP_PREFIX = 'climate.__group_';
const GROUP_SETTLE_MS = 10_000;
const groupPending = new Map(); // group id -> { temp, at }: just asked for, not yet reported by every member
const isGroup = (id) => !!id && id.startsWith(GROUP_PREFIX);
const groupIds = () => config.thermostatGroups.map((_, i) => GROUP_PREFIX + i);
const groupConfig = (id) => config.thermostatGroups[Number(id.slice(GROUP_PREFIX.length))];
const groupsWith = (id) => groupIds().filter((g) => groupConfig(g).entities.includes(id));
const groupMembers = (id) => groupConfig(id).entities.map((m) => store.states[m]).filter((e) => visible(e));

/** Members that obey a new temperature: the ones that are on (or all that respond, if none is). */
function groupTargets(id) {
  const live = groupMembers(id).filter((e) => e.state !== 'unavailable');
  const on = live.filter((e) => e.state !== 'off');
  return on.length ? on : live;
}

function groupState(id) {
  const members = groupMembers(id);
  if (!members.length) return null;
  const live = members.filter((e) => e.state !== 'unavailable');
  const on = live.filter((e) => e.state !== 'off');
  const nums = (list, key) => list.map((e) => e.attributes[key]).filter((n) => n != null && !Number.isNaN(Number(n))).map(Number);
  const avg = (list) => (list.length ? list.reduce((x, y) => x + y, 0) / list.length : null);
  const targets = nums(groupTargets(id), 'temperature');
  const step = Math.max(...nums(live, 'target_temp_step'), 0) || undefined;
  const limit = (key, fn) => { const l = nums(live, key); return l.length ? fn(...l) : undefined; };
  const min = limit('min_temp', Math.max);
  const max = limit('max_temp', Math.min);

  const pending = groupPending.get(id);
  if (pending && (Date.now() - pending.at > GROUP_SETTLE_MS || targets.every((t) => t === pending.temp))) groupPending.delete(id);
  const asked = groupPending.get(id)?.temp;
  const mixed = asked == null && new Set(targets).size > 1;
  const mean = avg(targets);
  const snap = step || 0.5;
  const temperature = asked ?? (mixed ? Math.min(max ?? 99, Math.max(min ?? 0, Math.round(mean / snap) * snap)) : targets[0] ?? null);
  const modes = live.map((e) => e.attributes.hvac_modes || []);
  const acting = (a) => live.some((e) => M.hvacAction(e) === a);

  return {
    entity_id: id,
    state: !live.length ? 'unavailable' : on.length ? on[0].state : 'off',
    last_changed: members[0].last_changed,
    attributes: {
      friendly_name: groupConfig(id).name || 'Thermostats',
      temperature,
      mixed,
      grouped: true,
      ...(mixed ? { target_temp_low: Math.min(...targets), target_temp_high: Math.max(...targets) } : {}),
      current_temperature: avg(nums(live, 'current_temperature')),
      hvac_action: acting('heating') ? 'heating' : acting('cooling') ? 'cooling' : 'idle',
      hvac_modes: modes.length ? modes[0].filter((m) => modes.every((l) => l.includes(m))) : [],
      min_temp: min,
      max_temp: max,
      target_temp_step: step,
    },
  };
}

/** One line per member, for the group's tile and control sheet. */
function groupReadings(id) {
  return groupMembers(id).map((e) => {
    const down = e.state === 'unavailable';
    const a = e.attributes;
    const hum = down ? null : humidityFor(e);
    return {
      id: e.entity_id,
      name: groupConfig(id).labels?.[e.entity_id] || thermostatTitle(e),
      down,
      off: e.state === 'off',
      heating: !down && M.hvacAction(e) === 'heating',
      cooling: !down && M.hvacAction(e) === 'cooling',
      temp: down || a.current_temperature == null ? '–' : `${oneDecimal(a.current_temperature)}°`,
      humidity: hum != null ? `${hum}%` : '',
      target: down ? 'No Response' : e.state === 'off' ? 'Off' : a.temperature != null ? `Set to ${M.formatTemp(a.temperature)}` : '',
      color: runningColor({ heating: !down && M.hvacAction(e) === 'heating', cooling: !down && M.hvacAction(e) === 'cooling' }),
    };
  });
}

/** Thermostats sharing the group's small tile, each with its own controls. */
const groupCompanions = (id) => (groupConfig(id).small && groupConfig(id).with || []).map((c) => store.states[c]).filter((e) => visible(e));

function refreshGroup(id) {
  tileEls.get(id)?.forEach(paint);
  updateSheet(id);
}

const byName = (a, b) => (a.attributes.friendly_name || a.entity_id).localeCompare(b.attributes.friendly_name || b.entity_id);

const DOMAIN_ORDER = ['climate', 'lock', 'light', 'switch', 'fan', 'cover', 'media_player', 'valve', 'binary_sensor'];
function byImportance(a, b) {
  const ua = a.state === 'unavailable' ? 1 : 0;
  const ub = b.state === 'unavailable' ? 1 : 0;
  if (ua !== ub) return ua - ub;
  const da = DOMAIN_ORDER.indexOf(M.domainOf(a.entity_id));
  const db = DOMAIN_ORDER.indexOf(M.domainOf(b.entity_id));
  return (da === -1 ? 99 : da) - (db === -1 ? 99 : db) || byName(a, b);
}

function scenes(areaId) {
  return allVisible()
    .filter((e) => M.domainOf(e.entity_id) === 'scene')
    .filter((e) => !areaId || areaOfEntity(e.entity_id) === areaId)
    .sort(byName);
}

function cameras(areaId) {
  if (!config.showCameras) return [];
  return allVisible()
    // Unavailable ones too (shown dimmed): a camera can drop out for a few seconds, and the
    // Cameras page is only built once.
    .filter((e) => M.domainOf(e.entity_id) === 'camera')
    .filter((e) => !areaId || areaOfEntity(e.entity_id) === areaId)
    .sort(byName);
}

function weatherEntity() {
  if (config.weatherEntity) return state(config.weatherEntity);
  return Object.values(store.states).find((e) => M.domainOf(e.entity_id) === 'weather' && e.state !== 'unavailable');
}

function rooms() {
  const groups = new Map();
  for (const e of tileEntities()) {
    const a = areaOfEntity(e.entity_id) || '__none';
    if (!groups.has(a)) groups.set(a, []);
    groups.get(a).push(e);
  }
  const order = (id) => {
    const i = config.areaOrder.indexOf(id);
    return i === -1 ? 1000 : i;
  };
  const list = store.areas
    .filter((a) => !config.hiddenAreas.includes(a.area_id) && groups.has(a.area_id))
    .sort((x, y) => order(x.area_id) - order(y.area_id) || x.name.localeCompare(y.name))
    .map((a) => ({ id: a.area_id, name: a.name, entities: groups.get(a.area_id).sort(byImportance) }));
  if (groups.has('__none')) list.push({ id: '__none', name: config.unassignedName, entities: groups.get('__none').sort(byImportance) });
  return list;
}

function roomSummary(areaId) {
  const inArea = allVisible().filter((e) => (areaOfEntity(e.entity_id) || '__none') === areaId);
  const temp = inArea.find((e) => e.attributes.device_class === 'temperature' && M.domainOf(e.entity_id) === 'sensor' && !Number.isNaN(parseFloat(e.state)))
    || inArea.find((e) => M.domainOf(e.entity_id) === 'climate' && e.attributes.current_temperature != null);
  const hum = inArea.find((e) => e.attributes.device_class === 'humidity' && M.domainOf(e.entity_id) === 'sensor' && !Number.isNaN(parseFloat(e.state)));
  const parts = [];
  if (temp) parts.push(M.formatTemp(M.domainOf(temp.entity_id) === 'climate' ? temp.attributes.current_temperature : temp.state));
  if (hum) parts.push(`${Math.round(parseFloat(hum.state))}% humidity`);
  const lightsOn = inArea.filter((e) => M.domainOf(e.entity_id) === 'light' && M.isOn(e)).length;
  if (lightsOn) parts.push(`${lightsOn} light${lightsOn > 1 ? 's' : ''} on`);
  return parts.join(' · ');
}

function notResponding() {
  return Object.values(store.states)
    .filter((e) => e.state === 'unavailable' && visible(e, { includeUnavailable: true }) && M.isTileEntity(e));
}

/* ---------------- actions ---------------- */

async function call(domain, service, data) {
  const id = data.entity_id;
  if (isGroup(id)) {
    const members = service === 'set_temperature' ? groupTargets(id) : groupMembers(id).filter((e) => e.state !== 'unavailable');
    if (!members.length) return;
    data = { ...data, entity_id: members.map((e) => e.entity_id) };
    if (service === 'set_temperature') {
      groupPending.set(id, { temp: data.temperature, at: Date.now() });
      setTimeout(() => refreshGroup(id), GROUP_SETTLE_MS + 100);
      refreshGroup(id);
    }
  }
  try {
    await store.conn.callService(domain, service, data);
  } catch (err) {
    if (isGroup(id)) { groupPending.delete(id); refreshGroup(id); }
    toast(`Couldn't control that: ${err.message}`);
  }
}

function toast(message) {
  const t = h('div', 'toast');
  t.textContent = message;
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, 3200);
}

/* ---------------- press handling ---------------- */

function bindPress(el, { onTap, onLong }) {
  let timer = null;
  let start = null;
  let longFired = false;
  el.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 || ev.target.closest('button')) return;
    start = { x: ev.clientX, y: ev.clientY };
    longFired = false;
    el.classList.add('pressed');
    timer = setTimeout(() => {
      longFired = true;
      el.classList.remove('pressed');
      onLong?.();
    }, 480);
  });
  const cancel = () => { clearTimeout(timer); el.classList.remove('pressed'); start = null; };
  el.addEventListener('pointermove', (ev) => {
    if (start && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 10) cancel();
  });
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('pointerleave', cancel);
  el.addEventListener('pointerup', () => {
    clearTimeout(timer);
    el.classList.remove('pressed');
    if (!start || longFired) { start = null; return; }
    start = null;
    onTap?.();
  });
  el.addEventListener('contextmenu', (ev) => ev.preventDefault());
}

/* ---------------- tiles ---------------- */

const tileEls = new Map(); // entity_id -> Set of elements
function track(id, el) {
  if (!tileEls.has(id)) tileEls.set(id, new Set());
  tileEls.get(id).add(el);
}

function paint(el) {
  const fn = PAINTERS[el.dataset.kind];
  if (fn) fn(el, state(el.dataset.entity));
}

function bigTemp(t) {
  if (t == null || Number.isNaN(Number(t))) return '–';
  const v = Math.round(Number(t) * 2) / 2;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

/** Square accessory tile: icon on top, name and room/state underneath. */
function accessoryTile(e, { showRoom }) {
  const id = e.entity_id;
  const el = h('div', 'tile glass acc');
  el.dataset.kind = 'acc';
  el.dataset.entity = id;
  if (showRoom) el.dataset.room = showRoom === 'both' ? 'both' : '1';
  el.innerHTML = '<div class="t-icon"></div><div class="t-name"></div><div class="t-sub"></div>';
  bindPress(el, {
    onTap: () => {
      const s = state(id);
      const action = M.tapAction(s);
      if (action) {
        el.classList.add('bump');
        setTimeout(() => el.classList.remove('bump'), 220);
        call(action.domain, action.service, action.data);
      } else {
        openSheet(id);
      }
    },
    onLong: () => openSheet(id),
  });
  paint(el);
  track(id, el);
  return el;
}

const tileName = (e) => (isGroup(e.entity_id) ? e.attributes.friendly_name : M.shortName(e, roomOf(e.entity_id)));

function paintAcc(el, e) {
  if (!e) return;
  const domain = M.domainOf(e.entity_id);
  const on = M.isOn(e);
  const down = e.state === 'unavailable';
  el.classList.toggle('on', on && !down);
  el.classList.toggle('unavailable', down);
  el.classList.toggle('alert', domain === 'binary_sensor' && on && ['moisture', 'smoke', 'carbon_monoxide', 'gas'].includes(e.attributes.device_class));
  el.style.setProperty('--accent', M.accentColor(e));
  const icon = el.querySelector('.t-icon');
  if (domain === 'climate' && e.attributes.current_temperature != null && !down) {
    icon.className = 't-icon text';
    icon.textContent = `${bigTemp(e.attributes.current_temperature)}°`;
  } else {
    icon.className = 't-icon';
    icon.innerHTML = `<i class="mdi ${M.iconFor(e)}"></i>`;
  }
  el.querySelector('.t-name').textContent = tileName(e);
  const room = roomOf(e.entity_id);
  const st = M.stateText(e);
  el.querySelector('.t-sub').textContent = down ? 'No Response'
    : isGroup(e.entity_id) ? st
    : el.dataset.room === 'both' ? (st ? `${room} · ${st}` : room)
    : el.dataset.room ? room : st;
}

/** Tiles are plain glass; colour only means "running right now" (orange heating, blue cooling). */
const runningColor = ({ heating, cooling }) => (heating ? '#FF9F0A' : cooling ? '#64D2FF' : null);

const oneDecimal = (t) => {
  const v = Math.round(Number(t) * 10) / 10;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
};

/**
 * Thermostat tile: the usual glass, tinted orange while it is heating.
 *            🔥 Room            ← flame while heating
 *              20               ← target temperature, big
 *   ∨   [ 21.4°  23% ]   ∧      ← current temperature + humidity
 * Compact = one square (Climate face); otherwise 2×2 (Home face).
 */
function thermostatTile(e, { compact = false, part = false } = {}) {
  const id = e.entity_id;
  const group = isGroup(id);
  if (compact && !part && group && groupCompanions(id).length) return stackedTile(e);
  if (group && !groupConfig(id).small) compact = false; // needs the room for everyone's readings
  const el = h('div', `${part ? 'th-part' : 'tile glass'} thermo ${compact ? 'compact' : 'span2'}${group ? (compact ? ' duo' : ' group') : ''}`);
  el.dataset.kind = 'thermo';
  el.dataset.entity = id;
  if (compact) el.dataset.compact = '1';
  el.innerHTML = `
    <div class="th-top"><i class="mdi th-mode"></i><div class="t-name"></div></div>
    <div class="th-temp"></div>
    <div class="th-row">
      <button class="th-btn" data-dir="-1" aria-label="Lower"><i class="mdi mdi-chevron-down"></i></button>
      <div class="th-now"><b></b><span></span></div>
      <button class="th-btn" data-dir="1" aria-label="Raise"><i class="mdi mdi-chevron-up"></i></button>
    </div>`;
  if (group && !compact) {
    // ∨  target  ∧ on one line, then a column of readings per thermostat.
    const row = el.querySelector('.th-row');
    row.querySelector('.th-now').replaceWith(el.querySelector('.th-temp'));
    el.appendChild(h('div', 'th-members'));
  }
  let sendTimer = null;
  el.querySelectorAll('.th-btn').forEach((b) => b.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const s = state(id);
    if (!s || s.state === 'unavailable' || s.attributes.temperature == null) { openSheet(id); return; }
    const a = s.attributes;
    const step = a.target_temp_step || (a.temperature_unit === '°F' || (a.max_temp || 0) > 50 ? 1 : 0.5);
    if (el._pending != null && Date.now() - el._pendingAt > 5000) el._pending = null;
    const base = el._pending ?? a.temperature;
    const next = Math.min(a.max_temp ?? 99, Math.max(a.min_temp ?? 0, base + step * Number(b.dataset.dir)));
    el._pending = Math.round(next * 10) / 10;
    el._pendingAt = Date.now();
    paint(el);
    clearTimeout(sendTimer);
    sendTimer = setTimeout(() => call('climate', 'set_temperature', { entity_id: id, temperature: el._pending }), 700);
  }));
  bindPress(el, { onTap: () => openSheet(id), onLong: () => openSheet(id) });
  paint(el);
  track(id, el);
  return el;
}

/** One small square, split: the group on top, its companions below, each with its own arrows. */
function stackedTile(e) {
  const el = h('div', 'tile glass th-stack');
  [e, ...groupCompanions(e.entity_id)].forEach((x) => el.appendChild(thermostatTile(x, { compact: true, part: true })));
  return el;
}

/** The room, since thermostats often share one name ("UFH Thermostat"). Rooms with several use each one's own name. */
function thermostatTitle(e) {
  if (isGroup(e.entity_id)) return e.attributes.friendly_name;
  const area = areaOfEntity(e.entity_id);
  const shared = area && Object.values(store.states).filter((x) => M.domainOf(x.entity_id) === 'climate'
    && areaOfEntity(x.entity_id) === area && visible(x)).length > 1;
  return area && !shared ? roomOf(e.entity_id) : M.shortName(e, '') || 'Thermostat';
}

function paintThermo(el, e) {
  if (!e) return;
  const a = e.attributes;
  const down = e.state === 'unavailable';
  const off = e.state === 'off';
  if (el._pending != null && (Date.now() - el._pendingAt > 5000 || a.temperature === el._pending)) el._pending = null;
  const target = el._pending ?? a.temperature;
  const cur = a.current_temperature;
  const heating = !down && M.hvacAction(e) === 'heating';
  const cooling = !down && M.hvacAction(e) === 'cooling';

  el.classList.toggle('unavailable', down);
  el.classList.toggle('off', off);
  el.classList.toggle('heating', heating);
  el.classList.toggle('cooling', cooling);
  el.classList.toggle('pending', el._pending != null);
  const color = off ? null : runningColor({ heating, cooling });
  el.classList.toggle('tinted', !!color);
  if (color) el.style.setProperty('--temp', color);

  el.querySelector('.t-name').textContent = thermostatTitle(e);
  el.querySelector('.th-mode').className = `mdi th-mode ${cooling ? 'mdi-snowflake' : 'mdi-fire'}`;
  const group = isGroup(e.entity_id);
  if (group && !el.dataset.compact) { paintGroup(el, e, target); return; }
  // Big number: the temperature you've asked for (as before).
  const big = el.querySelector('.th-temp');
  const range = group && a.mixed && el._pending == null;
  big.textContent = down ? '–' : range && !off ? `${bigTemp(a.target_temp_low)}–${bigTemp(a.target_temp_high)}` : target != null && !off ? bigTemp(target) : off ? 'Off' : bigTemp(cur);
  big.classList.toggle('long', big.textContent.length > 4);
  // Pill: what the room is right now, plus humidity.
  const hum = humidityFor(e);
  const now = el.querySelector('.th-now');
  if (down) {
    now.querySelector('b').textContent = 'No Response';
    now.querySelector('span').textContent = '';
  } else if (group) {
    // Small group tile: each one's own temperature, side by side.
    const [first, ...rest] = groupReadings(e.entity_id).map((m) => m.temp);
    now.querySelector('b').textContent = first;
    const only = rest.length ? null : groupReadings(e.entity_id)[0]?.humidity;
    now.querySelector('span').textContent = only ?? rest.join(' ');
  } else {
    now.querySelector('b').textContent = cur != null ? `${el.dataset.compact ? '' : 'Now '}${oneDecimal(cur)}°` : '–';
    now.querySelector('span').textContent = hum != null ? `${hum}%` : '';
  }
  el.querySelectorAll('.th-btn').forEach((b) => { b.disabled = down || off; });
}

function paintGroup(el, e, target) {
  const a = e.attributes;
  const down = e.state === 'unavailable';
  const off = e.state === 'off';
  const range = a.mixed && el._pending == null;
  const temp = el.querySelector('.th-temp');
  temp.textContent = down ? '–' : off ? 'Off' : range ? `${bigTemp(a.target_temp_low)}–${bigTemp(a.target_temp_high)}` : bigTemp(target);
  temp.classList.toggle('long', temp.textContent.length > 4);
  el.querySelectorAll('.th-btn').forEach((b) => { b.disabled = down || off; });
  el.querySelector('.th-members').replaceChildren(...groupReadings(e.entity_id).map((m) => {
    const col = h('div', 'th-member', '<div class="m-name"><i class="mdi"></i><span></span></div><b></b><small></small>');
    if (m.color) col.style.setProperty('--temp', m.color);
    col.classList.toggle('tinted', !!m.color);
    col.classList.toggle('heating', m.heating);
    col.classList.toggle('cooling', m.cooling);
    col.querySelector('i').className = `mdi ${m.cooling ? 'mdi-snowflake' : 'mdi-fire'}`;
    col.querySelector('.m-name span').textContent = m.name;
    col.querySelector('b').textContent = m.temp;
    col.querySelector('small').textContent = m.down ? 'No Response' : [m.humidity, m.off && !off ? 'Off' : ''].filter(Boolean).join(' · ');
    return col;
  }));
}

/** Humidity for a thermostat: its own reading, its device's sensor, or one in the same room. */
function humidityFor(e) {
  if (e.attributes.current_humidity != null) return Math.round(e.attributes.current_humidity);
  const area = areaOfEntity(e.entity_id);
  const device = store.entityDevice[e.entity_id];
  const sensors = allVisible().filter((x) => M.domainOf(x.entity_id) === 'sensor' && x.attributes.device_class === 'humidity'
    && !Number.isNaN(parseFloat(x.state)));
  const s = (device && sensors.find((x) => store.entityDevice[x.entity_id] === device))
    || (area && sensors.find((x) => areaOfEntity(x.entity_id) === area));
  return s ? Math.round(parseFloat(s.state)) : null;
}

/* ---------------- garage door ----------------
   Home Assistant's garage cover (config.garage.cover) works the opener and knows the position:
   the door sensor's while that is online, else the remembered one. The opener is a toggle
   ("go the other way"), so a command is only sent after a second tap, and never twice. */

const garageRun = { dir: null, until: 0, armed: 0, armedFor: null, lastTap: 0, busy: false };
const GARAGE_TAP_GAP = 700; // ms: a double tap is one tap, so it can't confirm itself
const GARAGE_PRESS_GAP = 25; // s: with the sensor offline, Home Assistant ignores commands this soon after a press

/** measured: the door sensor says so; otherwise the position is only remembered. */
function readGarage(get) {
  const { cover, sensor, switch: relay } = config.garage;
  const measured = ['on', 'off'].includes(get(sensor)?.state);
  const position = get(cover)?.state;
  if (!['open', 'closed'].includes(position) || !['on', 'off'].includes(get(relay)?.state)) return { status: 'down', measured };
  if (!measured) return { status: position, measured };
  return { status: get(sensor).state === 'on' ? 'open' : 'closed', measured };
}
const garageNow = () => readGarage((id) => store.states[id]);

function garageStatus() {
  const { status, measured } = garageNow();
  if (status === 'down' || !store.conn?.connected) return 'down';
  if (garageRun.dir === 'closing' && measured && status === 'closed') garageRun.dir = null; // it reports closed at the very end
  if (garageRun.dir && Date.now() < garageRun.until) return garageRun.dir;
  return status;
}

async function pressGarage() {
  const now = Date.now();
  const quick = now - garageRun.lastTap < GARAGE_TAP_GAP;
  garageRun.lastTap = now;
  const status = garageStatus();
  if (quick || garageRun.busy || (status !== 'open' && status !== 'closed')) return;
  const { cover, switch: relay, lastKnown, seconds = 15, confirm = true } = config.garage;
  const { measured } = garageNow();
  const seen = `${status} ${measured}`; // the second tap must confirm what the first one saw
  if ((confirm || !measured) && !(now < garageRun.armed && garageRun.armedFor === seen)) {
    garageRun.armed = now + 4000;
    garageRun.armedFor = seen;
    paintGarage();
    setTimeout(paintGarage, 4050);
    return;
  }
  garageRun.armed = 0;
  garageRun.busy = true;
  const dir = status === 'open' ? 'closing' : 'opening';
  try {
    // Check the door as it is right now, so a stale screen or connection can't move it the wrong way.
    const states = await Promise.race([
      store.conn.getStates(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('no answer from Home Assistant')), 5000)),
    ]);
    const get = (id) => states.find((s) => s.entity_id === id);
    const fresh = readGarage(get);
    if (fresh.status !== status || fresh.measured !== measured) throw new Error('the door has just changed, check it and try again');
    if (get(relay).state !== 'off') throw new Error('the opener is busy');
    // Started from Apple Home, a closing door still reads "open" until it is shut: a press would turn it back.
    const pressed = get(lastKnown)?.attributes.last_press || 0;
    if (Date.now() / 1000 - pressed < (measured ? seconds : GARAGE_PRESS_GAP)) throw new Error('it has just been moved, wait a moment and try again');

    const wait = (dir === 'closing' ? seconds * 2 : seconds) * 1000;
    const until = Date.now() + wait;
    garageRun.dir = dir;
    garageRun.until = until;
    paintGarage();
    // once: sent again after a dropped connection, it could turn the door back.
    await store.conn.callService('cover', dir === 'closing' ? 'close_cover' : 'open_cover', { entity_id: cover }, { once: true });
    const finish = () => {
      if (garageRun.until === until && garageRun.dir) {
        garageRun.dir = null;
        if (garageNow().status === status) toast(`The garage door didn't ${dir === 'opening' ? 'open' : 'close'}`);
      }
      paintGarage();
    };
    setTimeout(finish, wait + 50);
    // The remembered position changes with the press itself: if it hasn't, the command was ignored.
    if (!measured) setTimeout(() => { if (garageNow().status === status) finish(); }, 3000);
  } catch (err) {
    garageRun.dir = null;
    toast(`Garage door: ${err.message}`);
  } finally {
    garageRun.busy = false;
    paintGarage();
  }
}

function garageTile() {
  const cam = config.garage.camera && state(config.garage.camera);
  const el = h('div', `tile glass thermo compact garage${cam ? ' wide' : ''}`);
  el.dataset.kind = 'garage';
  el.innerHTML = `<div class="g-control">
    <div class="th-top"><div class="t-name"></div></div>
    <div class="g-door"><svg viewBox="0 0 100 70" aria-hidden="true">
      <defs><clipPath id="g-opening"><rect x="14" y="16" width="72" height="50"/></clipPath></defs>
      <g clip-path="url(#g-opening)">
        <rect class="g-inside" x="14" y="16" width="72" height="50"/>
        <path class="g-car" d="M30 62v-9l5-11q1-3 4-3h22q3 0 4 3l5 11v9h-6v-4H36v4z"/>
        <g class="g-panel">
          <rect x="14" y="16" width="72" height="50"/>
          <path d="M14 28.5H86M14 41H86M14 53.5H86"/>
        </g>
      </g>
      <path class="g-frame" d="M12 67V14H88V67"/>
    </svg></div>
    <div class="th-row"><div class="th-now"><b></b><span></span></div></div></div>`;
  el.querySelector('.t-name').textContent = config.garage.name || 'Garage Door';
  // Only the left part works the door; the camera beside it is a separate touch area.
  bindPress(el.querySelector('.g-control'), { onTap: pressGarage });
  if (cam) el.appendChild(garageCamera(cam.entity_id));
  paintGarage(el);
  return el;
}

/** The garage camera's picture: every 10 seconds, every 3 while the door is open or moving. */
function garageCamera(id) {
  const el = h('div', 'g-cam', '<img alt=""><i class="mdi mdi-cctv"></i><span class="live-dot"></span>');
  const img = el.querySelector('img');
  let last = 0;
  let loading = false;
  const refresh = () => {
    const s = state(id);
    const onScreen = !document.hidden && store.pages[store.pageIndex]?.type === 'home';
    const down = !s || s.state === 'unavailable' || !s.attributes.entity_picture;
    el.classList.toggle('down', down);
    const gap = ['closed', 'down'].includes(garageStatus()) ? 10_000 : 3000;
    if (down || !onScreen || (loading && Date.now() - last < 15_000) || Date.now() - last < gap - 100) return;
    last = Date.now();
    loading = true;
    // Load it out of sight first, so the old picture stays until the new one is ready.
    const next = new Image();
    next.onload = () => { loading = false; img.src = next.src; el.classList.add('ready'); };
    next.onerror = () => { loading = false; };
    next.src = cameraUrl(s);
  };
  refresh();
  every(1000, refresh);
  bindPress(el, { onTap: () => openSheet(id), onLong: () => openSheet(id) });
  return el;
}

const GARAGE_TEXT = { open: 'Open', closed: 'Closed', opening: 'Opening…', closing: 'Closing…', down: 'No Response' };
function paintGarage(only) {
  const els = only instanceof Element ? [only] : document.querySelectorAll('[data-kind="garage"]');
  if (!config.garage || !els.length) return;
  const status = garageStatus();
  const { measured } = garageNow();
  const remembered = status !== 'down' && !measured;
  const armed = Date.now() < garageRun.armed && garageRun.armedFor === `${status} ${measured}`;
  const active = status !== 'closed' && status !== 'down';
  els.forEach((el) => {
    for (const s of Object.keys(GARAGE_TEXT)) el.classList.toggle(`is-${s}`, s === status);
    el.classList.toggle('unavailable', status === 'down');
    el.classList.toggle('moving', status === 'opening' || status === 'closing');
    el.classList.toggle('armed', armed);
    el.classList.toggle('remembered', remembered);
    el.classList.toggle('tinted', active);
    if (active) el.style.setProperty('--temp', '#FF9F0A');
    el.querySelector('.th-now b').textContent = armed ? `Tap to ${status === 'open' ? 'close' : 'open'}` : GARAGE_TEXT[status];
    el.querySelector('.th-now span').textContent = remembered ? 'last known' : '';
  });
}

function sceneTile(e) {
  const id = e.entity_id;
  const el = h('div', 'tile glass acc scene');
  el.innerHTML = `<div class="t-icon"><i class="mdi ${M.iconFor(e)}"></i></div><div class="t-name"></div><div class="t-sub">Scene</div>`;
  el.querySelector('.t-name').textContent = M.shortName(e, roomOf(id));
  bindPress(el, {
    onTap: () => {
      el.classList.add('flash');
      setTimeout(() => el.classList.remove('flash'), 1000);
      call(M.domainOf(id), 'turn_on', { entity_id: id });
    },
  });
  return el;
}

const timers = new Set();
function every(ms, fn) {
  const t = setInterval(fn, ms);
  timers.add(t);
  return t;
}

function cameraTile(e, cls = '') {
  const el = h('div', `tile cam ${cls}`);
  el.innerHTML = '<img alt=""><div class="cam-label"><span class="live-dot"></span><span></span></div>';
  el.querySelector('.cam-label span:last-child').textContent = M.shortName(e, '');
  const img = el.querySelector('img');
  let last = 0;
  // A new picture every 10 s, only while the tile is on screen (its page showing) and
  // no camera is open full size; on coming back into view, a fresh one straight away.
  const refresh = () => {
    const s = state(e.entity_id);
    el.classList.toggle('down', !s || s.state === 'unavailable');
    if (!s || document.hidden || document.querySelector('.camera-wrap') || Date.now() - last < 10_000) return;
    const r = el.getBoundingClientRect();
    if (!r.width || r.right <= 0 || r.left >= innerWidth || r.bottom <= 0 || r.top >= innerHeight) return;
    if (s.state === 'unavailable' || !s.attributes.entity_picture) return; // keep the last picture
    last = Date.now();
    img.src = cameraUrl(s);
  };
  requestAnimationFrame(refresh);
  every(1000, refresh);
  bindPress(el, { onTap: () => openSheet(e.entity_id), onLong: () => openSheet(e.entity_id) });
  return el;
}

function clockTile() {
  const el = h('div', 'tile glass analog');
  const ticks = Array.from({ length: 12 }, (_, i) => {
    const long = i % 3 === 0;
    return `<line x1="50" y1="${long ? 7 : 8}" x2="50" y2="${long ? 17 : 14}" transform="rotate(${i * 30} 50 50)" class="${long ? 'tick major' : 'tick'}"/>`;
  }).join('');
  el.innerHTML = `<svg viewBox="0 0 100 100">${ticks}
      <line class="hand hour" x1="50" y1="53" x2="50" y2="29"/>
      <line class="hand minute" x1="50" y1="54" x2="50" y2="14"/>
      <line class="hand second" x1="50" y1="58" x2="50" y2="11"/>
      <circle class="hub" cx="50" cy="50" r="2.4"/></svg>`;
  el.dataset.kind = 'analog';
  clockEls.add(el);
  return el;
}

const WEATHER = {
  'clear-night': ['weather-night', 'Clear'], cloudy: ['weather-cloudy', 'Cloudy'], fog: ['weather-fog', 'Fog'],
  hail: ['weather-hail', 'Hail'], lightning: ['weather-lightning', 'Storms'], 'lightning-rainy': ['weather-lightning-rainy', 'Storms'],
  partlycloudy: ['weather-partly-cloudy', 'Partly Cloudy'], pouring: ['weather-pouring', 'Heavy Rain'], rainy: ['weather-rainy', 'Rain'],
  snowy: ['weather-snowy', 'Snow'], 'snowy-rainy': ['weather-snowy-rainy', 'Sleet'], sunny: ['weather-sunny', 'Sunny'],
  windy: ['weather-windy', 'Windy'], 'windy-variant': ['weather-windy-variant', 'Windy'], exceptional: ['alert-circle-outline', 'Alert'],
};
const weatherInfo = (e) => WEATHER[e?.state] || ['weather-partly-cloudy', M.titleCase(e?.state || '')];

function weatherTile(e) {
  const el = h('div', 'tile glass weather');
  el.dataset.kind = 'weather';
  el.dataset.entity = e.entity_id;
  el.innerHTML = '<i class="mdi w-icon"></i><div class="w-temp"></div><div class="t-sub w-cond"></div>';
  paint(el);
  track(e.entity_id, el);
  return el;
}

function paintWeather(el, e) {
  if (!e) return;
  const [icon, label] = weatherInfo(e);
  el.querySelector('.w-icon').className = `mdi w-icon mdi-${icon}`;
  el.querySelector('.w-temp').textContent = e.attributes.temperature != null ? `${Math.round(e.attributes.temperature)}°` : '';
  el.querySelector('.w-cond').textContent = label;
}

const PAINTERS = { acc: paintAcc, thermo: paintThermo, weather: paintWeather, heatcell: paintHeatCell };

function tileFor(e, { showRoom }) {
  switch (M.domainOf(e.entity_id)) {
    case 'scene':
    case 'script': return sceneTile(e);
    case 'camera': return cameraTile(e);
    default: return accessoryTile(e, { showRoom });
  }
}

/* ---------------- faces / pages ---------------- */

const clockEls = new Set();

function buildPages() {
  const pages = [];
  for (const face of config.faces) {
    if (face === 'clock') pages.push({ id: 'clock', type: 'clock', label: 'Clock' });
    else if (face === 'home') pages.push({ id: 'home', type: 'home', label: config.title });
    else if (face === 'rooms') rooms().forEach((r) => pages.push({ id: `room:${r.id}`, type: 'room', areaId: r.id, label: r.name }));
    else if (face === 'cameras' && cameras().length) pages.push({ id: 'cameras', type: 'cameras', label: 'Cameras' });
    else if (face === 'health' && healthEnabled()) pages.push({ id: 'health', type: 'health', label: 'Health' });
    else if (face === 'shopping' && shoppingEnabled()) pages.push({ id: 'shopping', type: 'shopping', label: 'Shopping' });
    else if (CATEGORY_FACES[face] && categoryHasContent(face)) pages.push({ id: face, type: 'category', cat: face, label: CATEGORY_FACES[face].label });
  }
  if (!pages.length) pages.push({ id: 'home', type: 'home', label: config.title });
  return pages;
}

/* Faces by type of accessory (Climate, Lights, Security…) rather than by room. */
const CATEGORY_FACES = {
  climate: { label: 'Climate', icon: 'mdi-thermometer' },
  lights: { label: 'Lights', icon: 'mdi-lightbulb' },
  security: { label: 'Security', icon: 'mdi-lock' },
  media: { label: 'Speakers & TVs', icon: 'mdi-television-speaker' },
  water: { label: 'Water', icon: 'mdi-water' },
  other: { label: 'Other', icon: 'mdi-dots-grid' },
};
const PAGE_ICONS = { clock: 'mdi-clock-outline', home: 'mdi-home', cameras: 'mdi-cctv', room: 'mdi-door-open', health: 'mdi-heart-pulse', shopping: 'mdi-cart-outline' };
const pageIcon = (p) => (p.type === 'category' ? CATEGORY_FACES[p.cat].icon : PAGE_ICONS[p.type]);

function roomRank() {
  const order = rooms().map((r) => r.id);
  return (e) => {
    const i = order.indexOf(areaOfEntity(e.entity_id) || '__none');
    return i === -1 ? 999 : i;
  };
}

function categoryEntities(cat) {
  const rank = roomRank();
  return tileEntities()
    .filter((e) => (cat === 'other' ? M.categoryOf(e) == null : M.categoryOf(e) === cat))
    .sort((a, b) => (a.state === 'unavailable') - (b.state === 'unavailable') || rank(a) - rank(b) || byImportance(a, b));
}

/** Rooms that have a temperature or humidity sensor, for the Climate face. */
function climateSensorAreas() {
  const ids = new Set();
  allVisible().forEach((e) => {
    if (M.domainOf(e.entity_id) === 'sensor' && ['temperature', 'humidity'].includes(e.attributes.device_class) && !Number.isNaN(parseFloat(e.state))) {
      ids.add(areaOfEntity(e.entity_id) || '__none');
    }
  });
  const order = rooms().map((r) => r.id);
  return [...ids].sort((a, b) => (order.indexOf(a) + 1 || 999) - (order.indexOf(b) + 1 || 999));
}

function categoryHasContent(cat) {
  return categoryEntities(cat).length > 0 || (cat === 'climate' && climateSensorAreas().length > 0);
}

function categorySummaryText(cat) {
  if (cat === 'other') {
    const n = categoryEntities('other').filter((e) => M.isOn(e) && e.state !== 'unavailable').length;
    return n ? `${n} on` : 'All off';
  }
  const members = allVisible().filter((e) => M.categoryOf(e) === cat);
  return M.categorySummary(cat, members).text;
}

function categoryTiles(cat) {
  const out = [];
  const list = categoryEntities(cat);
  if (cat === 'climate') {
    const groupRank = (e) => (groupIds().indexOf(e.entity_id) + 1 || 999);
    const thermos = list.filter((e) => M.domainOf(e.entity_id) === 'climate')
      .sort((a, b) => groupRank(a) - groupRank(b)); // the big tiles first, in config order
    const inStack = new Set(thermos.filter((e) => isGroup(e.entity_id)).flatMap((e) => groupCompanions(e.entity_id).map((c) => c.entity_id)));
    const lastRank = (e) => config.climateLast.indexOf(areaOfEntity(e.entity_id));
    const shown = thermos.filter((e) => !inStack.has(e.entity_id));
    shown.filter((e) => lastRank(e) === -1).forEach((e) => out.push(thermostatTile(e, { compact: true })));
    list.filter((e) => M.domainOf(e.entity_id) !== 'climate').forEach((e) => out.push(accessoryTile(e, { showRoom: 'both' })));
    const covered = new Set(thermos.flatMap((e) => (isGroup(e.entity_id) ? groupMembers(e.entity_id) : [e]))
      .map((e) => areaOfEntity(e.entity_id) || '__none'));
    climateSensorAreas().filter((a) => !covered.has(a)).forEach((a) => out.push(roomClimateTile(a)));
    shown.filter((e) => lastRank(e) !== -1).sort((a, b) => lastRank(a) - lastRank(b))
      .forEach((e) => out.push(thermostatTile(e, { compact: true })));
    return out;
  }
  if (cat === 'lights' && list.length > 1) out.push(allOffTile());
  list.forEach((e) => out.push(accessoryTile(e, { showRoom: 'both' })));
  return out;
}

/** Temperature and humidity for one room, styled like a thermostat without the arrows. */
function roomClimateTile(areaId) {
  const el = h('div', 'tile glass thermo compact reading');
  el.dataset.kind = 'roomclimate';
  el.dataset.area = areaId;
  el.innerHTML = '<div class="th-top"><div class="t-name"></div></div><div class="th-temp"></div><div class="th-row"><div class="th-now"><b></b><span></span></div></div>';
  paintRoomClimate(el);
  return el;
}

function paintRoomClimate(el) {
  const areaId = el.dataset.area;
  const inArea = allVisible().filter((e) => M.domainOf(e.entity_id) === 'sensor' && (areaOfEntity(e.entity_id) || '__none') === areaId);
  const temp = inArea.find((e) => e.attributes.device_class === 'temperature' && !Number.isNaN(parseFloat(e.state)));
  const hum = inArea.find((e) => e.attributes.device_class === 'humidity' && !Number.isNaN(parseFloat(e.state)));
  const humidity = hum ? `${Math.round(parseFloat(hum.state))}%` : '';
  const big = el.querySelector('.th-temp');
  big.textContent = temp ? oneDecimal(temp.state).replace('-', '−') : humidity || '–';
  big.classList.toggle('long', big.textContent.length > 4);
  el.querySelector('.t-name').textContent = config.sensorLabels[areaId] || areaName(areaId);
  el.querySelector('.th-now b').textContent = temp && hum ? humidity : hum ? 'Humidity' : 'Temperature';
}

function lightsOn() {
  return categoryEntities('lights').filter((e) => M.domainOf(e.entity_id) === 'light' && M.isOn(e) && e.state !== 'unavailable');
}

function allOffTile() {
  const el = h('div', 'tile glass acc alloff');
  el.dataset.kind = 'alloff';
  el.innerHTML = '<div class="t-icon"><i class="mdi mdi-lightbulb-group-off-outline"></i></div><div class="t-name">All Off</div><div class="t-sub"></div>';
  bindPress(el, {
    onTap: () => {
      const ids = lightsOn().map((e) => e.entity_id);
      if (!ids.length) return;
      el.classList.add('bump');
      setTimeout(() => el.classList.remove('bump'), 220);
      call('light', 'turn_off', { entity_id: ids });
    },
  });
  paintAllOff(el);
  return el;
}

function paintAllOff(el) {
  const n = lightsOn().length;
  el.querySelector('.t-sub').textContent = n ? `${n} light${n === 1 ? '' : 's'} on` : 'All lights off';
  el.classList.toggle('dim', n === 0);
}

function primaryThermostat() {
  const chosen = config.primaryThermostat && state(config.primaryThermostat);
  if (chosen) return state(groupsWith(config.primaryThermostat)[0]) || chosen;
  const all = tileEntities().filter((e) => M.domainOf(e.entity_id) === 'climate');
  return all.find((e) => e.state !== 'unavailable') || all[0] || null;
}

/** Every room with heating, in Climate-face order. Each entry is one cell of the Home face's
 *  Heating section: [{ units: [thermostat, …companions] }] or [{ area }] for sensor-only rooms. */
function heatingItems() {
  const list = categoryEntities('climate');
  const groupRank = (e) => (groupIds().indexOf(e.entity_id) + 1 || 999);
  const thermos = list.filter((e) => M.domainOf(e.entity_id) === 'climate').sort((a, b) => groupRank(a) - groupRank(b));
  const inStack = new Set(thermos.filter((e) => isGroup(e.entity_id)).flatMap((e) => groupCompanions(e.entity_id).map((c) => c.entity_id)));
  const lastRank = (e) => config.climateLast.indexOf(areaOfEntity(e.entity_id));
  const shown = thermos.filter((e) => !inStack.has(e.entity_id));
  const out = [];
  const push = (e) => out.push({ units: [e, ...(isGroup(e.entity_id) ? groupCompanions(e.entity_id) : [])] });
  shown.filter((e) => lastRank(e) === -1).forEach(push);
  const covered = new Set(thermos.flatMap((e) => (isGroup(e.entity_id) ? groupMembers(e.entity_id) : [e])).map((e) => areaOfEntity(e.entity_id) || '__none'));
  climateSensorAreas().filter((a) => !covered.has(a)).forEach((area) => out.push({ area }));
  shown.filter((e) => lastRank(e) !== -1).sort((a, b) => lastRank(a) - lastRank(b)).forEach(push);
  return out;
}

const shortRoom = (name) => String(name || '').replace(/bedroom/i, 'Bed').replace(/bathroom/i, 'Bath');

/**
 * Home face: all the heating in one section, a cell per room with − / + for its temperature.
 * A room with a thermostat group or a companion (bedroom + its bathroom) gets a double-width
 * cell: the room's temperature on top, a reading per thermostat underneath, and the companion
 * as a small chip with its own − / +. Rooms with only a sensor (Outside) go in the header.
 * Tap a room for the full controls.
 */
function heatingSection() {
  const items = heatingItems();
  if (!items.some((x) => x.units)) return null;
  const el = h('div', 'tile glass heat-section');
  el.innerHTML = '<div class="hs-head"><i class="mdi mdi-fire"></i><span>Heating</span><em class="hs-outside"></em><span class="hs-sun"></span><small></small></div><div class="hs-grid"></div>';
  const grid = el.querySelector('.hs-grid');
  const outside = el.querySelector('.hs-outside');
  let slots = 0;
  items.forEach(({ units, area }) => {
    if (area) {
      const r = h('span', 'hs-reading', '<b></b><span></span>');
      r.dataset.kind = 'heatreading';
      r.dataset.area = area;
      outside.appendChild(r);
      paintHeatReading(r);
      return;
    }
    const [main, ...companions] = units;
    const wide = isGroup(main.entity_id) || companions.length > 0;
    const c = h('div', `hs-cell${wide ? ' wide' : ''}`);
    const u = heatUnit(main, { wide });
    c.appendChild(u);
    if (wide) companions.forEach((x) => u.querySelector('.hs-bottom').appendChild(heatUnit(x, { chip: true })));
    slots += wide ? 2 : 1;
    grid.appendChild(c);
  });
  grid.style.setProperty('--hs-cols', Math.max(3, Math.ceil(slots / 2)));
  paintHeatBatteries(el);
  paintHeatHead(el);
  return el;
}

/** One thermostat: name, target with its − / + pill, and the room now. A chip is the small
 *  companion version (the bathroom inside its bedroom's cell). */
function heatUnit(e, { wide = false, chip = false } = {}) {
  const id = e.entity_id;
  const u = h('div', `hs-unit${chip ? ' chip' : ''}`);
  u.dataset.kind = 'heatcell';
  u.dataset.entity = id;
  if (wide) u.dataset.wide = '1';
  // ∨ target ∧ : arrows either side of the temperature, as on the full-size thermostat tiles.
  const ctl = '<div class="hs-ctl"><button class="hs-btn" data-dir="-1" aria-label="Lower"><i class="mdi mdi-chevron-down"></i></button>'
    + '<div class="hs-temp"></div><button class="hs-btn" data-dir="1" aria-label="Raise"><i class="mdi mdi-chevron-up"></i></button></div>';
  u.innerHTML = wide
    ? `<div class="hs-name"></div>${ctl}<div class="hs-bottom"><div class="hs-members"></div></div>`
    : `<div class="hs-name"></div>${ctl}<div class="hs-now"></div>`; // chips too: target with arrows, then what it is now
  u.querySelectorAll('.hs-btn').forEach((b) => b.addEventListener('click', (ev) => {
    ev.stopPropagation();
    stepTarget(u, id, Number(b.dataset.dir));
  }));
  u.addEventListener('click', (ev) => {
    if (ev.target.closest('.hs-unit') !== u) return; // a chip inside handles its own tap
    openSheet(id);
  });
  track(id, u);
  paint(u);
  return u;
}

function stepTarget(el, id, dir) {
  const s = state(id);
  if (!s || s.state === 'unavailable' || s.state === 'off' || s.attributes.temperature == null) { openSheet(id); return; }
  const a = s.attributes;
  const step = a.target_temp_step || (a.temperature_unit === '°F' || (a.max_temp || 0) > 50 ? 1 : 0.5);
  if (el._pending != null && Date.now() - el._pendingAt > 5000) el._pending = null;
  const base = el._pending ?? a.temperature;
  el._pending = Math.round(Math.min(a.max_temp ?? 99, Math.max(a.min_temp ?? 0, base + step * dir)) * 10) / 10;
  el._pendingAt = Date.now();
  paint(el);
  clearTimeout(el._sendTimer);
  el._sendTimer = setTimeout(() => call('climate', 'set_temperature', { entity_id: id, temperature: el._pending }), 700);
}

function paintHeatCell(u, e) {
  if (!e) return;
  const a = e.attributes;
  const group = isGroup(e.entity_id);
  const down = e.state === 'unavailable';
  const off = e.state === 'off';
  if (u._pending != null && (Date.now() - u._pendingAt > 5000 || a.temperature === u._pending)) u._pending = null;
  const target = u._pending ?? a.temperature;
  const heating = !down && M.hvacAction(e) === 'heating';
  u.classList.toggle('heating', heating);
  u.classList.toggle('dim', down || off);
  u.classList.toggle('pending', u._pending != null);
  const title = thermostatTitle(e);
  const nameEl = u.querySelector('.hs-name');
  nameEl.textContent = u.classList.contains('chip') ? (/bath/i.test(title) ? 'Bath' : shortRoom(title))
    : u.dataset.wide ? title : shortRoom(title);
  // A flame on the radiator that is heating, so it stands out inside an orange room.
  if (heating && !u.dataset.wide) nameEl.prepend(h('i', 'mdi mdi-fire hs-flame'));

  u.querySelector('.hs-temp').textContent = down ? '–' : off ? 'Off'
    : group && a.mixed && u._pending == null ? `${bigTemp(a.target_temp_low)}–${bigTemp(a.target_temp_high)}` : bigTemp(target);
  u.querySelectorAll(':scope > .hs-ctl .hs-btn').forEach((b) => { b.disabled = down || off; });
  if (u.dataset.wide) {
    const readings = group ? groupReadings(e.entity_id)
      : [{ id: e.entity_id, name: 'Now', temp: a.current_temperature != null ? `${oneDecimal(a.current_temperature)}°` : '–', heating }];
    u.querySelector('.hs-members').replaceChildren(...readings.map((m) => {
      const col = h('div', `hs-member${m.heating ? ' heating' : ''}`, '<span></span><b></b>');
      col.querySelector('span').textContent = m.name;
      if (m.heating) col.querySelector('span').prepend(h('i', 'mdi mdi-fire hs-flame'));
      if (m.id) { const line = h('div', 'hs-batline'); addBattery(line, m.id); col.prepend(line); } // its own line at the top
      col.querySelector('b').textContent = m.temp;
      return col;
    }));
  } else {
    const now = u.querySelector('.hs-now');
    now.textContent = down ? 'No response' : a.current_temperature != null ? `${oneDecimal(a.current_temperature)}°` : '';
    // Battery: always on its own line at the top, above the name.
    u.querySelector(':scope > .hs-batline')?.remove();
    if (batteryFor(e.entity_id)) {
      const line = h('div', 'hs-batline');
      addBattery(line, e.entity_id);
      u.querySelector(':scope > .hs-name').before(line);
    }
  }
  const sec = u.closest('.heat-section');
  if (sec) paintHeatHead(sec);
}

function paintHeatReading(c) {
  const areaId = c.dataset.area;
  const inArea = allVisible().filter((e) => M.domainOf(e.entity_id) === 'sensor' && (areaOfEntity(e.entity_id) || '__none') === areaId);
  const temp = inArea.find((e) => e.attributes.device_class === 'temperature' && !Number.isNaN(parseFloat(e.state)));
  const hum = inArea.find((e) => e.attributes.device_class === 'humidity' && !Number.isNaN(parseFloat(e.state)));
  c.querySelector('span').textContent = config.sensorLabels[areaId] || areaName(areaId);
  const ws = config.weatherStation;
  const station = ws && areaOfEntity(ws.pressure || ws.trend || ws.temperature) === areaId;
  const p = station && ws.pressure ? parseFloat(state(ws.pressure)?.state) : NaN;
  const text = [temp ? `${oneDecimal(temp.state).replace('-', '−')}°` : '', hum ? `${Math.round(parseFloat(hum.state))}%` : '', Number.isFinite(p) ? `${Math.round(p)} hPa` : '']
    .filter(Boolean).join(' · ') || '–';
  const icon = station && stationIcon();
  const b = c.querySelector('b');
  b.innerHTML = icon ? `<i class="mdi mdi-${icon}"></i> ` : '';
  b.append(text);
  const sun = c.closest('.heat-section')?.querySelector('.hs-sun');
  if (sun) { const html = sunHtml(); if (sun.innerHTML !== html) sun.innerHTML = html; }
}

/* ---------------- thermostat batteries ---------------- */

// Battery colours: green above 50%, yellow 21–50%, red 20% and under.
const BATTERY_OK = 50;
const BATTERY_LOW = 20;

/** The battery sensor of a thermostat: same device, or (no registry, e.g. demo) same name. */
function batteryFor(id) {
  const all = Object.values(store.states).filter((x) => M.domainOf(x.entity_id) === 'sensor'
    && x.attributes.device_class === 'battery' && Number.isFinite(parseFloat(x.state)));
  const device = store.entityDevice[id];
  const stem = id.split('.')[1];
  return (device && all.find((x) => store.entityDevice[x.entity_id] === device))
    || all.find((x) => x.entity_id.split('.')[1].startsWith(`${stem}_batt`)) || null;
}

/** Every thermostat in the heating section with a battery: [{ id, name, pct }], emptiest first. */
function heatBatteries() {
  const ids = heatingItems().flatMap((x) => x.units || []).flatMap((e) => (isGroup(e.entity_id) ? groupConfig(e.entity_id).entities : [e.entity_id]));
  return [...new Set(ids)].map((id) => {
    const b = batteryFor(id);
    const name = (state(id)?.attributes.friendly_name || id).replace(/^(radiator|ufh|thermostat)\s+/i, '');
    return b ? { id, name, pct: Math.round(parseFloat(b.state)) } : null;
  }).filter(Boolean).sort((a, b) => a.pct - b.pct);
}

const batteryIcon = (pct) => (pct <= 10 ? 'mdi-battery-alert-variant-outline' : pct >= 95 ? 'mdi-battery' : `mdi-battery-${Math.max(10, Math.round(pct / 10) * 10)}`);
const batteryLevel = (pct) => (pct <= BATTERY_LOW ? 'red' : pct <= BATTERY_OK ? 'yellow' : 'green');

/** "87%" after a thermostat's name, orange or red when it's getting low. */
function addBattery(el, id) {
  const b = batteryFor(id);
  if (!b) return;
  const pct = Math.round(parseFloat(b.state));
  const span = h('em', `hs-bat ${batteryLevel(pct)}`, `<i class="mdi ${batteryIcon(pct)}"></i>${pct}%`);
  span.title = `Battery ${pct}%`;
  el.append(span);
}

/** Header: the emptiest thermostat battery; each room cell: a warning when its battery is low. */
/** Other battery devices (config.batteries): [{ id, name, pct, charging }], emptiest first. */
function otherBatteries() {
  return (config.batteries || []).map((b) => {
    const e = state(b.entity);
    const pct = Math.round(parseFloat(e?.state));
    if (!Number.isFinite(pct)) return null;
    return { id: b.entity, name: b.name || e.attributes.friendly_name, pct, charging: b.charging && state(b.charging)?.state === 'on' };
  }).filter(Boolean).sort((a, b) => a.pct - b.pct);
}

function paintHeatBatteries(sec) {
  const list = heatBatteries();
  // The % next to each name: repaint the cells when a reading has changed.
  const key = list.map((x) => `${x.id}=${x.pct}`).join();
  if (sec.dataset.batt !== undefined && sec.dataset.batt !== key) sec.querySelectorAll('.hs-unit').forEach((u) => paint(u));
  sec.dataset.batt = key;
}

/** The battery pill next to the page bar: the emptiest battery of all. Tap for the list. */
function paintBattPill() {
  const btn = document.querySelector('#dots .dot-batt');
  if (!btn) return;
  const all = [...heatBatteries(), ...otherBatteries().filter((x) => !x.charging)].sort((a, b) => a.pct - b.pct);
  btn.hidden = !all.length;
  if (!all.length) return;
  const low = all[0];
  const html = `<i class="mdi ${batteryIcon(low.pct)}"></i>${low.pct}%`;
  btn.className = `dot-batt ${batteryLevel(low.pct)}`;
  if (btn.innerHTML !== html) btn.innerHTML = html;
  btn.title = `Lowest battery: ${low.name} ${low.pct}%`;
}

/** All thermostat batteries, emptiest first. */
function openBatteries() {
  openPanel('Batteries', (body) => {
    const wrap = h('div', 'batt-list');
    const row = (x) => {
      const r = h('div', `batt-row ${x.charging ? 'green' : batteryLevel(x.pct)}`, `<i class="mdi ${x.charging ? 'mdi-battery-charging' : batteryIcon(x.pct)}"></i><span class="batt-name"></span><div class="batt-bar"><span style="width:${x.pct}%"></span></div><b>${x.pct}%</b>`);
      r.querySelector('.batt-name').textContent = x.name;
      if (x.charging) r.title = `${x.name} is charging`; // the charging icon says it
      return r;
    };
    const section = (title, items) => {
      if (!items.length) return;
      wrap.appendChild(h('div', 'batt-head', title));
      items.forEach((x) => wrap.appendChild(row(x)));
    };
    section('Thermostats', heatBatteries());
    section('Other devices', otherBatteries());
    const note = h('div', 'batt-note');
    note.textContent = `Green above ${BATTERY_OK}%, yellow ${BATTERY_LOW + 1}–${BATTERY_OK}%, red at ${BATTERY_LOW}% or less.`;
    wrap.appendChild(note);
    body.appendChild(wrap);
  });
}

function paintHeatHead(sec) {
  const n = sec.querySelectorAll('.hs-unit.heating').length;  // rooms and chips heating
  const small = sec.querySelector('.hs-head small');
  small.textContent = n ? `${n} on` : 'All off';
  small.title = n ? `${n} heating` : 'Not heating';
  sec.classList.toggle('active', n > 0);
}

/** Room for the slim forecast bar above the Home tiles. */
function stripFits() { return !!store.strip; }

function homeTiles() {
  if (config.homeShows === 'heating') {
    const section = heatingSection();
    const heating = section ? [section] : [];
    if (heating.length) {
      const pairs = [...(config.garage ? [garageTile()] : []), ...(musicEnabled() ? [musicTile()] : []), ...(appliancesEnabled() ? [appliancesTile()] : []), ...(tvsEnabled() ? [tvTile()] : []), ...(networkEnabled() ? [networkTile()] : [])];
      // The forecast: a slim bar across the top when the screen has height to spare (an iPad on
      // "More Space"); else a tile if there are free places; never pushing the page past the bottom.
      if (weatherEnabled() && stripFits()) { store.homeStrip = true; return [...heating, ...pairs]; }
      const cols = Number(getComputedStyle(document.documentElement).getPropertyValue('--cols')) || 6;
      const free = store.capacity - 8 - pairs.length * 2;
      const wide = Math.min(3, cols);
      return [...heating, ...pairs, ...(free >= wide && weatherEnabled() ? [forecastTile({ tall: free >= wide * 2 })] : [])];
    }
  }
  const out = [];
  const thermo = primaryThermostat();
  if (thermo) out.push(thermostatTile(thermo));
  out.push(clockTile());
  const cams = cameras();
  if (cams[0]) out.push(cameraTile(cams[0]));
  const w = weatherEntity();
  if (w) out.push(weatherTile(w));

  const favs = config.favorites.map(state).filter(Boolean).filter((e) => visible(e));
  if (favs.length) {
    favs.forEach((e) => out.push(tileFor(e, { showRoom: true })));
    return out;
  }
  // Automatic: fill exactly one screen, like a HomeView face (no scrolling).
  const used = out.reduce((n, el) => n + (el.classList.contains('span2') ? 4 : 1), 0);
  let free = Math.max(0, store.capacity - used);
  scenes().slice(0, Math.min(2, free)).forEach((s) => { out.push(sceneTile(s)); free -= 1; });
  tileEntities()
    .filter((e) => e.entity_id !== thermo?.entity_id && e.state !== 'unavailable')
    .filter((e) => ['lock', 'light', 'cover', 'fan', 'switch', 'media_player', 'valve', 'climate'].includes(M.domainOf(e.entity_id)))
    .sort(byImportance)
    .slice(0, free)
    .forEach((e) => out.push(accessoryTile(e, { showRoom: true })));
  return out;
}

function roomTiles(room) {
  const out = [];
  const areaId = room.id === '__none' ? null : room.id;
  const climates = room.entities.filter((e) => M.domainOf(e.entity_id) === 'climate');
  if (climates[0]) out.push(thermostatTile(climates[0]));
  if (areaId) cameras(areaId).forEach((c) => out.push(cameraTile(c)));
  if (areaId) scenes(areaId).forEach((s) => out.push(sceneTile(s)));
  room.entities.filter((e) => e !== climates[0]).forEach((e) => out.push(accessoryTile(e, { showRoom: false })));
  return out;
}

function renderPage(page) {
  const sec = h('section', `page page-${page.type}`);
  sec.dataset.page = page.id;

  if (page.type === 'clock') {
    sec.innerHTML = `
      <div class="photo-layer"></div>
      <div class="big-clock"><span class="hh"></span><span class="mm"></span></div>
      <div class="clock-info"><div class="ci-date"></div><div class="ci-weather"></div></div>
      <div class="clock-side"><div class="cs-people"></div><div class="cs-sun"></div></div>`;
    bindPress(sec, { onTap: () => goToPage(store.pages.findIndex((p) => p.type !== 'clock')) });
    setupPhotos(sec.querySelector('.photo-layer'));
    return sec;
  }

  const inner = h('div', 'page-inner');
  sec.appendChild(inner);

  if (page.type === 'category') {
    const head = h('header', 'page-head');
    head.innerHTML = '<h1></h1><div class="page-sub"></div>';
    head.querySelector('h1').textContent = page.label;
    const sub = head.querySelector('.page-sub');
    sub.dataset.cat = page.cat;
    sub.textContent = categorySummaryText(page.cat);
    inner.appendChild(head);
  }

  if (page.type === 'room') {
    const head = h('header', 'page-head');
    head.innerHTML = '<h1></h1><div class="page-sub" data-area=""></div>';
    head.querySelector('h1').textContent = page.label;
    const sub = head.querySelector('.page-sub');
    sub.dataset.area = page.areaId;
    sub.textContent = roomSummary(page.areaId);
    inner.appendChild(head);
  }

  const grid = h('div', 'grid');
  inner.appendChild(grid);

  if (page.type === 'home') {
    store.homeStrip = false;
    homeTiles().forEach((t) => grid.appendChild(t));
    if (store.homeStrip) inner.insertBefore(weatherStrip(), grid);
  } else if (page.type === 'category') categoryTiles(page.cat).forEach((t) => grid.appendChild(t));
  else if (page.type === 'room') {
    const room = rooms().find((r) => r.id === page.areaId);
    if (room) roomTiles(room).forEach((t) => grid.appendChild(t));
  } else if (page.type === 'cameras') {
    const head = h('header', 'page-head', '<h1>Cameras</h1>');
    inner.insertBefore(head, grid);
    grid.className = 'cam-grid';
    cameras().slice(0, 9).forEach((c) => grid.appendChild(cameraTile(c)));
  } else if (page.type === 'health') {
    const head = h('header', 'page-head', '<h1>Health</h1><div class="page-sub">From Apple Health</div>');
    inner.insertBefore(head, grid);
    grid.className = 'hl-grid';
    healthCards(grid);
  } else if (page.type === 'shopping') {
    const head = h('header', 'page-head', '<h1>Shopping</h1><div class="page-sub"></div>');
    inner.insertBefore(head, grid);
    grid.className = 'sh-page';
    shoppingPage(grid);
  }
  return sec;
}

function render() {
  keepShoppingDraft(); // before the page it is typed on is replaced
  tileEls.clear();
  clockEls.clear();
  timers.forEach(clearInterval);
  timers.clear();

  const currentId = store.pages[store.pageIndex]?.id || sessionPage();
  store.pages = buildPages();
  const pager = $('#pager');
  pager.innerHTML = '';
  store.pages.forEach((p) => pager.appendChild(renderPage(p)));
  renderDots();
  tickClock();
  let idx = store.pages.findIndex((p) => p.id === currentId);
  if (idx === -1) idx = Math.max(0, store.pages.findIndex((p) => p.type === 'home'));
  goToPage(idx, false);
  restoreShoppingDraft(); // last: only an element in the document can take the focus
}

function sessionPage() {
  try { return sessionStorage.getItem('hd.page') || config.startFace; } catch { return config.startFace; }
}

function renderDots() {
  const dots = $('#dots');
  dots.innerHTML = '';
  store.pages.forEach((p, i) => {
    const b = h('button', 'dot', `<i class="mdi ${pageIcon(p)}"></i>`);
    b.setAttribute('aria-label', p.label);
    b.title = p.label;
    b.addEventListener('click', () => goToPage(i));
    dots.appendChild(b);
  });
  const batt = h('button', 'dot-batt');
  batt.hidden = true;
  batt.setAttribute('aria-label', 'Batteries');
  batt.addEventListener('click', openBatteries);
  dots.appendChild(batt);
  paintBattPill();
  paintDots();
}

function paintDots() {
  [...$('#dots').querySelectorAll('.dot')].forEach((d, i) => d.classList.toggle('active', i === store.pageIndex));
  const page = store.pages[store.pageIndex];
  document.body.classList.toggle('on-clock', page?.type === 'clock');
}

function goToPage(i, smooth = true) {
  if (i < 0 || i >= store.pages.length) return;
  const pager = $('#pager');
  pager.scrollTo({ left: i * pager.clientWidth, behavior: smooth ? 'smooth' : 'auto' });
  setPageIndex(i);
}

function setPageIndex(i) {
  if (i === store.pageIndex && document.body.dataset.ready) return;
  store.pageIndex = i;
  document.body.dataset.ready = '1';
  try { sessionStorage.setItem('hd.page', store.pages[i]?.id || ''); } catch { /* ignore */ }
  paintDots();
}

/* ---------------- grid sizing ---------------- */

function layout() {
  const W = document.documentElement.clientWidth;
  const H = window.innerHeight;
  const pad = W < 600 ? 16 : 28;
  const gap = W < 600 ? 12 : 18;
  // As many columns as fit at about 140 px a tile (13" iPad: 8 across in landscape, 6 in portrait).
  const TILE = 140;
  const cols = Math.max(2, Math.min(8, Math.floor((W - pad * 2 + gap) / (TILE + gap))));
  const cell = Math.floor((W - pad * 2 - gap * (cols - 1)) / cols);
  const root = document.documentElement.style;
  root.setProperty('--cols', cols);
  root.setProperty('--cell', `${cell}px`);
  root.setProperty('--gap', `${gap}px`);
  root.setProperty('--pad', `${pad}px`);
  root.setProperty('--vh', `${H}px`);
  // How many tiles fit on one screen (between the top margin and the page dots).
  const usable = H - (pad + 30) - 76;
  const rows = Math.max(2, Math.floor((usable + gap) / (cell + gap)));
  const capacity = cols * rows;
  const spare = usable - (rows * cell + (rows - 1) * gap); // height left under the last row
  const strip = spare >= STRIP_H + gap;
  const changed = capacity !== store.capacity || strip !== store.strip;
  store.capacity = capacity;
  store.strip = strip;
  if (changed && store.pages.length) render();
  else goToPage(store.pageIndex, false);
}

/* ---------------- clock & photos ---------------- */

function use24h() {
  if (config.clock24h != null) return config.clock24h;
  const parts = new Intl.DateTimeFormat([], { hour: 'numeric' }).formatToParts(new Date());
  return !parts.some((p) => p.type === 'dayPeriod');
}

function tickClock() {
  const now = new Date();
  let hh = now.getHours();
  if (!use24h()) hh = hh % 12 || 12;
  const mm = String(now.getMinutes()).padStart(2, '0');
  const face = document.querySelector('.page-clock');
  if (face) {
    face.querySelector('.hh').textContent = use24h() ? String(hh).padStart(2, '0') : String(hh);
    face.querySelector('.mm').textContent = mm;
    face.querySelector('.ci-date').textContent = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
    const w = weatherEntity();
    face.querySelector('.ci-weather').innerHTML = '';
    const station = config.weatherStation && num(config.weatherStation.temperature) != null;
    if (station) {
      paintStation(face.querySelector('.ci-weather'));
    } else if (w) {
      const [icon, label] = weatherInfo(w);
      face.querySelector('.ci-weather').innerHTML = `<i class="mdi mdi-${icon}"></i> <span></span>`;
      face.querySelector('.ci-weather span').textContent = `${w.attributes.temperature != null ? `${Math.round(w.attributes.temperature)}° ` : ''}${label}`;
    }
    paintClockSide(face);
  }
  const sec = now.getSeconds();
  const min = now.getMinutes() + sec / 60;
  const hour = (now.getHours() % 12) + min / 60;
  clockEls.forEach((el) => {
    el.querySelector('.hour').setAttribute('transform', `rotate(${hour * 30} 50 50)`);
    el.querySelector('.minute').setAttribute('transform', `rotate(${min * 6} 50 50)`);
    el.querySelector('.second').setAttribute('transform', `rotate(${sec * 6} 50 50)`);
  });
}

const num = (id) => {
  const v = parseFloat(state(id)?.state);
  return Number.isFinite(v) ? v : null;
};

/** The weather station's trend as an icon (sunny, cloudy, rainy…); a moon at night when clear. */
function stationIcon() {
  const trend = String(state(config.weatherStation?.trend)?.state || '').toLowerCase();
  if (!trend || ['unknown', 'unavailable'].includes(trend)) return null;
  const night = state('sun.sun')?.state === 'below_horizon'
    || (state('sensor.sun_next_rising') && Date.parse(state('sensor.sun_next_rising').state) < Date.parse(state('sensor.sun_next_setting')?.state));
  return /storm|thunder|lightning/.test(trend) ? 'weather-lightning' : /snow/.test(trend) ? 'weather-snowy'
    : /rain/.test(trend) ? 'weather-rainy' : /partly/.test(trend) ? 'weather-partly-cloudy' : /cloud/.test(trend) ? 'weather-cloudy'
      : /sun|clear/.test(trend) ? (night ? 'weather-night' : 'weather-sunny') : null;
}

/** Next sunrise, then next sunset: [{ icon, label, time }]. */
function sunTimes() {
  const fmt = (iso) => {
    const d = new Date(iso);
    return Number.isFinite(d.getTime()) ? d.toLocaleTimeString([], { hour: use24h() ? '2-digit' : 'numeric', minute: '2-digit', hour12: !use24h() }) : null;
  };
  return [[state('sensor.sun_next_rising'), 'mdi-weather-sunset-up', 'Sunrise'], [state('sensor.sun_next_setting'), 'mdi-weather-sunset-down', 'Sunset']]
    .filter(([e]) => e && fmt(e.state))
    .map(([e, icon, label]) => ({ icon, label, time: fmt(e.state) }));
}
const sunHtml = () => sunTimes().map((x) => `<span title="${x.label}"><i class="mdi ${x.icon}"></i> ${x.time}</span>`).join('');

/** The garden weather station on the clock face: trend icon, temperature, humidity, pressure. */
function paintStation(el) {
  const ws = config.weatherStation;
  if (!ws) return;
  const t = num(ws.temperature);
  if (t == null) return;
  const icon = stationIcon() || 'thermometer';
  const hum = num(ws.humidity); const p = num(ws.pressure);
  el.innerHTML = `<i class="mdi mdi-${icon}"></i> <span></span>`;
  el.querySelector('span').textContent = [`${Math.round(t)}°`, hum != null ? `${Math.round(hum)}%` : '', p != null ? `${Math.round(p)} hPa` : ''].filter(Boolean).join(' · ');
}

/** Bottom right of the clock face: who's home, and the next sunrise and sunset. */
function paintClockSide(face) {
  const sun = sunHtml();
  const sunEl = face.querySelector('.cs-sun');
  if (sunEl.innerHTML !== sun) sunEl.innerHTML = sun;
  const people = Object.values(store.states).filter((e) => M.domainOf(e.entity_id) === 'person' && visible(e))
    .sort((a, b) => (a.attributes.friendly_name || '').localeCompare(b.attributes.friendly_name || ''));
  const key = people.map((p) => `${p.entity_id}=${p.state}`).join();
  const pe = face.querySelector('.cs-people');
  if (pe.dataset.key === key) return;
  pe.dataset.key = key;
  pe.replaceChildren(...people.map((p) => {
    const home = p.state === 'home';
    const away = p.state === 'not_home' || p.state === 'unknown';
    const c = h('span', `cs-person${home ? ' home' : ''}`, `<i class="mdi ${home ? 'mdi-home' : 'mdi-map-marker-outline'}"></i> <b></b> <em></em>`);
    c.querySelector('b').textContent = p.attributes.friendly_name || p.entity_id.split('.')[1];
    c.querySelector('em').textContent = home ? 'Home' : away ? 'Away' : p.state;
    return c;
  }));
}

function setupPhotos(layer) {
  const photos = config.photos || [];
  if (!photos.length) return;
  let i = 0;
  const show = () => {
    const img = h('div', 'photo');
    img.style.backgroundImage = M.cssUrl(url(photos[i % photos.length]));
    layer.appendChild(img);
    requestAnimationFrame(() => img.classList.add('in'));
    const old = [...layer.children].slice(0, -1);
    setTimeout(() => old.forEach((o) => o.remove()), 1600);
    i += 1;
  };
  show();
  if (photos.length > 1) every(Math.max(10, config.photoSeconds) * 1000, show);
}

/* ---------------- live updates ---------------- */

let refreshQueued = false;
function queueRefresh() {
  if (refreshQueued) return;
  refreshQueued = true;
  requestAnimationFrame(() => {
    refreshQueued = false;
    document.querySelectorAll('.page-sub[data-area]').forEach((el) => { el.textContent = roomSummary(el.dataset.area); });
    document.querySelectorAll('.page-sub[data-cat]').forEach((el) => { el.textContent = categorySummaryText(el.dataset.cat); });
    document.querySelectorAll('[data-kind="roomclimate"]').forEach(paintRoomClimate);
    document.querySelectorAll('[data-kind="heatreading"]').forEach(paintHeatReading);
    document.querySelectorAll('.heat-section').forEach(paintHeatBatteries);
    paintBattPill();
    document.querySelectorAll('[data-kind="alloff"]').forEach(paintAllOff);
    paintGarage();
    document.querySelectorAll('[data-kind="thermo"]').forEach(paint);
  });
}

function onStateChanged(event) {
  const { entity_id: id, new_state: next } = event.data;
  const known = id in store.states;
  if (next) store.states[id] = next;
  else delete store.states[id];
  if (!known || !next) { render(); return; }
  tileEls.get(id)?.forEach(paint);
  updateSheet(id);
  groupsWith(id).forEach(refreshGroup);
  musicStateChanged(id);
  appliancesStateChanged(id);
  healthStateChanged(id);
  shoppingStateChanged(id);
  tvStateChanged(id);
  networkStateChanged(id);
  weatherStateChanged(id);
  powerStateChanged(id);
  queueRefresh();
}

/* ---------------- settings & menus ---------------- */

function openRooms() {
  openPanel('Go to', (body) => {
    const list = h('div', 'page-list');
    store.pages.forEach((p, i) => {
      const b = h('button', `page-link${i === store.pageIndex ? ' current' : ''}`);
      const icon = pageIcon(p);
      b.innerHTML = `<i class="mdi ${icon}"></i><span></span>`;
      b.querySelector('span').textContent = p.label;
      b.addEventListener('click', () => { closeSheet(); goToPage(i); });
      list.appendChild(b);
    });
    body.appendChild(list);
  });
}

function openSettings() {
  const settings = loadSettings();
  openPanel('Settings', (body) => {
    body.innerHTML = `
      <form class="settings">
        <label>Home Assistant URL
          <input name="hassUrl" type="url" autocomplete="off" autocapitalize="off">
        </label>
        <label>Long-lived access token <small>(optional — leave empty to sign in with your Home Assistant account)</small>
          <input name="token" type="password" placeholder="eyJ0eXAiOiJKV1Qi…" autocomplete="off">
        </label>
        <div class="setting-row">Wallpaper
          <div class="wallpapers"></div>
        </div>
        <label>Go back to the clock when not used for
          <select name="idleSeconds">
            <option value="0">Never</option>
            <option value="60">1 minute</option>
            <option value="120">2 minutes</option>
            <option value="300">5 minutes</option>
            <option value="600">10 minutes</option>
            <option value="1800">30 minutes</option>
          </select>
        </label>
        <label class="check"><input name="hideUnavailable" type="checkbox"> Hide accessories that aren't responding</label>
        <label class="check"><input name="demo" type="checkbox"> Demo mode (pretend devices, no Home Assistant needed)</label>
        <div class="diagnostics"></div>
        <div class="settings-actions">
          <button type="button" class="secondary" data-action="logout">Sign Out</button>
          <button type="submit" class="primary">Save &amp; Reload</button>
        </div>
      </form>`;
    const form = body.querySelector('form');
    renderDiagnostics(body.querySelector('.diagnostics'));
    form.hassUrl.value = settings.hassUrl || '';
    // Set as a property, never through the template: a saved URL with quotes in it can't break out.
    form.hassUrl.placeholder = normalizeUrl(config.hassUrl) || '';
    form.token.value = settings.token || '';
    form.demo.checked = !!settings.demo;
    form.hideUnavailable.checked = settings.hideUnavailable ?? config.hideUnavailable;
    const idle = String(config.idleSeconds || 0);
    if (![...form.idleSeconds.options].some((o) => o.value === idle)) {
      const n = Number(idle);
      form.idleSeconds.add(new Option(n < 60 ? `${n} seconds` : `${Math.round(n / 60)} minutes`, idle));
    }
    form.idleSeconds.value = idle;
    const wp = body.querySelector('.wallpapers');
    let chosen = settings.wallpaper || config.wallpaper;
    Object.entries(WALLPAPERS).forEach(([name, info]) => {
      const b = h('button', 'wallpaper-swatch');
      b.type = 'button';
      b.title = info.label;
      b.style.background = wallpaperCss(name);
      b.classList.toggle('selected', name === chosen);
      b.addEventListener('click', () => {
        chosen = name;
        wp.querySelectorAll('button').forEach((x) => x.classList.toggle('selected', x === b));
        applyWallpaper(name);
      });
      wp.appendChild(b);
    });
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      saveSettings({
        hassUrl: form.hassUrl.value.trim(),
        token: form.token.value.trim(),
        demo: form.demo.checked,
        hideUnavailable: form.hideUnavailable.checked,
        idleSeconds: Number(form.idleSeconds.value),
        wallpaper: chosen,
      });
      location.reload();
    });
    body.querySelector('[data-action="logout"]').addEventListener('click', () => {
      clearAuth();
      saveSettings({ ...settings, token: '' });
      location.reload();
    });
  });
}

function renderDiagnostics(el) {
  if (!store.conn) { el.remove(); return; }
  const all = Object.values(store.states);
  const down = notResponding();
  const orphaned = all.filter(M.isOrphaned).length;
  const where = store.conn instanceof DemoConnection ? 'Demo mode' : `Connected to ${store.hassUrl}`;
  el.innerHTML = '<div class="diag-title">Connection</div><div class="diag-line"></div><div class="diag-line"></div><div class="diag-down"></div>';
  const [l1, l2] = el.querySelectorAll('.diag-line');
  l1.textContent = `${where}${store.conn.connected ? '' : ' (offline)'}`;
  l2.textContent = `${all.length} entities · ${tileEntities().length} shown · ${store.areas.length} areas`
    + (orphaned ? ` · ${orphaned} leftover${orphaned === 1 ? '' : 's'} hidden` : '');
  if (down.length) {
    const box = el.querySelector('.diag-down');
    const head = h('div', 'diag-title');
    head.textContent = 'Not responding (Home Assistant reports these as unavailable)';
    box.appendChild(head);
    for (const e of down) {
      const row = h('div', 'diag-row', '<span></span><code></code>');
      row.querySelector('span').textContent = `${roomOf(e.entity_id)} · ${M.shortName(e, '')}`;
      row.querySelector('code').textContent = e.entity_id;
      box.appendChild(row);
    }
  }
}

function applyWallpaper(name) {
  const wp = name || 'starlight';
  $('.wallpaper').style.background = wallpaperCss(wp);
  document.body.classList.toggle('light-wp', isLightWallpaper(wp));
}

function showStatus(message, { error = false, action = null } = {}) {
  const el = $('#status');
  el.hidden = !message;
  el.classList.toggle('error', error);
  el.innerHTML = '';
  if (!message) return;
  const text = h('span');
  text.textContent = message;
  el.appendChild(text);
  if (action) {
    const b = h('button');
    b.textContent = action.label;
    b.addEventListener('click', action.run);
    el.appendChild(b);
  }
}

// One prompt for "sign in again", so a rejected reconnect shows exactly what a failed
// startup shows instead of a copy of it.
function showSignInAgain() {
  showStatus('Home Assistant needs you to sign in again.', {
    error: true,
    action: {
      label: 'Sign In',
      run: () => {
        clearAuth();
        const s = loadSettings();
        if (s.token) saveSettings({ ...s, token: '' });
        location.replace(location.pathname);
      },
    },
  });
}

function showConnectionProblem() {
  // Real pages on screen mean there is something to show, so only hint at the trouble.
  if (store.pages[0]?.id) {
    showStatus('Reconnecting…');
    return;
  }
  showStatus(`Couldn't reach Home Assistant${store.hassUrl ? ` at ${store.hassUrl}` : ''}.${store.conn instanceof HAConnection ? ' Trying again…' : ''}`, {
    error: true,
    action: { label: 'Settings', run: openSettings },
  });
}

// Connected, but loading the data failed. Wait before starting over: every login resets the
// reconnect backoff, so without this the page would reconnect many times a second.
function reloadLater() {
  const { ws } = store.conn;
  setTimeout(() => {
    // The connection may have dropped and come back by itself; a working one must not be dropped.
    if (store.conn.ws === ws) store.conn.reconnectNow();
  }, 5000);
}

/* ---------------- idle & chrome ---------------- */

let lastTouch = Date.now();
let chromeTimer = null;
function touched() {
  const idle = Date.now() - lastTouch;
  if (idle > 3 * 60000 && store.conn?.checkAlive) {
    // The first touch after a while: make sure the connection still works before the tap's
    // command goes out (it waits for that), and note how it went in the log.
    const was = store.conn.connected ? (store.conn.suspect ? 'checking' : 'open') : 'closed';
    store.conn.checkAlive();
    report(`first touch after ${Math.round(idle / 60000)} min idle: connection ${was}, page ${document.hidden ? 'hidden' : 'shown'}`);
  }
  lastTouch = Date.now();
  document.body.classList.add('show-chrome');
  clearTimeout(chromeTimer);
  chromeTimer = setTimeout(() => document.body.classList.remove('show-chrome'), 5000);
}

function checkIdle() {
  if (!config.idleSeconds) return;
  if (Date.now() - lastTouch < config.idleSeconds * 1000) return;
  const start = store.pages.findIndex((p) => p.id === config.startFace || p.type === config.startFace);
  if (start !== -1 && start !== store.pageIndex) {
    closeSheet();
    goToPage(start);
  }
}

/* ---------------- startup ---------------- */

/**
 * Rooms, devices and which entity is in which room.
 * At startup a failed list just means "none" (e.g. a non-admin user). During a live
 * refresh (strict) any failure throws, so the rooms we already have are kept.
 */
async function loadRegistries({ strict = false } = {}) {
  const conn = store.conn;
  const get = (p) => (strict ? p : p.catch(() => []));
  const [areas, devices, registry] = await Promise.all([
    get(conn.getAreas()),
    get(conn.getDevices()),
    get(conn.getEntityRegistry()),
  ]);
  store.areas = areas.map((a) => ({ area_id: a.area_id, name: a.name }));
  const deviceArea = Object.fromEntries(devices.map((d) => [d.id, d.area_id]));
  store.entityArea = {};
  store.entityDevice = {};
  store.hiddenByRegistry = new Set();
  for (const r of registry) {
    const area = r.area_id || (r.device_id ? deviceArea[r.device_id] : null);
    if (area) store.entityArea[r.entity_id] = area;
    if (r.device_id) store.entityDevice[r.entity_id] = r.device_id;
    if (r.hidden_by || r.disabled_by || r.entity_category) store.hiddenByRegistry.add(r.entity_id);
  }
  // A group belongs to its first member's room.
  groupIds().forEach((g) => {
    const area = store.entityArea[groupConfig(g).entities[0]];
    if (area) store.entityArea[g] = area;
  });
}

// When rooms are added/renamed or a device is moved to another room in Home Assistant,
// refresh straight away instead of waiting for a page reload.
const REGISTRY_EVENTS = ['area_registry_updated', 'device_registry_updated', 'entity_registry_updated'];
let registryTimer = null;
function onRegistryChanged(event) {
  if (!REGISTRY_EVENTS.includes(event?.event_type)) return;
  clearTimeout(registryTimer);
  registryTimer = setTimeout(async () => {
    try { await loadRegistries({ strict: true }); render(); } catch (err) { console.warn('Room refresh failed; keeping the current rooms', err); }
  }, 1000);
}

async function loadEverything({ refresh = false } = {}) {
  const conn = store.conn;
  // Subscribe before asking for the snapshot, and buffer what arrives while it loads, so no
  // change is missed between the two. The buffer is local to this call.
  const pending = [];
  let live = false;
  const onEvent = (event) => {
    if (live) onStateChanged(event);
    else pending.push(event);
  };
  await conn.subscribeEvents('state_changed', onEvent);
  const [states] = await Promise.all([conn.getStates(), loadRegistries()]);
  const next = Object.fromEntries(states.map((s) => [s.entity_id, s]));
  // Replay what arrived while loading, then hand the socket straight to onStateChanged.
  const flush = () => {
    live = true;
    for (const event of pending.splice(0)) {
      const { entity_id: id, new_state: state } = event.data;
      const held = store.states[id];
      // A removal, or a change at least as new as the snapshot, still has to be applied.
      if (state && held && Date.parse(state.last_updated) <= Date.parse(held.last_updated)) continue;
      onStateChanged(event);
    }
  };
  if (conn instanceof DemoConnection) window.demo = conn; // for trying things from the console
  if (!(conn instanceof DemoConnection)) {
    for (const type of REGISTRY_EVENTS) {
      try { await conn.subscribeEvents(type, onRegistryChanged); } catch { /* not allowed for this user */ }
    }
  }
  if (refresh && store.pages.length) {
    // Back after a dropped connection: the same entities → update the tiles in place, so a
    // finger already on a tile isn't left on one that has just been replaced.
    const ids = Object.keys(next);
    const same = ids.length === Object.keys(store.states).length && ids.every((id) => id in store.states);
    if (same) {
      for (const id of ids) {
        const cur = store.states[id];
        if (next[id].last_updated !== cur.last_updated && Date.parse(next[id].last_updated) > Date.parse(cur.last_updated)) {
          onStateChanged({ data: { entity_id: id, new_state: next[id] } });
        }
      }
      flush();
      report('reconnected: updated in place');
      powerLoaded();
      return;
    }
  }
  store.states = next;
  render();
  flush();
  powerLoaded();
}

/*
 * Full screen in Safari, from the button only. Opened from the Home Screen it is full
 * screen already, so none of this applies.
 */
const FS_KEY = 'hd.fullscreen';
const fsRoot = document.documentElement;
const fsEnter = fsRoot.requestFullscreen || fsRoot.webkitRequestFullscreen;
const isInstalled = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches;
const isFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement || document.webkitIsFullScreen);
const fullscreenAvailable = () => !isInstalled() && !!fsEnter;
const wantsFullscreen = () => { try { return localStorage.getItem(FS_KEY) === '1'; } catch { return false; } };
function setWantsFullscreen(on) {
  try { localStorage.setItem(FS_KEY, on ? '1' : '0'); } catch { /* private mode */ }
  if (!on && isFullscreen()) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
}

async function enterFullscreen() {
  if (!fullscreenAvailable() || isFullscreen()) return;
  await fsEnter.call(fsRoot);
}

function setupFullscreen() {
  try { localStorage.removeItem(FS_KEY); } catch { /* private mode */ }
  const manifest = $('link[rel="manifest"]');
  if (manifest) manifest.href = `manifest.json${v}`; // not a month-old cached one
  if (!fullscreenAvailable()) return;
  const b = h('button', 'chrome-btn', '<i class="mdi mdi-fullscreen"></i>');
  b.setAttribute('aria-label', 'Full screen');
  b.addEventListener('click', async () => {
    try { await enterFullscreen(); } catch (err) { toast(`Full screen isn't available: ${err.message}`); }
  });
  let was = isFullscreen();
  const sync = () => {
    const now = isFullscreen();
    if (was && !now) { report(`left full screen: focused=${describe(document.activeElement)}`); }
    was = now;
    b.hidden = now;
    layout();
  };
  document.addEventListener('fullscreenchange', sync);
  document.addEventListener('webkitfullscreenchange', sync);
  $('#chrome').prepend(b);

  // Nothing requests full screen automatically: on the iPad a full-screen change that
  // fails halfway can leave the Safari tab ignoring every touch until it is closed.
}

/* ---------------- diagnostics ----------------
   For problems that only happen on the wall iPad: errors, a few taps (what they hit) and
   a stalled page are written to Home Assistant's log (Settings › System › Logs,
   "home_dashboard"), where they can be read without the iPad. At most 60 lines a load. */

const diag = { queue: [], sent: 0, counts: {} };
const describe = (el) => {
  if (!el || !el.tagName) return String(el);
  const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
  return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls ? `.${cls}` : ''}`;
};
function report(message) {
  const line = `[dashboard ${v || 'v?'}] ${message}`.slice(0, 900);
  if (!store.conn || store.conn instanceof DemoConnection || !store.conn.connected) { diag.queue.push(line); return; }
  if (diag.sent >= 60) return;
  diag.sent += 1;
  store.conn.callService('system_log', 'write', { message: line, level: 'warning', logger: 'home_dashboard' }).catch(() => {});
}
function flushReports() { const q = diag.queue.splice(0); q.forEach((l) => report(l.replace(/^\[dashboard [^\]]*\] /, ''))); }

window.addEventListener('error', (ev) => report(`error: ${ev.message} at ${(ev.filename || '').split('/').pop()}:${ev.lineno}:${ev.colno}`));
window.addEventListener('unhandledrejection', (ev) => report(`unhandled: ${ev.reason?.message || ev.reason}`));
['touchstart', 'pointerdown', 'click', 'scroll'].forEach((type) => {
  document.addEventListener(type, (ev) => {
    diag.counts[type] = (diag.counts[type] || 0) + 1;
    if (diag.counts[type] > 4) return;
    const t = ev.touches?.[0] || ev;
    const x = Math.round(t.clientX ?? -1);
    const y = Math.round(t.clientY ?? -1);
    const top = x >= 0 ? describe(document.elementFromPoint(x, y)) : '-';
    report(`${type} #${diag.counts[type]} at ${x},${y} target=${describe(ev.target)} top=${top} cancelable=${ev.cancelable}`);
  }, { capture: true, passive: true });
});
// A page that "doesn't move" may have a busy main thread: report long stalls.
let lastBeat = Date.now();
setInterval(() => {
  const late = Date.now() - lastBeat - 1000;
  if (late > 1500 && !document.hidden) report(`page stalled for ${late} ms`);
  lastBeat = Date.now();
}, 1000);

function reportStartup() {
  const sheet = document.querySelector('.sheet-backdrop');
  report(`loaded: ${navigator.userAgent} | ${innerWidth}x${innerHeight} | installed=${!!(navigator.standalone || matchMedia('(display-mode: standalone)').matches)}`
    + ` fullscreen=${isFullscreen()} keepFullscreen=${wantsFullscreen()} | page=${store.pages[store.pageIndex]?.id} | sheet=${sheet ? describe(sheet) : 'none'}`
    + ` | centre=${describe(document.elementFromPoint(innerWidth / 2, innerHeight / 2))}`);
  flushReports();
  // And once more after the first minute: did touches arrive at all?
  setTimeout(() => report(`after 60 s: events ${JSON.stringify(diag.counts)} page=${store.pages[store.pageIndex]?.id} fullscreen=${isFullscreen()}`), 60_000);
}

async function start() {
  const settings = loadSettings();
  if (settings.hideUnavailable != null) config.hideUnavailable = settings.hideUnavailable;
  if (settings.idleSeconds != null) config.idleSeconds = settings.idleSeconds;
  applyWallpaper(settings.wallpaper || config.wallpaper);
  initSheet({ stream: (id) => store.conn?.cameraStream?.(id) ?? Promise.reject(new Error('no HLS')), webrtc: (id, sdp, cb) => store.conn?.cameraWebRtc?.(id, sdp, cb) ?? Promise.reject(new Error('no WebRTC')), webrtcCandidate: (id, sid, c) => store.conn.cameraWebRtcCandidate(id, sid, c), report: (m) => report(m), state, call, humidity: humidityFor, name: (e) => tileName(e), areaName: (id) => (isGroup(id) ? '' : roomOf(id)), members: (id) => (isGroup(id) && groupConfig(id).entities.length > 1 ? groupReadings(id) : null), url, cameraUrl });

  $('#settings-btn').addEventListener('click', openSettings);
  setupFullscreen();
  initMusic({ config, state, call, conn: () => store.conn, url, toast, openPanel, bindPress, report: (m) => report(m) });
  initAppliances({ config, state, callService: (d, sv, data) => store.conn.callService(d, sv, data), toast, openPanel, bindPress });
  initPower({ config, state, history: (ids, start) => store.conn.history(ids, start) });
  initWeather({ config, state, report, haConfig: () => store.conn?.getConfig?.().catch(() => null) ?? Promise.resolve(null) });
  initNetwork({ config, state, callService: (d, sv, data) => store.conn.callService(d, sv, data), toast, openPanel, bindPress, history: (ids, start) => store.conn.history(ids, start) });
  initTVs({ config, state, callService: (d, sv, data) => store.conn.callService(d, sv, data), toast, openPanel, bindPress, report: (m) => report(m) });
  initHealth({ config, state, history: (ids, start) => store.conn.history(ids, start) });
  initShopping({ config, state, callService: (d, sv, data) => store.conn.callService(d, sv, data), toast, todoItems: (id) => store.conn.todoItems(id) });
  $('#rooms-btn').addEventListener('click', openRooms);
  const pager = $('#pager');
  pager.addEventListener('scroll', () => {
    const i = Math.round(pager.scrollLeft / Math.max(1, pager.clientWidth));
    if (i !== store.pageIndex) setPageIndex(i);
  }, { passive: true });
  window.addEventListener('resize', layout);
  // Anything that shows someone is using the screen: taps, clicks, trackpad/mouse
  // scrolling and swiping, mouse movement, keys. (Mac trackpad swipes don't send taps.)
  ['pointerdown', 'wheel', 'touchstart', 'keydown'].forEach((t) => document.addEventListener(t, touched, { capture: true, passive: true }));
  let lastMove = 0;
  document.addEventListener('mousemove', () => {
    if (Date.now() - lastMove > 1000) { lastMove = Date.now(); touched(); }
  }, { passive: true });
  layout();
  setInterval(tickClock, 1000);
  setInterval(checkIdle, 5000);

  const demo = new URLSearchParams(location.search).has('demo') || settings.demo || config.demo;
  showStatus('Connecting to Home Assistant…');
  try {
    if (demo) {
      store.conn = new DemoConnection();
      config.thermostatGroups = DEMO_GROUPS;
      config.garage = DEMO_GARAGE;
      config.music = DEMO_MUSIC;
      config.appliances = DEMO_APPLIANCES;
      config.health = DEMO_HEALTH;
      config.tvs = DEMO_TVS;
      config.network = DEMO_NETWORK;
      // The demo's weather station has no room: keep it out of the heating header.
      config.hiddenEntities = [...config.hiddenEntities, config.weatherStation?.temperature, config.weatherStation?.humidity, 'media_player.bedroom_homepod_apple_tv'].filter(Boolean);
      document.body.classList.add('is-demo');
    } else {
      const auth = await resolveAuth(config);
      store.hassUrl = auth.hassUrl;
      store.conn = new HAConnection(auth.hassUrl, auth.getToken);
      // The listeners must be in place before the first connect(): the connection is what retries,
      // but they are what reloads the page's data and clears the error once a retry succeeds.
      store.conn.addEventListener('disconnected', () => { showConnectionProblem(); paintGarage(); });
      // A login Home Assistant no longer accepts: stop and ask for a fresh sign-in.
      store.conn.addEventListener('auth_invalid', showSignInAgain);
      store.conn.addEventListener('reconnected', async () => {
        try {
          await loadEverything({ refresh: true });
          showStatus('');
        } catch (err) {
          console.error('Reload after reconnect failed', err);
          showConnectionProblem();
          reloadLater();
        }
      });
      await store.conn.connect();
    }
    await loadEverything();
    showStatus('');
    reportStartup();
  } catch (err) {
    console.error(err);
    // A login Home Assistant no longer accepts (expired, revoked or a stale sign-in code)
    // needs a fresh sign-in, not "can't reach": offer that straight away.
    const loginProblem = err.code === 'auth_invalid' || [400, 401, 403].includes(err.status);
    if (loginProblem) {
      showSignInAgain();
    } else {
      // Only a live HAConnection can be reconnected (a demo or an unresolved auth has none).
      if (store.conn instanceof HAConnection) {
        if (store.conn.connected) reloadLater(); else store.conn.scheduleReconnect();
      }
      showConnectionProblem();
    }
    // render() keeps the id of the page it already shows, so an empty one makes it fall
    // back to the page saved in sessionStorage once the connection is back.
    store.pages = [{ id: '', type: 'clock', label: 'Clock' }];
    $('#pager').innerHTML = '';
    $('#pager').appendChild(renderPage(store.pages[0]));
    tickClock();
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !store.conn) return;
    store.conn.checkAlive?.();
    keepAwake();
  });
  keepAwake();
}

async function keepAwake() {
  if (!config.keepScreenOn || !('wakeLock' in navigator) || document.hidden) return;
  try { await navigator.wakeLock.request('screen'); } catch { /* not allowed */ }
}

start();
