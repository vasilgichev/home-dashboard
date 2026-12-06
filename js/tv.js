// TVs tile on the home face: one screen per TV with what it's showing and a power button.
// Tap the tile for a remote: arrows, OK, back, home, play/pause, volume and favourite apps.
// Works with Android TV Remote (Sony/Google TV): remote.turn_on / send_command; what's
// playing comes from its current app or the TV's Google Cast player.

let ctx = null;
const tiles = new Set();
let shown = null; // the TV the remote panel is showing

// Android/Google TV app packages and what to call them.
const APPS = {
  'com.stremio.one': 'Stremio',
  'com.formulaone.production': 'F1 TV',
  'com.android.tv.settings': 'Settings',
  'com.google.android.apps.tv.dreamx': 'Screensaver',
  'com.netflix.ninja': 'Netflix',
  'com.google.android.youtube.tv': 'YouTube',
  'com.google.android.youtube.tvkids': 'YouTube Kids',
  'com.amazon.amazonvideo.livingroom': 'Prime Video',
  'com.disney.disneyplus': 'Disney+',
  'com.wbd.stream': 'Max',
  'com.hbo.hbonow': 'HBO Max',
  'com.apple.atve.androidtv.appletv': 'Apple TV',
  'com.spotify.tv.android': 'Spotify',
  'com.plexapp.android': 'Plex',
  'com.sony.dtv.tvx': 'TV',
  'com.sony.dtv.bravialifehack': 'Sony',
  'com.google.android.tvlauncher': 'Home',
  'com.google.android.apps.tv.launcherx': 'Home',
};
const FAVOURITES = [
  // link: the app's own web/app link, which some TVs accept when they refuse the package name.
  { name: 'Stremio', app: 'com.stremio.one', link: 'stremio:///', icon: 'mdi-movie-open-play' },
  { name: 'YouTube', app: 'com.google.android.youtube.tv', link: 'https://www.youtube.com', icon: 'mdi-youtube' },
  { name: 'F1 TV', app: 'com.formulaone.production', link: 'https://f1tv.formula1.com', icon: 'mdi-flag-checkered' },
];

const appName = (pkg) => {
  if (!pkg) return '';
  if (APPS[pkg]) return APPS[pkg];
  const last = String(pkg).split('.').pop().replace(/[_-]+/g, ' ');
  return last.charAt(0).toUpperCase() + last.slice(1);
};

const live = (e) => e && !['unavailable', 'unknown'].includes(e.state);
// Every configured TV that Home Assistant knows, reachable or not: a TV in standby can drop
// its connection every minute, and the tile shouldn't keep losing and regaining it.
const tvs = () => (ctx?.config.tvs || []).filter((t) => ctx.state(t.remote) || ctx.state(t.player));

/** On, off or unreachable, and a few words on what it's showing. */
function describe(t) {
  const r = ctx.state(t.remote);
  const p = ctx.state(t.player);
  const on = live(r) ? r.state === 'on' : live(p) ? !['off', 'standby'].includes(p.state) : false;
  if (!on) return { on: false, text: 'Off', detail: '' };
  const app = appName(r?.attributes.current_activity) || p?.attributes.app_name || '';
  const title = p && ['playing', 'paused'].includes(p.state) ? [p.attributes.media_title, p.attributes.media_artist || p.attributes.media_series_title].filter(Boolean).join(' · ') : '';
  const text = app === 'Home' ? 'Home screen' : app && app !== 'Systemui' ? app : 'On';
  return { on: true, text, detail: title, paused: p?.state === 'paused' };
}

export function tvsEnabled() {
  return tvs().length > 0;
}

export function tvTile() {
  const el = document.createElement('div');
  el.className = 'tile glass tv-tile';
  el.innerHTML = '<div class="tv-cells"></div>';
  buildCells(el);
  // Open the remote on the TV that was tapped.
  let tapped = null;
  el.addEventListener('pointerdown', (ev) => { tapped = ev.target.closest('.tv-cell')?.dataset.tv; }, { capture: true });
  const open = () => openRemote(tvs().find((t) => t.name === tapped) || tvs()[0]);
  ctx.bindPress(el, { onTap: open, onLong: open });
  tiles.add(el);
  paint(el);
  return el;
}

