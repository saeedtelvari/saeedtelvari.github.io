// HeroLight.js - the daylight of the hero: the real sun and moon over the North Sea point, and the colours they give.
// The functions are pure, except heroLightWatch. No network: the position of the sun and of the moon comes from the time.
// The scene looks south, because the sun and the moon are in the south there. East is on the left and west is on the right,
// so the sun rises on the left part of the open sky and sets on the right part.
//
// Debug override (see also HeroWeather.js): "#time=14:30" sets the time in UTC and "&date=2026-06-21" sets the day.

const HERO_LIGHT_RAD = Math.PI / 180;
const heroLightClamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const heroLightSmooth = (low, high, value) => { const t = heroLightClamp((value - low) / (high - low)); return t * t * (3 - 2 * t); };

// ---- the sky positions. Low-precision formulas of the Astronomical Almanac: the sun to 0.01 degree, the moon to about 0.5 degree.
const heroLightDays = date => date.getTime() / 86400000 - 10957.5; // days from 2000-01-01 12:00 UTC

// The altitude and the azimuth (from north, clockwise) of a point on the sky, in degrees.
const heroLightHorizontal = (days, eclipticLon, eclipticLat, place) => {
  const { sin, cos, atan2, asin } = Math, rad = HERO_LIGHT_RAD;
  const tilt = (23.439 - 0.00000036 * days) * rad, l = eclipticLon * rad, b = eclipticLat * rad;
  const ra = atan2(sin(l) * cos(tilt) - Math.tan(b) * sin(tilt), cos(l));
  const dec = asin(sin(b) * cos(tilt) + cos(b) * sin(tilt) * sin(l));
  const hour = (280.46061837 + 360.98564736629 * days + place.lon) * rad - ra, lat = place.lat * rad;
  const alt = asin(sin(lat) * sin(dec) + cos(lat) * cos(dec) * cos(hour));
  const az = atan2(sin(hour), cos(hour) * sin(lat) - Math.tan(dec) * cos(lat)) / rad + 180;
  return { alt: alt / rad, az: ((az % 360) + 360) % 360 };
};
const heroLightSun = (date, place) => {
  const d = heroLightDays(date), g = (357.529 + 0.98560028 * d) * HERO_LIGHT_RAD;
  return heroLightHorizontal(d, 280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g), 0, place);
};
const heroLightMoon = (date, place) => {
  const d = heroLightDays(date), rad = HERO_LIGHT_RAD, sin = Math.sin;
  const m = (134.963 + 13.064993 * d) * rad, f = (93.272 + 13.22935 * d) * rad;
  const e = (297.85 + 12.190749 * d) * rad, g = (357.529 + 0.98560028 * d) * rad;
  const lon = 218.316 + 13.176396 * d + 6.289 * sin(m) + 1.274 * sin(2 * e - m) + 0.658 * sin(2 * e) + 0.214 * sin(2 * m) - 0.186 * sin(g);
  const place3d = heroLightHorizontal(d, lon, 5.128 * sin(f), place);
  return { ...place3d, alt: place3d.alt - 0.95 * Math.cos(place3d.alt * rad) }; // the moon is near, so the place on the earth lowers it
};

// The place of a disc in the drawing. across: 0 at the left end of the open sky (east), 1 at the right end (west).
// up: the height over the horizon as a share of the sky. The scale is not linear, so a high sun stays in the picture.
const heroLightPlace = ({ alt, az }) => ({
  across: heroLightClamp((az - 90) / 180),
  up: alt >= 0 ? 0.74 * (1 - Math.exp(-alt / 20)) : 0.04 * Math.max(alt, -4),
});

