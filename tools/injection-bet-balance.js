// injection-bet-balance.js: plays many games with simple players and prints the numbers of section 2.3 and 5
// of docs/superpowers/specs/2026-12-31-injection-bet-design.md.
// Run: node tools/injection-bet-balance.js [games]
'use strict';
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const B = require('../injection-bet-engine.js');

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

// What a player can expect from a list of possible fields: the careful bet, the best stake for it and the mean growth
// (the mean of the logarithm of the chips after the bet, divided by the chips before it).
const outlook = (list, rent) => {
  const bet = B.careful(list, rent);
  const growth = B.STAKES.map(() => 0);
  list.forEach(values => {
    const held = B.safeRate(values, bet.years) >= bet.rate * (1 - 1e-12);
    const share = held ? Math.max(0, (bet.rate - rent) * bet.years * B.YEAR_DAYS) / B.best(values, rent).net : 0;
    B.STAKES.forEach((stake, k) => { growth[k] += Math.log(1 + stake * (held ? B.PAYOUT * share - 1 : -1)) / list.length; });
  });
  const top = growth.indexOf(Math.max(...growth));
  return { rate: bet.rate, years: bet.years, share: bet.share, stake: B.STAKES[top], growth: growth[top] };
};

// The expected outlook when the player has a set of clues, before the readings are known.
const value = (spec, keys, { readings = 40, samples = 300, seed = 7 } = {}) => {
  const random = mulberry(seed);
  const shapes = Array.from({ length: samples }, () => B.KEYS.map(() => gauss(random)));
  const count = keys.length ? readings : 1;
  let share = 0;
  let growth = 0;
  let stake = 0;
  for (let r = 0; r < count; r++) {
    const data = B.KEYS.map(key => {
      const spread = gauss(random);
      return B.posterior(spec, key, keys.includes(key)
        ? Math.log(spec.medians[key]) + Math.hypot(spec.sigma[key], spec.noise[key]) * spread
        : null);
    });
    const look = outlook(shapes.map(w => {
      const values = {};
      B.KEYS.forEach((key, i) => { values[key] = Math.exp(data[i].mu + data[i].sigma * w[i]); });
      return values;
    }), spec.rent);
    share += look.share / count;
    growth += look.growth / count;
    stake += look.stake / count;
  }
  return { share, growth, stake };
};

const cost = (keys, chips = 100) => keys.reduce((sum, key) => sum + B.priceOf(key, chips), 0) / chips;

