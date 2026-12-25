// The live water band in the hero: the pure helpers, the loop rules and the wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const source = read('HeroWaterLive.jsx');
const build = read('build.js');
const css = read('colors_and_type.css');
const block = source.slice(source.indexOf('// ---- hero water helpers'), source.indexOf('// ---- end hero water helpers'));
const H = new Function(`${read('HeroWaves.js')}
${block}
return { HERO_WATER_FRAME_MS, HERO_WATER_MAX_SNOW, HERO_LIVE_LAMPS, heroLiveRandom, heroWaveNumber, heroWaveSpectrum, heroWaveMood, heroWaterOrbit, heroWaterSnowCount,
  heroWaterSnow, heroWaterDrift, heroWaterIsSummer, heroWaterSiteScale, heroWaterFish, heroWaterSchool, heroWaterSurface, heroWaterHullPose, heroWaterPush, heroWaterAround, HERO_WATER_SPRAY };`)();
const near = (a, b, tolerance, msg) => assert.ok(Math.abs(a - b) <= tolerance, `${msg}: ${a} vs ${b}`);

const surfaceOf = (height, period, side = 1) => H.heroWaterSurface(height, period, 0.95, side);
const rmsOf = values => Math.sqrt(values.reduce((sum, v) => sum + v * v, 0) / values.length);

test('the wave number follows the dispersion relation in 76 m of water', () => {
  for (const w of [0.4, 0.8, 1.6]) { const k = H.heroWaveNumber(w); near(9.81 * k * Math.tanh(76 * k), w * w, 1e-3, 'w^2 = g k tanh(k d)'); }
});

test('the waves of the spectrum have the live wave height, and the peak is near 1.2 times the mean period', () => {
  const waves = H.heroWaveSpectrum(1.8, 6, 22);
  assert.equal(waves.length, 22);
  near(4 * Math.sqrt(waves.reduce((sum, { a }) => sum + a * a / 2, 0)), 1.8, 1e-9, 'significant height');
  const main = waves.reduce((best, wave) => (wave.a > best.a ? wave : best));
  near(2 * Math.PI / main.w, 7.2, 1.2, 'peak period');
  assert.deepEqual(waves, H.heroWaveSpectrum(1.8, 6, 22), 'the same sea at each visit');
});

test('the waves come in sets: some minutes have much higher waves than others', () => {
  const s = surfaceOf(1.4, 6), sets = [];
  for (let t = 0; t < 600; t += 20) sets.push(rmsOf(Array.from({ length: 80 }, (_, i) => s.y(700, t + i / 4))));
  assert.ok(Math.max(...sets) > 1.6 * Math.min(...sets), `${Math.min(...sets)} to ${Math.max(...sets)}`);
});

test('the slow change of the sea stays between a calm and a rough spell around the live height', () => {
  const list = Array.from({ length: 20000 }, (_, i) => H.heroWaveMood(i));
  assert.ok(Math.min(...list) > 0.6 && Math.min(...list) < 0.7 && Math.max(...list) > 1.45 && Math.max(...list) < 1.65);
  near(list.reduce((sum, v) => sum + v, 0) / list.length, 1, 0.06, 'mean');
});

test('the surface stays in its band, also in a storm, and a higher sea has higher waves', () => {
  for (const [height, period] of [[0.2, 4], [1.4, 6], [4.6, 9.5], [9, 12]]) {
    const s = surfaceOf(height, period);
    assert.ok(s.amplitude <= 20);
    for (let x = 0; x < 1440; x += 7) assert.ok(Math.abs(s.y(x, 3, 1.6)) <= s.amplitude);
  }
  assert.ok(surfaceOf(4.6, 9.5).rms > 2 * surfaceOf(1.4, 6).rms);
});

test('the waves run to the right for side 1 (an east wind) and to the left for side -1 (a west wind)', () => {
  for (const side of [1, -1]) assert.ok(surfaceOf(1.8, 6, side).waves.every(({ w, k }) => Math.sign(w / k) === side));
});

test('the orbit of the water falls with depth', () => {
  const s = surfaceOf(1.8, 6), size = z => rmsOf(Array.from({ length: 200 }, (_, i) => Math.hypot(...H.heroWaterOrbit(s, 300, z, i / 3))));
  assert.ok(size(0) > size(10) && size(10) > size(30) && size(70) < 0.1 * size(0));
});