// ---- the colours. Each row is one height of the sun in degrees. The rows in between are mixed.
// top, mid, low: the sky. veil: the calm side behind the text. far, sea, near: the water. ripple: the strokes on it.
// lit, body, shade: the clouds. deep0, deep1: the water below the waves. haze: the fog. glow: the light around a low sun.
const HERO_LIGHT_NAMES = ['top', 'mid', 'low', 'veil', 'far', 'sea', 'near', 'ripple', 'lit', 'body', 'shade', 'deep0', 'deep1', 'haze', 'glow'];
const HERO_LIGHT_CLEAR = [
  [-14, '070d1a 111e32 253449 080e1c 2b4263 12223b 040a15 86a6cc a1b6cd 23324a 131d31 15344f 0a1a2c 6e84a0 5a6f8c'],
  [-8, '0c1730 1f3553 4a5d77 0b1528 3a516f 182c47 070f1d 94aecb a0aec4 34455f 1d2a41 17394f 0b1e30 7c8ea3 8a8794'],
  [-3, '182c4e 41587a 878b99 122039 616e83 263c56 0b1828 b0b6c2 c6aca3 5a6379 333f56 1b435b 0d2638 98a1ab cba58e'],
  [2, '264670 5d7b9b b3b3b1 1b324e 87939f 38546c 12283a d3cfc8 f0dbc6 96989f 646f80 23536b 103245 b4babd ecc9a2'],
  [9, '2c557f 6390b1 b7c8d0 1f3f60 8fa8b6 3c6077 153345 dbe6ec fffaf0 bccbd5 8fa3b2 2a667c 133b4e c6cdd0 f6e4c4'],
  [30, '2a5c8c 5c93bb b4d0de 1f456b 88abbd 356681 12394e e2eef4 ffffff c6d5de 9cb0bf 2f7186 144053 d0d7da ffffff'],
];
const HERO_LIGHT_GREY = [
  [-14, '0b1322 142033 243246 090f1b 223348 101c2f 040913 7f98b5 7488a0 1f2c40 121b2c 132e45 091828 6e84a0 5a6f8c'],
  [-8, '101a2b 1f2d41 35465b 0d1624 2f4154 16253a 060d18 8a9fb5 7f8fa2 2d3a4b 1a2534 163449 0a1c2c 7c8ea3 7a828c'],
  [-3, '1d2a3c 3a4959 5f6c78 172230 4f5c69 243441 0b151f a3aeb8 929ba3 4b5661 303a45 1c3d4f 0d2432 98a1ab a99c92'],
  [2, '3d4c59 626f7b 929da4 25323e 6f7c85 35464f 13212b bcc5ca adb5ba 707b83 505b64 274c5b 12303d b4babd c9bfb0'],
  [9, '52646f 7e8e98 b1bcc2 2f3e4b 84929a 435660 1a2d38 cdd6da c5ccd0 8c979e 6c7880 325b68 173844 c6cdd0 dcd8cc'],
  [30, '5f727f 8b9ba6 bfc9ce 344652 92a1a7 4b616a 1d343e d6dfe2 d3d9dc 9aa5ab 78858c 3a6571 1b3f4a d0d7da e6e6e0'],
];
const heroLightRgb = hex => [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
const heroLightMix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t);
const heroLightRow = (rows, alt) => {
  let i = 0;
  while (i < rows.length - 2 && alt > rows[i + 1][0]) i++;
  const t = heroLightClamp((alt - rows[i][0]) / (rows[i + 1][0] - rows[i][0]));
  const a = rows[i][1].split(' '), b = rows[i + 1][1].split(' ');
  return a.map((hex, k) => heroLightMix(heroLightRgb(hex), heroLightRgb(b[k]), t));
};
// The palette for a height of the sun. grey is 0 for a clear sky and 1 for a closed cloud deck.
const heroLightPalette = (alt, grey = 0) => {
  const clear = heroLightRow(HERO_LIGHT_CLEAR, alt), dull = heroLightRow(HERO_LIGHT_GREY, alt);
  return Object.fromEntries(HERO_LIGHT_NAMES.map((name, i) => [name, heroLightMix(clear[i], dull[i], grey)]));
};

// How much the clouds close the sky, 0..1. Low cloud closes it, high cloud is thin. Rain, snow and fog also close it.
const heroLightGrey = weather => {
  const cloud = weather.cloud || 0, low = weather.cloudLow === undefined ? cloud : weather.cloudLow;
  const closed = 1 - (1 - low) * (1 - 0.9 * (weather.cloudMid || 0)) * (1 - 0.35 * (weather.cloudHigh || 0));
  const wet = Math.max(weather.live === false ? 0 : weather.rain || 0, weather.snow || 0, weather.fog || 0);
  return Math.max(heroLightSmooth(0.4, 0.95, closed), wet > 0 ? 0.7 + 0.3 * wet : 0);
};

// The word for the time of the day. The sun stands in the east before noon.
const heroLightWord = sun => (sun.alt >= 0 ? 'day' : sun.alt < -12 ? 'night' : sun.az < 180 ? 'dawn' : 'dusk');

// Everything that the sky, the sea and the platform read. moonPlace can replace the real moon (the debug override).
const heroLightSky = (date, weather, place, moonPlace = null) => {
  const sun = heroLightSun(date, place), moon = moonPlace || heroLightMoon(date, place);
  const grey = heroLightGrey(weather), fog = weather.fog || 0;
  const day = heroLightSmooth(-8, 7, sun.alt), dark = 1 - heroLightSmooth(-14, -5, sun.alt);
  // A low sun is weaker than a high sun. Cloud and fog hide both.
  const sunlight = heroLightSmooth(-1, 3, sun.alt) * (1 - 0.95 * grey) * (fog > 0 ? 0 : 1);
  return {
    sun, moon, grey, day, dark, sunlight,
    word: heroLightWord(sun),
    source: sun.alt > -1 ? 'sun' : 'moon',
    moonUp: heroLightSmooth(-0.6, 2, moon.alt),
    // The lamps go off in daylight. They stay on in dull weather.
    lamps: 1 - heroLightSmooth(-4, 5, sun.alt) * (1 - 0.35 * grey - 0.35 * fog * (1 - grey)),
    // A soft light on the horizon near a low sun. It is weak on purpose: the scene stays calm.
    glow: heroLightSmooth(-11, -1, sun.alt) * (1 - 0.8 * heroLightSmooth(2, 22, sun.alt)) * (1 - 0.85 * grey),
    colours: heroLightPalette(sun.alt, grey),
  };
};

