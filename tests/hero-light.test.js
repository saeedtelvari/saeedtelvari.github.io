// The daylight of the hero: the real sun and moon over the North Sea point, the colours and the clock.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const source = read('HeroLight.js');
const css = read('colors_and_type.css');
const hero = read('SubsurfaceHero.jsx');
const sea = read('HeroSea.jsx');
const L = new Function(`${source}
return { heroLightSun, heroLightMoon, heroLightPlace, heroLightPalette, heroLightGrey, heroLightWord, heroLightSky, heroLightVars, heroLightTones,
  heroToneDay, heroTone, heroLightOverride, heroLightNow, heroLightWatch, HERO_LIGHT_NAMES, HERO_LIGHT_STEP_MS };`)();
const PLACE = { lat: 57.5, lon: 2.5 };
const at = text => new Date(`${text}:00Z`);
const CLEAR = { cloud: 0, fog: 0, rain: 0, live: true }, DULL = { cloud: 1, fog: 0, rain: 0, live: true };

// The first minute of the day when the body crosses the horizon in the given direction. The horizon has the usual refraction.
const crossing = (body, day, up, horizon) => {
  let before = null;
  for (let m = 0; m < 1440; m++) {
    const over = body(new Date(Date.parse(`${day}T00:00:00Z`) + m * 60000), PLACE).alt > horizon;
    if (before !== null && over !== before && over === up) return m;
    before = over;
  }
  return null;
};
const minutes = text => Number(text.slice(0, 2)) * 60 + Number(text.slice(3));

test('the sun rises and sets at the published times', () => {
  // Open-Meteo and the US Naval Observatory, 57.5 N 2.5 E, UTC.
  for (const [day, rise, set] of [['2026-12-23', '08:31', '15:07'], ['2026-03-20', '05:52', '18:03'], ['2026-06-21', '02:51', '20:52']]) {
    assert.ok(Math.abs(crossing(L.heroLightSun, day, true, -0.833) - minutes(rise)) <= 2, `sunrise ${day}`);
    assert.ok(Math.abs(crossing(L.heroLightSun, day, false, -0.833) - minutes(set)) <= 2, `sunset ${day}`);
  }
});

test('the moon rises and sets within 6 minutes of the US Naval Observatory', () => {
  assert.ok(Math.abs(crossing(L.heroLightMoon, '2026-12-23', true, -0.583) - minutes('13:39')) <= 6);
  assert.ok(Math.abs(crossing(L.heroLightMoon, '2026-12-23', false, -0.583) - minutes('08:42')) <= 6);
});

test('the sun goes from the left (east) to the right (west) and is highest at noon', () => {
  const morning = L.heroLightPlace(L.heroLightSun(at('2026-12-23T09:30'), PLACE)), noon = L.heroLightPlace(L.heroLightSun(at('2026-12-23T11:50'), PLACE)), evening = L.heroLightPlace(L.heroLightSun(at('2026-12-23T14:30'), PLACE));
  assert.ok(morning.across < noon.across && noon.across < evening.across);
  assert.ok(noon.up > morning.up && noon.up > evening.up);
  const summer = L.heroLightPlace(L.heroLightSun(at('2026-06-21T12:00'), PLACE));
  assert.ok(summer.up > noon.up && summer.up < 0.75, 'a high sun stays in the picture');
});

test('the night keeps the approved colours', () => {
  const night = L.heroLightPalette(-40, 0);
  assert.deepEqual(night.top, [7, 13, 26]);
  assert.deepEqual(night.mid, [17, 30, 50]);
  assert.deepEqual(night.low, [37, 52, 73]);
  assert.deepEqual(night.veil, [8, 14, 28]);
  assert.deepEqual(night.near, [4, 10, 21]);
});

test('every height of the sun gives a full palette, and the sky gets lighter as the sun goes up', () => {
  const sum = colour => colour.reduce((a, b) => a + b, 0);
  for (const grey of [0, 0.5, 1]) {
    let last = 0;
    for (let alt = -20; alt <= 60; alt += 1) {
      const palette = L.heroLightPalette(alt, grey);
      for (const name of L.HERO_LIGHT_NAMES) assert.ok(palette[name].length === 3 && palette[name].every(v => v >= 0 && v <= 255), `${name} at ${alt}`);
      assert.ok(sum(palette.top) >= last - 1, `top at ${alt}`);
      last = sum(palette.top);
    }
  }
});

test('the light text keeps its contrast on the calm side of the sky at every hour', () => {
  const lin = v => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  for (const grey of [0, 1]) for (let alt = -20; alt <= 60; alt += 2) {
    assert.ok((lum([232, 237, 242]) + 0.05) / (lum(L.heroLightPalette(alt, grey).veil) + 0.05) > 7, `veil at ${alt}`);
  }
});