test('the carrier moves less than the water and pitches 1.8 degrees at most', () => {
  const s = surfaceOf(4.6, 9.5), water = [], ship = [];
  for (let t = 0; t < 200; t += 0.5) {
    const pose = H.heroWaterHullPose(s, 1290, t, 150);
    water.push(s.y(1290, t)); ship.push(pose.heave);
    assert.ok(Math.abs(pose.heave) <= 6 && Math.abs(pose.pitch) <= 1.8);
  }
  assert.ok(rmsOf(ship) < 0.7 * rmsOf(water));
  assert.match(source, /if \(!running\) return undefined;/, 'no motion of the hull under reduced motion');
});

test('the particle count follows the width and has a cap of 160', () => {
  assert.equal(H.heroWaterSnowCount(390), 43);
  assert.equal(H.heroWaterSnowCount(900), 100);
  assert.equal(H.heroWaterSnowCount(1440), 160);
  assert.equal(H.heroWaterSnowCount(5000), 160);
  assert.equal(H.HERO_WATER_MAX_SNOW, 160);
});

test('the specks are seeded and inside the stated ranges', () => {
  const a = H.heroWaterSnow(160, false), b = H.heroWaterSnow(160, false);
  assert.deepEqual(a, b, 'the same seed gives the same specks');
  for (const s of a) {
    assert.ok(s.z >= 0 && s.z < 76);
    assert.ok(s.radius >= 0.6 && s.radius <= 1.4);
    assert.ok(s.alpha >= 0.16 && s.alpha <= 0.46);
    assert.ok(s.sink >= 0.1 && s.sink <= 0.3);
  }
  for (const s of H.heroWaterSnow(40, true)) assert.ok(s.radius >= 0.6 * 0.62 - 1e-9 && s.radius <= 1.4 * 0.62 + 1e-9, 'phone size');
  assert.doesNotMatch(source, /Math\.random/);
});

test('the drift follows the east part of the current', () => {
  // The scene looks south, so east is on the left.
  near(H.heroWaterDrift(0.6, 90, false), -7, 1e-9, 'east at 0.6 km/h on desktop');
  near(H.heroWaterDrift(0.6, 90, true), -3, 1e-9, 'east at 0.6 km/h on a phone');
  near(H.heroWaterDrift(0.6, 270, false), 7, 1e-9, 'west');
  near(H.heroWaterDrift(0.6, 0, false), 0, 1e-9, 'north gives no sideways drift');
  assert.ok(H.heroWaterDrift(0.6, 214, false) > 0, '214 degrees goes towards the west');
  assert.equal(H.heroWaterDrift(null, 214, false), 0);
  assert.match(source, /towards/);
});

test('the warm layer shows from June to September only', () => {
  const months = [...Array(12).keys()].filter(H.heroWaterIsSummer);
  assert.deepEqual(months, [5, 6, 7, 8]);
});

test('the fish: 28 on desktop, 16 on phones, 15 to 30 m and a circle of 70 px or 43 px', () => {
  assert.equal(H.heroWaterFish(false).length, 28);
  assert.equal(H.heroWaterFish(true).length, 16);
  for (const f of H.heroWaterFish(false)) assert.ok(f.length >= 4 && f.length <= 6.5);
  for (let t = 0; t < 60; t += 0.5) {
    const s = H.heroWaterSchool(t, 1000, false);
    assert.ok(s.z - 5.5 >= 15 - 1 && s.z + 5.5 <= 30 + 1, 'depth range');
    near(Math.abs(s.x - 1000), 70 * Math.abs(Math.cos(2 * Math.PI / 28 * t)), 1e-9, 'radius');
  }
  near(H.heroWaterSchool(0, 500, true).x, 543, 1e-9, 'phone radius 43 px');
  assert.deepEqual([...H.HERO_LIVE_LAMPS], [4, 22, 44, 70, 88, 104]);
});

