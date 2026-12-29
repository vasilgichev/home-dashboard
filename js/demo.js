// A fake Home Assistant so the dashboard can be previewed without a server.
// Open index.html?demo to use it.

const AREAS = [
  { area_id: 'living_room', name: 'Living Room' },
  { area_id: 'kitchen', name: 'Kitchen' },
  { area_id: 'family_room', name: 'Family Room' },
  { area_id: 'bedroom', name: 'Bedroom' },
  { area_id: 'bathroom', name: 'Master Bathroom' },
  { area_id: 'second_bedroom', name: 'Second Bedroom' },
  { area_id: 'second_bathroom', name: 'Second Bathroom' },
  { area_id: 'guest_bedroom', name: 'Guest Bedroom' },
  { area_id: 'garage', name: 'Garage' },
  { area_id: 'office', name: 'Office' },
  { area_id: 'laundry_room', name: 'Laundry Room' },
  { area_id: 'entrance', name: 'Entrance' },
  { area_id: 'garden', name: 'Garden' },
];

function cameraImage(label, hue) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
  <stop offset="0" stop-color="hsl(${hue},35%,38%)"/><stop offset="1" stop-color="hsl(${hue + 40},30%,14%)"/></linearGradient></defs>
  <rect width="640" height="360" fill="url(#g)"/>
  <rect x="0" y="250" width="640" height="110" fill="hsla(${hue},25%,10%,.55)"/>
  <rect x="380" y="120" width="150" height="140" rx="6" fill="hsla(${hue},20%,70%,.18)"/>
  <rect x="80" y="160" width="190" height="100" rx="6" fill="hsla(${hue},20%,80%,.12)"/>
  <text x="24" y="40" font-family="-apple-system,Helvetica" font-size="20" fill="rgba(255,255,255,.75)">${label}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const now = () => new Date().toISOString();

function e(entity_id, state, attributes, area) {
  return { entity_id, state, attributes, area, last_changed: now(), last_updated: now() };
}

