// Music: control the speakers Home Assistant knows (Sonos, HomePod…) and let the iPad
// itself play internet radio, which Safari can send to an AirPlay speaker.
// A web page can't reach the iPad's Music app, so "This iPad" plays radio only.

const v = new URL(import.meta.url).search;
const M = await import(`./model.js${v}`);

let ctx = null; // { config, state, call, conn, url, toast, openPanel, closeSheet, bindPress, every }
const IPAD = 'ipad';
/** Whether this device itself is offered as a player (radio only). Off unless config.music.localPlayer. */
const localPlayer = () => !!ctx?.config.music?.localPlayer;
let target = null; // where new music goes: a speaker's entity_id or IPAD
let panel = null; // the open Music panel's repaint function
const tiles = new Set();

/* ---------------- this device's own player ---------------- */

/** "iPad", "Mac" or "iPhone": what the dashboard is running on, for labels. */
const DEVICE = (() => {
  const ua = navigator.userAgent;
  if (/iPhone|iPod/.test(ua)) return 'iPhone';
  // iPads ask for desktop pages and say "Macintosh"; a touch screen gives them away.
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/Macintosh/.test(ua)) return 'Mac';
  return 'device';
})();
const THIS_DEVICE = `This ${DEVICE}`;


const ipad = { station: null, audio: null, airplay: false };

/* Starting something can take several seconds (Music Assistant fetches a whole playlist
   from Apple first). Show it at once, and ignore more taps until it plays, so they can't
   cancel each other. */
const STARTING_MS = 20_000;
let starting = null; // { speaker, title, at, before, card }

function startingFor(speaker) {
  if (!starting) return null;
  const e = ctx.state(starting.speaker);
  const done = Date.now() - starting.at > STARTING_MS
    || (e && e.state === 'playing' && `${e.attributes.media_title}|${e.attributes.media_artist}` !== starting.before);
  if (done) {
    starting.card?.classList.remove('starting');
    starting = null;
    return null;
  }
  return starting.speaker === speaker ? starting : null;
}

function player() {
  if (ipad.audio) return ipad.audio;
  const a = new Audio();
  a.preload = 'none';
  a.setAttribute('x-webkit-airplay', 'allow');
  a.setAttribute('playsinline', '');
  ['play', 'playing', 'pause', 'waiting', 'ended', 'error'].forEach((t) => a.addEventListener(t, repaint));
  a.addEventListener('error', () => { if (ipad.station) ctx.toast(`Couldn't play ${ipad.station.title}`); });
  a.addEventListener('webkitplaybacktargetavailabilitychanged', (ev) => {
    ipad.airplay = ev.availability === 'available';
    repaint();
  });
  a.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', repaint);
  ipad.audio = a;
  return a;
}

const ipadPlaying = () => !!ipad.audio && !ipad.audio.paused && !ipad.audio.ended;
const ipadOnAirPlay = () => !!ipad.audio?.webkitCurrentPlaybackTargetIsWireless;

async function playOnIpad(item) {
  const a = player();
  try {
    const resolved = await ctx.conn().resolveSource(item.media_content_id);
    a.src = ctx.url(resolved.url);
    ipad.station = { title: item.title, thumbnail: item.thumbnail };
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: item.title, artist: 'Radio', artwork: item.thumbnail ? [{ src: item.thumbnail }] : [] });
    }
    await a.play();
  } catch (err) {
    ctx.toast(`Couldn't play ${item.title}: ${err.message}`);
  }
  repaint();
}

function showAirPlay() {
  const a = player();
  if (a.webkitShowPlaybackTargetPicker) a.webkitShowPlaybackTargetPicker();
  else ctx.toast('AirPlay is only available in Safari');
}

/* ---------------- speakers ---------------- */


/* Each speaker model as a solid glyph (like Apple's icons): one filled shape with a cut-out
   detail that gives it away. Drawn on a 24-unit grid; colour comes from the text. */
