// storage-game-engine.js — the sites, the rules and the state of the game "Run the
// storage site". No drawing and no DOM. The physics is ve2d-model.js: load it first.
// The contract is docs/superpowers/specs/2026-12-31-storage-game-design.md.
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = factory(node ? require('./ve2d-model.js') : root.VE2D);
  if (node) module.exports = api;
  root.StorageGame = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (VE2D) {
  const { YEAR, BAR, MT, LX, LY } = VE2D;
  const DAY = 86400;
  const MONTH = YEAR / 12;
  // The well limit, in bar over the water pressure for each metre of depth. The rule
  // 40 CFR 146.88(a) holds the pressure below 90 % of the fracture pressure. The fracture
  // pressure increases 0.16 bar for each metre. The water pressure increases 0.105 bar.
  const WELL_BAR_PER_M = 0.9 * 0.16 - 0.105;
  const CONTACT_COLUMN = 0.5;
  // A warning comes at this part of a limit, and at this distance (m) from a hazard. A
  // fault warns early, because its pressure continues to rise after the wells stop.
  const WARN = { well: 0.85, fault: 0.7, near: 750 };
  const SHUT_YEARS = 1;
  // The VE model uses these two limits to end the pressure solve.
  const RELAXED_RATE = 0.05 * BAR / YEAR;
  const MAX_RELAX_TIME = 50 * YEAR;

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const deepFreeze = object => {
    Object.values(object).forEach(value => { if (value && typeof value === 'object') deepFreeze(value); });
    return Object.freeze(object);
  };

  // ------------------------------------------------------------------ sites

  // Each site has one point to teach. The rock values are the result of play tests.
  const ROCK = { grid: 'standard', boundary: 'open', porosity: 0.25, ct: 1, thicknessVar: 40, roughness: 8, faults: [] };
  const inside = margin => [margin, margin, LX - margin, LY - margin];
  // The permeability field of a site: the spread on the faces and the spread at a well.
  const perm = seed => ({ spread: 0.35, near: 0.2, seed });

  const SITES = deepFreeze([
    {
      id: 'dome', name: 'The dome',
      hook: 'CO₂ is lighter than salt water, so it runs uphill. Think about where it goes after it leaves the well.',
      task: 'Store 20 Mt in 25 years with 1 or 2 wells.',
      lesson: 'The CO₂ ran uphill and collected under the dome. A dome holds a light fluid like an upside-down bowl.',
      target: 20, years: 25, waitYears: 300, maxWells: 2, relief: false, startRate: 1, maxRate: 3, maxWater: 0,
      extra: { kind: 'amount', value: 55, text: 'Store 55 Mt or more.' },
      licence: inside(500), oldWells: [], faultLimits: [],
      perm: perm(11),
      scenario: { ...ROCK, depth: 1300, permMd: 80, thickness: 120, thicknessVar: 30, porosity: 0.3, dipDeg: 0.5, dipAz: 90, domes: 1, domeRelief: 120, dome: { x: 10, y: 6, along: 4, across: 2.8, angle: 10 }, seed: 21 }
    },
    {
      id: 'tight', name: 'Tight rock',
      hook: 'This rock lets fluid through only slowly. Wells that stand close together add their pressure.',
      task: 'Store 28 Mt in 25 years with up to 4 wells.',
      lesson: 'Wells far apart keep the pressure low. Some slow wells can store more CO₂ than one fast well.',
      target: 28, years: 25, waitYears: 300, maxWells: 4, relief: false, startRate: 0.3, maxRate: 1.1, maxWater: 0,
      extra: { kind: 'amount', value: 38, text: 'Store 38 Mt or more.' },
      licence: inside(500), oldWells: [], faultLimits: [],
      perm: perm(12),
      scenario: { ...ROCK, depth: 1900, permMd: 22, thickness: 120, porosity: 0.27, dipDeg: 0, dipAz: 90, domes: 2, domeRelief: 90, dome: { x: 7, y: 6, along: 3, across: 2.4, angle: 70 }, seed: 819 }
    },
    {
      id: 'fault', name: 'The fault',
      hook: 'A long fault cuts the rock next to the dome. Watch the pressure on the fault, not only the CO₂.',
      task: 'Store 25 Mt in 25 years with up to 3 wells. The fault must stay dry and must not slip.',
      lesson: 'The pressure reached the fault, but the CO₂ stayed away from it. Distance protects a fault.',
      target: 25, years: 25, waitYears: 300, maxWells: 3, relief: false, startRate: 0.3, maxRate: 1.5, maxWater: 0,
      extra: { kind: 'amount', value: 30, text: 'Store 30 Mt or more.' },
      licence: inside(500), oldWells: [], faultLimits: [10],
      perm: perm(13),
      scenario: { ...ROCK, depth: 2000, permMd: 40, thickness: 90, porosity: 0.27, dipDeg: 0.1, dipAz: 90, domes: 1, domeRelief: 100, dome: { x: 10.5, y: 6, along: 3.2, across: 2.6, angle: 80 }, seed: 7,
        faults: [{ x: 5.5, y: 6, strike: 6, length: 18, throw: 45, trans: 0.1, sealCap: 200, kf: 0 }] }
    },
    {
      id: 'slope', name: 'The slope',
      hook: 'There is no dome here, only a slope and a rough roof. The CO₂ still moves after you close the wells.',
      task: 'Store 20 Mt in 20 years with up to 3 wells. Keep the CO₂ away from the old wells and the licence line for 500 years.',
      lesson: 'The CO₂ crept up the slope for centuries. The rock and the salt water trapped most of it on the way.',
      target: 20, years: 20, waitYears: 500, maxWells: 3, relief: false, startRate: 0.3, maxRate: 1.5, maxWater: 0,
      extra: { kind: 'still', value: 0.85, text: 'At the end, 85 % of the CO₂ no longer moves.' },
      licence: [1500, 500, LX - 500, LY - 500], oldWells: [{ x: 6625, y: 3625 }, { x: 5875, y: 6125 }, { x: 6875, y: 8375 }], faultLimits: [],
      perm: perm(14),
      scenario: { ...ROCK, depth: 2000, permMd: 60, thickness: 90, porosity: 0.25, thicknessVar: 30, sgr: 0.4, dipDeg: 1.5, dipAz: 90, domes: 0, seed: 311 }
    },
    {
      id: 'box', name: 'The closed box',
      hook: 'The edges of this rock are closed, so no water can leave. Think about where the room for CO₂ comes from.',
      task: 'Store 20 Mt in 25 years with up to 3 wells and 1 relief well. A relief well takes salt water out.',
      lesson: 'A closed rock has little room for new fluid. A relief well takes water out, so the pressure stays low.',
      target: 20, years: 25, waitYears: 300, maxWells: 3, relief: true, startRate: 0.3, maxRate: 2, maxWater: 2,
      extra: { kind: 'amount', value: 25, text: 'Store 25 Mt or more.' },
      licence: null, oldWells: [], faultLimits: [],
      perm: perm(15),
      scenario: { ...ROCK, boundary: 'closed', depth: 1600, permMd: 110, thickness: 40, dipDeg: 0.3, dipAz: 90, domes: 1, domeRelief: 80, dome: { x: 8, y: 6, along: 3, across: 2.4, angle: 30 }, seed: 99 }
    }
  ]);

  // ------------------------------------------------------------------ static data of a site

  // The permeability changes from place to place. A site has the same rock in each game.
  // The factor is exp(s·G - s²/2), so its mean is 1. G has unit variance: it is a sum of
  // cosines with random directions and with wavelengths from 4 km to 1 km. The shortest one
  // is 4 cells long, so two cells that touch have almost the same rock.
  const PERM_MODES = 24;
  const permeabilityFactor = ({ seed }) => {
    const rng = VE2D.mulberry32(seed);
    const modes = Array.from({ length: PERM_MODES }, (_, m) => {
      const k = 2 * Math.PI / (4000 * (1000 / 4000) ** ((m + rng()) / PERM_MODES));
      const angle = 2 * Math.PI * rng();
      return [k * Math.cos(angle), k * Math.sin(angle), 2 * Math.PI * rng()];
    });
    const amplitude = Math.sqrt(2 / PERM_MODES);
    return (x, y, spread) => {
      let sum = 0;
      for (const [kx, ky, phase] of modes) sum += Math.cos(kx * x + ky * y + phase);
      return Math.exp(spread * amplitude * sum - spread * spread / 2);
    };
  };

  // The segment has a part inside the box (Liang-Barsky).
  const crosses = ([x0, y0, x1, y1], left, bottom, right, top) => {
    let enter = 0;
    let leave = 1;
    for (const [d, q] of [[x0 - x1, x0 - left], [x1 - x0, right - x0], [y0 - y1, y0 - bottom], [y1 - y0, top - y0]]) {
      if (d === 0) { if (q < 0) return false; continue; }
      const at = q / d;
      if (d < 0) enter = Math.max(enter, at);
      else leave = Math.min(leave, at);
    }
    return leave > enter;
  };

  const sample = (field, x0, y0, x1, y1, nx, ny) => {
    const values = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) values[j * nx + i] = field(x0 + (x1 - x0) * i / (nx - 1), y0 + (y1 - y0) * j / (ny - 1));
    }
    return { nx, ny, values };
  };

  const cellAt = (model, x, y) => {
    if (!(x >= 0 && x <= model.Lx && y >= 0 && y <= model.Ly)) return -1;
    return Math.min(model.ny - 1, Math.floor(y / model.dy)) * model.nx + Math.min(model.nx - 1, Math.floor(x / model.dx));
  };
  const centreOf = (model, cell) => [model.xc[cell % model.nx], model.yc[Math.floor(cell / model.nx)]];

  // A hazard: its cells, and for each cell the distance to the nearest of them.
  const hazardOf = (model, kind, index, cells) => {
    const points = cells.map(cell => centreOf(model, cell));
    const distance = Float32Array.from({ length: model.n }, (_, cell) => {
      const [x, y] = centreOf(model, cell);
      let best = Infinity;
      for (const [hx, hy] of points) best = Math.min(best, (x - hx) * (x - hx) + (y - hy) * (y - hy));
      return Math.sqrt(best);
    });
    return { kind, index, cells: Int32Array.from(cells), distance };
  };

  const prepared = new WeakMap();
  const prepare = site => {
    if (prepared.has(site)) return prepared.get(site);
    const model = VE2D.buildModel(site.scenario);
    const depthAt = VE2D.depthField(model.scenario);
    const thicknessAt = VE2D.thicknessField(model.scenario);
    const all = Array.from({ length: model.n }, (_, cell) => cell);

    // Each face gets the factor of its midpoint. The near-well term gets the factor of its cell.
    const factor = permeabilityFactor(site.perm);
    const { spread, near = spread } = site.perm;
    const { nx, ny, dx, dy, xc, yc, tx, ty } = model;
    for (let j = 0; j < ny; j++) for (let f = 0; f <= nx; f++) tx[j * (nx + 1) + f] *= factor(f * dx, yc[j], spread);
    for (let f = 0; f <= ny; f++) for (let i = 0; i < nx; i++) ty[f * nx + i] *= factor(xc[i], f * dy, spread);
    const wellFactor = Float64Array.from(all, cell => factor(...centreOf(model, cell), near));

    const hazards = [];
    model.faultLines.forEach((line, index) => {
      hazards.push(hazardOf(model, 'fault', index, all.filter(cell => {
        const i = cell % model.nx;
        const j = Math.floor(cell / model.nx);
        return crosses(line, i * model.dx, j * model.dy, (i + 1) * model.dx, (j + 1) * model.dy);
      })));
    });
    site.oldWells.forEach(({ x, y }, index) => hazards.push(hazardOf(model, 'old-well', index, [cellAt(model, x, y)])));
    // blocked: 2 is a fault or an old well, 1 is on or outside the licence line.
    const blocked = new Uint8Array(model.n);
    if (site.licence) {
      const [x0, y0, x1, y1] = site.licence;
      const outside = all.filter(cell => {
        const [x, y] = centreOf(model, cell);
        return x - model.dx / 2 < x0 - 1 || x + model.dx / 2 > x1 + 1 || y - model.dy / 2 < y0 - 1 || y + model.dy / 2 > y1 + 1;
      });
      hazards.push(hazardOf(model, 'licence', 0, outside));
      for (const cell of outside) blocked[cell] = 1;
    }
    for (const hazard of hazards) if (hazard.kind !== 'licence') for (const cell of hazard.cells) blocked[cell] = 2;

    const wellLimitBar = WELL_BAR_PER_M * depthAt(LX / 2, LY / 2);
    const geometry = {
      id: site.id, lx: LX, ly: LY, nx: model.nx, ny: model.ny, dx: model.dx, dy: model.dy,
      top: sample(depthAt, 0, 0, LX, LY, 241, 145),
      thick: sample(thicknessAt, 0, 0, LX, LY, 241, 145),
      around: { x0: -10000, y0: -8000, x1: 30000, y1: 20000, ...sample(depthAt, -10000, -8000, 30000, 20000, 81, 57) },
      faults: model.faultLines.map((line, index) => ({ line: line.slice(), throw: model.scenario.faults[index].throw, limitBar: site.faultLimits[index] })),
      licence: site.licence ? site.licence.slice() : null,
      oldWells: site.oldWells.map(({ x, y }) => ({ x, y })),
      closed: !model.p.open,
      wellLimitBar,
      warn: { ...WARN },
      site
    };
    const data = { model, geometry, hazards, blocked, wellLimitBar, wellFactor };
    prepared.set(site, data);
    return data;
  };

  // Steps of the wait in years: from half a year, each 10 % longer, up to 1/36 of the wait.
  const waitPlan = years => {
    const steps = [];
    let sum = 0;
    for (let dt = 0.5; sum < years - 1e-9; dt = Math.min(years / 36, dt * 1.1)) {
      const step = Math.min(dt, years - sum);
      steps.push(step);
      sum += step;
    }
    return steps;
  };

  // ------------------------------------------------------------------ a game

  const create = siteId => {
    // A test or a tuning script can also give a changed copy of a site.
    const site = typeof siteId === 'object' ? siteId : SITES.find(entry => entry.id === siteId);
    if (!site) throw new Error(`unknown site: ${siteId}`);
    const data = prepare(site);
    const { geometry, hazards, blocked, wellLimitBar, wellFactor } = data;
    const model = { ...data.model, wells: [] };
    const { n, p } = model;
    const state = VE2D.createState(model);
    const plan = waitPlan(site.waitYears);

    // Everything that rewind must bring back, apart from the VE state.
    let game = {
      phase: 'plan', month: 0, changeT: 0, nextP: 0, waitStart: 0, waitStep: 0,
      trips: 0, targetHit: false, nextId: 1, wells: [], flags: [],
      marks: { target: null, calm: null, extra: null }
    };
    let events = [];
    let snapshots = [];

    const time = () => state.t === game.month * MONTH ? game.month / 12 : state.t / YEAR;
    const running = () => game.phase === 'plan' || game.phase === 'inject';
    const wellOf = id => game.wells.find(well => well.id === id);
    const hasRun = well => well.total > 0;
    // m³/s that the pressure sees: positive for CO2, negative for salt water.
    const volumeRate = well => well.kind === 'water' ? -well.rate * MT / YEAR / p.rhoW : well.rate * MT / YEAR / p.rhoG;
    // The cell pressure plus the near-well term of Peaceman. After the first month the rock
    // near a well holds only the fluid of the well. So the term uses the mobility of that
    // fluid in the full thickness. The cell factor changes the permeability near the well.
    const nearTerm = Math.log(0.198 * model.dx / 0.1) / (2 * Math.PI * p.k);
    const wellBar = well => {
      const mobility = well.kind === 'water' ? 1 / p.muW : p.krg / p.muG;
      const nearWell = volumeRate(well) * nearTerm / (wellFactor[well.cell] * mobility * model.Hc[well.cell]);
      return (state.p[well.cell] + nearWell) / BAR;
    };
    // CO2 that leaves the block through an open side stays under ground. It counts as moving.
    const stored = () => (state.injected - state.leaked) / MT;
    const where = () => {
      const inventory = VE2D.inventory(model, state);
      return {
        dome: inventory.structural / MT, pores: inventory.residual / MT,
        dissolved: inventory.dissolved / MT, moving: (inventory.free + inventory.exited) / MT
      };
    };

    // ---------------------------------------------------------------- actions

    const fail = reason => ({ ok: false, reason });
    const placeError = (x, y, own) => {
      const cell = cellAt(model, x, y);
      if (cell < 0 || blocked[cell] === 1) return 'outside';
      if (blocked[cell]) return 'on-hazard';
      if (game.wells.some(well => well !== own && well.cell === cell)) return 'on-well';
      return null;
    };
    const setPlace = (well, x, y) => {
      well.cell = cellAt(model, x, y);
      [well.x, well.y] = centreOf(model, well.cell);
    };

    const addWell = ({ x, y, kind = 'co2' }) => {
      events = [];
      if (!running()) return fail('phase');
      const max = kind === 'co2' ? site.maxWells : kind === 'water' && site.relief ? 1 : 0;
      if (game.wells.filter(well => well.kind === kind).length >= max) return fail('too-many');
      const reason = placeError(x, y, null);
      if (reason) return fail(reason);
      const name = kind === 'water' ? 'W' : [...'ABCD'].find(letter => !game.wells.some(well => well.name === letter));
      const asked = game.phase === 'plan' ? (kind === 'water' ? Math.min(site.startRate, site.maxWater) : site.startRate) : 0;
      const well = { id: game.nextId++, name, kind, cell: 0, x: 0, y: 0, asked, rate: 0, closedUntil: null, total: 0 };
      setPlace(well, x, y);
      game.wells.push(well);
      return { ok: true, id: well.id };
    };

    const movable = id => {
      const well = wellOf(id);
      return well && running() && !hasRun(well) ? well : null;
    };

    const moveWell = (id, { x, y }) => {
      events = [];
      const well = movable(id);
      if (!well) return fail('fixed');
      const reason = placeError(x, y, well);
      if (reason) return fail(reason);
      setPlace(well, x, y);
      return { ok: true, id };
    };

    const removeWell = id => {
      events = [];
      const well = movable(id);
      if (!well) return fail('fixed');
      game.wells.splice(game.wells.indexOf(well), 1);
      return { ok: true, id };
    };

    const setRate = (id, mtPerYear) => {
      events = [];
      const well = wellOf(id);
      if (!running() || !well) return fail('phase');
      if (well.closedUntil !== null) return fail('closed');
      if (!Number.isFinite(mtPerYear)) return fail('rate');
      well.asked = clamp(Math.round(mtPerYear * 100) / 100, 0, well.kind === 'water' ? site.maxWater : site.maxRate);
      return { ok: true, id };
    };

    const closeAll = () => {
      game.phase = 'wait';
      game.waitStart = state.t;
      game.waitStep = 0;
      for (const well of game.wells) {
        well.asked = well.rate = 0;
        if (well.closedUntil !== Infinity) well.closedUntil = null;
      }
      model.wells = [];
      game.changeT = game.nextP = state.t;
      events.push({ type: 'closed' });
    };

    const start = () => {
      events = [];
      if (game.phase !== 'plan') return fail('phase');
      if (!game.wells.some(well => well.kind === 'co2')) return fail('no-well');
      snapshots = [snapshot()];
      game.phase = 'inject';
      return { ok: true };
    };

    const stop = () => {
      events = [];
      if (game.phase !== 'inject') return fail('phase');
      if (stored() < site.target - 1e-6) return fail('target');
      closeAll();
      return { ok: true };
    };

    // ---------------------------------------------------------------- physics

    const advanceTo = end => {
      while (state.t < end - 1) {
        if (state.pressureActive && state.t >= game.nextP - 1) {
          // A solve does not go past the end of the present step. Thus the gauges and the
          // warnings do not show the pressure of later months.
          const interval = Math.min(clamp(0.25 * (state.t - game.changeT), 2 * DAY, 0.5 * YEAR), Math.max(2 * DAY, end - state.t));
          const change = VE2D.solvePressure(model, state, interval, false);
          game.nextP = state.t + interval;
          if (game.phase === 'wait' && (change / interval < RELAXED_RATE || state.t - game.changeT > MAX_RELAX_TIME)) {
            state.pressureActive = false;
            state.ux.fill(0);
            state.uy.fill(0);
          }
        }
        let dtMax = end - state.t;
        if (state.pressureActive) dtMax = Math.min(dtMax, game.nextP - state.t);
        VE2D.stepTransport(model, state, dtMax);
      }
      state.t = end;
    };

    // ---------------------------------------------------------------- rules

    const mobile = () => {
      const cells = [];
      for (let c = 0; c < n; c++) if (state.h[c] > CONTACT_COLUMN) cells.push(c);
      return cells;
    };
    const distanceTo = (hazard, cells) => {
      let best = Infinity;
      for (const c of cells) best = Math.min(best, hazard.distance[c]);
      return Number.isFinite(best) ? best : null;
    };
    const faultBar = index => {
      let max = 0;
      for (const c of hazards[index].cells) max = Math.max(max, state.p[c]);
      return max / BAR;
    };

    const lose = (cause, index) => {
      game.phase = 'failed';
      game.marks = { target: false, calm: false, extra: false };
      events.push({ type: 'lost', cause, index });
    };

    // An event comes once, and again only after the value went back.
    const once = (key, on, event) => {
      const at = game.flags.indexOf(key);
      if (on && at < 0) {
        game.flags.push(key);
        events.push(event());
      } else if (!on && at >= 0) game.flags.splice(at, 1);
    };

    // Contact and fault pressure lose the game. Then the warnings.
    const checkSite = () => {
      const cells = mobile();
      for (const hazard of hazards) {
        if (distanceTo(hazard, cells) === 0) {
          lose(hazard.kind === 'fault' ? 'fault-co2' : hazard.kind, hazard.index);
          return false;
        }
      }
      for (let index = 0; index < site.faultLimits.length; index++) {
        const bar = faultBar(index);
        const ratio = bar / site.faultLimits[index];
        if (ratio >= 1) {
          lose('fault-pressure', index);
          return false;
        }
        once(`fault:${index}`, ratio >= WARN.fault, () => ({ type: 'warn-fault', index, bar, ratio }));
      }
      for (const hazard of hazards) {
        const distance = distanceTo(hazard, cells);
        once(`near:${hazard.kind}:${hazard.index}`, distance !== null && distance < WARN.near,
          () => ({ type: 'near', kind: hazard.kind, index: hazard.index, distance }));
      }
      return true;
    };

    const extraDone = () => {
      const { kind, value } = site.extra;
      if (kind === 'wells') return game.wells.filter(well => well.kind === 'co2' && hasRun(well)).length <= value;
      if (kind === 'amount') return stored() >= value - 1e-6;
      return 1 - where().moving / stored() >= value;
    };

    const stepMonth = () => {
      for (const well of game.wells) well.rate = well.closedUntil === null ? well.asked : 0;
      const flowing = game.wells.filter(well => well.rate > 0).map(well => well.kind === 'water'
        ? { cell: well.cell, rate: 0, water: -volumeRate(well) }
        : { cell: well.cell, rate: well.rate * MT / YEAR, water: 0 });
      // A changed rate starts the pressure interval small again.
      const same = flowing.length === model.wells.length && flowing.every((well, k) =>
        well.cell === model.wells[k].cell && well.rate === model.wells[k].rate && well.water === model.wells[k].water);
      if (!same) {
        model.wells = flowing;
        game.changeT = game.nextP = state.t;
      }
      game.month++;
      advanceTo(game.month * MONTH);
      for (const well of game.wells) well.total += well.rate / 12;
      if (!checkSite()) return;

      const now = game.month / 12;
      for (const well of game.wells) {
        if (well.closedUntil !== null && well.closedUntil <= now + 1e-9) {
          well.closedUntil = null;
          events.push({ type: 'reopen', well: well.id, name: well.name });
        }
        if (well.kind === 'water') {
          if (well.closedUntil === null && state.h[well.cell] > CONTACT_COLUMN) {
            well.closedUntil = Infinity;
            well.asked = well.rate = 0;
            events.push({ type: 'relief-closed', well: well.id, name: well.name });
          }
          continue;
        }
        if (!(well.rate > 0)) continue;
        const bar = wellBar(well);
        const ratio = bar / wellLimitBar;
        if (ratio >= 1) {
          game.trips++;
          game.marks.calm = false;
          well.closedUntil = now + SHUT_YEARS;
          well.asked = well.rate = 0;
          events.push({ type: 'trip', well: well.id, name: well.name, bar });
        }
        once(`well:${well.id}`, ratio >= WARN.well && ratio < 1, () => ({ type: 'warn-well', well: well.id, name: well.name, bar, ratio }));
      }
      if (!game.targetHit && stored() >= site.target - 1e-6) {
        game.targetHit = true;
        events.push({ type: 'target', stored: stored() });
      }
      if (site.extra.kind === 'wells' && !extraDone()) game.marks.extra = false;
      if (game.month >= site.years * 12) {
        if (stored() >= site.target - 1e-6) closeAll();
        else lose('time');
      }
      if (game.month % 12 === 0 && game.phase !== 'failed') snapshots.push(snapshot());
    };

    const stepWait = () => {
      let years = 0;
      for (let k = 0; k <= game.waitStep; k++) years += plan[k];
      advanceTo(game.waitStart + years * YEAR);
      game.waitStep++;
      if (!checkSite()) return;
      if (game.waitStep === plan.length) {
        game.phase = 'done';
        const target = stored() >= site.target - 1e-6;
        game.marks = { target, calm: game.trips === 0, extra: target && extraDone() };
        events.push({ type: 'end' });
      }
      snapshots.push(snapshot());
    };

    // ---------------------------------------------------------------- frames and rewind

    const snapshot = () => ({
      time: time(),
      game: structuredClone(game),
      wells: model.wells.map(well => ({ ...well })),
      ve: {
        t: state.t, steps: state.steps, injected: state.injected, exited: state.exited,
        leaked: state.leaked, dissolved: state.dissolved, pressureActive: state.pressureActive,
        arrays: [state.s, state.h, state.hMax, state.md, state.p, state.ux, state.uy].map(array => array.slice()),
        // The start values of the pressure solver.
        prev: state.cg ? state.cg.prev.slice() : null,
        prevInterval: state.cg ? state.cg.prevInterval : 0
      }
    });

    const restore = saved => {
      game = structuredClone(saved.game);
      model.wells = saved.wells.map(well => ({ ...well }));
      const { arrays, prev, prevInterval, ...numbers } = saved.ve;
      Object.assign(state, numbers);
      [state.s, state.h, state.hMax, state.md, state.p, state.ux, state.uy].forEach((array, k) => array.set(arrays[k]));
      if (state.cg) {
        if (prev) state.cg.prev.set(prev);
        state.cg.prevInterval = prevInterval;
      }
    };

    const frame = () => {
      const trail = new Float32Array(n);
      const pressure = new Float32Array(n);
      for (let c = 0; c < n; c++) {
        trail[c] = state.hMax[c] - state.h[c];
        pressure[c] = state.p[c] / BAR;
      }
      const cells = mobile();
      let nearest = null;
      for (const hazard of hazards) {
        const distance = distanceTo(hazard, cells);
        if (distance !== null && (!nearest || distance < nearest.distance)) nearest = { kind: hazard.kind, index: hazard.index, distance };
      }
      return {
        phase: game.phase,
        time: time(),
        h: Float32Array.from(state.h),
        trail,
        p: pressure,
        wells: game.wells.map(well => {
          const bar = wellBar(well);
          return {
            id: well.id, name: well.name, kind: well.kind, x: well.x, y: well.y, rate: well.rate, asked: well.asked,
            perm: wellFactor[well.cell],
            bar, ratio: Math.max(0, bar / wellLimitBar), closedUntil: well.closedUntil, total: well.total,
            canMove: running() && !hasRun(well)
          };
        }),
        faults: site.faultLimits.map((limit, index) => {
          const bar = faultBar(index);
          return { bar, ratio: bar / limit, distance: distanceTo(hazards[index], cells) };
        }),
        nearest,
        stored: stored(),
        where: where(),
        marks: { ...game.marks },
        events: events.map(event => ({ ...event }))
      };
    };

    const step = () => {
      events = [];
      if (game.phase === 'inject') stepMonth();
      else if (game.phase === 'wait') stepWait();
      return frame();
    };

    const rewind = year => {
      events = [];
      if (snapshots.length) {
        let at = snapshots.length - 1;
        while (at > 0 && snapshots[at].time > year + 1e-6) at--;
        restore(snapshots[at]);
        snapshots.length = at + 1;
      }
      return frame();
    };

    return { geometry, addWell, moveWell, removeWell, setRate, start, step, stop, rewind, frame };
  };

  return { SITES, create };
});
