// The page of the game "Run the storage site": its helpers, its game state and its files.
// The numbers of the sites come from the engine. The full games use small copies of the sites,
// so that a change of the numbers does not break a test.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const StorageGame = require('../storage-game-engine.js');

const page = read('StorageGamePage.jsx');
const block = page.slice(page.indexOf('// ---- pure helpers'), page.indexOf('// ---- end of the game'));
const sg = new Function(`${block}
return { sgMakeGame, sgTaskParts, sgGoals, sgMessage, sgLossText, sgBackYear, sgLinePos, sgYearText, sgSnap,
  sgNearestHazard, sgFreePlaces, sgBetter, sgReadBest, sgVerdicts, sgRefusal, sgPlaceText, sgMapText, sgPace, sgRock,
  sgTripText, sgReopenText, SG_NO_FLOW, SG_SITES, SG_STORE, SG_WORKER, sgRules, sgWellRule, sgLossRule, SG_RELIEF_RULE, SG_GUIDE_MAX, SG_HINTS, sgOnTop, sgGuideAt,
  sgGuideText, sgTops, SG_GUIDE_KEY, SG_GUIDE_RATE, SG_GUIDE_STEPS, SG_SHUT_MONTHS, SG_CONTACT_M, SG_BAR_LINE };`)();

const geometryOf = site => StorageGame.create(site).geometry;

