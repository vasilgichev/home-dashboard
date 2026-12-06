// Network tile on the home face, from the TP-Link Deco (TP-Link Router integration):
// internet up or down, speed, how many devices are online. Tap for the breakdown and the
// Wi-Fi networks (main, IoT, guest): each on or off as a whole or band by band.

let ctx = null;
const tiles = new Set();
const HOURS = 24; // how far back the tile's speed graph goes
const hist = { down: [], up: [], loaded: 0 }; // [{ t: ms, v: Mbps }] oldest first

const live = (e) => e && !['unavailable', 'unknown', ''].includes(e.state);
const n = (id) => {
  const v = parseFloat(ctx.state(id)?.state);
  return Number.isFinite(v) ? Math.round(v) : null;
};
// A sensor setting may list several entities (e.g. Fast.com, then Speedtest): the first that exists is used.
const pick = (v) => [].concat(v || []).find((id) => ctx.state(id)) || null;
const cfg = () => {
  const c = ctx?.config.network || {};
  return { ...c, download: pick(c.download), upload: pick(c.upload), ping: pick(c.ping), traffic: c.traffic || {} };
};
const allIds = (c) => [c.download, c.upload, c.ping, c.reboot, c.traffic?.download, c.traffic?.upload, ...(c.wifiNetworks || []).flatMap((w) => w.switches || [])].flatMap((v) => [].concat(v || []));

export function networkEnabled() {
  const c = cfg();
  return !!ctx && !!(ctx.state(c.clients) || ctx.state(c.internet));
}

/** Online if the router has a public address; unknown if we can't hear the router. */
function internet() {
  const e = ctx.state(cfg().internet);
  if (!e || e.state === 'unavailable') return 'unknown';
  return /^\d+\.\d+\.\d+\.\d+$/.test(e.state) && !e.state.startsWith('0.') ? 'online' : 'offline';
}

function guest() {
  const ids = (cfg().guest || []).filter((id) => live(ctx.state(id)));
  return { ids, on: ids.filter((id) => ctx.state(id).state === 'on') };
}

export function networkTile() {
  const el = document.createElement('div');
  el.className = 'tile glass acc net-tile';
  el.innerHTML = '<div class="net-info"><div class="t-icon"><i class="mdi"></i><span class="net-badge" title="Guest Wi-Fi on"><i class="mdi mdi-account-multiple"></i></span></div>'
    + '<div class="t-name">Network</div><div class="t-sub"></div></div><div class="net-graph"></div>';
  ctx.bindPress(el, { onTap: openDetails, onLong: openDetails });
  tiles.add(el);
  paint(el);
  return el;
}

function openDetails() {
  ctx.openPanel('Network', (body) => {
    const el = document.createElement('div');
    el.className = 'net-panel';
    el.innerHTML = `
      <div class="net-row net-inet"><span class="net-dot"></span><div><div class="net-title"></div><div class="net-sub"></div></div></div>
      <div class="net-speed" hidden>
        <div data-s="download"><i class="mdi mdi-arrow-down-bold"></i><b></b><span>Download</span></div>
        <div data-s="upload"><i class="mdi mdi-arrow-up-bold"></i><b></b><span>Upload</span></div>
        <div data-s="ping"><i class="mdi mdi-timer-outline"></i><b></b><span>Ping</span></div>
      </div>
      <div class="net-speed-note" hidden><span></span><button class="net-test">Test now</button></div>
      <div class="net-stats">
        <div data-k="wifi"><i class="mdi mdi-wifi"></i><b></b><span>Wi-Fi</span></div>
        <div data-k="wired"><i class="mdi mdi-ethernet"></i><b></b><span>Wired</span></div>
        <div data-k="iot"><i class="mdi mdi-home-automation"></i><b></b><span>Smart home</span></div>
        <div data-k="guests"><i class="mdi mdi-account-multiple-outline"></i><b></b><span>Guests</span></div>
      </div>
      <div class="net-wifi"></div>
      <div class="net-foot"><span class="net-router"></span><button class="net-reboot" hidden><i class="mdi mdi-restart"></i> Restart router</button></div>`;
    buildWifi(el.querySelector('.net-wifi'));
    el.querySelector('.net-test').addEventListener('click', (ev) => runSpeedTest(ev.currentTarget));
    el.querySelector('.net-reboot').addEventListener('click', (ev) => reboot(ev.currentTarget));
    body.appendChild(el);
    tiles.add(el);
    paint(el);
  });
}

