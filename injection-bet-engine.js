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
  const STAKES = [0.2, 0.5, 0.8];
  const START_CHIPS = 100;
  const KEPT_CHIPS = 5;            // the player always keeps these, so one bad field does not end the game
  const PAYOUT = 2.5;              // the best bet gives back this many times the stake
  const CROWD = 100;               // the possible fields that the result shows
  const POSSIBLE = 4000;           // the possible fields for the careful bet

  const KEYS = ['area', 'net', 'porosity', 'perm', 'limit'];
  // price: per cent of the chips at the start of the field.
  const LABELS = {
    area: { name: 'Area', unit: 'km²', test: 'Seismic survey', price: 10 },
    net: { name: 'Thickness', unit: 'm', test: 'Second well', price: 10 },
    porosity: { name: 'Porosity', unit: '%', test: 'Core sample', price: 5 },
    perm: { name: 'Permeability', unit: 'mD', test: 'Well test', price: 8 },
    limit: { name: 'Pressure limit', unit: 'bar', test: 'Leak-off test', price: 8 },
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

  // The pressure rise at the well is rate × g × f(t). g is the resistance of the rock around the well.
  // f has two parts. At first the pressure does not feel the edges: f = ln(t / t0) + 0.80907.
  // After the time tb it feels all edges, and the block fills like one tank: f = t / (S g) + ln(c × area).
  const SHAPE = 4 / (1.781 * 31.62 * WELL_RADIUS * WELL_RADIUS);
  const EARLY = 0.80907;
  const parts = values => {
    const v = si(values);
    const pore = v.area * v.net * v.porosity;
    const S = pore * CT;
    const g = VISCOSITY / (4 * Math.PI * v.perm * v.net);
    const t0 = v.porosity * VISCOSITY * CT * WELL_RADIUS * WELL_RADIUS / v.perm;
    const tb = PSS_START * v.area * t0 / (WELL_RADIUS * WELL_RADIUS);
    return { S, g, t0, tb, tank: S * g, offset: Math.log(SHAPE * v.area), pore, limit: v.limit };
  };
  const shapeOf = (p, t) => (t < p.tb ? Math.max(0, Math.log(t / p.t0) + EARLY) : t / p.tank + p.offset);

  // S: room for each unit of pressure (m3/Pa). R: resistance near the well (Pa s/m3).
  const limits = values => {
    const p = parts(values);
    return { S: p.S, R: p.g * p.offset, room: p.S * p.limit, pore: p.pore };
  };

  // The highest safe rate (m3 per day) for a number of years. This is the limit curve.
  const safeRate = (values, years) => {
    const p = parts(values);
    return p.limit / (p.g * shapeOf(p, years * YEAR)) * DAY;
  };

  // The longest safe time (years) at a rate (m3 per day): the inverse of safeRate.
  const safeYears = (values, rate) => {
    if (!(rate > 0)) return Infinity;
    const p = parts(values);
    const f = p.limit * DAY / (rate * p.g);
    const late = (f - p.offset) * p.tank;
    return (late >= p.tb ? late : Math.min(p.tb, p.t0 * Math.exp(f - EARLY))) / YEAR;
  };

  // The pressure rise at the well (bar).
  const rise = (values, rate, years) => {
    if (!(rate > 0) || !(years > 0)) return 0;
    const p = parts(values);
    return rate / DAY * p.g * shapeOf(p, years * YEAR) / BAR;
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

  // The bet with the best expected share over a set of possible fields. The result is exact for the set.
  // The safe rate of field i for T years is 1 / (T a[i] + b[i]), and for each T the best rate is the safe rate of one field.
  // A sort of all rates for each T finds it, but most fields cannot win. So the rates go into bins. The sum of the weights
  // gives an upper limit for each bin, and only the bins that can beat the best known bet get a sort.
  const BINS = 256;
  const careful = ({ count, a, b, weight, slow, list }, rent) => {
    const spans = YEARS_MAX - YEARS_MIN + 1;
    const rates = new Float64Array(count);
    const sums = new Float64Array(spans * (BINS + 1));
    const lows = new Float64Array(spans);
    const widths = new Float64Array(spans);
    const fill = years => {
      for (let i = 0; i < count; i++) rates[i] = 1 / (years * a[i] + b[i]);
      for (const i of slow) rates[i] = safeRate(list[i], years);
    };
    let floor = 0;
    for (let n = 0; n < spans; n++) {
      const years = YEARS_MIN + n;
      fill(years);
      let low = Infinity;
      let high = 0;
      for (let i = 0; i < count; i++) {
        const rate = rates[i];
        if (rate < low) low = rate;
        if (rate > high) high = rate;
      }
      const width = (high - low) * (1 + 1e-9) / BINS || 1;
      const scale = 1 / width;
      const row = n * (BINS + 1);
      for (let i = 0; i < count; i++) sums[row + ((rates[i] - low) * scale | 0)] += weight[i];
      for (let k = BINS - 1; k >= 0; k--) {
        sums[row + k] += sums[row + k + 1];
        // A bet at the lower edge of a bin is a real bet, so it gives a start value.
        floor = Math.max(floor, (low + k * width - rent) * years * sums[row + k]);
      }
      lows[n] = low;
      widths[n] = width;
    }
    floor *= 1 - 1e-9;
    const pick = { rate: 0, years: YEARS_MIN, share: 0, chance: 1 };
    if (!(floor > 0)) return pick;
    for (let n = 0; n < spans; n++) {
      const years = YEARS_MIN + n;
      const row = n * (BINS + 1);
      const open = [];
      for (let k = 0; k < BINS; k++) open.push((lows[n] + (k + 1) * widths[n] - rent) * years * sums[row + k] >= floor);
      if (!open.includes(true)) continue;
      fill(years);
      const scale = 1 / widths[n];
      const inside = [];
      for (let i = 0; i < count; i++) if (open[(rates[i] - lows[n]) * scale | 0]) inside.push(i);
      inside.sort((i, j) => rates[j] - rates[i]);
      let bin = -1;
      let sum = 0;
      for (const i of inside) {
        const k = (rates[i] - lows[n]) * scale | 0;
        if (k !== bin) { bin = k; sum = sums[row + k + 1]; }
        sum += weight[i];
        const share = (rates[i] - rent) * years * sum;
        if (share > pick.share) { pick.share = share; pick.rate = rates[i]; pick.years = years; }
      }
    }
    fill(pick.years);
    let held = 0;
    for (let i = 0; i < count; i++) if (rates[i] >= pick.rate) held++;
    pick.chance = held / count;
    pick.share *= YEAR_DAYS / count;
    return pick;
  };

  // The best net volume of a field over all whole years, from its curve 1 / (T a + b). The net volume T / (T a + b) - rent T
  // has one top, at T = (sqrt(b / rent) - b) / a. The best whole year is next to it.
  const bestNet = (a, b, rent) => {
    const top = (Math.sqrt(b / rent) - b) / a;
    const before = Math.min(YEARS_MAX, Math.max(YEARS_MIN, Math.floor(top)));
    const after = Math.min(YEARS_MAX, before + 1);
    return Math.max((1 / (before * a + b) - rent) * before, (1 / (after * a + b) - rent) * after) * YEAR_DAYS;
  };

  // The numbers that careful() needs, from a list of fields. In a few fields of hard rock the pressure does not feel
  // the edges in the first 3 years. They are in the list slow, because their curve has another form there.
  const carefulOf = (list, rent) => {
    const count = list.length;
    const a = new Float64Array(count);
    const b = new Float64Array(count);
    const weight = new Float64Array(count);
    const slow = [];
    for (let i = 0; i < count; i++) {
      const p = parts(list[i]);
      const unit = 1 / (p.limit * DAY);
      a[i] = YEAR / p.S * unit;
      b[i] = p.g * p.offset * unit;
      if (p.tb > YEARS_MIN * YEAR) slow.push(i);
      const net = p.tb > YEARS_MIN * YEAR ? best(list[i], rent).net : bestNet(a[i], b[i], rent);
      weight[i] = net > 0 ? 1 / net : 0;
    }
    return careful({ count, a, b, weight, slow, list }, rent);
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
  // The normal value below which a part p of all values lies (Acklam, relative error about 1e-9).
  const normalOf = p => {
    if (p > 0.5) return -normalOf(1 - p);
    if (p < 0.02425) {
      const q = Math.sqrt(-2 * Math.log(p));
      return (((((-7.784894002430293e-3 * q - 0.3223964580411365) * q - 2.400758277161838) * q - 2.549732539343734) * q + 4.374664141464968) * q + 2.938163982698783)
        / ((((7.784695709041462e-3 * q + 0.3224671290700398) * q + 2.445134137142996) * q + 3.754408661907416) * q + 1);
    }
    const q = p - 0.5;
    const t = q * q;
    return (((((-39.69683028665376 * t + 220.9460984245205) * t - 275.9285104469687) * t + 138.3577518672690) * t - 30.66479806614716) * t + 2.506628277459239) * q
      / (((((-54.47609879822406 * t + 161.5858368580409) * t - 155.6989798598866) * t + 66.80131188771972) * t - 13.28068155288572) * t + 1);
  };
  const normals = seed => {
    const random = mulberry32(seed);
    return () => normalOf((random() * 4294967296 + 0.5) / 4294967296);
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
  // All chips are whole, so the numbers on the page always add up.
  const stakeOf = (part, chips) => Math.max(1, Math.round(part * chips));
  const changeOf = (held, share, stake, chips) => Math.max(KEPT_CHIPS - chips, held ? Math.round(stake * (PAYOUT * share - 1)) : -stake);

  // ---- one game. The field list is an argument only for the tests and the balance tool.
  const create = (seed, fields = FIELDS) => {
    const draw = normals(seed);
    // All numbers that decide the game come from the seed now. The order of the clues does not change them.
    const rounds = fields.map(spec => {
      const z = zip(() => draw());
      const truth = zip(key => spec.medians[key] * Math.exp(spec.sigma[key] * z[key]));
      const reading = zip(key => Math.log(truth[key]) + spec.noise[key] * draw());
      return { spec, truth, reading, tested: zip(() => false) };
    });
    let index = 0;
    let chips = START_CHIPS;
    let atStart = chips;            // the chips at the start of this field, for the prices
    let phase = 'bet';
    const history = [];

    const now = (round, key) => posterior(round.spec, key, round.tested[key] ? round.reading[key] : null);

    // Possible fields that fit the clues. The seed fixes their places in the data, so a clue moves the same fields.
    const lines = count => {
      const round = rounds[index];
      const draw = normals((seed ^ Math.imul(index + 1, 0x9E3779B1)) >>> 0);
      const [area, net, porosity, perm, limit] = KEYS.map(key => {
        const { mu, sigma } = now(round, key);
        return () => Math.exp(mu + sigma * draw());
      });
      const list = new Array(count);
      for (let i = 0; i < count; i++) list[i] = { area: area(), net: net(), porosity: porosity(), perm: perm(), limit: limit() };
      return list;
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
        canBuy: zip(key => phase === 'bet' && !round.tested[key] && chips - priceOf(key, atStart) >= KEPT_CHIPS),
        stakes: STAKES.map(part => stakeOf(part, chips)),
        history: history.slice(),
      };
    };

    // Buy one clue. The price goes at once. The player always keeps a few chips.
    const test = key => {
      const round = rounds[index];
      if (phase !== 'bet' || !KEYS.includes(key) || round.tested[key]) return false;
      const price = priceOf(key, atStart);
      if (chips - price < KEPT_CHIPS) return false;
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
      const crowd = lines(CROWD).map(values => ({ held: safeYears(values, rate) >= years }));
      const top = best(truth, spec.rent);
      const { room, pore } = limits(truth);
      const safe = safeYears(truth, rate);
      const held = safe >= years;
      const net = netVolume(rate, spec.rent, years);
      const shareOf = volume => (top.net > 0 ? Math.max(0, volume) / top.net : 0);
      const share = held ? shareOf(net) : 0;
      const staked = stakeOf(stake, chips);
      const change = changeOf(held, share, staked, chips);
      chips += change;
      phase = 'result';
      const result = {
        truth: Object.assign({}, truth),
        rate, years, stake, staked, held,
        endYear: held ? years : safe,
        total: rate * (held ? years : safe) * YEAR_DAYS,
        net, share,
        best: top,
        room, pore, change, chips,
        fields: crowd,
        chance: crowd.filter(item => item.held).length / crowd.length,
      };
      history.push(Object.assign({ id: spec.id, name: spec.name, rent: spec.rent, rateMax: rateTop(spec) }, result));
      return result;
    };

    // The careful bet with the clues of the player. It is the only long calculation, and the page needs it only after
    // the years have passed. So it is not a part of bet().
    const wise = () => {
      if (phase !== 'result') return null;
      const { spec, truth } = rounds[index];
      const { rate, years, chance } = carefulOf(lines(POSSIBLE), spec.rent);
      const held = safeYears(truth, rate) >= years * (1 - 1e-9);
      return { rate, years, chance, share: held ? Math.max(0, netVolume(rate, spec.rent, years)) / best(truth, spec.rent).net : 0 };
    };

    const next = () => {
      if (phase !== 'result') return false;
      if (index === rounds.length - 1) phase = 'end';
      else { index += 1; atStart = chips; phase = 'bet'; }
      return true;
    };

    return { view, lines, test, bet, wise, next };
  };

  return {
    FIELDS, KEYS, LABELS, STAKES, START_CHIPS, KEPT_CHIPS, PAYOUT, YEARS_MIN, YEARS_MAX, YEAR_DAYS, Z80, CROWD,
    limits, safeRate, safeYears, rise, best, careful: carefulOf, posterior, priceOf, stakeOf, changeOf, dailySeed, create,
  };
}));