const glyph = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${d}"/></svg>`;
const rr = (x, y, w, h, r) => `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;
const MODEL_ICONS = {
  // Arc / Arc Ultra: a long soundbar, its rounded top edge picked out by a thin line.
  arc: glyph(`${rr(0.8, 9, 22.4, 6.6, 3.3)}${rr(3.2, 10.6, 17.6, 0.9, 0.45)}`),
  // A home theatre: Arc in front, two Era 300 surrounds behind on either side, Sub between.
  'arc-surround': glyph(`${rr(0.6, 15.2, 22.8, 5.4, 2.7)}${rr(2.8, 16.5, 18.4, 0.8, 0.4)}`
    + 'M1.4 4.6c1.4-.8 4.8-.8 6.2 0 .4.2.6.7.5 1.1l-.4 2.4.4 2.4c.1.4-.1.9-.5 1.1-1.4.8-4.8.8-6.2 0-.4-.2-.6-.7-.5-1.1l.4-2.4-.4-2.4c-.1-.4.1-.9.5-1.1z'
    + 'M16.4 4.6c1.4-.8 4.8-.8 6.2 0 .4.2.6.7.5 1.1l-.4 2.4.4 2.4c.1.4-.1.9-.5 1.1-1.4.8-4.8.8-6.2 0-.4-.2-.6-.7-.5-1.1l.4-2.4-.4-2.4c-.1-.4.1-.9.5-1.1z'
    + `${rr(9.4, 5, 5.2, 6.8, 1.4)}${rr(11.1, 7.2, 1.8, 2.4, 0.9)}`),
  // Beam / Ray: a shorter, squarer soundbar with a centre logo.
  beam: glyph(`${rr(3, 9, 18, 6.6, 2)}${rr(10.6, 11.7, 2.8, 1.2, 0.6)}`),
  // One / Era 100: an upright speaker, touch controls along the top.
  one: glyph(`${rr(6.6, 2.4, 10.8, 19.2, 3.4)}${rr(9.6, 4.6, 4.8, 1.1, 0.55)}`),
  // Era 300: a wide body that narrows at the waist, with a top control strip.
  era300: glyph('M5.2 5.2C8 3.6 16 3.6 18.8 5.2c.9.5 1.3 1.4 1.1 2.4l-.7 4.4.7 4.4c.2 1-.2 1.9-1.1 2.4-2.8 1.6-10.8 1.6-13.6 0-.9-.5-1.3-1.4-1.1-2.4L4.8 12l-.7-4.4c-.2-1 .2-1.9 1.1-2.4zM9.6 6.1h4.8a.55.55 0 0 1 0 1.1H9.6a.55.55 0 0 1 0-1.1z'),
  // Move / Move 2: a tall, rounded speaker with the carry-handle slot at the top.
  move: glyph(`${rr(6, 1.6, 12, 20.8, 6)}${rr(9.4, 3.9, 5.2, 1.5, 0.75)}`),
  // Roam: a small rounded triangle-prism, seen from the front.
  roam: glyph(`${rr(7.6, 3, 8.8, 18, 3)}M10.4 5.4h3.2a.5.5 0 0 1 0 1h-3.2a.5.5 0 0 1 0-1z`),
  // Sub: a cube with the hole through the middle.
  sub: glyph(`${rr(3, 4, 18, 16, 3.5)}${rr(9.6, 9.2, 4.8, 5.6, 2.4)}`),
  // HomePod mini: a sphere with a flat touch surface on top.
  'homepod-mini': glyph('M7.2 7.4C9.6 6 14.4 6 16.8 7.4c3.3 1.9 3.9 7.6 1.1 10.8-3.2 3.6-9.8 3.6-12.9 0-2.8-3.2-2.2-8.9 1.1-10.8zM9 8.6c1.6.9 4.4.9 6 0-1.6-.8-4.4-.8-6 0z'),
  // HomePod: a taller rounded cylinder with the touch surface on top.
  homepod: glyph('M6.5 4.4c1.8-1.4 9.2-1.4 11 0 .3.2.5.6.5 1v13.2c0 3-12 3-12 0V5.4c0-.4.2-.8.5-1zM8.6 5.3c1.7.8 5.1.8 6.8 0-1.7-.8-5.1-.8-6.8 0z'),
};
const modelOf = (id) => ctx.config.music?.models?.[id];

const cfg = () => ctx.config.music || {};

/**
 * A speaker's volume (0..1). Some speakers only report changes made on the speaker itself
 * (its buttons, Siri, the Home app) through another entity: config music.volumeFrom names it
 * (the HomePod through Music Assistant hears only its own changes; its Apple TV entity hears all).
 */
function volumeOf(id) {
  const other = cfg().volumeFrom?.[id];
  const o = other && ctx.state(other);
  const v = o && !['off', 'unavailable', 'unknown'].includes(o.state) ? o.attributes.volume_level : null;
  return v != null ? v : ctx.state(id)?.attributes.volume_level;
}
export const musicEnabled = () => (cfg().speakers || []).some((id) => ctx.state(id));
const speakers = () => (cfg().speakers || []).map((id) => ctx.state(id)).filter(Boolean);
const nameOf = (e) => cfg().names?.[e.entity_id] || e.attributes.friendly_name || e.entity_id;
/** Music Assistant's own speakers (they report which queue they play). */
const isMA = (e) => !!e && ('mass_player_type' in e.attributes || 'active_queue' in e.attributes);
const canGroup = (e) => Array.isArray(e.attributes.group_members);
/** Speakers can only be grouped within the same system (Music Assistant or Sonos). */
const sameSystem = (a, b) => isMA(a) === isMA(b);
const down = (e) => !e || e.state === 'unavailable';
/** The speaker that leads its group (Sonos reports the leader first). */
const leaderOf = (e) => (canGroup(e) && e.attributes.group_members[0]) || e.entity_id;

/*
 * What each speaker last played. Paused music from the Sonos or Apple Music app is often
 * reported as "idle" with the song details gone, so remember them (for 2 hours, also
 * across reloads) and keep showing the song, ready to resume.
 */
const REMEMBER_MS = 2 * 60 * 60 * 1000;
const lastPlayed = (() => {
  try { return new Map(Object.entries(JSON.parse(localStorage.getItem('hd.music.last')) || {})); } catch { return new Map(); }
})();

function remember(e) {
  if (!e || e.state !== 'playing' || !e.attributes.media_title) return;
  const a = e.attributes;
  const old = lastPlayed.get(e.entity_id);
  const uri = a.media_content_id || old?.uri;
  if (old && old.title === a.media_title && old.artist === (a.media_artist || '') && old.uri === uri && Date.now() - old.at < 60_000) return;
  // Keep what was picked (a playlist or album) so a lost queue can be rebuilt on resume.
  lastPlayed.set(e.entity_id, { title: a.media_title, artist: a.media_artist || '', uri, pick: old?.pick, at: Date.now() });
  saveLastPlayed();
}

function saveLastPlayed() {
  try { localStorage.setItem('hd.music.last', JSON.stringify(Object.fromEntries(lastPlayed))); } catch { /* private mode */ }
}

/** Note what was chosen to play on a speaker (a playlist, album, artist or song). */
function rememberPick(speaker, item) {
  const old = lastPlayed.get(speaker) || {};
  lastPlayed.set(speaker, { ...old, pick: { uri: item.uri, type: item.media_type, title: item.name }, at: Date.now() });
  saveLastPlayed();
}

/*
 * Resume. Music Assistant sometimes empties a speaker's queue while it is paused, and then
 * "play" does nothing ("queue is empty"). In that case start the remembered song again and
 * put the rest of what it came from (playlist, album) after it, so pausing never loses it.
 */
async function resume(id) {
  const e = ctx.state(id);
  try {
    await ctx.conn().callService('media_player', 'media_play', { entity_id: id });
    return;
  } catch (err) {
    if (!isMA(e)) { ctx.toast(`Couldn't resume: ${err.message}`); return; }
  }
  const r = lastPlayed.get(id);
  if (!r?.uri && !r?.pick) { ctx.toast('Nothing to resume here. Choose some music below.'); return; }
  ctx.toast(`Starting ${r.title || r.pick?.title} again`);
  try {
    const playSong = r.uri && r.uri !== r.pick?.uri;
    await ctx.conn().callService('music_assistant', 'play_media', {
      entity_id: id,
      media_id: playSong ? r.uri : r.pick.uri,
      media_type: playSong ? 'track' : r.pick.type,
      enqueue: 'replace',
    });
    if (playSong && r.pick?.uri) {
      await ctx.conn().callService('music_assistant', 'play_media', { entity_id: id, media_id: r.pick.uri, media_type: r.pick.type, enqueue: 'add' });
    }
  } catch (err) {
    ctx.toast(`Couldn't start it again: ${err.message}`);
  }
}

