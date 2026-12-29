// Appliances tile on the home face: washer, dryer, dishwasher. One row each with what it is
// doing and how long is left. Works with Home Connect (Neff/Bosch/Siemens), LG ThinQ and Miele.

let ctx = null;
const tiles = new Set();

const KIND_ICON = {
  dishwasher: 'mdi-dishwasher',
  washer: 'mdi-washing-machine',
  dryer: 'mdi-tumble-dryer',
  coffee: 'mdi-coffee-maker-outline',
};

// What each integration's status words mean.
// 'not_connected' stays OFF: Miele reports it by itself every few minutes when a machine is
// finished or switched off, so it is not a lost connection to Home Assistant.
const OFF = ['off', 'power_off', 'inactive', 'sleep', 'unknown', 'not_connected'];
const IDLE = ['ready', 'initial', 'on', 'standby', 'idle', 'cancel', 'aborting', 'programmed'];
const PAUSED = ['pause', 'paused'];
const DONE = ['finished', 'end', 'programme_ended', 'program_ended', 'complete', 'completed', 'rinse_hold', 'cool_down'];
const ERROR = ['error', 'failure', 'actionrequired', 'action_required', 'service', 'program_interrupted'];
const WAITING = ['delayedstart', 'delayed_start', 'reservation', 'waiting_to_start'];

// Home Connect can report "BSH.Common.EnumType.OperationState.Run": keep the last word.
const word = (raw) => String(raw || '').split('.').pop().toLowerCase().replace(/\s+/g, '_');

function phaseOf(raw) {
  const s = word(raw);
  if (s === 'unavailable') return 'offline'; // no connection to Home Assistant
  if (OFF.includes(s)) return 'off';
  if (IDLE.includes(s)) return 'idle';
  if (PAUSED.includes(s)) return 'paused';
  if (DONE.includes(s)) return 'done';
  if (ERROR.includes(s)) return 'error';
  if (WAITING.includes(s)) return 'waiting';
  return 'running'; // run, running, in_use, washing, rinsing, spinning, drying, detecting…
}

const pretty = (s) => {
  const t = String(s || '').replace(/_/g, ' ').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
};

/** A duration sensor in minutes (it may report min, h or s, or "1:25:00"). */
function minutesOf(e) {
  if (!e) return null;
  // Some (LG ThinQ) give the moment it ends instead: "2026-12-05T14:47:04+00:00".
  if (e.attributes.device_class === 'timestamp' || /^\d{4}-\d\d-\d\dT/.test(e.state)) {
    const t = Date.parse(e.state);
    return Number.isFinite(t) ? Math.max(0, Math.round((t - Date.now()) / 60000)) : null;
  }
  const n = parseFloat(e.state);
  if (/^\d+:\d\d/.test(e.state)) {
    const [h, m] = e.state.split(':').map(Number);
    return h * 60 + m;
  }
  if (!Number.isFinite(n)) return null;
  const unit = (e.attributes.unit_of_measurement || 'min').toLowerCase();
  if (unit.startsWith('h')) return Math.round(n * 60);
  if (unit === 's') return Math.round(n / 60);
  return Math.round(n);
}

/** Minutes left: from a duration sensor (min/h/s) or a finish-time sensor. */
function minutesLeft(a) {
  if (a.remaining) {
    const m = minutesOf(ctx.state(a.remaining));
    if (m != null) return m;
  }
  if (a.finish) {
    const e = ctx.state(a.finish);
    const t = e && Date.parse(e.state);
    if (Number.isFinite(t)) return Math.max(0, Math.round((t - Date.now()) / 60000));
  }
  return null;
}

function progressOf(a, left) {
  if (a.progress) {
    const n = parseFloat(ctx.state(a.progress)?.state);
    if (Number.isFinite(n)) return Math.min(100, Math.max(0, n));
  }
  if (a.elapsed && left != null) {
    const done = minutesOf(ctx.state(a.elapsed));
    if (done != null && done + left > 0) return Math.min(100, Math.max(0, (done / (done + left)) * 100));
  }
  if (a.total && left != null) {
    const e = ctx.state(a.total);
    const total = e && parseFloat(e.state);
    if (total > 0) return Math.min(100, Math.max(0, 100 - (left / total) * 100));
  }
  return null;
}

