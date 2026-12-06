// Full-screen accessory controls (what opens when you tap a tile's name),
// modelled on the Apple Home control view: big pill slider, colour swatches,
// thermostat dial, media transport.

const M = await import(`./model.js${new URL(import.meta.url).search}`);

let current = null; // { id, root, update, cleanup }
let ctx = null;

export function initSheet(context) {
  ctx = context;
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeSheet(); });
}

export const openEntityId = () => current?.id || null;

const h = (tag, cls, html) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (html != null) el.innerHTML = html;
  return el;
};

function throttle(fn, ms) {
  let last = 0;
  let timer = null;
  let pending = null;
  return (...args) => {
    pending = args;
    const wait = ms - (Date.now() - last);
    if (wait <= 0) {
      last = Date.now();
      fn(...pending);
    } else if (!timer) {
      timer = setTimeout(() => { timer = null; last = Date.now(); fn(...pending); }, wait);
    }
  };
}

export function closeSheet() {
  if (!current) return;
  const { root, cleanup } = current;
  current = null;
  cleanup?.();
  root.classList.remove('open');
  setTimeout(() => root.remove(), 280);
}

function shell(title, subtitle, iconClass, color) {
  const root = h('div', 'sheet-backdrop');
  const sheet = h('div', 'sheet');
  sheet.innerHTML = `
    <header class="sheet-header">
      <div class="sheet-badge"><i class="mdi"></i></div>
      <div class="sheet-titles"><div class="sheet-title"></div><div class="sheet-subtitle"></div></div>
      <button class="sheet-close" aria-label="Close"><i class="mdi mdi-close"></i></button>
    </header>
    <div class="sheet-body"></div>`;
  root.appendChild(sheet);
  root.addEventListener('click', (ev) => { if (ev.target === root) closeSheet(); });
  sheet.querySelector('.sheet-close').addEventListener('click', closeSheet);
  const parts = {
    root,
    sheet,
    body: sheet.querySelector('.sheet-body'),
    setHeader(t, s, icon, col) {
      sheet.querySelector('.sheet-title').textContent = t;
      sheet.querySelector('.sheet-subtitle').textContent = s;
      sheet.querySelector('.sheet-badge i').className = `mdi ${icon}`;
      sheet.style.setProperty('--accent', col);
    },
  };
  parts.setHeader(title, subtitle, iconClass, color);
  document.body.appendChild(root);
  requestAnimationFrame(() => root.classList.add('open'));
  return parts;
}

/** Big Apple-style pill slider. Drag anywhere on it; value is 0–100. */
function pillSlider({ value, onInput, onChange, color, icon, orientation = 'vertical' }) {
  const el = h('div', `pill-slider ${orientation}`);
  el.innerHTML = `<div class="pill-fill"></div><i class="mdi ${icon || ''} pill-icon"></i>`;
  const fill = el.querySelector('.pill-fill');
  let val = value;
  let dragging = false;
  let start = null;

  const paint = () => {
    if (orientation === 'vertical') fill.style.height = `${val}%`;
    else fill.style.width = `${val}%`;
    el.classList.toggle('empty', val === 0);
  };

  el.addEventListener('pointerdown', (ev) => {
    dragging = true;
    el.setPointerCapture(ev.pointerId);
    el.classList.add('dragging');
    start = { x: ev.clientX, y: ev.clientY, val };
  });
  el.addEventListener('pointermove', (ev) => {
    if (!dragging) return;
    const r = el.getBoundingClientRect();
    const delta = orientation === 'vertical'
      ? ((start.y - ev.clientY) / r.height) * 100
      : ((ev.clientX - start.x) / r.width) * 100;
    const next = Math.round(Math.max(0, Math.min(100, start.val + delta)));
    if (next !== val) {
      val = next;
      paint();
      onInput?.(val);
    }
  });
  const end = (ev) => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove('dragging');
    const moved = Math.abs(ev.clientX - start.x) + Math.abs(ev.clientY - start.y) > 4;
    if (!moved) {
      // a plain tap jumps to that point, like Control Center
      const r = el.getBoundingClientRect();
      val = Math.round(orientation === 'vertical'
        ? Math.max(0, Math.min(100, ((r.bottom - ev.clientY) / r.height) * 100))
        : Math.max(0, Math.min(100, ((ev.clientX - r.left) / r.width) * 100)));
      paint();
    }
    onChange?.(val);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.style.setProperty('--accent', color);

  paint();
  return {
    el,
    set(v, col) {
      if (col) el.style.setProperty('--accent', col);
      if (dragging) return;
      val = v;
      paint();
    },
    get dragging() { return dragging; },
  };
}

