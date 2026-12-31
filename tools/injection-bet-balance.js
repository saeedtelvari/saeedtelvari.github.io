// injection-bet-balance.js: plays many games with simple players and prints the numbers of section 2.3 and 5
// of docs/superpowers/specs/2026-12-31-injection-bet-design.md.
// Run: node tools/injection-bet-balance.js [games]
'use strict';
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const B = require('../injection-bet-engine.js');

const STAKE = 0.25;
const SAMPLES = 300;                 // possible fields for the bet of a player
const SUBSETS = Array.from({ length: 32 }, (_, mask) => B.KEYS.filter((_, i) => mask & (1 << i)));

const mulberry = seed => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const gauss = random => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
const median = list => {
  const sorted = list.slice().sort((a, b) => a - b);
  return (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2;
};

// The expected share of the careful bet when the player has a set of clues, before the readings are known.
const value = (spec, keys, { readings = 40, samples = 300, seed = 7 } = {}) => {
  const random = mulberry(seed);
  const shapes = Array.from({ length: samples }, () => B.KEYS.map(() => gauss(random)));
  const count = keys.length ? readings : 1;
  let total = 0;
  for (let r = 0; r < count; r++) {
    const data = {};
    B.KEYS.forEach(key => {
      const spread = gauss(random);
      const reading = keys.includes(key)
        ? Math.log(spec.medians[key]) + Math.hypot(spec.sigma[key], spec.noise[key]) * spread
        : null;
      data[key] = B.posterior(spec, key, reading);
    });
    const fields = shapes.map(w => {
      const values = {};
      B.KEYS.forEach((key, i) => { values[key] = Math.exp(data[key].mu + data[key].sigma * w[i]); });
      return values;
    });
    total += B.careful(fields, spec.rent).share;
  }
  return total / count;
};

const cost = (keys, chips = 100) => keys.reduce((sum, key) => sum + B.priceOf(key, chips), 0) / chips;

// The wise player: for each field, the set of clues with the highest expected end result.
const plan = (spec, options) => {
  const values = SUBSETS.map(keys => value(spec, keys, options));
  const scores = SUBSETS.map((keys, i) => (1 - cost(keys)) * (1 + STAKE * (3 * values[i] - 1)));
  const top = scores.indexOf(Math.max(...scores));
  const single = B.KEYS.map(key => values[SUBSETS.findIndex(set => set.length === 1 && set[0] === key)]);
  return {
    keys: SUBSETS[top], score: scores[top], none: values[0], with: values[top], all: values[31], single,
    bestTest: B.KEYS[single.indexOf(Math.max(...single))],
    gains: B.KEYS.map((key, i) => (1 - cost([key])) * (1 + STAKE * (3 * single[i] - 1)) - scores[0]),
  };
};

// The share of the fields where a bet is safe: at least 99 in 100. The best such bet.
const timidBet = (lines, rent) => {
  let pick = null;
  for (let years = B.YEARS_MIN; years <= B.YEARS_MAX; years++) {
    const rates = lines.map(values => B.safeRate(values, years)).sort((a, b) => a - b);
    const rate = rates[Math.floor(rates.length * 0.01)];
    const worth = (rate - rent) * years;
    if (!pick || worth > pick.worth) pick = { rate: Math.max(0, rate), years, worth };
  }
  return pick;
};

const players = (plans, fields) => ({
  'Wise': (game, i) => {
    plans[i].keys.forEach(game.test);
    return { ...B.careful(game.lines(SAMPLES), fields[i].rent), stake: STAKE };
  },
  'Wise without clues': (game, i) => ({ ...B.careful(game.lines(SAMPLES), fields[i].rent), stake: STAKE }),
  'All clues': (game, i) => {
    B.KEYS.forEach(game.test);
    return { ...B.careful(game.lines(SAMPLES), fields[i].rent), stake: STAKE };
  },
  'Middle': (game, i) => {
    const { years } = B.best(fields[i].medians, fields[i].rent);
    return { years, rate: B.safeRate(fields[i].medians, years), stake: STAKE };
  },
  'Timid': (game, i) => ({ ...timidBet(game.lines(500), fields[i].rent), stake: STAKE }),
  'Random': (game, i, random) => ({
    years: B.YEARS_MIN + Math.floor(random() * (B.YEARS_MAX - B.YEARS_MIN + 1)),
    rate: random() * game.view().field.rateMax,
    stake: B.STAKES[Math.floor(random() * B.STAKES.length)],
  }),
});

const play = (fields, bettor, games) => {
  const random = mulberry(99);
  const ends = [];
  let held = 0;
  let share = 0;
  let count = 0;
  for (let seed = 1; seed <= games; seed++) {
    const game = B.create(seed, fields, { careful: false });
    for (let i = 0; i < fields.length; i++) {
      const choice = bettor(game, i, random);
      const result = game.bet({ rate: choice.rate, years: choice.years, stake: choice.stake });
      if (result.held) { held++; share += result.share; }
      count++;
      game.next();
    }
    ends.push(game.view().chips);
  }
  return { median: median(ends), mean: ends.reduce((a, b) => a + b, 0) / ends.length, held: held / count, share: held ? share / held : 0, ends };
};

// The share of real values inside the shown range, before and after a clue.
const coverage = (fields, games) => {
  const out = fields.map(() => B.KEYS.map(() => [0, 0]));
  for (let seed = 1; seed <= games; seed++) {
    const game = B.create(seed, fields, { careful: false });
    for (let i = 0; i < fields.length; i++) {
      const before = game.view().ranges;
      // Only four clues are sure to be affordable in one field, so the fifth is from the other games.
      const keys = B.KEYS.filter((_, k) => k !== seed % B.KEYS.length);
      keys.forEach(game.test);
      const after = game.view().ranges;
      const { truth } = game.bet({ rate: 0, years: B.YEARS_MIN, stake: B.STAKES[0] });
      B.KEYS.forEach((key, k) => {
        const inside = range => (truth[key] >= range.low && truth[key] <= range.high ? 1 : 0);
        out[i][k][0] += inside(before[key]) / games;
        if (after[key].tested) out[i][k][1] += inside(after[key]) / (games * 0.8);
      });
      game.next();
    }
  }
  return out;
};

const report = (fields = B.FIELDS, games = 2000, options) => {
  const plans = fields.map(spec => plan(spec, options));
  const rows = {};
  Object.entries(players(plans, fields)).forEach(([name, bettor]) => { rows[name] = play(fields, bettor, games); });
  const years = fields.map(spec => B.best(spec.medians, spec.rent));
  return { plans, rows, years };
};

module.exports = { value, plan, play, players, report, coverage, median };

// ---- each slow job runs in its own thread, so the tool finishes in less than a minute
const jobs = {
  plan: ({ i }) => plan(B.FIELDS[i]),
  play: ({ name, plans, games }) => play(B.FIELDS, players(plans, B.FIELDS)[name], games),
  coverage: ({ games }) => coverage(B.FIELDS, games),
};
const inThread = (job, data) => new Promise((resolve, reject) => {
  const worker = new Worker(__filename, { workerData: { job, data } });
  worker.once('message', resolve);
  worker.once('error', reject);
});

const main = async () => {
  const games = Number(process.argv[2]) || 2000;
  const coverGames = Math.max(games, 20000);
  const covering = inThread('coverage', { games: coverGames });
  const plans = await Promise.all(B.FIELDS.map((_, i) => inThread('plan', { i })));
  const names = Object.keys(players(plans, B.FIELDS));
  const results = await Promise.all(names.map(name => inThread('play', { name, plans, games })));
  const rows = {};
  names.forEach((name, i) => { rows[name] = results[i]; });
  const years = B.FIELDS.map(spec => B.best(spec.medians, spec.rent));
  console.log(`${games} games for each player, stake ${STAKE * 100} % (random: all stakes). Start: ${B.START_CHIPS} chips.\n`);
  console.log('player               median end   mean end   bets held   share of best when held');
  Object.entries(rows).forEach(([name, row]) => console.log(
    `${name.padEnd(20)} ${row.median.toFixed(0).padStart(10)} ${row.mean.toFixed(0).padStart(10)} ${(100 * row.held).toFixed(0).padStart(9)} % ${(100 * row.share).toFixed(0).padStart(12)} %`));
  console.log('\nfield    best years (medians)  rate    expected share: no clue  Wise  all   Wise buys                best single clue');
  B.FIELDS.forEach((spec, i) => {
    const p = plans[i];
    console.log(`${spec.id.padEnd(8)} ${String(years[i].years).padStart(10)} ${years[i].rate.toFixed(0).padStart(14)}    ${p.none.toFixed(2).padStart(18)}  ${p.with.toFixed(2)}  ${p.all.toFixed(2)}  ${(p.keys.join('+') || 'none').padEnd(24)} ${p.bestTest}`);
  });
  console.log('\nexpected share with one clue (' + B.KEYS.join(', ') + ')');
  B.FIELDS.forEach((spec, i) => console.log(`${spec.id.padEnd(8)} ${plans[i].single.map(v => v.toFixed(2)).join('  ')}`));
  const cover = await covering;
  const all = cover.flat(2).map(x => 100 * x);
  console.log(`\ncoverage of the ranges, before and after a clue: ${Math.min(...all).toFixed(1)} % to ${Math.max(...all).toFixed(1)} % (target 80 ± 1.5)`);
};

if (!isMainThread && workerData && workerData.job) parentPort.postMessage(jobs[workerData.job](workerData.data));
else if (require.main === module) main();