const ENTITIES = [
  // Living room
  e('light.living_room_ceiling', 'on', { friendly_name: 'Living Room Ceiling Light', brightness: 204, color_mode: 'color_temp', color_temp_kelvin: 3000, supported_color_modes: ['color_temp'], min_color_temp_kelvin: 2200, max_color_temp_kelvin: 6500 }, 'living_room'),
  e('light.living_room_floor_lamp', 'on', { friendly_name: 'Living Room Floor Lamp', brightness: 150, color_mode: 'hs', rgb_color: [255, 147, 76], supported_color_modes: ['hs', 'color_temp'] }, 'living_room'),
  e('media_player.living_room_tv', 'playing', { friendly_name: 'Living Room TV', device_class: 'tv', media_title: 'Planet Earth III', media_artist: 'BBC', volume_level: 0.32, is_volume_muted: false, supported_features: 152463 }, 'living_room'),
  e('media_player.living_room_speaker', 'paused', { friendly_name: 'Living Room Speaker', device_class: 'speaker', media_title: 'Weightless', media_artist: 'Marconi Union', volume_level: 0.4, supported_features: 152463, repeat: 'off', media_duration: 485, media_position: 96, media_position_updated_at: new Date().toISOString(), group_members: ['media_player.living_room_speaker'], active_queue: 'q1', mass_player_type: 'player' }, 'living_room'),
  e('media_player.kitchen_speaker', 'idle', { friendly_name: 'Kitchen', device_class: 'speaker', volume_level: 0.25, supported_features: 152463, group_members: ['media_player.kitchen_speaker'], active_queue: 'q2', mass_player_type: 'player' }, 'kitchen'),
  e('media_player.bedroom_speaker', 'idle', { friendly_name: 'Bedroom HomePod', device_class: 'speaker', volume_level: 0.3, supported_features: 152463 }, 'bedroom'),
  // The same HomePod through the Apple TV integration: the only one that hears its own buttons.
  e('media_player.bedroom_homepod_apple_tv', 'idle', { friendly_name: 'Bedroom HomePod (Apple TV)', volume_level: 0.3 }, null),
  e('climate.living_room', 'heat', { friendly_name: 'Living Room Thermostat', current_temperature: 20.5, temperature: 21.5, hvac_action: 'heating', hvac_modes: ['off', 'heat', 'cool', 'heat_cool'], min_temp: 7, max_temp: 30, target_temp_step: 0.5, current_humidity: 46 }, 'living_room'),
  e('cover.living_room_blinds', 'open', { friendly_name: 'Living Room Blinds', device_class: 'blind', current_position: 60, supported_features: 15 }, 'living_room'),
  e('sensor.living_room_temperature', '20.5', { friendly_name: 'Living Room Temperature', device_class: 'temperature', unit_of_measurement: '°C' }, 'living_room'),
  e('sensor.living_room_humidity', '46', { friendly_name: 'Living Room Humidity', device_class: 'humidity', unit_of_measurement: '%' }, 'living_room'),

  // Kitchen
  e('light.kitchen_pendants', 'off', { friendly_name: 'Kitchen Pendants', supported_color_modes: ['brightness'] }, 'kitchen'),
  e('light.kitchen_under_cabinet', 'on', { friendly_name: 'Kitchen Under Cabinet', brightness: 255, color_mode: 'brightness', supported_color_modes: ['brightness'] }, 'kitchen'),
  e('switch.coffee_machine', 'off', { friendly_name: 'Coffee Machine', device_class: 'outlet', icon: 'mdi:coffee-maker' }, 'kitchen'),
  e('switch.dishwasher', 'on', { friendly_name: 'Dishwasher', icon: 'mdi:dishwasher' }, 'kitchen'),
  e('binary_sensor.kitchen_leak', 'off', { friendly_name: 'Kitchen Leak Sensor', device_class: 'moisture' }, 'kitchen'),
  e('sensor.kitchen_temperature', '21.8', { friendly_name: 'Kitchen Temperature', device_class: 'temperature', unit_of_measurement: '°C' }, 'kitchen'),

  e('climate.kitchen', 'heat', { friendly_name: 'Kitchen Thermostat', current_temperature: 22.6, temperature: 21.5, hvac_action: 'idle', hvac_modes: ['off', 'heat'], min_temp: 7, max_temp: 30, target_temp_step: 0.5, current_humidity: 41 }, 'kitchen'),

  // Family room
  e('climate.family_room', 'heat', { friendly_name: 'Family Room Thermostat', current_temperature: 21.2, temperature: 21.5, hvac_action: 'heating', hvac_modes: ['off', 'heat'], min_temp: 7, max_temp: 30, target_temp_step: 0.5 }, 'family_room'),
  e('sensor.family_room_humidity', '44', { friendly_name: 'Family Room Humidity', device_class: 'humidity', unit_of_measurement: '%' }, 'family_room'),

  // Bedroom
  e('light.bedroom_bedside', 'on', { friendly_name: 'Bedroom Bedside Lamp', brightness: 77, color_mode: 'color_temp', supported_color_modes: ['color_temp', 'hs'] }, 'bedroom'),
  e('light.bedroom_ceiling', 'off', { friendly_name: 'Bedroom Ceiling', supported_color_modes: ['brightness'] }, 'bedroom'),
  e('climate.bedroom_big', 'heat', { friendly_name: 'Radiator MB Big', current_temperature: 20.5, temperature: 21, hvac_action: 'heating', hvac_modes: ['off', 'heat'], min_temp: 5, max_temp: 30, target_temp_step: 0.5 }, 'bedroom'),
  e('climate.bedroom_small', 'heat', { friendly_name: 'Radiator MB Small', current_temperature: 21.5, temperature: 21, hvac_action: 'idle', hvac_modes: ['off', 'heat'], min_temp: 5, max_temp: 30, target_temp_step: 0.5 }, 'bedroom'),
  e('climate.bathroom', 'heat', { friendly_name: 'Radiator Master Bathroom', current_temperature: 20, temperature: 22, hvac_action: 'heating', hvac_modes: ['off', 'heat'], min_temp: 5, max_temp: 30, target_temp_step: 0.5 }, 'bathroom'),
  e('climate.second_bedroom', 'heat', { friendly_name: 'Radiator Second Bedroom', current_temperature: 20.5, temperature: 20, hvac_action: 'idle', hvac_modes: ['off', 'heat'], min_temp: 5, max_temp: 30, target_temp_step: 0.5 }, 'second_bedroom'),
  e('climate.second_bathroom', 'heat', { friendly_name: 'Radiator Second Bathroom', current_temperature: 21, temperature: 20, hvac_action: 'idle', hvac_modes: ['off', 'heat'], min_temp: 5, max_temp: 30, target_temp_step: 0.5 }, 'second_bathroom'),
  e('climate.guest', 'heat', { friendly_name: 'Radiator Guest Bedroom', current_temperature: 16, temperature: 15, hvac_action: 'idle', hvac_modes: ['off', 'heat'], min_temp: 5, max_temp: 30, target_temp_step: 0.5 }, 'guest_bedroom'),
  e('climate.laundry', 'heat', { friendly_name: 'Radiator Laundry', current_temperature: 18.4, temperature: 18, hvac_action: 'idle', hvac_modes: ['off', 'heat'], min_temp: 5, max_temp: 30, target_temp_step: 0.5 }, 'laundry_room'),
  e('climate.garage', 'heat', { friendly_name: 'Radiator Garage', current_temperature: 11, temperature: 10, hvac_action: 'idle', hvac_modes: ['off', 'heat'], min_temp: 5, max_temp: 30, target_temp_step: 0.5 }, 'garage'),
  e('fan.bedroom_fan', 'off', { friendly_name: 'Bedroom Fan', percentage: 0, supported_features: 1 }, 'bedroom'),
  e('cover.bedroom_curtains', 'closed', { friendly_name: 'Bedroom Curtains', device_class: 'curtain', current_position: 0, supported_features: 15 }, 'bedroom'),
  e('binary_sensor.bedroom_window', 'off', { friendly_name: 'Bedroom Window', device_class: 'window' }, 'bedroom'),
  e('sensor.bedroom_temperature', '19.4', { friendly_name: 'Bedroom Temperature', device_class: 'temperature', unit_of_measurement: '°C' }, 'bedroom'),
  e('sensor.bedroom_humidity', '52', { friendly_name: 'Bedroom Humidity', device_class: 'humidity', unit_of_measurement: '%' }, 'bedroom'),

  // Office
  e('light.office_desk', 'on', { friendly_name: 'Office Desk Lamp', brightness: 230, color_mode: 'brightness', supported_color_modes: ['brightness'] }, 'office'),
  e('switch.office_monitor', 'on', { friendly_name: 'Office Monitor', icon: 'mdi:monitor' }, 'office'),
  e('climate.office', 'off', { friendly_name: 'Office Air Conditioner', current_temperature: 22.1, temperature: 22, hvac_action: 'off', hvac_modes: ['off', 'cool', 'dry', 'fan_only'], min_temp: 16, max_temp: 30, target_temp_step: 1 }, 'office'),
  e('binary_sensor.office_motion', 'on', { friendly_name: 'Office Motion', device_class: 'motion' }, 'office'),

  // Entrance
  e('lock.front_door', 'locked', { friendly_name: 'Front Door Lock', supported_features: 0 }, 'entrance'),
  e('binary_sensor.front_door', 'off', { friendly_name: 'Front Door', device_class: 'door' }, 'entrance'),
  e('light.porch', 'off', { friendly_name: 'Porch Light', supported_color_modes: ['onoff'] }, 'entrance'),
  e('camera.front_door', 'idle', { friendly_name: 'Front Door Camera', entity_picture: cameraImage('Front Door', 30) }, 'entrance'),

  // Garden
  e('sensor.garden_temperature', '-13.44', { friendly_name: 'Garden Temperature', device_class: 'temperature', unit_of_measurement: '°C' }, 'garden'),
  e('sensor.garden_humidity', '85.64', { friendly_name: 'Garden Humidity', device_class: 'humidity', unit_of_measurement: '%' }, 'garden'),
  e('binary_sensor.garage_contact', 'off', { friendly_name: 'Garage Door', device_class: 'garage_door' }, 'garage'),
  e('switch.garage_relay', 'off', { friendly_name: 'Garage Relay' }, 'garage'),
  e('camera.garage', 'idle', { friendly_name: 'Garage Camera', entity_picture: cameraImage('Garage', 210) }, 'garage'),
  e('valve.garden_sprinkler', 'closed', { friendly_name: 'Garden Sprinklers', icon: 'mdi:sprinkler-variant' }, 'garden'),
  e('light.garden_lights', 'off', { friendly_name: 'Garden Lights', supported_color_modes: ['onoff'], icon: 'mdi:outdoor-lamp' }, 'garden'),
  e('cover.garage_door', 'closed', { friendly_name: 'Garage Door', device_class: 'garage', supported_features: 3 }, 'garden'),
  e('camera.backyard', 'idle', { friendly_name: 'Backyard Camera', entity_picture: cameraImage('Backyard', 140) }, 'garden'),

  e('weather.home', 'partlycloudy', { friendly_name: 'Home', temperature: 18, temperature_unit: '°C', humidity: 62 }, null),

  // Appliances
  e('sensor.dishwasher_state', 'BSH.Common.EnumType.OperationState.Run', { friendly_name: 'Dishwasher Operation state' }, null),
  e('sensor.dishwasher_finish', new Date(Date.now() + 47 * 60000).toISOString(), { friendly_name: 'Dishwasher finish', device_class: 'timestamp' }, null),
  e('sensor.dishwasher_progress', '62', { friendly_name: 'Dishwasher progress', unit_of_measurement: '%' }, null),
  e('sensor.lg_washer_status', 'running', { friendly_name: 'Washer status' }, null),
  e('sensor.lg_washer_remaining', new Date(Date.now() + 108 * 60000).toISOString(), { friendly_name: 'Washer remaining', device_class: 'timestamp' }, null), // LG gives the end time
  e('sensor.lg_washer_total', '228', { friendly_name: 'Washer total', unit_of_measurement: 'min', device_class: 'duration' }, null),
  e('remote.lr_tv', 'on', { friendly_name: 'Living room TV', current_activity: 'com.netflix.ninja', activity_list: [] }, 'living_room'),
  e('media_player.lr_tv_cast', 'playing', { friendly_name: 'Living room TV', app_name: 'Netflix', media_title: 'The Crown', media_series_title: 'Season 6' }, 'living_room'),
  e('remote.vikis_tv', 'on', { friendly_name: 'Viki’s TV', current_activity: 'com.google.android.apps.tv.launcherx', activity_list: [] }, 'bedroom'),
  e('media_player.vikis_tv_cast', 'off', { friendly_name: 'Viki’s TV' }, 'bedroom'),
  e('sensor.deco_wan', '151.0.0.10', { friendly_name: 'WAN IPv4 Address' }, null),
  e('sensor.deco_type', 'pppoe', { friendly_name: 'Connection Type' }, null),
  e('sensor.deco_clients', '31', { friendly_name: 'Total clients' }, null),
  e('sensor.deco_wifi', '11', { friendly_name: 'Main wifi clients' }, null),
  e('sensor.deco_wired', '11', { friendly_name: 'Wired clients' }, null),
  e('sensor.deco_iot', '9', { friendly_name: 'IoT clients' }, null),
  e('sensor.deco_guests', '0', { friendly_name: 'Guest wifi clients' }, null),
  e('sensor.internet_download', '775.3', { friendly_name: 'Internet Download', unit_of_measurement: 'Mbit/s', server: { name: 'GSL Networks', location: 'Sofia', country: 'Bulgaria' } }, null),
  e('sensor.internet_upload', '809.2', { friendly_name: 'Internet Upload', unit_of_measurement: 'Mbit/s' }, null),
  e('sensor.internet_ping', '1.2', { friendly_name: 'Internet Ping', unit_of_measurement: 'ms' }, null),
  e('sensor.bedroom_big_battery', '93', { friendly_name: 'bedroom_big Battery', device_class: 'battery', unit_of_measurement: '%' }, null),
  e('sensor.bedroom_small_battery', '94', { friendly_name: 'bedroom_small Battery', device_class: 'battery', unit_of_measurement: '%' }, null),
  e('sensor.bathroom_battery', '87', { friendly_name: 'bathroom Battery', device_class: 'battery', unit_of_measurement: '%' }, null),
  e('sensor.second_bedroom_battery', '91', { friendly_name: 'second_bedroom Battery', device_class: 'battery', unit_of_measurement: '%' }, null),
  e('sensor.second_bathroom_battery', '94', { friendly_name: 'second_bathroom Battery', device_class: 'battery', unit_of_measurement: '%' }, null),
  e('sensor.guest_battery', '74', { friendly_name: 'guest Battery', device_class: 'battery', unit_of_measurement: '%' }, null),
  e('sensor.laundry_battery', '45', { friendly_name: 'laundry Battery', device_class: 'battery', unit_of_measurement: '%' }, null),
  e('sensor.garage_battery', '24', { friendly_name: 'garage Battery', device_class: 'battery', unit_of_measurement: '%' }, null),
  e('sensor.office_battery', '80', { friendly_name: 'office Battery', device_class: 'battery', unit_of_measurement: '%' }, null),
  e('sensor.garden_weather_station_battery', '100', { friendly_name: 'Weather station Battery', device_class: 'battery', unit_of_measurement: '%' }, null),
  e('sensor.garage_door_battery', '95', { friendly_name: 'Garage door Battery', device_class: 'battery', unit_of_measurement: '%' }, null),
  e('sensor.sonos_move_2_battery', '100', { friendly_name: 'Garden Battery', device_class: 'battery', unit_of_measurement: '%' }, null),
  e('binary_sensor.sonos_move_2_charging', 'on', { friendly_name: 'Garden Charging', device_class: 'battery_charging' }, null),
  e('sensor.be65pro_download_speed', '4120', { friendly_name: 'Router Download speed', unit_of_measurement: 'KiB/s', device_class: 'data_rate' }, null),
  e('sensor.be65pro_upload_speed', '310', { friendly_name: 'Router Upload speed', unit_of_measurement: 'KiB/s', device_class: 'data_rate' }, null),
  e('button.reboot', 'unknown', { friendly_name: 'Reboot', device_class: 'restart' }, null),
  e('sensor.garden_weather_station_temperature', '-0.4', { friendly_name: 'Garden Temperature', device_class: 'temperature', unit_of_measurement: '°C' }, null),
  e('sensor.garden_weather_station_humidity', '58', { friendly_name: 'Garden Humidity', device_class: 'humidity', unit_of_measurement: '%' }, null),
  e('sensor.garden_weather_station_pressure', '1023.3', { friendly_name: 'Garden Pressure', device_class: 'pressure', unit_of_measurement: 'hPa' }, 'garden'),
  e('sensor.garden_weather_station_weather_trend', 'sunny', { friendly_name: 'Garden Weather trend', device_class: 'enum' }, 'garden'),
  e('sensor.sun_next_rising', new Date(new Date().setHours(31, 46, 0, 0)).toISOString(), { friendly_name: 'Sun Next rising', device_class: 'timestamp' }, null),
  e('sensor.sun_next_setting', new Date(new Date().setHours(16, 58, 0, 0)).toISOString(), { friendly_name: 'Sun Next setting', device_class: 'timestamp' }, null),
  e('person.vasil', 'home', { friendly_name: 'Vasil' }, null),
  e('person.viki', 'not_home', { friendly_name: 'Viki' }, null),
  e('todo.shopping_list', '3', { friendly_name: 'Shopping List' }, null),
  e('switch.sonos_night', 'off', { friendly_name: 'Night sound' }, null),
  e('switch.sonos_speech', 'on', { friendly_name: 'Speech enhancement' }, null),
  e('switch.sonos_sub', 'on', { friendly_name: 'Subwoofer enabled' }, null),
  e('switch.sonos_surround', 'on', { friendly_name: 'Surround enabled' }, null),
  e('binary_sensor.miele_dryer_door', 'on', { friendly_name: 'Dryer Door', device_class: 'door' }, null),
  e('sensor.coffee_descaling', '0', { friendly_name: 'Descaling cycles' }, null),
  e('sensor.coffee_degreasing', '4', { friendly_name: 'Degreasing cycles' }, null),
  e('sensor.deco_cpu', '4', { friendly_name: 'CPU used', unit_of_measurement: '%' }, null),
  e('sensor.deco_mem', '54', { friendly_name: 'Memory used', unit_of_measurement: '%' }, null),
  e('switch.wifi_2_4g', 'on', { friendly_name: 'WIFI 2.4G' }, null),
  e('switch.wifi_5g', 'on', { friendly_name: 'WIFI 5G' }, null),
  e('switch.wifi_6g', 'on', { friendly_name: 'WIFI 6G' }, null),
  e('switch.iot_wifi_2_4g', 'unavailable', { friendly_name: 'IoT WIFI 2.4G' }, null),
  e('switch.iot_wifi_5g', 'unavailable', { friendly_name: 'IoT WIFI 5G' }, null),
  e('switch.iot_wifi_6g', 'unavailable', { friendly_name: 'IoT WIFI 6G' }, null),
  e('switch.guest_wifi_2_4g', 'off', { friendly_name: 'Guest WIFI 2.4G' }, null),
  e('switch.guest_wifi_5g', 'off', { friendly_name: 'Guest WIFI 5G' }, null),
  e('switch.guest_wifi_6g', 'off', { friendly_name: 'Guest WIFI 6G' }, null),
  e('sensor.phone_health_steps', '6420', { friendly_name: 'Phone Health Steps', unit_of_measurement: 'steps', state_class: 'total_increasing' }, null),
  e('sensor.phone_weight', '78.4', { friendly_name: 'Phone Weight', unit_of_measurement: 'kg', device_class: 'weight' }, null),
  e('sensor.phone_heart_rate', '68', { friendly_name: 'Phone Heart Rate', unit_of_measurement: 'bpm' }, null),
  e('sensor.coffee', 'on', { friendly_name: 'Coffee' }, null),
  e('switch.coffee_power', 'off', { friendly_name: 'Coffee power' }, null),
  e('binary_sensor.coffee_notice', 'on', { friendly_name: 'Coffee notice' }, null),
  e('sensor.miele_washer', 'programme_ended', { friendly_name: 'Miele Washer' }, null),
  e('sensor.miele_dryer', 'in_use', { friendly_name: 'Miele Dryer' }, null),
  e('sensor.miele_dryer_phase', 'drying', { friendly_name: 'Miele Dryer phase' }, null),
  e('sensor.miele_dryer_remaining', '85', { friendly_name: 'Miele Dryer remaining', unit_of_measurement: 'min' }, null),
  e('sensor.miele_dryer_elapsed', '35', { friendly_name: 'Miele Dryer elapsed', unit_of_measurement: 'min' }, null),

  // Scenes
  e('scene.good_morning', '2026-01-01T07:00:00', { friendly_name: 'Good Morning', icon: 'mdi:weather-sunset-up' }, null),
  e('scene.arrive_home', '2026-01-01T07:00:00', { friendly_name: 'Arrive Home', icon: 'mdi:home-import-outline' }, null),
  e('scene.movie_night', '2026-01-01T07:00:00', { friendly_name: 'Movie Night', icon: 'mdi:movie-open-outline' }, 'living_room'),
  e('scene.good_night', '2026-01-01T07:00:00', { friendly_name: 'Good Night', icon: 'mdi:weather-night' }, null),
];

