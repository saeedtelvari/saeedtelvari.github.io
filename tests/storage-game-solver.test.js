// The solver of the storage site game: the tests of section 2.4 of the plan.
const test = require('node:test');
const assert = require('node:assert/strict');
const VE2D = require('../ve2d-model.js');
global.VE2D = VE2D;
const Solver = require('../storage-game-solver.js');

const { YEAR, BAR, MT } = VE2D;
const MONTH = YEAR / 12;

// A flat and uniform block with open edges, and any changes of the scenario.
const scenario = change => ({
  grid: 'standard', boundary: 'open', porosity: 0.3, ct: 1, thicknessVar: 0, roughness: 0, faults: [],
  depth: 1300, permMd: 80, thickness: 120, dipDeg: 0, domes: 0, ...change
});
const even = change => Solver.build(scenario(change), { seed: 1, spread: 0 });
const cellAt = (model, x, y) => Math.floor(y / model.dy) * model.nx + Math.floor(x / model.dx);
// m³/s from Mt of CO2 in a year.
const volumeRate = (model, mtPerYear) => mtPerYear * MT / YEAR / model.p.rhoG;

// Runs the sources to the time "end" with the pressure steps of the engine.
const advance = (sim, end, parts = 1) => {
  const start = sim.t;
  for (let k = 1; k <= parts; k++) {
    const to = k === parts ? end : start + (end - start) * k / parts;
    sim.solvePressure(to - sim.t);
    while (to - sim.t > 1) sim.transport(to - sim.t);
    sim.t = to;
  }
};
const months = (sim, count, from = 0) => {
  for (let month = from + 1; month <= from + count; month++) advance(sim, month * MONTH, month === 1 ? 4 : month <= 12 ? 2 : 1);
};

// The radius of a plume: the mean over the four quarters of the distance from the well at
// which the column falls to the level.
const radius = (column, nx, ny, dx, x0, y0, degrees, level) => {
  const value = (i, j) => column[Math.max(0, Math.min(ny - 1, j)) * nx + Math.max(0, Math.min(nx - 1, i))];
  const at = (x, y) => {
    const u = x / dx - 0.5, v = y / dx - 0.5, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    return (1 - a) * (1 - b) * value(i, j) + a * (1 - b) * value(i + 1, j) + (1 - a) * b * value(i, j + 1) + a * b * value(i + 1, j + 1);
  };
  let sum = 0;
  for (let quarter = 0; quarter < 4; quarter++) {
    const angle = (degrees + 90 * quarter) * Math.PI / 180;
    let r = 0;
    while (r < 6000 && at(x0 + (r + 5) * Math.cos(angle), y0 + (r + 5) * Math.sin(angle)) > level) r += 5;
    sum += r;
  }
  return sum / 4;
};

test('in even rock the plume of one well is round after 25 years', t => {
  const model = even({});
  const sim = Solver.createSim(model, {});
  const cell = cellAt(model, 10031, 6031);
  sim.setSources([{ cell, q: volumeRate(model, 1) }]);
  months(sim, 300);
  const column = Float32Array.from({ length: model.n }, (_, c) => sim.column(c));
  const x0 = model.xc[cell % model.nx], y0 = model.yc[Math.floor(cell / model.nx)];
  for (const level of [0.5, 5]) {
    const [r0, r22, r45] = [0, 22.5, 45].map(deg => radius(column, model.nx, model.ny, model.dx, x0, y0, deg, level));
    t.diagnostic(`nine points, 62.5 m, h > ${level} m: radius ${r0.toFixed(0)}, ${r22.toFixed(0)}, ${r45.toFixed(0)} m at 0, 22.5, 45 degrees`);
    assert.ok(Math.abs(r45 / r0 - 1) <= 0.02 && Math.abs(r22 / r0 - 1) <= 0.02, `h > ${level}: ${r0}, ${r22}, ${r45}`);
  }
  // The scheme before this one: five points, on the finest grid of the VE model.
  const run = VE2D.run({ ...scenario({}), grid: 'fine', years: 100, injectionYears: 25, rateMt: 1, wellX: 10, wellY: 6 }, { snapshotYears: 25 });
  const { h } = run.snapshots.find(snapshot => snapshot.year === 25);
  const [nx, ny] = VE2D.GRIDS.fine;
  const dx = VE2D.LX / nx;
  for (const level of [0.5, 5]) {
    const [a, b] = [0, 45].map(deg => radius(h, nx, ny, dx, (Math.floor(10000 / dx) + 0.5) * dx, (Math.floor(6000 / dx) + 0.5) * dx, deg, level));
    t.diagnostic(`five points, ${dx.toFixed(0)} m, h > ${level} m: radius ${a.toFixed(0)} and ${b.toFixed(0)} m at 0 and 45 degrees`);
  }
});

