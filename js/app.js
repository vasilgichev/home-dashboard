import { resolveAuth, HAConnection, loadSettings, saveSettings, clearAuth, normalizeUrl } from './ha.js';
import { DemoConnection } from './demo.js';
import * as M from './model.js';
import { initSheet, openSheet, closeSheet, updateSheet, openPanel } from './sheet.js';

const config = {
  title: 'My Home',
  hassUrl: '',
  demo: false,
  wallpaper: 'sunrise',
  favorites: [],
  hiddenEntities: [],
  hiddenAreas: [],
  areaOrder: [],
  extraEntities: [],
  showCameras: true,
  unassignedName: 'Default Room',
  hideUnavailable: false,
  showOrphaned: false,
  ...(window.DASHBOARD_CONFIG || {}),
};

const WALLPAPERS = ['sunrise', 'ocean', 'dusk', 'forest', 'graphite'];

const store = {
  conn: null,
  hassUrl: '',
  states: {},
  areas: [], // [{ area_id, name }]
  entityArea: {}, // entity_id -> area_id
  hiddenByRegistry: new Set(),
  view: { type: 'home' },
};

const $ = (sel, root = document) => root.querySelector(sel);
const h = (tag, cls, html) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (html != null) el.innerHTML = html;
  return el;
};

/* ---------------- data helpers ---------------- */

const state = (id) => store.states[id];
const areaName = (areaId) => store.areas.find((a) => a.area_id === areaId)?.name || '';
const areaOfEntity = (id) => store.entityArea[id] || null;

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

function allVisible() {
  return Object.values(store.states).filter(visible);
}

function tileEntities() {
  return allVisible()
    .filter((e) => M.isTileEntity(e) || config.extraEntities.includes(e.entity_id))
    .filter((e) => !['scene', 'script', 'camera'].includes(M.domainOf(e.entity_id)) || config.extraEntities.includes(e.entity_id));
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
    .filter((e) => M.domainOf(e.entity_id) === 'camera' && e.state !== 'unavailable')
    .filter((e) => !areaId || areaOfEntity(e.entity_id) === areaId)
    .sort(byName);
}

const DOMAIN_ORDER = ['climate', 'light', 'switch', 'fan', 'cover', 'media_player', 'lock', 'valve', 'binary_sensor'];
function byName(a, b) {
  return (a.attributes.friendly_name || a.entity_id).localeCompare(b.attributes.friendly_name || b.entity_id);
}
function byDomainThenName(a, b) {
  const ua = a.state === 'unavailable' ? 1 : 0;
  const ub = b.state === 'unavailable' ? 1 : 0;
  if (ua !== ub) return ua - ub; // not-responding accessories go last, like Apple Home
  const da = DOMAIN_ORDER.indexOf(M.domainOf(a.entity_id));
  const db = DOMAIN_ORDER.indexOf(M.domainOf(b.entity_id));
  return (da === -1 ? 99 : da) - (db === -1 ? 99 : db) || byName(a, b);
}

/** Areas in display order, each with its tiles. Areas with nothing to show are skipped. */
function rooms(filter = () => true) {
  const groups = new Map();
  for (const e of tileEntities().filter(filter)) {
    const a = areaOfEntity(e.entity_id) || '__none';
    if (!groups.has(a)) groups.set(a, []);
    groups.get(a).push(e);
  }
  const order = (id) => {
    const i = config.areaOrder.indexOf(id);
    return i === -1 ? 1000 : i;
  };
  const areas = [...store.areas]
    .filter((a) => !config.hiddenAreas.includes(a.area_id))
    .sort((x, y) => order(x.area_id) - order(y.area_id) || x.name.localeCompare(y.name));
  const result = areas
    .filter((a) => groups.has(a.area_id))
    .map((a) => ({ id: a.area_id, name: a.name, entities: groups.get(a.area_id).sort(byDomainThenName) }));
  if (groups.has('__none')) result.push({ id: '__none', name: config.unassignedName, entities: groups.get('__none').sort(byDomainThenName) });
  return result;
}