// Shown as one thermostat (like config.thermostatGroups).
export const DEMO_GROUPS = [
  { name: 'Living Area', entities: ['climate.living_room', 'climate.kitchen', 'climate.family_room'], labels: { 'climate.living_room': 'TV', 'climate.family_room': 'Fireplace' } },
  { name: 'Master Bedroom', small: true, entities: ['climate.bedroom_big', 'climate.bedroom_small'], labels: { 'climate.bedroom_big': 'Big', 'climate.bedroom_small': 'Small' }, with: ['climate.bathroom'] },
  { name: 'Second Bedroom', small: true, entities: ['climate.second_bedroom'], labels: { 'climate.second_bedroom': 'Bedroom' }, with: ['climate.second_bathroom'] },
];

export const DEMO_GARAGE = { name: 'Garage Door', cover: 'cover.garage_door', sensor: 'binary_sensor.garage_contact', switch: 'switch.garage_relay', camera: 'camera.garage', seconds: 4 };

export const DEMO_MUSIC = {
  assistant: 'demo-assistant',
  speakers: ['media_player.living_room_speaker', 'media_player.kitchen_speaker', 'media_player.bedroom_speaker'],
  names: { 'media_player.living_room_speaker': 'Living Room' },
  volumeFrom: { 'media_player.bedroom_speaker': 'media_player.bedroom_homepod_apple_tv' },
  models: { 'media_player.living_room_speaker': 'arc-surround', 'media_player.kitchen_speaker': 'one', 'media_player.bedroom_speaker': 'homepod-mini' },
};