/** The remembered song for a speaker that isn't playing and has nothing else to show. */
function recalled(id) {
  const e = ctx.state(id);
  if (!e || down(e) || e.state === 'off' || e.attributes.media_title) return null; // it says itself
  const r = lastPlayed.get(id);
  return r && Date.now() - r.at < REMEMBER_MS ? r : null;
}

/**
 * Has this speaker got music to show and resume? Paused speakers report all sorts of states
 * ("paused", but also "idle" or "on"), with or without the song: anything not playing that
 * still names a song, or whose song we remember, counts as paused.
 */
function hasMusic(id) {
  const e = ctx.state(id);
  if (!e || down(e) || e.state === 'off') return false;
  return e.state === 'playing' || e.state === 'paused' || !!e.attributes.media_title || !!recalled(id);
}

/** What the tile shows: the iPad if it's playing, else a speaker playing, else one paused. */
function nowPlaying() {
  if (ipadPlaying()) return IPAD;
  const list = speakers().filter((e) => !down(e));
  list.forEach(remember);
  const pick = list.find((e) => e.state === 'playing') || list.find((e) => e.state !== 'off' && e.attributes.media_title);
  if (pick) return leaderOf(pick);
  const latest = list.map((e) => ({ id: e.entity_id, r: recalled(e.entity_id) })).filter((x) => x.r).sort((x, y) => y.r.at - x.r.at)[0];
  return latest ? leaderOf(ctx.state(latest.id)) : null;
}

function info(id) {
  if (id === IPAD) {
    return {
      title: ipad.station?.title || 'Radio',
      sub: ipadOnAirPlay() ? `${THIS_DEVICE} · AirPlay` : THIS_DEVICE,
      art: ipad.station?.thumbnail || '',
      playing: ipadPlaying(),
      icon: 'mdi-radio',
    };
  }
  const e = ctx.state(id);
  if (!e) return { title: 'Music', sub: '', art: '', playing: false, icon: 'mdi-music' };
  remember(e);
  const a = e.attributes;
  const r = recalled(id);
  const members = canGroup(e) ? a.group_members.filter((m) => m !== id).map((m) => ctx.state(m)).filter(Boolean) : [];
  const where = [nameOf(e), ...members.map(nameOf)].join(' + ');
  const wait = waiting(id);
  const land = settled(id);
  const stale = land && a.media_title === land.title; // the old song reported again
  return {
    title: (stale ? land.newTitle : a.media_title) || r?.title || (e.state === 'playing' ? 'Playing' : 'Not Playing'),
    pending: wait?.service || null,
    playing: wait ? (wait.service === 'media_play_pause' ? !wait.wasPlaying : wait.wasPlaying || e.state === 'playing') : land ? land.wasPlaying || e.state === 'playing' : e.state === 'playing',
    sub: [a.media_artist || r?.artist || a.media_album_name || a.app_name, where].filter(Boolean).join(' · '),
    art: a.entity_picture ? ctx.url(a.entity_picture) : '',
    paused: !!r && e.state !== 'playing',
    icon: 'mdi-speaker',
  };
}

/*
 * Sonos takes a couple of seconds to change song or start playing, and right after a skip it
 * can report the old song again for a moment. Without an answer on screen the first tap looks
 * lost, and a second tap skips one song too many. So a tap answers at once: the button pulses,
 * play/pause flips, the song name fades until the new one arrives, and a stale report of the
 * old song just after the new one is ignored.
 */
let pressed = null; // { id, service, title, wasPlaying, at, newTitle, doneAt }
const PRESS_MS = 5000;
const SETTLE_MS = 4000;

function press(id, service) {
  const e = ctx.state(id);
  pressed = { id, service, title: e?.attributes.media_title || '', wasPlaying: e?.state === 'playing', at: Date.now() };
  repaint();
  setTimeout(repaint, PRESS_MS + 50);
  setTimeout(repaint, PRESS_MS + SETTLE_MS + 50);
}

/** The tap still waiting for the speaker to answer, if any (and notes when it has answered). */
function waiting(id) {
  const p = pressed;
  if (!p || p.id !== id || p.doneAt || Date.now() - p.at > PRESS_MS) return null;
  const e = ctx.state(id);
  const title = e?.attributes.media_title || '';
  const answered = p.service === 'media_play_pause' ? (e?.state === 'playing') !== p.wasPlaying : !!title && title !== p.title;
  if (!answered) return p;
  p.doneAt = Date.now();
  p.newTitle = title;
  return null;
}

/** Just after a skip landed: the song it landed on (Sonos may briefly name the old one again). */
function settled(id) {
  const p = pressed;
  return p && p.id === id && p.doneAt && p.service !== 'media_play_pause' && Date.now() - p.doneAt < SETTLE_MS ? p : null;
}

function transport(id, service) {
  if (id && id !== IPAD) press(id, service);
  if (id === IPAD) {
    const a = player();
    if (service === 'media_play_pause') { if (a.paused) a.play().catch(() => {}); else a.pause(); }
    return;
  }
  if (!id) return;
  const e = ctx.state(id);
  if (service === 'media_play_pause' && e && e.state !== 'playing') { resume(id); return; }
  ctx.call('media_player', service, { entity_id: id });
  if (service === 'media_play_pause' && ctx.report) {
    // What does the speaker report once paused? (Written to Home Assistant's log.)
    setTimeout(() => {
      const s = ctx.state(id);
      const a = s?.attributes || {};
      ctx.report(`after pause: ${id} state=${s?.state} title=${a.media_title ? 'yes' : 'no'} content=${a.media_content_id ? 'yes' : 'no'} queue=${a.active_queue || '-'} members=${(a.group_members || []).join('+')}`);
    }, 5000);
  }
}

/** A speaker's repeat setting ('off' | 'all' | 'one'), or null when it can't repeat. */
function repeatOf(id) {
  if (!id || id === IPAD) return null;
  const a = ctx.state(id)?.attributes || {};
  return a.repeat ?? (a.supported_features & 262144 ? 'off' : null); // 262144: can set repeat
}

/** Repeat the current song, or stop repeating. */
function toggleRepeat(id) {
  if (repeatOf(id) == null) return;
  ctx.call('media_player', 'repeat_set', { entity_id: id, repeat: repeatOf(id) === 'one' ? 'off' : 'one' });
}