function roomSummary(areaId) {
  const inArea = allVisible().filter((e) => (areaOfEntity(e.entity_id) || '__none') === areaId);
  const temp = inArea.find((e) => e.attributes.device_class === 'temperature' && M.domainOf(e.entity_id) === 'sensor' && !Number.isNaN(parseFloat(e.state)))
    || inArea.find((e) => M.domainOf(e.entity_id) === 'climate' && e.attributes.current_temperature != null);
  const hum = inArea.find((e) => e.attributes.device_class === 'humidity' && M.domainOf(e.entity_id) === 'sensor' && !Number.isNaN(parseFloat(e.state)));
  const parts = [];
  if (temp) parts.push(M.formatTemp(M.domainOf(temp.entity_id) === 'climate' ? temp.attributes.current_temperature : temp.state));
  if (hum) parts.push(`${Math.round(parseFloat(hum.state))}%`);
  const lightsOn = inArea.filter((e) => M.domainOf(e.entity_id) === 'light' && M.isOn(e)).length;
  if (lightsOn) parts.push(`${lightsOn} light${lightsOn > 1 ? 's' : ''} on`);
  return parts.join(' · ');
}

/* ---------------- actions ---------------- */

async function call(domain, service, data) {
  try {
    await store.conn.callService(domain, service, data);
  } catch (err) {
    toast(`Couldn't control ${domain.replace('_', ' ')}: ${err.message}`);
  }
}

function toast(message) {
  const t = h('div', 'toast', '');
  t.textContent = message;
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, 3200);
}

/* ---------------- tiles ---------------- */

const tileEls = new Map(); // entity_id -> Set<HTMLElement>

function track(id, el) {
  if (!tileEls.has(id)) tileEls.set(id, new Set());
  tileEls.get(id).add(el);
}

function paintTile(el) {
  const e = state(el.dataset.entity);
  if (!e) { el.classList.add('unavailable'); return; }
  const on = M.isOn(e);
  const domain = M.domainOf(e.entity_id);
  el.classList.toggle('on', on);
  el.classList.toggle('unavailable', e.state === 'unavailable');
  el.classList.toggle('alert', domain === 'binary_sensor' && on && ['moisture', 'smoke', 'carbon_monoxide', 'gas'].includes(e.attributes.device_class));
  el.style.setProperty('--accent', M.accentColor(e));
  const iconBox = el.querySelector('.tile-icon');
  if (domain === 'climate' && e.attributes.current_temperature != null) {
    iconBox.classList.add('text');
    iconBox.textContent = M.formatTemp(e.attributes.current_temperature);
  } else {
    iconBox.classList.remove('text');
    iconBox.innerHTML = `<i class="mdi ${M.iconFor(e)}"></i>`;
  }
  el.querySelector('.tile-state').textContent = M.stateText(e);
  if (el.dataset.areaLabel === '1') {
    el.querySelector('.tile-name').textContent = e.attributes.friendly_name || e.entity_id;
  }
}

/**
 * Tap the icon to toggle, tap the name to open controls (like iOS 18+ Home).
 * Long-press anywhere also opens the controls.
 */
function bindPress(el, { onTap, onIconTap, onLong }) {
  let timer = null;
  let start = null;
  let longFired = false;
  el.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    start = { x: ev.clientX, y: ev.clientY };
    longFired = false;
    el.classList.add('pressed');
    timer = setTimeout(() => {
      longFired = true;
      el.classList.remove('pressed');
      if (navigator.vibrate) navigator.vibrate(10);
      onLong?.();
    }, 480);
  });
  el.addEventListener('pointermove', (ev) => {
    if (start && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 10) {
      clearTimeout(timer);
      el.classList.remove('pressed');
      start = null;
    }
  });
  const cancel = () => { clearTimeout(timer); el.classList.remove('pressed'); start = null; };
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('pointerleave', cancel);
  el.addEventListener('pointerup', (ev) => {
    clearTimeout(timer);
    el.classList.remove('pressed');
    if (!start || longFired) { start = null; return; }
    start = null;
    if (onIconTap && ev.target.closest('.tile-icon')) onIconTap();
    else onTap?.();
  });
  el.addEventListener('contextmenu', (ev) => ev.preventDefault());
}

