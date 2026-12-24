const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const sea = read('HeroSea.jsx');
const css = read('colors_and_type.css');

test('build.js lists HeroSea.jsx before SubsurfaceHero.jsx', () => {
  const build = read('build.js');
  const sea = build.indexOf("'HeroSea.jsx'");
  assert.ok(sea > 0 && sea < build.indexOf("'SubsurfaceHero.jsx'"));
});

test('the shader has no lamp loop: the platform draws the lamp reflections', () => {
  assert.ok(!/uLights/.test(sea), 'no uLights');
  assert.match(sea, /OES_standard_derivatives/);
});

test('the sea loop is capped and stops when it is not seen', () => {
  assert.match(sea, /HERO_SEA_FRAME_MS = 1000 \/ 30/);
  assert.match(sea, /HERO_SEA_DPR_CAP = 2/);
  assert.match(sea, /new IntersectionObserver/);
  assert.match(sea, /document\.hidden/);
  assert.match(sea, /prefers-reduced-motion: reduce/);
  assert.match(sea, /new ResizeObserver/);
  assert.match(sea, /webglcontextlost/);
  assert.match(sea, /loseContext/);
});

test('the SVG fallback exists and both sea outputs are hidden from screen readers', () => {
  assert.match(sea, /HeroSeaSvg/);
  assert.match(sea, /setMode\('svg'\)/);
  assert.match(sea, /<canvas[^>]*aria-hidden="true"/);
  assert.match(sea, /className="hero-sea" data-sea=\{mode\} aria-hidden="true"/);
});

test('the sea strip and the horizon use --hero-sea-h', () => {
  assert.match(css, /--hero-sea-h: max\(102px, 9vh\)/);
  assert.match(css, /@media \(max-width: 860px\) \{[^@]*--hero-sea-h: 52px/);
  assert.match(css, /\.hero-sea \{[^}]*height: var\(--hero-sea-h\)/);
  assert.match(css, /\.hero-horizon \{[^}]*bottom: var\(--hero-sea-h\)/);
});

test('the moon and the sun stay between the text and 95.5 percent, and the beacons blink together', () => {
  assert.match(css, /--sky-east: min\(88%, 6% \+ 700px\)/);
  assert.match(css, /95\.5% \* var\(--moon-x, 1\) - var\(--moon-size\) \/ 2\)/);
  assert.match(css, /95\.5% \* var\(--sun-x, 1\) - var\(--moon-size\) \/ 2\)/);
  assert.match(css, /\.hero-beacon \{[^}]*animation: hero-beacon 2s steps\(1\) infinite/);
});

test('the default weather exists and reaches the uniforms', () => {
  const start = sea.indexOf('const HERO_WEATHER_DEFAULT');
  const end = sea.indexOf('// The shader.');
  const apply = sea.slice(sea.indexOf('const heroSeaApplyWeather'), sea.indexOf('// The centre of the moon'));
  const context = { heroWeatherSide: () => -1 };
  vm.runInNewContext(sea.slice(start, end) + '\nthis.weather = HERO_WEATHER_DEFAULT;\n' + apply + '\nthis.apply = heroSeaApplyWeather;', context);
  assert.deepEqual({ ...context.weather }, { wind: 6, cloud: 0.35, fog: 0, moon: 1, rain: 0.5, waves: 1.2, period: 6.25, current: 0.6, currentDir: 214 });
  const sent = {};
  const gl = { uniform1f: (name, value) => { sent[name] = value; }, uniform3fv: (name, value) => { sent[name] = [...value]; } };
  context.apply(gl, { uWind: 'wind', uMoon: 'moon', uFog: 'fog', uLight: 'light', uPeriod: 'period', uSwell: 'swell', uBreaks: 'breaks', uSide: 'side', uDay: 'day', uFar: 'far', uSea: 'sea', uNear: 'near', uRipple: 'ripple', uPath: 'path', uHaze: 'haze' }, context.weather);
  // Without tones the sea has the night colours of the approved look.
  assert.deepEqual([sent.far, sent.sea, sent.near, sent.day], [[0.169, 0.259, 0.388], [0.071, 0.133, 0.231], [0.016, 0.039, 0.082], 0]);
  for (const name of ['far', 'sea', 'near', 'ripple', 'path', 'haze', 'day']) delete sent[name];
  assert.deepEqual(sent, { wind: 6, moon: 1, fog: 0, light: 1, period: 6.25, swell: 0.7, breaks: 0, side: 1 });
  assert.match(sea, /HeroSea = \(\{ weather = HERO_WEATHER_DEFAULT \}\)/);
});