/** Restart the Deco: asks for a second tap, as the internet and Wi-Fi drop for a few minutes. */
async function reboot(btn) {
  const id = cfg().reboot;
  if (!(btn.dataset.armed && Date.now() - Number(btn.dataset.armed) < 4000)) {
    btn.dataset.armed = Date.now();
    btn.classList.add('armed');
    ctx.toast('Tap again to restart the router – internet and Wi-Fi go down for a few minutes');
    setTimeout(() => { if (Date.now() - Number(btn.dataset.armed || 0) >= 3900) { delete btn.dataset.armed; btn.classList.remove('armed'); } }, 4100);
    return;
  }
  delete btn.dataset.armed;
  btn.classList.remove('armed');
  btn.classList.add('busy');
  try {
    await ctx.callService('button', 'press', { entity_id: id });
    ctx.toast('Router restarting – back in a few minutes (this iPad will reconnect by itself)');
  } catch (err) {
    ctx.toast(`The router didn't respond: ${err.message || err}`);
  } finally {
    setTimeout(() => btn.classList.remove('busy'), 3000);
  }
}

/** Speedtest.net measures on its own schedule; this asks for a fresh measurement now. */
async function runSpeedTest(btn) {
  const c = cfg();
  if (!ctx.state(c.download)) return;
  btn.disabled = true;
  btn.textContent = 'Testing…';
  try {
    await ctx.callService('homeassistant', 'update_entity', { entity_id: [c.download, c.upload, c.ping].filter(Boolean) });
    ctx.toast('Speed test running – the result appears in about half a minute');
  } catch (err) {
    ctx.toast(`Speed test didn't start: ${err.message || err}`);
  } finally {
    setTimeout(() => { btn.disabled = false; btn.textContent = 'Test now'; }, 30000);
  }
}

/** A data rate in Mbit/s, whatever unit the sensor uses (Mbit/s, kbit/s, KiB/s, MB/s…). */
const rateToMbps = (v, unit = 'Mbit/s') => {
  const u = unit.toLowerCase();
  const bytes = /B\/s$/.test(unit) ? 8 : 1; // KiB/s, MB/s: bytes (capital B)
  const k = u.startsWith('g') ? 1e9 : u.startsWith('m') ? 1e6 : u.startsWith('k') ? 1e3 : 1;
  const bin = u.includes('ib') ? 1.024 ** ({ 1e9: 3, 1e6: 2, 1e3: 1 }[k] || 0) : 1;
  return (v * k * bin * bytes) / 1e6;
};
const mbps = (id) => {
  const e = ctx.state(id);
  const v = parseFloat(e?.state);
  if (!Number.isFinite(v)) return null;
  return rateToMbps(v, e.attributes.unit_of_measurement || 'Mbit/s');
};
/** Live traffic: 0.4 Mbps, 3.2 Mbps, 46 Mbps. */
const fmtRate = (v) => (v == null ? '–' : v < 10 ? `${(Math.round(v * 10) / 10).toFixed(1)} Mbps` : fmtSpeed(v));
/** "by Speedtest · Sofia" – which test, and against which server. */
function speedSource(c) {
  if (/fast/i.test(c.download)) return ' by Fast.com';
  const srv = ctx.state(c.download)?.attributes.server;
  return srv?.location ? ` by Speedtest · ${srv.location}` : ' by Speedtest';
}
/** Mbps from a recorded value, in the unit the sensor reports now. */
const toMbps = (id, v) => rateToMbps(v, ctx.state(id)?.attributes.unit_of_measurement || 'Mbit/s');