const fmtLeft = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`);
const fmtClock = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** Everything the row needs for one appliance. */
function describe(a) {
  const st = ctx.state(a.status);
  const raw = st ? st.state : 'unavailable';
  let phase = phaseOf(raw);
  // Without a connection the last known problem, notice and times can't be trusted either.
  if (phase === 'offline') return { phase, text: 'No Response', prog: null, ends: null };
  if (a.kind === 'coffee' && phase === 'done') phase = 'idle'; // a finished cup isn't news
  // "Running" with no time left to run, unchanged for 15 minutes, is a machine that finished
  // (LG can stay on "cool_down" or "detecting" overnight). Faults are caught above and below.
  // The time sensors must have been blank that long too: Miele's drops to "unknown" for a
  // moment every few minutes mid-programme, and that isn't the end.
  const quiet = (e) => !e?.last_changed || Date.now() - Date.parse(e.last_changed) > 15 * 60000;
  if (phase === 'running' && minutesLeft(a) == null && st && quiet(st)
    && [a.remaining, a.finish].every((id) => !id || quiet(ctx.state(id)))) phase = 'done';
  const isOn = (id) => id && ctx.state(id)?.state === 'on';
  if (isOn(a.problem)) return { phase: 'error', text: 'Problem – check the machine', prog: null, ends: null };
  // A message on the machine's display (descale, empty the tray, add salt…), when it isn't busy.
  if (isOn(a.notice) && ['off', 'idle', 'done'].includes(phase)) {
    return { phase: 'attention', text: 'Needs attention – see its display', prog: null, ends: null };
  }
  const left = phase === 'running' || phase === 'paused' || phase === 'waiting' ? minutesLeft(a) : null;
  const prog = phase === 'running' || phase === 'paused' ? progressOf(a, left) : null;
  const step = a.phase && ctx.state(a.phase)?.state;
  let text;
  switch (phase) {
    case 'off': text = 'Off'; break;
    case 'idle': text = 'Ready'; break;
    case 'done': {
      const at = st?.last_changed ? new Date(st.last_changed) : null;
      const day = at && new Date(at).toDateString();
      const yesterday = new Date(Date.now() - 86400000).toDateString();
      const when = !at ? '' : day === new Date().toDateString() ? ` at ${fmtClock(at)}`
        : day === yesterday ? ` yesterday ${fmtClock(at)}` : ` ${at.toLocaleDateString([], { day: 'numeric', month: 'short' })}`;
      text = `Done${when}`;
      break;
    }
    case 'error': text = word(raw).includes('action') ? 'Needs attention' : word(raw).includes('interrupt') ? 'Interrupted' : 'Problem'; break;
    case 'waiting': text = left != null ? `Starts later · ends in ${fmtLeft(left)}` : 'Starts later'; break;
    case 'paused': text = left != null ? `Paused · ${fmtLeft(left)} left` : 'Paused'; break;
    default: {
      const w = word(raw);
      const what = step && !['unknown', 'unavailable', 'none', ''].includes(String(step).toLowerCase()) ? pretty(word(step))
        : (['run', 'running', 'in_use'].includes(w) ? (a.kind === 'coffee' ? 'Making coffee' : 'Running') : pretty(w));
      text = left != null ? `${what} · ${fmtLeft(left)} left` : what;
    }
  }
  const ends = left != null && phase === 'running' ? new Date(Date.now() + left * 60000) : null;
  return { phase, text, prog, ends };
}

export function appliancesEnabled() {
  return !!ctx && (ctx.config.appliances || []).some((a) => ctx.state(a.status));
}

const iconOf = (a) => a.icon || KIND_ICON[a.kind] || 'mdi-washing-machine';
const RING = 2 * Math.PI * 21;

/** Two or three words for under the ring. */
function shortText(d, left) {
  switch (d.phase) {
    case 'running': return left != null ? (left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} h` : `${left} min`) : 'On';
    case 'paused': return 'Paused';
    case 'waiting': return 'Later';
    case 'done': return 'Done';
    case 'error': return 'Fault';
    case 'attention': return 'Check';
    case 'idle': return 'Ready';
    case 'offline': return 'No Response';
    default: return 'Off';
  }
}

