// Abstract 3D-shape wallpapers in the HomeView colour families.
// Generated as SVG so they're crisp on any screen and need no image files.

// Load model.js under the same version number as this file, so a month-old cached
// copy can never pair with a new wallpaper.js after an update.
const { cssUrl } = await import(`./model.js${new URL(import.meta.url).search}`);

export const WALLPAPERS = {
  starlight: { label: 'Starlight', bg: ['#ece3d4', '#b8a68d'], light: '#fbf6ee', mid: '#d6c6ae', dark: '#8c785f', shadow: '#5b4a36' },
  silver: { label: 'Silver', bg: ['#eceef2', '#aeb3bd'], light: '#ffffff', mid: '#d3d6dd', dark: '#8d929c', shadow: '#4a4f58' },
  sage: { label: 'Green', bg: ['#2f8473', '#123f37'], light: '#7cc7b3', mid: '#2f8a77', dark: '#0f3b33', shadow: '#041a16' },
  rose: { label: 'Rose Pink', bg: ['#f3cdc7', '#c98d89'], light: '#fff0ec', mid: '#e8b0a9', dark: '#a9625f', shadow: '#5e2f2e' },
  spacegray: { label: 'Space Gray', bg: ['#45464d', '#17181b'], light: '#8a8c95', mid: '#4a4b52', dark: '#1a1b1f', shadow: '#000000' },
};

export function wallpaperSvg(name) {
  const p = WALLPAPERS[name] || WALLPAPERS.starlight;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1200" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.bg[0]}"/><stop offset="1" stop-color="${p.bg[1]}"/></linearGradient>
    <linearGradient id="a" x1="0.1" y1="0" x2="0.9" y2="1"><stop offset="0" stop-color="${p.light}"/><stop offset="0.55" stop-color="${p.mid}"/><stop offset="1" stop-color="${p.dark}"/></linearGradient>
    <linearGradient id="b" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.light}"/><stop offset="1" stop-color="${p.mid}"/></linearGradient>
    <radialGradient id="s" cx="0.34" cy="0.3" r="0.8"><stop offset="0" stop-color="${p.light}"/><stop offset="0.5" stop-color="${p.mid}"/><stop offset="1" stop-color="${p.dark}"/></radialGradient>
    <linearGradient id="r" x1="0" y1="0" x2="1" y2="0.6"><stop offset="0" stop-color="${p.dark}"/><stop offset="0.5" stop-color="${p.light}"/><stop offset="1" stop-color="${p.mid}"/></linearGradient>
    <filter id="sh" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="34" stdDeviation="38" flood-color="${p.shadow}" flood-opacity="0.38"/></filter>
  </defs>
  <rect width="1600" height="1200" fill="url(#bg)"/>
  <circle cx="0" cy="0" r="470" fill="url(#b)" filter="url(#sh)"/>
  <circle cx="1330" cy="170" r="560" fill="url(#a)" filter="url(#sh)"/>
  <circle cx="230" cy="1180" r="470" fill="none" stroke="url(#r)" stroke-width="230" filter="url(#sh)"/>
  <circle cx="860" cy="690" r="290" fill="url(#s)" filter="url(#sh)"/>
  <path d="M1600 1200 L1600 760 A440 440 0 0 0 1160 1200 Z" fill="url(#a)" filter="url(#sh)"/>
  <circle cx="1170" cy="980" r="110" fill="url(#s)" filter="url(#sh)"/>
</svg>`;
}

const looksLikeUrl = (s) => typeof s === 'string' && /[/.]/.test(s);

export function wallpaperCss(name) {
  if (looksLikeUrl(name) && !WALLPAPERS[name]) return `${cssUrl(name)} center / cover no-repeat`;
  if (!WALLPAPERS[name]) name = 'starlight'; // old or unknown names
  return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(wallpaperSvg(name))}") center / cover no-repeat`;
}

/** Light wallpapers need a slightly darker glass so white text stays readable. */
export function isLightWallpaper(name) {
  if (looksLikeUrl(name)) return false;
  return ['starlight', 'silver', 'rose'].includes(WALLPAPERS[name] ? name : 'starlight');
}
