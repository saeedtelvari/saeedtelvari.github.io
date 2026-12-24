// The transfer from the carrier: the hose, the cargo and the fill of the line.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const source = read('HeroTransfer.js');
const hero = read('SubsurfaceHero.jsx');
const css = read('colors_and_type.css');
const T = new Function(`${source}
return { HERO_ARM_TIP, HERO_HOSE_STOWED, HERO_MANIFOLD, HERO_SHIP_RISE, HERO_LINE_PARTS, heroShipCargo, heroManifoldAt, heroHoseShape, heroLineFill, heroFillDash, heroTransferPaint };`)();
const block = hero.slice(hero.indexOf('// ---- hero playback helpers'), hero.indexOf('// ---- end hero playback helpers'));
const P = new Function(`${block}\nreturn { HERO_SHIP_SECONDS, heroShipStep, heroShipPose, heroPhase, heroCanAdvance };`)();
const near = (a, b, tolerance, message) => assert.ok(Math.abs(a - b) <= tolerance, `${message}: ${a} and ${b}`);

test('the cargo falls from full to empty over the injection years', () => {
  assert.equal(T.heroShipCargo(0, 30), 1);
  assert.equal(T.heroShipCargo(15, 30), 0.5);
  assert.equal(T.heroShipCargo(30, 30), 0);
  assert.equal(T.heroShipCargo(400, 30), 0);
});

test('a connected hose ends at the coupling of the carrier on every wave', () => {
  for (const pose of [{}, { heave: 2 }, { heave: -3, pitch: 1.8 }, { cargo: 0, pitch: -1.8 }]) {
    const to = T.heroManifoldAt(pose), shape = T.heroHoseShape({ p: 1, t: 4, ...pose });
    near(shape.x, to.x, 0.01, 'x'); near(shape.y, to.y, 0.01, 'y');
    assert.ok(shape.d.startsWith(`M${shape.x} ${shape.y}C`), 'the route starts at the carrier');
    assert.ok(shape.d.endsWith(`${T.HERO_ARM_TIP.x} ${T.HERO_ARM_TIP.y}`), 'the route ends at the arm');
  }
  near(T.heroManifoldAt({ cargo: 0 }).y, T.HERO_MANIFOLD.y - T.HERO_SHIP_RISE, 1e-9, 'an empty carrier floats higher');
  assert.ok(css.includes(`* -${T.HERO_SHIP_RISE}px`), 'the drawing rises by the same distance');
});

test('the free end hangs from the arm, then goes to the carrier without a jump', () => {
  const stowed = T.heroHoseShape({ p: 0 });
  near(stowed.x, T.HERO_HOSE_STOWED.x, 0.01, 'x'); near(stowed.y, T.HERO_HOSE_STOWED.y, 0.01, 'y');
  let last = stowed;
  for (let i = 1; i <= 100; i++) {
    const next = T.heroHoseShape({ p: i / 100 });
    assert.ok(next.x >= last.x - 0.02 && Math.hypot(next.x - last.x, next.y - last.y) < 3, `step ${i}`);
    last = next;
  }
});

test('the CO2 front goes through the hose, the deck, the water and the well in this order', () => {
  const parts = ['hose', 'deck', 'water', 'well'];
  assert.equal(T.HERO_LINE_PARTS.hose[0], 0);
  assert.equal(T.HERO_LINE_PARTS.well[1], 1);
  for (let i = 1; i < parts.length; i++) assert.equal(T.HERO_LINE_PARTS[parts[i]][0], T.HERO_LINE_PARTS[parts[i - 1]][1]);
  for (let f = 0; f <= 1; f += 0.05) {
    const fills = parts.map(part => T.heroLineFill(f, part));
    for (let i = 1; i < 4; i++) assert.ok(fills[i] === 0 || fills[i - 1] === 1, `${parts[i]} waits for ${parts[i - 1]}`);
  }
  assert.equal(T.heroFillDash(1), undefined);
  assert.equal(T.heroFillDash(0.4), '0.4 2');
  assert.equal(T.heroFillDash(1, 0.25), '0 0.75 0.25 2', 'the hose drains from the carrier to the arm');
});

test('the line fills before the injection years start', () => {
  let ship = { phase: 'away', p: 1 }, t = 0; const order = [];
  while (ship.phase !== 'moored' && t < 20) {
    ship = P.heroShipStep(ship, 0.02, true); t += 0.02;
    if (order[order.length - 1] !== ship.phase) order.push(ship.phase);
    assert.equal(P.heroCanAdvance(0, 30, ship.phase), ship.phase === 'moored');
  }
  assert.deepEqual(order, ['arriving', 'connecting', 'filling', 'moored']);
  assert.ok(t < 7, `the wait is short: ${t.toFixed(1)} s`);
  assert.equal(P.heroPhase(0, 30, 'filling'), 'filling the line');
  assert.equal(P.heroShipPose({ phase: 'filling', p: 0.5 }).hose, 1);
  assert.equal(P.heroShipStep({ phase: 'filling', p: 0.5 }, 0.01, false).phase, 'disconnecting');
});

test('the painter moves the route, the coupling and the rotor, and does nothing before the drawing is there', () => {
  T.heroTransferPaint({ p: 1 }, { getElementById: () => null });
  const nodes = {};
  const doc = { getElementById: id => (nodes[id] = nodes[id] || { a: {}, setAttribute(name, value) { this.a[name] = value; } }) };
  T.heroTransferPaint({ p: 1, cargo: 1, heave: 1, pitch: 0, t: 2 }, doc);
  const shape = T.heroHoseShape({ p: 1, cargo: 1, heave: 1, pitch: 0, t: 2 });
  assert.equal(nodes['site-feed-route'].a.d, shape.d);
  assert.equal(nodes['site-hose-end'].a.transform, `translate(${shape.x} ${shape.y})`);
  assert.match(nodes['ship-rotor-band'].a.transform, /^translate\(-?[\d.]+ 0\)$/);
  assert.match(read('HeroWaterLive.jsx'), /heroTransferPaint\(\{ heave: pose\.heave \/ scale, pitch: pose\.pitch, t: timeRef\.current \}\)/);
  const build = read('build.js');
  assert.ok(build.indexOf("'HeroTransfer.js'") > 0 && build.indexOf("'HeroTransfer.js'") < build.indexOf("'HeroWaterLive.jsx'"));
});