function createTile(e, { showArea = false } = {}) {
  const id = e.entity_id;
  const el = h('div', 'tile glass');
  el.dataset.entity = id;
  if (showArea) el.dataset.areaLabel = '1';
  el.innerHTML = `
    <div class="tile-icon"></div>
    <div class="tile-text">
      <div class="tile-name"></div>
      <div class="tile-state"></div>
    </div>`;
  el.querySelector('.tile-name').textContent = M.shortName(e, areaName(areaOfEntity(id)));
  const toggle = () => {
    const a = M.tapAction(state(id));
    if (a) {
      el.classList.add('bump');
      setTimeout(() => el.classList.remove('bump'), 220);
      call(a.domain, a.service, a.data);
    } else {
      openSheet(id);
    }
  };
  const open = () => (M.hasControls(state(id) || e) ? openSheet(id) : toggle());
  bindPress(el, { onIconTap: toggle, onTap: open, onLong: () => openSheet(id) });
  paintTile(el);
  track(id, el);
  return el;
}

function createSceneTile(e) {
  const id = e.entity_id;
  const el = h('div', 'tile scene glass');
  el.dataset.entity = id;
  el.innerHTML = `<div class="tile-icon"><i class="mdi ${M.iconFor(e)}"></i></div><div class="tile-text"><div class="tile-name"></div></div>`;
  el.querySelector('.tile-name').textContent = e.attributes.friendly_name || id;
  bindPress(el, {
    onTap: () => {
      el.classList.add('flash');
      setTimeout(() => el.classList.remove('flash'), 900);
      call(M.domainOf(id), 'turn_on', { entity_id: id });
    },
  });
  return el;
}

const cameraTimers = new Set();
function createCameraTile(e) {
  const el = h('div', 'camera-tile');
  el.innerHTML = `<img alt=""><div class="camera-label"><span class="live-dot"></span><span></span></div>`;
  el.querySelector('.camera-label span:last-child').textContent = M.shortName(e, '') || e.entity_id;
  const img = el.querySelector('img');
  const refresh = () => {
    const s = state(e.entity_id);
    if (s && !document.hidden) img.src = cameraUrl(s);
  };
  refresh();
  cameraTimers.add(setInterval(refresh, 10_000));
  el.addEventListener('click', () => openSheet(e.entity_id));
  return el;
}

/* ---------------- layout ---------------- */

function section(title, extraClass = '', summaryAreaId = null) {
  const sec = h('section', `section ${extraClass}`);
  const head = h('div', 'section-head');
  const t = h('h2');
  t.textContent = title;
  head.appendChild(t);
  if (summaryAreaId) {
    const s = h('span', 'room-summary');
    s.dataset.area = summaryAreaId;
    s.textContent = roomSummary(summaryAreaId);
    head.appendChild(s);
    t.classList.add('link');
    t.addEventListener('click', () => go({ type: 'area', id: summaryAreaId }));
  }
  sec.appendChild(head);
  return sec;
}

function grid(cls = 'grid') {
  return h('div', cls);
}

function renderChips(container) {
  container.innerHTML = '';
  const entities = allVisible();
  for (const cat of M.CATEGORIES) {
    const members = entities.filter((e) => M.categoryOf(e) === cat.id);
    if (!members.length) continue;
    const sum = M.categorySummary(cat.id, members);
    const chip = h('button', `chip glass${sum.active ? ' active' : ''}${sum.alert ? ' alert' : ''}${store.view.type === 'category' && store.view.id === cat.id ? ' selected' : ''}`);
    chip.style.setProperty('--accent', cat.color);
    chip.innerHTML = `<i class="mdi ${cat.icon}"></i><span class="chip-text"><span class="chip-label"></span><span class="chip-sum"></span></span>`;
    chip.querySelector('.chip-label').textContent = cat.label;
    chip.querySelector('.chip-sum').textContent = sum.text;
    chip.addEventListener('click', () => go(store.view.type === 'category' && store.view.id === cat.id ? { type: 'home' } : { type: 'category', id: cat.id }));
    container.appendChild(chip);
  }
}