test('a linear pressure field gives the exact flow on each row and each column', () => {
  const model = even({ boundary: 'closed' });
  const { nx, ny, shape, links } = model;
  const steps = [[1, 0], [0, 1], [1, 1], [-1, 1]];
  // The flow into each cell from its links, for the pressure field p.
  const inflow = p => {
    const into = new Float64Array(model.n);
    steps.forEach(([di, dj], l) => {
      for (let j = 0; j + dj < ny; j++) {
        for (let i = Math.max(0, -di); i < Math.min(nx, nx - di); i++) {
          const T = links[l][shape.index(i, j)];
          assert.ok(T >= 0, 'a link with a negative value');
          const flow = T * (p(i + di, j + dj) - p(i, j));
          into[j * nx + i] += flow;
          into[(j + dj) * nx + i + di] -= flow;
        }
      }
    });
    return into;
  };
  const face = links[0][shape.index(5, 5)];
  for (const [field, inner] of [[(i, j) => i, (i, j) => i > 0 && i < nx - 1], [(i, j) => j, (i, j) => j > 0 && j < ny - 1]]) {
    const into = inflow(field);
    let worst = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (inner(i, j)) worst = Math.max(worst, Math.abs(into[j * nx + i]));
    assert.ok(worst < 1e-9 * face, `${worst / face}`);
    // The end column takes the whole flow of one cell face in each row, also in the end rows.
    const end = field(1, 0) ? Array.from({ length: ny }, (_, j) => into[j * nx]) : Array.from({ length: nx }, (_, i) => into[i]);
    for (const flow of end.slice(1, -1)) assert.ok(Math.abs(flow / end[5] - 1) < 1e-9);
    assert.ok(Math.abs(end[0] / end[5] - 1) < 1e-9, `the end row: ${end[0] / end[5]}`);
  }
});

// The dome of the game: one dome, an uneven thickness and permeability, open edges.
const dome = { porosity: 0.3, permMd: 90, dipDeg: 0.5, dipAz: 90, domes: 1, domeRelief: 120, dome: { x: 10, y: 6, along: 4, across: 2.8, angle: 10 }, thicknessVar: 30, roughness: 8, seed: 21 };
const closedBox = { boundary: 'closed', depth: 1600, permMd: 110, thickness: 40, porosity: 0.25, dipDeg: 0.3, dipAz: 90, domes: 1, domeRelief: 80, dome: { x: 8, y: 6, along: 3, across: 2.4, angle: 30 }, thicknessVar: 40, roughness: 8, seed: 99 };