function roundButton(icon, label, onClick, cls = '') {
  const b = h('button', `round-btn ${cls}`);
  b.innerHTML = `<i class="mdi ${icon}"></i>${label ? `<span>${label}</span>` : ''}`;
  b.addEventListener('click', onClick);
  return b;
}

function segmented(options, value, onSelect) {
  const el = h('div', 'segmented');
  const buttons = options.map(({ value: v, label, icon }) => {
    const b = h('button', '', `${icon ? `<i class="mdi ${icon}"></i>` : ''}<span>${label}</span>`);
    b.dataset.value = v;
    b.addEventListener('click', () => onSelect(v));
    el.appendChild(b);
    return b;
  });
  const set = (v) => buttons.forEach((b) => b.classList.toggle('selected', b.dataset.value === v));
  set(value);
  return { el, set };
}

const LIGHT_COLORS = [
  { rgb: [255, 255, 255], label: 'White' },
  { rgb: [255, 196, 120], label: 'Warm' },
  { rgb: [255, 120, 60], label: 'Orange' },
  { rgb: [255, 70, 80], label: 'Red' },
  { rgb: [255, 95, 190], label: 'Pink' },
  { rgb: [160, 100, 255], label: 'Purple' },
  { rgb: [70, 140, 255], label: 'Blue' },
  { rgb: [70, 220, 150], label: 'Green' },
];
const LIGHT_TEMPS = [2200, 2700, 3500, 4500, 6500];
const kelvinToCss = (k) => ({ 2200: '#FFB35C', 2700: '#FFC987', 3500: '#FFE0B8', 4500: '#FFF3E4', 6500: '#E6F0FF' }[k]);

/* ---------------- per-domain controls ---------------- */

function lightControls(body, e) {
  const id = e.entity_id;
  const send = throttle((v) => {
    if (v === 0) ctx.call('light', 'turn_off', { entity_id: id });
    else ctx.call('light', 'turn_on', { entity_id: id, brightness_pct: v });
  }, 350);
  const slider = pillSlider({ value: M.brightnessPct(e), color: M.accentColor(e), icon: 'mdi-white-balance-sunny', onInput: send, onChange: send });
  const center = h('div', 'sheet-center');
  center.appendChild(slider.el);
  body.appendChild(center);

  const swatches = h('div', 'swatches');
  if (M.supportsColorTemp(e)) {
    LIGHT_TEMPS.forEach((k) => {
      const s = h('button', 'swatch');
      s.style.background = kelvinToCss(k);
      s.title = `${k}K`;
      s.addEventListener('click', () => ctx.call('light', 'turn_on', { entity_id: id, color_temp_kelvin: k }));
      swatches.appendChild(s);
    });
  }
  if (M.supportsColor(e)) {
    LIGHT_COLORS.slice(2).forEach(({ rgb, label }) => {
      const s = h('button', 'swatch');
      s.style.background = `rgb(${rgb.join(',')})`;
      s.title = label;
      s.addEventListener('click', () => ctx.call('light', 'turn_on', { entity_id: id, rgb_color: rgb }));
      swatches.appendChild(s);
    });
  }
  if (swatches.children.length) body.appendChild(swatches);

  return (s) => slider.set(M.brightnessPct(s), M.accentColor(s));
}

function fanControls(body, e) {
  const id = e.entity_id;
  const send = throttle((v) => {
    if (v === 0) ctx.call('fan', 'turn_off', { entity_id: id });
    else ctx.call('fan', 'set_percentage', { entity_id: id, percentage: v });
  }, 350);
  const pct = (s) => (s.state === 'on' ? s.attributes.percentage ?? 100 : 0);
  const slider = pillSlider({ value: pct(e), color: M.COLORS.fan, icon: 'mdi-fan', onInput: send, onChange: send });
  const center = h('div', 'sheet-center');
  center.appendChild(slider.el);
  body.appendChild(center);
  return (s) => slider.set(pct(s));
}

