const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const VE2D = require('../ve2d-model.js');
const StorageGame = require('../storage-game-engine.js');
const StorageGameSolver = require('../storage-game-solver.js');

const { SITES, create } = StorageGame;
const { YEAR, BAR, MT } = VE2D;
const root = path.join(__dirname, '..');

// ---------------------------------------------------------------- a simple player

// Positions are in km. A step is [year, rate in Mt/yr].
const well = (x, y, rate) => ({ x, y, steps: [[0, rate]] });
const ramp = (x, y, rate, first = 0.5) => ({ x, y, steps: [[0, rate * first], [1, rate * (1 + first) / 2], [2, rate]] });
const water = (x, y, rate) => ({ ...well(x, y, rate), kind: 'water' });
const MAX = 99;

// Two frames are the same to the last bit. A short message: the arrays have 61440 values.
const sameFrame = (actual, expected, label = '') => {
  for (const key of ['h', 'trail', 'p']) {
    let count = 0;
    for (let c = 0; c < expected[key].length; c++) if (!Object.is(actual[key][c], expected[key][c])) count++;
    assert.equal(count, 0, `${label}${key}: ${count} cells differ`);
  }
  const { h, trail, p, events, ...rest } = actual;
  const { h: h2, trail: trail2, p: p2, events: events2, ...rest2 } = expected;
  assert.deepEqual(rest, rest2, label);
};

const balanced = frame => {
  const sum = frame.where.dome + frame.where.pores + frame.where.dissolved + frame.where.moving;
  assert.ok(Math.abs(sum - frame.stored) < 1e-6, `where ${sum} and stored ${frame.stored}`);
};

// delay: each later rate change comes so many years late. shift: each well is moved by so
// many metres.
const play = (game, wells, { stop = 'target', delay = 0, shift = [[0, 0]], wait = true } = {}) => {
  const { site } = game.geometry;
  const ids = wells.map((w, k) => {
    const [i, j] = shift[k % shift.length];
    const result = game.addWell({ x: w.x * 1000 + i, y: w.y * 1000 + j, kind: w.kind });
    assert.ok(result.ok, `${site.id}: well ${k} refused: ${result.reason}`);
    return result.id;
  });
  assert.ok(game.start().ok);
  let frame = game.frame();
  const events = [];
  let trips = 0;
  for (let month = 0; frame.phase === 'inject'; month++) {
    wells.forEach((w, k) => {
      let want = 0;
      for (const [from, rate] of w.steps) if (from === 0 || month / 12 >= from + delay - 1e-9) want = rate;
      const now = frame.wells.find(entry => entry.id === ids[k]);
      if (now.closedUntil === null && now.asked !== want) game.setRate(ids[k], want);
    });
    frame = game.step();
    events.push(...frame.events);
    if (stop === 'target' && frame.phase === 'inject' && frame.stored >= site.target - 1e-6) {
      assert.ok(game.stop().ok);
      frame = game.frame();
    }
  }
  while (wait && frame.phase === 'wait') {
    frame = game.step();
    events.push(...frame.events);
  }
  trips = events.filter(event => event.type === 'trip').length;
  balanced(frame);
  return { frame, events, trips };
};

const allThree = frame => frame.phase === 'done' && frame.marks.target && frame.marks.calm && frame.marks.extra;
const lostBy = events => events.find(event => event.type === 'lost')?.cause;

// good: all three marks. second: other places or rates, the target. careless: close together
// or at the top, at the maximum rate.
const PLANS = {
  dome: {
    good: [well(8.125, 4.625, 1.2), well(11.625, 7.125, 1.2)],
    stop: 'end',
    second: [well(8.875, 5.875, 1)],
    careless: [well(8.875, 5.875, MAX)]
  },
  tight: {
    good: [well(5.125, 3.875, 0.4), well(4.375, 8.125, 0.4), well(13.875, 3.875, 0.4), well(14.875, 8.375, 0.4)],
    stop: 'end',
    second: [well(5.125, 4.375, 0.57), well(13.875, 6.125, 0.57)],
    careless: [well(7.125, 6.125, MAX), well(7.625, 6.125, MAX), well(7.125, 6.625, MAX), well(6.625, 6.125, MAX)]
  },
  fault: {
    good: [well(15.125, 3.625, 0.6), well(15.125, 8.125, 0.6)],
    stop: 'end',
    second: [well(15.125, 5.125, 0.5), well(14.125, 8.125, 0.5)],
    careless: [well(10.625, 6.125, MAX)]
  },
  slope: {
    good: [well(14.125, 4.125, 0.6), well(14.125, 7.125, 0.6)], stop: 'end',
    second: [well(15.125, 6.625, 1)],
    careless: [well(10.125, 6.125, MAX)]
  },
  box: {
    good: [well(5.375, 5.625, 0.38), well(7.375, 9.375, 0.38), well(6.125, 2.625, 0.38), water(16.625, 5.875, 1.8)],
    stop: 'end',
    second: [well(5.375, 5.625, 0.45), well(7.375, 9.375, 0.45), water(16.625, 5.875, 1.35)],
    careless: [well(8.125, 6.125, MAX), well(8.625, 6.125, MAX)]
  }
};
const SHIFT = [[250, 0], [0, 250], [-250, 0], [0, -250]];

// ---------------------------------------------------------------- sites and texts