function renderSidebar() {
  const nav = $('#nav');
  nav.innerHTML = '';
  const item = (label, icon, view, color) => {
    const b = h('button', 'nav-item');
    b.innerHTML = `<i class="mdi ${icon}"></i><span></span>`;
    b.querySelector('span').textContent = label;
    if (color) b.style.setProperty('--accent', color);
    const v = store.view;
    if (v.type === view.type && v.id === view.id) b.classList.add('selected');
    b.addEventListener('click', () => { go(view); document.body.classList.remove('nav-open'); });
    nav.appendChild(b);
  };
  item(config.title, 'mdi-home', { type: 'home' }, '#FF9F0A');
  const entities = allVisible();
  for (const cat of M.CATEGORIES) {
    if (entities.some((e) => M.categoryOf(e) === cat.id)) item(cat.label, cat.icon, { type: 'category', id: cat.id }, cat.color);
  }
  const roomList = rooms();
  if (roomList.length) {
    nav.appendChild(h('div', 'nav-heading', 'Rooms'));
    for (const r of roomList) item(r.name, roomIcon(r.name), { type: 'area', id: r.id }, '#8E8E93');
  }
}

function roomIcon(name) {
  const n = name.toLowerCase();
  const table = [
    ['living', 'mdi-sofa'], ['lounge', 'mdi-sofa'], ['kitchen', 'mdi-countertop'], ['dining', 'mdi-silverware-fork-knife'],
    ['bed', 'mdi-bed'], ['bath', 'mdi-shower'], ['office', 'mdi-desk'], ['study', 'mdi-desk'], ['garage', 'mdi-garage'],
    ['garden', 'mdi-flower'], ['yard', 'mdi-flower'], ['outdoor', 'mdi-tree'], ['entr', 'mdi-door'], ['hall', 'mdi-door'],
    ['kid', 'mdi-teddy-bear'], ['nursery', 'mdi-baby-carriage'], ['laundry', 'mdi-washing-machine'], ['tv', 'mdi-television'],
  ];
  return table.find(([k]) => n.includes(k))?.[1] || 'mdi-door-open';
}

function clearTiles() {
  tileEls.clear();
  cameraTimers.forEach(clearInterval);
  cameraTimers.clear();
}