// Two CO2 wells and, in the closed box, a relief well. 25 years, then the wells close.
const play = (change, { simd, years = 25, wait = 300, water = false } = {}) => {
  const model = Solver.build(scenario(change), { spread: 0.35, near: 0.2, seed: 4 });
  const sim = Solver.createSim(model, { simd });
  const sources = [
    { cell: cellAt(model, 5400, 5600), q: volumeRate(model, 0.4) },
    { cell: cellAt(model, 9600, 7400), q: volumeRate(model, 0.6) }
  ];
  if (water) sources.push({ cell: cellAt(model, 16600, 5900), q: -1.5 * MT / YEAR / model.p.rhoW });
  sim.setSources(sources);
  months(sim, years * 12);
  sim.setSources([]);
  for (let year = 1; year <= wait; year++) advance(sim, (years + year) * YEAR);
  return { model, sim };
};
const state = ({ model, sim }) => {
  const s = new Float64Array(model.n), p = new Float64Array(model.n);
  for (let c = 0; c < model.n; c++) {
    s[c] = sim.views.s[sim.index[c]];
    p[c] = sim.pressure(c);
  }
  return { s, p };
};
const sameBits = (a, b, label) => {
  for (const key of ['s', 'p']) {
    let count = 0;
    for (let c = 0; c < a[key].length; c++) if (!Object.is(a[key][c], b[key][c])) count++;
    assert.equal(count, 0, `${label}: ${key} differs in ${count} cells`);
  }
};

test('the mass balance closes to 1e-12 over a game with the wait', () => {
  for (const [name, change, water] of [['dome', dome, false], ['closed box', closedBox, true]]) {
    const { sim } = play(change, { water });
    const inventory = sim.inventory();
    assert.ok(inventory.injected > 20 * MT, name);
    assert.ok(Math.abs(inventory.balance) < 1e-12 * inventory.injected, `${name}: ${inventory.balance / inventory.injected}`);
  }
});

test('the same actions give the same bits, also after a save and a load, and with or without SIMD', () => {
  const short = { years: 5, wait: 20, water: true };
  const first = state(play(closedBox, short));
  sameBits(state(play(closedBox, short)), first, 'a second run');
  sameBits(state(play(closedBox, { ...short, simd: false })), first, 'JavaScript kernels');

  const model = Solver.build(scenario(dome), { spread: 0.35, near: 0.2, seed: 4 });
  const sim = Solver.createSim(model, {});
  const cell = cellAt(model, 9600, 7400);
  const run = (from, count) => {
    sim.setSources([{ cell, q: volumeRate(model, 1.5) }]);
    months(sim, count, from);
  };
  run(0, 30);
  const saved = sim.save([cell]);
  run(30, 30);
  const end = state({ model, sim });
  sim.load(saved);
  run(30, 30);
  sameBits(state({ model, sim }), end, 'after a load');
});