/** The tile: one ring per machine, filling up as the programme runs. Tap for details. */
export function appliancesTile() {
  const list = ctx.config.appliances.filter((a) => ctx.state(a.status));
  const el = document.createElement('div');
  el.className = 'tile glass appl-tile wide';
  el.innerHTML = '<div class="ap-rings"></div>';
  const wrap = el.querySelector('.ap-rings');
  list.forEach((a) => {
    // A machine with a power switch: its ring is a button that turns it on and off.
    const c = document.createElement(a.power ? 'button' : 'div');
    c.className = 'ap-cell';
    c.dataset.status = a.status;
    c.dataset.kind = a.kind || '';
    c.innerHTML = `<div class="ap-ring"><svg viewBox="0 0 48 48" aria-hidden="true">
        <circle class="ap-track" cx="24" cy="24" r="21"/><circle class="ap-arc" cx="24" cy="24" r="21"/></svg>
        <i class="mdi ${iconOf(a)}"></i></div>
      <div class="ap-label"></div><div class="ap-state"></div><div class="ap-ends"></div>`;
    c.querySelector('.ap-label').textContent = a.short || a.name;
    if (a.power) {
      c.querySelector('.ap-ring').insertAdjacentHTML('beforeend', '<span class="ap-badge"><i class="mdi mdi-power"></i></span>');
      c.setAttribute('aria-label', `Turn ${a.name} on or off`);
      c.addEventListener('click', (ev) => { ev.stopPropagation(); pressPower(a, c); });
    }
    wrap.appendChild(c);
  });
  ctx.bindPress(el, { onTap: openDetails, onLong: openDetails });
  tiles.add(el);
  paint(el);
  return el;
}

/** The panel: a row per machine with the full story. */
function openDetails() {
  ctx.openPanel('Appliances', (body) => {
    const rows = document.createElement('div');
    rows.className = 'ap-rows';
    ctx.config.appliances.filter((a) => ctx.state(a.status)).forEach((a) => {
      const r = document.createElement('div');
      r.className = 'ap-row';
      r.dataset.status = a.status;
      r.dataset.kind = a.kind || '';
      r.innerHTML = `<div class="ap-icon"><i class="mdi ${iconOf(a)}"></i></div>
        <div class="ap-text"><div class="ap-name"></div><div class="ap-sub"></div><div class="ap-extra"></div><div class="ap-bar"><span></span></div></div>
        <div class="ap-end"></div>`;
      r.querySelector('.ap-name').textContent = a.name;
      if (a.power) {
        const b = document.createElement('button');
        b.className = 'ap-power';
        b.setAttribute('aria-label', `Turn ${a.name} on or off`);
        b.innerHTML = '<i class="mdi mdi-power"></i>';
        b.addEventListener('click', (ev) => { ev.stopPropagation(); pressPower(a, b); });
        r.appendChild(b);
      }
      rows.appendChild(r);
    });
    body.appendChild(rows);
    tiles.add(rows);
    paint(rows);
  });
}

/** Power on/off from the panel. Miele only accepts it while the machine allows remote control. */
async function pressPower(a, b) {
  const on = ctx.state(a.power)?.state === 'on';
  if (!on && a.remote && ctx.state(a.remote)?.state === 'off') {
    ctx.toast(`${a.name} isn't accepting commands: switch on remote control on the machine (or in the Miele app) first`);
    return;
  }
  b.classList.add('busy');
  try {
    await ctx.callService('switch', on ? 'turn_off' : 'turn_on', { entity_id: a.power });
    ctx.toast(`${a.name}: turning ${on ? 'off' : 'on'}…`);
  } catch (err) {
    ctx.toast(`${a.name} didn't respond: ${err.message || err}`);
  } finally {
    setTimeout(() => b.classList.remove('busy'), 1500);
  }
}

function paint(el) {
  if (!el.isConnected && el.dataset.painted) { tiles.delete(el); return; }
  el.dataset.painted = '1';
  const find = (node) => ctx.config.appliances.find((x) => x.status === node.dataset.status);
  let busy = 0;
  el.querySelectorAll('.ap-cell').forEach((c) => {
    const a = find(c);
    if (!a) return;
    const d = describe(a);
    const left = d.phase === 'running' ? minutesLeft(a) : null;
    const powered = a.power ? ctx.state(a.power)?.state === 'on' : null;
    c.className = `ap-cell ${d.phase}${d.phase === 'running' && d.prog == null ? ' spin' : ''}${powered ? ' powered' : ''}${c.classList.contains('busy') ? ' busy' : ''}`;
    const fill = ['done', 'error', 'attention'].includes(d.phase) ? 100 : d.prog != null ? d.prog : d.phase === 'running' ? 25 : 0;
    const arc = c.querySelector('.ap-arc');
    arc.style.strokeDasharray = `${RING}`;
    arc.style.strokeDashoffset = `${RING * (1 - fill / 100)}`;
    c.querySelector('.ap-state').textContent = powered != null && ['off', 'idle'].includes(d.phase) ? (powered ? 'On' : 'Off') : shortText(d, left);
    c.querySelector('.ap-ends').textContent = d.ends ? `→ ${fmtClock(d.ends)}` : '';
    c.title = `${a.name}: ${d.text}`;
    if (['running', 'paused', 'done', 'error', 'attention'].includes(d.phase)) busy += 1;
  });
  el.querySelectorAll('.ap-row').forEach((r) => {
    const a = find(r);
    if (!a) return;
    const d = describe(a);
    r.className = `ap-row ${d.phase}`;
    r.querySelector('.ap-sub').textContent = d.text;
    const bar = r.querySelector('.ap-bar');
    bar.hidden = d.prog == null;
    if (d.prog != null) bar.firstElementChild.style.width = `${d.prog}%`;
    r.querySelector('.ap-end').textContent = d.ends ? fmtClock(d.ends) : '';
    paintExtra(r.querySelector('.ap-extra'), a);
    const pw = r.querySelector('.ap-power');
    if (pw) pw.classList.toggle('on', ctx.state(a.power)?.state === 'on');
  });
  el.classList.toggle('active', busy > 0);
}