/** One screen per TV that Home Assistant can reach. Rebuilt when one comes or goes
 * (e.g. a TV that was still reconnecting when the tile was made, after a restart). */
function buildCells(el) {
  const wrap = el.querySelector('.tv-cells');
  const list = tvs();
  wrap.dataset.names = list.map((t) => t.name).join('|');
  wrap.replaceChildren(...list.map((t) => {
    const c = document.createElement('div');
    c.className = 'tv-cell';
    c.dataset.tv = t.name;
    c.innerHTML = `<div class="tv-screen"><span class="tv-app"></span>
        <button class="tv-pw" aria-label="Turn ${t.name} on or off"><i class="mdi mdi-power"></i></button></div>
      <div class="tv-label"></div><div class="tv-state"></div>`;
    c.querySelector('.tv-label').textContent = t.short || t.name;
    c.querySelector('.tv-pw').addEventListener('click', (ev) => { ev.stopPropagation(); power(t, ev.currentTarget); });
    return c;
  }));
}

async function call(domain, service, data, what) {
  try {
    await ctx.callService(domain, service, data);
    return true;
  } catch (err) {
    ctx.toast(`${what} didn't respond: ${err.message || err}`);
    return false;
  }
}

async function power(t, btn) {
  const { on } = describe(t);
  btn?.classList.add('busy');
  const ok = live(ctx.state(t.remote))
    ? await call('remote', on ? 'turn_off' : 'turn_on', { entity_id: t.remote }, t.name)
    : await call('media_player', on ? 'turn_off' : 'turn_on', { entity_id: t.player }, t.name);
  if (ok) ctx.toast(`${t.name}: turning ${on ? 'off' : 'on'}…`);
  setTimeout(() => btn?.classList.remove('busy'), 2000);
}

const key = (t, command) => call('remote', 'send_command', { entity_id: t.remote, command }, t.name);

/** Volume: the soundbar if the TV plays through one (Sonos), else the TV's own keys. */
function volume(t, dir) {
  const bar = t.volume && ctx.state(t.volume);
  if (live(bar) && bar.attributes.volume_level != null) {
    const v = Math.max(0, Math.min(1, Math.round((bar.attributes.volume_level + dir * 0.03) * 100) / 100));
    return call('media_player', 'volume_set', { entity_id: t.volume, volume_level: v }, t.volumeName || 'The soundbar');
  }
  return key(t, dir > 0 ? 'VOLUME_UP' : 'VOLUME_DOWN');
}

