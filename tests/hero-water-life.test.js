// The animals and the ROV in the water band: the pure helpers and the rules of the layer.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const source = read('HeroWaterLife.js');
const live = read('HeroWaterLive.jsx');
const build = read('build.js');
const block = source.slice(source.indexOf('// ---- hero life helpers'), source.indexOf('// ---- end hero life helpers'));
const L = new Function(`${block}
return { HERO_LIFE_PORPOISE, HERO_LIFE_HERRING, heroLifePorpoise, heroLifeSchool, heroLifeRov, heroLifeFlee, heroLifeReach, heroLifeSteerNew, heroLifeSteer, heroLifeRovNow };`)();

test('each porpoise crosses the full width, breathes at the surface and changes direction', () => {
  for (const width of [390, 1440, 2560]) {
    const dirs = new Set();
    let least = 1, most = 0, first = null;
    for (let t = 0; t < 110; t += 0.05) {
      const p = L.heroLifePorpoise(t, 0, width);
      if (!p) continue;
      if (first === null) first = t;
      dirs.add(p.dir);
      least = Math.min(least, p.dive); most = Math.max(most, p.dive);
      assert.ok(p.dive >= 0 && p.dive <= 1);
      assert.ok(p.x >= -L.HERO_LIFE_PORPOISE.margin - 1e-6 && p.x <= width + L.HERO_LIFE_PORPOISE.margin + 1e-6);
    }
    assert.ok(first >= L.HERO_LIFE_PORPOISE.first - 1e-6, 'the scene starts without a porpoise');
    assert.deepEqual([...dirs].sort(), [-1, 1]);
    assert.ok(least < 0.02 && most > 0.98, 'it comes up and it dives');
  }
});

test('the porpoises are out of the scene for a time between two crossings', () => {
  let away = 0;
  for (let t = 10; t < 58; t += 0.1) if (!L.heroLifePorpoise(t, 0, 1440)) away += 0.1;
  assert.ok(away > 3, `${away} s`);
});

test('the herring stay in the open water on the left of the jacket', () => {
  for (let t = 0; t < 160; t += 0.5) {
    const s = L.heroLifeSchool(t, 1440);
    assert.ok(s.x > 0.1 * 1440 && s.x < 0.55 * 1440);
    assert.ok(s.z > 20 && s.z < 45);
    const next = L.heroLifeSchool(t + 0.01, 1440);
    if (Math.abs(next.x - s.x) > 0.01) assert.equal(Math.sign(next.x - s.x), s.dir, 'the school looks where it swims');
  }
  assert.deepEqual(L.HERO_LIFE_HERRING, [54, 24]);
});

test('the ROV stays in the water on the left of the leg', () => {
  for (let t = 0; t < 200; t += 0.5) {
    const r = L.heroLifeRov(t, 1022, 1.2, 1);
    assert.ok(r.z >= 25 && r.z <= 55);
    assert.ok(r.leg - r.x >= 45 && r.leg - r.x <= 79);
  }
});

test('a fish moves away from a porpoise only within the reach', () => {
  assert.deepEqual(L.heroLifeFlee(60, 0, 58), [0, 0]);
  const [x, y] = L.heroLifeFlee(-20, 0, 58);
  assert.ok(x < 0 && Math.abs(y) < 1e-9);
  assert.ok(L.heroLifeFlee(0, 0, 58).every(Number.isFinite));
});

test('the layer has no loop, no text and no random number at a frame, and the live canvas draws it', () => {
  assert.doesNotMatch(source, /requestAnimationFrame|setInterval|setTimeout|fillText|strokeText|Math\.random/);
  assert.match(live, /heroLifePaint\(ctx, \{/);
  assert.ok(live.indexOf('heroLifePaint(ctx, {') < live.indexOf('// The sea surface on the top edge'), 'the animals are under the surface');
  assert.ok(live.indexOf('heroLifePaintPorpoises(ctx') > live.indexOf('// Foam where the jacket legs'), 'a porpoise breaks the surface');
  const a = build.indexOf("'HeroWaterLife.js'");
  assert.ok(a > 0 && a < build.indexOf("'SubsurfaceHero.jsx'"));
});

test('a visitor leads the ROV: it swims to the pointer, stays on its tether and goes back to its work', () => {
  const home = { x: 900, y: 60 }, reach = L.heroLifeReach(1022, 1440, 126, 1), s = L.heroLifeSteerNew();
  const run = (pointer, seconds) => { for (let i = 0; i < seconds * 30; i++) { const x = s.dx; L.heroLifeSteer(s, home, pointer, 1 / 30, reach); assert.ok(Math.abs(s.dx - x) < 8, 'no jump'); } };
  run({ x: 760, y: 100 }, 5);
  assert.ok(Math.abs(home.x + s.dx - 760) < 2 && Math.abs(home.y + s.dy - 100) < 2);
  run({ x: 1200, y: 40 }, 1);
  assert.ok(s.face > 0.9, 'it looks to the side of the pointer');
  run({ x: 0, y: 500 }, 8);
  assert.ok(Math.abs(home.x + s.dx - reach.left) < 2 && Math.abs(home.y + s.dy - reach.bottom) < 2, 'the tether is the limit');
  run(null, 15);
  assert.ok(Math.hypot(s.dx, s.dy) < 1 && s.face > 0.95 && Math.abs(s.aim) < 0.01, 'back at work');
});

test('only the mouse and a tap lead the ROV, and the canvas takes no pointer events', () => {
  assert.match(live, /if \(touch !== \(event\.type === 'pointerdown'\)\) return;/);
  assert.match(live, /!event\.target\.closest\('a, button, input'\)/);
});