function coverControls(body, e) {
  const id = e.entity_id;
  const center = h('div', 'sheet-center');
  body.appendChild(center);
  let slider = null;
  if (M.coverSupportsPosition(e)) {
    const send = throttle((v) => ctx.call('cover', 'set_cover_position', { entity_id: id, position: v }), 500);
    slider = pillSlider({ value: e.attributes.current_position ?? 0, color: M.COLORS.cover, icon: 'mdi-blinds-horizontal', onChange: send });
    center.appendChild(slider.el);
  }
  const row = h('div', 'button-row');
  row.append(
    roundButton('mdi-arrow-up', 'Open', () => ctx.call('cover', 'open_cover', { entity_id: id })),
    roundButton('mdi-stop', 'Stop', () => ctx.call('cover', 'stop_cover', { entity_id: id })),
    roundButton('mdi-arrow-down', 'Close', () => ctx.call('cover', 'close_cover', { entity_id: id })),
  );
  body.appendChild(row);
  return (s) => slider?.set(s.attributes.current_position ?? (s.state === 'open' ? 100 : 0));
}

function lockControls(body, e) {
  const id = e.entity_id;
  const center = h('div', 'sheet-center');
  const btn = h('button', 'lock-button');
  btn.innerHTML = '<i class="mdi"></i><span></span>';
  btn.addEventListener('click', () => {
    const s = ctx.state(id);
    ctx.call('lock', s.state === 'locked' ? 'unlock' : 'lock', { entity_id: id });
  });
  center.appendChild(btn);
  body.appendChild(center);
  const paint = (s) => {
    const locked = s.state === 'locked';
    btn.classList.toggle('locked', locked);
    btn.querySelector('i').className = `mdi ${locked ? 'mdi-lock' : 'mdi-lock-open-variant'}`;
    btn.querySelector('span').textContent = locked ? 'Tap to Unlock' : 'Tap to Lock';
  };
  paint(e);
  return paint;
}

