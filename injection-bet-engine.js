// injection-bet-engine.js: the physics, the fields and the rules of "The injection bet". No DOM.
// The design is in docs/superpowers/specs/2026-12-31-injection-bet-design.md. Section 5 wins over the earlier sections.
// The browser gets the global InjectionBet. Node gets the same object with require().
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.InjectionBet = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---- constants. All calculations are in SI.
  const CT = 1e-4 / 1e5;           // total compressibility, 1/Pa (water 4.5e-5 and rock 5.5e-5 per bar)
  const VISCOSITY = 0.6e-3;        // Pa s
  const WELL_RADIUS = 0.1;         // m
  const MILLIDARCY = 9.869233e-16; // m2
  const BAR = 1e5;                 // Pa
  const DAY = 86400;               // s
  const YEAR_DAYS = 365.25;
  const YEAR = YEAR_DAYS * DAY;    // s
  const PSS_START = 0.0796;        // tDA where the closed block starts to act as one tank
  const Z80 = 1.2815515655446004;  // 8 values in 10 are inside mu ± Z80 sigma

  const YEARS_MIN = 3;
  const YEARS_MAX = 30;
  const STAKES = [0.1, 0.25, 0.5];
  const START_CHIPS = 100;
  const CROWD = 100;               // the possible fields that the result shows
  const POSSIBLE = 4000;           // the possible fields for the careful bet

  const KEYS = ['area', 'net', 'porosity', 'perm', 'limit'];
  // price: per cent of the chips at the start of the field.
  const LABELS = {
    area: { name: 'Area', unit: 'km²', test: 'Seismic survey', price: 4 },
    net: { name: 'Thickness', unit: 'm', test: 'Second well', price: 4 },
    porosity: { name: 'Porosity', unit: '%', test: 'Core sample', price: 3 },
    perm: { name: 'Permeability', unit: 'mD', test: 'Well test', price: 3 },
    limit: { name: 'Pressure limit', unit: 'bar', test: 'Leak-off test', price: 3 },
  };

  // ---- the five fields. Each unknown is log-normal: ln x = ln(median) + sigma z.
  // Each field has two or three numbers that are much less clear than the others, and they differ
  // between the fields. So the choice of a clue is not obvious, and one clue does not remove all risk.
  // tools/injection-bet-balance.js shows what these values do to the game.
  const NOISE = { area: 0.05, net: 0.05, porosity: 0.04, perm: 0.15, limit: 0.04 };
  const RENT = 30;                 // m3 per day
  // sigmas: area, net, porosity, perm, limit
  const field = (id, name, story, medians, sigmas) => ({
    id, name, story, rent: RENT, medians, noise: NOISE,
    sigma: { area: sigmas[0], net: sigmas[1], porosity: sigmas[2], perm: sigmas[3], limit: sigmas[4] },
  });
  const FIELDS = [
    field('start', 'The first block', 'One well. The sand is thin in places and thick in others, and the flow test was short.',
      { area: 18, net: 40, porosity: 20, perm: 30, limit: 100 }, [0.14, 0.30, 0.08, 0.35, 0.10]),
    field('thin', 'The thin sheet', 'The edges come from two old seismic lines. The one flow test was short.',
      { area: 44, net: 12, porosity: 22, perm: 150, limit: 80 }, [0.36, 0.14, 0.08, 0.35, 0.10]),
    field('tight', 'The tight sand', 'The sand is hard and fine. The old well had no flow test and no stress test.',
      { area: 12, net: 60, porosity: 14, perm: 6, limit: 140 }, [0.14, 0.12, 0.08, 0.80, 0.18]),
    field('box', 'The small box', 'The sand is clean and thick. Nobody measured the stress in the seal, and the flow test was short.',
      { area: 5.5, net: 90, porosity: 24, perm: 40, limit: 120 }, [0.14, 0.12, 0.08, 0.35, 0.28]),
    field('dark', 'The unknown block', 'One old well with poor records and no good map.',
      { area: 18, net: 45, porosity: 18, perm: 20, limit: 110 }, [0.32, 0.26, 0.12, 0.60, 0.15]),
  ];

  // ---- physics. values = { area km2, net m, porosity %, perm mD, limit bar }
  const si = values => ({
    area: values.area * 1e6,
    net: values.net,
    porosity: values.porosity / 100,
    perm: values.perm * MILLIDARCY,
    limit: values.limit * BAR,
  });

  // S: room for each unit of pressure (m3/Pa). R: resistance near the well (Pa s/m3).
  const limits = values => {
    const v = si(values);
    const pore = v.area * v.net * v.porosity;
    const S = pore * CT;
    const R = VISCOSITY * Math.log(4 * v.area / (1.781 * 31.62 * WELL_RADIUS * WELL_RADIUS)) / (4 * Math.PI * v.perm * v.net);
    return { S, R, room: S * v.limit, pore };
  };

  // The highest safe rate (m3 per day) for a number of years. This is the limit curve.
  const safeRate = (values, years) => {
    const { S, R } = limits(values);
    return values.limit * BAR / (years * YEAR / S + R) * DAY;
  };

  // The longest safe time (years) at a rate (m3 per day). 0 when the rate is too high from the start.
  const safeYears = (values, rate) => {
    if (!(rate > 0)) return Infinity;
    const { S, R } = limits(values);
    return Math.max(0, S * (values.limit * BAR * DAY / rate - R) / YEAR);
  };

  // The pressure rise at the well (bar), for the pictures. Before PSS_START the block acts as if it has no edge.
  const rise = (values, rate, years) => {
    if (!(rate > 0) || !(years > 0)) return 0;
    const v = si(values);
    const q = rate / DAY;
    const t = years * YEAR;
    const storage = v.porosity * VISCOSITY * CT;
    if (v.perm * t / (storage * v.area) < PSS_START) {
      const tD = v.perm * t / (storage * WELL_RADIUS * WELL_RADIUS);
      return Math.max(0, q * VISCOSITY / (4 * Math.PI * v.perm * v.net) * (Math.log(tD) + 0.80907)) / BAR;
    }
    const { S, R } = limits(values);
    return q * (t / S + R) / BAR;
  };

  const netVolume = (rate, rent, years) => (rate - rent) * years * YEAR_DAYS;

  // The best bet for a field that is known: the largest net volume over all whole years.
  const best = (values, rent) => {
    let top = null;
    for (let years = YEARS_MIN; years <= YEARS_MAX; years++) {
      const rate = safeRate(values, years);
      const net = netVolume(rate, rent, years);
      if (!top || net > top.net) top = { rate, years, net };
    }
    return top;
  };

  // The bet with the best expected share over a set of possible fields.
  // For each number of years, the best rate is the safe rate of one of the fields.
  const careful = (fields, rent) => {
    const count = fields.length;
    const known = fields.map(values => {
      const { S, R } = limits(values);
      const top = values.limit * BAR * DAY;
      const rates = [];
      let most = 0;
      for (let years = YEARS_MIN; years <= YEARS_MAX; years++) {
        const rate = top / (years * YEAR / S + R);
        rates.push(rate);
        most = Math.max(most, netVolume(rate, rent, years));
      }
      return { rates, weight: most > 0 ? 1 / most : 0 };
    });
    const order = known.map((_, i) => i);
    const column = new Float64Array(count);
    let pick = { rate: 0, years: YEARS_MIN, share: 0, chance: 1 };
    for (let years = YEARS_MIN; years <= YEARS_MAX; years++) {
      const at = years - YEARS_MIN;
      for (let i = 0; i < count; i++) column[i] = known[i].rates[at];
      order.sort((a, b) => column[b] - column[a]);
      let sum = 0;
      for (let n = 0; n < count; n++) {
        const i = order[n];
        sum += known[i].weight;
        const share = netVolume(column[i], rent, years) * sum / count;
        if (share > pick.share) pick = { rate: column[i], years, share, chance: (n + 1) / count };
      }
    }
    return pick;
  };

  // ---- random numbers
  const mulberry32 = seed => {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  const normals = seed => {
    const random = mulberry32(seed);
    return () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  };

  // The seed of the fields of the day: the UTC date as one number, for example 20261231.
  const dailySeed = (date = new Date()) => date.getUTCFullYear() * 10000 + (date.getUTCMonth() + 1) * 100 + date.getUTCDate();

  const zip = make => KEYS.reduce((out, key, i) => { out[key] = make(key, i); return out; }, {});

  // The data of the player for one number: the exact Bayes result for a log-normal value.
  // reading is ln(value) plus noise, or null when there is no clue.
  const posterior = (spec, key, reading) => {
    const sigma = spec.sigma[key];
    const mu = Math.log(spec.medians[key]);
    if (reading === null) return { mu, sigma };
    const noise = spec.noise[key];
    const variance = 1 / (1 / (sigma * sigma) + 1 / (noise * noise));
    return { mu: variance * (mu / (sigma * sigma) + reading / (noise * noise)), sigma: Math.sqrt(variance) };
  };

  // The top of the rate axis of a field. It comes from the data of all players, not from the real field.
  const rateTop = spec => {
    const raw = safeRate(spec.medians, YEARS_MIN) * 1.15;
    const unit = Math.pow(10, Math.floor(Math.log10(raw)));
    return [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(step => step * unit >= raw) * unit;
  };

  const priceOf = (key, chips) => Math.max(1, Math.round(LABELS[key].price * chips / 100));

  // ---- one game. The field list and the options are arguments only for the tests and the balance tool.
  // careful: false leaves out the careful bet in the result, which is the slow part.
  const create = (seed, fields = FIELDS, options = {}) => {
    const draw = normals(seed);
    // All numbers that decide the game come from the seed now. The order of the clues does not change them.
    const rounds = fields.map(spec => {
      const z = zip(() => draw());
      const truth = zip(key => spec.medians[key] * Math.exp(spec.sigma[key] * z[key]));
      const reading = zip(key => Math.log(truth[key]) + spec.noise[key] * draw());
      return { spec, truth, reading, tested: zip(() => false), normals: null };
    });
    let index = 0;
    let chips = START_CHIPS;
    let atStart = chips;            // the chips at the start of this field, for the prices
    let phase = 'bet';
    const history = [];

    const now = (round, key) => posterior(round.spec, key, round.tested[key] ? round.reading[key] : null);

    // Possible fields that fit the clues. The normals are fixed for each field, so a clue moves the same fields.
    const lines = count => {
      const round = rounds[index];
      if (!round.normals || round.normals.length < count) {
        const next = normals((seed ^ Math.imul(index + 1, 0x9E3779B1)) >>> 0);
        round.normals = [];
        for (let i = 0; i < count; i++) round.normals.push(KEYS.map(() => next()));
      }
      const data = zip(key => now(round, key));
      return round.normals.slice(0, count).map(w => zip((key, i) => Math.exp(data[key].mu + data[key].sigma * w[i])));
    };

    const view = () => {
      const round = rounds[index];
      const spec = round.spec;
      return {
        seed,
        index,
        chips,
        phase,
        field: { id: spec.id, name: spec.name, story: spec.story, rent: spec.rent, rateMax: rateTop(spec), number: index + 1, count: rounds.length },
        ranges: zip(key => {
          const { mu, sigma } = now(round, key);
          return { low: Math.exp(mu - Z80 * sigma), mid: Math.exp(mu), high: Math.exp(mu + Z80 * sigma), tested: round.tested[key] };
        }),
        prices: zip(key => priceOf(key, atStart)),
        history: history.slice(),
      };
    };

    // Buy one clue. The price goes at once. A clue can never take the last chip.
    const test = key => {
      const round = rounds[index];
      if (phase !== 'bet' || !KEYS.includes(key) || round.tested[key]) return false;
      const price = priceOf(key, atStart);
      if (!(price < chips)) return false;
      round.tested[key] = true;
      chips -= price;
      return true;
    };

    const bet = ({ rate, years, stake }) => {
      if (phase !== 'bet') return null;
      if (!(rate >= 0) || !Number.isInteger(years) || years < YEARS_MIN || years > YEARS_MAX || !STAKES.includes(stake)) {
        throw new RangeError('The bet is not correct.');
      }
      const { spec, truth } = rounds[index];
      const possible = lines(options.careful === false ? CROWD : POSSIBLE);
      const crowd = possible.slice(0, CROWD).map(values => ({ held: safeYears(values, rate) >= years }));
      const wise = options.careful === false ? null : careful(possible, spec.rent);
      const top = best(truth, spec.rent);
      const { room, pore } = limits(truth);
      const safe = safeYears(truth, rate);
      const held = safe >= years;
      const net = netVolume(rate, spec.rent, years);
      const shareOf = volume => (top.net > 0 ? Math.max(0, volume) / top.net : 0);
      const share = held ? shareOf(net) : 0;
      const change = chips * stake * (held ? 3 * share - 1 : -1);
      chips += change;
      phase = 'result';
      const result = {
        truth: Object.assign({}, truth),
        rate, years, stake, held,
        endYear: held ? years : safe,
        total: rate * (held ? years : safe) * YEAR_DAYS,
        net, share,
        best: top,
        room, pore, change, chips,
        fields: crowd,
        chance: crowd.filter(item => item.held).length / crowd.length,
        wise: wise && {
          rate: wise.rate,
          years: wise.years,
          chance: wise.chance,
          share: safeYears(truth, wise.rate) >= wise.years * (1 - 1e-9) ? shareOf(netVolume(wise.rate, spec.rent, wise.years)) : 0,
        },
      };
      history.push(Object.assign({ id: spec.id, name: spec.name, rent: spec.rent, rateMax: rateTop(spec) }, result));
      return result;
    };

    const next = () => {
      if (phase !== 'result') return false;
      if (index === rounds.length - 1) phase = 'end';
      else { index += 1; atStart = chips; phase = 'bet'; }
      return true;
    };

    return { view, lines, test, bet, next };
  };

  return {
    FIELDS, KEYS, LABELS, STAKES, START_CHIPS, YEARS_MIN, YEARS_MAX, YEAR_DAYS, Z80, CROWD,
    limits, safeRate, safeYears, rise, best, careful, posterior, priceOf, dailySeed, create,
  };
}));
