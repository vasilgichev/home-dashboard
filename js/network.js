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
const cfg = () => ctx?.config.network || {};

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
  el.innerHTML = '<div class="t-icon"><i class="mdi"></i></div><div class="t-name">Network</div><div class="t-sub"></div>';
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
    body.appendChild(el);
    tiles.add(el);
    paint(el);
  });
}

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
    el.querySelector('.t-icon i').className = `mdi ${inet === 'offline' ? 'mdi-web-off' : 'mdi-web'}`;
    el.querySelector('.t-sub').textContent = inet === 'offline' ? 'Internet down'
      : guestOn ? 'Guest Wi-Fi on'
        : inet === 'unknown' ? 'No router data' : total != null ? `${total} devices` : 'Online';
    return;
  }

  el.querySelector('.net-inet').className = `net-row net-inet ${inet}`;
  el.querySelector('.net-inet .net-title').textContent = inet === 'online' ? 'Internet is up' : inet === 'offline' ? 'Internet is down' : "Can't reach the Deco";
  const type = ctx.state(c.connection)?.state;
  el.querySelector('.net-inet .net-sub').textContent = inet === 'online'
    ? [total != null ? `${total} devices online` : '', type && live(ctx.state(c.connection)) ? type.toUpperCase() : ''].filter(Boolean).join(' · ')
    : inet === 'offline' ? 'The Deco has no internet address' : 'No data from the router';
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
  if ([c.internet, c.clients, c.wifi, c.wired, c.iot, c.guests, c.cpu, c.memory, c.connection, ...(c.guest || [])].includes(id)) tiles.forEach(paint);
}

export function initNetwork(context) {
  ctx = context;
}