function render() {
  clearTiles();
  const main = $('#content');
  main.innerHTML = '';
  const v = store.view;

  const title = v.type === 'home' ? config.title
    : v.type === 'category' ? M.CATEGORIES.find((c) => c.id === v.id)?.label
      : v.id === '__none' ? config.unassignedName : areaName(v.id);
  $('#page-title').textContent = title || config.title;
  const subtitle = $('#page-subtitle');
  subtitle.dataset.area = v.type === 'area' ? v.id : '';
  paintSubtitle();
  document.title = title || config.title;

  renderChips($('#chips'));
  renderSidebar();

  if (v.type === 'home') {
    const cams = cameras();
    if (cams.length) {
      const sec = section('Cameras', 'cameras');
      const row = grid('camera-row');
      cams.forEach((c) => row.appendChild(createCameraTile(c)));
      sec.appendChild(row);
      main.appendChild(sec);
    }
    const sc = scenes();
    if (sc.length) {
      const sec = section('Scenes');
      const g = grid();
      sc.forEach((s) => g.appendChild(createSceneTile(s)));
      sec.appendChild(g);
      main.appendChild(sec);
    }
    const favs = config.favorites.map(state).filter(Boolean);
    if (favs.length) {
      const sec = section('Favorites');
      const g = grid();
      favs.forEach((e) => g.appendChild(M.domainOf(e.entity_id) === 'scene' ? createSceneTile(e) : createTile(e, { showArea: true })));
      sec.appendChild(g);
      main.appendChild(sec);
    }
    for (const r of rooms()) {
      const sec = section(r.name, 'room', r.id);
      const g = grid();
      r.entities.forEach((e) => g.appendChild(createTile(e)));
      sec.appendChild(g);
      main.appendChild(sec);
    }
  } else if (v.type === 'category') {
    if (v.id === 'security') {
      const cams = cameras();
      if (cams.length) {
        const sec = section('Cameras', 'cameras');
        const row = grid('camera-row');
        cams.forEach((c) => row.appendChild(createCameraTile(c)));
        sec.appendChild(row);
        main.appendChild(sec);
      }
    }
    const list = rooms((e) => M.categoryOf(e) === v.id);
    for (const r of list) {
      const sec = section(r.name, 'room', r.id);
      const g = grid();
      r.entities.forEach((e) => g.appendChild(createTile(e)));
      sec.appendChild(g);
      main.appendChild(sec);
    }
    if (!list.length) main.appendChild(h('div', 'empty', 'Nothing here yet.'));
  } else if (v.type === 'area') {
    const cams = cameras(v.id === '__none' ? null : v.id).filter((c) => v.id !== '__none' || !areaOfEntity(c.entity_id));
    if (cams.length) {
      const row = grid('camera-row');
      cams.forEach((c) => row.appendChild(createCameraTile(c)));
      const sec = section('Cameras', 'cameras');
      sec.appendChild(row);
      main.appendChild(sec);
    }
    const sc = v.id === '__none' ? [] : scenes(v.id);
    if (sc.length) {
      const sec = section('Scenes');
      const g = grid();
      sc.forEach((s) => g.appendChild(createSceneTile(s)));
      sec.appendChild(g);
      main.appendChild(sec);
    }
    const r = rooms().find((x) => x.id === v.id);
    if (r) {
      // Group tiles by type inside a room, like Apple Home's room view.
      const groups = [
        ['Climate', (e) => M.categoryOf(e) === 'climate'],
        ['Lights', (e) => M.domainOf(e.entity_id) === 'light'],
        ['Security', (e) => M.categoryOf(e) === 'security'],
        ['Speakers & TVs', (e) => M.domainOf(e.entity_id) === 'media_player'],
        ['Water', (e) => M.categoryOf(e) === 'water'],
      ];
      const used = new Set();
      for (const [label, test] of groups) {
        const items = r.entities.filter((e) => !used.has(e.entity_id) && test(e));
        if (!items.length) continue;
        items.forEach((e) => used.add(e.entity_id));
        const sec = section(label);
        const g = grid();
        items.forEach((e) => g.appendChild(createTile(e)));
        sec.appendChild(g);
        main.appendChild(sec);
      }
      const rest = r.entities.filter((e) => !used.has(e.entity_id));
      if (rest.length) {
        const sec = section('Accessories');
        const g = grid();
        rest.forEach((e) => g.appendChild(createTile(e)));
        sec.appendChild(g);
        main.appendChild(sec);
      }
    }
  }

  if (!main.children.length) {
    main.appendChild(h('div', 'empty', 'No accessories found. Check that your devices are assigned to areas in Home Assistant.'));
  }
}

function notResponding() {
  return Object.values(store.states)
    .filter((e) => e.state === 'unavailable' && visible(e, { includeUnavailable: true }) && M.isTileEntity(e));
}

/** Under the title: the room summary, or on the home screen "3 accessories not responding". */
function paintSubtitle() {
  const el = $('#page-subtitle');
  const v = store.view;
  el.classList.remove('warning');
  el.onclick = null;
  if (v.type === 'area') {
    el.textContent = roomSummary(v.id);
    return;
  }
  const n = v.type === 'home' && !config.hideUnavailable ? notResponding().length : 0;
  if (n) {
    el.innerHTML = '<i class="mdi mdi-alert-circle-outline"></i> <span></span>';
    el.querySelector('span').textContent = `${n} ${n === 1 ? 'accessory' : 'accessories'} not responding`;
    el.classList.add('warning');
    el.onclick = () => openSettings();
  } else {
    el.textContent = '';
  }
}

function go(view) {
  store.view = view;
  try { sessionStorage.setItem('hd.view', JSON.stringify(view)); } catch { /* ignore */ }
  closeSheet();
  render();
  $('#scroller').scrollTo({ top: 0, behavior: 'instant' });
}

