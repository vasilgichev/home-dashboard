// Weather tile on the home face: now, the next hours and the next days, from Open-Meteo
// (free, no account). The iPad asks it directly for the home's location as Home Assistant
// knows it (rounded to about a kilometre). The temperature now comes from the garden
// station when there is one, so it matches the heating header.

let ctx = null;
const tiles = new Set();
const CACHE_KEY = 'hd.weather';
const REFRESH_MS = 30 * 60000;
let data = null; // Open-Meteo's answer
let loadedAt = 0;
let loading = null;
let failed = false;

try {
  const c = JSON.parse(localStorage.getItem(CACHE_KEY));
  if (c?.data) { data = c.data; loadedAt = c.at || 0; }
} catch { /* ignore */ }

// WMO weather codes -> [day icon, night icon, words]
const CODES = {
  0: ['weather-sunny', 'weather-night', 'Clear'],
  1: ['weather-sunny', 'weather-night', 'Mostly clear'],
  2: ['weather-partly-cloudy', 'weather-night-partly-cloudy', 'Partly cloudy'],
  3: ['weather-cloudy', 'weather-cloudy', 'Cloudy'],
  45: ['weather-fog', 'weather-fog', 'Fog'],
  48: ['weather-fog', 'weather-fog', 'Freezing fog'],
  51: ['weather-rainy', 'weather-rainy', 'Light drizzle'],
  53: ['weather-rainy', 'weather-rainy', 'Drizzle'],
  55: ['weather-rainy', 'weather-rainy', 'Heavy drizzle'],
  56: ['weather-snowy-rainy', 'weather-snowy-rainy', 'Freezing drizzle'],
  57: ['weather-snowy-rainy', 'weather-snowy-rainy', 'Freezing drizzle'],
  61: ['weather-rainy', 'weather-rainy', 'Light rain'],
  63: ['weather-pouring', 'weather-pouring', 'Rain'],
  65: ['weather-pouring', 'weather-pouring', 'Heavy rain'],
  66: ['weather-snowy-rainy', 'weather-snowy-rainy', 'Freezing rain'],
  67: ['weather-snowy-rainy', 'weather-snowy-rainy', 'Freezing rain'],
  71: ['weather-snowy', 'weather-snowy', 'Light snow'],
  73: ['weather-snowy', 'weather-snowy', 'Snow'],
  75: ['weather-snowy-heavy', 'weather-snowy-heavy', 'Heavy snow'],
  77: ['weather-snowy', 'weather-snowy', 'Snow grains'],
  80: ['weather-partly-rainy', 'weather-rainy', 'Showers'],
  81: ['weather-rainy', 'weather-rainy', 'Showers'],
  82: ['weather-pouring', 'weather-pouring', 'Heavy showers'],
  85: ['weather-partly-snowy', 'weather-snowy', 'Snow showers'],
  86: ['weather-snowy-heavy', 'weather-snowy-heavy', 'Snow showers'],
  95: ['weather-lightning-rainy', 'weather-lightning-rainy', 'Thunderstorm'],
  96: ['weather-hail', 'weather-hail', 'Thunderstorm, hail'],
  99: ['weather-hail', 'weather-hail', 'Thunderstorm, hail'],
};
const code = (c, day = true) => {
  const k = CODES[c] || CODES[3];
  return { icon: day ? k[0] : k[1], words: k[2] };
};

export function weatherEnabled() { return !!ctx && ctx.config.forecast !== false; }

/** The home's location: Home Assistant's, rounded; the demo uses Oslo. */
async function location() {
  const f = ctx.config.forecast;
  if (f && typeof f === 'object' && f.latitude != null) return f;
  const c = await ctx.haConfig();
  if (c?.latitude == null) return { latitude: 59.91, longitude: 10.75 };
  return { latitude: c.latitude, longitude: c.longitude };
}