/** Door open, and the machine's care counters (Miele coffee: descaling, degreasing…). */
function paintExtra(wrap, a) {
  const chips = [];
  const door = a.door && ctx.state(a.door);
  if (door && ['on', 'open'].includes(String(door.state).toLowerCase())) chips.push({ icon: 'mdi-door-open', text: 'Door open' });
  (a.counters || []).forEach((c) => {
    const v = ctx.state(c.entity)?.state;
    if (v != null && !['unknown', 'unavailable'].includes(v)) chips.push({ text: `${c.name} ${Math.round(parseFloat(v)) || v}` });
  });
  wrap.hidden = !chips.length;
  wrap.replaceChildren(...chips.map((c) => {
    const s = document.createElement('span');
    if (c.icon) s.innerHTML = `<i class="mdi ${c.icon}"></i> `;
    s.append(c.text);
    return s;
  }));
}

/* ---------------- "the dryer is done" ---------------- */

// The washers and dryer say out loud on this iPad when they finish (the Sonos speakers do the
// same through a Home Assistant automation). A machine is armed while it runs and announces
// once when it reaches "done"; Miele flapping between "finished" and "not connected" every
// few minutes doesn't count as finishing again. Remembered across reloads.
const ARMED_KEY = 'hd.appliances.armed';
let armed = new Set();
try { armed = new Set(JSON.parse(localStorage.getItem(ARMED_KEY)) || []); } catch { /* ignore */ }
const saveArmed = () => { try { localStorage.setItem(ARMED_KEY, JSON.stringify([...armed])); } catch { /* ignore */ } };

function say(text) {
  ctx.toast(text);
  const h = new Date().getHours();
  if (h < 8 || h >= 22 || !('speechSynthesis' in window)) return; // quiet at night
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-GB';
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

function watchFinished() {
  if (!ctx) return;
  let changed = false;
  (ctx.config.appliances || []).filter((a) => a.kind === 'washer' || a.kind === 'dryer').forEach((a) => {
    if (!ctx.state(a.status)) return;
    const { phase } = describe(a);
    if (phase === 'running' || phase === 'paused') {
      if (!armed.has(a.status)) { armed.add(a.status); changed = true; }
    } else if (phase === 'done' && armed.has(a.status)) {
      armed.delete(a.status); changed = true;
      say(`The ${a.name} is done.`);
    } else if (phase === 'idle' && armed.has(a.status)) {
      armed.delete(a.status); changed = true; // cancelled
    }
  });
  if (changed) saveArmed();
}

// Safari only lets a page talk after it has been touched once: unlock on the first tap.
function unlockSpeech() {
  if (!('speechSynthesis' in window)) return;
  const once = () => {
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    speechSynthesis.speak(u);
  };
  window.addEventListener('pointerdown', once, { once: true, capture: true });
}

/** Called for every state change: repaint if it is one of ours. */
export function appliancesStateChanged(id) {
  if (ctx && ctx.config.appliances?.some((a) => a.status === id)) watchFinished();
  if (!ctx || !tiles.size) return;
  const ours = ctx.config.appliances.some((a) => [a.status, a.remaining, a.finish, a.progress, a.total, a.elapsed, a.phase, a.problem, a.notice, a.power, a.remote, a.door, ...(a.counters || []).map((c) => c.entity)].includes(id));
  if (ours) tiles.forEach(paint);
}

export function initAppliances(context) {
  ctx = context;
  setInterval(() => { tiles.forEach(paint); watchFinished(); }, 30_000); // the minutes count down between updates
  unlockSpeech();
}