// The custom properties for the hero section. The drawings read them, so nothing builds again when the light changes.
const heroLightVars = sky => {
  const c = sky.colours, round = value => Math.round(value * 1000) / 1000;
  const css = colour => `rgb(${colour.map(Math.round).join(' ')})`, bare = colour => colour.map(Math.round).join(' ');
  const sun = heroLightPlace(sky.sun), moon = heroLightPlace(sky.moon), half = heroLightMix(c.lit, c.body, 0.6);
  return {
    '--wx-top': css(c.top), '--wx-mid': css(c.mid), '--wx-low': css(c.low), '--wx-veil': bare(c.veil),
    '--wx-far': css(c.far), '--wx-sea': css(c.sea), '--wx-near': css(c.near), '--wx-ripple': css(c.ripple),
    '--wx-cloud-1': css(c.lit), '--wx-cloud-2': css(half), '--wx-cloud-3': css(c.body),
    '--wx-cloud-4': css(heroLightMix(c.shade, half, 0.45)), '--wx-cloud-5': css(c.shade),
    '--wx-deep-0': css(c.deep0), '--wx-deep-1': css(c.deep1), '--wx-haze': bare(c.haze), '--wx-glow': bare(c.glow),
    '--wx-day': `${round(100 * sky.day * (1 - 0.2 * sky.grey))}%`,
    '--wx-lamps': round(sky.lamps), '--wx-light': round(sky.day),
    '--wx-glow-op': round(sky.glow),
    '--wx-sun-op': round(heroLightSmooth(-2, 0.5, sky.sun.alt) * (1 - heroLightSmooth(0.35, 0.8, sky.grey)) * (sky.sunlight > 0 || sky.sun.alt < 0 ? 1 : 0)),
    '--sun-x': round(sun.across), '--sun-y': round(sun.up), '--moon-x': round(moon.across), '--moon-y': round(moon.up),
  };
};

// The same colours for the shader, 0..1. The path on the water is white under the moon and warm under a low sun.
const heroLightTones = sky => {
  const unit = colour => colour.map(value => Math.round(value / 255 * 1000) / 1000), c = sky.colours;
  const path = sky.source === 'moon' ? [0.93, 0.96, 0.99] : unit(heroLightMix(c.glow, [255, 255, 255], 0.35));
  return { far: unit(c.far), sea: unit(c.sea), near: unit(c.near), ripple: unit(c.ripple), haze: unit(c.haze), path, day: Math.round(sky.day * 1000) / 1000 };
};

// ---- the steel. Each drawing keeps its night colour. In daylight it mixes with a lighter and greyer colour.
const heroToneDay = hex => {
  const rgb = heroLightRgb(hex.slice(1)), luma = 0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2];
  return `#${rgb.map(value => Math.round(Math.min(246, 50 + 1.1 * (value + (luma - value) * 0.45))).toString(16).padStart(2, '0')).join('')}`;
};
const heroTone = (night, day = heroToneDay(night)) => `color-mix(in srgb, ${day} var(--wx-day, 0%), ${night})`;

// ---- the time. The override comes from the page address, for tests and for the preview.
const heroLightOverride = hash => {
  const query = new URLSearchParams(String(hash || '').replace(/^#/, '')), time = /^(\d{1,2}):(\d{2})$/.exec(query.get('time') || '');
  const day = /^\d{4}-\d{2}-\d{2}$/.test(query.get('date') || '') ? query.get('date') : null;
  if (!time && !day) return null;
  const date = new Date(`${day || new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  if (isNaN(date)) return null;
  date.setUTCMinutes(time ? Number(time[1]) * 60 + Number(time[2]) : 720);
  return date;
};
const heroLightNow = win => heroLightOverride(win.location && win.location.hash) || new Date();

// The light follows the clock while the page stays open: one step per minute, and only in a visible tab.
const HERO_LIGHT_STEP_MS = 60000;
const heroLightWatch = (onTime, win = window) => {
  const step = () => { if (!win.document.hidden) onTime(heroLightNow(win)); };
  const timer = win.setInterval(step, HERO_LIGHT_STEP_MS);
  win.document.addEventListener('visibilitychange', step);
  win.addEventListener('hashchange', step);
  return () => {
    win.clearInterval(timer);
    win.document.removeEventListener('visibilitychange', step);
    win.removeEventListener('hashchange', step);
  };
};