async function load() {
  if (loading) return loading;
  loading = (async () => {
    try {
      const { latitude, longitude } = await location();
      const q = new URLSearchParams({
        latitude: Number(latitude).toFixed(2),
        longitude: Number(longitude).toFixed(2),
        current: 'temperature_2m,weather_code,is_day',
        hourly: 'temperature_2m,weather_code,precipitation_probability,is_day',
        daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
        timezone: 'auto',
        forecast_days: '7',
      });
      const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`);
      if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
      data = await res.json();
      loadedAt = Date.now();
      failed = false;
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ data, at: loadedAt })); } catch { /* ignore */ }
    } catch (err) {
      failed = true;
      ctx.report?.(`weather: ${err.message || err}`);
    } finally {
      loading = null;
      tiles.forEach(paint);
    }
  })();
  return loading;
}

/** A two-row tile when the page has room for it, else one row (no days). */
export function weatherTile({ tall = false } = {}) {
  const el = document.createElement('div');
  el.className = `tile wx-tile${tall ? ' tall' : ''}`;
  el.innerHTML = `
    <div class="wx-now">
      <div class="wx-place">Outside</div>
      <div class="wx-temp"></div>
      <div class="wx-cond"><i class="mdi"></i><span></span></div>
      <div class="wx-hilo"></div>
    </div>
    <div class="wx-side">
      <div class="wx-hours"></div>
      <div class="wx-days"></div>
    </div>`;
  // Six tiles wide, or the whole row when there are fewer columns (portrait).
  const cols = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--cols'), 10) || 6;
  el.style.gridColumn = `span ${Math.min(6, cols)}`;
  if (tall) el.style.gridRow = 'span 2';
  tiles.add(el);
  paint(el);
  if (!data || Date.now() - loadedAt > REFRESH_MS) load();
  return el;
}

const round = (t) => (t == null || Number.isNaN(Number(t)) ? '–' : `${Math.round(t)}°`);
const hourLabel = (d) => d.toLocaleTimeString([], { hour: 'numeric' }).replace(/\s?[AP]M$/i, (m) => m.trim().toLowerCase());

/** Open-Meteo gives local times without a zone ("2026-12-09T14:00"): read them as the home's time. */
const at = (s) => new Date(s);

/** The sky behind the tile: by the weather now and day or night. */
function sky(wmo, day) {
  if (wmo >= 95) return 'storm';
  if ((wmo >= 71 && wmo <= 77) || wmo === 85 || wmo === 86) return day ? 'snow' : 'night-snow';
  if (wmo >= 51) return day ? 'rain' : 'night-rain';
  if (wmo === 45 || wmo === 48) return day ? 'fog' : 'night-cloud';
  if (wmo === 3) return day ? 'cloud' : 'night-cloud';
  return day ? 'clear' : 'night';
}

/** Icon colour: sun yellow, moon pale, rain blue, storm yellow, clouds and snow white. */
function tone(wmo, day) {
  if (wmo >= 95) return 'storm';
  if ((wmo >= 51 && wmo <= 67) || (wmo >= 80 && wmo <= 82)) return 'rain';
  if (wmo <= 2) return day ? 'sun' : 'moon';
  return 'cloud';
}

/** Colour of a temperature, cold blue through green to warm orange. */
function tempColor(t) {
  const stops = [[-15, [94, 92, 230]], [-5, [90, 200, 250]], [5, [100, 210, 255]], [12, [48, 209, 88]], [20, [255, 214, 10]], [28, [255, 159, 10]], [35, [255, 69, 58]]];
  if (t <= stops[0][0]) return `rgb(${stops[0][1]})`;
  for (let i = 1; i < stops.length; i++) {
    const [t1, c1] = stops[i];
    const [t0, c0] = stops[i - 1];
    if (t <= t1) {
      const f = (t - t0) / (t1 - t0);
      return `rgb(${c0.map((v, j) => Math.round(v + (c1[j] - v) * f)).join(',')})`;
    }
  }
  return `rgb(${stops[stops.length - 1][1]})`;
}

function paint(el) {
  if (!el.isConnected && el.dataset.painted) { tiles.delete(el); return; }
  el.dataset.painted = '1';
  const cond = el.querySelector('.wx-cond');
  if (!data) {
    el.dataset.sky = 'cloud';
    el.querySelector('.wx-temp').textContent = '';
    cond.querySelector('i').className = 'mdi';
    cond.querySelector('span').textContent = failed ? 'No forecast right now' : 'Loading forecast…';
    el.querySelector('.wx-hilo').textContent = '';
    return;
  }
  const c = data.current || {};
  const day = c.is_day !== 0;
  const cur = code(c.weather_code, day);
  const station = ctx.config.weatherStation?.temperature && parseFloat(ctx.state(ctx.config.weatherStation.temperature)?.state);
  el.dataset.sky = sky(c.weather_code, day);
  el.querySelector('.wx-temp').textContent = round(Number.isFinite(station) ? station : c.temperature_2m);
  cond.querySelector('i').className = `mdi mdi-${cur.icon} wx-${tone(c.weather_code, day)}`;
  cond.querySelector('span').textContent = cur.words;
  const d = data.daily || {};
  el.querySelector('.wx-hilo').textContent = d.temperature_2m_max ? `H:${round(d.temperature_2m_max[0])}  L:${round(d.temperature_2m_min[0])}` : '';
  el.title = 'Forecast: Open-Meteo';

  // The next hours: from the coming hour on.
  const hr = data.hourly || {};
  const t0 = Date.now() - 30 * 60000;
  const hours = (hr.time || []).map((t, i) => ({ t: at(t), i })).filter((x) => x.t.getTime() >= t0).slice(0, 12);
  el.querySelector('.wx-hours').replaceChildren(...hours.map(({ t, i }, n) => {
    const isDay = hr.is_day[i] !== 0;
    const k = code(hr.weather_code[i], isDay);
    const rain = hr.precipitation_probability?.[i];
    const cell = document.createElement('div');
    cell.className = `wx-h${n === 0 ? ' now' : ''}`;
    cell.innerHTML = '<span class="wx-when"></span><i class="mdi"></i><small></small><b></b>';
    cell.querySelector('.wx-when').textContent = n === 0 ? 'Now' : hourLabel(t);
    cell.querySelector('i').className = `mdi mdi-${k.icon} wx-${tone(hr.weather_code[i], isDay)}`;
    cell.querySelector('small').textContent = rain >= 20 ? `${rain}%` : '';
    cell.querySelector('b').textContent = round(hr.temperature_2m[i]);
    cell.title = k.words;
    return cell;
  }));

  // The next days, each with its low-to-high bar on the week's scale (as on the iPhone).
  const days = (d.time || []).slice(0, 7);
  const lo = Math.min(...days.map((_, i) => d.temperature_2m_min[i]));
  const hi = Math.max(...days.map((_, i) => d.temperature_2m_max[i]));
  const span = Math.max(1, hi - lo);
  el.querySelector('.wx-days').replaceChildren(...days.map((t, i) => {
    const k = code(d.weather_code[i]);
    const rain = d.precipitation_probability_max?.[i];
    const min = d.temperature_2m_min[i];
    const max = d.temperature_2m_max[i];
    const cell = document.createElement('div');
    cell.className = 'wx-d';
    cell.innerHTML = '<span class="wx-when"></span><i class="mdi"></i><small></small><span class="wx-lo"></span><span class="wx-bar"><span></span></span><b></b>';
    cell.querySelector('.wx-when').textContent = i === 0 ? 'Today' : at(`${t}T12:00`).toLocaleDateString([], { weekday: 'short' });
    cell.querySelector('i').className = `mdi mdi-${k.icon} wx-${tone(d.weather_code[i], true)}`;
    cell.querySelector('small').textContent = rain >= 20 ? `${rain}%` : '';
    cell.querySelector('.wx-lo').textContent = round(min);
    cell.querySelector('b').textContent = round(max);
    const fill = cell.querySelector('.wx-bar span');
    fill.style.left = `${((min - lo) / span) * 100}%`;
    fill.style.right = `${((hi - max) / span) * 100}%`;
    fill.style.background = `linear-gradient(90deg, ${tempColor(min)}, ${tempColor(max)})`;
    cell.title = k.words;
    return cell;
  }));
}

/** The garden station changed: its temperature is the "now". */
export function weatherStateChanged(id) {
  if (!ctx || !tiles.size || id !== ctx.config.weatherStation?.temperature) return;
  tiles.forEach(paint);
}

export function initWeather(context) {
  ctx = context;
  // Hourly entries move on, and the forecast is fetched again every half hour.
  setInterval(() => {
    if (!tiles.size) return;
    if (Date.now() - loadedAt > REFRESH_MS) load();
    else tiles.forEach(paint);
  }, 5 * 60000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && tiles.size && Date.now() - loadedAt > REFRESH_MS) load();
  });
}