// A 1-D radial solution of the same model for flat and uniform rock: cells of a few metres
// near the well, implicit pressure, explicit transport. It does not use the solver.
const radial = ({ kmD, H, phi, rateMt, years }) => {
  const N = 140, rOut = 8660, r0 = 2, rw = 0.1, swr = 0.27;
  const k = kmD * 9.869233e-16, a = 0.5 / 5.5e-5, b = 1 / 6e-4, q = rateMt * 1e9 / YEAR / 700, dRho = 350, g = 9.81, ct = 1e-9;
  const edge = Array.from({ length: N + 1 }, (_, i) => r0 * (rOut / r0) ** (i / N));
  const centre = Array.from({ length: N }, (_, i) => Math.sqrt(edge[i] * edge[i + 1]));
  const area = Array.from({ length: N }, (_, i) => Math.PI * (edge[i + 1] ** 2 - edge[i] ** 2));
  const h = new Float64Array(N), p = new Float64Array(N), flow = new Float64Array(N);
  const drain = phi * (1 - swr);
  const T = Array.from({ length: N - 1 }, (_, i) => 2 * Math.PI * k / Math.log(centre[i + 1] / centre[i]));
  const Tout = 2 * Math.PI * k / Math.log(rOut / centre[N - 1]);
  const total = i => a * h[i] + b * (H - h[i]);
  const bars = () => (p[0] + q * (Math.log(centre[0] / r0) / (2 * Math.PI * k * total(0)) + Math.log(r0 / rw) / (2 * Math.PI * k * a * H))) / BAR;
  let t = 0, next = 0;
  const out = [];
  for (let n = 0; n < years.length;) {
    const end = years[n] * YEAR;
    if (t >= next - 1e-6) {
      const step = Math.max(86400 / 4, Math.min(0.25 * t, 0.05 * YEAR));
      const sub = new Float64Array(N), diagonal = new Float64Array(N), sup = new Float64Array(N), rhs = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        const store = phi * ct * H * area[i] / step;
        diagonal[i] = store;
        rhs[i] = store * p[i];
      }
      rhs[0] += q;
      const W = [], G = [];
      for (let i = 0; i < N - 1; i++) {
        const w = T[i] * 0.5 * (total(i) + total(i + 1));
        const buoyancy = T[i] * 0.5 * a * (h[i] + h[i + 1]) * dRho * g * (h[i] - h[i + 1]);
        W.push(w); G.push(buoyancy);
        diagonal[i] += w; diagonal[i + 1] += w; sup[i] = -w; sub[i + 1] = -w; rhs[i] -= buoyancy; rhs[i + 1] += buoyancy;
      }
      diagonal[N - 1] += Tout * total(N - 1);
      for (let i = 1; i < N; i++) {
        const m = sub[i] / diagonal[i - 1];
        diagonal[i] -= m * sup[i - 1];
        rhs[i] -= m * rhs[i - 1];
      }
      p[N - 1] = rhs[N - 1] / diagonal[N - 1];
      for (let i = N - 2; i >= 0; i--) p[i] = (rhs[i] - sup[i] * p[i + 1]) / diagonal[i];
      for (let i = 0; i < N - 1; i++) flow[i] = W[i] * (p[i] - p[i + 1]) + G[i];
      flow[N - 1] = Tout * total(N - 1) * p[N - 1];
      next = t + step;
    }
    // The upwind CO2 fluxes and the largest stable step.
    const F = new Float64Array(N), speed = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      if (i < N - 1) {
        const dh = h[i] - h[i + 1];
        const viscous = flow[i] - T[i] * 0.5 * a * (h[i] + h[i + 1]) * dRho * g * dh;
        const co2Up = viscous >= 0 ? i : i + 1;
        const lw = b * (H - h[co2Up === i ? i + 1 : i]), lg = a * h[co2Up];
        const share = lg + lw > 0 ? lg / (lg + lw) : 0;
        const buoyancy = T[i] * dRho * g * dh;
        const gUp = buoyancy >= 0 ? a * h[i] : a * h[i + 1], wUp = buoyancy >= 0 ? b * (H - h[i + 1]) : b * (H - h[i]);
        F[i] = share * flow[i] + (gUp + wUp > 0 ? gUp * wUp / (gUp + wUp) : 0) * buoyancy;
        const s = Math.abs(F[i]) + T[i] * a * dRho * g * H * 0.5;
        speed[i] += s; speed[i + 1] += s;
      } else {
        const lg = a * h[i];
        F[i] = Math.max(0, flow[i]) * lg / total(i);
        speed[i] += Math.abs(F[i]);
      }
    }
    speed[0] += q;
    let dt = Math.min(next - t, end - t);
    for (let i = 0; i < N; i++) if (speed[i] > 0) dt = Math.min(dt, 0.4 * drain * area[i] * H / (speed[i] * Math.max(1, a / b)));
    for (let i = 0; i < N; i++) {
      const into = i === 0 ? q : F[i - 1];
      h[i] = Math.min(H, Math.max(0, h[i] + dt * (into - F[i]) / (drain * area[i])));
    }
    t += dt;
    if (t >= end - 1e-6) {
      out.push(bars());
      n++;
    }
  }
  return out;
};

// Values of this radial solution in bar. The four runs take 50 s, so the test keeps their
// results, and the next test makes the first three values again.
const GAUGE_MONTHS = [1, 2, 3, 6, 12, 13, 24, 60];
const GAUGE_BAR = {
  '33 mD, 0.3': [21.076, 21.389, 21.522, 21.660, 21.901, 21.920, 22.171, 22.155],
  '33 mD, 1': [66.608, 67.633, 68.076, 68.539, 69.339, 69.403, 70.239, 70.301],
  '150 mD, 0.3': [3.343, 3.344, 3.334, 3.302, 3.253, 3.247, 3.107, 2.790],
  '150 mD, 1': [10.352, 10.356, 10.322, 10.215, 10.050, 10.029, 9.564, 8.690]
};