function climateControls(body, e) {
  const id = e.entity_id;
  const a = e.attributes;
  const min = a.min_temp ?? 7;
  const max = a.max_temp ?? 35;
  const step = a.target_temp_step ?? (a.temperature_unit === '°F' ? 1 : 0.5);
  const R = 120;
  const C = 150;
  const START = 135;
  const SWEEP = 270;
  const polar = (deg) => [C + R * Math.cos((deg * Math.PI) / 180), C + R * Math.sin((deg * Math.PI) / 180)];
  const arc = (from, to) => {
    const [x1, y1] = polar(from);
    const [x2, y2] = polar(to);
    return `M ${x1} ${y1} A ${R} ${R} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}`;
  };

  const wrap = h('div', 'dial-wrap');
  wrap.innerHTML = `
    <svg class="dial" viewBox="0 0 300 300">
      <path class="dial-track" d="${arc(START, START + SWEEP)}"/>
      <path class="dial-value" d=""/>
      <circle class="dial-thumb" r="15"/>
    </svg>
    <div class="dial-center">
      <div class="dial-mode"></div>
      <div class="dial-target"></div>
      <div class="dial-current"></div>
    </div>
    <button class="dial-step minus" aria-label="Lower"><i class="mdi mdi-minus"></i></button>
    <button class="dial-step plus" aria-label="Raise"><i class="mdi mdi-plus"></i></button>`;
  body.appendChild(wrap);

  const svg = wrap.querySelector('svg');
  const valuePath = wrap.querySelector('.dial-value');
  const thumb = wrap.querySelector('.dial-thumb');
  let target = a.temperature;
  let dragging = false;
  let changedAt = 0; // last change made here, so a late report doesn't undo it

  const send = throttle((t) => ctx.call('climate', 'set_temperature', { entity_id: id, temperature: t }), 600);

  const paintDial = (s) => {
    const off = s.state === 'off' || target == null;
    wrap.classList.toggle('off', off);
    wrap.style.setProperty('--accent', M.hvacColor(s.state, M.hvacAction(s)));
    const t = target ?? min;
    const deg = START + ((Math.min(max, Math.max(min, t)) - min) / (max - min)) * SWEEP;
    valuePath.setAttribute('d', deg > START + 0.5 ? arc(START, deg) : '');
    const [x, y] = polar(deg);
    thumb.setAttribute('cx', x);
    thumb.setAttribute('cy', y);
    wrap.querySelector('.dial-mode').textContent = s.state === 'off' ? 'Off'
      : M.hvacAction(s) === 'heating' ? 'Heating'
        : M.hvacAction(s) === 'cooling' ? 'Cooling' : M.hvacLabel(s.state);
    wrap.querySelector('.dial-target').textContent = target == null || (s.attributes.mixed && target === s.attributes.temperature)
      ? (s.attributes.target_temp_low != null ? `${M.formatTemp(s.attributes.target_temp_low)}–${M.formatTemp(s.attributes.target_temp_high)}` : '–')
      : M.formatTemp(target);
    wrap.querySelector('.dial-current').textContent = ctx.members(id) ? 'All thermostats' : s.attributes.current_temperature != null
      ? `Currently ${M.formatTemp(s.attributes.current_temperature)}${s.attributes.current_humidity != null ? ` · ${s.attributes.current_humidity}%` : ''}` : '';
  };

  const setTarget = (t, commit) => {
    if (target == null) return;
    target = Math.round(Math.min(max, Math.max(min, t)) / step) * step;
    target = Math.round(target * 10) / 10;
    changedAt = Date.now();
    paintDial(ctx.state(id));
    if (commit) send(target);
  };

  const angleToTemp = (ev) => {
    const r = svg.getBoundingClientRect();
    const x = ((ev.clientX - r.left) / r.width) * 300 - C;
    const y = ((ev.clientY - r.top) / r.height) * 300 - C;
    let deg = (Math.atan2(y, x) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    if (deg < START - 45) deg += 360; // the gap at the bottom belongs to the end nearest
    const rel = Math.min(SWEEP, Math.max(0, deg - START));
    return min + (rel / SWEEP) * (max - min);
  };

  svg.addEventListener('pointerdown', (ev) => {
    dragging = true;
    svg.setPointerCapture(ev.pointerId);
    setTarget(angleToTemp(ev), false);
  });
  svg.addEventListener('pointermove', (ev) => { if (dragging) setTarget(angleToTemp(ev), false); });
  const end = () => { if (dragging) { dragging = false; if (target != null) send(target); } };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  wrap.querySelector('.minus').addEventListener('click', () => setTarget(target - step, true));
  wrap.querySelector('.plus').addEventListener('click', () => setTarget(target + step, true));

  const modes = (a.hvac_modes || []).map((m) => ({
    value: m,
    label: M.hvacLabel(m),
    icon: { off: 'mdi-power', heat: 'mdi-fire', cool: 'mdi-snowflake', heat_cool: 'mdi-sun-snowflake-variant', auto: 'mdi-thermostat-auto', dry: 'mdi-water-percent', fan_only: 'mdi-fan' }[m],
  }));
  const seg = segmented(modes, e.state, (m) => ctx.call('climate', 'set_hvac_mode', { entity_id: id, hvac_mode: m }));
  if (modes.length) body.appendChild(seg.el);

  // A group of thermostats: everyone's own readings. Tap one to control it by itself.
  const list = h('div', 'member-list');
  if (ctx.members(id)) body.appendChild(list);
  const paintMembers = () => list.replaceChildren(...(ctx.members(id) || []).map((m) => {
    const row = h('button', 'member-row', '<i class="mdi"></i><span class="mr-name"></span><span class="mr-target"></span><b></b><span class="mr-hum"></span>');
    row.classList.toggle('active', m.heating || m.cooling);
    row.querySelector('i').className = `mdi ${m.cooling ? 'mdi-snowflake' : 'mdi-fire'}`;
    row.querySelector('.mr-name').textContent = m.name;
    row.querySelector('.mr-target').textContent = m.target;
    row.querySelector('b').textContent = m.temp;
    row.querySelector('.mr-hum').textContent = m.humidity;
    row.addEventListener('click', () => openSheet(m.id));
    return row;
  }));

  paintDial(e);
  paintMembers();
  return (s) => {
    paintMembers();
    if (!dragging && Date.now() - changedAt > 1500) target = s.attributes.temperature;
    seg.set(s.state);
    paintDial(s);
  };
}

function mediaControls(body, e) {
  const id = e.entity_id;
  const card = h('div', 'media-card');
  card.innerHTML = `
    <div class="media-art"><i class="mdi"></i></div>
    <div class="media-meta"><div class="media-title"></div><div class="media-artist"></div></div>
    <div class="media-transport"></div>
    <div class="media-volume"></div>`;
  body.appendChild(card);
  const transport = card.querySelector('.media-transport');
  const play = roundButton('mdi-play', '', () => ctx.call('media_player', 'media_play_pause', { entity_id: id }), 'big');
  transport.append(
    roundButton('mdi-skip-previous', '', () => ctx.call('media_player', 'media_previous_track', { entity_id: id }), 'plain'),
    play,
    roundButton('mdi-skip-next', '', () => ctx.call('media_player', 'media_next_track', { entity_id: id }), 'plain'),
  );
  const power = roundButton('mdi-power', '', () => ctx.call('media_player', 'toggle', { entity_id: id }), 'plain power');
  transport.appendChild(power);

  const sendVol = throttle((v) => ctx.call('media_player', 'volume_set', { entity_id: id, volume_level: v / 100 }), 300);
  const vol = pillSlider({ value: Math.round((e.attributes.volume_level ?? 0) * 100), color: '#ffffff', icon: 'mdi-volume-high', orientation: 'horizontal', onInput: sendVol, onChange: sendVol });
  card.querySelector('.media-volume').appendChild(vol.el);

  const paint = (s) => {
    const a = s.attributes;
    const art = card.querySelector('.media-art');
    if (a.entity_picture) {
      art.style.backgroundImage = `url("${ctx.url(a.entity_picture)}")`;
      art.classList.add('has-art');
    } else {
      art.style.backgroundImage = '';
      art.classList.remove('has-art');
    }
    art.querySelector('i').className = `mdi ${M.iconFor(s)}`;
    card.querySelector('.media-title').textContent = a.media_title || (s.state === 'off' ? 'Off' : 'Not Playing');
    card.querySelector('.media-artist').textContent = a.media_artist || a.app_name || a.source || '';
    play.querySelector('i').className = `mdi ${s.state === 'playing' ? 'mdi-pause' : 'mdi-play'}`;
    power.classList.toggle('active', M.isOn(s));
    card.querySelector('.media-volume').style.display = a.volume_level == null ? 'none' : '';
    vol.set(Math.round((a.volume_level ?? 0) * 100));
  };
  paint(e);
  return paint;
}

/** A camera, opened: live video (WebRTC through Home Assistant's go2rtc), and
 * until it plays, or if it can't, a still picture refreshed every 2 seconds. */
function cameraControls(body, e, sheetParts) {
  sheetParts.sheet.classList.add('wide');
  const wrap = h('div', 'camera-wrap');
  const img = h('img', 'camera-full');
  img.alt = '';
  const video = document.createElement('video');
  video.className = 'camera-full camera-video';
  Object.assign(video, { muted: true, autoplay: true, playsInline: true });
  video.setAttribute('playsinline', '');
  video.setAttribute('muted', '');
  const badge = h('span', 'camera-live', '<i class="mdi mdi-circle"></i> Connecting…');
  wrap.append(img, video, badge);
  body.appendChild(wrap);

  let timer = null;
  let closed = false;
  const refresh = () => {
    const s = ctx.state(e.entity_id);
    if (s?.attributes.entity_picture) img.src = ctx.cameraUrl(s);
  };
  const stills = () => {
    if (closed) return;
    wrap.classList.remove('playing');
    badge.innerHTML = '<i class="mdi mdi-image-outline"></i> Snapshots';
    if (!timer) timer = setInterval(refresh, 2000);
  };
  refresh();
  timer = setInterval(refresh, 2000);

  const live = () => {
    if (closed) return;
    wrap.classList.add('playing');
    badge.innerHTML = '<i class="mdi mdi-circle"></i> Live';
    clearInterval(timer);
    timer = null;
  };
  video.addEventListener('playing', live);
  let pc = null;
  let stopRtc = null;
  let way = '';
  let watchdog = null;
  const waitFor = (ms, next) => {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => { if (!closed && !wrap.classList.contains('playing')) next(); }, ms);
  };
  const endRtc = () => {
    try { stopRtc?.(); } catch { /* ignore */ }
    stopRtc = null;
    try { pc?.close(); } catch { /* ignore */ }
    pc = null;
  };

  // 1. WebRTC through Home Assistant's go2rtc: starts in about a second, like the HA app.
  const webrtc = async () => {
    if (!window.RTCPeerConnection || !ctx.webrtc) throw new Error('no WebRTC');
    way = 'webrtc';
    pc = new RTCPeerConnection({ iceServers: [] });
    const tr = pc.addTransceiver('video', { direction: 'recvonly' });
    // The camera sends in bursts over its Wi-Fi: keep ~1 s in hand so the picture doesn't stop and start.
    try { tr.receiver.jitterBufferTarget = 1000; } catch { /* not supported */ }
    try { tr.receiver.playoutDelayHint = 1; } catch { /* not supported */ }
    const media = new MediaStream();
    pc.ontrack = (ev) => {
      media.addTrack(ev.track);
      if (video.srcObject !== media) video.srcObject = media;
      video.play().catch(() => {});
    };
    let sessionId = null;
    const early = [];
    const sendCand = (c) => ctx.webrtcCandidate(e.entity_id, sessionId, c).catch(() => {});
    pc.onicecandidate = (ev) => {
      if (!ev.candidate) return;
      const c = ev.candidate.toJSON();
      if (sessionId) sendCand(c); else early.push(c);
    };
    pc.onconnectionstatechange = () => {
      if (pc && pc.connectionState === 'failed') fallback(`webrtc ${pc.connectionState}`);
    };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    stopRtc = await ctx.webrtc(e.entity_id, offer.sdp, async (ev) => {
      if (closed || !pc) return;
      try {
        if (ev.type === 'session') {
          sessionId = ev.session_id;
          early.splice(0).forEach(sendCand);
        } else if (ev.type === 'answer') {
          await pc.setRemoteDescription({ type: 'answer', sdp: ev.answer });
        } else if (ev.type === 'candidate') {
          const c = typeof ev.candidate === 'string' ? { candidate: ev.candidate, sdpMLineIndex: 0 } : ev.candidate;
          await pc.addIceCandidate(c);
        } else if (ev.type === 'error') {
          fallback(`webrtc: ${ev.message || ev.code}`);
        }
      } catch (err) {
        fallback(`webrtc: ${err.message || err}`);
      }
    });
    if (stopRtc && closed) endRtc();
    waitFor(8000, () => fallback('webrtc gave no picture in 8 s'));
  };

  // HLS (Safari plays it itself): a few seconds behind, but buffered, so a camera that sends
  // in bursts still plays evenly. WebRTC is instant but shows every hiccup.
  const hls = async () => {
    if (!video.canPlayType('application/vnd.apple.mpegurl')) throw new Error('no HLS here');
    way = 'hls';
    const r = await ctx.stream(e.entity_id);
    if (closed) return;
    if (!r?.url) throw new Error('no stream address');
    video.srcObject = null;
    video.src = ctx.url(r.url);
    video.play().catch(() => {});
    waitFor(20000, () => fallback('hls gave no picture in 20 s'));
  };

  // Order: WebRTC, then snapshots every 2 s. Not HLS: Home Assistant's HLS converter can't
  // cope with the garage camera's timestamps, crashes every minute or so and marks the camera
  // unavailable each time, until Home Assistant restarts. (hls() is kept for other setups.)
  const order = [webrtc];
  const next = () => {
    const step = order.shift();
    if (!step) {
      way = 'stills';
      stills();
      return;
    }
    step().catch((err) => fallback(`${step.name}: ${err.message || err}`));
  };
  const fallback = (why) => {
    if (closed) return;
    ctx.report?.(`camera ${e.entity_id}: ${why}`);
    clearTimeout(watchdog);
    wrap.classList.remove('playing');
    way = '';
    endRtc();
    video.srcObject = null;
    video.removeAttribute('src');
    badge.title = why;
    next();
  };
  video.addEventListener('playing', () => {
    ctx.report?.(`camera ${e.entity_id}: live (${way})`);
    // How smooth it is, for the log: frames, freezes and lost packets after 20 s.
    const statsAt = (secs) => setTimeout(async () => {
      if (closed) return;
      const q = video.getVideoPlaybackQuality?.();
      const base = `camera ${e.entity_id}: ${secs} s ${way} shown=${q?.totalVideoFrames ?? '?'} dropped=${q?.droppedVideoFrames ?? '?'} stalls=${waits} behind=${video.buffered.length ? (video.buffered.end(video.buffered.length - 1) - video.currentTime).toFixed(1) : '?'}s`;
      if (!pc) { ctx.report?.(base); return; }
      try {
        const stats = await pc.getStats();
        stats.forEach((r) => {
          if (r.type !== 'inbound-rtp' || r.kind !== 'video') return;
          const codec = stats.get(r.codecId)?.mimeType || '?';
          ctx.report?.(`${base} fps=${r.framesPerSecond ?? '?'} decoded=${r.framesDecoded} rtpDropped=${r.framesDropped ?? '?'} freezes=${r.freezeCount ?? '?'} lost=${r.packetsLost} jitter=${r.jitter} ${r.frameWidth}x${r.frameHeight} ${codec}`);
        });
      } catch { /* ignore */ }
    }, secs * 1000);
    statsAt(20);
    statsAt(60);
  }, { once: true });
  video.addEventListener('error', () => { if (way === 'hls') fallback(`hls: video error ${video.error?.code || ''}`); });
  let waits = 0;
  video.addEventListener('waiting', () => { if (wrap.classList.contains('playing')) waits++; });
  next();

  return {
    update: () => {},
    cleanup: () => {
      closed = true;
      clearInterval(timer);
      clearTimeout(watchdog);
      endRtc();
      video.pause();
      video.srcObject = null;
      video.removeAttribute('src');
      video.load(); // stops the download
    },
  };
}

