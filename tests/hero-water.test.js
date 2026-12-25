// The water band of the hero: the layout variables, the helpers, the layers and the motion rules.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const hero = read('SubsurfaceHero.jsx');
const water = read('HeroWater.jsx');
const css = read('colors_and_type.css');
const build = read('build.js');

const block = water.slice(water.indexOf('// ---- hero water helpers'), water.indexOf('// ---- end hero water helpers'));
const H = new Function(`${block}
return { HERO_SEA_DEPTH, heroWaterLegX, heroWaterBed };`)();

const rule = (selector, source = css) => {
  const at = source.indexOf(`${selector} {`);
  assert.ok(at >= 0, `${selector} exists`);
  return source.slice(at, source.indexOf('}', at));
};

test('the hero scene defines the waterline, the water band, the seabed and the depth', () => {
  const scene = rule('.hero-scene');
  assert.match(scene, /--hero-waterline: max\(42vh, 480px\);/);
  assert.match(scene, /--hero-water: clamp\(60px, calc\(45vh - 279px\), 150px\);/);
  assert.match(scene, /--hero-surface: calc\(var\(--hero-waterline\) \+ var\(--hero-water\)\);/);
  assert.match(scene, /--hero-depth: calc\(max\(100svh, 720px\) - var\(--hero-surface\)\);/);
});

