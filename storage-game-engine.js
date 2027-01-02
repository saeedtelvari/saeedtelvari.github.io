// storage-game-engine.js — the sites, the rules and the state of the game "Run the
// storage site". No drawing and no DOM. The physics is storage-game-solver.js. Load
// ve2d-model.js and storage-game-solver.js first.
// The contract is docs/superpowers/specs/2026-12-31-storage-game-design.md.
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = factory(node ? require('./ve2d-model.js') : root.VE2D, node ? require('./storage-game-solver.js') : root.StorageGameSolver);
  if (node) module.exports = api;
  root.StorageGame = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (VE2D, Solver) {
  const { YEAR, BAR, MT, LX, LY } = VE2D;
  const MONTH = YEAR / 12;
  // The water pressure increases this much, in bar, for each metre of depth.
  const WATER_BAR_PER_M = 0.105;
  // The well limit, in bar over the water pressure for each metre of depth. The rule
  // 40 CFR 146.88(a) holds the pressure below 90 % of the fracture pressure. The fracture
  // pressure increases 0.16 bar for each metre.
  const WELL_BAR_PER_M = 0.9 * 0.16 - WATER_BAR_PER_M;
  // The game is lost when wells close themselves this many times. One time is one month in
  // which one or more CO₂ wells close.
  const MAX_CLOSINGS = 3;
  // A relief well cannot pull the pressure at its bottom below this part of the water
  // pressure there. A pump needs pressure at its inlet: with less, gas leaves the salt water
  // and the pump loses its action. A hole with a very low pressure can also break down.
  const FLOOR_SHARE = 0.5;
  const CONTACT_COLUMN = 0.5;
  // A warning comes at this part of a limit, and at this distance (m) from a hazard. A
  // fault warns early, because its pressure continues to rise after the wells stop.
  const WARN = { well: 0.85, fault: 0.7, near: 750 };
  const SHUT_YEARS = 1;
  // Two wells keep this distance (m). A well keeps the second one from a fault or an old well.
  const WELL_SPACE = 250;
  const HAZARD_SPACE = 125;
  // The pressure has one time step in each month. After a change of a rate it changes fast:
  // the first month then has 4 steps, and the other months of the first year have 2. With
  // these steps the gauge of a well stays within 3 % of a fine radial solution.
  const pressureSteps = months => (months === 0 ? 4 : months < 12 ? 2 : 1);
  // After the wells close, the pressure at a fault can still rise. For this many years the
  // wait takes monthly pressure steps. Later each step of the wait takes one.
  const MONTHLY_WAIT_YEARS = 2;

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
      task: 'Store 24 Mt in 25 years with 1 or 2 wells.',
      lesson: 'CO₂ runs uphill. A dome holds a light fluid like an upside-down bowl.',
      target: 24, years: 25, waitYears: 300, maxWells: 2, relief: false, startRate: 1, maxRate: 3, maxWater: 0,
      extra: { kind: 'amount', value: 55, text: 'Store 55 Mt or more.' },
      licence: inside(500), oldWells: [], faultLimits: [],
      perm: perm(11),
      scenario: { ...ROCK, depth: 1300, permMd: 100, thickness: 120, thicknessVar: 30, porosity: 0.3, dipDeg: 0.5, dipAz: 90, domes: 1, domeRelief: 120, dome: { x: 10, y: 6, along: 4, across: 2.8, angle: 10 }, seed: 21 }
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
      task: 'Store 25 Mt in 25 years with up to 3 wells. CO₂ must not reach the fault, and the fault must not slip.',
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
      extra: { kind: 'amount', value: 24, text: 'Store 24 Mt or more.' },
      licence: [1500, 500, LX - 500, LY - 500], oldWells: [{ x: 6625, y: 3625 }, { x: 5875, y: 6125 }, { x: 6875, y: 8375 }], faultLimits: [],
      perm: perm(14),
      scenario: { ...ROCK, depth: 2000, permMd: 60, thickness: 90, porosity: 0.25, thicknessVar: 30, sgr: 0.4, dipDeg: 1.5, dipAz: 90, domes: 0, seed: 313 }
    },
    {
      id: 'box', name: 'The closed box',
      hook: 'The edges of this rock are closed, so no salt water can leave. Think about where the room for CO₂ comes from.',
      task: 'Store 20 Mt in 25 years with up to 3 wells and 1 relief well. A relief well takes salt water out. The relief well starts slowly. Raise its rate to make more room.',
      lesson: 'A closed rock has little room for new fluid. A relief well takes salt water out, so the pressure stays low.',
      target: 20, years: 25, waitYears: 300, maxWells: 3, relief: true, startRate: 0.3, maxRate: 2, maxWater: 2,
      extra: { kind: 'amount', value: 25, text: 'Store 25 Mt or more.' },
      licence: null, oldWells: [], faultLimits: [],
      perm: perm(15),
      scenario: { ...ROCK, boundary: 'closed', depth: 1600, permMd: 180, thickness: 40, dipDeg: 0.3, dipAz: 90, domes: 1, domeRelief: 80, dome: { x: 8, y: 6, along: 3, across: 2.4, angle: 30 }, seed: 99 }
    }
  ]);

  // ------------------------------------------------------------------ static data of a site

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
  const segmentDistance = ([x0, y0, x1, y1], x, y) => {
    const u = x1 - x0, v = y1 - y0;
    const t = clamp(((x - x0) * u + (y - y0) * v) / (u * u + v * v), 0, 1);
    const dx = x - x0 - t * u, dy = y - y0 - t * v;
    return Math.sqrt(dx * dx + dy * dy);
  };

  const sample = (field, x0, y0, x1, y1, nx, ny) => {
    const values = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) values[j * nx + i] = field(x0 + (x1 - x0) * i / (nx - 1), y0 + (y1 - y0) * j / (ny - 1));
    }
    return { nx, ny, values };
  };

  const cellAt = (model, x, y) => {
    if (!(x >= 0 && x <= model.lx && y >= 0 && y <= model.ly)) return -1;
    return Math.min(model.ny - 1, Math.floor(y / model.dy)) * model.nx + Math.min(model.nx - 1, Math.floor(x / model.dx));
  };
  const centreOf = (model, cell) => [model.xc[cell % model.nx], model.yc[Math.floor(cell / model.nx)]];

  // A hazard: its cells, and for each cell the distance from its centre to the hazard. The
  // distance of a cell of the hazard is 0.
  const hazardOf = (model, kind, index, inside, away) => {
    const { nx, ny, n, xc, yc } = model;
    const cells = [];
    const distance = new Float32Array(n);
    for (let j = 0, cell = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++, cell++) {
        if (inside(xc[i], yc[j])) cells.push(cell);
        else distance[cell] = away(xc[i], yc[j]);
      }
    }
    return { kind, index, cells: Int32Array.from(cells), distance };
  };

  const prepared = new WeakMap();
  const prepare = site => {
    if (prepared.has(site)) return prepared.get(site);
    const model = Solver.build(site.scenario, site.perm);
    const { n, dx, dy, depthAt, thickAt } = model;
    const halfX = dx / 2 + 1e-6, halfY = dy / 2 + 1e-6;

    const hazards = [];
    model.faultLines.forEach((line, index) => {
      hazards.push(hazardOf(model, 'fault', index, (x, y) => crosses(line, x - dx / 2, y - dy / 2, x + dx / 2, y + dy / 2), (x, y) => segmentDistance(line, x, y)));
    });
    // The cell of an old well: the cells that the well touches.
    site.oldWells.forEach((well, index) => hazards.push(hazardOf(model, 'old-well', index,
      (x, y) => Math.abs(x - well.x) <= halfX && Math.abs(y - well.y) <= halfY,
      (x, y) => Math.sqrt((x - well.x) * (x - well.x) + (y - well.y) * (y - well.y)))));
    // The cells on or outside the licence line.
    if (site.licence) {
      const [x0, y0, x1, y1] = site.licence;
      hazards.push(hazardOf(model, 'licence', 0,
        (x, y) => x - dx / 2 < x0 - 1 || x + dx / 2 > x1 + 1 || y - dy / 2 < y0 - 1 || y + dy / 2 > y1 + 1,
        (x, y) => Math.min(x - x0, x1 - x, y - y0, y1 - y)));
    }
    // blocked: 2 is at a fault or an old well, 1 is on or outside the licence line.
    const blocked = new Uint8Array(n);
    for (const hazard of hazards) {
      if (hazard.kind === 'licence') for (const cell of hazard.cells) blocked[cell] = 1;
    }
    for (const hazard of hazards) {
      if (hazard.kind === 'licence') continue;
      for (let cell = 0; cell < n; cell++) if (hazard.distance[cell] < HAZARD_SPACE) blocked[cell] = 2;
    }

    // The mean of permeability times thickness at the places where a well can stand. The two
    // change slowly, so one cell of 16 is enough.
    let sum = 0, places = 0;
    for (let j = 2; j < model.ny; j += 4) {
      for (let i = 2, cell = j * model.nx + 2; i < model.nx; i += 4, cell += 4) {
        if (blocked[cell]) continue;
        sum += model.wellFactor(cell) * model.H[cell];
        places++;
      }
    }
    const meanFlow = sum / places;

    const wellLimitBar = WELL_BAR_PER_M * depthAt(LX / 2, LY / 2);
    const geometry = {
      id: site.id, lx: LX, ly: LY, nx: model.nx, ny: model.ny, dx: model.dx, dy: model.dy,
      top: sample(depthAt, 0, 0, LX, LY, 241, 145),
      thick: sample(thickAt, 0, 0, LX, LY, 241, 145),
      around: { x0: -10000, y0: -8000, x1: 30000, y1: 20000, ...sample(VE2D.depthField(site.scenario), -10000, -8000, 30000, 20000, 81, 57) },
      faults: model.faultLines.map((line, index) => ({ line: line.slice(), throw: site.scenario.faults[index].throw, limitBar: site.faultLimits[index] })),
      licence: site.licence ? site.licence.slice() : null,
      oldWells: site.oldWells.map(({ x, y }) => ({ x, y })),
      closed: !model.p.open,
      // The rules in numbers, so that the page has one source for its texts.
      shutYears: SHUT_YEARS,
      contactColumn: CONTACT_COLUMN,
      wellLimitBar,
      maxClosings: MAX_CLOSINGS,
      floorShare: FLOOR_SHARE,
      warn: { ...WARN },
      // The distances (m) that a well keeps from another well and from a fault or an old well.
      space: { well: WELL_SPACE, hazard: HAZARD_SPACE },
      site
    };
    const data = { model, geometry, hazards, blocked, wellLimitBar, meanFlow };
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

  const create = (siteId, options) => {
    // A test or a tuning script can also give a changed copy of a site.
    const site = typeof siteId === 'object' ? siteId : SITES.find(entry => entry.id === siteId);
    if (!site) throw new Error(`unknown site: ${siteId}`);
    const data = prepare(site);
    const { model, geometry, hazards, blocked, wellLimitBar, meanFlow } = data;
    const { n, p } = model;
    const sim = Solver.createSim(model, options);
    const plan = waitPlan(site.waitYears);

    // Everything that rewind must bring back, apart from the state of the solver.
    let game = {
      phase: 'plan', month: 0, waitStart: 0, waitStep: 0, flows: '', since: 0,
      trips: 0, closings: 0, closingMonth: 0, targetHit: false, nextId: 1, wells: [], flags: [],
      marks: { target: null, calm: null, extra: null }
    };
    let events = [];
    // The stored years, and the state at the closing of the wells.
    let years = [];
    let closing = null;

    const time = () => sim.t === game.month * MONTH ? game.month / 12 : sim.t / YEAR;
    const running = () => game.phase === 'plan' || game.phase === 'inject';
    const wellOf = id => game.wells.find(well => well.id === id);
    const hasRun = well => well.total > 0;
    // m³/s that the pressure sees for a rate in Mt each year: positive for CO2, negative for
    // salt water.
    const volumeOf = (kind, rate) => kind === 'water' ? -rate * MT / YEAR / p.rhoW : rate * MT / YEAR / p.rhoG;
    const wellBar = well => sim.wellPressure(well.cell, volumeOf(well.kind, well.rate), well.kind === 'water', well.perm) / BAR;
    // The lower limit at a relief well, in bar below the first pressure.
    const floorBar = cell => FLOOR_SHARE * WATER_BAR_PER_M * model.zt[cell];
    // What the solver takes from the wells that run. A relief well gives its asked rate and
    // its lower limit: the solver finds the rate that it can take.
    const flows = () => game.wells.filter(well => well.closedUntil === null && well.asked > 0).map(well => {
      const flow = { cell: well.cell, q: volumeOf(well.kind, well.asked) };
      return well.kind === 'water' ? { ...flow, floor: floorBar(well.cell) * BAR, factor: well.perm } : flow;
    });
    // CO2 that leaves the block through an open side stays under ground. It counts as moving.
    const stored = () => sim.injected / MT;
    const where = () => {
      const inventory = sim.inventory();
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
      const [cx, cy] = centreOf(model, cell);
      if (game.wells.some(well => well !== own && Math.max(Math.abs(well.x - cx), Math.abs(well.y - cy)) < WELL_SPACE - 1e-6)) return 'on-well';
      return null;
    };
    const setPlace = (well, x, y) => {
      well.cell = cellAt(model, x, y);
      [well.x, well.y] = centreOf(model, well.cell);
      well.perm = model.wellFactor(well.cell);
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
      const well = { id: game.nextId++, name, kind, cell: 0, x: 0, y: 0, perm: 1, asked, rate: 0, atFloor: false, closedUntil: null, total: 0 };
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

    const wellCells = () => game.wells.map(well => well.cell);

    // The wells close and the wait starts. The state is kept: the wait can run again from it.
    const closeAll = () => {
      game.phase = 'wait';
      game.waitStart = sim.t;
      game.waitStep = 0;
      for (const well of game.wells) {
        well.asked = well.rate = 0;
        well.atFloor = false;
        if (well.closedUntil !== Infinity) well.closedUntil = null;
      }
      events.push({ type: 'closed' });
      closing = { year: time(), state: sim.save(wellCells()), game: structuredClone(game) };
    };

    const start = () => {
      events = [];
      if (game.phase !== 'plan') return fail('phase');
      if (!game.wells.some(well => well.kind === 'co2')) return fail('no-well');
      years = [];
      closing = null;
      keepYear(sim.save(wellCells()));
      game.phase = 'inject';
      return { ok: true };
    };

    const stop = () => {
      events = [];
      if (game.phase !== 'inject') return fail('phase');
      if (stored() < site.target - 1e-6) return fail('target');
      closeAll();
      // A stop inside a year gives one more stored year: the closing. At the end of a year the
      // stored year stays open, so that the player can go back and continue the injection.
      if (game.month % 12 !== 0) keepYear(closing.state);
      return { ok: true };
    };

    // ---------------------------------------------------------------- physics

    // Runs to the time "end" with the given number of pressure steps. After each one, "check"
    // can end the run: then the result is false. Its argument is true after the last step.
    const advance = (end, parts, check) => {
      const start = sim.t;
      for (let k = 1; k <= parts; k++) {
        const to = k === parts ? end : start + (end - start) * k / parts;
        sim.solvePressure(to - sim.t);
        while (to - sim.t > 1) sim.transport(to - sim.t);
        sim.t = to;
        if (check && !check(k === parts)) return false;
      }
      return true;
    };

    // ---------------------------------------------------------------- rules

    // For each hazard the distance from the nearest mobile CO2, or null without CO2.
    const distances = () => {
      const best = hazards.map(() => Infinity);
      sim.forColumns(CONTACT_COLUMN, cell => {
        for (let k = 0; k < hazards.length; k++) if (hazards[k].distance[cell] < best[k]) best[k] = hazards[k].distance[cell];
      });
      return best.map(distance => Number.isFinite(distance) ? distance : null);
    };
    const faultBar = index => {
      let max = 0;
      for (const cell of hazards[index].cells) max = Math.max(max, sim.pressure(cell));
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

    // A fault that has too much pressure slips. This holds at each pressure step.
    const checkFaults = () => {
      for (let index = 0; index < site.faultLimits.length; index++) {
        if (faultBar(index) >= site.faultLimits[index]) {
          lose('fault-pressure', index);
          return false;
        }
      }
      return true;
    };

    // Contact and fault pressure lose the game. Then the warnings.
    const checkSite = () => {
      const distance = distances();
      for (let k = 0; k < hazards.length; k++) {
        if (distance[k] === 0) {
          lose(hazards[k].kind === 'fault' ? 'fault-co2' : hazards[k].kind, hazards[k].index);
          return false;
        }
      }
      if (!checkFaults()) return false;
      for (let index = 0; index < site.faultLimits.length; index++) {
        const bar = faultBar(index);
        const ratio = bar / site.faultLimits[index];
        once(`fault:${index}`, ratio >= WARN.fault, () => ({ type: 'warn-fault', index, bar, ratio }));
      }
      hazards.forEach((hazard, k) => {
        once(`near:${hazard.kind}:${hazard.index}`, distance[k] !== null && distance[k] < WARN.near,
          () => ({ type: 'near', kind: hazard.kind, index: hazard.index, distance: distance[k] }));
      });
      return true;
    };

    const extraDone = () => {
      const { kind, value } = site.extra;
      if (kind === 'wells') return game.wells.filter(well => well.kind === 'co2' && hasRun(well)).length <= value;
      if (kind === 'amount') return stored() >= value - 1e-6;
      return 1 - where().moving / stored() >= value;
    };

    // After a pressure step: the rate that each relief well took, and the total of each well.
    const count = parts => {
      for (const well of game.wells) {
        const state = well.kind === 'water' ? sim.wellState(well.cell) : undefined;
        if (state && well.closedUntil === null && well.asked > 0) {
          well.atFloor = state.fixed;
          well.rate = state.fixed ? -state.taken * p.rhoW * YEAR / MT : well.asked;
        }
        // 1, 2 or 4 parts of a month.
        well.total += well.rate / 12 / parts;
      }
    };

    // Each CO2 well at its limit closes at once: its rate is 0 for the rest of the month.
    // Gives false when this was one closing too many.
    const closeWells = () => {
      const over = game.wells.filter(well => well.kind === 'co2' && well.rate > 0)
        .map(well => ({ well, bar: wellBar(well) })).filter(({ bar }) => bar / wellLimitBar >= 1);
      if (!over.length) return true;
      if (game.closingMonth !== game.month) {
        game.closingMonth = game.month;
        game.closings++;
      }
      for (const { well, bar } of over) {
        game.trips++;
        game.marks.calm = false;
        well.closedUntil = game.month / 12 + SHUT_YEARS;
        well.asked = well.rate = 0;
        once(`well:${well.id}`, false);
        events.push({ type: 'trip', well: well.id, name: well.name, bar, closings: game.closings });
      }
      sim.setSources(flows());
      if (game.closings < MAX_CLOSINGS) return true;
      lose('closings');
      return false;
    };

    const stepMonth = () => {
      for (const well of game.wells) {
        well.rate = well.closedUntil === null ? well.asked : 0;
        well.atFloor = false;
      }
      const sources = flows();
      const key = sources.map(flow => `${flow.cell}:${flow.q}`).join(' ');
      game.since = key === game.flows ? game.since + 1 : 0;
      game.flows = key;
      sim.setSources(sources);
      game.month++;
      const parts = pressureSteps(game.since);
      // The limits hold after each pressure step. The checks after the last step come below.
      const whole = advance(game.month * MONTH, parts, last => {
        count(parts);
        return last || (checkFaults() && closeWells());
      });
      if (!whole || !checkSite() || !closeWells()) return;

      const now = game.month / 12;
      for (const well of game.wells) {
        if (well.closedUntil !== null && well.closedUntil <= now + 1e-9) {
          well.closedUntil = null;
          events.push({ type: 'reopen', well: well.id, name: well.name });
        }
        if (well.kind === 'water') {
          if (well.closedUntil === null && sim.column(well.cell) > CONTACT_COLUMN) {
            well.closedUntil = Infinity;
            well.asked = well.rate = 0;
            well.atFloor = false;
            events.push({ type: 'relief-closed', well: well.id, name: well.name });
          }
          continue;
        }
        if (!(well.rate > 0)) continue;
        const bar = wellBar(well);
        const ratio = bar / wellLimitBar;
        once(`well:${well.id}`, ratio >= WARN.well, () => ({ type: 'warn-well', well: well.id, name: well.name, bar, ratio }));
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
      // A closing at the end of a year has its state already. To save two times changes it.
      if (game.month % 12 === 0 && game.phase !== 'failed') keepYear(game.phase === 'wait' ? closing.state : sim.save(wellCells()));
    };

    const stepWait = () => {
      let since = 0;
      for (let k = 0; k <= game.waitStep; k++) since += plan[k];
      const end = game.waitStart + since * YEAR;
      const parts = since - plan[game.waitStep] < MONTHLY_WAIT_YEARS ? Math.max(1, Math.ceil(plan[game.waitStep] * 12 - 1e-9)) : 1;
      sim.setSources([]);
      const whole = advance(end, parts, last => last || checkFaults());
      game.waitStep++;
      if (!whole || !checkSite()) return;
      if (game.waitStep === plan.length) {
        game.phase = 'done';
        const target = stored() >= site.target - 1e-6;
        game.marks = { target, calm: game.trips === 0, extra: target && extraDone() };
        events.push({ type: 'end' });
      }
      keepYear(null);
    };

    // ---------------------------------------------------------------- frames, years and rewind

    // All of a frame apart from the fields of the cells and the events.
    const readings = () => {
      const distance = distances();
      let nearest = null;
      hazards.forEach((hazard, k) => {
        if (distance[k] !== null && (!nearest || distance[k] < nearest.distance)) nearest = { kind: hazard.kind, index: hazard.index, distance: distance[k] };
      });
      return {
        phase: game.phase,
        time: time(),
        wells: game.wells.map(well => {
          const bar = wellBar(well);
          // For a relief well, ratio is the part of its lower limit that it uses.
          const ratio = well.kind === 'water' ? clamp(-bar / floorBar(well.cell), 0, 1) : Math.max(0, bar / wellLimitBar);
          return {
            id: well.id, name: well.name, kind: well.kind, x: well.x, y: well.y, rate: well.rate, asked: well.asked,
            perm: well.perm,
            // Permeability times thickness at the well, over the mean of the site.
            flow: well.perm * model.H[well.cell] / meanFlow,
            bar, ratio, atFloor: well.atFloor, closedUntil: well.closedUntil, total: well.total,
            canMove: running() && !hasRun(well)
          };
        }),
        faults: site.faultLimits.map((limit, index) => {
          const bar = faultBar(index);
          return { bar, ratio: bar / limit, distance: distance[index] };
        }),
        nearest,
        stored: stored(),
        closings: game.closings,
        where: where(),
        marks: { ...game.marks }
      };
    };

    const fields = () => ({ h: new Float32Array(n), trail: new Float32Array(n), p: new Float32Array(n) });

    const frame = () => {
      const { h, trail, p: pressure } = fields();
      sim.frameArrays(h, trail, pressure);
      return { ...readings(), h, trail, p: pressure, events: events.map(event => ({ ...event })) };
    };

    // Keeps the present year. With a state the game can go on from it. A step of the wait
    // keeps only a picture, because the wait can run again.
    const keepYear = state => {
      const entry = { year: time(), state, picture: state ? null : sim.picture(wellCells()), game: structuredClone(game), readings: readings() };
      // The same year can come two times: the year of the closing.
      if (years.length && years[years.length - 1].year >= entry.year - 1e-9) years.pop();
      years.push(entry);
    };

    // The kept year at or before the given one.
    const yearAt = year => {
      let at = years.length - 1;
      while (at > 0 && years[at].year > year + 1e-6) at--;
      return at;
    };

    const frameAt = year => {
      if (!years.length || year >= time() - 1e-9) return { ...frame(), events: [] };
      const entry = years[yearAt(year)];
      const { h, trail, p: pressure } = fields();
      sim.show(entry.state || entry.picture, h, trail, pressure);
      return { ...structuredClone(entry.readings), h, trail, p: pressure, events: [] };
    };

    const step = () => {
      events = [];
      if (game.phase === 'inject') stepMonth();
      else if (game.phase === 'wait') stepWait();
      return frame();
    };

    const rewind = year => {
      events = [];
      if (!years.length) return frame();
      const at = yearAt(year);
      const entry = years[at];
      if (entry.state) {
        sim.load(entry.state);
        game = structuredClone(entry.game);
        years.length = at + 1;
        if (game.phase !== 'wait') closing = null;
        sim.setSources([]);
        return frame();
      }
      // A year of the wait: the wait runs again from the closing of the wells.
      sim.load(closing.state);
      game = structuredClone(closing.game);
      years.length = yearAt(closing.year) + 1;
      while (game.waitStep < entry.game.waitStep && game.phase === 'wait') stepWait();
      events = [];
      return frame();
    };

    // The work of the solver up to now: pressure solves, their iterations, and transport steps.
    // The tests hold these counts, because a count does not change on a busy computer.
    const work = () => ({ solves: sim.solves, iterations: sim.iterations, steps: sim.work });

    return { geometry, addWell, moveWell, removeWell, setRate, start, step, stop, rewind, frame, frameAt, work };
  };

  return { SITES, create };
});