function infoControls(body, e) {
  const center = h('div', 'sheet-center info');
  center.innerHTML = '<div class="info-icon"><i class="mdi"></i></div><div class="info-state"></div><div class="info-changed"></div>';
  body.appendChild(center);
  const paint = (s) => {
    center.classList.toggle('active', M.isOn(s));
    center.querySelector('i').className = `mdi ${M.iconFor(s)}`;
    center.querySelector('.info-state').textContent = M.stateText(s);
    const when = new Date(s.last_changed);
    center.querySelector('.info-changed').textContent = Number.isNaN(when.getTime()) ? '' : `Since ${when.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`;
  };
  paint(e);
  return paint;
}

function toggleControls(body, e) {
  const center = h('div', 'sheet-center');
  const btn = h('button', 'power-button');
  btn.innerHTML = '<i class="mdi mdi-power"></i>';
  btn.addEventListener('click', () => {
    const a = M.tapAction(ctx.state(e.entity_id));
    if (a) ctx.call(a.domain, a.service, a.data);
  });
  center.appendChild(btn);
  body.appendChild(center);
  const paint = (s) => {
    btn.classList.toggle('on', M.isOn(s));
    btn.style.setProperty('--accent', M.accentColor(s));
  };
  paint(e);
  return paint;
}

export function openSheet(entityId) {
  closeSheet();
  const e = ctx.state(entityId);
  if (!e) return;
  const parts = shell(ctx.name(e), headerSubtitle(e), M.iconFor(e), M.accentColor(e));
  const domain = M.domainOf(entityId);
  let result;
  switch (domain) {
    case 'light': result = M.supportsBrightness(e) || M.supportsColor(e) ? lightControls(parts.body, e) : toggleControls(parts.body, e); break;
    case 'fan': result = M.fanSupportsSpeed(e) ? fanControls(parts.body, e) : toggleControls(parts.body, e); break;
    case 'cover': result = coverControls(parts.body, e); break;
    case 'lock': result = lockControls(parts.body, e); break;
    case 'climate': result = climateControls(parts.body, e); break;
    case 'media_player': result = mediaControls(parts.body, e); break;
    case 'camera': result = cameraControls(parts.body, e, parts); break;
    case 'binary_sensor':
    case 'sensor': result = infoControls(parts.body, e); break;
    default: result = toggleControls(parts.body, e);
  }
  const update = typeof result === 'function' ? result : result?.update;
  current = {
    id: entityId,
    root: parts.root,
    cleanup: result?.cleanup,
    update(s) {
      parts.setHeader(ctx.name(s), headerSubtitle(s), M.iconFor(s), M.accentColor(s));
      update?.(s);
    },
  };
}

function headerSubtitle(e) {
  const area = ctx.areaName(e.entity_id);
  const st = M.domainOf(e.entity_id) === 'camera' ? 'Live' : M.stateText(e);
  return [area, st].filter(Boolean).join(' · ');
}

export function updateSheet(entityId) {
  if (!current || current.id !== entityId) return;
  const s = ctx.state(entityId);
  if (!s) { closeSheet(); return; }
  current.update(s);
}

/* ---------------- generic modal used for settings ---------------- */

export function openPanel(title, buildBody) {
  closeSheet();
  const parts = shell(title, '', 'mdi-cog', '#8E8E93');
  parts.sheet.classList.add('panel');
  buildBody(parts.body);
  current = { id: '__panel', root: parts.root, update() {} };
  return parts;
}