export const DEMO_APPLIANCES = [
  { name: 'Dishwasher', short: 'Dishes', kind: 'dishwasher', status: 'sensor.dishwasher_state', finish: 'sensor.dishwasher_finish', progress: 'sensor.dishwasher_progress' },
  { name: 'LG Washer', short: 'LG', kind: 'washer', status: 'sensor.lg_washer_status', remaining: 'sensor.lg_washer_remaining', total: 'sensor.lg_washer_total' },
  { name: 'Miele Washer', short: 'Miele', kind: 'washer', status: 'sensor.miele_washer' },
  { name: 'Coffee Machine', short: 'Coffee', kind: 'coffee', status: 'sensor.coffee', notice: 'binary_sensor.coffee_notice', power: 'switch.coffee_power', counters: [{ name: 'Descaling', entity: 'sensor.coffee_descaling' }, { name: 'Degreasing', entity: 'sensor.coffee_degreasing' }] },
  { name: 'Miele Dryer', short: 'Dryer', kind: 'dryer', status: 'sensor.miele_dryer', phase: 'sensor.miele_dryer_phase', remaining: 'sensor.miele_dryer_remaining', elapsed: 'sensor.miele_dryer_elapsed', door: 'binary_sensor.miele_dryer_door' },
];

export const DEMO_TVS = [
  { name: 'Living Room TV', short: 'Living Room', remote: 'remote.lr_tv', player: 'media_player.lr_tv_cast', volume: 'media_player.living_room_speaker', volumeName: 'Sonos',
    sound: [
      { name: 'Night sound', icon: 'mdi-weather-night', entity: 'switch.sonos_night' },
      { name: 'Speech', icon: 'mdi-account-voice', entity: 'switch.sonos_speech' },
      { name: 'Subwoofer', icon: 'mdi-speaker', entity: 'switch.sonos_sub' },
      { name: 'Surround', icon: 'mdi-surround-sound', entity: 'switch.sonos_surround' },
    ] },
  { name: 'Viki’s TV', short: 'Viki', remote: 'remote.vikis_tv', player: 'media_player.vikis_tv_cast' },
];

