// The pace of the live art: a slow computer gets fewer frames and fewer small movements, a fast one keeps the full art.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8').replace(/\r\n/g, '\n');
const make = () => {
  const root = { dataset: {} };
  return { root, ...new Function('document', `const siteLite = 0;\n${read('HeroPace.js')}\nreturn { heroPace, heroPaceSet, heroPaceJudge, HERO_PACE_FRAME_MS };`)({ documentElement: root }) };
};
// Feeds frames of a fixed length for some seconds and gives the last level.
const play = (judge, clock, ms, seconds) => {
  let level = 0;
  for (const end = clock.now + seconds * 1000; clock.now < end; clock.now += ms) level = judge(clock.now);
  return level;
};

test('a computer that keeps up stays at the full art', () => {
  for (const ms of [6.9, 10, 16.7, 20]) assert.equal(play(make().heroPaceJudge(), { now: 1000 }, ms, 60), 0, `${ms} ms`);
});

test('a slow computer goes to level 1 in some seconds, and a very slow one to level 2', () => {
  const slow = make().heroPaceJudge(), clock = { now: 0 };
  assert.equal(play(slow, clock, 34, 5), 0, 'two slow windows are necessary');
  assert.equal(play(slow, clock, 34, 3), 1);
  assert.equal(play(slow, clock, 34, 30), 1, 'level 1 is sufficient');
  assert.equal(play(make().heroPaceJudge(), { now: 0 }, 120, 14), 2);
});

test('the start of the page, one slow moment and a hidden tab do not count', () => {
  const judge = make().heroPaceJudge(), clock = { now: 0 };
  assert.equal(play(judge, clock, 200, 2.4), 0);
  assert.equal(play(judge, clock, 16, 3), 0);
  assert.equal(play(judge, clock, 60, 1.4), 0);
  assert.equal(play(judge, clock, 16, 6), 0);
  clock.now += 600000;
  assert.equal(play(judge, clock, 16, 6), 0);
});

test('a scroll and a covered window do not count', () => {
  const judge = make().heroPaceJudge();
  let now = 0;
  for (; now < 5000; now += 10) judge(now);
  for (let i = 0; i < 100; i++, now += 80) assert.equal(judge(now, 50 * i), 0, 'the scroll draws new rock');
  for (; now < 60000; now += 1010) assert.equal(judge(now, 4950), 0, 'a covered window draws one frame per second');
  let level = 0;
  for (const end = now + 8000; now < end; now += 40) level = judge(now, 4950);
  assert.equal(level, 1, 'a slow computer at rest still gets the light mode');
});

test('a level sets the frame time, the mark on the page and the listeners', () => {
  const { root, heroPace, heroPaceSet, HERO_PACE_FRAME_MS } = make(), heard = [];
  assert.equal(heroPace.ms, 0);
  heroPace.listeners.add(level => heard.push(level));
  heroPaceSet(1); heroPaceSet(2);
  assert.deepEqual([heroPace.ms, root.dataset.pace, heard], [HERO_PACE_FRAME_MS[2], '2', [1, 2]]);
});

test('each live loop follows the pace, and the stars are not there by day', () => {
  const hero = read('SubsurfaceHero.jsx'), css = read('colors_and_type.css');
  assert.equal(hero.match(/now - last < heroPace\.ms\) return;/g).length, 2);
  assert.match(hero, /Math\.max\(HERO_CLOCK_FRAME_MS, heroPace\.ms\)/);
  assert.match(read('HeroWaterLive.jsx'), /now - last < heroPace\.ms\) return;/);
  assert.match(read('HeroSea.jsx'), /heroPace\.level < 2/);
  assert.match(read('GeologicalDescent.jsx'), /Math\.max\(32, heroPace\.ms\)/);
  assert.match(hero, /\{stars && <SkyStars \/>\}/);
  assert.match(css, /:root\[data-pace="2"\] \.hero-bed-photo \{ display: none; \}/);
});

test('the art keeps its memory small', () => {
  const hero = read('SubsurfaceHero.jsx'), descent = read('GeologicalDescent.jsx');
  assert.match(hero, /setRun\(event\.data\); worker\.terminate\(\);/, 'the worker stops after its run');
  assert.match(descent, /DESCENT_LIGHT_SCALE = 1 \/ 3/);
  assert.doesNotMatch(descent, /feTurbulence|descent-wrap-mask/, 'no filter and no mask in a pattern');
  for (const rock of ['sandstone', 'limestone', 'shale', 'siltstone', 'dolomite', 'basement', 'grain']) assert.ok(fs.statSync(path.join(__dirname, `../assets/rock-${rock}.webp`)).size < 90000);
});
