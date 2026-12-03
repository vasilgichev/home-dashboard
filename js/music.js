// Music: control the speakers Home Assistant knows (Sonos, HomePod…) and let the iPad
// itself play internet radio, which Safari can send to an AirPlay speaker.
// A web page can't reach the iPad's Music app, so "This iPad" plays radio only.

const v = new URL(import.meta.url).search;
const M = await import(`./model.js${v}`);

let ctx = null; // { config, state, call, conn, url, toast, openPanel, closeSheet, bindPress, every }
const IPAD = 'ipad';
let target = null; // where new music goes: a speaker's entity_id or IPAD
let panel = null; // the open Music panel's repaint function
const tiles = new Set();

/* ---------------- the iPad's own player ---------------- */

const ipad = { station: null, audio: null, airplay: false };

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
  else ctx.toast('AirPlay is only available in Safari on the iPad');
}

/* ---------------- speakers ---------------- */

const cfg = () => ctx.config.music || {};
export const musicEnabled = () => (cfg().speakers || []).some((id) => ctx.state(id));
const speakers = () => (cfg().speakers || []).map((id) => ctx.state(id)).filter(Boolean);
const nameOf = (e) => cfg().names?.[e.entity_id] || e.attributes.friendly_name || e.entity_id;
const canGroup = (e) => Array.isArray(e.attributes.group_members);
const down = (e) => !e || e.state === 'unavailable';
/** The speaker that leads its group (Sonos reports the leader first). */
const leaderOf = (e) => (canGroup(e) && e.attributes.group_members[0]) || e.entity_id;

/** What the tile shows: the iPad if it's playing, else the first speaker playing, else one paused. */
function nowPlaying() {
  if (ipadPlaying()) return IPAD;
  const list = speakers().filter((e) => !down(e));
  const pick = list.find((e) => e.state === 'playing') || list.find((e) => e.state === 'paused' && e.attributes.media_title);
  return pick ? leaderOf(pick) : null;
}

function info(id) {
  if (id === IPAD) {
    return {
      title: ipad.station?.title || 'Radio',
      sub: ipadOnAirPlay() ? 'This iPad · AirPlay' : 'This iPad',
      art: ipad.station?.thumbnail || '',
      playing: ipadPlaying(),
      icon: 'mdi-radio',
    };
  }
  const e = ctx.state(id);
  if (!e) return { title: 'Music', sub: '', art: '', playing: false, icon: 'mdi-music' };
  const a = e.attributes;
  const members = canGroup(e) ? a.group_members.filter((m) => m !== id).map((m) => ctx.state(m)).filter(Boolean) : [];
  const where = [nameOf(e), ...members.map(nameOf)].join(' + ');
  return {
    title: a.media_title || (e.state === 'playing' ? 'Playing' : 'Not Playing'),
    sub: [a.media_artist || a.media_album_name || a.app_name, where].filter(Boolean).join(' · '),
    art: a.entity_picture ? ctx.url(a.entity_picture) : '',
    playing: e.state === 'playing',
    icon: 'mdi-speaker',
  };
}

function transport(id, service) {
  if (id === IPAD) {
    const a = player();
    if (service === 'media_play_pause') { if (a.paused) a.play().catch(() => {}); else a.pause(); }
    return;
  }
  if (id) ctx.call('media_player', service, { entity_id: id });
}

/* ---------------- the Home tile ---------------- */

