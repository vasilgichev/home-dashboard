// Turns raw Home Assistant states into what an Apple Home–style tile needs:
// icon, colour, status line, whether it is "on", and what a tap does.

export const domainOf = (entityId) => entityId.split('.')[0];

const SENSOR_TILE_CLASSES = new Set([
  'door', 'window', 'garage_door', 'opening', 'motion', 'occupancy', 'presence',
  'moisture', 'smoke', 'carbon_monoxide', 'gas',
]);

export const TILE_DOMAINS = new Set([
  'light', 'switch', 'input_boolean', 'fan', 'cover', 'lock', 'climate',
  'media_player', 'binary_sensor', 'valve', 'vacuum', 'humidifier',
  'alarm_control_panel', 'water_heater',
]);

export const COLORS = {
  light: '#FFB800',
  power: '#30D158',
  fan: '#0A84FF',
  cover: '#5E5CE6',
  lockOpen: '#FF9F0A',
  lock: '#30B0C7',
  heat: '#FF8A00',
  cool: '#0A84FF',
  auto: '#30D158',
  dry: '#FFCC00',
  media: '#FF375F',
  alert: '#FF9F0A',
  water: '#32ADE6',
  neutral: '#8E8E93',
};

/** Should this entity be shown as an accessory tile? */
export function isTileEntity(e) {
  const domain = domainOf(e.entity_id);
  if (!TILE_DOMAINS.has(domain)) return false;
  if (domain === 'binary_sensor') return SENSOR_TILE_CLASSES.has(e.attributes.device_class);
  return true;
}

export function isOn(e) {
  if (!e) return false;
  const s = e.state;
  switch (domainOf(e.entity_id)) {
    case 'cover': return s === 'open' || s === 'opening' || s === 'closing';
    case 'lock': return s === 'unlocked' || s === 'open' || s === 'jammed' || s === 'unlocking' || s === 'opening';
    case 'climate': return s !== 'off' && s !== 'unavailable';
    case 'water_heater': return s !== 'off' && s !== 'unavailable';
    case 'media_player': return s === 'playing' || s === 'on' || s === 'paused' || s === 'buffering';
    case 'valve': return s === 'open' || s === 'opening';
    case 'vacuum': return s === 'cleaning' || s === 'returning';
    case 'alarm_control_panel': return s.startsWith('armed') || s === 'triggered';
    default: return s === 'on';
  }
}

export function isUnavailable(e) {
  return !e || e.state === 'unavailable' || e.state === 'unknown' && domainOf(e.entity_id) !== 'scene';
}

const mdi = (name) => `mdi-${name}`;

