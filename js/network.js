// Network tile on the home face, from the TP-Link Deco (TP-Link Router integration):
// internet up or down and how many devices are online. Tap for the breakdown and the
// Guest Wi-Fi switch (all bands on or off together).

let ctx = null;
const tiles = new Set();

const live = (e) => e && !['unavailable', 'unknown', ''].includes(e.state);
const n = (id) => {
  const v = parseFloat(ctx.state(id)?.state);
  return Number.isFinite(v) ? Math.round(v) : null;
};
// A sensor setting may list several entities (e.g. Fast.com, then Speedtest): the first that exists is used.
const pick = (v) => [].concat(v || []).find((id) => ctx.state(id)) || null;
const cfg = () => {
  const c = ctx?.config.network || {};
  return { ...c, download: pick(c.download), upload: pick(c.upload), ping: pick(c.ping) };
};
const allIds = (c) => [c.download, c.upload, c.ping].flatMap((v) => [].concat(v || []));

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
  el.innerHTML = '<div class="t-icon"><i class="mdi"></i><span class="net-badge" title="Guest Wi-Fi on"><i class="mdi mdi-account-multiple"></i></span></div>'
    + '<div class="t-name">Network</div><div class="t-sub"></div>';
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
      <button class="net-row net-guest"><i class="mdi mdi-wifi-star"></i>
        <div><div class="net-title">Guest Wi-Fi</div><div class="net-sub"></div></div>
        <span class="net-switch"><span></span></span></button>
      <div class="net-router"></div>`;
    el.querySelector('.net-guest').addEventListener('click', (ev) => toggleGuest(ev.currentTarget));
    el.querySelector('.net-test').addEventListener('click', (ev) => runSpeedTest(ev.currentTarget));
    body.appendChild(el);
    tiles.add(el);
    paint(el);
  });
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

const mbps = (id) => {
  const e = ctx.state(id);
  const v = parseFloat(e?.state);
  if (!Number.isFinite(v)) return null;
  const unit = (e.attributes.unit_of_measurement || 'Mbit/s').toLowerCase();
  return unit.startsWith('g') ? v * 1000 : unit.startsWith('k') ? v / 1000 : v;
};
/** "by Speedtest · Sofia" – which test, and against which server. */
function speedSource(c) {
  if (/fast/i.test(c.download)) return ' by Fast.com';
  const srv = ctx.state(c.download)?.attributes.server;
  return srv?.location ? ` by Speedtest · ${srv.location}` : ' by Speedtest';
}
const fmtSpeed = (v) => (v == null ? '–' : v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)} Gbps` : `${Math.round(v)} Mbps`);

async function toggleGuest(btn) {
  const g = guest();
  if (!g.ids.length) return;
  const turnOn = g.on.length === 0;
  btn.classList.add('busy');
  try {
    await ctx.callService('switch', turnOn ? 'turn_on' : 'turn_off', { entity_id: g.ids });
    ctx.toast(`Guest Wi-Fi: turning ${turnOn ? 'on' : 'off'}… (the Deco takes a minute)`);
  } catch (err) {
    ctx.toast(`The Deco didn't respond: ${err.message || err}`);
  } finally {
    setTimeout(() => btn.classList.remove('busy'), 2000);
  }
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
    const down = mbps(c.download);
    const up = mbps(c.upload);
    const sub = el.querySelector('.t-sub');
    const speed = inet !== 'offline' && down != null;
    sub.classList.toggle('net-speeds', speed);
    if (speed) {
      // Short lines: ↓ 775 Mbps / ↑ 809 Mbps / Ping 1.2 ms
      const ping = parseFloat(ctx.state(c.ping)?.state);
      const pingText = Number.isFinite(ping) ? `Ping ${ping < 10 ? Math.round(ping * 10) / 10 : Math.round(ping)} ms` : null;
      sub.replaceChildren(...[`↓ ${fmtSpeed(down)}`, up != null ? `↑ ${fmtSpeed(up)}` : null, pingText].filter(Boolean).map((t) => {
        const line = document.createElement('span');
        line.textContent = t;
        return line;
      }));
    } else {
      sub.textContent = inet === 'offline' ? 'Internet down' : guestOn ? 'Guest Wi-Fi on'
        : inet === 'unknown' ? 'No router data' : total != null ? `${total} devices` : 'Online';
    }
    el.title = guestOn ? 'Guest Wi-Fi is on' : '';
    return;
  }

  el.querySelector('.net-inet').className = `net-row net-inet ${inet}`;
  el.querySelector('.net-inet .net-title').textContent = inet === 'online' ? 'Internet is up' : inet === 'offline' ? 'Internet is down' : "Can't reach the Deco";
  const type = ctx.state(c.connection)?.state;
  el.querySelector('.net-inet .net-sub').textContent = inet === 'online'
    ? [total != null ? `${total} devices online` : '', type && live(ctx.state(c.connection)) ? type.toUpperCase() : ''].filter(Boolean).join(' · ')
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
  const gb = el.querySelector('.net-guest');
  gb.hidden = !g.ids.length;
  gb.classList.toggle('on', guestOn);
  const bands = g.on.map((id) => (ctx.state(id).attributes.friendly_name || id).match(/(2\.4|5|6)\s*G/i)?.[1]).filter(Boolean);
  gb.querySelector('.net-sub').textContent = guestOn
    ? `On${bands.length ? ` · ${bands.join(', ')} GHz` : ''}${n(c.guests) ? ` · ${n(c.guests)} connected` : ''}`
    : 'Off';
  const cpu = n(c.cpu); const mem = n(c.memory);
  el.querySelector('.net-router').textContent = cpu != null || mem != null
    ? `Deco: processor ${cpu ?? '–'}% · memory ${mem ?? '–'}%` : '';
}

export function networkStateChanged(id) {
  if (!ctx || !tiles.size) return;
  const c = cfg();
  if ([c.internet, c.clients, c.wifi, c.wired, c.iot, c.guests, c.cpu, c.memory, c.connection, ...allIds(ctx.config.network || {}), ...(c.guest || [])].includes(id)) tiles.forEach(paint);
}

export function initNetwork(context) {
  ctx = context;
}