test('the media rules set the waterline, and phones set a thinner band', () => {
  assert.match(css, /@media \(max-width: 860px\) \{[^@]*\.hero-scene \{ --hero-waterline: max\(42vh, 450px\); \}/);
  assert.match(css, /@media \(max-width: 600px\) \{[^@]*\.hero-scene \{ --hero-waterline: max\(42vh, 492px\); --hero-water: clamp\(40px, calc\(26vh - 144px\), 84px\); --hero-site-w: 62vw; --hero-item: \.7; \}/);
  assert.ok(!/--hero-surface: max\(/.test(css), 'no media rule sets the seabed directly');
});

test('the sky and the platform site end at the waterline', () => {
  assert.match(hero, /inset: '0 0 auto', height: 'var\(--hero-waterline\)'/);
  assert.match(rule('.hero-surface-site'), /bottom: calc\(100% - var\(--hero-waterline\)\);/);
});

test('the one-pixel strip of sea in the rock drawing is gone', () => {
  assert.ok(!/<rect width="1000" height="3"/.test(hero));
  assert.ok(!/Sea water above the seabed/.test(hero));
});

test('the sea depth is 76 m and the axis says seabed', () => {
  assert.match(water, /const HERO_SEA_DEPTH = 76; \/\/ m, GEBCO 2020 at 57\.5° N 2\.5° E/);
  assert.equal(H.HERO_SEA_DEPTH, 76);
  assert.match(hero, /\[\[0, 'seabed'\], \.\.\./);
  assert.match(hero, /from the sea surface down: 76 m of sea, the seabed, overburden/);
});

test('the leaked CO2 leaves no text and no colour on the seabed', () => {
  assert.doesNotMatch(water, /Leaked|leaked|footprint|hero-water__label|hero-water__foot/);
  assert.doesNotMatch(css, /hero-water__label|hero-water__foot/);
});

test('the seabed has boulders, a wreck, a wellhead frame, a pipeline and starfish, and no text', () => {
  for (const name of ['HeroWaterBoulder', 'HeroWaterWreck', 'HeroWaterManifold']) assert.match(water, new RegExp(`<${name} `), name);
  assert.match(water, /className="hero-water__line"/);
  assert.match(water, /HERO_WATER_STARFISH\.map/);
  assert.match(css, /\.hero-water__wide \{ display: none; \}/, 'phones leave out half of the small items');
  assert.equal((water.match(/<span className="hero-water__depth">/g) || []).length, 1, 'the depth is the only text');
});

test('the seabed has dunes, two reefs and a hollow around the feet of the jacket', () => {
  for (const well of [66, 72, 76]) {
    const line = Array.from({ length: 1001 }, (_, i) => H.heroWaterBed(i / 10, well));
    assert.ok(Math.min(...line) >= 2.5 && Math.max(...line) <= 28, `${Math.min(...line)} to ${Math.max(...line)}`);
    assert.ok(Math.max(...line) - Math.min(...line) > 12, 'the seabed is not flat');
    assert.ok(H.heroWaterBed(well + .8, well) < 6, 'the hollow at the feet');
  }
  assert.match(water, /<HeroWaterReef /);
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.hero-bed-sway, \.hero-bed-crab \{ animation: none; \}/);
});

test('no boulder and no starfish hides a sensor at a fault', () => {
  const clear = new Function(`${water.match(/const heroWaterClear = [^\n]*/)[0]} return heroWaterClear;`)();
  assert.equal(clear(30, 29.9, 50), false);
  assert.equal(clear(51.5, 24, 50), false);
  assert.equal(clear(43.5, 29.9, 50), true);
  assert.equal((water.match(/=> heroWaterClear\(x, f1, f2\) && </g) || []).length, 3);
});

test('the legs match the platform at the sea level and spread to the seabed', () => {
  assert.equal(H.heroWaterLegX([8, -5], 0), 8);
  assert.equal(H.heroWaterLegX([8, -5], 76), -5);
  assert.equal(H.heroWaterLegX([88, 101], 76), 101);
  assert.match(water, /front: \[\[8, -5\], \[88, 101\]\]/);
  assert.match(water, /back: \[\[24, 14\], \[98, 110\]\]/);
  assert.match(water, /\[4, 22, 44, 70, 88, 104\]/);
});

test('the layers have the contract z-indexes and no surface line', () => {
  const shared = rule('.hero-water__back,\r\n.hero-water__front,\r\n.hero-water__pipe'.replace(/\r\n/g, css.includes('\r\n') ? '\r\n' : '\n'));
  assert.match(shared, /position: absolute;/);
  assert.match(shared, /top: var\(--hero-waterline\);/);
  assert.match(shared, /height: var\(--hero-water\);/);
  assert.match(shared, /pointer-events: none;/);
  assert.match(css, /\.hero-water__back \{\s*z-index: 1;/);
  assert.match(css, /\.hero-water__front \{ z-index: 3;/);
  assert.ok(!/hero-water__live/.test(water), 'the live canvas belongs to another component');
  assert.match(water, /className="hero-water__back" aria-hidden="true"/);
  assert.match(water, /className="hero-water__front" aria-hidden="true"/);
});

test('the blink and the ping use opacity and transform only, and stop under reduced motion', () => {
  const frames = [...css.matchAll(/@keyframes (hero-water-[a-z]+) \{([\s\S]*?)\n?\}(?=\r?\n)/g)];
  const names = frames.map(f => f[1]);
  assert.deepEqual(names.sort(), ['hero-water-blink', 'hero-water-ping']);
  for (const [, name, body] of frames) {
    assert.ok(!/var\(/.test(body), `${name} has no var()`);
    assert.ok(!/(left|top|width|height|box-shadow|background)\s*:/.test(body), `${name} animates only transform and opacity`);
  }
  assert.ok(!/will-change/.test(rule('.hero-water__ping') + rule('.hero-water__light')));
  const reduce = css.slice(css.indexOf('.hero-water__ping { display: none; }') - 80);
  assert.match(reduce, /prefers-reduced-motion: reduce[\s\S]*\.hero-water__ping \{ display: none; \}[\s\S]*\.hero-water__light \{ animation: none !important/);
});

test('HeroWater.jsx is built before SubsurfaceHero.jsx and the hero renders it', () => {
  const a = build.indexOf("'HeroWater.jsx'"), b = build.indexOf("'SubsurfaceHero.jsx'");
  assert.ok(a > 0 && a < b);
  assert.match(hero, /<HeroWater geology=\{heroGeology\} faults=\{HERO_FAULTS\} flow=\{flow\}/);
  assert.ok(!/requestAnimationFrame/.test(water), 'the band adds no animation loop');
});

test('the CO2 flow goes on down the conductor through the water, with the same phase and shut-in dim', () => {
  assert.match(hero, /<HeroWater [^>]*flow=\{flow\} dim=\{shut\.dim\}/);
  assert.match(water, /\{flow !== null && fill > 0 && <HeroWaterPipe wellXPct=\{geology\.wellXPct\} flow=\{flow\} dim=\{dim\} fill=\{fill\} \/>\}/);
  const pipe = water.slice(water.indexOf('const HeroWaterPipe'), water.indexOf('// The band. Only'));
  assert.match(pipe, /gradientTransform=\{`translate\(0 \$\{flow \|\| 0\}\)`\}/);
  assert.match(pipe, /style=\{heroShutStyle\(dim\)\}/);
  assert.match(pipe, /style=\{heroShutCore\(dim\)\}/);
  assert.match(pipe, /M48 0V\$\{HERO_SEA_DEPTH \* fill\}/);
  assert.match(css, /\.hero-water__pipe \{ z-index: 3; \}/);
});