export function iconFor(e) {
  const a = e.attributes || {};
  // Only plain icon names: the result goes into HTML, so never trust the attribute as-is.
  if (a.icon && a.icon.startsWith('mdi:') && /^[a-z0-9-]+$/.test(a.icon.slice(4))) return mdi(a.icon.slice(4));
  const on = isOn(e);
  const dc = a.device_class;
  switch (domainOf(e.entity_id)) {
    case 'light': return on ? mdi('lightbulb') : mdi('lightbulb-outline');
    case 'switch':
      if (dc === 'outlet') return on ? mdi('power-plug') : mdi('power-plug-off-outline');
      return on ? mdi('toggle-switch-variant') : mdi('toggle-switch-variant-off');
    case 'input_boolean': return on ? mdi('toggle-switch') : mdi('toggle-switch-off-outline');
    case 'fan': return on ? mdi('fan') : mdi('fan-off');
    case 'cover':
      if (dc === 'garage') return on ? mdi('garage-open') : mdi('garage');
      if (dc === 'gate') return on ? mdi('gate-open') : mdi('gate');
      if (dc === 'door') return on ? mdi('door-open') : mdi('door-closed');
      if (dc === 'curtain') return on ? mdi('curtains') : mdi('curtains-closed');
      if (dc === 'blind' || dc === 'shade') return on ? mdi('blinds-open') : mdi('blinds');
      return on ? mdi('window-shutter-open') : mdi('window-shutter');
    case 'lock':
      if (e.state === 'jammed') return mdi('lock-alert');
      return on ? mdi('lock-open-variant') : mdi('lock');
    case 'climate': return mdi('thermostat');
    case 'water_heater': return mdi('water-boiler');
    case 'humidifier': return on ? mdi('air-humidifier') : mdi('air-humidifier-off');
    case 'media_player':
      if (dc === 'tv') return mdi('television');
      if (dc === 'speaker') return mdi('speaker');
      if (dc === 'receiver') return mdi('audio-video');
      return mdi('cast');
    case 'binary_sensor':
      switch (dc) {
        case 'door': return on ? mdi('door-open') : mdi('door-closed');
        case 'window': return on ? mdi('window-open-variant') : mdi('window-closed-variant');
        case 'garage_door': return on ? mdi('garage-open') : mdi('garage');
        case 'opening': return on ? mdi('square-outline') : mdi('square');
        case 'motion': return on ? mdi('motion-sensor') : mdi('motion-sensor-off');
        case 'occupancy':
        case 'presence': return on ? mdi('home-account') : mdi('home-outline');
        case 'moisture': return on ? mdi('water-alert') : mdi('water-check');
        case 'smoke': return on ? mdi('smoke-detector-alert') : mdi('smoke-detector');
        case 'carbon_monoxide':
        case 'gas': return on ? mdi('alert') : mdi('check-circle-outline');
        default: return mdi('radiobox-marked');
      }
    case 'valve': return on ? mdi('valve-open') : mdi('valve-closed');
    case 'vacuum': return mdi('robot-vacuum');
    case 'alarm_control_panel': return on ? mdi('shield-lock') : mdi('shield-off-outline');
    case 'scene': return mdi('palette-outline');
    case 'script': return mdi('script-text-play-outline');
    case 'camera': return mdi('cctv');
    case 'sensor':
      if (dc === 'temperature') return mdi('thermometer');
      if (dc === 'humidity') return mdi('water-percent');
      if (dc === 'battery') return mdi('battery');
      if (dc === 'power' || dc === 'energy') return mdi('lightning-bolt');
      return mdi('gauge');
    default: return mdi('help-circle-outline');
  }
}

export function brightnessPct(e) {
  if (!e || e.state !== 'on') return 0;
  const b = e.attributes.brightness;
  return b == null ? 100 : Math.max(1, Math.round((b / 255) * 100));
}

export function supportsBrightness(e) {
  const modes = e.attributes.supported_color_modes || [];
  if (modes.length) return modes.some((m) => m !== 'onoff');
  return e.attributes.brightness != null;
}

export function supportsColor(e) {
  const modes = e.attributes.supported_color_modes || [];
  return modes.some((m) => ['hs', 'rgb', 'rgbw', 'rgbww', 'xy'].includes(m));
}

export function supportsColorTemp(e) {
  return (e.attributes.supported_color_modes || []).includes('color_temp');
}

export function coverSupportsPosition(e) {
  return ((e.attributes.supported_features || 0) & 4) === 4 || e.attributes.current_position != null;
}

export function fanSupportsSpeed(e) {
  return ((e.attributes.supported_features || 0) & 1) === 1 || e.attributes.percentage != null;
}

const fmtTemp = (t) => (t == null || t === '' ? '–' : `${Math.round(Number(t) * 10) / 10}°`.replace('.0°', '°'));
export const formatTemp = fmtTemp;

const HVAC_LABELS = {
  off: 'Off', heat: 'Heat', cool: 'Cool', heat_cool: 'Auto', auto: 'Auto', dry: 'Dry', fan_only: 'Fan',
};
export const hvacLabel = (m) => HVAC_LABELS[m] || titleCase(m);

export function hvacColor(mode, action) {
  if (action === 'heating' || mode === 'heat') return COLORS.heat;
  if (action === 'cooling' || mode === 'cool') return COLORS.cool;
  if (mode === 'dry') return COLORS.dry;
  if (mode === 'off') return COLORS.neutral;
  return COLORS.auto;
}

