# home-dashboard

A Home Assistant dashboard for iPad styled after **Apple HomeView**: big
liquid-glass tiles over abstract 3D wallpapers, a giant thermostat tile with
∨ ∧ arrows, an analog clock tile, a glass-digit clock face, and swipeable
faces for Climate, Lights, Security, Cameras and more.

![Home face](docs/screenshot.jpg)

![Clock face](docs/clock.jpg)

It's a plain web app (HTML, CSS and JavaScript) with no build step and no
add-ons to install. Home Assistant hosts it from its `www` folder, and it reads
your rooms and devices on its own: whatever you've assigned to an **Area** in
Home Assistant shows up in that room.

## Try it first (no setup)

Open `index.html?demo` in a browser to see it with pretend devices. From this
folder, run `python3 -m http.server 8000` and go to
<http://localhost:8000/index.html?demo>.

## Install it on Home Assistant

1. **Copy the folder into Home Assistant.** It goes in `/config/www/home-dashboard/`.
   The easiest way is the **Terminal & SSH** add-on:
   ```sh
   mkdir -p /config/www
   cd /config/www
   git clone https://github.com/vasilgichev/home-dashboard.git
   ```
   You can also use the **Samba share** or **Studio Code Server** add-on to
   copy the files in. If the `www` folder didn't exist before, restart Home
   Assistant once so it starts serving it.

2. **Open it on the iPad** in Safari:
   ```
   http://homeassistant.local:8123/local/home-dashboard/index.html
   ```
   (Use your own Home Assistant address. If you use Nabu Casa, it's
   `https://YOUR-ID.ui.nabu.casa/local/home-dashboard/index.html`.)
   You'll get the normal Home Assistant sign-in page. Sign in and you're in.

3. **Make it an app.** In Safari, tap **Share → Add to Home Screen**. It opens
   full screen with no browser bars, and has its own Home icon.

To update later: `cd /config/www/home-dashboard && git pull`, then reopen the dashboard.
When you change any file yourself, also change the number in `version.txt`, or
browsers may keep using their old copy for up to a month.

### Other ways to open it

- **Inside the Home Assistant app/sidebar:** Settings → Dashboards → Add
  Dashboard → **Webpage**, and enter `/local/home-dashboard/index.html`. It
  reuses your Home Assistant sign-in automatically.
- **With a long-lived access token** (handy for a wall-mounted iPad that should
  never ask you to sign in): in Home Assistant open your profile → Security →
  Long-lived access tokens → Create token. Then on the dashboard tap **•••**
  and paste it into Settings. The token is stored only on that iPad.

## Using it

The screen is a row of **faces** you swipe between, like HomeView:

1. **Clock**: giant glass digits over the wallpaper (or your photos), with the date and weather.
2. **Home**: the big thermostat, an analog clock, a camera, weather, scenes and
   your most-used accessories, sized to fill exactly one screen.
3. **Climate**: every thermostat as a big tile, plus each room's temperature and humidity.
4. **Lights**: every light in the house, with an **All Off** tile.
5. **Security**: locks, garage doors, door/window/motion/smoke sensors.
6. **Cameras**: up to nine live snapshots.
7. **Speakers & TVs**, **Water** (valves, leak sensors) and **Other** (switches,
   blinds, everything else). Faces with nothing in them don't appear.

Each tile shows the room and its state, e.g. "Kitchen · 80%". Prefer one face
per room? Add `'rooms'` to `faces` in `config.js`.

| Action | What happens |
| --- | --- |
| **Swipe** left/right, or tap the icons at the bottom | Move between faces |
| **Tap** a tile | Turns it on/off (lights, switches, fans, blinds, media, scenes) |
| **Long-press** a tile | Opens its full controls (brightness, colour, position, volume…) |
| **∨ ∧** on the thermostat | Lower/raise the temperature; tap the number for full controls |
| Tap the **clock face** | Goes to the Home face |
| Touch the screen, then **⊞** (top right) | List of all faces to jump to |
| Touch the screen, then **•••** | Settings: server address, token, wallpaper, demo mode |