export function musicTile() {
  const el = document.createElement('div');
  el.className = 'tile glass music-tile wide';
  el.innerHTML = `
    <div class="mt-main">
      <div class="mt-art"><i class="mdi mdi-music"></i><div class="eq"><span></span><span></span><span></span><span></span></div></div>
      <div class="mt-text"><div class="mt-title"></div><div class="mt-sub"></div></div>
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
  art.style.backgroundImage = i.art ? `url("${i.art}")` : '';
  art.querySelector('i').className = `mdi ${i.icon}`;
  el.querySelector('.mt-title').textContent = i.title;
  el.querySelector('.mt-sub').textContent = i.sub;
  el.querySelector('[data-s="media_play_pause"] i').className = `mdi ${i.playing ? 'mdi-pause' : 'mdi-play'}`;
  el.querySelectorAll('.mt-btn:not(.big)').forEach((b) => { b.hidden = id === IPAD || !id; });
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
  if (!target || (target !== IPAD && down(ctx.state(target)))) {
    target = nowPlaying() || speakers().find((e) => !down(e))?.entity_id || IPAD;
  }
  const parts = ctx.openPanel('Music', (body) => buildPanel(body));
  parts.setHeader('Music', '', 'mdi-music', '#FF2D55');
  parts.sheet.classList.add('wide', 'music');
}

function buildPanel(body) {
  body.innerHTML = `
    <div class="mu-label">Play on</div>
    <div class="mu-chips"></div>
    <div class="mu-now">
      <div class="mu-art"><i class="mdi"></i></div>
      <div class="mu-meta"><div class="mu-title"></div><div class="mu-sub"></div></div>
      <div class="mu-transport"></div>
    </div>
    <div class="mu-extra"></div>
    <div class="mu-tabs"></div>
    <div class="mu-crumbs"></div>
    <div class="mu-list"></div>`;
  const chips = body.querySelector('.mu-chips');
  const tr = body.querySelector('.mu-transport');
  const extra = body.querySelector('.mu-extra');
  const tabs = body.querySelector('.mu-tabs');
  const list = body.querySelector('.mu-list');
  const crumbs = body.querySelector('.mu-crumbs');

  const btn = (icon, label, fn, cls = '') => {
    const b = h('button', `mu-btn ${cls}`, `<i class="mdi ${icon}"></i>`);
    b.setAttribute('aria-label', label);
    b.addEventListener('click', fn);
    return b;
  };
  const prev = btn('mdi-skip-previous', 'Previous', () => transport(target, 'media_previous_track'));
  const play = btn('mdi-play', 'Play or pause', () => transport(target, 'media_play_pause'), 'big');
  const next = btn('mdi-skip-next', 'Next', () => transport(target, 'media_next_track'));
  const airplay = btn('mdi-cast-audio', 'AirPlay', showAirPlay, 'airplay');
  tr.append(prev, play, next, airplay);

  // Volume for the chosen speaker. (The iPad's own volume is set with its buttons.)
  const volRow = h('div', 'mu-volume', '<i class="mdi mdi-volume-low"></i><input type="range" min="0" max="100" step="1" aria-label="Volume"><i class="mdi mdi-volume-high"></i>');
  const vol = volRow.querySelector('input');
  let sliding = false;
  const sendVol = throttle((val) => ctx.call('media_player', 'volume_set', { entity_id: target, volume_level: val / 100 }), 300);
  vol.addEventListener('input', () => { sliding = true; sendVol(Number(vol.value)); });
  vol.addEventListener('change', () => { sliding = false; sendVol(Number(vol.value)); });

  // Library: Sonos favourites (speaker only) and radio (anywhere).
  let tab = null;
  let stack = []; // [{ title, load }]
  const openLevel = async (level) => {
    list.innerHTML = '<div class="mu-empty">Loading…</div>';
    paintCrumbs();
    try {
      const items = await level.load();
      if (stack[stack.length - 1] !== level) return;
      showItems(items);
    } catch (err) {
      list.innerHTML = '';
      list.appendChild(h('div', 'mu-empty', '')).textContent = `Couldn't load this list (${err.message}).`;
    }
  };
  const paintCrumbs = () => {
    crumbs.innerHTML = '';
    if (stack.length < 2) return;
    const back = btn('mdi-chevron-left', 'Back', () => { stack.pop(); openLevel(stack[stack.length - 1]); }, 'back');
    const label = h('span');
    label.textContent = stack[stack.length - 1].title;
    crumbs.append(back, label);
  };
  const thumb = async (img, src) => {
    if (!src) return;
    try {
      img.src = src.startsWith('/') ? ctx.url(await ctx.conn().signPath(src)) : src;
    } catch { /* leave the icon */ }
  };
  const showItems = (items) => {
    list.innerHTML = '';
    if (!items.length) { list.appendChild(h('div', 'mu-empty', 'Nothing here.')); return; }
    items.slice(0, 80).forEach((item) => {
      const row = h('button', 'mu-item', `<span class="mu-thumb"><i class="mdi ${item.can_play ? 'mdi-music-note' : 'mdi-folder-music'}"></i><img alt=""></span><span class="mu-name"></span><i class="mdi ${item.can_play ? 'mdi-play-circle' : 'mdi-chevron-right'} mu-go"></i>`);
      row.querySelector('.mu-name').textContent = item.title;
      const img = row.querySelector('img');
      img.addEventListener('load', () => row.classList.add('has-thumb'));
      thumb(img, item.thumbnail);
      row.addEventListener('click', () => {
        if (item.can_play) playItem(item);
        else if (item.can_expand) {
          const level = { title: item.title, load: () => (tab === 'radio' ? browseSource(item.media_content_id) : browseSpeaker(item.media_content_type, item.media_content_id)) };
          stack.push(level);
          openLevel(level);
        }
      });
      list.appendChild(row);
    });
  };
  const children = (r) => (r?.children || []).filter((c) => c.can_play || c.can_expand);
  const browseSource = async (id) => children(await ctx.conn().browseSource(id));
  const browseSpeaker = async (type, id) => children(await ctx.conn().browseMedia(target, type, id));
  const favourites = async () => {
    try {
      return await browseSpeaker('favorites', '');
    } catch {
      const root = await ctx.conn().browseMedia(target);
      const fav = (root.children || []).find((c) => /favou?rite/i.test(c.title));
      return fav ? browseSpeaker(fav.media_content_type, fav.media_content_id) : [];
    }
  };
  const radio = async () => {
    try { return await browseSource('media-source://radio_browser/popular'); } catch { return browseSource('media-source://radio_browser'); }
  };
  const showTab = (name) => {
    tab = name;
    tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
    stack = [{ title: name === 'radio' ? 'Radio' : 'Favourites', load: name === 'radio' ? radio : favourites }];
    openLevel(stack[0]);
  };
  const paintTabs = () => {
    const want = target === IPAD ? ['radio'] : ['favourites', 'radio'];
    const have = [...tabs.querySelectorAll('button')].map((b) => b.dataset.tab);
    if (want.join() !== have.join()) {
      tabs.innerHTML = '';
      want.forEach((t) => {
        const b = h('button', 'mu-tab', t === 'radio' ? '<i class="mdi mdi-radio"></i> Radio' : '<i class="mdi mdi-star"></i> Favourites');
        b.dataset.tab = t;
        b.addEventListener('click', () => showTab(t));
        tabs.appendChild(b);
      });
    }
    if (!want.includes(tab)) showTab(want[0]);
    else tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  };

  const playItem = (item) => {
    if (target === IPAD) {
      if (tab !== 'radio') return;
      playOnIpad(item);
      return;
    }
    ctx.call('media_player', 'play_media', {
      entity_id: target,
      media_content_type: tab === 'radio' ? 'music' : item.media_content_type,
      media_content_id: item.media_content_id,
    });
  };

  const choose = (id) => {
    const changed = id !== target;
    target = id;
    paint();
    if (changed && tab === 'favourites') showTab('favourites'); // each speaker has its own list
  };

  const paint = () => {
    // "Play on" chips
    const ids = [IPAD, ...speakers().map((e) => e.entity_id)];
    chips.innerHTML = '';
    ids.forEach((id) => {
      const e = id === IPAD ? null : ctx.state(id);
      const off = id !== IPAD && down(e);
      const live = id === IPAD ? ipadPlaying() : e?.state === 'playing';
      const c = h('button', `mu-chip${id === target ? ' on' : ''}${live ? ' live' : ''}`, `<i class="mdi ${id === IPAD ? 'mdi-tablet' : 'mdi-speaker'}"></i><span></span>`);
      c.querySelector('span').textContent = id === IPAD ? 'This iPad' : nameOf(e);
      c.disabled = off;
      c.addEventListener('click', () => choose(id));
      chips.appendChild(c);
    });

    // Now playing on the chosen one
    const i = info(target === IPAD ? IPAD : leaderOf(ctx.state(target) || { entity_id: target, attributes: {} }));
    const art = body.querySelector('.mu-art');
    art.style.backgroundImage = i.art ? `url("${i.art}")` : '';
    art.classList.toggle('has-art', !!i.art);
    art.querySelector('i').className = `mdi ${i.icon}`;
    body.querySelector('.mu-title').textContent = target === IPAD && !ipad.station ? 'Pick a radio station' : i.title;
    body.querySelector('.mu-sub').textContent = i.sub;
    play.querySelector('i').className = `mdi ${i.playing ? 'mdi-pause' : 'mdi-play'}`;
    prev.hidden = next.hidden = target === IPAD;
    airplay.hidden = target !== IPAD || !ipad.audio?.webkitShowPlaybackTargetPicker;
    airplay.classList.toggle('active', ipadOnAirPlay());

    // Volume, and grouping for speakers that can join others (Sonos)
    extra.innerHTML = '';
    if (target !== IPAD) {
      const e = ctx.state(target);
      if (e?.attributes.volume_level != null) {
        if (!sliding) vol.value = Math.round(e.attributes.volume_level * 100);
        extra.appendChild(volRow);
      }
      if (e && canGroup(e)) {
        const others = speakers().filter((x) => x.entity_id !== target && canGroup(x) && !down(x));
        if (others.length) {
          const row = h('div', 'mu-group', '<div class="mu-label">Also play in</div><div class="mu-chips small"></div>');
          others.forEach((x) => {
            const joined = e.attributes.group_members.includes(x.entity_id);
            const c = h('button', `mu-chip${joined ? ' on' : ''}`, `<i class="mdi ${joined ? 'mdi-check' : 'mdi-plus'}"></i><span></span>`);
            c.querySelector('span').textContent = nameOf(x);
            c.addEventListener('click', () => {
              if (joined) ctx.call('media_player', 'unjoin', { entity_id: x.entity_id });
              else ctx.call('media_player', 'join', { entity_id: leaderOf(e), group_members: [x.entity_id] });
            });
            row.querySelector('.mu-chips').appendChild(c);
          });
          extra.appendChild(row);
        }
      }
    } else if (!ipad.audio?.webkitShowPlaybackTargetPicker) {
      extra.appendChild(h('div', 'mu-note', 'To send it to a speaker, open the dashboard in Safari and use the AirPlay button.'));
    } else {
      extra.appendChild(h('div', 'mu-note', 'Plays from the iPad. Tap the AirPlay button to choose a speaker; use the iPad’s volume buttons.'));
    }
    paintTabs();
  };

  const root = body.closest('.sheet-backdrop');
  panel = () => { if (!root?.isConnected) { panel = null; return; } paint(); };
  player(); // so AirPlay availability is known
  paint();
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
  if (!ctx || !(cfg().speakers || []).includes(id)) return;
  repaint();
}

export function initMusic(context) {
  ctx = context;
}