export function titleCase(s) {
  return String(s || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function stateText(e) {
  if (!e) return 'Not Found';
  if (e.state === 'unavailable') return 'No Response';
  const a = e.attributes || {};
  const s = e.state;
  const on = isOn(e);
  switch (domainOf(e.entity_id)) {
    case 'light': return on ? (supportsBrightness(e) ? `${brightnessPct(e)}%` : 'On') : 'Off';
    case 'fan': return on ? (a.percentage ? `${a.percentage}%` : 'On') : 'Off';
    case 'cover':
      if (s === 'opening') return 'Opening…';
      if (s === 'closing') return 'Closing…';
      if (s === 'open') return a.current_position != null && a.current_position < 100 ? `${a.current_position}% Open` : 'Open';
      return 'Closed';
    case 'lock':
      return { locked: 'Locked', unlocked: 'Unlocked', locking: 'Locking…', unlocking: 'Unlocking…', jammed: 'Jammed', open: 'Open', opening: 'Opening…' }[s] || titleCase(s);
    case 'climate': {
      if (s === 'off') return 'Off';
      const target = a.temperature != null && !a.mixed ? fmtTemp(a.temperature)
        : a.target_temp_low != null ? `${fmtTemp(a.target_temp_low)}–${fmtTemp(a.target_temp_high)}` : '';
      if (hvacAction(e) === 'heating') return `Heating to ${target}`;
      if (hvacAction(e) === 'cooling') return `Cooling to ${target}`;
      return `${hvacLabel(s)} ${target}`.trim();
    }
    case 'water_heater': return s === 'off' ? 'Off' : `${titleCase(s)} ${fmtTemp(a.temperature)}`;
    case 'media_player':
      if (s === 'playing') return a.media_title || 'Playing';
      if (s === 'paused') return a.media_title ? `Paused · ${a.media_title}` : 'Paused';
      if (s === 'off' || s === 'standby') return 'Off';
      if (s === 'idle') return 'Idle';
      return 'On';
    case 'binary_sensor':
      switch (a.device_class) {
        case 'motion': return on ? 'Detected' : 'Clear';
        case 'occupancy':
        case 'presence': return on ? 'Detected' : 'Not Detected';
        case 'moisture': return on ? 'Leak Detected' : 'No Leak';
        case 'smoke': return on ? 'Smoke Detected' : 'Clear';
        case 'carbon_monoxide': return on ? 'CO Detected' : 'Clear';
        case 'gas': return on ? 'Gas Detected' : 'Clear';
        default: return on ? 'Open' : 'Closed';
      }
    case 'valve': return { open: 'Open', closed: 'Closed', opening: 'Opening…', closing: 'Closing…' }[s] || titleCase(s);
    case 'alarm_control_panel': return titleCase(s.replace('armed_', 'armed '));
    case 'sensor': return `${s}${a.unit_of_measurement ? (a.unit_of_measurement.startsWith('°') ? a.unit_of_measurement : ` ${a.unit_of_measurement}`) : ''}`;
    case 'scene':
    case 'script': return '';
    default: return on ? 'On' : titleCase(s);
  }
}

/**
 * What a thermostat is doing: 'heating', 'cooling' or whatever it reports.
 * Many don't report it, or say "idle" while heating, so like Apple Home: on heat and
 * clearly below the target counts as heating.
 */
const HEAT_MARGIN = 0.3;
export function hvacAction(e) {
  const a = e.attributes || {};
  if (a.grouped || a.hvac_action === 'heating' || a.hvac_action === 'cooling') return a.hvac_action;
  if (e.state !== 'heat' && e.state !== 'cool') return a.hvac_action;
  if (a.temperature == null || a.current_temperature == null) return a.hvac_action;
  const below = Math.round((a.temperature - a.current_temperature) * 100) / 100;
  if (e.state === 'heat' && below >= HEAT_MARGIN) return 'heating';
  if (e.state === 'cool' && below <= -HEAT_MARGIN) return 'cooling';
  return a.hvac_action;
}

export function accentColor(e) {
  const a = e.attributes || {};
  switch (domainOf(e.entity_id)) {
    case 'light':
      if (a.rgb_color && a.color_mode && a.color_mode !== 'color_temp') return `rgb(${a.rgb_color.join(',')})`;
      return COLORS.light;
    case 'switch':
    case 'input_boolean': return COLORS.power;
    case 'fan': return COLORS.fan;
    case 'cover': return COLORS.cover;
    case 'lock': return isOn(e) ? COLORS.lockOpen : COLORS.lock;
    case 'climate': return hvacColor(e.state, hvacAction(e));
    case 'water_heater': return COLORS.heat;
    case 'media_player': return COLORS.media;
    case 'binary_sensor': return COLORS.alert;
    case 'valve':
    case 'humidifier': return COLORS.water;
    default: return COLORS.light;
  }
}

/** Service call made by a quick tap, or null when a tap should open the controls instead. */
export function tapAction(e) {
  if (!e || e.state === 'unavailable') return null;
  const id = e.entity_id;
  const domain = domainOf(id);
  switch (domain) {
    case 'light':
    case 'switch':
    case 'input_boolean':
    case 'fan':
    case 'humidifier':
      return { domain, service: 'toggle', data: { entity_id: id } };
    case 'cover':
      return { domain, service: isOn(e) ? 'close_cover' : 'open_cover', data: { entity_id: id } };
    case 'valve':
      return { domain, service: isOn(e) ? 'close_valve' : 'open_valve', data: { entity_id: id } };
    case 'media_player':
      if (e.state === 'playing' || e.state === 'paused') return { domain, service: 'media_play_pause', data: { entity_id: id } };
      return { domain, service: 'toggle', data: { entity_id: id } };
    case 'scene':
    case 'script':
      return { domain, service: 'turn_on', data: { entity_id: id } };
    default:
      return null; // locks, thermostats, sensors: open controls
  }
}

/** Does this entity have a full-screen control view? */
export function hasControls(e) {
  switch (domainOf(e.entity_id)) {
    case 'light': return supportsBrightness(e) || supportsColor(e);
    case 'fan': return fanSupportsSpeed(e);
    case 'cover':
    case 'lock':
    case 'climate':
    case 'media_player':
    case 'camera':
    case 'binary_sensor':
    case 'sensor':
      return true;
    default: return false;
  }
}

/** Apple Home's category buttons at the top of the screen. */
export const CATEGORIES = [
  { id: 'climate', label: 'Climate', icon: 'mdi-thermometer', color: '#32ADE6' },
  { id: 'lights', label: 'Lights', icon: 'mdi-lightbulb', color: COLORS.light },
  { id: 'security', label: 'Security', icon: 'mdi-lock', color: '#30B0C7' },
  { id: 'media', label: 'Speakers & TVs', icon: 'mdi-television-speaker', color: COLORS.media },
  { id: 'water', label: 'Water', icon: 'mdi-water', color: COLORS.water },
];

export function categoryOf(e) {
  const dc = e.attributes.device_class;
  switch (domainOf(e.entity_id)) {
    case 'light': return 'lights';
    case 'climate':
    case 'fan':
    case 'humidifier':
    case 'water_heater': return 'climate';
    case 'sensor': return dc === 'temperature' || dc === 'humidity' ? 'climate' : null;
    case 'lock':
    case 'alarm_control_panel':
    case 'camera': return 'security';
    case 'cover': return dc === 'garage' || dc === 'gate' || dc === 'door' ? 'security' : null;
    case 'binary_sensor':
      if (dc === 'moisture') return 'water';
      if (['door', 'window', 'garage_door', 'opening', 'motion', 'occupancy', 'presence', 'smoke', 'carbon_monoxide', 'gas'].includes(dc)) return 'security';
      return null;
    case 'media_player': return 'media';
    case 'valve': return 'water';
    default: return null;
  }
}

/** One-line summary under each category button, e.g. "3 On" or "19–22°". */
export function categorySummary(id, entities) {
  const live = entities.filter((e) => e.state !== 'unavailable');
  switch (id) {
    case 'lights': {
      const n = live.filter((e) => domainOf(e.entity_id) === 'light' && isOn(e)).length;
      return { text: n ? `${n} On` : 'All Off', active: n > 0 };
    }
    case 'climate': {
      const temps = live
        .map((e) => domainOf(e.entity_id) === 'climate' ? e.attributes.current_temperature
          : e.attributes.device_class === 'temperature' ? parseFloat(e.state) : null)
        .filter((t) => t != null && !Number.isNaN(Number(t)))
        .map(Number);
      if (!temps.length) return { text: '', active: false };
      const lo = Math.round(Math.min(...temps));
      const hi = Math.round(Math.max(...temps));
      return { text: lo === hi ? `${lo}°` : `${lo}–${hi}°`, active: false };
    }
    case 'security': {
      const unlocked = live.filter((e) => domainOf(e.entity_id) === 'lock' && isOn(e)).length;
      const open = live.filter((e) => (domainOf(e.entity_id) === 'binary_sensor' && ['door', 'window', 'garage_door', 'opening'].includes(e.attributes.device_class) && isOn(e))
        || (domainOf(e.entity_id) === 'cover' && isOn(e))).length;
      const alarm = live.find((e) => domainOf(e.entity_id) === 'binary_sensor' && ['smoke', 'carbon_monoxide', 'gas'].includes(e.attributes.device_class) && isOn(e));
      if (alarm) return { text: stateText(alarm), active: true, alert: true };
      if (unlocked) return { text: `${unlocked} Unlocked`, active: true, alert: true };
      if (open) return { text: `${open} Open`, active: true, alert: true };
      const locks = live.some((e) => domainOf(e.entity_id) === 'lock');
      return { text: locks ? 'Locked' : 'Closed', active: false };
    }
    case 'media': {
      const n = live.filter((e) => e.state === 'playing').length;
      const onCount = live.filter((e) => isOn(e)).length;
      return { text: n ? `${n} Playing` : onCount ? `${onCount} On` : 'Off', active: n > 0 || onCount > 0 };
    }
    case 'water': {
      const leak = live.some((e) => e.attributes.device_class === 'moisture' && isOn(e));
      if (leak) return { text: 'Leak Detected', active: true, alert: true };
      const open = live.filter((e) => domainOf(e.entity_id) === 'valve' && isOn(e)).length;
      return { text: open ? `${open} On` : 'No Leaks', active: open > 0 };
    }
    default: return { text: '', active: false };
  }
}

/** Remove the room name from the front of an entity's name: "Kitchen Pendants" -> "Pendants". */
export function shortName(e, areaName) {
  let name = String(e.attributes.friendly_name || e.entity_id.split('.')[1].replace(/_/g, ' ')).trim();
  if (areaName) {
    // Drop the room name wherever it appears: "Radiator Thermostat Kitchen" -> "Radiator Thermostat".
    const escaped = areaName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const stripped = name
      .replace(new RegExp(`(^|[\\s\\-–:·(])${escaped}(?=$|[\\s\\-–:·)])`, 'i'), '$1')
      .replace(/\(\s*\)/g, '')
      .replace(/^[\s\-–:·]+|[\s\-–:·]+$/g, '')
      .replace(/\s{2,}/g, ' ');
    if (stripped) name = stripped;
  }
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** Entity kept in HA's registry but no longer provided by any integration (a leftover). */
export function isOrphaned(e) {
  return e.state === 'unavailable' && e.attributes && e.attributes.restored === true;
}

/**
 * A CSS url("…") for any URL, safely quoted. An attribute can carry quotes or
 * backslashes (an integration could set any entity_picture), so they are escaped
 * and raw line breaks are dropped: nothing in a URL can end the string early.
 */
export function cssUrl(u) {
  const s = String(u)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/[\r\n\f]/g, '');
  return `url("${s}")`;
}