export const DEMO_NETWORK = {
  internet: 'sensor.deco_wan', connection: 'sensor.deco_type', clients: 'sensor.deco_clients',
  wifi: 'sensor.deco_wifi', wired: 'sensor.deco_wired', iot: 'sensor.deco_iot', guests: 'sensor.deco_guests',
  cpu: 'sensor.deco_cpu', memory: 'sensor.deco_mem',
  guest: ['switch.guest_wifi_2_4g', 'switch.guest_wifi_5g', 'switch.guest_wifi_6g'],
  download: 'sensor.internet_download', upload: 'sensor.internet_upload', ping: 'sensor.internet_ping',
  traffic: { download: 'sensor.be65pro_download_speed', upload: 'sensor.be65pro_upload_speed' },
  reboot: 'button.reboot',
  wifiNetworks: [
    { name: 'Wi-Fi', icon: 'mdi-wifi', careful: true, clients: 'sensor.deco_wifi', switches: ['switch.wifi_2_4g', 'switch.wifi_5g', 'switch.wifi_6g'] },
    { name: 'IoT Wi-Fi', icon: 'mdi-home-automation', clients: 'sensor.deco_iot', switches: ['switch.iot_wifi_2_4g', 'switch.iot_wifi_5g', 'switch.iot_wifi_6g'] },
    { name: 'Guest Wi-Fi', icon: 'mdi-wifi-star', clients: 'sensor.deco_guests', switches: ['switch.guest_wifi_2_4g', 'switch.guest_wifi_5g', 'switch.guest_wifi_6g'] },
  ],
};