/** Download and upload over the last day, one line each. */
function speedGraph() {
  const now = Date.now(); const t0 = now - HOURS * 3600000;
  const down = hist.down.filter((p) => p.t >= t0);
  const up = hist.up.filter((p) => p.t >= t0);
  if (down.length + up.length < 3) return '<div class="net-graph-empty">The speed graph fills in as tests run</div>';
  const W = 200; const H = 100; const P = 4;
  const all = [...down, ...up].map((p) => p.v);
  const top = Math.max(...all, 1); const bottom = Math.min(...all);
  // Zoom to the data (so a dip shows), but never so far that small wobbles look dramatic.
  const spread = Math.max(top - bottom, top * 0.25);
  const hi = top + spread * 0.12; const lo = Math.max(0, top - spread * 1.3);
  const x = (t) => P + ((t - t0) / (now - t0)) * (W - 2 * P);
  const y = (v) => P + (1 - (v - lo) / (hi - lo)) * (H - 2 * P);
  const path = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const area = (pts) => (pts.length > 1 ? `${path(pts)}L${x(pts[pts.length - 1].t).toFixed(1)},${H}L${x(pts[0].t).toFixed(1)},${H}Z` : '');
  const dot = (pts, k) => {
    const p = pts[pts.length - 1];
    return p ? `<span class="net-g-dot net-${k}" style="left:${((x(p.t) / W) * 100).toFixed(1)}%;top:${((y(p.v) / H) * 100).toFixed(1)}%"></span>` : '';
  };
  const c = cfg();
  const ping = parseFloat(ctx.state(c.ping)?.state);
  const lastDown = mbps(c.download); const lastUp = mbps(c.upload);
  const num = (v) => (v == null ? '–' : v >= 1000 ? `${(v / 1000).toFixed(1)}G` : Math.round(v));
  return `<div class="net-g-plot"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <path class="net-g-area" d="${area(down)}"/>
      <path class="net-g-line net-up" d="${path(up)}" vector-effect="non-scaling-stroke"/>
      <path class="net-g-line net-down" d="${path(down)}" vector-effect="non-scaling-stroke"/>
    </svg>${dot(up, 'up')}${dot(down, 'down')}<span class="net-g-label">Speed test · ${HOURS} h</span></div>
    <div class="net-g-foot"><span><b class="net-down">↓</b> ${num(lastDown)} <b class="net-up">↑</b> ${num(lastUp)} Mbps</span><span>${Number.isFinite(ping) ? `${ping < 10 ? Math.round(ping * 10) / 10 : Math.round(ping)} ms` : ''}</span></div>`;
}

async function loadHistory() {
  const c = cfg();
  const ids = [c.download, c.upload].filter(Boolean);
  if (!ids.length || !ctx.history) return;
  hist.loaded = Date.now();
  try {
    const rows = await ctx.history(ids, new Date(Date.now() - HOURS * 3600000));
    const pts = (id) => (rows?.[id] || [])
      .map((r) => ({ t: (r.lu ?? r.lc) * 1000, v: toMbps(id, parseFloat(r.s)) }))
      .filter((p) => Number.isFinite(p.v) && Number.isFinite(p.t));
    hist.down = pts(c.download);
    hist.up = c.upload ? pts(c.upload) : [];
  } catch (err) {
    console.warn('Network speed history failed', err);
  }
  tiles.forEach(paint);
}

const fmtSpeed = (v) => (v == null ? '–' : v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)} Gbps` : `${Math.round(v)} Mbps`);

// The Wi-Fi networks and their bands (main, IoT, guest), each band a Deco switch.
const networks = () => (cfg().wifiNetworks || []).filter((w) => (w.switches || []).some((id) => ctx.state(id)));
const bandOf = (id) => (ctx.state(id)?.attributes.friendly_name || id).match(/(2[._]?4|5|6)\s*G/i)?.[1].replace('_', '.') || '?';

function buildWifi(box) {
  networks().forEach((w, i) => {
    const net = document.createElement('div');
    net.className = 'net-net';
    net.dataset.net = i;
    net.innerHTML = `<button class="net-row net-master"><i class="mdi ${w.icon || 'mdi-wifi'}"></i>
        <div><div class="net-title"></div><div class="net-sub"></div></div><span class="net-switch"><span></span></span></button>
      <div class="net-bands">${w.switches.filter((id) => ctx.state(id)).map((id) => `<button data-id="${id}">${bandOf(id)} GHz</button>`).join('')}</div>`;
    net.querySelector('.net-title').textContent = w.name;
    net.querySelector('.net-master').addEventListener('click', (ev) => toggleNetwork(w, ev.currentTarget));
    net.querySelectorAll('.net-bands button').forEach((b) => b.addEventListener('click', () => toggleBand(w, b)));
    box.appendChild(net);
  });
}

const usable = (w) => w.switches.filter((id) => live(ctx.state(id)));
const onOf = (w) => usable(w).filter((id) => ctx.state(id).state === 'on');

/** Turning the main Wi-Fi off can cut off this iPad: ask for a second tap first. */
function confirmed(w, btn, what) {
  if (!w.careful) return true;
  if (btn.dataset.armed && Date.now() - Number(btn.dataset.armed) < 4000) { delete btn.dataset.armed; btn.classList.remove('armed'); return true; }
  btn.dataset.armed = Date.now();
  btn.classList.add('armed');
  ctx.toast(`Tap again to turn off ${what} – devices on it (maybe this iPad) will disconnect`);
  setTimeout(() => { if (btn.dataset.armed && Date.now() - Number(btn.dataset.armed) >= 3900) { delete btn.dataset.armed; btn.classList.remove('armed'); } }, 4100);
  return false;
}

async function setSwitches(ids, on, btn, label) {
  btn.classList.add('busy');
  try {
    await ctx.callService('switch', on ? 'turn_on' : 'turn_off', { entity_id: ids });
    ctx.toast(`${label}: turning ${on ? 'on' : 'off'}… (the Deco takes a minute)`);
  } catch (err) {
    ctx.toast(`The Deco didn't respond: ${err.message || err}`);
  } finally {
    setTimeout(() => btn.classList.remove('busy'), 2000);
  }
}