test('cloud, rain, snow and fog close the sky; thin high cloud does not', () => {
  assert.equal(L.heroLightGrey(CLEAR), 0);
  assert.equal(L.heroLightGrey(DULL), 1);
  assert.ok(L.heroLightGrey({ cloud: 1, cloudLow: 0, cloudMid: 0, cloudHigh: 1, live: true }) < 0.1);
  assert.ok(L.heroLightGrey({ cloud: 0.4, rain: 0.5, live: true }) > 0.7);
  assert.equal(L.heroLightGrey({ cloud: 0.35, rain: 0.5, live: false }), 0, 'the typical weather keeps its broken cloud');
});

test('the lamps, the stars and the source of the light follow the sun', () => {
  const noon = L.heroLightSky(at('2026-06-21T12:00'), CLEAR, PLACE), night = L.heroLightSky(at('2026-12-23T23:00'), CLEAR, PLACE);
  assert.equal(noon.lamps, 0);
  assert.equal(noon.dark, 0);
  assert.equal(noon.source, 'sun');
  assert.equal(noon.word, 'day');
  assert.equal(night.lamps, 1);
  assert.equal(night.dark, 1);
  assert.equal(night.day, 0);
  assert.equal(night.source, 'moon');
  assert.equal(night.word, 'night');
  assert.ok(L.heroLightSky(at('2026-06-21T12:00'), DULL, PLACE).lamps > 0.3, 'some lamps stay on in dull weather');
  assert.equal(L.heroLightSky(at('2026-12-23T08:00'), CLEAR, PLACE).word, 'dawn');
  assert.equal(L.heroLightSky(at('2026-12-23T15:30'), CLEAR, PLACE).word, 'dusk');
});

test('the hero section holds the colours as custom properties, and the drawings read them', () => {
  const vars = L.heroLightVars(L.heroLightSky(at('2026-12-23T23:00'), CLEAR, PLACE));
  assert.equal(vars['--wx-day'], '0%');
  assert.equal(vars['--wx-top'], 'rgb(7 13 26)');
  assert.equal(vars['--wx-veil'], '8 14 28');
  assert.match(hero, /\.\.\.scene\.vars \}\}>/);
  for (const name of Object.keys(vars)) assert.ok(css.includes(`var(${name}`) || hero.includes(`var(${name}`) || sea.includes(`var(${name}`) || source.includes(`var(${name}`), `${name} is read`);
  assert.match(L.heroTone('#16222f'), /^color-mix\(in srgb, #[0-9a-f]{6} var\(--wx-day, 0%\), #16222f\)$/);
});

test('the shader gets the colours in 0..1, and the path is white under the moon', () => {
  const night = L.heroLightTones(L.heroLightSky(at('2026-12-23T23:00'), CLEAR, PLACE)), day = L.heroLightTones(L.heroLightSky(at('2026-06-21T12:00'), CLEAR, PLACE));
  assert.deepEqual(night.path, [0.93, 0.96, 0.99]);
  assert.equal(night.day, 0);
  assert.equal(day.day, 1);
  for (const tones of [night, day]) for (const name of ['far', 'sea', 'near', 'ripple', 'path', 'haze']) assert.ok(tones[name].every(v => v >= 0 && v <= 1), name);
});

test('the address can set the time and the day', () => {
  assert.equal(L.heroLightOverride('#weather=gale'), null);
  assert.equal(L.heroLightOverride('#time=14:30&date=2026-06-21').toISOString(), '2026-06-21T14:30:00.000Z');
  assert.equal(L.heroLightOverride('#date=2026-06-21').toISOString(), '2026-06-21T12:00:00.000Z');
  assert.equal(L.heroLightOverride('#time=soon&date=summer'), null);
});

test('the light follows the clock once per minute, not in a hidden tab, and stops on unmount', () => {
  const seen = [], listeners = {}, doc = {}, removed = [];
  let tick = null, every = 0, cleared = 0;
  const win = {
    location: { hash: '#time=10:00&date=2026-06-21' },
    document: { hidden: false, addEventListener: (name, fn) => { doc[name] = fn; }, removeEventListener: name => removed.push(name) },
    addEventListener: (name, fn) => { listeners[name] = fn; }, removeEventListener: name => removed.push(name),
    setInterval: (fn, ms) => { tick = fn; every = ms; return 9; }, clearInterval: id => { cleared = id; },
  };
  const stop = L.heroLightWatch(date => seen.push(date.toISOString()), win);
  assert.equal(every, 60000);
  tick();
  win.document.hidden = true;
  tick();
  assert.equal(seen.length, 1);
  win.document.hidden = false;
  win.location.hash = '#time=11:00&date=2026-06-21';
  listeners.hashchange();
  assert.equal(seen[1], '2026-06-21T11:00:00.000Z');
  stop();
  assert.equal(cleared, 9);
  assert.deepEqual(removed.sort(), ['hashchange', 'visibilitychange']);
});
