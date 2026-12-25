// Shared by the homepage renderer, its worker and Node tests. Coordinates are SVG units
// (x 0–1000 across the section, y 0–580 down from the ground surface).
const HeroGeology = (() => {
  // Two normal faults, as in the North Sea. They lean toward each other, and the block between them slides down (a graben).
  // The dips are 7 to 20 degrees from vertical, and the faults never cross inside the section.
  const randomFaults = random => {
    const angle1 = 7 + random() * 13, angle2 = 7 + random() * 13;
    const slope = angle => Math.tan(angle * Math.PI / 180);
    const x1 = Math.floor(random() * 9) + 16; // 16-24 %
    const x2 = Math.floor(random() * 7) + 48; // 48-54 %
    // Less lean when the faults would come closer than 60 units at the base.
    const fit = Math.min(1, ((x2 - x1) * 10 - 60) / ((slope(angle1) + slope(angle2)) * 580));
    const dip1 = parseFloat((slope(angle1) * fit).toFixed(3)), dip2 = -parseFloat((slope(angle2) * fit).toFixed(3));
    const fault = (xPercent, dipSlope) => {
      // Damage-zone permeability against the aquifer's CO2 permeability: 10-100 mD against about 100 mD.
      // Leakier than the paper's field case on purpose, so the overlying aquifer's plume shows.
      const permeabilityRatio = parseFloat(Math.pow(10, -1 + random()).toPrecision(3));
      return {
        xPercent, dipSlope, angleDeg: parseFloat((Math.atan(Math.abs(dipSlope)) * 180 / Math.PI).toFixed(1)), permeabilityRatio,
        // Capillary entry pressure of the damage zone in bar, higher for tighter fractures (p_e ~ k^-1/2).
        entryPressure: parseFloat((0.05 / Math.sqrt(permeabilityRatio) * (0.6 + random())).toFixed(2)),
      };
    };
    return [fault(x1, dip1), fault(x2, dip2)];
  };

  // A new, physically bounded section for every page load.
  const randomGeology = (random = Math.random) => {
    const faults = randomFaults(random);
    const dipSlope = parseFloat((0.025 + random() * 0.085).toFixed(3));
    const baseDepth = parseFloat((110 + random() * 45).toFixed(1));
    // Broad folds, shorter anticlines and micro-topography of the storage aquifer roof.
    const amp1 = parseFloat((12 + random() * 20).toFixed(1));
    const lambda1 = parseFloat((120 + random() * 150).toFixed(1));
    // The crest of the first fold lies a little to the left of fault F1. So the rock left of F1 is a trap, and it holds the methane cap.
    const crest = faults[0].xPercent * 10 + faults[0].dipSlope * baseDepth - 32;
    const phase1 = parseFloat((lambda1 / 2 - crest + (random() - 0.5) * 24).toFixed(1));
    const amp2 = parseFloat((5 + random() * 7).toFixed(1));
    const lambda2 = parseFloat((65 + random() * 55).toFixed(1));
    const amp3 = parseFloat((2 + random() * 3).toFixed(1));
    const lambda3 = parseFloat((40 + random() * 12).toFixed(1));
    const faultThrow = parseFloat((20 + random() * 10).toFixed(1));
    const reservoirThickness = parseFloat((100 + random() * 150).toFixed(1));
    // Keep a seal between the overlying aquifer and the storage aquifer, even at fold crests.
    const shallowThickness = Math.min(25 + random() * 25, 0.6 * (baseDepth - amp1 - amp2 - amp3) - 0.4 * faultThrow - 8);
    const capLayerDepths = [0.55 + random() * 0.03, 0.28 + random() * 0.07, 0.06 + random() * 0.04];
    const aquiferLayerOffsets = [90 + random() * 12, 176 + random() * 16, 256 + random() * 12];
    // Mobility (solver units), residual saturation and the legacy injection rate.
    const K = parseFloat((1.15 + random() * 0.35).toFixed(2));
    const R = parseFloat((0.24 + random() * 0.07).toFixed(2));
    const Q = parseFloat((3.40 + random() * 0.60).toFixed(2));
    const wellXPct = 68 + Math.floor(random() * 5);
    const wellX = wellXPct * 10;
    // The methane stays trapped until the injection has raised the pressure at F1 for gasYear years.
    const gasYear = 4 + random() * 2;
    const g = {
      faults, dipSlope, baseDepth, amp1, lambda1, phase1, amp2, lambda2, amp3, lambda3, faultThrow,
      reservoirThickness, shallowThickness, capLayerDepths, aquiferLayerOffsets,
      thicknessWavelength: 650 + random() * 350,
      reservoirThicknessPhase: random() * 2 * Math.PI,
      capThicknessPhase: random() * 2 * Math.PI,
      aquiferThicknessPhase: random() * 2 * Math.PI,
      K, R, Q, wellXPct, wellX, wellCellIdx: Math.round(wellX / 5),
    };
    // The column at the fault stays in the throw, so F1 seals the cap against the caprock of the next block.
    // A trap with a high crest gets a shorter column, so the cap is at most about 40 units thick.
    const end = getStratumFaultIntersection(faults[0], 1, 0, g);
    let top = end.y;
    for (let x = 0; x < end.x; x += 5) top = Math.min(top, stratumBaseProfile(x, 1, 0, g));
    g.gasColumn = Math.min(0.8 * faultThrow, Math.max(10, 40 - (end.y - top)));
    // The seal limit follows the column that the solver holds at the fault, so the cap does not leak before the injection.
    const { gas, faultCells, leak } = section(g), gasMargin = overpressure(leak[0].distance, gasYear);
    faults[0].entryPressure = parseFloat((gas[Math.max(0, faultCells[0][0] - 1)] * GAS_BAR_PER_HEAD + gasMargin).toFixed(2));
    // A wide damage zone: the methane goes up in the injection years, while the pressure is high.
    faults[0].permeabilityRatio = Math.max(2.5, faults[0].permeabilityRatio);
    return g;
  };

  const layerFraction = (t, x, phase, wavelength) =>
    t + 0.08 * Math.sin(Math.PI * t) * Math.sin(2 * Math.PI * x / wavelength + phase);

  const capRockBaseProfile = (x, depth = 1, g) => (
    g.baseDepth + x * g.dipSlope
    - g.amp1 * Math.sin((x + g.phase1) * Math.PI / g.lambda1)
    - g.amp2 * Math.sin(x * Math.PI / g.lambda2)
    - g.amp3 * Math.sin(x * Math.PI / g.lambda3)
  ) * layerFraction(depth, x, g.capThicknessPhase, g.thicknessWavelength);

  const stratumBaseProfile = (x, depth = 1, yOffset = 0, g) => {
    const roof = capRockBaseProfile(x, depth, g);
    if (!yOffset) return roof;
    const top = capRockBaseProfile(x, 1, g);
    const wave = Math.sin(2 * Math.PI * x / g.thicknessWavelength + g.reservoirThicknessPhase);
    if (depth < 0.5) {
      // The shallow bed occupies part of the seal, with clearance for fault steps.
      return roof + (top - roof - 0.4 * g.faultThrow - 8) * (0.45 + 0.15 * wave);
    }
    const floor = top + 65 + (435 - top) * (g.reservoirThickness / 300) * (0.65 + 0.30 * wave);
    const t = Math.max(0, Math.min(1, (yOffset - g.reservoirThickness) / 320));
    // Lower beds redistribute the remaining height; the bottom never moves.
    return t === 1 ? 580 : floor + (580 - floor) * layerFraction(t, x, g.aquiferThicknessPhase, g.thicknessWavelength * 1.2);
  };

  const getStratumFaultIntersection = (fault, depth = 1, yOffset = 0, g) => {
    const x0 = fault.xPercent * 10;
    const slope = fault.dipSlope || 0;
    let x = x0;
    for (let i = 0; i < 3; i++) x = x0 + slope * stratumBaseProfile(x, depth, yOffset, g);
    return { x, y: stratumBaseProfile(x, depth, yOffset, g), x0, slope };
  };

  const getFaultIntersection = (fault, depth = 1, g) => getStratumFaultIntersection(fault, depth, 0, g);

  const stratumY = (x, faults, cell = null, depth = 1, yOffset = 0, g) => {
    let y = stratumBaseProfile(x, depth, yOffset, g);
    const reference = cell === null ? x : cell * 5 + 2.5;
    const lowerFraction = depth === 1 ? Math.max(0, Math.min(1, (yOffset - g.reservoirThickness) / 320)) : 0;
    const throwScale = depth < 0.5 ? depth : 1 - lowerFraction;
    faults.forEach((fault, i) => {
      if (reference > getStratumFaultIntersection(fault, depth, yOffset, g).x) {
        y += (i % 2 ? -1 : 1) * g.faultThrow * throwScale;
      }
    });
    return y;
  };

  const capRockY = (x, faults, cell = null, depth = 1, g) => stratumY(x, faults, cell, depth, 0, g);
  const layerThicknessAt = (x, depth, faults, cell, g) =>
    stratumY(x, faults, cell, depth, depth < 0.5 ? g.shallowThickness : g.reservoirThickness, g)
    - capRockY(x, faults, cell, depth, g);

  // ---------------------------------------------------------------- VE model
  // One sharp-interface vertical-equilibrium layer per aquifer. Each node holds S, the CO2
  // volume per unit area over porosity (conserved), and hMax, the deepest interface so far.
  // The mobile plume is h; the swept zone below it keeps residual CO2: S = h + R (hMax - h).
  const HERO_NODES = 201, HERO_DX = 5, HERO_UNIT = 15, HERO_YEAR = 0.2;
  const HERO_WEIGHTS = [0.15, 0.25, 0.4, 0.25, 0.15];
  // Depth below the axis break is linear; the overburden above it is drawn compressed.
  const HERO_DEPTH = { breakY: 28, breakDepth: 800, metresPerUnit: 3, sectionWidth: 10000 };

  // Fault leakage after Ramachandran et al. (2026, WRR, doi:10.1029/2025WR041074): CO2 flows up a fault's
  // damage zone by Darcy's law once psi = buoyancy + injection overpressure - entry pressure is positive.
  const HERO_HEAD = HERO_UNIT * HERO_DEPTH.metresPerUnit;        // metres per solver unit of height
  const BAR_PER_HEAD = (1050 - 650) * 9.81 * HERO_HEAD / 1e5;  // brine 1050 and CO2 650 kg/m3: 1.77 bar
  const HERO_PSI_SMOOTH = 0.01 / BAR_PER_HEAD;                  // onset smoothed over 1 kPa (xi = 1e-3 /Pa)
  const HERO_FAULT_WIDTH = 5;                                    // damage-zone width in m, as in the paper

  // The third phase: methane (150 kg/m3 at this depth) on top of the CO2 and the brine, with sharp and flat contacts.
  const GAS_BAR_PER_HEAD = (1050 - 150) * 9.81 * HERO_HEAD / 1e5; // brine and methane: 3.97 bar
  const GAS_CO2_SHARE = (1050 - 650) / (1050 - 150);           // the part of the drive that comes from the CO2-brine contact
  const GAS_MOBILITY = (1050 - 150) / (1050 - 650) * 6 / 2;    // against CO2: more buoyant and thinner (0.02 against 0.06 mPa s)

  // Flux up a fault in solver units, with psi and the caprock thickness as heights:
  // Q = A k / mu (psi + drho g Lc) / Lc, smoothed at onset by (1 - exp(-xi psi)).
  const faultFlux = (conductance, psi, caprock) =>
    psi > 0 ? conductance * (psi + caprock) / caprock * (1 - Math.exp(-psi / HERO_PSI_SMOOTH)) : 0;

  // Exponential integral E1: series below 1, Abramowitz & Stegun 5.1.56 above.
  const expint = u => {
    if (u < 1) {
      let sum = -0.5772156649 - Math.log(u), term = 1;
      for (let k = 1; k < 25; k++) { term *= -u / k; sum -= term / k; }
      return sum;
    }
    return (u * u + 2.334733 * u + 0.250621) / (u * u + 3.330657 * u + 1.681534) * Math.exp(-u) / u;
  };
  // Injection overpressure (bar) r metres from the well after t years: a Theis line source, superposed off
  // at the end of injection. 1 Mt/yr into 200 m of 200 mD aquifer: 0.5 bar per unit E1, diffusivity 1.6 m2/s.
  const overpressure = (r, years, injectionYears = 30) => {
    if (years <= 0) return 0;
    const u = Math.max(r, 1) ** 2 / (4 * 1.6 * 3.156e7);
    return 0.5 * (expint(u / years) - (years > injectionYears ? expint(u / (years - injectionYears)) : 0));
  };

  // Share of the injected CO2 in percent, with one decimal below 1 %.
  const percent = (value, total) => {
    if (!(total > 0)) return 0;
    const share = 100 * value / total;
    return share < 1 ? Math.round(share * 10) / 10 : Math.round(share);
  };

  const mobileThickness = (S, hMax, R) => S >= hMax ? S : Math.max(0, Math.min(S, (S - R * hMax) / (1 - R)));
  const storedVolume = (h, hMax, R) => h >= hMax ? h : h + R * (hMax - h);

  // A permeable fault shares one gas-water level across its two adjacent columns.
  // Solve for that level without creating or removing CO2; residual CO2 stays where it is.
  const balanceFaultContact = (S, left, right, roofLeft, roofRight, capLeft, capRight, hMax = null, R = 0) => {
    const total = S[left] + S[right];
    if (total <= 0) return;
    const mL = hMax ? hMax[left] : 0, mR = hMax ? hMax[right] : 0;
    const volume = (level, roof, cap, m) => storedVolume(Math.max(0, Math.min(cap, level - roof)), m, R);
    let low = Math.min(roofLeft, roofRight), high = Math.max(roofLeft + capLeft, roofRight + capRight);
    for (let i = 0; i < 48; i++) {
      const level = (low + high) / 2;
      if (volume(level, roofLeft, capLeft, mL) + volume(level, roofRight, capRight, mR) < total) low = level;
      else high = level;
    }
    S[left] = Math.min(total, volume((low + high) / 2, roofLeft, capLeft, mL));
    S[right] = total - S[left];
  };

  // The methane cap at the start: all the rock left of F1 that is above one flat contact and joined to the fault.
  const gasCap = (g, layer, k) => {
    const cap = new Float64Array(HERO_NODES);
    if (!(g.gasColumn > 0)) return cap;
    const level = layer.roofL[k] + g.gasColumn;
    for (let i = k - 1; i >= 0 && layer.roofR[i] < level; i--) cap[i] = Math.min(layer.cap[i], (level - layer.roofR[i]) / HERO_UNIT);
    return cap;
  };

  // Static geometry, evaluated once per section: roof and floor of both aquifers at every node.
  // L belongs to the cell left of the node, R to the cell on its right; they differ at faults.
  const section = g => {
    const layer = (depth, thickness) => {
      const roofL = new Float64Array(HERO_NODES), roofR = new Float64Array(HERO_NODES);
      const floorL = new Float64Array(HERO_NODES), floorR = new Float64Array(HERO_NODES);
      for (let k = 0; k < HERO_NODES; k++) {
        const x = k * HERO_DX;
        roofR[k] = capRockY(x, g.faults, k, depth, g);
        floorR[k] = stratumY(x, g.faults, k, depth, thickness, g);
        roofL[k] = k ? capRockY(x, g.faults, k - 1, depth, g) : roofR[k];
        floorL[k] = k ? stratumY(x, g.faults, k - 1, depth, thickness, g) : floorR[k];
      }
      const inside = k => k > 0 && k < HERO_NODES - 1;
      const cap = Float64Array.from(roofR, (roof, k) => Math.max(0, (floorR[k] - roof) / HERO_UNIT));
      const faultTop = Uint8Array.from(roofR, (roof, k) => inside(k) && Math.abs(roofL[k] - roof) > 0.1 ? 1 : 0);
      const faultBottom = Uint8Array.from(faultTop, (top, k) => top || (inside(k) && Math.abs(floorL[k] - floorR[k]) > 0.1) ? 1 : 0);
      return { depth, roofL, roofR, floorL, floorR, cap, faultTop, faultBottom };
    };
    const layers = [layer(1, g.reservoirThickness), layer(0.4, g.shallowThickness)];
    const clampCell = k => Math.max(0, Math.min(HERO_NODES - 1, k));
    const metresPerX = HERO_DEPTH.sectionWidth / 1000;
    return {
      layers,
      faultCells: g.faults.map(f => layers.map(l => clampCell(Math.round(getFaultIntersection(f, l.depth, g).x / HERO_DX)))),
      // Each fault's leak path: caprock thickness Lc (solver heights), distance from the well (m), entry
      // pressure as a height, and A k / mu relative to the aquifer's mobility K (width 5 m per metre of strike).
      leak: g.faults.map(f => {
        const base = getFaultIntersection(f, 1, g), top = getStratumFaultIntersection(f, 0.4, g.shallowThickness, g);
        return {
          caprock: Math.max(0.5, (base.y - top.y) / HERO_UNIT),
          distance: Math.abs(base.x - g.wellX) * metresPerX,
          entryHead: f.entryPressure / BAR_PER_HEAD,
          gasEntryHead: f.entryPressure / GAS_BAR_PER_HEAD,
          conductance: g.K * f.permeabilityRatio * HERO_FAULT_WIDTH * HERO_DX * metresPerX / HERO_HEAD ** 2,
        };
      }),
      gas: gasCap(g, layers[0], clampCell(Math.round(getFaultIntersection(g.faults[0], 1, g).x / HERO_DX))),
      wellCell: g.wellCellIdx,
      wellBottom: stratumY(g.wellX, g.faults, null, 1, g.reservoirThickness, g) - 20,
    };
  };

  // Gravity-driven migration with residual trapping, fault contacts and fault leakage into the
  // overlying aquifer. CO2 is injected for `injectionYears`, then migrates.
  const simulate = (g, { years = 2000, injectionYears = 30, injectedVolume = 260 } = {}) => {
    const n = HERO_NODES, R = g.R, K = g.K, nF = g.faults.length;
    const sec = section(g);
    const L = sec.layers.map(l => ({ ...l, S: new Float64Array(n), hMax: new Float64Array(n), G: new Float64Array(n), gas: false,
      roof: Float64Array.from(l.roofR, r => r / HERO_UNIT), h: new Float64Array(n), move: new Float64Array(n - 1) }));
    const out = { years, injectionYears, yearLength: HERO_YEAR, nodes: n, faults: nF, lost: 0,
      S: [0, 1].map(() => new Float32Array((years + 1) * n)),
      h: [0, 1].map(() => new Float32Array((years + 1) * n)),
      hMax: [0, 1].map(() => new Float32Array((years + 1) * n)),
      faultFlow: new Float32Array((years + 1) * nF), inventory: new Float64Array((years + 1) * 4) };
    L[0].G.set(sec.gas);
    L[0].gas = sec.gas.some(v => v > 0);
    Object.assign(out, { G: [0, 1].map(() => new Float32Array((years + 1) * n)), gasFlow: new Float32Array((years + 1) * nF), methane: new Float64Array((years + 1) * 2) });
    let injected = 0;
    const settle = l => { for (let i = 0; i < n; i++) if (l.S[i] > l.hMax[i]) l.hMax[i] = l.S[i]; };
    // Place `amount` at `center`, spilling into the nearest columns with room; returns what did not fit.
    const deposit = (l, center, amount, into = 'S') => {
      for (let d = 0; amount > 0 && d < n; d++) {
        for (const i of d ? [center - d, center + d] : [center]) {
          if (i < 0 || i >= n || amount <= 0) continue;
          const a = Math.min(Math.max(0, l.cap[i] - l.S[i] - l.G[i]), amount);
          l[into][i] += a; amount -= a;
        }
      }
      return Math.max(0, amount);
    };
    // Explicit fluxes from the start-of-step state, q = -K h_up d(roof + h)/dx. Each transfer is
    // limited by what the donor can release (mobile CO2 above its residual) and the receiver can
    // hold, so every move conserves CO2; sweeps alternate direction to stay unbiased.
    // Methane lies on top. Its drive has two parts: the slope of its own contact, and the slope of the CO2 contact below it.
    const gasTransport = ({ S, G, roof, cap, h, move }, dt, reverse) => {
      for (let i = 0; i < n - 1; i++) {
        if (!(G[i] > 0 || G[i + 1] > 0)) { move[i] = 0; continue; }
        const own = roof[i + 1] + G[i + 1] - roof[i] - G[i], grad = own + GAS_CO2_SHARE * (h[i + 1] - h[i]);
        move[i] = -K * GAS_MOBILITY * (grad > 0 ? G[i + 1] : G[i]) * grad * dt;
      }
      for (let j = 0; j < n - 1; j++) {
        const i = reverse ? n - 2 - j : j, from = move[i] > 0 ? i : i + 1, to = move[i] > 0 ? i + 1 : i;
        const a = Math.max(0, Math.min(Math.abs(move[i]), G[from], cap[to] - S[to] - G[to]));
        G[from] -= a; G[to] += a;
      }
    };
    const transport = (l, dt, reverse) => {
      const { S, G, hMax, roof, cap, h, move } = l;
      for (let i = 0; i < n; i++) h[i] = mobileThickness(S[i], hMax[i], R);
      if (l.gas) gasTransport(l, dt, reverse);
      for (let i = 0; i < n - 1; i++) {
        const grad = roof[i + 1] + G[i + 1] + h[i + 1] - roof[i] - G[i] - h[i];
        move[i] = -K * (grad > 0 ? h[i + 1] : h[i]) * grad * dt;
      }
      const shift = (from, to, amount) => {
        const a = Math.max(0, Math.min(amount, S[from] - R * Math.max(hMax[from], S[from]), cap[to] - S[to] - G[to]));
        S[from] -= a; S[to] += a;
      };
      for (let j = 0; j < n - 1; j++) {
        const i = reverse ? n - 2 - j : j;
        if (move[i] > 0) shift(i, i + 1, move[i]);
        else if (move[i] < 0) shift(i + 1, i, -move[i]);
      }
      settle(l);
    };
    const record = y => {
      let mobile = 0, residual = 0, leaked = 0;
      L.forEach((l, j) => {
        out.G[j].set(l.G, y * n);
        for (let i = 0; i < n; i++) out.methane[y * 2 + j] += l.G[i];
        for (let i = 0; i < n; i++) {
          const h = mobileThickness(l.S[i], l.hMax[i], R);
          out.S[j][y * n + i] = l.S[i]; out.h[j][y * n + i] = h; out.hMax[j][y * n + i] = l.hMax[i];
          if (j === 0) { mobile += h; residual += l.S[i] - h; } else leaked += l.S[i];
        }
      });
      out.inventory.set([mobile, residual, leaked, injected], y * 4);
    };
    const rate = injectedVolume / (injectionYears * HERO_YEAR);
    record(0);
    for (let y = 1; y <= years; y++) {
      const flow = new Float64Array(nF), gasFlow = new Float64Array(nF);
      // Overpressure at each fault, held at the year's midpoint, as a height of CO2 column.
      const over = sec.leak.map(f => overpressure(f.distance, y - 0.5, injectionYears) / BAR_PER_HEAD);
      let t = 0, sweep = 0;
      while (t < HERO_YEAR - 1e-12) {
        let peak = 0;
        for (const l of L) for (let i = 0; i < n; i++) peak = Math.max(peak, mobileThickness(l.S[i], l.hMax[i], R), l.G[i] * GAS_MOBILITY);
        // Explicit stability: K h dt stays below 0.45 (dx = 1 in solver units).
        const dt = Math.min(HERO_YEAR - t, 0.02, 0.45 / (K * peak + 1e-9));
        L.forEach(l => transport(l, dt, sweep % 2 === 1));
        sec.faultCells.forEach(cells => L.forEach((l, j) => {
          const k = cells[j];
          if (!(k > 0 && k < n)) return;
          const roofL = l.roofL[k] / HERO_UNIT, roofR = l.roofR[k] / HERO_UNIT, { G, S, cap } = l;
          if (G[k - 1] + G[k] > 0) balanceFaultContact(G, k - 1, k, roofL, roofR, Math.max(0, cap[k - 1] - S[k - 1]), Math.max(0, cap[k] - S[k]));
          balanceFaultContact(S, k - 1, k, roofL + G[k - 1], roofR + G[k], cap[k - 1] - G[k - 1], cap[k] - G[k], l.hMax, R);
        }));
        L.forEach(settle);
        // A fault leaks while buoyancy plus overpressure beats its entry pressure. One step never takes more
        // than the mobile CO2 at the fault, nor so much that the potential would drop below zero.
        sec.leak.forEach((fault, i) => {
          const [k, up] = sec.faultCells[i];
          // Methane is the top phase, so it leaves first. The cap lies on the left of its fault.
          const side = k > 0 && L[0].G[k - 1] > L[0].G[k] ? k - 1 : k, column = L[0].G[side];
          if (column > 1e-6) {
            const drive = column + over[i] * BAR_PER_HEAD / GAS_BAR_PER_HEAD - fault.gasEntryHead;
            const out = Math.min(column, drive, faultFlux(fault.conductance * GAS_MOBILITY, drive, fault.caprock) * dt);
            if (out > 0) {
              const went = out - deposit(L[1], up, out, 'G');
              L[0].G[side] -= went; gasFlow[i] += went; L[1].gas = true;
            }
            return;
          }
          const h = mobileThickness(L[0].S[k], L[0].hMax[k], R);
          const psi = h + over[i] - fault.entryHead;
          const want = Math.min(Math.min(h, psi) * (1 - R), faultFlux(fault.conductance, psi, fault.caprock) * dt);
          if (!(want > 0)) return;
          const moved = want - deposit(L[1], up, want);
          L[0].S[k] -= moved;
          flow[i] += moved;
        });
        if (y <= injectionYears) {
          HERO_WEIGHTS.forEach((w, j) => {
            const amount = rate * dt * w / 1.2;
            const rest = deposit(L[0], sec.wellCell + j - 2, amount);
            injected += amount - rest;
            out.lost += rest;
          });
        }
        L.forEach(settle);
        t += dt; sweep++;
      }
      out.faultFlow.set(Array.from(flow, v => v / HERO_YEAR), y * nF);
      out.gasFlow.set(Array.from(gasFlow, v => v / HERO_YEAR), y * nF);
      record(y);
    }
    return out;
  };

  // Views into one recorded year (no copies), plus the volume each fault has passed so far.
  const frameOf = (run, year) => {
    const y = Math.max(0, Math.min(run.years, Math.round(year))), a = y * run.nodes, b = a + run.nodes;
    const [mobile, residual, leaked, injected] = run.inventory.subarray(y * 4, y * 4 + 4);
    const faultLeaked = new Float64Array(run.faults);
    for (let t = 1; t <= y; t++) for (let i = 0; i < run.faults; i++) faultLeaked[i] += run.faultFlow[t * run.faults + i] * HERO_YEAR;
    return {
      S: run.S[0].subarray(a, b), h: run.h[0].subarray(a, b), hMax: run.hMax[0].subarray(a, b),
      S2: run.S[1].subarray(a, b), h2: run.h[1].subarray(a, b), h2Max: run.hMax[1].subarray(a, b),
      faultFlow: run.faultFlow.subarray(y * run.faults, (y + 1) * run.faults), faultLeaked,
      inventory: { mobile, residual, leaked, injected },
      // Methane: its thickness in the two aquifers, its flow up each fault, and the volumes in the cap and in the upper aquifer.
      g: run.G[0].subarray(a, b), g2: run.G[1].subarray(a, b), gasFlow: run.gasFlow.subarray(y * run.faults, (y + 1) * run.faults),
      methane: { cap: run.methane[y * 2], leaked: run.methane[y * 2 + 1] },
    };
  };

  // What the label beside a leaking fault says: which fault, and the terms of its driving potential in bar
  // (CO2 buoyancy, injection overpressure, entry pressure).
  // A steady leak drains the column until buoyancy plus overpressure sits at the entry pressure: 'held'.
  const leakReadout = (g, sec, frame, year, injectionYears = 30) => {
    let i = -1;
    frame.faultFlow.forEach((v, j) => { if (v > 0 && (i < 0 || v > frame.faultFlow[i])) i = j; });
    if (i < 0) return null;
    const tenth = v => Math.round(v * 10) / 10;
    const buoyancy = tenth(frame.h[sec.faultCells[i][0]] * BAR_PER_HEAD);
    const over = tenth(overpressure(sec.leak[i].distance, year, injectionYears));
    const entry = tenth(g.faults[i].entryPressure);
    return { fault: i, state: buoyancy + over > entry + 1e-9 ? 'above' : 'held', buoyancy, overpressure: over, entry };
  };

  const depthToY = metres => HERO_DEPTH.breakY + (metres - HERO_DEPTH.breakDepth) / HERO_DEPTH.metresPerUnit;
  const depthTicks = () => [1000, 1500, 2000];
  // Horizontal metres per pixel over vertical metres per pixel of the rendered section.
  const exaggeration = (widthPx, heightPx) =>
    Math.max(1, Math.round((HERO_DEPTH.sectionWidth / widthPx) / (HERO_DEPTH.metresPerUnit * 580 / heightPx)));
  // Playback speed in simulated years per second: slow while injecting, eased up to fast migration.
  const yearsPerSecond = (year, injectionYears = 30) => {
    const t = Math.max(0, Math.min(1, (year - injectionYears) / 10));
    return 3 + 97 * t * t * (3 - 2 * t);
  };

  return { randomGeology, capRockBaseProfile, stratumBaseProfile, getStratumFaultIntersection,
    getFaultIntersection, stratumY, stratumBaseProfile, capRockY, layerThicknessAt, balanceFaultContact,
    mobileThickness, storedVolume, section, simulate, frameOf, leakReadout,
    faultFlux, overpressure, percent, BAR_PER_HEAD, GAS_BAR_PER_HEAD,
    HERO_DEPTH, depthToY, depthTicks, exaggeration, yearsPerSecond };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = HeroGeology;