function toggleNetwork(w, btn) {
  const ids = usable(w);
  if (!ids.length) { ctx.toast(`The Deco doesn't let Home Assistant switch ${w.name} – use the Deco app`); return; }
  const turnOn = onOf(w).length === 0;
  if (!turnOn && !confirmed(w, btn, w.name)) return;
  setSwitches(ids, turnOn, btn, w.name);
}

function toggleBand(w, b) {
  const id = b.dataset.id;
  if (!live(ctx.state(id))) return;
  const turnOn = ctx.state(id).state !== 'on';
  if (!turnOn && !confirmed(w, b, `${w.name} ${bandOf(id)} GHz`)) return;
  setSwitches([id], turnOn, b, `${w.name} ${bandOf(id)} GHz`);
}

function paint(el) {
  if (!el.isConnected && el.dataset.painted) { tiles.delete(el); return; }
  el.dataset.painted = '1';
  const c = cfg();
  const inet = internet();
  const total = n(c.clients);
  const g = guest();
  const guestOn = g.on.length > 0;

  if (el.classList.contains('net-tile')) {
    el.classList.toggle('up', inet === 'online');
    el.classList.toggle('alert', inet === 'offline');
    el.querySelector('.t-icon > i').className = `mdi ${inet === 'offline' ? 'mdi-web-off' : 'mdi-web'}`;
    el.classList.toggle('guest', guestOn);
    // What's going through the router right now; the speed test is under the graph.
    const down = mbps(c.traffic.download);
    const up = mbps(c.traffic.upload);
    const sub = el.querySelector('.t-sub');
    const speed = inet !== 'offline' && down != null;
    sub.classList.toggle('net-speeds', speed);
    if (speed) {
      sub.replaceChildren(...[['↓', fmtRate(down)], ['↑', up != null ? fmtRate(up) : null], ['', 'in use now']].filter(([, t]) => t).map(([arrow, t]) => {
        const line = document.createElement('span');
        if (arrow) {
          const a = document.createElement('b');
          a.className = arrow === '↓' ? 'net-down' : 'net-up';
          a.textContent = `${arrow} `;
          line.append(a);
        }
        line.append(t);
        if (!arrow) line.className = 'net-now';
        return line;
      }));
    } else {
      sub.textContent = inet === 'offline' ? 'Internet down' : guestOn ? 'Guest Wi-Fi on'
        : inet === 'unknown' ? 'No router data' : total != null ? `${total} devices` : 'Online';
    }
    el.title = guestOn ? 'Guest Wi-Fi is on' : '';
    if (!hist.loaded) loadHistory();
    el.querySelector('.net-graph').innerHTML = speedGraph();
    return;
  }

  el.querySelector('.net-inet').className = `net-row net-inet ${inet}`;
  el.querySelector('.net-inet .net-title').textContent = inet === 'online' ? 'Internet is up' : inet === 'offline' ? 'Internet is down' : "Can't reach the Deco";
  const type = ctx.state(c.connection)?.state;
  el.querySelector('.net-inet .net-sub').textContent = inet === 'online'
    ? [total != null ? `${total} devices online` : '', type && live(ctx.state(c.connection)) ? type.toUpperCase() : '',
      mbps(c.traffic.download) != null ? `using ↓ ${fmtRate(mbps(c.traffic.download))} ↑ ${fmtRate(mbps(c.traffic.upload))}` : ''].filter(Boolean).join(' · ')
    : inet === 'offline' ? 'The Deco has no internet address' : 'No data from the router';
  const hasSpeed = !!ctx.state(c.download);
  el.querySelector('.net-speed').hidden = !hasSpeed;
  el.querySelector('.net-speed-note').hidden = !hasSpeed;
  if (hasSpeed) {
    el.querySelector('[data-s="upload"]').hidden = !c.upload;
    el.querySelector('[data-s="ping"]').hidden = !c.ping;
    el.querySelector('.net-speed').style.setProperty('--speed-cols', 1 + !!c.upload + !!c.ping);
    el.querySelector('[data-s="download"] b').textContent = fmtSpeed(mbps(c.download));
    el.querySelector('[data-s="upload"] b').textContent = fmtSpeed(mbps(c.upload));
    const ping = parseFloat(ctx.state(c.ping)?.state);
    el.querySelector('[data-s="ping"] b').textContent = Number.isFinite(ping) ? `${Math.round(ping)} ms` : '–';
    const at = Date.parse(ctx.state(c.download).last_updated);
    const when = Number.isFinite(at) ? new Date(at) : null;
    el.querySelector('.net-speed-note span').textContent = when
      ? `Measured ${when.toDateString() === new Date().toDateString() ? 'at' : when.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${speedSource(c)}`
      : '';
  }
  for (const [k, id] of Object.entries({ wifi: c.wifi, wired: c.wired, iot: c.iot, guests: c.guests })) {
    const box = el.querySelector(`[data-k="${k}"]`);
    const v = n(id);
    box.hidden = !ctx.state(id);
    box.querySelector('b').textContent = v ?? '–';
  }
  el.querySelectorAll('.net-net').forEach((net) => {
    const w = networks()[Number(net.dataset.net)];
    if (!w) return;
    const ids = usable(w); const on = onOf(w);
    const master = net.querySelector('.net-master');
    const clients = w.clients && n(w.clients);
    // The Deco may not offer a network's switches (IoT), but devices on it show it's up.
    const upAnyway = !ids.length && clients > 0;
    master.classList.toggle('on', on.length > 0 || upAnyway);
    master.classList.toggle('unavailable', !ids.length && !upAnyway);
    master.classList.toggle('readonly', upAnyway);
    net.classList.toggle('no-bands', !ids.length);
    net.querySelector('.net-sub').textContent = upAnyway ? `On · ${clients} connected`
      : !ids.length ? 'Not available from the Deco'
        : on.length ? `On · ${on.map(bandOf).join(', ')} GHz${clients ? ` · ${clients} connected` : ''}` : 'Off';
    net.querySelectorAll('.net-bands button').forEach((b) => {
      const e = ctx.state(b.dataset.id);
      b.classList.toggle('on', e?.state === 'on');
      b.disabled = !live(e);
    });
  });
  const cpu = n(c.cpu); const mem = n(c.memory);
  el.querySelector('.net-router').textContent = cpu != null || mem != null
    ? `Deco: processor ${cpu ?? '–'}% · memory ${mem ?? '–'}%` : '';
  el.querySelector('.net-reboot').hidden = !(c.reboot && ctx.state(c.reboot) && ctx.state(c.reboot).state !== 'unavailable');
}

export function networkStateChanged(id) {
  if (!ctx || !tiles.size) return;
  const c = cfg();
  const add = (key, sensor) => {
    const v = id === sensor && mbps(sensor);
    if (v == null || v === false) return;
    hist[key].push({ t: Date.now(), v });
    while (hist[key].length && hist[key][0].t < Date.now() - HOURS * 3600000) hist[key].shift();
  };
  add('down', c.download);
  add('up', c.upload);
  if ([c.internet, c.clients, c.wifi, c.wired, c.iot, c.guests, c.cpu, c.memory, c.connection, ...allIds(ctx.config.network || {}), ...(c.guest || [])].includes(id)) tiles.forEach(paint);
}

export function initNetwork(context) {
  ctx = context;
  setInterval(loadHistory, 30 * 60_000);
}