/** The repeat button's look: highlighted while the song repeats. */
function paintRepeat(b, id) {
  const r = repeatOf(id);
  b.hidden = r == null;
  b.classList.toggle('on', r === 'one' || r === 'all');
  b.querySelector('i').className = `mdi ${r === 'all' ? 'mdi-repeat' : 'mdi-repeat-once'}`;
  b.setAttribute('aria-pressed', String(r === 'one'));
}

/* ---------------- the Home tile ---------------- */

export function musicTile() {
  const el = document.createElement('div');
  el.className = 'tile glass music-tile wide';
  el.innerHTML = `
    <div class="mt-main">
      <div class="mt-art"><i class="mdi mdi-music"></i><div class="eq"><span></span><span></span><span></span><span></span></div></div>
      <div class="mt-text"><div class="mt-title"></div><div class="mt-sub"></div>
        <button class="mt-repeat" aria-label="Repeat this song" hidden><i class="mdi mdi-repeat-once"></i><span>Repeat</span></button></div>
    </div>
    <div class="mt-controls">
      <button class="mt-btn" data-s="media_previous_track" aria-label="Previous"><i class="mdi mdi-skip-previous"></i></button>
      <button class="mt-btn big" data-s="media_play_pause" aria-label="Play or pause"><i class="mdi mdi-play"></i></button>
      <button class="mt-btn" data-s="media_next_track" aria-label="Next"><i class="mdi mdi-skip-next"></i></button>
    </div>`;
  el.querySelectorAll('.mt-btn').forEach((b) => b.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const id = nowPlaying();
    if (!id) { openMusic(); return; }
    transport(id, b.dataset.s);
  }));
  el.querySelector('.mt-repeat').addEventListener('click', (ev) => {
    ev.stopPropagation();
    toggleRepeat(nowPlaying());
  });
  ctx.bindPress(el, { onTap: () => openMusic(), onLong: () => openMusic() });
  tiles.add(el);
  paintTile(el);
  return el;
}

function paintTile(el) {
  const id = nowPlaying();
  const i = id ? info(id) : { title: 'Music', sub: 'Tap to choose what to play', art: '', playing: false, icon: 'mdi-music' };
  el.classList.toggle('playing', i.playing);
  el.classList.toggle('has-art', !!i.art);
  const art = el.querySelector('.mt-art');
  art.style.backgroundImage = i.art ? M.cssUrl(i.art) : '';
  art.querySelector('i').className = `mdi ${i.icon}`;
  el.querySelector('.mt-title').textContent = i.title;
  el.querySelector('.mt-sub').textContent = i.sub;
  el.querySelector('[data-s="media_play_pause"] i').className = `mdi ${i.playing ? 'mdi-pause' : 'mdi-play'}`;
  el.querySelectorAll('.mt-btn').forEach((b) => b.classList.toggle('waiting', b.dataset.s === i.pending));
  el.querySelector('.mt-text').classList.toggle('waiting', !!i.pending && i.pending !== 'media_play_pause');
  el.querySelectorAll('.mt-btn:not(.big)').forEach((b) => { b.hidden = id === IPAD || !id; });
  paintRepeat(el.querySelector('.mt-repeat'), id);
}

/* ---------------- the Music panel ---------------- */

const h = (tag, cls, html) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (html != null) el.innerHTML = html;
  return el;
};

function throttle(fn, ms) {
  let last = 0;
  let timer = null;
  let args = null;
  return (...a) => {
    args = a;
    const wait = ms - (Date.now() - last);
    if (wait <= 0) { last = Date.now(); fn(...args); } else if (!timer) {
      timer = setTimeout(() => { timer = null; last = Date.now(); fn(...args); }, wait);
    }
  };
}

export function openMusic() {
  if (!target || (target === IPAD && !localPlayer()) || (target !== IPAD && down(ctx.state(target)))) {
    target = nowPlaying() || speakers().find((e) => !down(e))?.entity_id || (localPlayer() ? IPAD : speakers()[0]?.entity_id);
  }
  const parts = ctx.openPanel('Music', (body) => buildPanel(body));
  parts.setHeader('Music', '', 'mdi-music', '#FF2D55');
  parts.sheet.classList.add('music');
}