export const DEMO_HEALTH = [
  { name: 'Steps', kind: 'steps', entity: 'sensor.phone_health_steps', goal: 10000 },
  { name: 'Weight', kind: 'weight', entity: 'sensor.phone_weight' },
  { name: 'Heart Rate', kind: 'heart', entity: 'sensor.phone_heart_rate' },
];

// One second of silence, so the demo's "radio" can really play.
const SILENCE = `data:audio/wav;base64,${btoa(String.fromCharCode(...[82, 73, 70, 70, 36, 0, 1, 0, 87, 65, 86, 69, 102, 109, 116, 32, 16, 0, 0, 0, 1, 0, 1, 0, 64, 31, 0, 0, 64, 31, 0, 0, 1, 0, 8, 0, 100, 97, 116, 97, 0, 0, 1, 0]) + String.fromCharCode(128).repeat(65536))}`;
const station = (id, title) => ({ title, media_content_id: `media-source://radio_browser/${id}`, media_content_type: 'audio/mpeg', can_play: true, can_expand: false, thumbnail: null });
const RADIO = [station('a', 'Jazz FM'), station('b', 'Classic Rock 101'), station('c', 'BBC Radio 4'), station('d', 'Lo-fi Beats')];
const FAVOURITES = [
  { title: 'Morning Coffee', media_content_type: 'favorite_item_id', media_content_id: 'FV:1', can_play: true, can_expand: false },
  { title: 'Dinner Party', media_content_type: 'favorite_item_id', media_content_id: 'FV:2', can_play: true, can_expand: false },
  { title: 'Playlists', media_content_type: 'favorites_folder', media_content_id: 'object.container.playlistContainer', can_play: false, can_expand: true },
];

export class DemoConnection extends EventTarget {
  constructor() {
    super();
    this.hassUrl = '';
    this.states = new Map(ENTITIES.map(({ area, ...s }) => [s.entity_id, structuredClone(s)]));
    this.areaOf = Object.fromEntries(ENTITIES.map((x) => [x.entity_id, x.area]));
    this.listeners = [];
  }

  get connected() { return true; }
  async connect() {}
  async ping() {}
  reconnectNow() {}
  close() {}

  async subscribeEvents(_type, cb) { this.listeners.push(cb); }
  async history(ids, start) {
    const out = {};
    const from = start.getTime() / 1000; const now = Date.now() / 1000;
    ids.forEach((id) => {
      const rows = [];
      if (id.endsWith('weight')) for (let t = from; t < now; t += 86400) rows.push({ s: String(79.6 - ((t - from) / (now - from)) * 1.2 + Math.sin(t / 50000) * 0.3), lu: t });
      if (id === 'sensor.internet_download') for (let t = from; t < now; t += 3600) rows.push({ s: String(Math.round(760 + 25 * Math.sin(t / 20000) - (Math.abs(t % 86400 - 72000) < 7200 ? 180 : 0))), lu: t });
      if (id === 'sensor.internet_upload') for (let t = from; t < now; t += 3600) rows.push({ s: String(Math.round(805 + 12 * Math.cos(t / 15000))), lu: t });
      // A four-hour power cut yesterday morning.
      if (/shelly|sonos|ufh/.test(id)) { const d0 = new Date(); d0.setDate(d0.getDate() - 1); d0.setHours(10, 1, 0, 0); const t0 = d0.getTime() / 1000; rows.push({ s: 'on', lu: from }, { s: 'unavailable', lu: t0 + (id.length % 5) * 40 }, { s: 'on', lu: t0 + 13830 + (id.length % 3) * 30 }); }
      if (id.endsWith('heart_rate')) for (let t = from; t < now; t += 1800) rows.push({ s: String(Math.round(64 + 14 * Math.max(0, Math.sin(t / 9000)) + (t % 7))), lu: t });
      out[id] = rows;
    });
    return out;
  }
  async todoItems(id) {
    this.todo ||= [
      { uid: '1', summary: 'Milk', status: 'needs_action' },
      { uid: '2', summary: 'Coffee beans', status: 'needs_action' },
      { uid: '3', summary: 'Dishwasher salt', status: 'needs_action' },
      { uid: '4', summary: 'Bread', status: 'completed' },
    ];
    return { items: structuredClone(this.todo) };
  }