test('the site scale follows the hero site width', () => {
  near(H.heroWaterSiteScale(1440, false), 648 / 540, 1e-9, 'desktop cap');
  near(H.heroWaterSiteScale(1000, false), 504 / 540, 1e-9, 'desktop 50.4vw');
  near(H.heroWaterSiteScale(390, true), 0.62 * 390 / 540, 1e-9, 'phone 62vw');
});

test('the loop runs at 30 fps at most, only while the hero is in view and the tab is visible', () => {
  assert.equal(H.HERO_WATER_FRAME_MS, 30);
  assert.match(source, /now - last < HERO_WATER_FRAME_MS\) return/);
  assert.match(source, /heroShouldTick\(\{ playing: true, visible, hidden \}\)/);
  assert.match(source, /if \(!running\) return undefined;/);
  assert.match(source, /return \(\) => cancelAnimationFrame\(frameId\)/);
  assert.match(source, /Math\.min\(heroPace\.level \? 1 : 2, window\.devicePixelRatio \|\| 1\)/);
  assert.match(source, /new ResizeObserver\(fit\)/);
  assert.match(source, /ctx\.clearRect\(0, -HERO_WATER_SPRAY, width, height \+ HERO_WATER_SPRAY\)/);
});

test('the water piles up in front of a leg, drops behind it and is free far away', () => {
  assert.equal(H.heroWaterPush(-3, 6), 0, 'a trough does not push');
  assert.equal(H.heroWaterPush(9, 6), 1);
  for (const side of [1, -1]) {
    const mean = d => { let sum = 0; for (let i = 0; i < 60; i++) sum += H.heroWaterAround([{ x: 500, push: 1 }], 500 + side * d, i * 2 * Math.PI / 4.6 / 60, side, 1); return sum / 60; };
    assert.ok(mean(-4) > 5 && mean(9) < -2, `${mean(-4)} and ${mean(9)}`);
    assert.equal(H.heroWaterAround([{ x: 500, push: 1 }], 640, 1, side, 1), 0);
  }
});

test('the canvas has room for the spray above the sea level, and the spray has a limit', () => {
  assert.equal(H.HERO_WATER_SPRAY, 48);
  assert.match(css, /\.hero-water__live \{[^}]*- 48px\); height: calc\(var\(--hero-water, 72px\) \+ 48px\)/);
  assert.match(source, /drops\.length < 180/);
  assert.match(source, /if \(dt && leg\.push/, 'a still frame has no spray');
});

test('reduced motion has no loop and draws one still frame, again on resize', () => {
  assert.match(source, /const running = !reduced && heroShouldTick/);
  assert.match(source, /HERO_WATER_STILL_TIME/);
  // The resize handler paints at once, so a resize redraws the still frame.
  assert.match(source, /engine\.resize\(width, height - HERO_WATER_SPRAY, [^;]*;\s*engine\.paint\(/);
  // The still frame also draws when the loop is off.
  assert.match(source, /if \(!running && engineRef\.current\) engineRef\.current\.paint/);
});

test('the canvas draws no text and uses no will-change', () => {
  assert.doesNotMatch(source, /fillText|strokeText|measureText|toLocaleString/);
  assert.doesNotMatch(css, /\.hero-water__live[^}]*will-change/);
  assert.match(source, /aria-hidden="true"/);
});

test('the canvas has the layer contract in the CSS', () => {
  const rule = css.match(/\.hero-water__live \{[^}]*\}/)[0];
  assert.match(rule, /top: calc\(var\(--hero-waterline, var\(--hero-surface\)\) - 48px\)/);
  assert.match(rule, /height: calc\(var\(--hero-water, 72px\) \+ 48px\)/);
  assert.match(rule, /z-index: 2/);
  assert.match(rule, /pointer-events: none/);
});

test('build.js lists HeroWaterLive.jsx before SubsurfaceHero.jsx, and the hero mounts it', () => {
  assert.ok(build.indexOf("'HeroWaterLive.jsx'") > 0);
  assert.ok(build.indexOf("'HeroWaterLive.jsx'") < build.indexOf("'SubsurfaceHero.jsx'"));
  assert.match(read('SubsurfaceHero.jsx'), /<HeroWaterLive weather=\{scene\} wellXPct=\{heroGeology\.wellXPct\} visible=\{visible\} hidden=\{hidden\} \/>/);
});
