# home-dashboard

A Home Assistant dashboard for iPad that looks and works like Apple's Home app:
frosted-glass tiles on a blurred wallpaper, category buttons (Climate, Lights,
Security, Speakers & TVs, Water), a sidebar of rooms, and full-screen controls
with the big pill slider and thermostat dial.

![Home screen](docs/screenshot.jpg)

![Thermostat controls](docs/thermostat.jpg)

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

To update later: `cd /config/www/home-dashboard && git pull`.

### Other ways to open it

- **Inside the Home Assistant app/sidebar:** Settings → Dashboards → Add
  Dashboard → **Webpage**, and enter `/local/home-dashboard/index.html`. It
  reuses your Home Assistant sign-in automatically.
- **With a long-lived access token** (handy for a wall-mounted iPad that should
  never ask you to sign in): in Home Assistant open your profile → Security →
  Long-lived access tokens → Create token. Then on the dashboard tap **•••**
  and paste it into Settings. The token is stored only on that iPad.

## Using it

| Action | What happens |
| --- | --- |
| Tap a tile's **icon** | Turns it on/off (lights, switches, fans, blinds, media) |
| Tap a tile's **name** | Opens its full controls (brightness, colour, position, thermostat, volume…) |
| **Long-press** a tile | Also opens full controls |
| Tap a **category** button | Shows only that category, grouped by room |
| Tap a **room name** | Opens that room |
| **•••** (top right) | Settings: server address, token, wallpaper, demo mode |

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
  title: 'My Home',
  wallpaper: 'sunrise',            // sunrise | ocean | dusk | forest | graphite | an image URL
  favorites: ['light.living_room_ceiling', 'lock.front_door'],
  areaOrder: ['living_room', 'kitchen', 'bedroom'],
  hiddenEntities: ['switch.some_helper'],
  hiddenAreas: ['garage'],
  extraEntities: ['sensor.power_usage'],
  keepScreenOn: true,              // for a wall-mounted iPad
};
```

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
exactly what Home Assistant reports. Tap the "accessories not responding" line
under the title (or open **•••**) to see which ones, with their entity IDs.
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
css/style.css       the Apple Home look
js/app.js           layout, tiles, rooms, categories
js/sheet.js         full-screen controls (slider, dial, media, camera)
js/model.js         icons, colours and status text for each device type
js/ha.js            Home Assistant connection and sign-in
js/demo.js          pretend home for ?demo
vendor/mdi/         Material Design Icons (bundled, works offline)
```

This project isn't affiliated with Apple. It recreates the general look of
the Home app; the icons are Material Design Icons, the same set Home Assistant uses.
