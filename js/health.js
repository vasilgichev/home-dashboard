// Health face: a few Apple Health numbers that the Home Assistant app on an iPhone reports
// (Settings › Companion App › Labs › Apple Health). One card each: the latest value, plus a
// goal bar (steps) or a small chart of recent readings (weight, heart rate).

let ctx = null;
const cards = new Set();
const series = new Map(); // entity_id -> [{ t, v }] oldest first

const KIND = {
  steps: { icon: 'mdi-walk', color: '#30D158', unit: 'steps', decimals: 0 },
  weight: { icon: 'mdi-scale-bathroom', color: '#BF5AF2', unit: 'kg', decimals: 1, days: 30 },
  heart: { icon: 'mdi-heart-pulse', color: '#FF375F', unit: 'bpm', decimals: 0, days: 1 },
  other: { icon: 'mdi-heart-outline', color: '#64D2FF', unit: '', decimals: 1, days: 7 },
};
const kindOf = (m) => ({ ...KIND.other, ...KIND[m.kind], ...m });

const num = (e) => {
  const n = parseFloat(e?.state);
  return Number.isFinite(n) ? n : null;
};
const fmt = (n, decimals) => n.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

function ago(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 1) return 'Updated just now';
  if (min < 60) return `Updated ${min} min ago`;
  const d = new Date(t);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return `Updated at ${time}`;
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return `Updated yesterday at ${time}`;
  return `Updated ${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}`;
}

const metrics = () => (ctx?.config.health || []).filter((m) => ctx.state(m.entity));

export function healthEnabled() {
  return metrics().length > 0;
}

/** Fills the Health face's grid with one card per metric. */
export function healthCards(grid) {
  metrics().forEach((m) => {
    const k = kindOf(m);
    const el = document.createElement('div');
    el.className = `tile glass hl-card hl-${m.kind || 'other'}`;
    el.dataset.entity = m.entity;
    el.style.setProperty('--hl', k.color);
    el.innerHTML = `
      <div class="hl-head"><span class="hl-icon"><i class="mdi ${k.icon}"></i></span><span class="hl-name"></span></div>
      <div class="hl-value"><span class="hl-num">–</span><span class="hl-unit"></span></div>
      <div class="hl-extra"></div>
      <div class="hl-foot"></div>`;
    el.querySelector('.hl-name').textContent = m.name;
    grid.appendChild(el);
    cards.add(el);
    paint(el);
    if (k.days && !series.has(m.entity)) loadHistory(m);
  });
}

function paint(el) {
  const m = ctx.config.health.find((x) => x.entity === el.dataset.entity);
  if (!m) return;
  const k = kindOf(m);
  const e = ctx.state(m.entity);
  const v = num(e);
  el.classList.toggle('stale', v == null);
  el.querySelector('.hl-num').textContent = v == null ? '–' : fmt(v, k.decimals);
  el.querySelector('.hl-unit').textContent = e?.attributes.unit_of_measurement || k.unit;
  el.querySelector('.hl-foot').textContent = v == null ? 'No reading yet' : ago(e.last_updated || e.last_changed);

  const extra = el.querySelector('.hl-extra');
  if (m.kind === 'steps') {
    const goal = m.goal || 10000;
    const pct = v == null ? 0 : Math.min(1, v / goal);
    extra.innerHTML = `<div class="hl-bar"><div class="hl-fill"></div></div><div class="hl-note"></div>`;
    extra.querySelector('.hl-fill').style.width = `${(pct * 100).toFixed(1)}%`;
    extra.querySelector('.hl-note').textContent = v != null && v >= goal
      ? `Goal of ${fmt(goal, 0)} reached`
      : `${Math.round(pct * 100)}% of ${fmt(goal, 0)} · ${fmt(Math.max(0, goal - (v || 0)), 0)} to go`;
    return;
  }
  extra.innerHTML = chart(series.get(m.entity) || [], k);
}

/** A sparkline of recent readings and a one-line summary under it. */
function chart(points, k) {
  const span = k.days === 1 ? 'Today' : `${k.days} days`;
  if (points.length < 2) {
    return `<div class="hl-chart empty"></div><div class="hl-note">${span}: the chart fills in as readings come in</div>`;
  }
  const W = 300; const H = 70; const P = 5;
  const t0 = points[0].t; const t1 = points[points.length - 1].t;
  const vs = points.map((p) => p.v);
  let lo = Math.min(...vs); let hi = Math.max(...vs);
  if (hi - lo < 1e-6) { lo -= 1; hi += 1; }
  const x = (t) => P + ((t - t0) / Math.max(1, t1 - t0)) * (W - 2 * P);
  const y = (v) => P + (1 - (v - lo) / (hi - lo)) * (H - 2 * P);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const area = `${line}L${x(t1).toFixed(1)},${H}L${x(t0).toFixed(1)},${H}Z`;
  const last = points[points.length - 1];

  let note;
  if (k.kind === 'weight') {
    const diff = last.v - points[0].v;
    const sign = diff > 0.05 ? '+' : diff < -0.05 ? '−' : '±';
    note = `${span}: ${sign}${fmt(Math.abs(diff), 1)} ${k.unit}`;
  } else {
    note = `${span}: ${fmt(Math.min(...vs), k.decimals)}–${fmt(Math.max(...vs), k.decimals)} ${k.unit}`;
  }
  return `<div class="hl-plot"><svg class="hl-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <path class="hl-area" d="${area}"/><path class="hl-line" d="${line}" vector-effect="non-scaling-stroke"/>
    </svg>
    <div class="hl-dot" style="left:${((x(last.t) / W) * 100).toFixed(2)}%;top:${((y(last.v) / H) * 100).toFixed(2)}%"></div></div>
    <div class="hl-note">${note}</div>`;
}

async function loadHistory(m) {
  const k = kindOf(m);
  series.set(m.entity, series.get(m.entity) || []);
  const start = k.days === 1
    ? new Date(new Date().setHours(0, 0, 0, 0))
    : new Date(Date.now() - k.days * 86400000);
  try {
    const rows = await ctx.history([m.entity], start);
    const pts = (rows?.[m.entity] || [])
      .map((r) => ({ t: (r.lu ?? r.lc) * 1000, v: parseFloat(r.s) }))
      .filter((p) => Number.isFinite(p.v) && Number.isFinite(p.t));
    series.set(m.entity, pts);
  } catch (err) {
    console.warn('Health history failed', m.entity, err);
  }
  repaint(m.entity);
}

function repaint(id) {
  cards.forEach((el) => {
    if (!el.isConnected) cards.delete(el);
    else if (el.dataset.entity === id) paint(el);
  });
}

export function healthStateChanged(id) {
  const m = (ctx?.config.health || []).find((x) => x.entity === id);
  if (!m) return;
  const v = num(ctx.state(id));
  const pts = series.get(id);
  if (pts && v != null) {
    const k = kindOf(m);
    pts.push({ t: Date.now(), v });
    const from = k.days === 1 ? new Date().setHours(0, 0, 0, 0) : Date.now() - k.days * 86400000;
    while (pts.length && pts[0].t < from) pts.shift();
  }
  repaint(id);
}

export function initHealth(context) {
  ctx = context;
  setInterval(() => cards.forEach((el) => (el.isConnected ? paint(el) : cards.delete(el))), 60_000); // "x min ago"
  // Reload the charts now and then (and so "Today" starts again after midnight).
  setInterval(() => metrics().forEach((m) => kindOf(m).days && loadHistory(m)), 30 * 60_000);
}