// The words that a player reads must follow the rules of the spec.
const plain = text => {
  assert.doesNotMatch(text, /[—!]| - /, text);
  assert.doesNotMatch(text, /n['’]t\b|['’](re|ve|ll)\b|\bit['’]s\b/i, text);
  assert.doesNotMatch(text, /undefined|NaN|null|\[object/, text);
};

// ------------------------------------------------------------------ helpers

test('the page names the sites of the engine, in the same order, and copies no text of a site', () => {
  assert.deepEqual(sg.SG_SITES.map(site => [site.id, site.name]), StorageGame.SITES.map(site => [site.id, site.name]));
  for (const site of StorageGame.SITES) {
    for (const text of [site.hook, site.task, site.lesson, site.extra.text]) {
      plain(text);
      assert.ok(!page.includes(text), `${site.id}: ${text}`);
    }
  }
  assert.match(page, /ui\.site\.hook/);
  assert.match(page, /ui\.site\.lesson/);
});

test('the targets and the limits of the sites are not written into the page', () => {
  for (const site of StorageGame.SITES) {
    assert.ok(!page.includes(`${site.target} Mt`), `${site.id}: the target`);
    assert.ok(!page.includes(`wait of ${site.waitYears}`), `${site.id}: the wait`);
  }
});

test('the task and the third mark of each site agree with its numbers', () => {
  const words = ['no', 'one', 'two', 'three', 'four'];
  for (const site of StorageGame.SITES) {
    const [goal, rules] = sg.sgTaskParts(site.task);
    assert.ok(goal.includes(`${site.target} Mt in ${site.years} years`), goal);
    assert.ok(!goal.endsWith('.') && (rules === '' || rules.endsWith('.')), site.task);
    const goals = sg.sgGoals(site);
    assert.equal(goals.length, 3);
    assert.ok(goals[0].includes(`${site.target} Mt`), goals[0]);
    assert.equal(goals[2], site.extra.text);
    const { kind, value } = site.extra;
    const number = { wells: words[value], amount: `${value} Mt`, still: `${Math.round(value * 100)} %` }[kind];
    assert.ok(number && site.extra.text.toLowerCase().includes(number.toLowerCase()), `${site.id}: ${site.extra.text}`);
  }
  assert.deepEqual(sg.sgTaskParts('Store 2 Mt. Keep it. Keep it dry.'), ['Store 2 Mt', 'Keep it. Keep it dry.']);
});

test('the year line, the year text and the year to go back to', () => {
  const site = { years: 20, waitYears: 400 };
  assert.equal(sg.sgLinePos(0, null, site), 0);
  assert.equal(sg.sgLinePos(20, null, site), 0.72);
  assert.ok(sg.sgLinePos(16, 15, site) > 0.76);
  assert.equal(sg.sgLinePos(415, 15, site), 1);
  assert.equal(sg.sgYearText(3.9, null, site), 'Year 3 of 20');
  assert.equal(sg.sgYearText(16, 15, site), '1 year after closing');
  assert.equal(sg.sgBackYear(9.5, null, 'licence'), 6);
  assert.equal(sg.sgBackYear(1.2, null, 'licence'), 0);
  // A loss in the year of the closing is a loss of the injection.
  assert.equal(sg.sgBackYear(17, 17, 'fault-co2'), 14);
  // A loss in the wait, or at the end of the time, goes back to the plan.
  assert.equal(sg.sgBackYear(230, 17, 'licence'), 0);
  assert.equal(sg.sgBackYear(25, null, 'time'), 0);
  // The steps of the guided game start at the plan.
  assert.equal(sg.sgBackYear(9.5, null, 'licence', true), 0);
});

test('a loss names its cause and the time as the year line shows it', () => {
  const site = { years: 25, target: 9 };
  for (const cause of ['fault-pressure', 'fault-co2', 'old-well', 'licence', 'closings', 'time']) {
    for (const facts of [{}, { closings: 3 }, { closings: 3, canDrill: true }, { closings: 3, relief: 'drill', canDrill: true }]) {
      const { text, tip } = sg.sgLossText(cause, 6.5, null, site, facts);
      plain(text);
      plain(tip);
    }
  }
  assert.match(sg.sgLossText('licence', 0.4, null, site).text, /in the first year/);
  assert.match(sg.sgLossText('licence', 6.5, null, site).text, /after 6 years\./);
  assert.match(sg.sgLossText('old-well', 230, 17, site).text, /213 years after the wells closed/);
  assert.match(sg.sgLossText('time', 25, null, site).text, /9 Mt/);
  assert.match(sg.sgLossText('closings', 6.5, null, site, { closings: 3 }).text, /for the third time after 6 years/);
});

test('when the time runs out, the advice comes from what the player did', () => {
  const site = { years: 25, target: 9 };
  const tip = facts => sg.sgLossText('time', 25, null, site, facts).tip;
  assert.match(tip({ closings: 0, relief: 'drill', canDrill: false }), /^Drill the relief well first\./);
  assert.match(tip({ closings: 2, relief: 'raise', canDrill: true }), /^Raise the rate of the relief well first\./);
  // Higher rates do not help when the wells closed themselves.
  for (const canDrill of [true, false]) {
    assert.match(tip({ closings: 2, relief: null, canDrill }), /Set lower rates/);
    assert.doesNotMatch(tip({ closings: 2, relief: null, canDrill }), /Raise/);
  }
  assert.equal(tip({ closings: 0, relief: null, canDrill: true, atMax: true }), 'Drill one more well.');
  assert.equal(tip({ closings: 0, relief: null, canDrill: false, atMax: false }), 'Raise the rates.');
  assert.equal(sg.sgLossRule('time', { closings: 2, relief: null }), 'well');
  assert.equal(sg.sgLossRule('time', { closings: 0, relief: null }), 'time');
  assert.equal(sg.sgLossRule('closings', { closings: 3, relief: null }), 'closings');
});

test('one message line: a warning comes before the advice of the phase', () => {
  const { near } = geometryOf('dome').warn;
  const base = { status: 'ready', phase: 'inject', playing: true, co2Wells: 1, anyWells: 1, flowing: true, faultWarn: null, wellWarn: null, nearest: null, near };
  const say = change => {
    const message = sg.sgMessage({ ...base, ...change });
    plain(message.text);
    return message;
  };
  assert.match(say({ phase: 'plan', co2Wells: 0, anyWells: 0, playing: false }).text, /^Tap the block to drill your first well\.$/);
  assert.match(say({ faultWarn: 91, wellWarn: { name: 'B', pct: 88 } }).text, /fault is at 91 %/);
  assert.equal(say({ wellWarn: { name: 'B', pct: 88 } }).tone, 'warn');
  assert.match(say({ nearest: { kind: 'old-well', distance: near - 100 } }).text, /from an old well\. Slow down/);
  assert.doesNotMatch(say({ nearest: { kind: 'old-well', distance: near + 100 } }).text, /old well/);
  assert.match(say({ reached: true }).text, /Stop now, or go on/);
  assert.match(say({ playing: false }).text, /Paused/);
  assert.match(say({ flowing: false }).text, /No CO₂ flows/);
  assert.match(say({ allClosed: true }).text, /All wells are closed/);
  assert.match(say({ phase: 'wait' }).text, /only watch/);
  assert.match(say({ preview: true }).text, /A real site has no way back/);
  assert.match(say({ status: 'error' }).text, /model stopped/);
  assert.match(say({ phase: 'failed', cause: 'time' }).text, /^The time ran out\./);
  assert.match(say({ phase: 'failed', cause: 'licence' }).text, /^The site is lost\./);
  say({ phase: 'done' });
});

test('the message line says when the pace misses the target, and when the relief well can help', () => {
  const base = { status: 'ready', phase: 'plan', playing: false, co2Wells: 1, anyWells: 1, flowing: true, faultWarn: null, wellWarn: null, nearest: null, near: 750 };
  const say = change => {
    const message = sg.sgMessage({ ...base, ...change });
    plain(message.text);
    return message.text;
  };
  assert.equal(say({ slow: true, canDrill: true }), 'At this pace you will miss the target. Raise a rate or drill a well.');
  assert.equal(say({ slow: true, phase: 'inject', playing: true }), 'At this pace you will miss the target. Raise a rate.');
  assert.match(say({ slow: true, phase: 'inject' }), /^Paused/);
  assert.match(say({ slow: true, canDrill: true, relief: 'drill' }), /Drill the relief well, then raise the rates\./);
  assert.match(say({ wellWarn: { name: 'B', pct: 88 }, relief: 'raise' }), /raise the rate of the relief well/);
  assert.match(say({ wellWarn: { name: 'B', pct: 88 }, relief: 'drill' }), /relief well also helps/);
  assert.doesNotMatch(say({ wellWarn: { name: 'B', pct: 88 }, relief: null }), /relief/);
});

test('each free place takes a well, and the wells stand apart', () => {
  for (const site of StorageGame.SITES) {
    const game = StorageGame.create(site.id);
    const wells = [];
    for (const kind of Array(site.maxWells).fill('co2').concat(site.relief ? ['water'] : [])) {
      const places = sg.sgFreePlaces(game.geometry, wells, kind);
      assert.ok(places.length, `${site.id}: no free place`);
      const result = game.addWell({ x: places[0].x, y: places[0].y, kind });
      assert.equal(result.ok, true, `${site.id}: ${result.reason}`);
      for (const other of wells) assert.ok(Math.hypot(other.x - places[0].x, other.y - places[0].y) >= 2000, `${site.id}: two wells are close`);
      wells.push(game.frame().wells.at(-1));
    }
  }
});

test('a well place in words, and the nearest danger', () => {
  const fault = geometryOf('fault');
  assert.equal(sg.sgNearestHazard(fault, 4500, 6000).kind, 'fault');
  assert.equal(sg.sgNearestHazard(fault, 19000, 6000).kind, 'licence');
  assert.match(sg.sgPlaceText(fault, 10125, 6125), /10\.1 km east and 6\.1 km north of the south-west corner, .* from the fault/);
  assert.deepEqual(sg.sgSnap(fault, 1, 1), { x: fault.dx / 2, y: fault.dy / 2 });
  // Each reason of the engine has its own sentence. The page sends no rate that is not a number.
  const reasons = [...read('storage-game-engine.js').matchAll(/(?:fail\(|return )'(phase|too-many|outside|on-hazard|on-well|fixed|closed|rate|no-well|target)'/g)].map(match => match[1]);
  assert.ok(reasons.length >= 9, String(reasons));
  for (const reason of new Set(reasons)) {
    for (const site of StorageGame.SITES) plain(sg.sgRefusal(reason, site, 'co2'));
    if (reason !== 'rate') assert.notEqual(sg.sgRefusal(reason, StorageGame.SITES[0]), sg.sgRefusal('unknown', StorageGame.SITES[0]), reason);
  }
  assert.match(sg.sgRefusal('too-many', StorageGame.SITES[4], 'water'), /one relief well/);
});

test('the pace gives the mass at the last year, and warns below the target', () => {
  const site = { years: 25, target: 20 };
  assert.deepEqual(sg.sgPace(0, 1, 0, site), { text: 'At this pace: 25 Mt by year 25.', low: false });
  assert.deepEqual(sg.sgPace(4, 0.5, 5, site), { text: 'At this pace: 14 Mt by year 25.', low: true });
  assert.equal(sg.sgPace(5, 0, 5, site), null);
});

test('the rock at a well has one of three words, and a trip has its sentences', () => {
  assert.deepEqual([1.3, 1, 0.5].map(sg.sgRock), ['Easy rock', 'Average rock', 'Slow rock']);
  // The words come from the flow of a well. The permeability alone does not tell the pressure.
  assert.doesNotMatch(read('StorageGamePage.jsx'), /\.perm\b/);
  const world = openSite({}, 'box');
  world.game.drillFree('water');
  world.settle();
  assert.ok(world.ui.wells[0].flow > 0.75, 'the button does not put the relief well in slow rock');
  for (const text of [sg.sgTripText(['A'], 11), sg.sgTripText(['A', 'B'], 11), sg.sgReopenText(['A']), sg.sgReopenText(['A', 'B', 'C']), sg.SG_NO_FLOW]) plain(text);
  assert.match(sg.sgTripText(['A'], 1), /for 1 month\./);
  assert.match(sg.sgReopenText(['A', 'B']), /^Wells A and B closed at their pressure limits\./);
  // In a closed box, more relief is the better answer to a closed well.
  assert.match(sg.sgReopenText(['A'], 'raise'), /Or raise the rate of the relief well\. Then press Play\.$/);
  assert.match(sg.sgReopenText(['A'], 'drill'), /A relief well also helps\. Then press Play\.$/);
  for (const help of ['raise', 'drill']) plain(sg.sgReopenText(['A', 'B'], help));
  // The player hears two times what the next closing costs.
  assert.match(sg.sgTripText(['A'], 12, 2, 3), /for 12 months\. The third time ends the game\.$/);
  assert.match(sg.sgTripText(['A', 'B'], 12, 1, 3), /closed themselves\. One more time ends the game\.$/);
  assert.doesNotMatch(sg.sgTripText(['A'], 12, 0, 3), /ends the game/);
  assert.match(sg.sgReopenText(['A'], null, 1), /One more time ends the game\. Set a lower rate, then press Play\.$/);
});

test('a screen reader gets the places of the dome, the fault and the old wells of each site', () => {
  for (const site of StorageGame.SITES) {
    const text = sg.sgMapText(geometryOf(site.id));
    plain(text);
    assert.match(text, /From the south-west corner|This site has no dome/, site.id);
    assert.equal(/a fault runs/i.test(text), site.faultLimits.length > 0, `${site.id}: ${text}`);
    assert.equal(/old wells? (are|is) at/i.test(text), site.oldWells.length > 0, `${site.id}: ${text}`);
  }
});

test('the best result: more marks first, then more CO₂, and bad storage does no harm', () => {
  const two = { marks: [true, true, false], mt: 30 };
  assert.equal(sg.sgBetter({ marks: [true, true, true], mt: 20 }, two), true);
  assert.equal(sg.sgBetter({ marks: [true, false, true], mt: 29 }, two), false);
  assert.equal(sg.sgBetter(two, undefined), true);
  assert.deepEqual(sg.sgReadBest({ getItem: () => '{"dome":{"marks":[true],"mt":2},"box":5}' }), { dome: { marks: [true], mt: 2 } });
  assert.deepEqual(sg.sgReadBest({ getItem: () => 'not JSON' }), {});
  assert.deepEqual(sg.sgReadBest({ getItem: () => { throw new Error('blocked'); } }), {});
});

test('each mark of a result has one sentence', () => {
  const site = { target: 5, extra: { kind: 'amount', value: 9, text: 'Store 9 Mt or more.' } };
  const lines = sg.sgVerdicts({ marks: [true, false, false], trips: 2, mt: 6.25, co2Wells: 1, still: 0.5 }, site);
  lines.forEach(plain);
  assert.match(lines[0], /You stored 5 Mt/);
  assert.match(lines[1], /2 times/);
  assert.match(lines[2], /Not this time: Store 9 Mt or more\. You stored 6\.3 Mt\./);
  // A mark that the player got is in the past tense.
  for (const extra of [{ kind: 'wells', value: 1 }, { kind: 'wells', value: 2 }, { kind: 'amount', value: 9 }, { kind: 'still', value: 0.8 }]) {
    const done = sg.sgVerdicts({ marks: [true, true, true], trips: 0, mt: 10, co2Wells: 1, still: 0.9 }, { target: 5, extra: { ...extra, text: 'Do it.' } });
    done.forEach(plain);
    assert.doesNotMatch(done[2], /^(Use|Store)\b/);
  }
});

// ------------------------------------------------------------------ the rules, the hints and the guide

test('the rules that the page states use the numbers of the engine', () => {
  const engine = read('storage-game-engine.js');
  assert.equal(Number(engine.match(/const CONTACT_COLUMN = ([\d.]+);/)[1]), sg.SG_CONTACT_M);
  assert.equal(Number(engine.match(/const SHUT_YEARS = ([\d.]+);/)[1]) * 12, sg.SG_SHUT_MONTHS);
  assert.equal(sg.SG_BAR_LINE, 5);
  assert.match(read('storage-game-view.js'), /\/ 5\.0\b/, 'the picture draws one pressure line for each 5 bar');
});

test('each site states its own rules, and only the rules that it has', () => {
  for (const site of StorageGame.SITES) {
    const geometry = geometryOf(site.id);
    const rules = sg.sgRules(site, geometry);
    assert.deepEqual(rules.map(rule => rule.id), ['fault-pressure', 'fault-co2', 'old-well', 'licence', 'closings', 'time']);
    const has = Object.fromEntries(rules.map(rule => [rule.id, rule.has]));
    assert.equal(has['fault-pressure'], site.faultLimits.length > 0, site.id);
    assert.equal(has['fault-co2'], site.faultLimits.length > 0, site.id);
    assert.equal(has['old-well'], site.oldWells.length > 0, site.id);
    assert.equal(has.licence, !geometry.closed, site.id);
    for (const rule of rules) {
      plain(rule.title);
      plain(rule.rule);
      if (rule.avoid) plain(rule.avoid);
    }
    const [pressure, , , , closings, time] = rules;
    assert.match(closings.rule, /for the third time/);
    assert.equal(geometry.maxClosings, 3);
    if (site.faultLimits.length) assert.ok(pressure.rule.includes(`${site.faultLimits[0]} bar`), pressure.rule);
    assert.ok(time.rule.includes(`year ${site.years}`) && time.rule.includes(`${site.target} Mt`), time.rule);
    const well = sg.sgWellRule(site, geometry);
    well.forEach(plain);
    assert.ok(well[0].includes(`${Math.round(geometry.wellLimitBar)} bar`), well[0]);
  }
  sg.SG_RELIEF_RULE.forEach(plain);
  const engine = read('storage-game-engine.js');
  const { space } = geometryOf('dome');
  assert.equal(space.well, Number(engine.match(/const WELL_SPACE = (\d+);/)[1]));
  assert.equal(space.hazard, Number(engine.match(/const HAZARD_SPACE = (\d+);/)[1]));
});

// A game from a plan: wells in the free places that the drill button uses, each at one rate.
const playPlan = (id, rates, water, at) => {
  const game = StorageGame.create(id);
  const wells = rates.map(rate => [rate, 'co2']).concat(water ? [[water, 'water']] : []);
  for (const [rate, kind] of wells) {
    const place = at || sg.sgFreePlaces(game.geometry, game.frame().wells, kind)[0];
    const result = game.addWell({ x: place.x, y: place.y, kind });
    assert.equal(result.ok, true, `${id}: ${result.reason}`);
    game.setRate(result.id, rate);
  }
  assert.equal(game.start().ok, true);
  let frame = game.frame();
  let trips = 0;
  while (frame.phase === 'inject' || frame.phase === 'wait') {
    frame = game.step();
    trips += frame.events.filter(event => event.type === 'trip').length;
  }
  return { frame, trips };
};

test('each site has a hint, and a game that follows the hint gets all three marks', () => {
  const plans = { dome: [[1.1, 1.1]], tight: [[0.4, 0.4, 0.4, 0.4]], fault: [[0.4, 0.4, 0.4]], slope: [[0.4, 0.4, 0.4]], box: [[0.4, 0.4, 0.3], 2] };
  assert.deepEqual(Object.keys(sg.SG_HINTS), StorageGame.SITES.map(site => site.id));
  for (const [id, [rates, water]] of Object.entries(plans)) {
    plain(sg.SG_HINTS[id]);
    const { frame, trips } = playPlan(id, rates, water);
    assert.equal(frame.phase, 'done', id);
    assert.deepEqual([frame.marks.target, frame.marks.calm, frame.marks.extra], [true, true, true], id);
    assert.equal(trips, 0, id);
  }
});

test('the rate of the guided game closes no well on the top of the dome, and reaches the target', () => {
  const geometry = geometryOf('dome');
  const top = sg.sgTops(geometry, 1)[0];
  const { frame, trips } = playPlan('dome', [sg.SG_GUIDE_RATE], 0, sg.sgSnap(geometry, top.x, top.y));
  assert.equal(frame.phase, 'done');
  assert.equal(frame.marks.target, true);
  assert.equal(trips, 0);
});

test('the step of the guide comes from the state of the game, and each step has its words', () => {
  const at = (change, flags = {}) => sg.sgGuideAt(flags, { phase: 'plan', co2: [], startRate: 1, ...change });
  const well = (asked, onTop = true) => [{ asked, closedUntil: null, name: 'A', onTop }];
  assert.equal(at({}), 1);
  assert.equal(at({ co2: well(1) }), 2);
  assert.equal(at({ co2: well(1) }, { placed: true }), 3);
  assert.equal(at({ co2: well(0.7) }), 3);
  assert.equal(at({ co2: well(sg.SG_GUIDE_RATE) }), 4);
  // A well in a bad place or with a high rate keeps its step open, so a loss does not come again.
  assert.equal(at({ co2: well(sg.SG_GUIDE_RATE, false) }, { placed: true }), 2);
  assert.equal(at({ co2: well(sg.SG_GUIDE_MAX + 0.1) }, { placed: true }), 3);
  assert.equal(at({ co2: [...well(sg.SG_GUIDE_RATE), ...well(3)] }, { placed: true }), 3);
  assert.equal(at({ phase: 'inject', co2: well(3, false) }), 5);
  assert.equal(at({ phase: 'inject', co2: well(1.5) }), 5);
  assert.equal(at({ phase: 'inject', co2: well(1.5) }, { paused: true, resumed: true }), 6);
  assert.equal(at({ phase: 'wait' }), 7);
  assert.equal(at({ phase: 'done' }), sg.SG_GUIDE_STEPS + 1);
  const site = StorageGame.SITES[0];
  const facts = { name: 'A', site, playing: false, canStop: false, closed: false, idle: false, lost: false, look: '', closings: 0, lastTime: 'third', off: false, fast: false, count: 1 };
  const states = [{}, { playing: true }, { canStop: true }, { canStop: true, count: 2 }, { closed: true }, { idle: true }, { idle: true, closings: 1 }, { lost: true },
    { look: 'year 3 of 25' }, { off: true }, { fast: true }];
  for (let step = 1; step <= sg.SG_GUIDE_STEPS + 1; step++) {
    for (const change of states) {
      for (const flags of [{}, { paused: true }]) {
        const words = sg.sgGuideText(step, flags, { ...facts, ...change });
        plain(words.title);
        plain(words.text);
        plain(words.act);
      }
    }
  }
});

// ------------------------------------------------------------------ the game state

// A small copy of a site: a low target and a short time.
const small = (id, changes) => ({ ...StorageGame.SITES.find(site => site.id === id), target: 1, years: 3, waitYears: 4, ...changes });

// The clock, the storage and the worker of a browser, in memory. The worker is the real worker file.
const browser = (changes = {}) => {
  const workerSource = read('storage-game-worker.js');
  const state = { time: 0, id: 0, frames: new Map(), workers: [], sent: [], inbox: [], saved: {} };
  const env = {
    createWorker: () => {
      const worker = { onmessage: null, onerror: null, dead: false };
      const self = { postMessage: data => { if (!worker.dead) state.inbox.push([worker, structuredClone(data)]); } };
      const engine = { create: id => StorageGame.create(typeof id === 'string' ? small(id, changes) : id) };
      new Function('self', 'importScripts', 'StorageGame', workerSource)(self, () => {}, engine);
      worker.postMessage = data => {
        state.sent.push(data);
        self.onmessage({ data: structuredClone(data) });
      };
      worker.terminate = () => { worker.dead = true; };
      state.workers.push(worker);
      return worker;
    },
    requestFrame: callback => {
      state.frames.set(++state.id, callback);
      return state.id;
    },
    cancelFrame: id => state.frames.delete(id),
    storage: { getItem: key => state.saved[key] ?? null, setItem: (key, value) => { state.saved[key] = value; } }
  };
  const game = sg.sgMakeGame(env);
  let ui = game.state();
  game.connect(next => { ui = next; }, () => {});

  // One screen frame: the answers of the worker arrive, then the animation frames run.
  const tick = (ms = 20) => {
    state.time += ms;
    for (const [worker, data] of state.inbox.splice(0)) if (!worker.dead) worker.onmessage({ data });
    const frames = [...state.frames.values()];
    state.frames.clear();
    frames.forEach(callback => callback(state.time));
  };
  const settle = () => {
    for (let i = 0; i < 6; i++) tick(1);
  };
  const until = (check, limit = 4000) => {
    for (let i = 0; i < limit; i++) {
      if (check(ui)) return;
      tick();
    }
    throw new Error(`the game did not get there: ${ui.phase}, ${ui.message.text}`);
  };
  const quiet = () => {
    const sent = state.sent.length;
    for (let i = 0; i < 20; i++) tick();
    assert.equal(state.frames.size, 0, 'no animation frame waits');
    assert.equal(state.sent.length, sent, 'no message to the worker');
  };
  return { game, state, tick, settle, until, quiet, get ui() { return ui; } };
};

const openSite = (changes, id = 'dome') => {
  const world = browser(changes);
  world.game.begin(id);
  world.until(ui => ui.status === 'ready');
  return world;
};
const drillOne = world => {
  world.game.drill(9875, 6125);
  world.settle();
  assert.equal(world.ui.wells.length, 1);
  return world.ui.wells[0].id;
};

test('the worker opens the site and nothing runs while the player plans', () => {
  const world = openSite();
  assert.equal(world.ui.phase, 'plan');
  assert.equal(world.ui.message.key, 'empty');
  assert.deepEqual(world.state.sent[0], { type: 'open', site: 'dome', id: 1 });
  world.quiet();
});

test('a full game: drill, inject, stop, wait, result, best result', () => {
  const world = openSite({ extra: { kind: 'wells', value: 1, text: 'Use one well only.' } });
  const id = drillOne(world);
  world.game.setRate(id, 1.2);
  world.settle();
  assert.equal(world.ui.wells[0].asked, 1.2);
  world.game.start();
  world.until(ui => ui.canStop);
  assert.equal(world.ui.playing, true);
  assert.match(world.ui.message.text, /Stop now|Lower|Slow down/);
  world.game.stop();
  world.until(ui => ui.result);
  assert.equal(world.ui.phase, 'done');
  assert.deepEqual(world.ui.result.marks, [true, true, true]);
  assert.ok(world.ui.result.mt >= 1);
  const best = JSON.parse(world.state.saved[sg.SG_STORE]);
  assert.deepEqual(best.dome.marks, [true, true, true]);
  world.quiet();
});

test('the last month before the wells close gives no message about a stop', () => {
  const world = openSite({ years: 5, target: 2 });
  drillOne(world);
  world.game.start();
  const keys = new Set();
  world.until(ui => { keys.add(ui.message.key); return ui.phase === 'wait'; });
  assert.ok(!keys.has('still'), [...keys].join(', '));
});

test('pause, a hidden tab and a game out of view stop the loop and the messages', () => {
  const world = openSite({ years: 12, target: 50 });
  drillOne(world);
  world.game.start();
  world.until(ui => world.game.values().time > 1);
  world.game.pause();
  world.settle();
  world.quiet();
  const paused = world.game.values().time;
  world.game.play();
  world.until(() => world.game.values().time > paused + 1);
  for (const reason of ['tab', 'view']) {
    world.game.suspend(reason, true);
    world.settle();
    world.quiet();
    const held = world.game.values().time;
    world.game.suspend(reason, false);
    world.until(() => world.game.values().time > held);
  }
});

test('too little CO₂ in time is a loss, and the player can go back', () => {
  const world = openSite({ years: 5, target: 50 });
  const id = drillOne(world);
  world.game.start();
  world.game.setSpeed(true);
  world.until(ui => ui.loss);
  assert.equal(world.ui.loss.cause, 'time');
  assert.equal(world.ui.playing, false);
  world.quiet();
  world.game.goBack();
  world.until(ui => !ui.loss && ui.phase === 'plan');
  assert.match(world.ui.message.text, /You are back at the plan/);
  assert.equal(world.ui.wells[0].id, id);
  assert.equal(world.ui.wells[0].canMove, true);
});

test('a look at an earlier year changes nothing until the player acts', () => {
  const world = openSite({ years: 8, target: 50 });
  const id = drillOne(world);
  world.game.start();
  world.until(() => world.game.values().time > 4.3);
  world.game.lookAt(0.72 * 2 / 8);
  world.settle();
  assert.equal(world.ui.preview, true);
  assert.equal(world.game.values().time, 2);
  world.game.lookLatest();
  assert.ok(world.game.values().time > 4);
  world.game.lookStep(-1);
  world.game.lookStep(-1);
  world.settle();
  assert.ok(world.game.values().time < 4);
  world.game.lookAt(0.72 * 2 / 8);
  world.settle();
  // A new rate goes on from the year that the player looks at.
  world.game.setRate(id, 0.6);
  // The year stays in view until the worker answers. A second value does not go back again.
  assert.equal(world.game.values().time, 2);
  world.game.setRate(id, 0.5);
  assert.equal(world.state.sent.filter(data => data.call === 'rewind').length, 1);
  world.settle();
  assert.equal(world.game.values().time, 2);
  assert.equal(world.ui.wells[0].asked, 0.5);
  assert.match(world.ui.message.text, /back at year 2/);
});

test('a fast drag on the year line asks for one year at a time, and the last place wins', () => {
  const world = openSite({ years: 8, target: 50 });
  drillOne(world);
  world.game.start();
  world.until(() => world.game.values().time > 6.3);
  world.game.pause();
  world.settle();
  const asked = () => world.state.sent.filter(data => data.call === 'frameAt').map(data => data.args[0]);
  for (const year of [6, 5, 4, 3, 2]) world.game.lookAt(0.72 * year / 8);
  assert.deepEqual(asked(), [6]);
  world.settle();
  assert.deepEqual(asked(), [6, 2]);
  assert.equal(world.game.values().time, 2);
  // A look that the player leaves does not come back into view.
  world.game.lookAt(0.72 * 4 / 8);
  world.game.lookLatest();
  world.settle();
  assert.equal(world.ui.preview, false);
  assert.ok(world.game.values().time > 6);
});

test('a stop inside a year is a stored year of its own', () => {
  const world = openSite({ years: 8, target: 1.5, extra: { kind: 'wells', value: 1, text: 'Use one well only.' } });
  const id = drillOne(world);
  world.game.setRate(id, 1);
  world.settle();
  world.game.start();
  world.until(ui => ui.canStop);
  world.game.pause();
  world.settle();
  const at = world.game.values().time;
  assert.ok(Math.abs(at - Math.round(at)) > 0.01, `the stop is at ${at} years`);
  world.game.stop();
  world.until(ui => ui.result);
  // The list of the page and the years of the worker are the same.
  for (;;) {
    world.game.lookStep(-1);
    world.settle();
    if (world.game.values().time <= at + 1e-6) break;
  }
  assert.ok(Math.abs(world.game.values().time - at) < 1e-6, `${world.game.values().time} and ${at}`);
  world.game.playFromHere();
  world.until(ui => ui.result);
  assert.equal(world.ui.phase, 'done');
});

test('a loss during the injection goes back three years', () => {
  // A licence line close to the well, so that the CO₂ crosses it after some years.
  const world = openSite({ years: 12, target: 50, licence: [8750, 5000, 11000, 7250] });
  const id = drillOne(world);
  world.game.setRate(id, 1);
  world.settle();
  world.game.start();
  world.game.setSpeed(true);
  world.until(ui => ui.loss);
  assert.equal(world.ui.loss.cause, 'licence');
  const lost = world.game.values().time;
  assert.ok(lost > 4, `a loss after ${lost} years`);
  world.game.goBack();
  world.until(ui => !ui.loss && ui.phase === 'inject');
  const back = Math.floor(lost - 3 + 1e-6);
  assert.ok(Math.abs(world.game.values().time - back) < 1e-6, 'three years before');
  assert.match(world.ui.message.text, new RegExp(`You are back at year ${back}\\b`));
});

test('in an earlier year, a tap, a drill or a drag keeps the later years', () => {
  const world = openSite({ years: 8, target: 50 });
  const id = drillOne(world);
  world.game.start();
  world.until(() => world.game.values().time > 4.3);
  world.game.pause();
  world.settle();
  const latest = world.game.values().time;
  world.game.lookAt(0.72 * 2 / 8);
  world.settle();
  const sent = world.state.sent.length;
  for (const act of [
    () => world.game.drill(6125, 6125),
    () => world.game.drillFree('co2'),
    () => world.game.drill(100, 100),
    () => world.game.move(id, 6125, 6125),
    () => world.game.nudge(id, 1, 0),
    () => world.game.remove(id)
  ]) {
    act();
    world.settle();
    assert.equal(world.ui.message.text, 'Press Play from here first.');
    assert.equal(world.ui.preview, true);
    assert.equal(world.game.values().time, 2);
  }
  assert.equal(world.state.sent.length, sent, 'no message to the worker');
  world.game.lookLatest();
  assert.equal(world.game.values().time, latest);
});

test('a well that closes itself keeps its message, and the run pauses when it opens again', () => {
  // Slow rock and a very high rate, so that the well reaches its limit at once.
  const world = openSite({ years: 5, target: 50, maxRate: 50 }, 'tight');
  const id = drillOne(world);
  world.game.setRate(id, 50);
  world.settle();
  world.game.start();
  world.until(ui => /reached its limit and closed itself/.test(ui.message.text));
  const trip = world.ui.message.text;
  for (let i = 0; i < 10; i++) world.tick();
  assert.equal(world.ui.playing, true);
  assert.equal(world.ui.message.text, trip);
  world.until(ui => !ui.playing);
  assert.equal(world.ui.message.text, sg.sgReopenText(['A']));
  const held = world.game.values().time;
  assert.ok(held >= 1 && held < 2, `a pause at year ${held}`);
  world.quiet();
  // Play does not run the years while no CO₂ flows.
  world.game.play();
  world.settle();
  assert.equal(world.ui.playing, false);
  assert.equal(world.ui.message.text, sg.SG_NO_FLOW);
  world.quiet();
  assert.equal(world.game.values().time, held);
});

test('a start with all rates at zero does not run the years', () => {
  const world = openSite({ years: 5, target: 50 });
  const id = drillOne(world);
  world.game.setRate(id, 0);
  world.settle();
  world.game.start();
  world.until(ui => ui.phase === 'inject' && !ui.playing);
  assert.equal(world.ui.message.text, sg.SG_NO_FLOW);
  assert.ok(world.game.values().time < 0.2, 'the years did not run');
  world.quiet();
});

test('a broken worker gives a message, and the site starts again with the planned wells', () => {
  const world = openSite();
  const id = drillOne(world);
  world.game.setRate(id, 0.7);
  world.settle();
  const before = world.ui.wells[0];
  world.state.workers[0].onerror({ preventDefault() {} });
  assert.equal(world.ui.status, 'error');
  assert.match(world.ui.message.text, /The model stopped/);
  world.quiet();
  world.game.retry();
  world.until(ui => ui.status === 'ready' && ui.wells.length === 1 && ui.wells[0].asked === 0.7);
  assert.equal(world.state.workers.length, 2);
  assert.deepEqual([world.ui.wells[0].x, world.ui.wells[0].y], [before.x, before.y]);
});

test('a new open ends a worker that does not answer', () => {
  const world = browser();
  world.game.begin('dome');
  world.state.inbox.length = 0;
  for (let i = 0; i < 40; i++) world.tick(1000);
  assert.equal(world.ui.status, 'loading');
  world.game.open('dome');
  assert.equal(world.state.workers.length, 2);
  assert.equal(world.state.workers[0].dead, true);
  world.until(ui => ui.status === 'ready');
});

test('a tap on a place that takes no well gives the reason', () => {
  const world = openSite();
  world.game.drill(100, 100);
  world.settle();
  assert.equal(world.ui.wells.length, 0);
  assert.equal(world.ui.message.text, 'Keep the wells inside the licence line.');
});

test('a message stays while it is true, and no clock takes it away', () => {
  const world = openSite({ years: 5, target: 50 });
  world.game.start();
  assert.equal(world.ui.message.text, 'Drill a CO₂ well first.');
  for (let i = 0; i < 40; i++) world.tick(1000);
  assert.equal(world.ui.message.text, 'Drill a CO₂ well first.');
  const id = drillOne(world);
  assert.notEqual(world.ui.message.text, 'Drill a CO₂ well first.');
  world.game.drill(100, 100);
  world.settle();
  for (let i = 0; i < 40; i++) world.tick(1000);
  assert.equal(world.ui.message.text, 'Keep the wells inside the licence line.');
  world.game.setRate(id, 0.8);
  world.settle();
  assert.notEqual(world.ui.message.text, 'Keep the wells inside the licence line.');
});

test('a tap or a drag that the game cannot take gets the reason', () => {
  const world = openSite({ years: 8, target: 1 });
  const id = drillOne(world);
  world.game.start();
  world.until(ui => ui.canStop);
  world.game.move(id, 6125, 6125);
  world.settle();
  assert.equal(world.ui.message.text, sg.sgRefusal('fixed', StorageGame.SITES[0]));
  world.game.stop();
  world.until(ui => ui.phase === 'wait');
  world.game.pause();
  world.settle();
  world.game.drill(6125, 6125);
  world.settle();
  assert.equal(world.ui.message.text, sg.sgRefusal('phase', StorageGame.SITES[0]));
  assert.equal(world.ui.wells.length, 1);
});

test('the guided game goes step by step with the state of the game, and back shows an earlier step', () => {
  const world = openSite();
  assert.equal(world.ui.ask, true);
  world.game.guideStart();
  world.settle();
  const step = () => world.ui.guide.step;
  assert.equal(world.ui.ask, false);
  assert.equal(world.state.saved[sg.SG_GUIDE_KEY], 'seen');
  assert.equal(step(), 1);
  // A tap far from the dome drills nothing and gets a sentence.
  world.game.drill(2500, 10000);
  world.settle();
  assert.equal(world.ui.wells.length, 0);
  assert.equal(world.ui.guide.wrong, 'CO₂ runs uphill. Tap the light ground.');
  const id = drillOne(world);
  assert.equal(world.ui.guide.wrong, '');
  assert.equal(step(), 2);
  assert.equal(world.ui.guide.next, true);
  world.game.guideBack();
  assert.equal(step(), 1);
  assert.equal(world.ui.guide.act, 'This step is done. Press Next.');
  world.game.guideNext();
  assert.equal(step(), 2);
  world.game.guideNext();
  assert.equal(step(), 3);
  world.game.setRate(id, sg.SG_GUIDE_RATE);
  world.settle();
  assert.equal(step(), 4);
  world.game.start();
  world.until(ui => ui.playing);
  assert.equal(step(), 5);
  world.game.pause();
  assert.equal(world.ui.guide.act, 'Press Play.');
  world.game.play();
  assert.equal(step(), 6);
  world.until(ui => ui.canStop);
  assert.equal(world.ui.guide.target, 'stop');
  world.game.stop();
  world.until(ui => ui.guide.step === 7);
  world.until(ui => ui.result);
  assert.equal(world.ui.guide.done, true);
  world.game.guideEnd();
  assert.equal(world.ui.guide, null);
});

test('a loss in the guided game is explained, and the guide goes on after Go back', () => {
  const world = openSite({ years: 5, target: 50 });
  world.game.guideStart();
  world.settle();
  const id = drillOne(world);
  world.game.setRate(id, sg.SG_GUIDE_RATE);
  world.settle();
  world.game.start();
  world.game.setSpeed(true);
  world.until(ui => ui.loss);
  assert.equal(world.ui.guide.title, 'The game is over');
  assert.equal(world.ui.guide.target, 'back');
  world.game.goBack();
  world.until(ui => !ui.loss && ui.phase === 'plan');
  assert.equal(world.ui.guide.step, 4);
});

test('the guide asks for a better place and a lower rate before it asks for the start', () => {
  const world = openSite();
  world.game.guideStart();
  world.settle();
  const id = drillOne(world);
  world.game.guideNext();
  world.game.move(id, 1625, 6125);
  world.settle();
  const guide = () => world.ui.guide;
  assert.equal(guide().step, 2);
  assert.match(guide().text, /^Well A is not on the light top\./);
  assert.equal(guide().next, false);
  world.game.setRate(id, sg.SG_GUIDE_RATE);
  world.settle();
  assert.equal(guide().step, 2, 'the rate does not hide the bad place');
  world.game.move(id, 9875, 6125);
  world.settle();
  assert.equal(guide().step, 4);
  world.game.setRate(id, 3);
  world.settle();
  assert.equal(guide().step, 3);
  assert.match(guide().text, /^Well A is fast\./);
  assert.equal(guide().target, 'rate');
  assert.equal(guide().well, id);
});

test('the guide says how to leave an earlier year, and keeps its step', () => {
  const world = openSite();
  world.game.guideStart();
  world.settle();
  const id = drillOne(world);
  world.game.setRate(id, sg.SG_GUIDE_RATE);
  world.settle();
  world.game.start();
  world.until(() => world.game.values().time > 1.5);
  world.game.pause();
  world.game.lookAt(0);
  world.settle();
  assert.equal(world.ui.preview, true);
  assert.equal(world.ui.guide.step, 5);
  assert.equal(world.ui.guide.target, 'now');
  assert.match(world.ui.guide.text, /^The picture shows year 0 of 3\./);
  world.game.lookLatest();
  world.settle();
  assert.equal(world.ui.guide.step, 5);
  assert.equal(world.ui.guide.act, 'Press Play.');
});

test('the third closing ends the game, after two warnings', () => {
  const world = openSite({ years: 9, target: 400, maxRate: 50 }, 'tight');
  const id = drillOne(world);
  const said = [];
  world.game.setRate(id, 50);
  world.settle();
  world.game.start();
  for (let time = 1; time <= 3; time++) {
    world.until(ui => ui.loss || /reached its limit and closed itself/.test(ui.message.text));
    if (world.ui.loss) break;
    said.push(world.ui.message.text);
    assert.equal(world.ui.closings, time);
    world.until(ui => !ui.playing);
    world.game.setRate(id, 50);
    world.settle();
    world.game.play();
  }
  assert.equal(said.length, 2);
  assert.match(said[0], /The third time ends the game\.$/);
  assert.match(said[1], /One more time ends the game\.$/);
  assert.equal(world.ui.loss.cause, 'closings');
  assert.equal(world.ui.loss.facts.closings, 3);
  assert.equal(world.ui.message.rule, 'closings');
});

test('the guided game starts again on the dome, from another site', () => {
  const world = openSite({}, 'tight');
  world.game.guideStart();
  world.until(ui => ui.status === 'ready');
  assert.equal(world.ui.siteId, 'dome');
  assert.equal(world.ui.guide.step, 1);
});

// ------------------------------------------------------------------ files

test('the page loads its bundle after React and takes no script from another server', () => {
  const html = read('storage-game.html');
  const scripts = [...html.matchAll(/<script defer src="([^"]+)"/g)].map(match => match[1].split('?')[0]);
  assert.deepEqual(scripts, ['./assets/storage-map/react-18.3.1.min.js', './assets/storage-map/react-dom-18.3.1.min.js', './storage-game-bundle.js', './bundle.js']);
  assert.doesNotMatch(html, /<script[^>]+src="https?:/);
  assert.match(html, /<html lang="en" class="site-game">/);
  assert.match(html, /<title>Run the storage site: a CO₂ storage game<\/title>/);
  assert.match(html, /data-page="storage-game"/);
});

test('the build makes the bundle from the picture and the page, without the engine', () => {
  assert.match(read('build.js'), /const storageGameFiles = \['storage-game-view\.js', 'StorageGamePage\.jsx'\];/);
  const bundle = read('storage-game-bundle.js');
  assert.match(bundle, /StorageGamePage/);
  assert.match(bundle, /StorageGameView/);
  assert.doesNotMatch(bundle, /ve2d-model\.js\b|const SITES=deepFreeze/);
  assert.match(read('App.jsx'), /sitePage === 'storage-game' && typeof StorageGamePage === 'function'/);
  assert.equal(sg.SG_WORKER.split('?')[0], './storage-game-worker.js');
});

test('each top-level name of the page starts with sg, Sg or SG_', () => {
  const names = [...page.matchAll(/^const (\w+)\b/gm)].map(match => match[1]);
  assert.ok(names.length > 40);
  for (const name of names) assert.match(name, /^(sg|Sg|SG_)|^StorageGamePage$/, name);
});

test('the page says what is real, links the 90 % rule and leaves out what the spec leaves out', () => {
  assert.ok(page.includes('https://www.ecfr.gov/current/title-40/chapter-I/subchapter-D/part-146/subpart-H/section-146.88'));
  assert.ok(page.includes('The permeability of the rock changes from place to place. The field is made up.'));
  assert.ok(page.includes('Mt means million tonnes.'));
  assert.ok(page.includes('90 % of a typical fracture pressure'));
  assert.ok(page.includes('The pressure stays fixed at the open edges of the block.'));
  assert.doesNotMatch(page, /methane|natural gas|three phase|the first game/i);
});
