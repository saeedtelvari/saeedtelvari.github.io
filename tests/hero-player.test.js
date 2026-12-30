// The player of the hero: the one run, the badge and the end state.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'SubsurfaceHero.jsx'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'colors_and_type.css'), 'utf8');
const between = (a, b) => source.slice(source.indexOf(a), source.indexOf(b));
const P = new Function(`${between('// ---- hero player helpers', '// ---- end hero player helpers')}
return { heroReceiptTime, heroReceiptText };`)();
test('the model runs one time and has no replay controls', () => {
  assert.doesNotMatch(source, /hero-player__(play|scrub|speed|track|injtick)|setSpeed|Restart simulation/);
  assert.doesNotMatch(css, /hero-player__(play|scrub|track|injtick|controls)/);
  assert.equal((source.match(/setPlaying\(/g) || []).length, 1, 'only the end of the run stops it');
});

test('at the end only the last frame stays in memory, and it is the same picture', () => {
  const years = 3, nodes = 2, faults = 1, all = () => [0, 1].map(k => Float32Array.from({ length: (years + 1) * nodes }, (_, i) => i + 10 * k));
  const run = { years, nodes, faults, S: all(), h: all(), hMax: all(), G: all(), faultFlow: new Float32Array(4).fill(2), gasFlow: new Float32Array(4), inventory: new Float64Array(16).fill(5), methane: new Float64Array(8) };
  const E = new Function('HeroGeology', `${source.match(/const heroFrameAt = [\s\S]*?\n};/)[0]}\n${source.match(/const heroRunEnd = [\s\S]*?\n};/)[0]}\nreturn { heroFrameAt, heroRunEnd };`)(require('../hero-geology.js'));
  const before = E.heroFrameAt(run, years), end = E.heroRunEnd(run), after = E.heroFrameAt(end, years);
  assert.deepEqual(after, before);
  for (const key of ['S', 'h', 'hMax', 'G']) assert.equal(end[key].length, 0, `${key} is free`);
  for (const key of ['h', 'hMax', 'h2', 'g', 'g2']) assert.equal(after[key].buffer.byteLength, nodes * 4, `${key} does not hold the old array`);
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

test('no card with numbers stands at the faults', () => {
  assert.doesNotMatch(source, /HeroLeakReadout|hero-leak-(readout|gauge)|hero-player__leak|breachFault|seal limit</);
  assert.doesNotMatch(css, /hero-leak-(readout|gauge)|hero-player__leak/);
});