After two minutes without a touch it drifts back to the clock face (change
`startFace` / `idleSeconds` in `config.js`).

Locks and thermostats always open their controls instead of toggling straight
away, so the front door can't be unlocked by a stray tap.

Supported: lights (brightness, colour temperature, colour), switches and
outlets, input booleans, fans, covers/blinds/curtains/garage doors, locks,
thermostats, media players and TVs, valves, door/window/motion/leak/smoke
sensors, scenes, and cameras. Temperature and humidity sensors appear in each
room's summary line.

## Customising

Edit `config.js`. Everything is optional:

```js
window.DASHBOARD_CONFIG = {
  wallpaper: 'starlight',          // starlight | silver | sage | rose | spacegray | an image URL
  photos: ['/local/photos/beach.jpg'],  // picture-frame photos behind the clock
  faces: ['clock', 'home', 'climate', 'lights', 'security', 'cameras', 'media', 'water', 'other'],
  startFace: 'clock',              // where it returns when idle
  idleSeconds: 120,
  favorites: ['scene.good_morning', 'lock.front_door', 'light.entryway'],
  primaryThermostat: 'climate.living_room',
  thermostatGroups: [               // several thermostats as one tile
    { name: 'Living Area', entities: ['climate.living_room', 'climate.kitchen'] },
  ],
  areaOrder: ['living_room', 'kitchen', 'bedroom'],
  hiddenEntities: ['switch.some_helper'],
  keepScreenOn: true,              // for a wall-mounted iPad
};
```

`homeShows: 'heating'` fills the Home face with the thermostats and temperature
sensors instead.

`favorites` sets exactly which tiles are on the Home face. Without it, the face
picks them for you.

To use your own wallpaper, put the image in the folder and set
`wallpaper: '/local/home-dashboard/my-wallpaper.jpg'`.

Tips:
- Names are shortened inside rooms: "Kitchen Pendants" in the Kitchen shows as
  "Pendants", just like Apple Home.
- Entities that are hidden, disabled, or marked as config/diagnostic in Home
  Assistant are left out.
- Devices with no area go into "Default Room".

## "No Response" on tiles

That's Home Assistant saying the device is **unavailable**: the dashboard shows
exactly what Home Assistant reports. Open **•••** → Settings to see which
ones, with their entity IDs.
Then in Home Assistant check **Settings → Devices & services** for an
integration showing an error, or a device that's offline or out of battery.

Leftover entities from integrations that were removed are hidden
automatically. To hide every unavailable device, turn on **Hide accessories
that aren't responding** in Settings.

## Hosting it somewhere other than Home Assistant

If the dashboard is served from a different address than Home Assistant, set
`hassUrl` in `config.js` (or in Settings) and allow that address in Home
Assistant's `configuration.yaml`:

```yaml
http:
  cors_allowed_origins:
    - https://your-dashboard-address
```

Both must use the same scheme: an `https` page can't talk to an `http` Home
Assistant.

## Files

```
index.html          page shell
config.js           your settings
css/style.css       the HomeView look (liquid glass tiles, clock face)
js/app.js           faces, tiles, rooms, clock
js/wallpaper.js     the abstract 3D wallpapers
js/sheet.js         full-screen controls (slider, dial, media, camera)
js/model.js         icons, colours and status text for each device type
js/ha.js            Home Assistant connection and sign-in
js/demo.js          pretend home for ?demo
vendor/mdi/         Material Design Icons (bundled, works offline)
tests/              browser tests with a pretend Home Assistant
```

Run the tests with `python3 tests/run.py` (needs Python and Chrome), or open
`tests/` in a browser while the folder is served. GitHub runs them on every change.

This project isn't affiliated with Apple. It is inspired by the general look of
HomeView and the Home app; the icons are Material Design Icons, the same set Home Assistant uses.
