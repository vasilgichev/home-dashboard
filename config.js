// Dashboard settings. Everything here is optional.
// NOTE: this file is publicly readable, so never put an access token in it.
// Tokens are entered in the dashboard's Settings (••• button) and stay on the iPad.

window.DASHBOARD_CONFIG = {
  // Name shown at the top, like "My Home" in Apple Home.
  title: 'My Home',

  // Leave empty when the dashboard is served by Home Assistant itself
  // (/local/home-dashboard/). Otherwise e.g. 'http://homeassistant.local:8123'.
  hassUrl: '',

  // 'sunrise' | 'ocean' | 'dusk' | 'forest' | 'graphite', or an image URL
  // such as '/local/home-dashboard/wallpaper.jpg'.
  wallpaper: 'sunrise',

  // Shown first on the home screen. Entity IDs, in order.
  favorites: [
    // 'light.living_room_ceiling',
    // 'lock.front_door',
  ],

  // Room order (area IDs from Settings › Areas). Unlisted rooms follow alphabetically.
  areaOrder: [
    // 'living_room', 'kitchen', 'bedroom',
  ],

  // Entities and rooms you never want to see.
  hiddenEntities: [],
  hiddenAreas: [],

  // Entities that wouldn't normally get a tile (e.g. a power sensor) but you want anyway.
  extraEntities: [],

  // Show camera snapshots on the home screen.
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
