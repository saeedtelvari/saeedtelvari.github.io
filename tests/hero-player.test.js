// The player and the fault card of the hero: the one run, the badge, the end state and the card states.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'SubsurfaceHero.jsx'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'colors_and_type.css'), 'utf8');
const between = (a, b) => source.slice(source.indexOf(a), source.indexOf(b));
const P = new Function(`${between('// ---- hero player helpers', '// ---- end hero player helpers')}
return { heroReceiptTime, heroReceiptText };`)();
const L = new Function(`${between('// ---- hero leak helpers', '// ---- end hero leak helpers')}
return { heroLeakLine, heroLeakHold, heroLeakMode, heroLeakTitle, heroLeakStarted, heroLeakGauge, HERO_BREACH_MS };`)();

test('the model runs one time and has no replay controls', () => {
  assert.doesNotMatch(source, /hero-player__(play|scrub|speed|track|injtick)|setSpeed|Restart simulation/);
  assert.doesNotMatch(css, /hero-player__(play|scrub|track|injtick|controls)/);
  assert.equal((source.match(/setPlaying\(/g) || []).length, 1, 'only the end of the run stops it');
});

test('at the end only the last frame stays in memory, and it is the same picture', () => {
  const years = 3, nodes = 2, faults = 1, all = () => [0, 1].map(k => Float32Array.from({ length: (years + 1) * nodes }, (_, i) => i + 10 * k));
  const run = { years, nodes, faults, S: all(), h: all(), hMax: all(), G: all(), faultFlow: new Float32Array(4).fill(2), gasFlow: new Float32Array(4), inventory: new Float64Array(16).fill(5), methane: new Float64Array(8), pushScale: [1] };
  const E = new Function('HeroGeology', `${source.match(/const heroFrameAt = [\s\S]*?\n};/)[0]}\n${source.match(/const heroRunEnd = [\s\S]*?\n};/)[0]}\nreturn { heroFrameAt, heroRunEnd };`)(require('../hero-geology.js'));
  const before = E.heroFrameAt(run, years), end = E.heroRunEnd(run), after = E.heroFrameAt(end, years);
  assert.deepEqual(after, before);
  for (const key of ['S', 'h', 'hMax', 'G']) assert.equal(end[key].length, 0, `${key} is free`);
  for (const key of ['h', 'hMax', 'h2', 'g', 'g2']) assert.equal(after[key].buffer.byteLength, nodes * 4, `${key} does not hold the old array`);
  assert.deepEqual(end.pushScale, [1]);
  assert.match(source, /setPlaying\(false\); setRun\(heroRunEnd\); return;/);
});

test('the end state reads "complete" and shows the simulator link only at the end', () => {
  assert.match(source, /const done = year >= HERO_YEARS;/);
  assert.match(source, /const phase = done \? 'complete' : heroPhase\(year, injectionYears, ship\);/);
  // The link line exists only at the end, so the player has no empty line during the run.
  assert.match(source, /\{done && <div className="hero-player__end"><a className="hero-player__cta" href="\.\/simulator\.html">Run your own case in the VE simulator →<\/a><\/div>\}/);
  assert.doesNotMatch(css, /\.hero-player__end \{[^}]*min-height/);
  assert.match(css, /\.hero-player__cta \{[^}]*color: var\(--hero-accent\)/);
});

test('the player is small: the notes open with the info button, and a class without CO2 has no label', () => {
  assert.equal(P.heroReceiptText(2000, 200), 'This model ran 2,000 years in 0.2 s in your browser.');
  assert.equal(P.heroReceiptText(2000, 10), 'This model ran 2,000 years in under 0.1 s in your browser.');
  assert.match(source, /aria-expanded=\{info\} aria-controls="hero-player-info"/);
  assert.match(source, /hidden=\{!info\}>\s*<p>Teaching model of a saline aquifer, 10 km wide, vertical exaggeration ×\{exaggeration\}\. The depleted-gas model is in the 2026 paper\.<\/p>/);
  assert.match(source, /classes\.filter\(\(\[key, , value\]\) => key === 'mobile' \|\| value > 0\)/);
  assert.match(css, /\.hero-player__info\[hidden\] \{ display: none; \}/);
});

test('each bed contact has its own tone', () => {
  const beds = new Function(`${source.match(/const HERO_BEDS = \{[\s\S]*?\n\};/)[0]} return HERO_BEDS;`)();
  for (const [name, list] of Object.entries(beds)) {
    for (let i = 1; i < list.length; i++) {
      assert.ok(list[i][0] > list[i - 1][0], `${name} goes down`);
      assert.notEqual(list[i][1], list[i - 1][1], `${name} ${i} reads apart from the bed above`);
    }
  }
});

const barPerHead = 1.77;
const noOver = () => 0;
test('a fault that holds shows the largest push against its seal limit', () => {
  const faults = [{ h: 0.5, distance: 100, entry: 3 }, { h: 0.3, distance: 200, entry: 0.5 }];
  const hold = L.heroLeakHold(faults, 100, 30, barPerHead, noOver);
  assert.deepEqual(hold, { fault: 1, state: 'holding', buoyancy: 0.5, overpressure: 0, entry: 0.5, push: 0.531, limit: 0.5 }, 'F2 has the larger push over its seal limit');
  assert.equal(L.heroLeakHold([{ h: 0.002, distance: 1, entry: 1 }, { h: 0, distance: 1, entry: 1 }], 100, 30, barPerHead, noOver), null, 'no CO2 at a fault, no card');
  const withOver = L.heroLeakHold([{ h: 1, distance: 50, entry: 3 }], 10, 30, barPerHead, (r, y, inj) => (r === 50 && y === 10 && inj === 30 ? 0.84 : 0));
  assert.deepEqual(withOver, { fault: 0, state: 'holding', buoyancy: 1.8, overpressure: 0.8, entry: 3, push: 2.61, limit: 3 });
});

test('the card line uses "seal limit" in all three states', () => {
  // Holding: the push and the seal limit with two decimals, so that rounding never shows a false inequality.
  assert.equal(L.heroLeakLine({ state: 'holding', buoyancy: 0.2, overpressure: 0, entry: 0.3, push: 0.15, limit: 0.3 }), 'Push 0.15 bar < seal limit 0.30 bar');
  assert.equal(L.heroLeakLine({ state: 'holding', buoyancy: 0.2, overpressure: 0.4, entry: 1.3, push: 0.62, limit: 1.27 }), 'Push 0.62 bar < seal limit 1.27 bar');
  assert.equal(L.heroLeakLine({ state: 'holding', buoyancy: 0, overpressure: 0, entry: 0.1, push: 0.003, limit: 0.12 }), 'Push < 0.01 bar < seal limit 0.12 bar');
  assert.equal(L.heroLeakLine({ state: 'holding', buoyancy: 0.5, overpressure: 0, entry: 0.5, push: 0.531, limit: 0.5 }), 'Push at the 0.50 bar seal limit');
  assert.equal(L.heroLeakLine({ state: 'above', buoyancy: 6.8, overpressure: 0, entry: 0.2 }), 'Buoyancy 6.8 bar > seal limit 0.2 bar');
  assert.equal(L.heroLeakLine({ state: 'above', buoyancy: 0.02, overpressure: 1, entry: 0.2 }), 'Buoyancy < 0.1 bar + overpressure 1 bar > seal limit 0.2 bar');
  assert.equal(L.heroLeakLine({ state: 'held', buoyancy: 0.2, overpressure: 0, entry: 0.2 }), 'Buoyancy held at the 0.2 bar seal limit');
  assert.equal(L.heroLeakLine({ state: 'held', buoyancy: 0.2, overpressure: 1, entry: 1.2 }), 'Buoyancy + overpressure held at the 1.2 bar seal limit');
});

test('the card is holding, breaching or leaking, with its own title and colour', () => {
  const holding = { fault: 1, state: 'holding' }, leaking = { fault: 1, state: 'above' };
  assert.equal(L.heroLeakMode(holding, -1), 'holding');
  assert.equal(L.heroLeakMode(leaking, -1), 'leaking');
  assert.equal(L.heroLeakMode(leaking, 1), 'breaching');
  assert.equal(L.heroLeakMode(leaking, 0), 'leaking', 'another fault is breaching');
  assert.equal(L.heroLeakTitle(holding, 'holding'), 'F2 holding');
  assert.equal(L.heroLeakTitle(leaking, 'breaching'), 'F2 breaching');
  assert.equal(L.HERO_BREACH_MS, 1200);
  assert.match(css, /\.hero-leak-readout--holding strong \{ color: var\(--hero-accent\); \}/);
  assert.match(css, /\.hero-leak-readout strong \{ color: var\(--sim-glow-leaked\)/, 'leaking and breaching stay amber');
  assert.match(css, /\.hero-leak-readout--holding \.hero-leak-gauge__b \{ background: var\(--hero-accent\); \}/);
  assert.match(css, /\.hero-leak-readout--breaching \{/);
  assert.match(source, /className=\{`hero-leak-readout hero-leak-readout--\$\{mode\}`\} aria-hidden="true"/);
  assert.match(css, /@media \(max-width: 600px\)[\s\S]*\.hero-leak-readout \{ display: none; \}/);
});

test('a breach starts only from playback', () => {
  assert.deepEqual(L.heroLeakStarted([0, 0], [0, 1]), [1]);
  assert.deepEqual(L.heroLeakStarted([0, 1], [0, 2]), [], 'a fault that already leaks does not start');
  assert.deepEqual(L.heroLeakStarted(null, [0, 0]), []);
  assert.match(source, /flows && playing \? heroLeakStarted\(flowsRef\.current, flows\) : \[\]/, 'only the run starts it');
});

test('the bar has labels and a scale for a fault that never leaks', () => {
  assert.match(source, /hero-leak-gauge__push">push<\/b>/);
  assert.match(source, /▼ seal limit<\/b>/);
  assert.match(css, /\.hero-leak-gauge \.hero-leak-gauge__label \{[^}]*font: 400 10px/);
  assert.match(source, /const leaks = firstLeakYears\[i\] >= 0;/);
  assert.match(source, /if \(!leaks\) sums\.push\(heroGeology\.faults\[i\]\.entryPressure\);/);
});
