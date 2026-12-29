// Dashboard settings. Everything here is optional.
// NOTE: this file is publicly readable, so never put an access token in it.
// Tokens are entered in the dashboard's Settings (••• button) and stay on the iPad.

window.DASHBOARD_CONFIG = {
  // Name of the home page.
  title: 'My Home',

  // Leave empty when the dashboard is served by Home Assistant itself
  // (/local/home-dashboard/). Otherwise e.g. 'http://homeassistant.local:8123'.
  hassUrl: '',

  // 'starlight' | 'silver' | 'sage' | 'rose' | 'spacegray', or an image URL
  // such as '/local/home-dashboard/wallpaper.jpg'.
  wallpaper: 'starlight',

  // Photos for the clock face (like a picture frame). Image URLs, e.g.
  // '/local/photos/beach.jpg'. Leave empty to show the wallpaper.
  photos: [],
  photoSeconds: 60,

  // The faces you swipe between, in order. Faces with nothing in them are skipped.
  //   'clock', 'home', 'climate', 'lights', 'security', 'cameras',
  //   'media' (Speakers & TVs), 'water', 'other' (switches, blinds, etc.),
  //   'rooms' (adds one face per room, if you also want those)
  faces: ['clock', 'home', 'health', 'shopping', 'climate', 'lights', 'cameras', 'water'], // add 'security', 'other' or 'media' to bring those back

  // Face to return to after no one has touched the screen for idleSeconds (0 = never).
  startFace: 'clock',
  idleSeconds: 0, // never: stay on the page you left it on

  // null = follow the iPad's 12/24-hour setting.
  clock24h: null,

  // What the home face shows: 'heating' (the thermostats and temperature sensors) or
  // 'auto' (favorites below, or a mix of everything).
  homeShows: 'heating',

  // Garage door tile on the home face. cover = Home Assistant's garage door, the same one Apple
  // Home uses: it works the opener, and remembers the position while the sensor is offline.
  // sensor = the door sensor, to tell a measured position from a remembered one.
  // switch = the opener's relay, only to see that it isn't busy. lastKnown = when it was last pressed.
  // seconds = how long the door takes to move. confirm = needs a second tap (always, while the
  // position is only remembered).
  garage: {
    name: 'Garage Door',
    cover: 'cover.garage_door',
    sensor: 'binary_sensor.garage_door_door',
    lastKnown: 'binary_sensor.garage_door_last_known',
    switch: 'switch.shelly1g4_ccba97c491c0',
    camera: 'camera.192_168_68_58', // shown beside the door; leave out for a small tile
    seconds: 15,
    confirm: true,
  },

  // Appliances tile on the home face: one row per machine with what it's doing and the time
  // left. kind = dishwasher, washer or dryer (for the icon). status = its state sensor;
  // remaining = time-left sensor, or finish = finish-time sensor; progress = % sensor;
  // total = whole-programme time sensor, or elapsed = time-so-far sensor (for the bar if
  // there is no %). phase = what step it is on (rinse, spin…), shown instead of "Running".
  // problem / notice = on/off sensors for a fault, or a message on the machine's display.
  appliances: [
    {
      name: 'Dishwasher',
      short: 'Dishes', // under its ring on the tile
      kind: 'dishwasher',
      status: 'sensor.bistritsa_dishwasher_operation_state',
      door: 'sensor.bistritsa_dishwasher_door',
      finish: 'sensor.bistritsa_dishwasher_programme_finish_time',
      progress: 'sensor.bistritsa_dishwasher_programme_progress',
    },
    {
      name: 'LG Washer',
      short: 'LG',
      kind: 'washer',
      status: 'sensor.washer_current_status',
      remaining: 'sensor.washer_remaining_time',
      total: 'sensor.washer_total_time',
    },
    {
      name: 'Miele Washer',
      short: 'Miele',
      kind: 'washer',
      status: 'sensor.washing_machine',
      phase: 'sensor.washing_machine_programme_phase',
      remaining: 'sensor.washing_machine_remaining_time',
      elapsed: 'sensor.washing_machine_elapsed_time',
      problem: 'binary_sensor.washing_machine_problem',
      door: 'binary_sensor.washing_machine_door',
      notice: 'binary_sensor.washing_machine_notification_active',
    },
    {
      name: 'Miele Dryer',
      short: 'Dryer',
      kind: 'dryer',
      status: 'sensor.tumble_dryer',
      phase: 'sensor.tumble_dryer_programme_phase',
      remaining: 'sensor.tumble_dryer_remaining_time',
      elapsed: 'sensor.tumble_dryer_elapsed_time',
      problem: 'binary_sensor.tumble_dryer_problem',
      door: 'binary_sensor.tumble_dryer_door',
      notice: 'binary_sensor.tumble_dryer_notification_active',
    },
    {
      name: 'Coffee Machine',
      short: 'Coffee',
      kind: 'coffee',
      status: 'sensor.coffee_system',
      phase: 'sensor.coffee_system_programme_phase',
      problem: 'binary_sensor.coffee_system_problem',
      notice: 'binary_sensor.coffee_system_notification_active',
      power: 'switch.coffee_system_power', // power button in the Appliances panel
      remote: 'binary_sensor.coffee_system_remote_control',
      // Miele's care counters, shown in the Appliances panel.
      counters: [
        { name: 'Descaling', entity: 'sensor.coffee_system_descaling_cycles' },
        { name: 'Degreasing', entity: 'sensor.coffee_system_degreasing_cycles' },
        { name: 'Milk pipes', entity: 'sensor.coffee_system_milk_pipework_cleaning_cycles' },
      ],
    },
  ],

  // Music tile on the home face: the speakers it can play on (Sonos can also be
  // grouped). names = how to show them. "This iPad" (radio + AirPlay) is always there.
  // assistant = the Music Assistant integration's entry ID, for Apple Music search and
  // library. Its speakers (from Music Assistant) get Search/Library; others Favourites.
  music: {
    assistant: '01M8YRF15DVRNZHSVJGXG83S73',
    speakers: [
      'media_player.sonos_living_room_2',
      'media_player.sonos_office',
      'media_player.sonos_garage',
      'media_player.homepod_mb',
      'media_player.sonos_move_2',
    ],
    // Where to read a speaker's volume when its own entity misses changes made on the speaker
    // (the HomePod's buttons and Siri reach Home Assistant only through its Apple TV entity).
    volumeFrom: {
      'media_player.homepod_mb': 'media_player.homepod_mb_apple_tv',
    },
    // Speaker models, for their icons: arc, arc-surround (Arc with surrounds and Sub), beam, one,
    // era300, move, roam, sub, homepod-mini, homepod.
    models: {
      'media_player.sonos_living_room_2': 'arc-surround', // Arc Ultra + two Era 300 + Sub 4
      'media_player.sonos_office': 'one',
      'media_player.sonos_garage': 'one',
      'media_player.sonos_move_2': 'move',
      'media_player.homepod_mb': 'homepod-mini',
    },
    names: {
      'media_player.sonos_living_room_2': 'Sonos Living Room', // the Arc, with its two Era 300 surrounds
      'media_player.sonos_office': 'Sonos Master Bedroom', // the Sonos One (it was in the office)
      'media_player.sonos_garage': 'Sonos Garage',
      'media_player.sonos_move_2': 'Sonos Garden', // the Move
      'media_player.homepod_mb': 'HomePod Office', // the HomePod mini (it was in the bedroom)
    },
  },

  // Tiles on the home face, in order. Leave empty to pick automatically
  // (thermostat, clock, camera, weather, scenes, then lights, locks…).
  favorites: [
    // 'scene.good_morning',
    // 'lock.front_door',
    // 'light.entryway',
  ],

  // Which thermostat gets the big tile on the home face (default: the first one found).
  primaryThermostat: null,

  // Thermostats that heat one big room: a single tile sets them all to the same
  // temperature and shows each one's own temperature and humidity.
  // small: true = the normal small square, with just the temperatures (best for two).
  // labels: names to show instead of the room's.
  // with: thermostats that share that small square but keep their own arrows.
  thermostatGroups: [
    {
      name: 'Living Area',
      entities: ['climate.ufh_thermostat_3', 'climate.ufh_thermostat_2', 'climate.ufh_thermostat'],
      labels: { 'climate.ufh_thermostat_3': 'TV', 'climate.ufh_thermostat': 'Fireplace' },
    },
    {
      name: 'Master Bedroom',
      small: true,
      entities: ['climate.radiator_mb_big', 'climate.radiator_thermostat_ii_m_9'],
      labels: { 'climate.radiator_mb_big': 'Big', 'climate.radiator_thermostat_ii_m_9': 'Small' },
      with: ['climate.radiator_thermostat_ii_m_8'], // Master Bathroom
    },
    {
      name: 'Second Bedroom',
      small: true,
      entities: ['climate.radiator_second_bedroom'],
      labels: { 'climate.radiator_second_bedroom': 'Bedroom' },
      with: ['climate.radiator_second_bathroom'],
    },
  ],

  // Rooms (area IDs) whose thermostats go at the end of the Climate face, in this order.
  climateLast: ['guest_bedroom', 'garage'],

  // Names for rooms that only have a temperature/humidity sensor (area ID: name).
  sensorLabels: { garden: 'Outside' },

  // Which weather entity to show (default: the first one found).
  weatherEntity: null,

  // Room order (area IDs from Settings › Areas). Unlisted rooms follow alphabetically.
  areaOrder: [],

  // TVs tile on the home face, with a remote panel. remote = the Android TV Remote entity
  // (power, keys, apps); player = its Google Cast player (what's playing); volume = a
  // soundbar to turn up and down instead of the TV's own volume.
  tvs: [
    { name: 'Living Room TV', short: 'Living Room', remote: 'remote.living_room_tv', player: 'media_player.living_room_tv', volume: 'media_player.sonos_living_room', volumeName: 'Sonos',
      // The Home Assistant app on the TV: opens apps by name (the TV refuses Android TV Remote's way).
      notify: 'notify.mobile_app_living_room_tv',
      // Sound settings of the Sonos Arc, as buttons in the remote.
      sound: [
        { name: 'Night sound', icon: 'mdi-weather-night', entity: 'switch.sonos_living_room_night_sound' },
        { name: 'Speech', icon: 'mdi-account-voice', entity: 'switch.sonos_living_room_speech_enhancement' },
        { name: 'Subwoofer', icon: 'mdi-speaker', entity: 'switch.sonos_living_room_subwoofer_enabled' },
        { name: 'Surround', icon: 'mdi-surround-sound', entity: 'switch.sonos_living_room_surround_enabled' },
      ] },
    { name: 'Viki’s TV', short: 'Viki', remote: 'remote.vikis_tv', player: 'media_player.vikis_tv_cast' },
  ],

  // Network tile on the home face, from the TP-Link Deco (TP-Link Router integration).
  // guest = the Guest Wi-Fi switches, turned on and off together.
  network: {
    internet: 'sensor.tp_link_router_wan_ipv4_address',
    connection: 'sensor.tp_link_router_connection_type',
    clients: 'sensor.tp_link_router_total_clients',
    wifi: 'sensor.tp_link_router_total_main_wifi_clients',
    wired: 'sensor.tp_link_router_total_wired_clients',
    iot: 'sensor.tp_link_router_total_iot_clients',
    guests: 'sensor.tp_link_router_total_guest_wifi_clients',
    cpu: 'sensor.tp_link_router_cpu_used',
    memory: 'sensor.tp_link_router_memory_used',
    guest: ['switch.guest_wifi_2_4g', 'switch.guest_wifi_5g', 'switch.guest_wifi_6g'],
    // The Wi-Fi networks in the panel, each with its band switches. careful: ask for a
    // second tap before turning it off (the iPad itself may be on it).
    wifiNetworks: [
      { name: 'Wi-Fi', icon: 'mdi-wifi', careful: true, clients: 'sensor.tp_link_router_total_main_wifi_clients', switches: ['switch.wifi_2_4g', 'switch.wifi_5g', 'switch.wifi_6g'] },
      { name: 'IoT Wi-Fi', icon: 'mdi-home-automation', clients: 'sensor.tp_link_router_total_iot_clients', switches: ['switch.iot_wifi_2_4g', 'switch.iot_wifi_5g', 'switch.iot_wifi_6g'] },
      { name: 'Guest Wi-Fi', icon: 'mdi-wifi-star', clients: 'sensor.tp_link_router_total_guest_wifi_clients', switches: ['switch.guest_wifi_2_4g', 'switch.guest_wifi_5g', 'switch.guest_wifi_6g'] },
    ],
    // Internet speed from Ookla's Speedtest program on the Pi (configuration.yaml), which
    // tests against a nearby server; the Deco doesn't report speed. Fast.com as a fallback.
    download: ['sensor.internet_download', 'sensor.fast_com_download'],
    upload: 'sensor.internet_upload',
    ping: 'sensor.internet_ping',
    // What's going through the router right now (UPnP), on the tile.
    traffic: { download: 'sensor.be65pro_download_speed', upload: 'sensor.be65pro_upload_speed' },
    reboot: 'button.reboot', // "Restart router" in the panel (asks for a second tap)
  },

  // Power cuts: Home Assistant stays up, but these mains-powered devices drop off together.
  // When minOut of them are unavailable at once, a bar at the top says the power is out;
  // afterwards it says when and for how long (tap × to dismiss).
  power: {
    watch: [
      'switch.shelly1g4_ccba97c491c0',
      'media_player.sonos_office',
      'media_player.sonos_living_room',
      'media_player.sonos_living_room_2',
      'climate.ufh_thermostat',
      'climate.ufh_thermostat_2',
      'climate.ufh_thermostat_3',
    ],
    minOut: 4,
    note: 'The floor heating may have gone back to 20° – check the thermostats',
  },

  // Garden weather station, on the clock face.
  weatherStation: {
    temperature: 'sensor.garden_weather_station_temperature',
    humidity: 'sensor.garden_weather_station_humidity',
    pressure: 'sensor.garden_weather_station_pressure',
    trend: 'sensor.garden_weather_station_weather_trend',
  },

  // Other battery devices, in the batteries list (tap the battery in the heating header).
  // charging = a sensor that says it's on its charger.
  batteries: [
    { name: 'Weather station', entity: 'sensor.garden_weather_station_battery' },
    { name: 'Garage door sensor', entity: 'sensor.garage_door_battery' },
    { name: 'Garden speaker', entity: 'sensor.sonos_move_2_battery', charging: 'binary_sensor.sonos_move_2_charging' },
    { name: 'Presence sensor', entity: 'sensor.bottom_stairs_sensor_battery' },
  ],

  // Shopping face: a Home Assistant to-do list.
  shoppingList: 'todo.shopping_list',

  // Health face: Apple Health numbers sent by the Home Assistant app on the iPhone
  // (Settings › Companion App › Labs › Apple Health). kind: steps (with a daily goal),
  // weight (30-day chart) or heart (today's chart).
  health: [
    { name: 'Steps', kind: 'steps', entity: 'sensor.evlampi_health_steps', goal: 10000 },
    { name: 'Weight', kind: 'weight', entity: 'sensor.evlampi_weight' },
    { name: 'Heart Rate', kind: 'heart', entity: 'sensor.evlampi_heart_rate' },
  ],

  // Entities and rooms you never want to see.
  hiddenEntities: [
    'switch.shelly1g4_ccba97c491c0', // garage opener: only through the garage tile
    'cover.garage_door', // only through the garage tile
    'binary_sensor.garage_door_last_known', // its remembered position, for the garage tile
    'media_player.unnamed_room', // Era 300 surrounds: they play with the Arc
    'media_player.unnamed_room_2',
    // Music Assistant copies of the TVs, Apple TV and Mac (not used for music)
    'media_player.living_room_tv_3',
    'media_player.living_room_tv_4',
    'media_player.vikis_tv',
    'media_player.living_room',
    'media_player.vasils_macbook_pro',
    'light.coffee_system_light', // the coffee machine's cup light: only works while it's on
    'media_player.homepod_mb_apple_tv', // the HomePod again, through the Apple TV integration: use media_player.homepod_mb
    'remote.homepod_mb_apple_tv',
  ],
  hiddenAreas: [],

  // Entities that wouldn't normally get a tile (e.g. a power sensor) but you want anyway.
  extraEntities: [],

  showCameras: true,

  // Keep the iPad screen on while the dashboard is open (wall-mounted iPads).
  keepScreenOn: false,

  // Hide accessories Home Assistant reports as unavailable ("No Response").
  // Also switchable on the iPad in Settings.
  hideUnavailable: false,

  // Leftover entities from removed/broken integrations are hidden; set true to show them.
  showOrphaned: false,

  // Name for devices that aren't assigned to an area.
  unassignedName: 'Default Room',
};
