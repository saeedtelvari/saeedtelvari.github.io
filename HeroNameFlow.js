// The name in the hero is a small reservoir. The letters are sand, and the gaps between them are tight rock.
// The apostrophe is the well. A two-phase flow model gives the time when the injected fluid reaches each point of the letters.
// This file has no DOM code. The page and hero-name-worker.js use it.
const heroNameRandom = seed => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
// The log of the permeability, about -1 to 1: long wavy beds, with short clusters of grains. `cell` is in units of a 64 px name.
const heroNameRock = (nx, ny, cell, seed) => {
  const random = heroNameRandom(seed);
  const table = Float32Array.from({ length: 4096 }, () => random() * 2 - 1);
  const at = (i, j) => table[(j & 63) * 64 + (i & 63)];
  const noise = (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
    const a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
  const phase = random() * 6, rock = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = i * cell, y = j * cell + 5 * Math.sin(x / 90 + phase);
    rock[j * nx + i] = 0.75 * noise(x / 46, y / 5.5) + 0.6 * noise(x / 9 + 20, y / 7 + 9);
  }
  return rock;
};
const HERO_NAME_MAX_STEPS = 4000;
// The pressure comes from Darcy's law at each few steps (conjugate gradients). The saturation moves upwind.
// `cover` is the share of ink in each cell, and `wells` are the injection cells. The two ends of the name are the producers.
// A producer shuts when the fluid reaches it, so the rest of the letters fill.
// The result is the arrival at each cell: the share of the letters that was full at that moment, 0 to 1.
const heroNameSolve = ({ nx, ny, cover, rock, wells, contrast = 1.8, tight = 0.05, ratio = 15, front = 0.3, stop = 0.985, every = 6, cfl = 0.8 }) => {
  const n = nx * ny, make = () => new Float64Array(n);
  const K = make(), S = make(), P = make(), lam = make(), tx = make(), ty = make(), diag = make(), feed = make(), drain = make();
  const r = make(), z = make(), d = make(), q = make(), fw = make(), dS = make(), out = make();
  const step = new Int32Array(n).fill(-1), curve = [], producers = [];
  let total = 0, full = 0, open = 0, changed = true;
  for (let c = 0; c < n; c++) { K[c] = tight + (Math.exp(contrast * rock[c]) - tight) * cover[c] * cover[c]; total += cover[c]; }
  for (const c of wells) feed[c] = 4;
  for (let j = 0; j < ny; j++) for (const c of [j * nx, j * nx + nx - 1]) { producers.push(c); drain[c] = 4; }
  const mobility = s => ratio * s * s + (1 - s) * (1 - s);
  const multiply = (v, o) => {
    for (let c = 0; c < n; c++) {
      let sum = diag[c] * v[c];
      if (tx[c]) sum -= tx[c] * v[c + 1];
      if (c && tx[c - 1]) sum -= tx[c - 1] * v[c - 1];
      if (ty[c]) sum -= ty[c] * v[c + nx];
      if (c >= nx) sum -= ty[c - nx] * v[c - nx];
      o[c] = sum;
    }
  };
  const solvePressure = () => {
    for (let c = 0; c < n; c++) lam[c] = K[c] * mobility(S[c]);
    for (let c = 0; c < n; c++) {
      tx[c] = (c + 1) % nx ? 2 * lam[c] * lam[c + 1] / (lam[c] + lam[c + 1]) : 0;
      ty[c] = c + nx < n ? 2 * lam[c] * lam[c + nx] / (lam[c] + lam[c + nx]) : 0;
    }
    for (let c = 0; c < n; c++) diag[c] = tx[c] + ty[c] + (c ? tx[c - 1] : 0) + (c >= nx ? ty[c - nx] : 0) + feed[c] + drain[c];
    multiply(P, q);
    let rz = 0, size = 0;
    for (let c = 0; c < n; c++) { r[c] = feed[c] - q[c]; z[c] = r[c] / diag[c]; d[c] = z[c]; rz += r[c] * z[c]; size += feed[c] * feed[c] / diag[c]; }
    for (let k = 0; k < 400 && rz > 1e-6 * size; k++) {
      multiply(d, q);
      let dq = 0, next = 0;
      for (let c = 0; c < n; c++) dq += d[c] * q[c];
      const a = rz / dq;
      for (let c = 0; c < n; c++) { P[c] += a * d[c]; r[c] -= a * q[c]; z[c] = r[c] / diag[c]; next += r[c] * z[c]; }
      const b = next / rz;
      rz = next;
      for (let c = 0; c < n; c++) d[c] = z[c] + b * d[c];
    }
  };
  const move = (a, b, u) => {
    const w = u * (u > 0 ? fw[a] : fw[b]);
    dS[a] -= w; dS[b] += w;
    if (u > 0) out[a] += u; else out[b] -= u;
  };
  for (let k = 0; k < HERO_NAME_MAX_STEPS; k++) {
    if (changed || k % every === 0) { changed = false; solvePressure(); }
    for (let c = 0; c < n; c++) { fw[c] = ratio * S[c] * S[c] / mobility(S[c]); dS[c] = 0; out[c] = 0; }
    for (let c = 0; c < n; c++) { if (tx[c]) move(c, c + 1, tx[c] * (P[c] - P[c + 1])); if (ty[c]) move(c, c + nx, ty[c] * (P[c] - P[c + nx])); }
    for (const c of wells) dS[c] += feed[c] * (1 - P[c]);
    for (const c of producers) { const u = drain[c] * P[c]; dS[c] -= u * fw[c]; out[c] += u; }
    let dt = Infinity;
    for (let c = 0; c < n; c++) if (S[c] > 0.001 || dS[c] > 0) { const speed = Math.max(out[c], Math.abs(dS[c])); if (speed > 0) dt = Math.min(dt, cfl / speed); }
    if (dt === Infinity) break;
    for (let c = 0; c < n; c++) {
      S[c] = Math.min(1, Math.max(0, S[c] + dt * dS[c]));
      if (step[c] < 0 && S[c] > front) { step[c] = k; full += cover[c]; }
    }
    curve.push(full / total);
    open = 0;
    for (const c of producers) if (drain[c]) { if (S[c] > front) { drain[c] = 0; changed = true; } else open++; }
    if (!open || full >= stop * total) break;
  }
  const arrival = Float32Array.from(step, k => (k < 0 ? 2 : curve[k]));
  // The flow leaves some sand behind. The wet sand next to it soaks it, one row of cells at a time, until the letters are full.
  for (let edge = true; edge;) {
    edge = [];
    for (let c = 0; c < n; c++) {
      if (arrival[c] < 2) continue;
      const x = c % nx;
      if ((x && arrival[c - 1] < 2) || (x < nx - 1 && arrival[c + 1] < 2) || (c >= nx && arrival[c - nx] < 2) || (c + nx < n && arrival[c + nx] < 2)) edge.push(c);
    }
    if (!edge.length) break;
    for (const c of edge) full += cover[c];
    for (const c of edge) arrival[c] = Math.min(1, full / total);
  }
  return arrival;
};
// Give the cells at the edge of the letters the values of the ink next to them. Then a smooth sample has no false edges.
const heroNameSpread = (values, cover, nx, ny, rounds = 3) => {
  let a = Float32Array.from(values), known = Uint8Array.from(cover, c => (c > 0.35 ? 1 : 0));
  for (let round = 0; round < rounds; round++) {
    const b = a.slice(), next = known.slice();
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = j * nx + i;
      if (known[c]) continue;
      let sum = 0, count = 0;
      for (let y = Math.max(0, j - 1); y <= Math.min(ny - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(nx - 1, i + 1); x++) {
        if (known[y * nx + x]) { sum += a[y * nx + x]; count++; }
      }
      if (count) { b[c] = sum / count; next[c] = 1; }
    }
    a = b; known = next;
  }
  return a;
};
// A smooth value of a cell field at a point, in cells.
const heroNameSample = (field, nx, ny, x, y) => {
  x = Math.max(0, Math.min(nx - 1.001, x - 0.5));
  y = Math.max(0, Math.min(ny - 1.001, y - 0.5));
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, c = j * nx + i;
  return (field[c] * (1 - u) + field[c + 1] * u) * (1 - v) + (field[c + nx] * (1 - u) + field[c + nx + 1] * u) * v;
};
if (typeof module !== 'undefined' && module.exports) module.exports = { heroNameRock, heroNameSolve, heroNameSpread, heroNameSample };