function mute(t) {
  const bar = t.volume && ctx.state(t.volume);
  if (live(bar) && bar.attributes.is_volume_muted != null) {
    return call('media_player', 'volume_mute', { entity_id: t.volume, is_volume_muted: !bar.attributes.is_volume_muted }, t.volumeName || 'The soundbar');
  }
  return key(t, 'VOLUME_MUTE');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const activity = (t) => ctx.state(t.remote)?.attributes.current_activity || '';
const log = (msg) => ctx.report?.(`TV: ${msg}`);

/** Opens an app. A TV that is off (or in standby) is woken first: an app sent while it is
 * still waking up gets dropped. Then checks the app really came up, and tries once more. */
async function openApp(t, app, btn) {
  const name = appName(app);
  btn?.classList.add('busy');
  try {
    if (!describe(t).on) {
      ctx.toast(`Turning on ${t.name}…`);
      if (!await call('remote', 'turn_on', { entity_id: t.remote }, t.name)) return;
      for (let i = 0; i < 16 && ctx.state(t.remote)?.state !== 'on'; i += 1) await sleep(500);
      await sleep(2500); // the home screen needs a moment before it takes an app
    }
    // Two ways: the Home Assistant app on the TV (if it has it), and Android TV Remote.
    const ways = [];
    if (t.notify) ways.push(['tv app', () => ctx.callService('notify', t.notify.replace(/^notify\./, ''), { message: 'command_launch_app', data: { package_name: app } })]);
    const link = FAVOURITES.find((f) => f.app === app)?.link;
    if (link) ways.push(['link', () => ctx.callService('remote', 'turn_on', { entity_id: t.remote, activity: link })]);
    ways.push(['remote', () => ctx.callService('remote', 'turn_on', { entity_id: t.remote, activity: app })]);
    for (const [how, send] of ways) {
      log(`${t.name}: open ${app} by ${how} (now ${ctx.state(t.remote)?.state} ${activity(t)})`);
      try {
        await send();
      } catch (err) {
        log(`${t.name}: ${how} failed: ${err.message || err}`);
        continue;
      }
      if (how === ways[0][0]) ctx.toast(`Opening ${name}…`);
      for (let i = 0; i < 12; i += 1) {
        await sleep(500);
        if (activity(t) === app) { log(`${t.name}: ${app} is open (by ${how})`); return; }
      }
    }
    log(`${t.name}: ${app} did not open (showing ${activity(t) || 'nothing'})`);
    ctx.toast(`${name} didn't open on ${t.name} – the TV didn't take the request`);
  } finally {
    btn?.classList.remove('busy');
  }
}

function openRemote(t) {
  if (!t) return;
  shown = t.name;
  ctx.openPanel('TV Remote', (body) => {
    const el = document.createElement('div');
    el.className = 'tv-remote';
    const list = tvs();
    el.innerHTML = `
      ${list.length > 1 ? `<div class="tv-pick">${list.map((x) => `<button data-tv="${x.name}"></button>`).join('')}</div>` : ''}
      <div class="tv-now"><button class="tv-big-pw" aria-label="Power"><i class="mdi mdi-power"></i></button>
        <div class="tv-now-text"><div class="tv-now-app"></div><div class="tv-now-detail"></div></div></div>
      <div class="tv-pad">
        <div class="tv-dpad">
          <button data-key="DPAD_UP" class="up" aria-label="Up"><i class="mdi mdi-chevron-up"></i></button>
          <button data-key="DPAD_LEFT" class="left" aria-label="Left"><i class="mdi mdi-chevron-left"></i></button>
          <button data-key="DPAD_CENTER" class="ok" aria-label="OK">OK</button>
          <button data-key="DPAD_RIGHT" class="right" aria-label="Right"><i class="mdi mdi-chevron-right"></i></button>
          <button data-key="DPAD_DOWN" class="down" aria-label="Down"><i class="mdi mdi-chevron-down"></i></button>
        </div>
        <div class="tv-side">
          <div class="tv-keys">
            <button data-key="BACK" aria-label="Back"><i class="mdi mdi-arrow-left"></i></button>
            <button data-key="HOME" aria-label="Home"><i class="mdi mdi-home-outline"></i></button>
            <button data-key="MEDIA_PLAY_PAUSE" aria-label="Play or pause"><i class="mdi mdi-play-pause"></i></button>
            <button class="tv-mute" aria-label="Mute"><i class="mdi mdi-volume-off"></i></button>
          </div>
          <div class="tv-vol">
            <button class="tv-vol-down" aria-label="Volume down"><i class="mdi mdi-minus"></i></button>
            <div class="tv-vol-label"><i class="mdi mdi-volume-high"></i><span></span></div>
            <button class="tv-vol-up" aria-label="Volume up"><i class="mdi mdi-plus"></i></button>
          </div>
        </div>
      </div>
      <div class="tv-sound"></div>
      <div class="tv-apps">${FAVOURITES.map((a) => `<button data-app="${a.app}"><i class="mdi ${a.icon}"></i><span>${a.name}</span></button>`).join('')}</div>`;
    el.querySelectorAll('.tv-pick button').forEach((b) => {
      b.textContent = b.dataset.tv;
      b.addEventListener('click', () => { shown = b.dataset.tv; paint(el); });
    });
    const cur = () => tvs().find((x) => x.name === shown) || tvs()[0];
    el.querySelector('.tv-big-pw').addEventListener('click', (ev) => power(cur(), ev.currentTarget));
    el.querySelectorAll('[data-key]').forEach((b) => b.addEventListener('click', () => key(cur(), b.dataset.key)));
    el.querySelector('.tv-vol-down').addEventListener('click', () => volume(cur(), -1));
    el.querySelector('.tv-vol-up').addEventListener('click', () => volume(cur(), 1));
    el.querySelector('.tv-mute').addEventListener('click', () => mute(cur()));
    el.querySelectorAll('[data-app]').forEach((b) => b.addEventListener('click', () => openApp(cur(), b.dataset.app, b)));
    body.appendChild(el);
    tiles.add(el);
    paint(el);
  });
}

function paint(el) {
  if (!el.isConnected && el.dataset.painted) { tiles.delete(el); return; }
  el.dataset.painted = '1';
  const cells = el.querySelector('.tv-cells');
  if (cells && cells.dataset.names !== tvs().map((t) => t.name).join('|')) buildCells(el);
  let anyOn = false;
  el.querySelectorAll('.tv-cell').forEach((c) => {
    const t = tvs().find((x) => x.name === c.dataset.tv);
    if (!t) return;
    const d = describe(t);
    anyOn ||= d.on;
    c.classList.toggle('on', d.on);
    c.querySelector('.tv-app').textContent = d.on && d.text !== 'On' ? d.text : '';
    c.querySelector('.tv-state').textContent = d.on ? (d.detail || (['On', 'Home screen'].includes(d.text) ? 'On' : 'Watching')) : 'Off';
    c.title = `${t.name}: ${d.on ? [d.text, d.detail].filter(Boolean).join(' – ') : 'off'}`;
  });
  el.classList.toggle('active', anyOn);

  if (el.classList.contains('tv-remote')) {
    const t = tvs().find((x) => x.name === shown) || tvs()[0];
    if (!t) return;
    const d = describe(t);
    el.querySelectorAll('.tv-pick button').forEach((b) => b.classList.toggle('current', b.dataset.tv === t.name));
    el.querySelector('.tv-big-pw').classList.toggle('on', d.on);
    el.querySelector('.tv-now-app').textContent = d.on ? (d.text === 'On' ? `${t.name} is on` : d.text) : `${t.name} is off`;
    el.querySelector('.tv-now-detail').textContent = d.on ? d.detail : 'Tap the power button to switch it on';
    paintSound(el.querySelector('.tv-sound'), t);
    const hasRemote = live(ctx.state(t.remote));
    el.classList.toggle('no-remote', !hasRemote);
    el.classList.toggle('off', !d.on);
    const bar = t.volume && ctx.state(t.volume);
    const lvl = live(bar) && bar.attributes.volume_level != null ? Math.round(bar.attributes.volume_level * 100) : null;
    el.querySelector('.tv-vol-label span').textContent = lvl != null ? `${t.volumeName || 'Volume'} ${bar.attributes.is_volume_muted ? 'muted' : lvl}` : 'Volume';
    el.querySelector('.tv-mute').classList.toggle('on', !!bar?.attributes?.is_volume_muted);
  }
}

/** The soundbar's settings (Night sound, Speech…), one button each, for the TV shown. */
function paintSound(wrap, t) {
  const list = (t.sound || []).filter((x) => live(ctx.state(x.entity)));
  if (wrap.dataset.tv !== t.name || wrap.children.length !== list.length) {
    wrap.dataset.tv = t.name;
    wrap.replaceChildren(...list.map((x) => {
      const b = document.createElement('button');
      b.dataset.entity = x.entity;
      b.innerHTML = `<i class="mdi ${x.icon || 'mdi-tune'}"></i><span></span>`;
      b.querySelector('span').textContent = x.name;
      b.addEventListener('click', async () => {
        const on = ctx.state(x.entity)?.state === 'on';
        if (await call('switch', on ? 'turn_off' : 'turn_on', { entity_id: x.entity }, t.volumeName || 'The soundbar')) {
          ctx.toast(`${x.name} ${on ? 'off' : 'on'}`);
        }
      });
      return b;
    }));
  }
  wrap.hidden = !list.length;
  wrap.querySelectorAll('button').forEach((b) => b.classList.toggle('on', ctx.state(b.dataset.entity)?.state === 'on'));
}

export function tvStateChanged(id) {
  if (!ctx || !tiles.size) return;
  if ((ctx.config.tvs || []).some((t) => [t.remote, t.player, t.volume, ...(t.sound || []).map((x) => x.entity)].includes(id))) tiles.forEach(paint);
}

export function initTVs(context) {
  ctx = context;
}