function buildPanel(body) {
  body.innerHTML = `
    <div class="mu-now">
      <div class="mu-art"><i class="mdi"></i></div>
      <div class="mu-meta">
        <div class="mu-title"></div>
        <div class="mu-sub"></div>
        <div class="mu-transport"></div>
        <div class="mu-seek" hidden><span class="mu-pos"></span><input type="range" min="0" step="1" aria-label="Position in the song"><span class="mu-dur"></span></div>
      </div>
    </div>
    <section class="mu-section">
      <div class="mu-head"><span>Speakers</span></div>
      <div class="mu-speakers"></div>
    </section>
    <section class="mu-section">
      <div class="mu-head"><span class="mu-lib-title"></span><span class="mu-tabs"></span></div>
      <div class="mu-shelf"></div>
    </section>`;
  const tr = body.querySelector('.mu-transport');
  const spk = body.querySelector('.mu-speakers');
  const tabs = body.querySelector('.mu-tabs');
  const shelf = body.querySelector('.mu-shelf');
  const libTitle = body.querySelector('.mu-lib-title');

  const btn = (icon, label, fn, cls = '') => {
    const b = h('button', `mu-btn ${cls}`, `<i class="mdi ${icon}"></i>`);
    b.setAttribute('aria-label', label);
    b.addEventListener('click', (ev) => { ev.stopPropagation(); fn(); });
    return b;
  };
  const prev = btn('mdi-skip-previous', 'Previous', () => transport(leader(), 'media_previous_track'));
  const play = btn('mdi-play', 'Play or pause', () => transport(leader(), 'media_play_pause'), 'big');
  const next = btn('mdi-skip-next', 'Next', () => transport(leader(), 'media_next_track'));
  const rep = btn('mdi-repeat-once', 'Repeat this song', () => { toggleRepeat(leader()); }, 'repeat');
  tr.append(prev, play, next, rep);

  /* ----- which speakers are in use ----- */
  const leader = () => (target === IPAD ? IPAD : leaderOf(ctx.state(target) || { entity_id: target, attributes: {} }));
  const selected = () => {
    if (target === IPAD) return [IPAD];
    const e = ctx.state(target);
    const ids = (cfg().speakers || []);
    const members = e && canGroup(e) ? e.attributes.group_members.filter((m) => ids.includes(m)) : [];
    return members.length ? members : [target];
  };
  const busy = (id) => hasMusic(id);

  const toggle = (id) => {
    const sel = selected();
    const e = id === IPAD ? null : ctx.state(id);
    const lead = ctx.state(leader());
    if (sel.includes(id)) {
      if (sel.length < 2 || !e || !canGroup(e)) return; // the only one: nothing to take away
      ctx.call('media_player', 'unjoin', { entity_id: id });
      if (id === target) target = sel.find((x) => x !== id);
      return;
    }
    // Add it to what's playing when both can share (Sonos); otherwise switch to it.
    if (e && lead && target !== IPAD && canGroup(e) && canGroup(lead) && sameSystem(e, lead) && busy(lead.entity_id)) {
      ctx.call('media_player', 'join', { entity_id: lead.entity_id, group_members: [id] });
      return;
    }
    target = id;
    paint();
    if (tab === 'favourites') showTab(tab); // each speaker has its own favourites
    else paintTabs();
  };

  const statusOf = (id) => {
    if (id === IPAD) {
      if (ipadPlaying()) return ipadOnAirPlay() ? `${ipad.station?.title || 'Radio'} · via AirPlay` : ipad.station?.title || 'Playing';
      return 'Internet radio only'; // a web page can't play Apple Music, only radio streams
    }
    const e = ctx.state(id);
    if (down(e)) return 'Not responding';
    const a = e.attributes;
    if (e.state === 'playing') {
      const title = a.media_title || recalled(id)?.title;
      const artist = a.media_artist || (!a.media_title && recalled(id)?.artist);
      return title ? [title, artist].filter(Boolean).join(' · ') : 'Playing';
    }
    if (e.state !== 'off' && a.media_title) return `Paused · ${a.media_title}`;
    const r = recalled(id);
    if (r) return `Paused · ${r.title}`;
    if (e.state === 'paused') return 'Paused';
    return 'Not playing';
  };

  const sendVol = throttle((id, val) => ctx.call('media_player', 'volume_set', { entity_id: id, volume_level: val / 100 }), 300);

  // Rows are built once per speaker and then updated in place: speakers report changes
  // every few seconds while playing, and rebuilding would throw away a slider mid-drag.
  const rowsById = new Map();
  let touching = null; // the speaker whose volume slider is under a finger right now
  const makeRow = (id) => {
    const row = h('div', 'mu-spk');
    const top = h('button', 'mu-spk-top', '<span class="mu-spk-ico"><span class="mdi mu-spk-icon"></span><span class="mu-eq"><span></span><span></span><span></span><span></span></span></span><span class="mu-spk-text"><b></b><small><span class="mu-marq"></span></small></span><i class="mdi mu-check"></i>');
    top.addEventListener('click', () => toggle(id));
    const extra = h('div', 'mu-spk-extra');
    row.append(top, extra);
    const r = { row, top, extra, mode: null, input: null };
    rowsById.set(id, r);
    return r;
  };
  const volumeControl = (r, id, e) => {
    const vol = h('div', 'mu-vol', '<i class="mdi mdi-volume-low"></i><input type="range" min="0" max="100" step="1"><i class="mdi mdi-volume-high"></i>');
    const input = vol.querySelector('input');
    input.setAttribute('aria-label', `${nameOf(e)} volume`);
    const release = () => { setTimeout(() => { if (touching === id) touching = null; }, 1200); };
    input.addEventListener('pointerdown', () => { touching = id; });
    input.addEventListener('touchstart', () => { touching = id; }, { passive: true });
    input.addEventListener('input', () => { touching = id; sendVol(id, Number(input.value)); });
    input.addEventListener('change', () => { sendVol(id, Number(input.value)); release(); });
    input.addEventListener('pointerup', release);
    input.addEventListener('touchend', release);
    input.addEventListener('pointercancel', release);
    r.input = input;
    return vol;
  };

  const paintSpeakers = () => {
    const sel = selected();
    const ids = [...(localPlayer() || ipadPlaying() ? [IPAD] : []), ...speakers().map((e) => e.entity_id)];
    const rows = ids.map((id) => {
      const r = rowsById.get(id) || makeRow(id);
      const e = id === IPAD ? null : ctx.state(id);
      const on = sel.includes(id);
      const off = id !== IPAD && down(e);
      r.row.className = `mu-spk${on ? ' on' : ''}${off ? ' off' : ''}`;
      r.top.disabled = off;
      const icon = r.top.querySelector('.mu-spk-icon');
      const drawing = MODEL_ICONS[modelOf(id)];
      if (drawing) {
        if (icon.dataset.model !== modelOf(id)) { icon.className = 'mu-spk-icon model'; icon.innerHTML = drawing; icon.dataset.model = modelOf(id); }
      } else {
        icon.className = `mdi ${id === IPAD ? 'mdi-tablet' : /homepod/i.test(id) ? 'mdi-speaker-wireless' : 'mdi-speaker'} mu-spk-icon`;
      }
      r.top.querySelector('.mu-check').className = `mdi ${on ? 'mdi-check-circle' : 'mdi-checkbox-blank-circle-outline'} mu-check`;
      r.top.querySelector('b').textContent = id === IPAD ? THIS_DEVICE : nameOf(e);
      const live = id === IPAD ? ipadPlaying() : e?.state === 'playing';
      r.row.classList.toggle('playing', live);
      const text = statusOf(id);
      const marq = r.top.querySelector('.mu-marq');
      if (marq.textContent !== text) {
        marq.textContent = text;
        // Too long to fit? Let it scroll gently back and forth so the whole title shows.
        requestAnimationFrame(() => {
          const box = marq.parentElement;
          const over = marq.scrollWidth - box.clientWidth;
          box.classList.toggle('scroll', over > 4);
          marq.style.setProperty('--shift', `${-(over + 12)}px`);
          marq.style.setProperty('--dur', `${Math.max(6, over / 25 + 4)}s`);
        });
      }

      // What goes under the name: AirPlay for the iPad, a volume slider for a speaker.
      const mode = !on ? 'none' : id === IPAD ? 'ipad' : volumeOf(id) != null ? 'volume' : 'none';
      if (mode !== r.mode) {
        r.mode = mode;
        r.input = null;
        r.extra.replaceChildren();
        if (mode === 'ipad') {
          const air = h('button', 'mu-airplay', '<i class="mdi mdi-cast-audio"></i><span></span>');
          air.addEventListener('click', showAirPlay);
          if (player().webkitShowPlaybackTargetPicker) r.extra.appendChild(air);
          r.extra.appendChild(h('div', 'mu-hint', `Volume: the ${DEVICE}’s own controls`));
        } else if (mode === 'volume') {
          r.extra.appendChild(volumeControl(r, id, e));
        }
      }
      if (mode === 'ipad') {
        const label = r.extra.querySelector('.mu-airplay span');
        if (label) label.textContent = ipadOnAirPlay() ? 'Playing on an AirPlay speaker — change' : 'Send to an AirPlay speaker…';
      }
      if (mode === 'volume' && r.input && touching !== id) r.input.value = Math.round(volumeOf(id) * 100);
      return r.row;
    });
    // Only touch the list itself if the set or order of rows changed.
    const same = rows.length === spk.children.length && rows.every((row, i) => spk.children[i] === row);
    if (!same) spk.replaceChildren(...rows);
  };


  /* ----- music to choose from, as cards ----- */
  // Music Assistant speakers: Search and Library (Apple Music) plus Radio.
  // Other speakers: their own favourites (Sonos) plus Radio. The iPad: Radio.
  let tab = null;
  let stack = [];
  let kind = 'playlist';
  let query = '';
  const searchBar = h('div', 'mu-search', '<i class="mdi mdi-magnify"></i><input type="search" placeholder="Artists, songs, albums, playlists" enterkeyhint="search" autocomplete="off" autocorrect="off">');
  const searchInput = searchBar.querySelector('input');
  const kinds = h('div', 'mu-kinds');
  shelf.before(searchBar, kinds);

  const children = (r) => (r?.children || []).filter((c) => c.can_play || c.can_expand);
  const browseSource = async (id) => children(await ctx.conn().browseSource(id));
  const browseSpeaker = async (type, id) => children(await ctx.conn().browseMedia(leader(), type, id));
  const asCards = (items, how) => items.map((item) => ({
    title: item.title,
    thumbnail: item.thumbnail,
    icon: item.can_play ? (how === 'radio' ? 'mdi-radio' : 'mdi-music') : 'mdi-folder-music',
    play: item.can_play ? () => playBrowsed(item, how) : null,
    open: item.can_expand ? () => ({ title: item.title, load: async () => asCards(how === 'radio' ? await browseSource(item.media_content_id) : await browseSpeaker(item.media_content_type, item.media_content_id), how) }) : null,
  }));
  const favourites = async () => {
    try {
      return asCards(await browseSpeaker('favorites', ''), 'favourites');
    } catch {
      const root = await ctx.conn().browseMedia(leader());
      const fav = (root.children || []).find((c) => /favou?rite/i.test(c.title));
      return fav ? asCards(await browseSpeaker(fav.media_content_type, fav.media_content_id), 'favourites') : [];
    }
  };
  const radio = async () => {
    let items;
    try { items = await browseSource('media-source://radio_browser/popular'); } catch { items = await browseSource('media-source://radio_browser'); }
    return asCards(items, 'radio');
  };

  // Music Assistant: its search and library, played with music_assistant.play_media.
  const KIND_LABEL = { playlist: 'Playlists', album: 'Albums', artist: 'Artists', track: 'Songs', radio: 'Stations' };
  const maCard = (item) => ({
    title: item.name,
    sub: [KIND_LABEL[item.media_type]?.replace(/s$/, ''), (item.artists || []).map((a) => a.name).join(', ')].filter(Boolean).join(' · '),
    thumbnail: typeof item.image === 'string' ? item.image : item.image?.path,
    icon: { artist: 'mdi-account-music', album: 'mdi-album', playlist: 'mdi-playlist-music', radio: 'mdi-radio' }[item.media_type] || 'mdi-music',
    play: () => {
      rememberPick(leader(), item);
      return ctx.call('music_assistant', 'play_media', { entity_id: leader(), media_id: item.uri, media_type: item.media_type, enqueue: 'replace' });
    },
  });
  const assistant = () => cfg().assistant;
  const library = async () => {
    const r = await ctx.conn().callServiceResponse('music_assistant', 'get_library', { config_entry_id: assistant(), media_type: kind, limit: 60, order_by: kind === 'track' ? 'timestamp_added_desc' : 'name' });
    return (r?.items || []).map(maCard);
  };
  const search = async () => {
    if (query.trim().length < 2) return null;
    const r = await ctx.conn().callServiceResponse('music_assistant', 'search', { config_entry_id: assistant(), name: query.trim(), limit: 8 });
    // Best matches first: artists and albums, then playlists, then songs and stations.
    return ['artists', 'albums', 'playlists', 'tracks', 'radio'].flatMap((k) => (r?.[k] || []).map(maCard));
  };

  const thumb = async (img, src) => {
    if (!src) return;
    try { img.src = src.startsWith('/') ? ctx.url(await ctx.conn().signPath(src)) : src; } catch { /* keep the icon */ }
  };
  const openLevel = async (level) => {
    paintLibHead();
    shelf.replaceChildren(h('div', 'mu-empty', 'Loading…'));
    try {
      const items = await level.load();
      if (stack[stack.length - 1] !== level) return;
      if (items === null) { shelf.replaceChildren(h('div', 'mu-empty', 'Type to search Apple Music.')); return; }
      showCards(items);
    } catch (err) {
      if (stack[stack.length - 1] !== level) return;
      const msg = tab === 'favourites' ? 'This speaker has no favourites to show.' : `Couldn't load this (${err.message}).`;
      shelf.replaceChildren(h('div', 'mu-empty', ''));
      shelf.firstChild.textContent = msg;
    }
  };
  const showCards = (cards) => {
    if (!cards.length) { shelf.replaceChildren(h('div', 'mu-empty', tab === 'search' ? 'No matches.' : 'Nothing here yet.')); return; }
    shelf.replaceChildren(...cards.slice(0, 60).map((c) => {
      const card = h('button', 'mu-card', `<span class="mu-cover"><i class="mdi ${c.icon}"></i><img alt=""></span><span class="mu-card-title"></span><span class="mu-card-sub"></span>`);
      card.querySelector('.mu-card-title').textContent = c.title;
      card.querySelector('.mu-card-sub').textContent = c.sub || '';
      const img = card.querySelector('img');
      img.addEventListener('load', () => card.classList.add('has-cover'));
      thumb(img, c.thumbnail);
      card.addEventListener('click', () => {
        if (c.play) {
          const speaker = leader();
          if (speaker !== IPAD) {
            const busyStarting = startingFor(speaker);
            if (busyStarting) { ctx.toast(`Still starting ${busyStarting.title}…`); return; }
            const e = ctx.state(speaker);
            starting = { speaker, title: c.title, at: Date.now(), before: `${e?.attributes.media_title}|${e?.attributes.media_artist}`, card };
            card.classList.add('starting');
            setTimeout(repaint, STARTING_MS + 100);
            paint();
          }
          c.play();
        } else if (c.open) {
          const level = c.open();
          stack.push(level);
          openLevel(level);
        }
      });
      return card;
    }));
  };
  const paintLibHead = () => {
    libTitle.innerHTML = '';
    if (stack.length > 1) {
      const back = btn('mdi-chevron-left', 'Back', () => { stack.pop(); openLevel(stack[stack.length - 1]); }, 'back');
      const t = h('span');
      t.textContent = stack[stack.length - 1].title;
      libTitle.append(back, t);
    } else {
      libTitle.textContent = 'Choose music';
    }
    searchBar.hidden = tab !== 'search';
    if (tab !== 'search') closeKeyboard();
    kinds.hidden = tab !== 'library';
  };
  const paintKinds = () => {
    kinds.replaceChildren(...Object.keys(KIND_LABEL).filter((k) => k !== 'radio').map((k) => {
      const b = h('button', `mu-kind${k === kind ? ' on' : ''}`, KIND_LABEL[k]);
      b.addEventListener('click', () => { kind = k; paintKinds(); showTab('library'); });
      return b;
    }));
  };
  const LOADERS = { favourites, radio, library, search };
  const TAB_LABEL = { search: 'Search', library: 'Library', favourites: 'Favourites', radio: 'Radio' };
  const showTab = (name) => {
    tab = name;
    stack = [{ title: TAB_LABEL[name], load: LOADERS[name] }];
    paintTabs();
    openLevel(stack[0]);
    // No automatic focus: the keyboard would take Safari out of full screen. Tap the box to type.
  };
  const wantTabs = () => {
    if (target === IPAD) return ['radio'];
    const lead = ctx.state(leader());
    return lead && isMA(lead) && assistant() ? ['search', 'library', 'radio'] : ['favourites', 'radio'];
  };
  const paintTabs = () => {
    const want = wantTabs();
    tabs.replaceChildren(...want.map((t) => {
      const b = h('button', `mu-tab${t === tab ? ' on' : ''}`, TAB_LABEL[t]);
      b.addEventListener('click', () => { if (t !== tab || stack.length > 1) showTab(t); });
      return b;
    }));
    // Open on the library (not Search), so nothing brings up the keyboard by itself.
    if (!want.includes(tab)) showTab(want.includes('library') ? 'library' : want[0]);
  };
  let searchTimer = null;
  const runSearch = () => { if (tab === 'search') { stack = [stack[0]]; openLevel(stack[0]); } };
  const setQuery = (q) => {
    query = q;
    searchInput.value = q;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, 450);
  };
  searchInput.addEventListener('input', () => setQuery(searchInput.value));
  searchInput.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { clearTimeout(searchTimer); searchInput.blur(); runSearch(); } });

  // Safari leaves full screen whenever the iPad's own keyboard appears, so in Safari the
  // search box uses this keyboard instead. (From the Home Screen, the iPad's is fine.)
  // Touch screens only: on a Mac the real keyboard is used.
  const ownKeys = navigator.maxTouchPoints > 1 && !(navigator.standalone || matchMedia('(display-mode: standalone)').matches);
  const LAYOUTS = {
    latin: { label: 'АБВ', rows: ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'] },
    cyrillic: { label: 'ABC', rows: ['1234567890', 'явертъуиоп', 'асдфгхйклшщ', 'зьцжбнмчю'] },
  };
  let layoutName = 'latin';
  const kbd = h('div', 'mu-kbd');
  kbd.hidden = true;
  const key = (label, fn, cls = '') => {
    const k = h('button', `mu-key ${cls}`);
    k.textContent = label;
    k.addEventListener('click', (ev) => { ev.stopPropagation(); fn(); });
    return k;
  };
  const paintKeyboard = () => {
    const L = LAYOUTS[layoutName];
    const rows = L.rows.map((r) => {
      const row = h('div', 'mu-key-row');
      [...r].forEach((ch) => row.appendChild(key(ch, () => setQuery(query + ch))));
      return row;
    });
    const back = key('⌫', () => setQuery([...query].slice(0, -1).join('')), 'wide');
    let clearTimer = null; // hold ⌫ to clear everything
    back.addEventListener('pointerdown', () => { clearTimer = setTimeout(() => setQuery(''), 600); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((t) => back.addEventListener(t, () => clearTimeout(clearTimer)));
    rows[rows.length - 1].appendChild(back);
    const bottom = h('div', 'mu-key-row');
    bottom.append(
      key(L.label, () => { layoutName = layoutName === 'latin' ? 'cyrillic' : 'latin'; paintKeyboard(); }, 'wide'),
      key('space', () => setQuery(`${query} `), 'space'),
      key('Done', () => { closeKeyboard(); clearTimeout(searchTimer); runSearch(); }, 'wide done'),
    );
    kbd.replaceChildren(...rows, bottom);
  };
  const openKeyboard = () => { if (kbd.hidden && tab === 'search') { paintKeyboard(); kbd.hidden = false; searchBar.classList.add('typing'); } };
  const closeKeyboard = () => { kbd.hidden = true; searchBar.classList.remove('typing'); };
  const closed = new AbortController(); // aborted once the panel is gone
  if (ownKeys) {
    // The box only shows the words: it never takes focus, because a focused text box (even a
    // read-only one) is what makes Safari on the iPad drop out of full screen.
    searchInput.readOnly = true;
    searchInput.disabled = true; // can't be focused at all
    searchInput.setAttribute('inputmode', 'none');
    searchBar.addEventListener('click', openKeyboard);
    // Below the results, not over them: the results shrink to make room.
    shelf.parentElement.appendChild(kbd);
    // A keyboard attached to the iPad types straight into the search, with no box focused.
    document.addEventListener('keydown', (ev) => {
      if (tab !== 'search' || searchBar.hidden || !searchBar.isConnected || ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) && document.activeElement !== searchInput) return;
      if (ev.key === 'Enter') { ev.preventDefault(); closeKeyboard(); clearTimeout(searchTimer); runSearch(); return; }
      if (ev.key === 'Escape') { closeKeyboard(); return; }
      if (ev.key === 'Backspace') { ev.preventDefault(); setQuery([...query].slice(0, -1).join('')); searchBar.classList.add('typing'); return; }
      if ([...ev.key].length !== 1) return;
      ev.preventDefault();
      kbd.hidden = true; // the real keys are in use: give the room back to the results
      setQuery(query + ev.key);
      searchBar.classList.add('typing');
    }, { signal: closed.signal }); // on the document, so it would keep every closed panel in memory
  }

  paintKinds();

  const playBrowsed = (item, how) => {
    if (target === IPAD) { if (how === 'radio') playOnIpad(item); return; }
    ctx.call('media_player', 'play_media', {
      entity_id: leader(),
      media_content_type: how === 'radio' ? 'music' : item.media_content_type,
      media_content_id: item.media_content_id,
    });
  };

  /* ----- now playing ----- */
  const paint = () => {
    const id = leader();
    const i = info(id);
    const pending = id === IPAD ? null : startingFor(id);
    const idle = !pending && (id === IPAD ? !ipad.station : !busy(id));
    const art = body.querySelector('.mu-art');
    art.style.backgroundImage = i.art && !idle ? M.cssUrl(i.art) : '';
    art.classList.toggle('has-art', !!i.art && !idle);
    art.classList.toggle('playing', i.playing);
    art.querySelector('i').className = `mdi ${idle ? 'mdi-music' : i.icon}`;
    body.querySelector('.mu-title').textContent = pending ? `Starting ${pending.title}…` : idle ? 'Nothing playing' : i.title;
    art.classList.toggle('starting', !!pending);
    const where = id === IPAD ? THIS_DEVICE : selected().map((x) => nameOf(ctx.state(x) || { entity_id: x, attributes: {} })).join(' + ');
    body.querySelector('.mu-sub').textContent = idle ? `Choose music below to play on ${where}` : [id === IPAD ? 'Radio' : ctx.state(id)?.attributes.media_artist, where].filter(Boolean).join(' · ');
    play.querySelector('i').className = `mdi ${i.playing ? 'mdi-pause' : 'mdi-play'}`;
    play.disabled = idle;
    prev.classList.toggle('waiting', i.pending === 'media_previous_track');
    play.classList.toggle('waiting', i.pending === 'media_play_pause');
    next.classList.toggle('waiting', i.pending === 'media_next_track');
    body.querySelector('.mu-title').classList.toggle('waiting', !!i.pending && i.pending !== 'media_play_pause');
    prev.hidden = next.hidden = id === IPAD;
    paintRepeat(rep, idle ? null : id);
    paintSeek();
    paintSpeakers();
  };

  /* ----- where in the song: elapsed, a bar to drag, and the length ----- */
  const seek = body.querySelector('.mu-seek');
  const seekInput = seek.querySelector('input');
  let seeking = false; // a finger on the bar: don't move it under them
  const clock = (sec) => {
    const t = Math.max(0, Math.round(sec));
    const hh = Math.floor(t / 3600); const mm = Math.floor((t % 3600) / 60); const ss = String(t % 60).padStart(2, '0');
    return hh ? `${hh}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
  };
  const paintSeek = () => {
    const id = leader();
    const e = id === IPAD ? null : ctx.state(id);
    const a = e?.attributes || {};
    const dur = Number(a.media_duration);
    seek.hidden = !e || !(dur > 0) || a.media_position == null || !busy(id);
    if (seek.hidden) return;
    seekInput.disabled = !(a.supported_features & 2); // 2: can jump within the song
    seekInput.max = String(Math.round(dur));
    if (!seeking) {
      let pos = Number(a.media_position) || 0;
      if (e.state === 'playing' && a.media_position_updated_at) pos += (Date.now() - Date.parse(a.media_position_updated_at)) / 1000;
      seekInput.value = String(Math.min(dur, Math.max(0, pos)));
    }
    seek.querySelector('.mu-pos').textContent = clock(Number(seekInput.value));
    seek.querySelector('.mu-dur').textContent = clock(dur);
  };
  const letGo = () => { setTimeout(() => { seeking = false; }, 1500); };
  seekInput.addEventListener('pointerdown', () => { seeking = true; });
  seekInput.addEventListener('touchstart', () => { seeking = true; }, { passive: true });
  seekInput.addEventListener('input', () => { seeking = true; paintSeek(); });
  seekInput.addEventListener('change', () => {
    const id = leader();
    if (id && id !== IPAD) ctx.call('media_player', 'media_seek', { entity_id: id, seek_position: Number(seekInput.value) });
    letGo();
  });
  seekInput.addEventListener('pointercancel', letGo);
  seekInput.addEventListener('touchend', letGo);

  const root = body.closest('.sheet-backdrop');
  const ticker = setInterval(() => { if (!root?.isConnected) { clearInterval(ticker); closed.abort(); return; } paintSeek(); }, 1000);
  panel = () => { if (!root?.isConnected) { panel = null; return; } paint(); };
  player(); // so AirPlay availability is known
  paint();
  paintTabs();
}

/* ---------------- keeping it up to date ---------------- */

let queued = false;
function repaint() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    tiles.forEach((el) => { if (!el.isConnected) tiles.delete(el); else paintTile(el); });
    panel?.();
  });
}

/** Called by the dashboard for every state change. */
export function musicStateChanged(id) {
  if (!ctx) return;
  if (Object.values(cfg().volumeFrom || {}).includes(id)) { repaint(); return; }
  if (!(cfg().speakers || []).includes(id)) return;
  remember(ctx.state(id));
  repaint();
}

export function initMusic(context) {
  ctx = context;
}