// The wise player: for each field, the set of clues with the highest mean growth after the price.
const plan = (spec, options) => {
  const values = SUBSETS.map(keys => value(spec, keys, options));
  const scores = SUBSETS.map((keys, i) => Math.log(1 - cost(keys)) + values[i].growth);
  const top = scores.indexOf(Math.max(...scores));
  const order = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a]);
  const singles = B.KEYS.map(key => SUBSETS.findIndex(set => set.length === 1 && set[0] === key));
  const single = singles.map(i => scores[i]);
  return {
    keys: SUBSETS[top], none: values[0], with: values[top], all: values[31], single,
    scores: { none: scores[0], top: scores[top], all: scores[31], second: [SUBSETS[order[1]].join('+') || 'none', scores[order[1]]] },
    bestTest: B.KEYS[single.indexOf(Math.max(...single))],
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

const look = (game, spec) => outlook(game.lines(SAMPLES), spec.rent);
const players = (plans, fields) => ({
  'Wise': (game, i) => { plans[i].keys.forEach(game.test); return look(game, fields[i]); },
  'Wise, stake 20 %': (game, i) => { plans[i].keys.forEach(game.test); return { ...look(game, fields[i]), stake: B.STAKES[0] }; },
  'Without clues': (game, i) => look(game, fields[i]),
  'Without, stake 80 %': (game, i) => ({ ...look(game, fields[i]), stake: B.STAKES[2] }),
  'All clues': (game, i) => { B.KEYS.forEach(game.test); return look(game, fields[i]); },
  'Middle': (game, i) => {
    const { years } = B.best(fields[i].medians, fields[i].rent);
    return { years, rate: B.safeRate(fields[i].medians, years), stake: B.STAKES[1] };
  },
  'Timid': (game, i) => ({ ...timidBet(game.lines(500), fields[i].rent), stake: B.STAKES[1] }),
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
    const game = B.create(seed, fields);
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
  const seen = fields.map(() => B.KEYS.map(() => 0));
  for (let seed = 1; seed <= games; seed++) {
    const game = B.create(seed, fields);
    for (let i = 0; i < fields.length; i++) {
      const before = game.view().ranges;
      // Late in the game the chips are not enough for all clues, so each game starts with another one.
      B.KEYS.forEach((_, k) => game.test(B.KEYS[(k + seed) % B.KEYS.length]));
      const after = game.view().ranges;
      const { truth } = game.bet({ rate: 0, years: B.YEARS_MIN, stake: B.STAKES[0] });
      B.KEYS.forEach((key, k) => {
        const inside = range => (truth[key] >= range.low && truth[key] <= range.high ? 1 : 0);
        out[i][k][0] += inside(before[key]) / games;
        if (after[key].tested) { out[i][k][1] += inside(after[key]); seen[i][k]++; }
      });
      game.next();
    }
  }
  out.forEach((row, i) => row.forEach((pair, k) => { pair[1] /= seen[i][k]; }));
  return out;
};

const report = (fields = B.FIELDS, games = 2000, options) => {
  const plans = fields.map(spec => plan(spec, options));
  const rows = {};
  Object.entries(players(plans, fields)).forEach(([name, bettor]) => { rows[name] = play(fields, bettor, games); });
  const years = fields.map(spec => B.best(spec.medians, spec.rent));
  return { plans, rows, years };
};

module.exports = { value, outlook, plan, play, players, report, coverage, median };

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
  const f2 = x => x.toFixed(2).padStart(5);
  console.log(`${games} games for each player. Start: ${B.START_CHIPS} chips.\n`);
  console.log('player                 median   low 10 %  high 10 %   bets held   share of best when held');
  Object.entries(rows).forEach(([name, row]) => {
    const sorted = row.ends.slice().sort((a, b) => a - b);
    const at = part => sorted[Math.floor(part * (sorted.length - 1))].toFixed(0).padStart(10);
    console.log(`${name.padEnd(20)} ${row.median.toFixed(0).padStart(8)} ${at(0.1)} ${at(0.9)} ${(100 * row.held).toFixed(0).padStart(9)} % ${(100 * row.share).toFixed(0).padStart(12)} %`);
  });
  console.log('\nfield   best years, rate   growth after prices: none  Wise   all   stake: none  Wise   Wise buys        next best set');
  B.FIELDS.forEach((spec, i) => {
    const p = plans[i];
    console.log(`${spec.id.padEnd(8)} ${String(years[i].years).padStart(6)} ${years[i].rate.toFixed(0).padStart(8)} ${''.padEnd(18)} ${f2(p.scores.none)} ${f2(p.scores.top)} ${f2(p.scores.all)}  ${f2(p.none.stake).padStart(10)} ${f2(p.with.stake)}   ${p.keys.join('+').padEnd(16)} ${p.scores.second[0]} ${f2(p.scores.second[1])}`);
  });
  console.log('\ngrowth with one clue after its price (' + B.KEYS.join(', ') + ')');
  B.FIELDS.forEach((spec, i) => console.log(`${spec.id.padEnd(8)} ${plans[i].single.map(f2).join('  ')}`));
  const cover = await covering;
  const all = cover.flat(2).map(x => 100 * x);
  console.log(`\ncoverage of the ranges, before and after a clue: ${Math.min(...all).toFixed(1)} % to ${Math.max(...all).toFixed(1)} % (target 80 ± 1.5)`);
};

if (!isMainThread && workerData && workerData.job) parentPort.postMessage(jobs[workerData.job](workerData.data));
else if (require.main === module) main();