  async getStates() { return [...this.states.values()].map((s) => structuredClone(s)); }
  async getAreas() { return AREAS; }
  async getDevices() { return []; }
  async getEntityRegistry() {
    return Object.entries(this.areaOf).map(([entity_id, area_id]) => ({ entity_id, area_id }));
  }

  async browseMedia(entityId, type, id) {
    await new Promise((r) => setTimeout(r, 150));
    if (id === 'object.container.playlistContainer') return { children: [{ title: 'Road Trip', media_content_type: 'playlist', media_content_id: 'PL:1', can_play: true }] };
    return { children: FAVOURITES };
  }

  async browseSource() { await new Promise((r) => setTimeout(r, 150)); return { children: RADIO }; }
  async callServiceResponse(domain, service, data) {
    await new Promise((r) => setTimeout(r, 150));
    const item = (media_type, name, artist) => ({ media_type, name, uri: `apple_music://${media_type}/${name.replace(/\W+/g, '_')}`, image: null, artists: artist ? [{ name: artist }] : [] });
    if (service === 'get_library') {
      const lib = {
        playlist: [item('playlist', 'Chill Mix'), item('playlist', 'Favourites Mix'), item('playlist', 'Dinner Jazz')],
        album: [item('album', 'Random Access Memories', 'Daft Punk'), item('album', 'Rumours', 'Fleetwood Mac')],
        artist: [item('artist', 'Daft Punk'), item('artist', 'Fleetwood Mac')],
        track: [item('track', 'Dreams', 'Fleetwood Mac'), item('track', 'Get Lucky', 'Daft Punk')],
      };
      return { items: lib[data.media_type] || [] };
    }
    if (service === 'search') {
      const q = data.name.toLowerCase();
      return {
        artists: [item('artist', 'Coldplay')].filter((x) => x.name.toLowerCase().includes(q)),
        albums: [item('album', 'Parachutes', 'Coldplay')].filter(() => 'coldplay parachutes'.includes(q)),
        playlists: [],
        tracks: [item('track', 'Yellow', 'Coldplay'), item('track', 'Clocks', 'Coldplay')].filter(() => 'coldplay yellow clocks'.includes(q)),
        radio: [],
      };
    }
    return {};
  }

  async resolveSource() { return { url: SILENCE, mime_type: 'audio/wav' }; }
  async signPath(path) { return path; }

  set(id, state, attrs = {}) {
    const old = this.states.get(id);
    const next = { ...old, state: state ?? old.state, attributes: { ...old.attributes, ...attrs }, last_updated: now() };
    if (next.state !== old.state) next.last_changed = now();
    this.states.set(id, next);
    const event = { event_type: 'state_changed', data: { entity_id: id, old_state: old, new_state: structuredClone(next) } };
    for (const cb of this.listeners) cb(event);
  }

  async callService(domain, service, data = {}) {
    const ids = [].concat(data.entity_id || []);
    await new Promise((r) => setTimeout(r, 120));
    for (const id of ids) this.apply(domain, service, id, data);
  }

