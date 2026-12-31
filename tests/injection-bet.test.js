// The injection bet: the physics, the fields and the rules (injection-bet-engine.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../injection-bet-engine.js');
const { coverage } = require('../tools/injection-bet-balance.js');

const near = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${a} is not near ${b}`);
const MEDIAN = { area: 30, net: 40, porosity: 20, perm: 30, limit: 100 };

// The same numbers by hand, in SI.
const HAND = (() => {
  const area = 30e6;                      // m2
  const net = 40;                         // m
  const porosity = 0.2;
  const perm = 30 * 9.869233e-16;         // m2
  const limit = 100e5;                    // Pa
  const S = area * net * porosity * 1e-9; // m3/Pa
  const R = 0.6e-3 * Math.log(4 * area / (1.781 * 31.62 * 0.01)) / (4 * Math.PI * perm * net);
  return { area, net, porosity, perm, limit, S, R };
})();

test('the room, the resistance and the pore volume agree with a hand calculation', () => {
  const out = B.limits(MEDIAN);
  near(out.S, 0.24);
  near(out.S, HAND.S);
  near(out.R, HAND.R);
  near(out.pore, 240e6);
  near(out.room, 2.4e6);
});

test('the limit curve, the safe time and the pressure agree with a hand calculation', () => {
  const seconds = 10 * 365.25 * 86400;
  const rate = HAND.limit / (seconds / HAND.S + HAND.R) * 86400;
  near(B.safeRate(MEDIAN, 10), rate);
  near(B.safeYears(MEDIAN, rate), 10);
  near(B.rise(MEDIAN, 300, 10), 300 / 86400 * (seconds / HAND.S + HAND.R) / 1e5);
  // Before tDA = 0.0796 the block acts as if it has no edge.
  const t = 0.01 * 365.25 * 86400;
  const storage = HAND.porosity * 0.6e-3 * 1e-9;
  assert.ok(HAND.perm * t / (storage * HAND.area) < 0.0796);
  const tD = HAND.perm * t / (storage * 0.01);
  near(B.rise(MEDIAN, 300, 0.01), 300 / 86400 * 0.6e-3 / (4 * Math.PI * HAND.perm * HAND.net) * (Math.log(tD) + 0.80907) / 1e5);
  assert.equal(B.rise(MEDIAN, 300, 0), 0);
  assert.equal(B.rise(MEDIAN, 0, 10), 0);
  assert.equal(B.rise(MEDIAN, 300, 1e-12), 0);
});

test('the two forms of the pressure are almost equal where one takes over from the other', () => {
  const years = 0.0796 * HAND.porosity * 0.6e-3 * 1e-9 * HAND.area / HAND.perm / (365.25 * 86400);
  const before = B.rise(MEDIAN, 300, years * 0.9999);
  const after = B.rise(MEDIAN, 300, years * 1.0001);
  near(before, after, 0.01);
});

test('safeRate and safeYears are inverses, and a rate that is too high has no safe time', () => {
  for (const spec of B.FIELDS) {
    for (const years of [3, 7, 15, 30]) near(B.safeYears(spec.medians, B.safeRate(spec.medians, years)), years);
    const { R } = B.limits(spec.medians);
    assert.equal(B.safeYears(spec.medians, spec.medians.limit * 1e5 / R * 86400 * 1.01), 0);
    assert.equal(B.safeYears(spec.medians, 0), Infinity);
  }
});

test('best() agrees with a search over all years and many rates', () => {
  for (const spec of B.FIELDS) {
    const top = B.best(spec.medians, spec.rent);
    let found = 0;
    const most = B.safeRate(spec.medians, 3) * 1.1;
    for (let years = 3; years <= 30; years++) {
      for (let step = 0; step <= 20000; step++) {
        const rate = most * step / 20000;
        if (B.safeYears(spec.medians, rate) >= years) found = Math.max(found, (rate - spec.rent) * years * 365.25);
      }
    }
    assert.ok(top.net >= found);
    near(found, top.net, 1e-3);
  }
});

test('careful() finds the rate and the years with the best expected share', () => {
  const game = B.create(3);
  const lines = game.lines(60);
  const rent = B.FIELDS[0].rent;
  const tops = lines.map(values => B.best(values, rent).net);
  const share = (rate, years) => lines.reduce((sum, values, i) =>
    sum + (B.safeYears(values, rate) >= years * (1 - 1e-9) ? Math.max(0, (rate - rent) * years * 365.25) / tops[i] : 0), 0) / lines.length;
  const pick = B.careful(lines, rent);
  near(pick.share, share(pick.rate, pick.years), 1e-6);
  for (let years = 3; years <= 30; years++) {
    for (let rate = 0; rate < pick.rate * 3; rate += pick.rate / 100) assert.ok(share(rate, years) <= pick.share + 1e-9);
  }
});

test('8 values in 10 are inside each range, before and after a clue', () => {
  const out = coverage(B.FIELDS, 20000);
  out.forEach((field, i) => field.forEach((pair, k) => pair.forEach((value, when) => {
    assert.ok(Math.abs(value - 0.8) <= 0.015, `${B.FIELDS[i].id} ${B.KEYS[k]} ${when ? 'after' : 'before'} the clue: ${value}`);
  })));
});

const playThrough = (game, choose) => {
  const seen = [];
  for (let i = 0; i < 5; i++) {
    if (choose) choose(game, i);
    seen.push(game.bet({ rate: 150, years: 10, stake: 0.25 }));
    game.next();
  }
  return seen;
};

test('the seed gives the same game', () => {
  assert.deepEqual(playThrough(B.create(12345)), playThrough(B.create(12345)));
  assert.notDeepEqual(playThrough(B.create(12345))[0].truth, playThrough(B.create(12346))[0].truth);
});

test('the order of the clues does not change a reading, and clues do not change the real field', () => {
  const one = B.create(77);
  const two = B.create(77);
  one.test('area'); one.test('perm'); one.test('limit');
  two.test('limit'); two.test('area'); two.test('perm');
  assert.deepEqual(one.view().ranges, two.view().ranges);
  assert.deepEqual(one.lines(100), two.lines(100));
  const bet = { rate: 150, years: 10, stake: 0.25 };
  assert.deepEqual(one.bet(bet).truth, B.create(77).bet(bet).truth);
});

test('a clue moves the same possible fields and changes only its own number', () => {
  const game = B.create(5);
  const before = game.lines(24);
  game.test('net');
  const after = game.lines(24);
  before.forEach((values, i) => {
    B.KEYS.filter(key => key !== 'net').forEach(key => assert.equal(after[i][key], values[key]));
    assert.notEqual(after[i].net, values.net);
  });
  assert.deepEqual(game.lines(100).slice(0, 24), after);
});

test('view() does not hold the real values in the phase "bet"', () => {
  const game = B.create(9);
  const { truth } = B.create(9).bet({ rate: 0, years: 3, stake: 0.1 });
  const check = () => {
    const view = game.view();
    assert.equal(view.phase, 'bet');
    const text = JSON.stringify(view);
    assert.ok(!/truth/.test(text));
    Object.values(truth).forEach(value => assert.ok(!text.includes(String(value)), 'a real value is in the view'));
  };
  check();
  B.KEYS.forEach(game.test);
  check();
});

test('a clue costs a part of the chips at the start of the field', () => {
  const game = B.create(1);
  assert.equal(game.view().chips, 100);
  assert.deepEqual(game.view().prices, { area: 4, net: 4, porosity: 3, perm: 3, limit: 3 });
  assert.equal(game.test('area'), true);
  assert.equal(game.view().chips, 96);
  assert.equal(game.test('area'), false, 'one clue for each number');
  assert.equal(game.test('depth'), false);
  // The other prices do not change when chips go.
  assert.equal(game.view().prices.net, 4);
  game.bet({ rate: 0, years: 3, stake: 0.5 });
  assert.equal(game.test('net'), false, 'no clue after the bet');
  near(game.view().chips, 48);
  game.next();
  assert.equal(game.view().prices.area, B.priceOf('area', game.view().chips));
  assert.equal(B.priceOf('area', 4), 1, 'a price is at least one chip');
  assert.equal(B.priceOf('area', 1000), 40);
});

test('the chips stay above 0, also with all clues and the largest stake', () => {
  const game = B.create(2, Array.from({ length: 60 }, (_, i) => B.FIELDS[i % 5]), { careful: false });
  for (let i = 0; i < 60; i++) {
    B.KEYS.forEach(game.test);
    game.bet({ rate: 1e6, years: 30, stake: 0.5 });
    assert.ok(game.view().chips > 0);
    game.next();
  }
  assert.equal(game.view().phase, 'end');
  assert.ok(game.view().chips < 1, 'the game went down to very few chips');
});

const quick = seed => B.create(seed, B.FIELDS, { careful: false });

test('the score rule: a held bet gives stake × (3 × share − 1), a lost bet takes the stake', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const truth = quick(seed).bet({ rate: 0, years: 3, stake: 0.1 }).truth;
    const spec = B.FIELDS[0];
    const top = B.best(truth, spec.rent);

    const perfect = quick(seed).bet({ rate: top.rate * (1 - 1e-12), years: top.years, stake: 0.5 });
    assert.ok(perfect.held);
    near(perfect.share, 1, 1e-6);
    near(perfect.chips, 200, 1e-6);

    const held = quick(seed).bet({ rate: top.rate / 2, years: 10, stake: 0.25 });
    if (held.held) near(held.change, 100 * 0.25 * (3 * Math.max(0, (top.rate / 2 - spec.rent) * 3652.5) / top.net - 1));

    const small = quick(seed).bet({ rate: spec.rent / 2, years: 10, stake: 0.25 });
    assert.equal(small.share, 0, 'a net volume below 0 counts as 0');
    near(small.change, -25);

    const lost = quick(seed).bet({ rate: B.safeRate(truth, 7) * 1.001, years: 15, stake: 0.25 });
    assert.equal(lost.held, false);
    assert.equal(lost.share, 0);
    near(lost.change, -25);
    assert.ok(lost.endYear < 7 && lost.endYear > 6.9);
  }
});

test('the result counts 100 fields that fit the clues, and the first 24 are the lines of the graph', () => {
  const game = B.create(11);
  game.test('net');
  const lines = game.lines(24);
  const hundred = game.lines(100);
  assert.deepEqual(hundred.slice(0, 24), lines);
  const result = game.bet({ rate: 180, years: 18, stake: 0.25 });
  assert.equal(result.fields.length, 100);
  result.fields.forEach((item, i) => assert.equal(item.held, B.safeYears(hundred[i], 180) >= 18));
  assert.equal(result.chance, result.fields.filter(item => item.held).length / 100);
  assert.ok(result.wise.years >= 3 && result.wise.years <= 30 && result.wise.chance > 0.5);
});

test('the phases follow each other, and a wrong bet is refused', () => {
  const game = B.create(4);
  assert.equal(game.next(), false);
  assert.throws(() => game.bet({ rate: 100, years: 2, stake: 0.25 }), RangeError);
  assert.throws(() => game.bet({ rate: 100, years: 3.5, stake: 0.25 }), RangeError);
  assert.throws(() => game.bet({ rate: 100, years: 3, stake: 0.3 }), RangeError);
  assert.throws(() => game.bet({ rate: -1, years: 3, stake: 0.25 }), RangeError);
  playThrough(game);
  assert.equal(game.view().phase, 'end');
  assert.equal(game.view().history.length, 5);
  assert.equal(game.bet({ rate: 100, years: 3, stake: 0.25 }), null);
});

test('the fields of the day come from the UTC date', () => {
  assert.equal(B.dailySeed(new Date('2026-12-31T00:00:00Z')), 20261231);
  assert.equal(B.dailySeed(new Date('2026-12-31T23:59:59Z')), 20261231);
  assert.equal(B.dailySeed(new Date('2027-01-01T00:30:00+01:00')), 20261231);
  assert.equal(B.dailySeed(new Date('2027-01-01T00:00:00Z')), 20270101);
});

test('the story rules of each field: a real curve, a rent below the rate, and best years inside 5 to 25', () => {
  const years = B.FIELDS.map(spec => B.best(spec.medians, spec.rent).years);
  years.forEach(value => assert.ok(value >= 5 && value <= 25, String(value)));
  assert.equal(new Set(years).size, years.length, 'the best years differ between the fields');
  B.FIELDS.forEach(spec => assert.ok(spec.rent < B.best(spec.medians, spec.rent).rate / 3));
});