/* Light-weight refresh of summaries after state changes (tiles update themselves). */
let headerQueued = false;
function queueHeaderRefresh() {
  if (headerQueued) return;
  headerQueued = true;
  requestAnimationFrame(() => {
    headerQueued = false;
    renderChips($('#chips'));
    paintSubtitle();
    document.querySelectorAll('[data-area]').forEach((el) => {
      if (el.dataset.area) el.textContent = roomSummary(el.dataset.area);
    });
  });
}

function onStateChanged(event) {
  const { entity_id: id, new_state: next } = event.data;
  const known = id in store.states;
  if (next) store.states[id] = next;
  else delete store.states[id];
  if (!known || !next) {
    // entity added/removed: rebuild the page
    render();
    return;
  }
  tileEls.get(id)?.forEach(paintTile);
  updateSheet(id);
  queueHeaderRefresh();
}

/* ---------------- settings ---------------- */

function openSettings() {
  const settings = loadSettings();
  openPanel('Settings', (body) => {
    body.innerHTML = `
      <form class="settings">
        <label>Home Assistant URL
          <input name="hassUrl" type="url" placeholder="${normalizeUrl(config.hassUrl)}" autocomplete="off" autocapitalize="off">
        </label>
        <label>Long-lived access token <small>(optional — leave empty to sign in with your Home Assistant account)</small>
          <input name="token" type="password" placeholder="eyJ0eXAiOiJKV1Qi…" autocomplete="off">
        </label>
        <div class="setting-row">Wallpaper
          <div class="wallpapers"></div>
        </div>
        <label class="check"><input name="hideUnavailable" type="checkbox"> Hide accessories that aren't responding</label>
        <label class="check"><input name="demo" type="checkbox"> Demo mode (fake devices, no Home Assistant needed)</label>
        <div class="diagnostics"></div>
        <div class="settings-actions">
          <button type="button" class="secondary" data-action="logout">Sign Out</button>
          <button type="submit" class="primary">Save &amp; Reload</button>
        </div>
      </form>`;
    const form = body.querySelector('form');
    renderDiagnostics(body.querySelector('.diagnostics'));
    form.hassUrl.value = settings.hassUrl || '';
    form.token.value = settings.token || '';
    form.demo.checked = !!settings.demo;
    form.hideUnavailable.checked = settings.hideUnavailable ?? config.hideUnavailable;
    const wp = body.querySelector('.wallpapers');
    let chosen = settings.wallpaper || config.wallpaper;
    WALLPAPERS.forEach((name) => {
      const b = h('button', `wallpaper-swatch wp-${name}`);
      b.type = 'button';
      b.title = name;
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
  const tiles = tileEntities();
  const down = notResponding();
  const orphaned = all.filter(M.isOrphaned).length;
  const where = store.conn instanceof DemoConnection ? 'Demo mode' : `Connected to ${store.hassUrl}`;
  el.innerHTML = `
    <div class="diag-title">Connection</div>
    <div class="diag-line"></div>
    <div class="diag-line"></div>
    <div class="diag-down"></div>`;
  const [line1, line2] = el.querySelectorAll('.diag-line');
  line1.textContent = `${where}${store.conn.connected ? '' : ' (offline)'}`;
  line2.textContent = `${all.length} entities from Home Assistant · ${tiles.length} shown · ${store.areas.length} areas`
    + (orphaned ? ` · ${orphaned} leftover${orphaned === 1 ? '' : 's'} hidden` : '');
  if (down.length) {
    const box = el.querySelector('.diag-down');
    const head = h('div', 'diag-title');
    head.textContent = 'Not responding (Home Assistant reports these as unavailable)';
    box.appendChild(head);
    for (const e of down) {
      const row = h('div', 'diag-row');
      row.innerHTML = '<span></span><code></code>';
      row.querySelector('span').textContent = `${areaName(areaOfEntity(e.entity_id)) || config.unassignedName} · ${M.shortName(e, '')}`;
      row.querySelector('code').textContent = e.entity_id;
      box.appendChild(row);
    }
  }
}

function applyWallpaper(name) {
  const custom = name && !WALLPAPERS.includes(name);
  WALLPAPERS.forEach((w) => document.body.classList.remove(`wp-${w}`));
  if (custom) {
    document.body.style.setProperty('--wallpaper-image', `url("${name}")`);
    document.body.classList.add('wp-custom');
  } else {
    document.body.classList.remove('wp-custom');
    document.body.classList.add(`wp-${name || 'sunrise'}`);
  }
}

/* ---------------- startup ---------------- */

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

async function loadEverything() {
  const conn = store.conn;
  const [states, areas, devices, registry] = await Promise.all([
    conn.getStates(),
    conn.getAreas().catch(() => []),
    conn.getDevices().catch(() => []),
    conn.getEntityRegistry().catch(() => []),
  ]);
  store.states = Object.fromEntries(states.map((s) => [s.entity_id, s]));
  store.areas = areas.map((a) => ({ area_id: a.area_id, name: a.name }));
  const deviceArea = Object.fromEntries(devices.map((d) => [d.id, d.area_id]));
  store.entityArea = {};
  store.hiddenByRegistry = new Set();
  for (const r of registry) {
    const area = r.area_id || (r.device_id ? deviceArea[r.device_id] : null);
    if (area) store.entityArea[r.entity_id] = area;
    if (r.hidden_by || r.disabled_by || r.entity_category) store.hiddenByRegistry.add(r.entity_id);
  }
  await conn.subscribeEvents('state_changed', onStateChanged);
  render();
}

async function start() {
  const settings = loadSettings();
  if (settings.hideUnavailable != null) config.hideUnavailable = settings.hideUnavailable;
  applyWallpaper(settings.wallpaper || config.wallpaper);
  initSheet({ state, call, name: (e) => M.shortName(e, areaName(areaOfEntity(e.entity_id))), areaName: (id) => areaName(areaOfEntity(id)), url, cameraUrl });

  $('#settings-btn').addEventListener('click', openSettings);
  $('#menu-btn').addEventListener('click', () => document.body.classList.toggle('nav-open'));
  $('#nav-scrim').addEventListener('click', () => document.body.classList.remove('nav-open'));

  try { store.view = JSON.parse(sessionStorage.getItem('hd.view')) || { type: 'home' }; } catch { /* ignore */ }

  const demo = new URLSearchParams(location.search).has('demo') || settings.demo || config.demo;
  showStatus('Connecting to Home Assistant…');
  try {
    if (demo) {
      store.conn = new DemoConnection();
      store.hassUrl = '';
      document.body.classList.add('is-demo');
    } else {
      const auth = await resolveAuth(config);
      store.hassUrl = auth.hassUrl;
      store.conn = new HAConnection(auth.hassUrl, auth.getToken);
      await store.conn.connect();
      store.conn.addEventListener('disconnected', () => showStatus('Reconnecting…'));
      store.conn.addEventListener('reconnected', async () => {
        showStatus('');
        await loadEverything();
      });
    }
    await loadEverything();
    showStatus('');
  } catch (err) {
    console.error(err);
    const hint = err.code === 'auth_invalid'
      ? 'Home Assistant rejected the login.'
      : `Couldn't reach Home Assistant${store.hassUrl ? ` at ${store.hassUrl}` : ''}.`;
    showStatus(hint, { error: true, action: { label: 'Settings', run: openSettings } });
    $('#content').innerHTML = '';
    const help = h('div', 'empty');
    help.innerHTML = 'Open <b>Settings</b> to set your Home Assistant URL or access token, or try <a href="?demo">demo mode</a>.';
    $('#content').appendChild(help);
  }

  // iPad sleeps a lot: when it wakes, make sure the socket is still alive.
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden || !store.conn) return;
    try {
      await store.conn.ping();
    } catch {
      store.conn.reconnectNow();
    }
    keepAwake();
  });
  keepAwake();
}

let wakeLock = null;
async function keepAwake() {
  if (!config.keepScreenOn || !('wakeLock' in navigator) || document.hidden) return;
  try { wakeLock = await navigator.wakeLock.request('screen'); } catch { wakeLock = null; }
}

start();
