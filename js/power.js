// Power cuts: Home Assistant itself stays up (the Pi has its own supply), but the mains-powered
// devices around the house drop off together. When enough of them are unavailable at once the
// power is out: a red bar at the top of every page says so, and afterwards an amber one says when
// it was out and for how long (until it's dismissed, or for two days).

let ctx = null;
let bar = null;
let past = null;      // { from, to } in ms: the latest cut that has ended
let scanTimer = null;
let wasOut = false;
const SEEN_KEY = 'hd.power.dismissed';
const LOOK_BACK_MS = 48 * 3600000;
const MIN_CUT_MS = 3 * 60000;   // shorter than this is a network blip, not a power cut
const LEAD_MS = 10 * 60000;     // devices that dropped this long before the rest belong to the same cut

const watch = () => ctx?.config.power?.watch || [];
const minOut = () => ctx?.config.power?.minOut || Math.max(2, Math.ceil(watch().length / 2));
const isOut = (s) => s === 'unavailable';

/** The power is out now: when it went (ms), else null. */
function outNow() {
  const down = watch().map(ctx.state).filter((e) => e && isOut(e.state));
  if (down.length < minOut()) return null;
  const times = down.map((e) => Date.parse(e.last_changed)).sort((a, b) => a - b);
  const reached = times[minOut() - 1];
  return times.find((t) => t >= reached - LEAD_MS);
}

/** Cuts in the recorded history: [{ from, to }] (to null while still out). */
function cutsIn(rows) {
  const events = [];
  for (const id of watch()) {
    for (const r of rows?.[id] || []) {
      const t = (r.lu ?? r.lc) * 1000;
      if (Number.isFinite(t)) events.push({ id, t, out: isOut(r.s) });
    }
  }
  events.sort((a, b) => a.t - b.t);
  const downSince = new Map();
  const cuts = [];
  let cur = null;
  for (const ev of events) {
    if (ev.out) { if (!downSince.has(ev.id)) downSince.set(ev.id, ev.t); } else downSince.delete(ev.id);
    const n = downSince.size;
    if (!cur && n >= minOut()) {
      const starts = [...downSince.values()];
      cur = { from: Math.min(...starts.filter((t) => t >= ev.t - LEAD_MS)), to: null };
    } else if (cur && n < minOut()) {
      cur.to = ev.t;
      if (cur.to - cur.from >= MIN_CUT_MS) cuts.push(cur);
      cur = null;
    }
  }
  if (cur) cuts.push(cur);
  return cuts;
}

async function scan() {
  if (!watch().length || !ctx.history) return;
  try {
    const rows = await ctx.history(watch(), new Date(Date.now() - LOOK_BACK_MS));
    const ended = cutsIn(rows).filter((c) => c.to);
    past = ended[ended.length - 1] || null;
  } catch (err) {
    console.warn('Power history failed', err);
  }
  paint();
}

const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
function when(t) {
  const d = new Date(t);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86400000);
  const day = days === 0 ? '' : days === 1 ? 'yesterday ' : `${d.toLocaleDateString([], { weekday: 'long' })} `;
  return `${day}${clock(t)}`;
}
function length(ms) {
  const m = Math.max(1, Math.round(ms / 60000));
  const h = Math.floor(m / 60);
  return h ? `${h} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
}

function paint() {
  if (!bar) return;
  const from = outNow();
  const note = ctx.config.power?.note;
  let title = '';
  let sub = '';
  let kind = '';
  if (from) {
    kind = 'now';
    title = `Power cut since ${when(from)} (${length(Date.now() - from)})`;
    sub = 'Lights, heating and speakers are offline';
  } else if (past && Date.now() - past.to < LOOK_BACK_MS && localStorage.getItem(SEEN_KEY) !== String(past.from)) {
    kind = 'was';
    const sameDay = new Date(past.from).toDateString() === new Date(past.to).toDateString();
    title = `Power was out ${when(past.from)} – ${sameDay ? clock(past.to) : when(past.to)} (${length(past.to - past.from)})`;
    sub = note || '';
  }
  bar.hidden = !kind;
  bar.dataset.kind = kind;
  bar.querySelector('.pw-title').textContent = title;
  bar.querySelector('.pw-sub').textContent = sub;
  bar.querySelector('.pw-close').hidden = kind !== 'was';
}

/** A watched device changed: the power may have gone, or come back. */
export function powerStateChanged(id) {
  if (!ctx || !watch().includes(id)) return;
  const out = !!outNow();
  if (wasOut && !out) {
    // Back on: read the cut from the history once it's recorded.
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scan, 30000);
  }
  wasOut = out;
  paint();
}

/** States are loaded (again): check now and the last two days. */
export function powerLoaded() {
  if (!ctx || !watch().length) return;
  wasOut = !!outNow();
  paint();
  scan();
}

export function initPower(context) {
  ctx = context;
  if (!watch().length) return;
  bar = document.createElement('div');
  bar.className = 'power-bar';
  bar.hidden = true;
  bar.setAttribute('role', 'status');
  bar.innerHTML = '<i class="mdi mdi-flash-off"></i><div class="pw-text"><b class="pw-title"></b><span class="pw-sub"></span></div><button class="pw-close" aria-label="Dismiss"><i class="mdi mdi-close"></i></button>';
  bar.querySelector('.pw-close').addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (past) localStorage.setItem(SEEN_KEY, String(past.from));
    paint();
  });
  document.body.appendChild(bar);
  setInterval(paint, 60000); // "since 10:01 (2 h 5 min)" keeps counting
}