test('the five sites are frozen, in the order of the table, with simple texts', () => {
  assert.deepEqual(SITES.map(site => site.id), ['dome', 'tight', 'fault', 'slope', 'box']);
  assert.ok(Object.isFrozen(SITES) && SITES.every(site => Object.isFrozen(site) && Object.isFrozen(site.scenario)));
  for (const site of SITES) {
    for (const text of [site.name, site.hook, site.task, site.lesson, site.extra.text]) {
      assert.ok(text.length > 0, `${site.id} needs each text`);
      assert.doesNotMatch(text, /['’]|methane|and\/or|first game/i, `${site.id}: ${text}`);
      for (const sentence of text.split(/(?<=\.)\s+/)) assert.ok(sentence.split(/\s+/).length <= 25, `long sentence: ${sentence}`);
    }
    assert.ok(site.startRate > 0 && site.startRate <= site.maxRate, site.id);
    assert.equal(site.faultLimits.length, site.scenario.faults.length);
  }
});

test('geometry has the grids and the hazards of the contract', () => {
  for (const site of SITES) {
    const { geometry } = create(site.id);
    assert.deepEqual([geometry.nx, geometry.ny, geometry.dx, geometry.dy], [320, 192, 62.5, 62.5]);
    assert.deepEqual([geometry.top.nx, geometry.top.ny, geometry.top.values.length], [241, 145, 241 * 145]);
    assert.equal(geometry.thick.values.length, 241 * 145);
    assert.equal(geometry.around.values.length, geometry.around.nx * geometry.around.ny);
    assert.equal(geometry.closed, site.scenario.boundary === 'closed');
    assert.equal(geometry.faults.length, site.faultLimits.length);
    assert.equal(geometry.oldWells.length, site.oldWells.length);
    assert.equal(geometry.site, site);
    // 90 % of the fracture pressure (0.16 bar/m) less the water pressure (0.105 bar/m), at
    // the depth of the centre. The dome and the rough roof move the value a little.
    assert.ok(Math.abs(geometry.wellLimitBar / ((0.9 * 0.16 - 0.105) * site.scenario.depth) - 1) < 0.12, `${site.id} ${geometry.wellLimitBar}`);
    assert.deepEqual(geometry.warn, { well: 0.85, fault: 0.7, near: 750 });
    // The page takes the numbers of its rules from here.
    assert.deepEqual([geometry.shutYears, geometry.contactColumn], [1, 0.5]);
    assert.deepEqual([geometry.maxClosings, geometry.floorShare, geometry.space], [3, 0.5, { well: 250, hazard: 125 }]);
    // Each open site has a licence line on all sides. The CO2 cannot leave the block first.
    if (geometry.closed) assert.equal(geometry.licence, null);
    else {
      const [x0, y0, x1, y1] = geometry.licence;
      assert.ok(x0 >= 500 && y0 >= 500 && x1 <= geometry.lx - 500 && y1 <= geometry.ly - 500, site.id);
    }
  }
});

// ---------------------------------------------------------------- the sites are good

for (const site of SITES) {
  const plan = PLANS[site.id];

  test(`${site.id}: the good plan gets all three marks, with little work`, () => {
    const game = create(site.id);
    const { frame } = play(game, plan.good, { stop: plan.stop });
    assert.ok(allThree(frame), `${frame.phase} ${JSON.stringify(frame.marks)}`);
    // Counts, not seconds: a count is the same on a busy computer. A pressure solve from the
    // last pressure takes 1.1 to 1.4 iterations. The dome takes the most transport steps (6200).
    const { solves, iterations, steps } = game.work();
    assert.ok(solves < 420, `${solves} solves`);
    assert.ok(iterations / solves < 1.6, `${iterations / solves} iterations for each solve`);
    assert.ok(steps < (site.id === 'dome' ? 7200 : 3800), `${steps} steps`);
  });

  test(`${site.id}: the good plan still wins when it is late and 250 m off`, () => {
    const { frame } = play(create(site.id), plan.good, { stop: plan.stop, delay: 0.5, shift: SHIFT });
    assert.ok(allThree(frame), `${frame.phase} ${JSON.stringify(frame.marks)}`);
  });

  test(`${site.id}: other places reach the target, the careless plan does not get all marks`, () => {
    const second = play(create(site.id), plan.second);
    assert.ok(second.frame.phase === 'done' && second.frame.marks.target, `second: ${second.frame.phase} ${lostBy(second.events)}`);
    const careless = play(create(site.id), plan.careless);
    assert.ok(!allThree(careless.frame), 'the careless plan must not get all three marks');
    assert.ok(careless.trips > 0 || careless.frame.phase === 'failed');
  });
}

// ---------------------------------------------------------------- what each site teaches

test('dome: one crest well gets two marks, and a second well can get the third', () => {
  const one = play(create('dome'), PLANS.dome.second);
  assert.deepEqual(one.frame.marks, { target: true, calm: true, extra: false });
  const { frame } = play(create('dome'), PLANS.dome.good, { stop: 'end' });
  assert.ok(allThree(frame) && frame.where.dome > 0.6 * frame.stored, JSON.stringify(frame.where));
});

test('tight: near wells trip, the same wells far apart do not', () => {
  const run = wells => play(create('tight'), wells, { stop: 'end', wait: false });
  const a = well(5.125, 3.875, 0.8);
  assert.ok(run([a, well(5.625, 3.875, 0.8)]).trips > 0, 'two near wells');
  const far = run([a, well(13.875, 3.875, 0.8)]);
  assert.equal(far.trips, 0, 'two far wells');
  assert.ok(far.frame.stored >= 28);
  // One well cannot take it all: even the maximum rate in all years gives less than the target.
  assert.ok(SITES[1].maxRate * SITES[1].years < SITES[1].target);
});

test('fault: the pressure reaches the fault long before the CO2', () => {
  const { frame, events } = play(create('fault'), [ramp(11, 4, 0.65, 0.4), ramp(11, 8, 0.65, 0.4)]);
  assert.equal(lostBy(events), 'fault-pressure');
  assert.ok(events.some(event => event.type === 'warn-fault'));
  assert.ok(frame.time < 6 && frame.faults[0].distance > 3000, `${frame.time} years, ${frame.faults[0].distance} m`);
});

test('fault: a stop of all wells at the first warning saves the site', () => {
  for (const [wells, rate] of [[[[10.125, 5.625], [11.625, 9.375]], 1], [[[10.125, 6.125]], 1], [[[8.625, 6.125], [11.625, 6.125]], 0.6]]) {
    const game = create('fault');
    const ids = wells.map(([x, y]) => game.addWell({ x: x * 1000, y: y * 1000 }).id);
    ids.forEach(id => game.setRate(id, rate));
    game.start();
    let frame;
    do frame = game.step(); while (frame.phase === 'inject' && !frame.events.some(event => event.type === 'warn-fault'));
    assert.ok(frame.phase === 'inject' && frame.faults[0].ratio >= 0.7, frame.phase);
    ids.forEach(id => game.setRate(id, 0));
    for (let month = 0; month < 60; month++) frame = game.step();
    assert.ok(frame.phase === 'inject' && frame.faults[0].ratio < 0.7, `${frame.phase} ${frame.faults[0].ratio}`);
  }
});

test('slope: a plan that is good at the end of injection loses in the wait', () => {
  const { frame, events } = play(create('slope'), [well(10.125, 6.125, 1.5)]);
  assert.ok(frame.stored >= SITES[3].target - 1e-6, 'the target is stored');
  assert.equal(lostBy(events), 'old-well');
  assert.ok(events.some(event => event.type === 'near' && event.kind === 'old-well'));
  assert.ok(frame.time > 100, `lost at year ${frame.time}`);
});

test('box: without a relief well the target is out of reach', () => {
  // The closed rock fills, so the wells close again and again.
  const { events, frame } = play(create('box'), [ramp(5.375, 5.625, 0.45), ramp(7.375, 9.375, 0.45)]);
  assert.equal(lostBy(events), 'closings');
  assert.ok(frame.stored < 0.5 * SITES[4].target, `${frame.stored} Mt`);
});

test('one well at the start rate does not trip in the first 5 years', () => {
  for (const site of SITES) {
    const game = create(site.id);
    const { x, y } = PLANS[site.id].good[0];
    assert.ok(game.addWell({ x: x * 1000, y: y * 1000 }).ok);
    game.start();
    let frame;
    for (let month = 0; month < 60; month++) {
      frame = game.step();
      assert.ok(!frame.events.some(event => event.type === 'trip'), `${site.id} month ${month}`);
    }
    assert.equal(frame.wells[0].rate, site.startRate);
  }
});

// ---------------------------------------------------------------- rules

test('a well is refused on a hazard, outside, on a well and past the number of wells', () => {
  const dome = create('dome');
  assert.equal(dome.start().reason, 'no-well');
  assert.equal(dome.addWell({ x: 100, y: 6000 }).reason, 'outside');
  assert.equal(dome.addWell({ x: -5, y: 6000 }).reason, 'outside');
  const a = dome.addWell({ x: 8000, y: 5000 });
  assert.equal(dome.addWell({ x: 8010, y: 5010 }).reason, 'on-well');
  assert.equal(dome.addWell({ x: 9000, y: 5000, kind: 'water' }).reason, 'too-many');
  const b = dome.addWell({ x: 12000, y: 5000 });
  assert.equal(dome.addWell({ x: 13000, y: 5000 }).reason, 'too-many');
  assert.deepEqual(dome.frame().wells.map(w => [w.name, w.x, w.y, w.asked, w.canMove]), [['A', 8031.25, 5031.25, 1, true], ['B', 12031.25, 5031.25, 1, true]]);
  assert.ok(dome.moveWell(b.id, { x: 11000, y: 7000 }).ok);
  assert.ok(dome.removeWell(a.id).ok);
  assert.equal(dome.addWell({ x: 7000, y: 5000 }).ok && dome.frame().wells[1].name, 'A');
  const [first] = dome.frame().wells;
  assert.ok(first.perm > 0.4 && first.perm < 2.5, `rock factor ${first.perm}`);
  assert.ok(dome.start().ok);
  assert.equal(dome.stop().reason, 'target');
  dome.step();
  assert.equal(dome.moveWell(b.id, { x: 9000, y: 7000 }).reason, 'fixed');
  assert.equal(dome.removeWell(b.id).reason, 'fixed');

  const fault = create('fault');
  const [x0, y0, x1, y1] = fault.geometry.faults[0].line;
  assert.equal(fault.addWell({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }).reason, 'on-hazard');
  assert.equal(create('slope').addWell(create('slope').geometry.oldWells[0]).reason, 'on-hazard');
  // A well keeps 125 m from a fault and 250 m from another well.
  const [fx, fy] = [x0 + (y0 > y1 ? 1 : 1) * (x1 - x0) / 2, y0 + (y1 - y0) / 2];
  assert.equal(fault.addWell({ x: fx + 100, y: fy }).reason, 'on-hazard');
  assert.ok(fault.addWell({ x: fx + 400, y: fy }).ok);
  assert.equal(fault.addWell({ x: fx + 600, y: fy }).reason, 'on-well');
  assert.ok(fault.addWell({ x: fx + 700, y: fy }).ok);
});

test('a trip closes the well for 12 months, then the player can open it again', () => {
  const game = create('dome');
  const { id } = game.addWell({ x: 8875, y: 5875 });
  game.setRate(id, 99);
  assert.equal(game.frame().wells[0].asked, 3);
  game.start();
  let frame;
  const seen = [];
  do {
    frame = game.step();
    seen.push(...frame.events.map(event => event.type));
  } while (!frame.events.some(event => event.type === 'trip') && frame.phase === 'inject');
  const closed = frame.wells[0];
  assert.deepEqual([closed.rate, closed.asked, frame.marks.calm], [0, 0, false]);
  assert.ok(Math.abs(closed.closedUntil - frame.time - 1) < 1e-9);
  assert.equal(game.setRate(id, 1).reason, 'closed');
  let months = 0;
  do { frame = game.step(); months++; } while (!frame.events.some(event => event.type === 'reopen'));
  assert.equal(months, 12);
  assert.deepEqual([frame.wells[0].closedUntil, frame.wells[0].rate], [null, 0]);
  assert.ok(game.setRate(id, 1).ok);
  assert.equal(game.step().wells[0].rate, 1);
});

test('CO2 on the licence line or on the fault loses the game', () => {
  const edge = play(create('dome'), [well(1, 6, 1)]);
  assert.equal(lostBy(edge.events), 'licence');
  assert.deepEqual(edge.frame.marks, { target: false, calm: false, extra: false });
  assert.equal(lostBy(play(create('fault'), [well(5.8, 6, 0.1)]).events), 'fault-co2');
});

test('wells at the open edges of a block cannot use the outside as free room', () => {
  // These plans stored the target while the CO2 left the block through an open side.
  assert.equal(create('fault').addWell({ x: 19875, y: 6125 }).reason, 'outside');
  assert.equal(create('tight').addWell({ x: 2375, y: 11875 }).reason, 'outside');
  const east = play(create('fault'), [well(19.375, 6.125, 1.5)]);
  assert.equal(lostBy(east.events), 'licence');
  const north = play(create('tight'), [2.375, 7.375, 12.375, 17.375].map(x => well(x, 11.375, 0.66)), { stop: 'end' });
  assert.equal(lostBy(north.events), 'licence');
});

test('a relief well closes for good when the CO2 reaches it', () => {
  const { events, frame } = play(create('box'), [ramp(8, 6, 0.8), water(10, 6, 1.4)], { wait: false });
  assert.equal(events.filter(event => event.type === 'relief-closed').length, 1);
  const relief = frame.wells.find(w => w.name === 'W');
  assert.deepEqual([relief.closedUntil, relief.rate], [Infinity, 0]);
});

// ---------------------------------------------------------------- rewind

test('after a rewind the same actions give the same result to the last bit', () => {
  const start = () => {
    const game = create('box');
    const ids = [game.addWell({ x: 5400, y: 5600 }), game.addWell({ x: 16600, y: 5900, kind: 'water' })].map(r => r.id);
    game.setRate(ids[0], 0.8);
    game.setRate(ids[1], 1);
    game.start();
    return { game, ids };
  };
  // Rate changes at odd months, so a solve of the pressure is under way at each stored year.
  const changes = { 19: [0, 1.6], 31: [1, 0.4], 55: [0, 0.3], 70: [1, 1.2] };
  const run = ({ game, ids }, from, to) => {
    let frame;
    for (let month = from; month < to; month++) {
      if (changes[month]) game.setRate(ids[changes[month][0]], changes[month][1]);
      frame = game.step();
    }
    return frame;
  };
  const straight = start();
  const expected = run(straight, 0, 96);

  const back = start();
  run(back, 0, 30);
  back.game.setRate(back.ids[0], 2);
  run(back, 30, 96);
  assert.equal(back.game.rewind(2).time, 2);
  sameFrame(run(back, 24, 96), expected, 'after a rewind: ');

  // Year 0 is the plan with the same wells.
  const plan = back.game.rewind(0);
  assert.deepEqual([plan.phase, plan.time, plan.stored, plan.wells.length, plan.wells[0].canMove], ['plan', 0, 0, 2, true]);
  back.game.setRate(back.ids[0], 0.8);
  back.game.setRate(back.ids[1], 1);
  assert.ok(back.game.start().ok);
  sameFrame(run(back, 0, 96), expected, 'from year 0: ');
});

test('a rewind inside the wait gives the same end', () => {
  for (const id of ['slope', 'dome']) {
    // The slope stops at the target, at the end of year 20. The dome runs all its years.
    const game = create(id);
    const { frame } = play(game, PLANS[id].good, { stop: PLANS[id].stop });
    const again = game.rewind(250);
    assert.ok(again.phase === 'wait' && again.time <= 250, id);
    let last = again;
    while (last.phase === 'wait') last = game.step();
    sameFrame(last, frame, `${id}: `);
  }
});

test('frameAt gives the frame of a stored year and does not change the game', () => {
  const build = () => {
    const game = create('dome');
    const { x, y } = PLANS.dome.good[0];
    game.setRate(game.addWell({ x: x * 1000, y: y * 1000 }).id, 1);
    game.start();
    return game;
  };
  const game = build(), other = build();
  const stored = [];
  let frame;
  for (let month = 1; month <= 300; month++) {
    frame = game.step();
    if (month % 12 === 0) stored.push(frame);
  }
  while (frame.phase === 'wait') {
    frame = game.step();
    stored.push(frame);
  }
  // A year of the plan or of the injection is exact. A year of the wait is a picture.
  for (const expected of stored.slice(0, 24)) {
    const shown = game.frameAt(expected.time);
    assert.deepEqual(shown.events, []);
    sameFrame(shown, { ...expected, events: [] }, `year ${expected.time}: `);
  }
  for (const expected of [stored[25], stored[40], stored[stored.length - 2]]) {
    const shown = game.frameAt(expected.time);
    assert.deepEqual([shown.time, shown.stored, shown.wells, shown.where], [expected.time, expected.stored, expected.wells, expected.where]);
    let column = 0, pressure = 0;
    for (let c = 0; c < shown.h.length; c++) {
      column = Math.max(column, Math.abs(shown.h[c] - expected.h[c]), Math.abs(shown.trail[c] - expected.trail[c]));
      pressure = Math.max(pressure, Math.abs(shown.p[c] - expected.p[c]));
    }
    assert.ok(column < 0.01 && pressure < 2, `year ${expected.time}: ${column} m, ${pressure} bar`);
  }
  // A year before the first one and the present year.
  assert.equal(game.frameAt(-1).time, 0);
  sameFrame(game.frameAt(frame.time), { ...game.frame(), events: [] }, 'now: ');
  // The calls did not change the run: a second game gives the same end.
  let same;
  for (let month = 1; month <= 300; month++) { same = other.step(); if (month % 50 === 0) other.frameAt(1); }
  while (same.phase === 'wait') same = other.step();
  sameFrame({ ...same, events: [] }, { ...frame, events: [] }, 'second game: ');
});

test('the JavaScript kernels and the SIMD kernels give the same game', () => {
  const run = simd => {
    const game = create('box', { simd });
    game.setRate(game.addWell({ x: 5400, y: 5600 }).id, 1.2);
    game.setRate(game.addWell({ x: 16600, y: 5900, kind: 'water' }).id, 1.5);
    game.start();
    let frame;
    for (let month = 0; month < 30; month++) frame = game.step();
    return frame;
  };
  sameFrame(run(false), run(true), 'simd: ');
});

// ---------------------------------------------------------------- the pressure gauges

// A flat and uniform rock with one well. The reference values come from a radial solution of
// the same model with cells of a few metres near the well (tests/storage-game-solver.test.js
// has this solution). The rate is 1 Mt/yr.
const flat = (depth, permMd, thickness, porosity) => ({
  ...SITES[0], id: 'flat', target: 100, years: 30, licence: null, perm: { spread: 0, seed: 1 },
  scenario: { grid: 'standard', boundary: 'open', porosity, ct: 1, thicknessVar: 0, roughness: 0, faults: [], depth, permMd, thickness, dipDeg: 0, domes: 0 }
});

test('the gauge of a well agrees with a fine radial solution within 3 percent', () => {
  for (const [site, months] of [
    [flat(1900, 33, 80, 0.27), [[1, 66.61], [3, 68.08], [6, 68.53], [12, 69.33], [24, 70.23], [60, 70.14]]],
    [flat(1300, 150, 120, 0.3), [[1, 10.38], [3, 10.36], [6, 10.27], [12, 10.11], [24, 9.65], [60, 8.70]]]
  ]) {
    const game = create(site);
    game.addWell({ x: 10125, y: 6125 });
    game.start();
    let frame;
    let month = 0;
    for (const [at, bar] of months) {
      while (month < at) { frame = game.step(); month++; }
      assert.ok(Math.abs(frame.wells[0].bar / bar - 1) < 0.03, `${site.scenario.permMd} mD, month ${at}: ${frame.wells[0].bar} and ${bar} bar`);
    }
  }
});

// The static data of a site, as the engine has it: the thickness of the cells and the rock.
const rockOf = site => StorageGameSolver.build(site.scenario, site.perm);
const meanPressure = (model, p) => {
  let sum = 0;
  let weight = 0;
  for (let c = 0; c < model.n; c++) {
    sum += p[c] * model.H[c];
    weight += model.H[c];
  }
  return sum / weight;
};
const poreCompression = model => {
  // m³ of fluid for each Pa of mean pressure rise
  let volume = 0;
  for (let c = 0; c < model.n; c++) volume += model.H[c] * model.area;
  return model.p.phi * model.p.ct * volume;
};

test('the pressure does not run ahead of the time', () => {
  // In a closed box the mean pressure shows the volume that is in the rock at that time.
  const model = rockOf(SITES[4]);
  const game = create('box');
  game.setRate(game.addWell({ x: 5375, y: 5625 }).id, 0.5);
  game.start();
  for (let month = 1; month <= 36; month++) {
    const frame = game.step();
    if (month % 12 !== 1) continue;
    const expected = frame.stored * MT / model.p.rhoG / poreCompression(model) / BAR;
    const mean = meanPressure(model, frame.p);
    assert.ok(Math.abs(mean / expected - 1) < 0.01, `month ${month}: ${mean} and ${expected} bar`);
  }
});

// ---------------------------------------------------------------- closings

const added = (game, x, y, rate, kind) => {
  const result = game.addWell({ x, y, kind });
  assert.ok(result.ok, result.reason);
  game.setRate(result.id, rate);
  return result.id;
};

test('a well at its limit closes after a pressure step, not at the end of the month', () => {
  const game = create('dome');
  const id = added(game, 8875, 5875, MAX);
  game.start();
  const frame = game.step();
  // The first month after a change has 4 pressure steps. The well closes after the first one.
  const [closed] = frame.wells;
  assert.deepEqual(frame.events.filter(e => e.type === 'trip').map(e => [e.well, e.closings]), [[id, 1]]);
  assert.deepEqual([closed.rate, closed.asked, frame.closings], [0, 0, 1]);
  assert.equal(closed.total, 3 / 12 / 4);
  assert.ok(Math.abs(frame.stored - closed.total) < 1e-9, `${frame.stored} and ${closed.total}`);
  assert.ok(Math.abs(frame.time - 1 / 12) < 1e-12);
  assert.equal(game.step().stored, frame.stored);
});

test('the third time that wells close themselves, the site is closed', () => {
  const game = create('dome');
  const id = added(game, 8875, 5875, MAX);
  game.start();
  // The player sets the maximum again each time that the well opens.
  const pushOn = () => {
    const times = [], counts = [];
    let frame = game.frame();
    while (frame.phase === 'inject') {
      if (frame.wells[0].closedUntil === null && frame.wells[0].asked === 0) game.setRate(id, MAX);
      frame = game.step();
      for (const event of frame.events) if (event.type === 'trip') { times.push(frame.time); counts.push(event.closings); }
    }
    return { frame, times, counts };
  };
  const { frame, times, counts } = pushOn();
  assert.deepEqual(counts, [1, 2, 3]);
  assert.ok(times[1] - times[0] > 1 && times[2] - times[1] > 1, `${times}`);
  assert.equal(frame.phase, 'failed');
  assert.equal(lostBy(frame.events), 'closings');
  assert.deepEqual([frame.marks, frame.closings], [{ target: false, calm: false, extra: false }, 3]);
  // The total agrees with the stored amount, also when the game ends inside a month.
  assert.ok(Math.abs(frame.stored - frame.wells[0].total) < 1e-9, `${frame.stored} and ${frame.wells[0].total}`);
  assert.equal(game.step().phase, 'failed');

  // The stored years keep the count, and a rewind gives it back.
  assert.deepEqual([0, 1, 2].map(year => game.frameAt(year).closings), [0, 1, 2]);
  const back = game.rewind(1);
  assert.deepEqual([back.phase, back.closings, game.frame().closings], ['inject', 1, 1]);
  assert.equal(game.rewind(0).closings, 0);
  assert.ok(game.start().ok);
  game.setRate(id, MAX);
  const again = pushOn();
  assert.deepEqual([again.counts, again.frame.stored], [counts, frame.stored]);
});

test('the count of closings stays right in the wait, after a rewind and in a stored year', () => {
  const game = create('dome');
  // First a player who pushes on, then one who takes a rate that the well can hold.
  const { frame } = play(game, [{ x: 8.875, y: 5.875, steps: [[0, MAX]] }], { wait: false });
  assert.ok(frame.phase === 'failed' && frame.closings === 3);
  game.rewind(0);
  assert.ok(game.start().ok);
  const id = game.frame().wells[0].id;
  let now = game.frame();
  game.setRate(id, MAX);
  now = game.step();
  while (now.phase === 'inject') {
    if (now.wells[0].closedUntil === null && now.wells[0].asked === 0) game.setRate(id, 1.2);
    now = game.step();
    if (now.phase === 'inject' && now.stored >= SITES[0].target) { assert.ok(game.stop().ok); now = game.frame(); }
  }
  while (now.phase === 'wait') now = game.step();
  assert.deepEqual([now.phase, now.closings], ['done', 1]);
  assert.deepEqual([game.frameAt(0).closings, game.frameAt(5).closings, game.frameAt(200).closings], [0, 1, 1]);
  const again = game.rewind(200);
  assert.deepEqual([again.phase, again.closings], ['wait', 1]);
});

test('wells that close in the same month count as one time', () => {
  const game = create('tight');
  for (const [x, y] of [[6125, 6125], [6625, 6125], [6125, 6625], [5625, 6125]]) added(game, x, y, MAX);
  game.start();
  const frame = game.step();
  const trips = frame.events.filter(event => event.type === 'trip');
  assert.equal(trips.length, 4);
  assert.deepEqual(trips.map(event => event.closings), [1, 1, 1, 1]);
  assert.deepEqual([frame.closings, frame.phase, frame.marks.calm], [1, 'inject', false]);
  assert.ok(Math.abs(frame.stored - frame.wells.reduce((sum, w) => sum + w.total, 0)) < 1e-9);
});

// ---------------------------------------------------------------- the relief well

const cellOf = (model, x, y) => Math.floor(y / model.dy) * model.nx + Math.floor(x / model.dx);
// The lower limit in bar below the first pressure: half of the water pressure at the depth.
const lowerLimit = (model, cell) => 0.5 * 0.105 * model.zt[cell];

test('a relief well stops at half of the water pressure, also in the thinnest rock', () => {
  const model = rockOf(SITES[4]);
  let thin = 0;
  for (let c = 1; c < model.n; c++) if (model.H[c] < model.H[thin]) thin = c;
  const places = [[16625, 5875], [model.xc[thin % model.nx], model.yc[Math.floor(thin / model.nx)]]];
  const rates = places.map(([x, y]) => {
    const game = create('box');
    added(game, 8125, 6125, 0.3);
    added(game, x, y, 2, 'water');
    game.start();
    const floor = lowerLimit(model, cellOf(model, x, y));
    let frame;
    for (let month = 0; month < 24; month++) {
      frame = game.step();
      const [co2, relief] = frame.wells;
      assert.equal(co2.atFloor, false);
      assert.ok(Math.abs(relief.bar + floor) < 0.02, `${relief.bar} and ${-floor} bar`);
      assert.ok(relief.atFloor && relief.ratio > 0.999 && relief.ratio <= 1, `${relief.ratio}`);
      assert.ok(relief.asked === 2 && relief.rate > 0 && relief.rate < 2, `${relief.rate}`);
    }
    return frame.wells[1].rate;
  });
  assert.ok(rates[1] < 0.5 * rates[0], `thinnest place ${rates[1]}, good place ${rates[0]}`);
});

test('a relief well goes to its limit and then back to the asked rate', () => {
  const game = create('box');
  const co2 = [[5375, 5625], [7375, 9375], [6125, 2625]].map(([x, y]) => added(game, x, y, 0.2));
  added(game, 16625, 5875, 1.4, 'water');
  game.start();
  let frame = game.step();
  // At first the rock gives the asked rate, with a lower pressure than the limit.
  assert.ok(!frame.wells[3].atFloor && frame.wells[3].rate === 1.4 && frame.wells[3].ratio < 1);
  for (let month = 1; month < 60 && !frame.wells[3].atFloor; month++) frame = game.step();
  assert.ok(frame.wells[3].atFloor && frame.wells[3].rate < 1.4, `${frame.wells[3].rate} at year ${frame.time}`);
  // More CO2 raises the pressure, so the rock gives the asked rate again.
  for (const id of co2) game.setRate(id, 0.5);
  for (let month = 0; month < 36; month++) frame = game.step();
  const relief = frame.wells[3];
  assert.ok(!relief.atFloor && relief.rate === 1.4 && relief.ratio < 0.99, `${relief.rate} ${relief.ratio}`);
  assert.equal(frame.closings, 0);
});

test('the salt water that leaves agrees with the pressure in a closed rock', () => {
  const model = rockOf(SITES[4]);
  const game = create('box');
  added(game, 5375, 5625, 0.5);
  added(game, 16625, 5875, 2, 'water');
  game.start();
  // Up to the first stored year the pressure of each cell is exact.
  for (let month = 1; month <= 11; month++) {
    const frame = game.step();
    assert.ok(frame.wells[1].atFloor);
    const room = meanPressure(model, frame.p) * BAR * poreCompression(model);
    const put = frame.stored * MT / model.p.rhoG;
    const taken = frame.wells[1].total * MT / model.p.rhoW;
    assert.ok(Math.abs(put - taken - room) < 1e-4 * (put + taken), `month ${month}: ${put} - ${taken} and ${room} m3`);
    balanced(frame);
  }
});

test('closings and a relief well at its limit: the same bits after a rewind and without SIMD', () => {
  const start = simd => {
    const game = create('box', { simd });
    const ids = [added(game, 5400, 5600, MAX), added(game, 8000, 9500, 0.4)];
    added(game, 16600, 5900, 2, 'water');
    game.start();
    return { game, ids };
  };
  // Well A closes in month 1. It opens again, closes a second time, and then runs slowly.
  const changes = { 14: [0, MAX], 28: [0, 0.4] };
  const run = ({ game, ids }, from, to) => {
    let frame;
    for (let month = from; month < to; month++) {
      if (changes[month]) game.setRate(ids[changes[month][0]], changes[month][1]);
      frame = game.step();
    }
    return frame;
  };
  const straight = start(true);
  const expected = run(straight, 0, 40);
  assert.equal(expected.closings, 2);
  assert.ok(expected.wells[2].atFloor);

  sameFrame(run(start(false), 0, 40), expected, 'without SIMD: ');

  const back = start(true);
  run(back, 0, 30);
  assert.equal(back.game.rewind(1).closings, 1);
  sameFrame(run(back, 12, 40), expected, 'after a rewind: ');
});

// ---------------------------------------------------------------- the rock at a well

test('the flow at a well is permeability times thickness over the mean, and it tells the gauge', () => {
  const site = SITES[0];
  const model = rockOf(site);
  const rows = [];
  for (let x = 2500; x < 18000; x += 2500) {
    for (let y = 2000; y < 11000; y += 2000) {
      const game = create('dome');
      added(game, x, y, 0.3);
      game.start();
      const [w] = game.step().wells;
      rows.push({ flow: w.flow, perm: w.perm, product: w.perm * model.H[cellOf(model, w.x, w.y)], ratio: w.ratio });
    }
  }
  const mean = rows.reduce((sum, r) => sum + r.flow, 0) / rows.length;
  assert.ok(Math.abs(mean - 1) < 0.15, `mean ${mean}`);
  for (const r of rows) assert.ok(Math.abs(r.product / r.flow / (rows[0].product / rows[0].flow) - 1) < 1e-9);
  const correlation = (a, b) => {
    const ma = a.reduce((s, v) => s + v, 0) / a.length, mb = b.reduce((s, v) => s + v, 0) / b.length;
    let ab = 0, aa = 0, bb = 0;
    a.forEach((v, k) => { ab += (v - ma) * (b[k] - mb); aa += (v - ma) ** 2; bb += (b[k] - mb) ** 2; });
    return ab / Math.sqrt(aa * bb);
  };
  const gauge = rows.map(r => Math.log(r.ratio));
  const byFlow = correlation(rows.map(r => Math.log(r.flow)), gauge);
  assert.ok(byFlow < -0.95, `flow ${byFlow}`);
  assert.ok(Math.abs(correlation(rows.map(r => Math.log(r.perm)), gauge)) < Math.abs(byFlow));
});

// ---------------------------------------------------------------- physics of several wells

test('a relief well takes out the volume of the CO2', () => {
  const model = rockOf(SITES[4]);
  const game = create('box');
  game.setRate(game.addWell({ x: 5375, y: 5625 }).id, 0.5);
  // The same volume of salt water as of CO2.
  game.setRate(game.addWell({ x: 16625, y: 5875, kind: 'water' }).id, 0.5 * model.p.rhoW / model.p.rhoG);
  game.start();
  let frame;
  for (let month = 0; month < 60; month++) frame = game.step();
  const alone = frame.stored * MT / model.p.rhoG / poreCompression(model) / BAR;
  assert.ok(Math.abs(meanPressure(model, frame.p)) < 0.02 * alone, `${meanPressure(model, frame.p)} and ${alone} bar`);
  assert.ok(frame.wells[0].bar > 0 && frame.wells[1].bar < 0);
});

test('two far wells at a low rate add up almost like each well alone', () => {
  const places = [{ x: 4125, y: 3375 }, { x: 13875, y: 3125 }];
  const run = chosen => {
    const game = create('tight');
    for (const place of chosen) game.setRate(game.addWell(place).id, 0.1);
    game.start();
    for (let month = 0; month < 36; month++) game.step();
    return game.frame();
  };
  const both = run(places);
  const [a, b] = places.map(place => run([place]));
  let largest = 0;
  let difference = 0;
  for (let c = 0; c < both.p.length; c++) {
    largest = Math.max(largest, both.p[c]);
    difference = Math.max(difference, Math.abs(both.p[c] - a.p[c] - b.p[c]));
  }
  // Not equal: the CO2 near a well changes the mobility there, so the equation is not linear.
  // The flow from the other well meets that change.
  assert.ok(difference > 0 && difference < 0.02 * largest, `${difference} bar of ${largest} bar`);
});

// ---------------------------------------------------------------- the worker

test('the worker loads its files and answers the messages', () => {
  const sent = [];
  const scope = { structuredClone, console };
  scope.self = scope;
  scope.postMessage = (message, transfer) => sent.push({ message, transfer });
  const loaded = [];
  scope.importScripts = (...urls) => {
    for (const url of urls) {
      loaded.push(url);
      vm.runInContext(fs.readFileSync(path.join(root, url.split('?')[0]), 'utf8'), context);
    }
  };
  const context = vm.createContext(scope);
  vm.runInContext(fs.readFileSync(path.join(root, 'storage-game-worker.js'), 'utf8'), context);
  assert.deepEqual(loaded, ['./ve2d-model.js?v=5', './storage-game-solver.js?v=2', './storage-game-engine.js?v=4', './storage-game-view.js?v=2']);
  const ask = data => {
    scope.onmessage({ data });
    return sent.at(-1);
  };

  assert.equal(ask({ type: 'step', id: 1 }).message.type, 'error');
  const opened = ask({ type: 'open', id: 2, site: 'dome' });
  assert.equal(opened.message.type, 'opened');
  assert.equal(opened.message.geometry.nx, 320);
  const { frame } = opened.message;
  assert.deepEqual([...opened.transfer].slice(0, 3), [frame.h.buffer, frame.trail.buffer, frame.p.buffer]);
  // The picture makes its meshes in the worker from the geometry of the finer grid.
  assert.ok(opened.message.prepared && opened.transfer.length > 3);
  const added = ask({ type: 'do', id: 3, call: 'addWell', args: [{ x: 8000, y: 5000 }] }).message;
  assert.ok(added.type === 'frame' && added.result.ok && added.frame.wells.length === 1);
  assert.ok(ask({ type: 'do', id: 4, call: 'start' }).message.result.ok);
  const stepped = ask({ type: 'step', id: 5, count: 12 }).message;
  assert.deepEqual([stepped.id, stepped.frame.time, stepped.result], [5, 1, null]);
  const past = ask({ type: 'do', id: 9, call: 'frameAt', args: [0] });
  assert.deepEqual([past.message.type, past.message.frame.time, past.message.result], ['frame', 0, null]);
  assert.deepEqual([...past.transfer], [past.message.frame.h.buffer, past.message.frame.trail.buffer, past.message.frame.p.buffer]);
  assert.equal(ask({ type: 'do', id: 10, call: 'frame' }).message.frame.time, 1);
  const back = ask({ type: 'do', id: 6, call: 'rewind', args: [0] }).message;
  assert.deepEqual([back.frame.phase, back.result], ['plan', null]);
  assert.equal(ask({ type: 'do', id: 7, call: 'constructor' }).message.type, 'error');
  assert.equal(ask({ type: 'open', id: 8, site: 'nowhere' }).message.type, 'error');
});