  apply(domain, service, id, data) {
    const s = this.states.get(id);
    if (!s) return;
    const a = s.attributes;
    const on = s.state === 'on';
    switch (`${domain}.${service}`) {
      case 'light.toggle': return this.apply(domain, on ? 'turn_off' : 'turn_on', id, {});
      case 'light.turn_on': {
        const attrs = { brightness: a.brightness || 255 };
        if (data.brightness_pct != null) attrs.brightness = Math.round(data.brightness_pct * 2.55);
        if (data.rgb_color) Object.assign(attrs, { rgb_color: data.rgb_color, color_mode: 'hs' });
        if (data.color_temp_kelvin) Object.assign(attrs, { color_temp_kelvin: data.color_temp_kelvin, color_mode: 'color_temp' });
        return this.set(id, 'on', attrs);
      }
      case 'light.turn_off': return this.set(id, 'off');
      case 'switch.turn_on': {
        this.set(id, 'on');
        if (id === 'switch.garage_relay') setTimeout(() => this.set(id, 'off'), 1000); // a pulse
        if (id === 'switch.garage_relay') {
          const open = this.states.get('binary_sensor.garage_contact').state === 'on';
          setTimeout(() => {
            this.set('binary_sensor.garage_contact', open ? 'off' : 'on');
            this.set('cover.garage_door', open ? 'closed' : 'open');
          }, open ? 3500 : 800);
        }
        return undefined;
      }
      case 'switch.turn_off': return this.set(id, 'off');
      case 'switch.toggle':
      case 'input_boolean.toggle': return this.set(id, on ? 'off' : 'on');
      case 'fan.toggle': return this.set(id, on ? 'off' : 'on', { percentage: on ? 0 : a.percentage || 50 });
      case 'fan.set_percentage': return this.set(id, data.percentage > 0 ? 'on' : 'off', { percentage: data.percentage });
      case 'fan.turn_off': return this.set(id, 'off', { percentage: 0 });
      case 'cover.open_cover':
      case 'cover.close_cover':
        if (id === 'cover.garage_door') return this.apply('switch', 'turn_on', 'switch.garage_relay', {}); // presses the opener
        return service === 'open_cover' ? this.set(id, 'open', { current_position: 100 }) : this.set(id, 'closed', { current_position: 0 });
      case 'cover.stop_cover': return undefined;
      case 'cover.set_cover_position': return this.set(id, data.position > 0 ? 'open' : 'closed', { current_position: data.position });
      case 'lock.lock': return this.set(id, 'locked');
      case 'lock.unlock': return this.set(id, 'unlocked');
      case 'valve.open_valve': return this.set(id, 'open');
      case 'valve.close_valve': return this.set(id, 'closed');
      case 'climate.set_temperature': {
        const action = s.state === 'heat' ? (data.temperature > a.current_temperature ? 'heating' : 'idle')
          : s.state === 'cool' ? (data.temperature < a.current_temperature ? 'cooling' : 'idle') : a.hvac_action;
        return this.set(id, null, { temperature: data.temperature, hvac_action: action });
      }
      case 'climate.set_hvac_mode': {
        const m = data.hvac_mode;
        const action = m === 'off' ? 'off' : m === 'heat' ? 'heating' : m === 'cool' ? 'cooling' : 'idle';
        return this.set(id, m, { hvac_action: action });
      }
      case 'media_player.play_media': {
        const fav = [...FAVOURITES, ...RADIO].find((x) => x.media_content_id === data.media_content_id);
        return this.set(id, 'playing', { media_title: fav?.title || 'Road Trip', media_artist: data.media_content_type === 'music' ? 'Radio' : 'Sonos Favourite' });
      }
      case 'media_player.join': {
        const all = [id, ...(data.group_members || [])];
        all.forEach((m) => this.set(m, null, { group_members: all }));
        return undefined;
      }
      case 'media_player.unjoin': {
        const lead = this.states.get(id).attributes.group_members[0];
        const rest = this.states.get(lead).attributes.group_members.filter((m) => m !== id);
        rest.forEach((m) => this.set(m, null, { group_members: rest }));
        return this.set(id, null, { group_members: [id] });
      }
      case 'music_assistant.play_media':
        if (data.enqueue === 'add') { this.queueAdds = (this.queueAdds || []).concat(data.media_id); return undefined; }
        this.queueEmpty = false;
        return this.set(id, 'playing', { media_title: data.media_id.split('/').pop().replace(/_/g, ' '), media_artist: 'Apple Music', media_content_id: data.media_type === 'track' ? data.media_id : `apple_music://track/first_of_${data.media_id.split('/').pop()}` });
      case 'media_player.media_play':
        if (this.queueEmpty) throw new Error('Resume queue requested but queue is empty');
        return this.set(id, 'playing');
      case 'media_player.media_play_pause': return this.set(id, s.state === 'playing' ? 'paused' : 'playing');
      case 'media_player.media_play': return this.set(id, 'playing');
      case 'media_player.media_pause': return this.set(id, 'paused');
      case 'media_player.toggle': return this.set(id, s.state === 'off' ? 'idle' : 'off');
      case 'media_player.turn_on': return this.set(id, 'idle');
      case 'media_player.turn_off': return this.set(id, 'off');
      case 'media_player.volume_set': return this.set(id, null, { volume_level: data.volume_level });
      case 'media_player.volume_mute': return this.set(id, null, { is_volume_muted: data.is_volume_muted });
      case 'todo.add_item': this.todo.unshift({ uid: String(Date.now()), summary: data.item, status: 'needs_action' }); return this.set(id, String(this.todo.filter((t) => t.status === 'needs_action').length));
      case 'todo.update_item': { const t = this.todo.find((x) => x.uid === data.item || x.summary === data.item); if (t) t.status = data.status; return this.set(id, String(this.todo.filter((x) => x.status === 'needs_action').length)); }
      case 'todo.remove_completed_items': this.todo = this.todo.filter((x) => x.status !== 'completed'); return this.set(id, String(this.todo.filter((x) => x.status === 'needs_action').length));
      case 'button.press': return this.set(id, new Date().toISOString());
      case 'remote.turn_on': return this.set(id, 'on', data.activity ? { current_activity: data.activity } : {});
      case 'remote.turn_off': return this.set(id, 'off', { current_activity: '' });
      case 'media_player.media_seek': return this.set(id, null, { media_position: data.seek_position, media_position_updated_at: new Date().toISOString() });
      case 'media_player.repeat_set': return this.set(id, null, { repeat: data.repeat });
      case 'media_player.media_next_track':
      case 'media_player.media_previous_track': return this.set(id, 'playing', { media_title: a.media_title === 'Weightless' ? 'Electra' : 'Weightless' });
      case 'scene.turn_on': return this.runScene(id);
      default: return undefined;
    }
  }

  runScene(id) {
    this.set(id, now());
    const lights = [...this.states.keys()].filter((k) => k.startsWith('light.'));
    if (id === 'scene.good_night') {
      lights.forEach((l) => this.set(l, 'off'));
      this.set('lock.front_door', 'locked');
      this.set('media_player.living_room_tv', 'off');
    } else if (id === 'scene.movie_night') {
      this.set('light.living_room_ceiling', 'off');
      this.set('light.living_room_floor_lamp', 'on', { brightness: 40 });
      this.set('cover.living_room_blinds', 'closed', { current_position: 0 });
      this.set('media_player.living_room_tv', 'playing');
    } else if (id === 'scene.good_morning') {
      this.set('cover.bedroom_curtains', 'open', { current_position: 100 });
      this.set('light.kitchen_pendants', 'on', { brightness: 255 });
      this.set('switch.coffee_machine', 'on');
    } else if (id === 'scene.arrive_home') {
      this.set('light.porch', 'on');
      this.set('light.living_room_ceiling', 'on', { brightness: 204 });
      this.set('lock.front_door', 'unlocked');
    }
  }
}