test('the kept values of the radial solution are the values that it gives', () => {
  const values = radial({ kmD: 33, H: 80, phi: 0.27, rateMt: 0.3, years: [1, 2, 3].map(month => month / 12) });
  values.forEach((bar, k) => assert.ok(Math.abs(bar - GAUGE_BAR['33 mD, 0.3'][k]) < 0.0006, `month ${k + 1}: ${bar}`));
});

test('the gauge of a well agrees with the radial solution within 3 percent at 33 and 150 mD', t => {
  const at = GAUGE_MONTHS;
  for (const [kmD, depth, H, phi] of [[33, 1900, 80, 0.27], [150, 1300, 120, 0.3]]) {
    for (const rate of [0.3, 1]) {
      const model = even({ permMd: kmD, depth, thickness: H, porosity: phi });
      const sim = Solver.createSim(model, {});
      const cell = cellAt(model, 10125, 6125);
      const q = volumeRate(model, rate);
      sim.setSources([{ cell, q }]);
      const reference = GAUGE_BAR[`${kmD} mD, ${rate}`];
      const errors = [];
      let done = 0;
      at.forEach((month, k) => {
        months(sim, month - done, done);
        done = month;
        errors.push(sim.wellPressure(cell, q, false, 1) / BAR / reference[k] - 1);
      });
      t.diagnostic(`${kmD} mD, ${rate} Mt a year: error ${errors.map(e => (100 * e).toFixed(1)).join(' ')} % at months ${at.join(' ')}`);
      errors.forEach((error, k) => assert.ok(Math.abs(error) < 0.03, `${kmD} mD, ${rate} Mt, month ${at[k]}: ${error}`));
    }
  }
});

test('at 62.5 m the run agrees with the VE model on its fine grid for one well', t => {
  for (const [name, change] of [['flat', {}], ['dome', { ...dome, thicknessVar: 0, roughness: 0 }]]) {
    const full = { ...scenario(change), grid: 'fine', years: 100, injectionYears: 25, rateMt: 1, wellX: 10, wellY: 6 };
    const run = VE2D.run(full, { snapshotYears: 25 });
    const reference = run.snapshots.find(snapshot => snapshot.year === 25);
    const model = Solver.build(scenario(change), { seed: 1, spread: 0 });
    const sim = Solver.createSim(model, {});
    sim.setSources([{ cell: cellAt(model, 10031, 6031), q: volumeRate(model, 1) }]);
    months(sim, 300);
    const inventory = sim.inventory();
    assert.ok(Math.abs(inventory.injected / reference.inv.injected - 1) < 1e-3, name);
    // The parts of the injected CO2, in percent of it.
    const share = (value, total) => 100 * value / total;
    const parts = ['free', 'structural', 'residual', 'dissolved'].map(key => [key, share(inventory[key], inventory.injected), share(reference.inv[key], reference.inv.injected)]);
    // The area with more than 5 m of CO2.
    const [nx, ny] = VE2D.GRIDS.fine;
    let area = 0, areaReference = 0;
    for (let c = 0; c < model.n; c++) if (sim.column(c) > 5) area += model.area;
    for (const h of reference.h) if (h > 5) areaReference += VE2D.LX / nx * (VE2D.LY / ny);
    t.diagnostic(`${name}: area ${(area / 1e6).toFixed(2)} and ${(areaReference / 1e6).toFixed(2)} km², ${parts.map(([key, a, b]) => `${key} ${a.toFixed(1)}/${b.toFixed(1)}`).join(', ')} %`);
    assert.ok(Math.abs(area / areaReference - 1) < 0.08, `${name}: ${area} and ${areaReference}`);
    for (const [key, a, b] of parts) assert.ok(Math.abs(a - b) < 3, `${name}, ${key}: ${a} and ${b}`);
  }
});
