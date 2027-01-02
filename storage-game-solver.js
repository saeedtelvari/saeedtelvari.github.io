// storage-game-solver.js — the numerical solver of the game "Run the storage site". No DOM.
// It has the same equations as ve2d-model.js, without methane and without leaky faults:
// two fluids with a sharp interface, compressible pressure, convective dissolution and fault
// multipliers. It adds several wells with free rates. Load ve2d-model.js first.
//
//   space      cells of 62.5 m (320 x 192). Each cell has links to 8 neighbours. In even rock
//              a face link has 2/3 and a diagonal link has 1/6 of the conductance, so the
//              first error term has no direction. A face link along an edge row has 5/6.
//   pressure   backward Euler. Conjugate gradients in 64 bits with one multigrid V-cycle in
//              32 bits as the preconditioner. The number of steps does not grow with the grid.
//   transport  explicit, with the exact monotone step limit, on the cells near CO2 only.
//
// Each hot loop (a "kernel") is here two times: in plain JavaScript and in WebAssembly with
// SIMD. A small assembler in this file makes the module when the game starts. The two do the
// same operations in the same order, so they give the same bits. A computer without SIMD
// runs the JavaScript and shows the same game.
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = factory(node ? require('./ve2d-model.js') : root.VE2D);
  if (node) module.exports = api;
  root.StorageGameSolver = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (VE2D) {
  const { YEAR, BAR, MD, LX, LY, GRAVITY } = VE2D;
  const fr = Math.fround;

  // A column thinner than a micrometre does not move, as in ve2d-model.js.
  const H_EPS = 1e-6;
  // A cell with less CO2 than this (m of CO2 volume) does not make its block active. It is
  // the rounding rest of a cell that dissolved all it got.
  const S_MIN = 1e-9;
  // Added to a sum of mobilities so that a link with none of both gives 0, not 0/0.
  const TINY = 1e-30;
  // The part of the largest monotone time step that the transport takes.
  const CFL = 0.9;
  // The largest number of base steps in one super step: 4, 2 or 1.
  const TOP = 4;
  // The radius of the cell that has the pressure of a well, as a part of the cell size. It
  // comes from the Green function of this stencil. The five-point stencil has 0.198506.
  const WELL_RADIUS = 0.162079;
  // Within this distance (m) of a well, CO2 is in the whole thickness: the flow is too fast
  // there for CO2 to rise. The radial solution of the tests has the same zone.
  const WELL_ZONE = 2;
  // A stored year keeps the pressure on blocks of BLOCK x BLOCK cells. A trail thinner than
  // TRAIL_MIN (m) of a cell without CO2 does not go into it.
  const BLOCK = 4;
  const TRAIL_MIN = 1e-4;
  // The mean of ln r over a square of side 1 around its centre, less ln of the well radius of
  // the stencil. It links the mean column of a well cell to the column at the well radius.
  const CELL_MEAN = Math.LN2 / 2 + Math.PI / 4 - 1.5 - Math.LN2 - Math.log(WELL_RADIUS);
  const WELL_BORE = 0.1;
  // The multiplier of a fault is its effect on a link of this length, the cell of the VE
  // simulator. On shorter links the same added resistance stays, so the fault does not
  // become more open when the cells become smaller.
  const FAULT_LENGTH = 250;
  // The damping of the smoother, and the number of extra sweeps at a fault.
  const OMEGA = 0.9;
  const BAND_SWEEPS = 2;
  // The pressure solve ends when one more V-cycle would change no cell by more than this.
  const PRESSURE_TOL = 500; // Pa

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  // ------------------------------------------------------------------ assembler

  // A small assembler for the WebAssembly binary format: only what the kernels need.
  const I32 = 0x7f, F64 = 0x7c, V128 = 0x7b;
  const uleb = (value, out) => {
    do {
      let byte = value & 0x7f;
      value >>>= 7;
      if (value) byte |= 0x80;
      out.push(byte);
    } while (value);
  };
  const sleb = (value, out) => {
    for (;;) {
      const byte = value & 0x7f;
      value >>= 7;
      if ((value === 0 && !(byte & 0x40)) || (value === -1 && (byte & 0x40))) { out.push(byte); return; }
      out.push(byte | 0x80);
    }
  };

  const OPS = {
    add32: [0x6a], sub32: [0x6b], mul32: [0x6c], and32: [0x71], or32: [0x72], xor32: [0x73], shr32: [0x76],
    lt32: [0x48], ge32: [0x4e], ne32: [0x47], shl32: [0x74], max1f: [0x97], min1f: [0x96], minF: [0xa4], maxF: [0xa5], addF: [0xa0], promoteF: [0xbb], demoteF: [0xb6],
    negF: [0x9a], divF: [0xa3], ltF: [0x63], pick: [0x1b],
    when: [0x04, 0x40], other: [0x05], end: [0x0b], block: [0x02, 0x40], loop: [0x03, 0x40]
  };
  const SIMD = {
    splat4: 0x13, splat2: 0x14,
    gt4: 0x44, le4: 0x45, ge4: 0x46, lt2: 0x49, gt2: 0x4a, ge2: 0x4c,
    and: 0x4e, andnot: 0x4f, or: 0x50, select: 0x52, anyTrue: 0x53,
    demote2: 0x5e, promote2: 0x5f,
    abs4: 0xe0, add4: 0xe4, sub4: 0xe5, mul4: 0xe6, div4: 0xe7,
    // pmin(a, b) is b < a ? b : a, and pmax(a, b) is a < b ? b : a: one instruction each. The
    // plain min and max of WebAssembly have rules for NaN and signed zeros that cost much more.
    min4: 0xea, max4: 0xeb,
    abs2: 0xec, neg2: 0xed, add2: 0xf0, sub2: 0xf1, mul2: 0xf2, div2: 0xf3, min2: 0xf6, max2: 0xf7
  };

  // One function: parameters, locals and code. Each method adds instructions.
  const createFunc = (params, result) => {
    const code = [];
    const locals = [];
    const f = {
      params, result, locals, code,
      local(type) { locals.push(type); return params.length + locals.length - 1; },
      i() { return f.local(I32); },
      v() { return f.local(V128); },
      get(i) { code.push(0x20); uleb(i, code); return f; },
      set(i) { code.push(0x21); uleb(i, code); return f; },
      tee(i) { code.push(0x22); uleb(i, code); return f; },
      int(v) { code.push(0x41); sleb(v, code); return f; },
      num(v) { code.push(0x44); code.push(...new Uint8Array(new Float64Array([v]).buffer)); return f; },
      br(depth) { code.push(0x0c); uleb(depth, code); return f; },
      brIf(depth) { code.push(0x0d); uleb(depth, code); return f; },
      simd(op) { code.push(0xfd); uleb(op, code); return f; },
      // Memory: the alignment is a hint only, and the offset is a constant.
      load(off) { code.push(0xfd, 0x00, 0x04); uleb(off, code); return f; },
      store(off) { code.push(0xfd, 0x0b, 0x04); uleb(off, code); return f; },
      load2f(off) { code.push(0xfd, 0x5d, 0x03); uleb(off, code); return f; }, // two floats, in the low half
      store2f(off) { code.push(0xfd, 0x5b, 0x03); uleb(off, code); code.push(0); return f; },
      loadInt(off) { code.push(0x28, 0x02); uleb(off, code); return f; },
      storeInt(off) { code.push(0x36, 0x02); uleb(off, code); return f; },
      storeDouble(off) { code.push(0x39, 0x03); uleb(off, code); return f; },
      lane4(lane) { code.push(0xfd, 0x1f, lane); return f; },
      lane2(lane) { code.push(0xfd, 0x21, lane); return f; },
      shuffle(lanes) { // lanes of 32 bits: 0 to 3 from the first vector, 4 to 7 from the second
        code.push(0xfd, 0x0d);
        for (const lane of lanes) for (let k = 0; k < 4; k++) code.push(4 * lane + k);
        return f;
      },
      vec4(v) { code.push(0xfd, 0x0c, ...new Uint8Array(new Float32Array([v, v, v, v]).buffer)); return f; },
      vec2(v) { code.push(0xfd, 0x0c, ...new Uint8Array(new Float64Array([v, v]).buffer)); return f; },
      // for (i = start; i < end; i += step). A start or an end can be a local.
      for(i, start, end, step, body) {
        if (typeof start === 'number') f.int(start); else f.get(start.local);
        f.set(i).block().loop().get(i);
        if (typeof end === 'number') f.int(end); else f.get(end.local);
        f.ge32().brIf(1);
        body();
        return f.get(i).int(step).add32().set(i).br(0).end().end();
      }
    };
    for (const [name, bytes] of Object.entries(OPS)) f[name] = () => { code.push(...bytes); return f; };
    for (const [name, op] of Object.entries(SIMD)) f[name] = () => f.simd(op);
    return f;
  };

  // The module imports one memory and exports the functions by name.
  const encodeModule = funcs => {
    const text = name => [name.length, ...Array.from(name, ch => ch.charCodeAt(0))];
    const vector = items => { const out = []; uleb(items.length, out); for (const item of items) for (const b of item) out.push(b); return out; };
    const section = (id, body) => { const out = [id]; uleb(body.length, out); for (const b of body) out.push(b); return out; };
    const names = Object.keys(funcs);
    const index = k => { const out = []; uleb(k, out); return out; };
    const types = names.map(n => [0x60, ...vector(funcs[n].params.map(t => [t])), ...vector(funcs[n].result ? [[funcs[n].result]] : [])]);
    const codes = names.map(n => {
      const { locals, code } = funcs[n];
      const body = vector(locals.map(type => [1, type])).concat(code, [0x0b]);
      const out = [];
      uleb(body.length, out);
      return out.concat(body);
    });
    return new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0,
      ...section(1, vector(types)), ...section(2, vector([[...text('env'), ...text('memory'), 0x02, 0x00, 0x01]])),
      ...section(3, vector(names.map((n, k) => index(k)))),
      ...section(7, vector(names.map((n, k) => [...text(n), 0x00, ...index(k)]))), ...section(10, vector(codes))]);
  };

  // A smallest module with a SIMD instruction. A browser that refuses it gets the JavaScript.
  const supportsSimd = () => {
    if (typeof WebAssembly !== 'object') return false;
    const f = createFunc([], null);
    f.vec4(1).vec4(1).add4().int(0).code.push(0x1a, 0x1a);
    try { return WebAssembly.validate(encodeModule({ probe: f })); } catch (error) { return false; }
  };

  // ------------------------------------------------------------------ layout

  // A grid has a pad of 4 columns on each side and of one row below and above. So each kernel
  // runs on whole vectors of 4 cells, and a link to a cell outside the grid has no flow.
  const PAD = 4;
  const gridShape = (nx, ny) => {
    const nxp = Math.ceil(nx / 4) * 4;
    const S = nxp + 2 * PAD;
    return { nx, ny, nxp, S, size: S * (ny + 3), index: (i, j) => (j + 1) * S + PAD + i };
  };
  // The offsets of the four links that a cell owns: east, north, north-east, north-west.
  const linkOffsets = S => [1, S, S + 1, S - 1];
  const LINK_STEPS = [[1, 0], [0, 1], [1, 1], [-1, 1]];
  // For a row of a grid: the index of its first cell.
  const rowStart = (L, j) => (j + 1) * L.S + PAD;

  // The byte offsets of all arrays in one memory. The starts differ by some cache lines, so
  // that the rows of many arrays do not use the same places in the first cache.
  const layoutFor = (nx, ny) => {
    const levels = [gridShape(nx, ny)];
    for (let w = nx, h = ny; w % 2 === 0 && h % 2 === 0 && w > 5 && h > 3;) levels.push(gridShape(w /= 2, h /= 2));
    let top = 1 << 16;
    let count = 0;
    const arrays = [];
    const alloc = (length, Type) => {
      const offset = top + 192 * (count++ % 16);
      top = Math.ceil((offset + length * Type.BYTES_PER_ELEMENT) / 64) * 64;
      const entry = { offset, length, Type };
      arrays.push(entry);
      return entry;
    };
    const many = (length, Type, names) => Object.fromEntries(names.map(name => [name, alloc(length, Type)]));
    const N = levels[0].size;
    const level = levels.map((L, l) => many(L.size, Float32Array, l === 0
      ? ['W0', 'W1', 'W2', 'W3', 'D', 'iD', 'iO', 'x', 'y', 'b', 'r']
      : ['W0', 'W1', 'D', 'iD', 'iO', 'x', 'y', 'b', 'r', 'sumH', 'bd']));
    const fine = {
      ...many(N, Float64Array, ['s', 'hMax', 'h', 'md', 'pPrev', 'dia', 'rhs', 'p', 'res', 'dir', 'q', 'net']),
      ...many(N, Float32Array, ['h32', 'H32', 'lamT', 'lamG', 'brine', 'frac', 'dfrac', 'per', 'rate', 'dz0', 'dz1', 'dz2', 'dz3', 'T0', 'T1', 'T2', 'T3',
        'G0', 'G1', 'G2', 'G3', 'U0', 'U1', 'U2', 'U3', 'CX', 'CY'])
    };
    const scratch = alloc(8, Float64Array);
    const row = alloc(2 * levels[0].S + 32, Float32Array);
    // One bit for each block of 4 cells with CO2, in words of 32 blocks for each row.
    const words = Math.ceil(nx / 128);
    // The blocks with CO2, those with a period of 1, and those with a period of 1 or 2.
    const flags = alloc(ny * words, Int32Array), fast = alloc(ny * words, Int32Array), middle = alloc(ny * words, Int32Array);
    // Run lists: 3 for the links that are due, 2 for the cells that end a base step.
    const runSpace = 3 * (nx * ny / 8 + 2 * ny);
    const runs = alloc(5 * runSpace, Int32Array);
    fine.runList = runs.offset;
    fine.flag = flags.offset;
    fine.fast = fast.offset;
    fine.middle = middle.offset;
    return { levels, level, fine, scratch, row, flags, fast, middle, runs, runSpace, arrays, words, bytes: top + (1 << 16) };
  };

  // ------------------------------------------------------------------ kernels: multigrid

  // Each maker gives the JavaScript kernel (on the typed arrays of one memory) and the
  // WebAssembly function (on the byte offsets). In the JavaScript kernels fr() rounds to 32
  // bits as the SIMD lanes do.

  // Loops over all cells of a grid, 4 at a time, with p = the byte offset of the cell.
  const cells4 = (f, L, body) => {
    const j = f.i(), i = f.i(), p = f.i();
    f.int((L.S + PAD) * 4).set(p);
    f.for(j, 0, L.ny, 1, () => {
      f.for(i, 0, L.nxp, 4, () => {
        body(p);
        f.get(p).int(16).add32().set(p);
      });
      f.get(p).int(2 * PAD * 4).add32().set(p);
    });
  };

  // The sum of W·x over the neighbours of a cell, for a 9-point or a 5-point grid.
  const offSum = (f, p, A, S, nine) => {
    const term = (w, dw, dx) => f.get(p).load(w.offset + 4 * dw).get(p).load(A.x.offset + 4 * dx).mul4();
    term(A.W0, 0, 1);
    term(A.W0, -1, -1); f.add4();
    term(A.W1, 0, S); f.add4();
    term(A.W1, -S, -S); f.add4();
    if (nine) {
      term(A.W2, 0, S + 1); f.add4();
      term(A.W2, -S - 1, -S - 1); f.add4();
      term(A.W3, 0, S - 1); f.add4();
      term(A.W3, -S + 1, -S + 1); f.add4();
    }
  };
  const offSumJs = (V, x, c, S, nine) => {
    const { W0, W1 } = V;
    let v = fr(fr(W0[c] * x[c + 1]) + fr(W0[c - 1] * x[c - 1]));
    v = fr(v + fr(W1[c] * x[c + S]));
    v = fr(v + fr(W1[c - S] * x[c - S]));
    if (nine) {
      const { W2, W3 } = V;
      v = fr(v + fr(W2[c] * x[c + S + 1]));
      v = fr(v + fr(W2[c - S - 1] * x[c - S - 1]));
      v = fr(v + fr(W3[c] * x[c + S - 1]));
      v = fr(v + fr(W3[c - S + 1] * x[c - S + 1]));
    }
    return v;
  };

  // First part of the smoother: x = iO·b, and then r = b - A x. With part 'both' it is one
  // pass: x runs one row ahead of r.
  const preSmooth = (L, A, nine, part) => {
    const S = L.S;
    const js = V => {
      const { x, b, iO, D, r } = V;
      const first = j => { for (let c = rowStart(L, j), end = c + L.nxp; c < end; c++) x[c] = iO[c] * b[c]; };
      const rest = j => {
        for (let c = rowStart(L, j), end = c + L.nxp; c < end; c++) r[c] = fr(fr(b[c] - fr(D[c] * x[c])) + offSumJs(V, x, c, S, nine));
      };
      if (part === 'both') {
        first(0);
        for (let j = 0; j < L.ny; j++) { if (j + 1 < L.ny) first(j + 1); rest(j); }
      } else if (part === 'first') for (let j = 0; j < L.ny; j++) first(j);
      else for (let j = 0; j < L.ny; j++) rest(j);
    };
    const wasm = () => {
      const f = createFunc([], null);
      const j = f.i(), i = f.i(), p = f.i(), q = f.i();
      const firstRow = at => {
        f.for(i, 0, L.nxp, 4, () => {
          f.get(at).get(at).load(A.iO.offset).get(at).load(A.b.offset).mul4().store(A.x.offset);
          f.get(at).int(16).add32().set(at);
        });
        f.get(at).int(2 * PAD * 4).add32().set(at);
      };
      const restRow = () => {
        f.for(i, 0, L.nxp, 4, () => {
          f.get(p).get(p).load(A.b.offset).get(p).load(A.D.offset).get(p).load(A.x.offset).mul4().sub4();
          offSum(f, p, A, S, nine);
          f.add4().store(A.r.offset);
          f.get(p).int(16).add32().set(p);
        });
        f.get(p).int(2 * PAD * 4).add32().set(p);
      };
      f.int((S + PAD) * 4).set(p);
      if (part === 'both') {
        f.int((S + PAD) * 4).set(q);
        firstRow(q);
        f.for(j, 0, L.ny, 1, () => {
          f.get(j).int(L.ny - 1).lt32().when();
          firstRow(q);
          f.end();
          restRow();
        });
      } else if (part === 'first') f.for(j, 0, L.ny, 1, () => firstRow(p));
      else f.for(j, 0, L.ny, 1, restRow);
      return f;
    };
    return { js, wasm };
  };

  // Last part of the smoother: y = x + iO·(b - A x).
  const postSmooth = (L, A, nine) => {
    const S = L.S;
    const js = V => {
      const { x, y, b, iO, D } = V;
      for (let j = 0; j < L.ny; j++) {
        for (let c = rowStart(L, j), end = c + L.nxp; c < end; c++) {
          y[c] = x[c] + fr(iO[c] * fr(fr(b[c] - fr(D[c] * x[c])) + offSumJs(V, x, c, S, nine)));
        }
      }
    };
    const wasm = () => {
      const f = createFunc([], null);
      cells4(f, L, p => {
        f.get(p).get(p).load(A.x.offset).get(p).load(A.iO.offset);
        f.get(p).load(A.b.offset).get(p).load(A.D.offset).get(p).load(A.x.offset).mul4().sub4();
        offSum(f, p, A, S, nine);
        f.add4().mul4().add4().store(A.y.offset);
      });
      return f;
    };
    return { js, wasm };
  };

  // Restriction: the transpose of bilinear interpolation. First in y into one row of the
  // fine width, then in x. The caller mirrors the residual at the edges before.
  const restrict = (F, A, C, B, scratch) => {
    const S = F.S;
    const js = V => {
      const r = V.r, b = V.cb, v = V.row;
      for (let J = 0; J < C.ny; J++) {
        const low = rowStart(F, 2 * J) - PAD;
        for (let k = 0; k < S; k++) {
          const c = low + k;
          v[k] = fr(fr(0.75 * fr(r[c] + r[c + S])) + fr(0.25 * fr(r[c - S] + r[c + 2 * S])));
        }
        const out = rowStart(C, J);
        for (let I = 0; I < C.nxp; I++) {
          const k = PAD + 2 * I;
          b[out + I] = fr(0.75 * fr(v[k] + v[k + 1])) + fr(0.25 * fr(v[k - 1] + v[k + 2]));
        }
      }
    };
    const wasm = () => {
      const f = createFunc([], null);
      const J = f.i(), i = f.i(), p = f.i(), q = f.i(), t = f.i();
      const a = f.v(), b = f.v(), am = f.v(), bm = f.v(), ap = f.v(), bp = f.v();
      const EVEN = [0, 2, 4, 6], ODD = [1, 3, 5, 7];
      f.for(J, 0, C.ny, 1, () => {
        // p: the fine row 2J at its left pad. t: the scratch row.
        f.get(J).int(2 * S * 4).mul32().int(S * 4).add32().set(p);
        f.int(scratch.offset).set(t);
        f.for(i, 0, S, 4, () => {
          f.get(t);
          f.get(p).load(A.r.offset).get(p).load(A.r.offset + 4 * S).add4().vec4(0.75).mul4();
          f.get(p).load(A.r.offset - 4 * S).get(p).load(A.r.offset + 8 * S).add4().vec4(0.25).mul4();
          f.add4().store(0);
          f.get(p).int(16).add32().set(p);
          f.get(t).int(16).add32().set(t);
        });
        f.get(J).int(C.S * 4).mul32().int((C.S + PAD) * 4).add32().set(q);
        f.int(scratch.offset + 4 * PAD).set(t);
        f.for(i, 0, C.nxp, 4, () => {
          f.get(t).load(0).set(a).get(t).load(16).set(b);
          f.get(t).int(4).sub32().load(0).set(am).get(t).load(12).set(bm);
          f.get(t).load(8).set(ap).get(t).load(24).set(bp);
          f.get(q);
          f.get(a).get(b).shuffle(EVEN).get(a).get(b).shuffle(ODD).add4().vec4(0.75).mul4();
          f.get(am).get(bm).shuffle(EVEN).get(ap).get(bp).shuffle(EVEN).add4().vec4(0.25).mul4();
          f.add4().store(B.b.offset);
          f.get(t).int(32).add32().set(t);
          f.get(q).int(16).add32().set(q);
        });
      });
      return f;
    };
    return { js, wasm };
  };

  // Prolongation: add the bilinear interpolation of the coarse solution y to the fine x.
  const prolong = (F, A, C, B, scratch) => {
    const count = Math.ceil(F.nxp / 2 / 4) * 4;
    const js = V => {
      const x = V.x, y = V.cy, u = V.row;
      for (let j = 0; j < F.ny; j++) {
        const J = j >> 1;
        const near = rowStart(C, J), far = rowStart(C, (j & 1) ? J + 1 : J - 1);
        for (let I = -1; I <= count; I++) u[PAD + I] = fr(0.75 * y[near + I]) + fr(0.25 * y[far + I]);
        const out = rowStart(F, j);
        for (let I = 0; I < count; I++) {
          const a = fr(0.75 * u[PAD + I]);
          x[out + 2 * I] = x[out + 2 * I] + fr(a + fr(0.25 * u[PAD + I - 1]));
          x[out + 2 * I + 1] = x[out + 2 * I + 1] + fr(a + fr(0.25 * u[PAD + I + 1]));
        }
      }
    };
    const wasm = () => {
      const f = createFunc([], null);
      const j = f.i(), i = f.i(), p = f.i(), n = f.i(), o = f.i(), t = f.i();
      const um = f.v(), u0 = f.v(), up = f.v(), a = f.v(), b = f.v();
      f.for(j, 0, F.ny, 1, () => {
        // n and o: the near and the far coarse row, one column to the left of column 0.
        f.get(j).int(1).shr32().int(C.S * 4).mul32().int((C.S + PAD - 1) * 4).add32().tee(n);
        f.get(j).int(1).and32().int(8 * C.S).mul32().int(4 * C.S).sub32().add32().set(o);
        // u = 0.75 near + 0.25 far, for the coarse columns -1 to count and some more.
        f.int(scratch.offset + 4 * (PAD - 1)).set(t);
        f.for(i, 0, count + 2, 4, () => {
          f.get(t).get(n).load(B.y.offset).vec4(0.75).mul4().get(o).load(B.y.offset).vec4(0.25).mul4().add4().store(0);
          f.get(n).int(16).add32().set(n);
          f.get(o).int(16).add32().set(o);
          f.get(t).int(16).add32().set(t);
        });
        f.get(j).int(F.S * 4).mul32().int((F.S + PAD) * 4).add32().set(p);
        f.int(scratch.offset + 4 * PAD).set(t);
        f.for(i, 0, count, 4, () => {
          f.get(t).int(4).sub32().load(0).set(um).get(t).load(0).set(u0).get(t).load(4).set(up);
          f.get(u0).vec4(0.75).mul4().get(um).vec4(0.25).mul4().add4().set(a);
          f.get(u0).vec4(0.75).mul4().get(up).vec4(0.25).mul4().add4().set(b);
          f.get(p).get(p).load(A.x.offset).get(a).get(b).shuffle([0, 4, 1, 5]).add4().store(A.x.offset);
          f.get(p).get(p).load(A.x.offset + 16).get(a).get(b).shuffle([2, 6, 3, 7]).add4().store(A.x.offset + 16);
          f.get(t).int(16).add32().set(t);
          f.get(p).int(32).add32().set(p);
        });
      });
      return f;
    };
    return { js, wasm };
  };

  // The coarse grids. The conductance of a coarse link is a series path from coarse centre to
  // coarse centre, in each of the two fine rows, so a fault inside a coarse cell still has its
  // effect. From the 9-point fine grid, the flow across one step of a row (CX) or of a column
  // (CY) has half of each diagonal link.
  const crossing9 = (L, A, F) => {
    const S = L.S;
    const js = V => {
      const { W0, W1, W2, W3, CX, CY } = V;
      for (let j = 0; j < L.ny; j++) {
        for (let c = rowStart(L, j), end = c + L.nxp; c < end; c++) {
          CX[c] = fr(W0[c] + fr(0.5 * fr(fr(W2[c] + W2[c - S]) + fr(W3[c + 1] + W3[c + 1 - S]))));
          CY[c] = fr(W1[c] + fr(0.5 * fr(fr(W2[c] + W2[c - 1]) + fr(W3[c] + W3[c + 1]))));
        }
      }
    };
    const wasm = () => {
      const f = createFunc([], null);
      cells4(f, L, p => {
        f.get(p).get(p).load(A.W0.offset);
        f.get(p).load(A.W2.offset).get(p).load(A.W2.offset - 4 * S).add4();
        f.get(p).load(A.W3.offset + 4).get(p).load(A.W3.offset + 4 - 4 * S).add4();
        f.add4().vec4(0.5).mul4().add4().store(F.CX.offset);
        f.get(p).get(p).load(A.W1.offset);
        f.get(p).load(A.W2.offset).get(p).load(A.W2.offset - 4).add4();
        f.get(p).load(A.W3.offset).get(p).load(A.W3.offset + 4).add4();
        f.add4().vec4(0.5).mul4().add4().store(F.CY.offset);
      });
      return f;
    };
    return { js, wasm };
  };
  // X and Y are the crossing conductances of the fine level. acc is the storage term.
  const coarsen = (F, X, Y, C, B) => {
    const S = F.S;
    const series = (t1, t2, t3) => (t2 > 0 ? fr(1 / fr(fr(fr(0.5 / (t1 > 0 ? t1 : t2)) + fr(1 / t2)) + fr(0.5 / (t3 > 0 ? t3 : t2)))) : 0);
    const js = (V, acc64) => {
      const { CX, CY, W0, W1, D, iD, iO, sumH, bd } = V;
      const acc = fr(acc64), omega = fr(OMEGA);
      for (let J = 0; J < C.ny; J++) {
        for (let I = 0, q = rowStart(C, J), a = rowStart(F, 2 * J); I < C.nxp; I++, q++, a += 2) {
          W0[q] = series(CX[a], CX[a + 1], CX[a + 2]) + series(CX[a + S], CX[a + S + 1], CX[a + S + 2]);
          W1[q] = series(CY[a], CY[a + S], CY[a + 2 * S]) + series(CY[a + 1], CY[a + 1 + S], CY[a + 1 + 2 * S]);
        }
      }
      for (let J = 0; J < C.ny; J++) {
        for (let q = rowStart(C, J), end = q + C.nxp; q < end; q++) {
          const d = fr(fr(fr(fr(fr(acc * sumH[q]) + bd[q]) + W0[q]) + W0[q - 1]) + W1[q]) + W1[q - C.S];
          D[q] = d;
          iD[q] = 1 / D[q];
          iO[q] = omega / D[q];
        }
      }
    };
    const wasm = () => {
      const f = createFunc([F64], null);
      const J = f.i(), i = f.i(), a = f.i(), q = f.i();
      const t1 = f.v(), t2 = f.v(), t3 = f.v(), u = f.v(), v = f.v(), w = f.v(), z = f.v(), d = f.v(), vacc = f.v(), sum = f.v();
      const EVEN = [0, 2, 4, 6], ODD = [1, 3, 5, 7];
      f.get(0).demoteF().splat4().set(vacc);
      // leaves the series conductance of t1, t2, t3 on the stack
      const path = () => {
        f.vec4(1);
        f.vec4(0.5).get(t1).get(t2).get(t1).vec4(0).gt4().select().div4();
        f.vec4(1).get(t2).div4().add4();
        f.vec4(0.5).get(t3).get(t2).get(t3).vec4(0).gt4().select().div4().add4();
        f.div4().get(t2).vec4(0).gt4().and();
      };
      // columns 2I, 2I+1 and 2I+2 of one fine row of X, as t1, t2, t3
      const along = row => {
        f.get(a).load(X.offset + row).set(u).get(a).load(X.offset + row + 16).set(v);
        f.get(a).load(X.offset + row + 8).set(w).get(a).load(X.offset + row + 24).set(z);
        f.get(u).get(v).shuffle(EVEN).set(t1).get(u).get(v).shuffle(ODD).set(t2).get(w).get(z).shuffle(EVEN).set(t3);
      };
      // one column of three fine rows of Y, as t1, t2, t3
      const across = (lanes) => {
        [t1, t2, t3].forEach((t, n) => f.get(a).load(Y.offset + 4 * n * S).get(a).load(Y.offset + 4 * n * S + 16).shuffle(lanes).set(t));
      };
      f.for(J, 0, C.ny, 1, () => {
        f.get(J).int(C.S * 4).mul32().int((C.S + PAD) * 4).add32().set(q);
        f.get(J).int(2 * S * 4).mul32().int((S + PAD) * 4).add32().set(a);
        f.for(i, 0, C.nxp, 4, () => {
          f.get(q);
          along(0); path();
          along(4 * S); path();
          f.add4().store(B.W0.offset);
          f.get(q);
          across(EVEN); path();
          across(ODD); path();
          f.add4().store(B.W1.offset);
          f.get(a).int(32).add32().set(a);
          f.get(q).int(16).add32().set(q);
        });
      });
      f.for(J, 0, C.ny, 1, () => {
        f.get(J).int(C.S * 4).mul32().int((C.S + PAD) * 4).add32().set(q);
        f.for(i, 0, C.nxp, 4, () => {
          f.get(vacc).get(q).load(B.sumH.offset).mul4().get(q).load(B.bd.offset).add4();
          f.get(q).load(B.W0.offset).add4().get(q).load(B.W0.offset - 4).add4();
          f.get(q).load(B.W1.offset).add4().get(q).load(B.W1.offset - 4 * C.S).add4().set(d);
          f.get(q).get(d).store(B.D.offset);
          f.get(q).vec4(1).get(d).div4().store(B.iD.offset);
          f.get(q).vec4(OMEGA).get(d).div4().store(B.iO.offset);
          f.get(q).int(16).add32().set(q);
        });
      });
      void sum;
      return f;
    };
    return { js, wasm };
  };

  // ------------------------------------------------------------------ kernels: pressure

  // The pressure matrix and the right side from the columns h. One pass: the links of a row,
  // then its diagonal.
  const assemble = (L, A, F) => {
    const S = L.S, OFF = linkOffsets(S);
    const LINKS = [0, 1, 2, 3];
    const js = (V, tg64, acc, ratio) => {
      const { h32, H32, lamT, lamG, p, pPrev, dia, rhs, D, iD, iO } = V;
      const tg = fr(tg64);
      for (let j = 0; j < L.ny; j++) {
        for (const l of LINKS) {
          const T = V.T[l], dz = V.dz[l], W = V.W[l], G = V.G[l], off = OFF[l];
          for (let c = rowStart(L, j), end = c + L.nxp; c < end; c++) {
            const n = c + off;
            W[c] = T[c] * fr(0.5 * fr(lamT[c] + lamT[n]));
            G[c] = fr(fr(T[c] * fr(0.5 * fr(lamG[c] + lamG[n]))) * tg) * fr(fr(dz[c] + h32[c]) - h32[n]);
          }
        }
        for (let c = rowStart(L, j), end = c + L.nxp; c < end; c++) {
          let d = acc * H32[c];
          // The start guess of the solve: the straight line through the last two solutions.
          const old = p[c];
          p[c] = old + ratio * (old - pPrev[c]);
          pPrev[c] = old;
          let r = d * old;
          for (const l of LINKS) {
            const W = V.W[l], G = V.G[l], off = OFF[l];
            d = d + W[c];
            d = d + W[c - off];
            r = r - G[c];
            r = r + G[c - off];
          }
          dia[c] = d;
          rhs[c] = r;
          D[c] = d;
          iD[c] = 1 / d;
          iO[c] = OMEGA / d;
        }
      }
    };
    const wasm = () => {
      const f = createFunc([F64, F64, F64], null);
      const j = f.i(), i = f.i(), p = f.i(), P = f.i();
      const vtg = f.v(), vacc = f.v(), vratio = f.v(), d = f.v(), r = f.v(), old = f.v();
      const T = [F.T0, F.T1, F.T2, F.T3], dz = [F.dz0, F.dz1, F.dz2, F.dz3], W = [A.W0, A.W1, A.W2, A.W3], G = [F.G0, F.G1, F.G2, F.G3];
      f.get(0).demoteF().splat4().set(vtg).get(1).splat2().set(vacc).get(2).splat2().set(vratio);
      f.int((S + PAD) * 4).set(p);
      f.for(j, 0, L.ny, 1, () => {
        f.get(p).set(P);
        f.for(i, 0, L.nxp, 4, () => {
          for (const l of LINKS) {
            const off = OFF[l] * 4;
            f.get(p).get(p).load(T[l].offset).get(p).load(F.lamT.offset).get(p).load(F.lamT.offset + off).add4().vec4(0.5).mul4().mul4().store(W[l].offset);
            f.get(p).get(p).load(T[l].offset).get(p).load(F.lamG.offset).get(p).load(F.lamG.offset + off).add4().vec4(0.5).mul4().mul4().get(vtg).mul4();
            f.get(p).load(dz[l].offset).get(p).load(F.h32.offset).add4().get(p).load(F.h32.offset + off).sub4().mul4().store(G[l].offset);
          }
          f.get(p).int(16).add32().set(p);
        });
        f.get(p).int(2 * PAD * 4).add32().set(p);
        // The diagonal and the right side, 2 cells at a time in 64 bits. P is the byte offset
        // of the cell in the 32-bit arrays; the 64-bit arrays use 2 P.
        f.for(i, 0, L.nxp, 2, () => {
          f.get(vacc).get(P).load2f(F.H32.offset).promote2().mul2().tee(d);
          f.get(P).get(P).add32().load(F.p.offset).tee(old).mul2().set(r);
          f.get(P).get(P).add32().get(old).get(vratio).get(old).get(P).get(P).add32().load(F.pPrev.offset).sub2().mul2().add2().store(F.p.offset);
          f.get(P).get(P).add32().get(old).store(F.pPrev.offset);
          for (const l of LINKS) {
            const off = OFF[l] * 4;
            f.get(d).get(P).load2f(W[l].offset).promote2().add2().set(d);
            f.get(d).get(P).load2f(W[l].offset - off).promote2().add2().set(d);
            f.get(r).get(P).load2f(G[l].offset).promote2().sub2().set(r);
            f.get(r).get(P).load2f(G[l].offset - off).promote2().add2().set(r);
          }
          f.get(P).get(P).add32().get(d).store(F.dia.offset);
          f.get(P).get(P).add32().get(r).store(F.rhs.offset);
          f.get(P).get(d).demote2().store2f(A.D.offset);
          f.get(P).vec2(1).get(d).div2().demote2().store2f(A.iD.offset);
          f.get(P).vec2(OMEGA).get(d).div2().demote2().store2f(A.iO.offset);
          f.get(P).int(8).add32().set(P);
        });
      });
      return f;
    };
    return { js, wasm };
  };

  // The outer conjugate gradients run in 64 bits on the fine grid. The matrix is the 32-bit
  // links with a 64-bit diagonal. The sums add the even and the odd cells apart, in 2 lanes.

  // (A x) of one cell in JavaScript.
  const applyJs = (V, x, c, S) => {
    const { W0, W1, W2, W3, dia } = V;
    let sum = W0[c] * x[c + 1] + W0[c - 1] * x[c - 1];
    sum = sum + W1[c] * x[c + S];
    sum = sum + W1[c - S] * x[c - S];
    sum = sum + W2[c] * x[c + S + 1];
    sum = sum + W2[c - S - 1] * x[c - S - 1];
    sum = sum + W3[c] * x[c + S - 1];
    sum = sum + W3[c - S + 1] * x[c - S + 1];
    return dia[c] * x[c] - sum;
  };
  // (A x) of the 2 cells at P (P2 = 2 P), left on the stack.
  const applyWasm = (f, P, P2, L, A, F, x) => {
    const S = L.S, W = [A.W0, A.W1, A.W2, A.W3];
    const term = (w, dw, dx) => f.get(P).load2f(w.offset + 4 * dw).promote2().get(P2).load(x.offset + 8 * dx).mul2();
    f.get(P2).load(F.dia.offset).get(P2).load(x.offset).mul2();
    term(W[0], 0, 1);
    term(W[0], -1, -1); f.add2();
    term(W[1], 0, S); f.add2();
    term(W[1], -S, -S); f.add2();
    term(W[2], 0, S + 1); f.add2();
    term(W[2], -S - 1, -S - 1); f.add2();
    term(W[3], 0, S - 1); f.add2();
    term(W[3], -S + 1, -S + 1); f.add2();
    f.sub2();
  };
  // Loops over the fine cells, 2 at a time.
  const cells2 = (f, L, body) => {
    const j = f.i(), i = f.i(), P = f.i(), P2 = f.i();
    f.int((L.S + PAD) * 4).set(P);
    f.for(j, 0, L.ny, 1, () => {
      f.get(P).get(P).add32().set(P2);
      f.for(i, 0, L.nxp, 2, () => {
        body(P, P2);
        f.get(P).int(8).add32().set(P);
        f.get(P2).int(16).add32().set(P2);
      });
      f.get(P).int(2 * PAD * 4).add32().set(P);
    });
  };
  const addLanes = f => { const t = f.v(); f.tee(t).lane2(0).get(t).lane2(1).addF(); };
  const sumJs = (L, body) => {
    let even = 0, odd = 0;
    for (let j = 0; j < L.ny; j++) {
      for (let c = rowStart(L, j), end = c + L.nxp; c < end; c += 2) { even += body(c); odd += body(c + 1); }
    }
    return even + odd;
  };

  // res = rhs - A p, and res rounded to 32 bits as the right side of the V-cycle.
  const residual64 = (L, A, F) => {
    const js = V => {
      const { p, rhs, res, b } = V;
      for (let j = 0; j < L.ny; j++) {
        for (let c = rowStart(L, j), end = c + L.nxp; c < end; c++) b[c] = res[c] = rhs[c] - applyJs(V, p, c, L.S);
      }
    };
    const wasm = () => {
      const f = createFunc([], null);
      const v = f.v();
      cells2(f, L, (P, P2) => {
        f.get(P2).get(P2).load(F.rhs.offset);
        applyWasm(f, P, P2, L, A, F, F.p);
        f.sub2().tee(v).store(F.res.offset);
        f.get(P).get(v).demote2().store2f(A.b.offset);
      });
      return f;
    };
    return { js, wasm };
  };
  // q = A dir, and gives dir·q.
  const apply64 = (L, A, F) => {
    const js = V => {
      const { dir, q } = V;
      return sumJs(L, c => { const v = applyJs(V, dir, c, L.S); q[c] = v; return dir[c] * v; });
    };
    const wasm = () => {
      const f = createFunc([], F64);
      const sum = f.v(), v = f.v();
      cells2(f, L, (P, P2) => {
        f.get(P2);
        applyWasm(f, P, P2, L, A, F, F.dir);
        f.tee(v).store(F.q.offset);
        f.get(sum).get(P2).load(F.dir.offset).get(v).mul2().add2().set(sum);
      });
      f.get(sum);
      addLanes(f);
      return f;
    };
    return { js, wasm };
  };
  // p += alpha dir, res -= alpha q, and res rounded to 32 bits.
  const update64 = (L, A, F) => {
    const js = (V, alpha) => {
      const { p, dir, q, res, b } = V;
      for (let j = 0; j < L.ny; j++) {
        for (let c = rowStart(L, j), end = c + L.nxp; c < end; c++) {
          p[c] = p[c] + alpha * dir[c];
          b[c] = res[c] = res[c] - alpha * q[c];
        }
      }
    };
    const wasm = () => {
      const f = createFunc([F64], null);
      const va = f.v(), v = f.v();
      f.get(0).splat2().set(va);
      cells2(f, L, (P, P2) => {
        f.get(P2).get(P2).load(F.p.offset).get(va).get(P2).load(F.dir.offset).mul2().add2().store(F.p.offset);
        f.get(P2).get(P2).load(F.res.offset).get(va).get(P2).load(F.q.offset).mul2().sub2().tee(v).store(F.res.offset);
        f.get(P).get(v).demote2().store2f(A.b.offset);
      });
      return f;
    };
    return { js, wasm };
  };
  // z is the result y of the V-cycle: gives res·z, and puts max |z| in the scratch.
  const measure = (L, A, F, scratch) => {
    const js = V => {
      const { res, y, out } = V;
      let max = 0;
      const rz = sumJs(L, c => { const z = y[c]; if (Math.abs(z) > max) max = Math.abs(z); return res[c] * z; });
      out[0] = max;
      return rz;
    };
    const wasm = () => {
      const f = createFunc([], F64);
      const sum = f.v(), max = f.v(), z = f.v();
      cells2(f, L, (P, P2) => {
        f.get(P).load2f(A.y.offset).promote2().set(z);
        f.get(max).get(z).abs2().max2().set(max);
        f.get(sum).get(P2).load(F.res.offset).get(z).mul2().add2().set(sum);
      });
      f.int(scratch.offset).get(max).lane2(0).get(max).lane2(1).maxF().storeDouble(0);
      f.get(sum);
      addLanes(f);
      return f;
    };
    return { js, wasm };
  };
  // dir = z + beta dir.
  const direction = (L, A, F) => {
    const js = (V, beta) => {
      const { y, dir } = V;
      for (let j = 0; j < L.ny; j++) {
        for (let c = rowStart(L, j), end = c + L.nxp; c < end; c++) dir[c] = y[c] + beta * dir[c];
      }
    };
    const wasm = () => {
      const f = createFunc([F64], null);
      const vb = f.v();
      f.get(0).splat2().set(vb);
      cells2(f, L, (P, P2) => {
        f.get(P2).get(P).load2f(A.y.offset).promote2().get(vb).get(P2).load(F.dir.offset).mul2().add2().store(F.dir.offset);
      });
      return f;
    };
    return { js, wasm };
  };
  // The total flux of each link from the new pressure: U = W (p - p_neighbour) + G.
  const fluxes = (L, A, F) => {
    const OFF = linkOffsets(L.S);
    const js = V => {
      const { p } = V;
      for (let l = 0; l < 4; l++) {
        const W = V.W[l], G = V.G[l], U = V.U[l], off = OFF[l];
        for (let j = 0; j < L.ny; j++) {
          for (let c = rowStart(L, j), end = c + L.nxp; c < end; c++) U[c] = W[c] * (p[c] - p[c + off]) + G[c];
        }
      }
    };
    const wasm = () => {
      const f = createFunc([], null);
      const W = [A.W0, A.W1, A.W2, A.W3], G = [F.G0, F.G1, F.G2, F.G3], U = [F.U0, F.U1, F.U2, F.U3];
      cells2(f, L, (P, P2) => {
        for (let l = 0; l < 4; l++) {
          f.get(P).get(P).load2f(W[l].offset).promote2().get(P2).load(F.p.offset).get(P2).load(F.p.offset + 8 * OFF[l]).sub2().mul2();
          f.get(P).load2f(G[l].offset).promote2().add2().demote2().store2f(U[l].offset);
        }
      });
      return f;
    };
    return { js, wasm };
  };

  // ------------------------------------------------------------------ kernels: transport

  // A run is a row of the grid and a range of columns, in whole blocks of 4 cells.
  //
  // Local time steps. The stable step of a cell depends on its column, its rock and the slope
  // under it: only a few cells need the smallest one. One "super step" is 1, 2 or 4 base
  // steps. Each block of 4 cells has a period of 1, 2 or 4 base steps. A link has the shorter
  // period of its two cells. In base step m the links whose period divides m give their flux
  // (times the period) to both cells, and at the end of m the cells whose period divides m + 1
  // take what they got. Each flux goes out of one cell and into the other, so mass is exact,
  // and each cell keeps within its own stable step.

  // The gas flux of each link of the cells of the runs, added to both cells (in units of the
  // base step). The flux has the hybrid upwinding of ve2d-model.js; the values of a cell
  // (mobilities, fractional flow) come from the update. Only links with a period of at most
  // "due" are computed into the cells. With rates, it also adds to each cell the exact
  // derivative of the flux by its own column: a step below storage/rate is monotone.
  const transportFlux = (L, F, rates) => {
    const S = L.S, OFF = linkOffsets(S);
    const js = (V, a64, b64, tg64, top64, due64, list, count) => {
      const { h32, net, rate, runList, lamG, brine, frac, dfrac, per } = V;
      const a = fr(a64), b = fr(b64), tg = fr(tg64), tiny = fr(TINY), top = fr(top64), due = fr(due64);
      const value = [0, 0, 0, 0], far = [0, 0, 0, 0], sum = [0, 0, 0, 0], own = [0, 0, 0, 0];
      for (let run = 0; run < count; run++) {
        const j = runList[list + 3 * run], first = runList[list + 3 * run + 1], end = runList[list + 3 * run + 2];
        for (let c = rowStart(L, j) + first, last = rowStart(L, j) + end; c < last; c += 4) {
          for (let l = 0; l < 4; l++) {
            const off = OFF[l], Ts = V.T[l], Us = V.U[l], dzs = V.dz[l];
            for (let k = 0; k < 4; k++) {
              const m = c + k, n = m + off;
              const T = Ts[m], U = Us[m];
              const dz = fr(fr(dzs[m] + h32[m]) - h32[n]);
              const down = dz > 0;
              const gas = down ? lamG[m] : lamG[n];
              const water = down ? brine[n] : brine[m];
              const inv = fr(1 / fr(fr(gas + water) + tiny));
              const rg = fr(water * inv);
              const mob = fr(gas * rg);
              const Tg = fr(T * tg);
              // The viscous part follows the total flux of the pressure, upstream.
              const up = U > 0;
              const flux = fr(fr(fr(Tg * dz) * mob) + fr(U * (up ? frac[m] : frac[n])));
              let w = per[n] < per[m] ? per[n] : per[m];
              if (top < w) w = top;
              value[k] = fr(flux * (w <= due ? w : 0));
              sum[k] = l ? sum[k] + value[k] : value[k];
              if (!rates) continue;
              const rb = fr(gas * inv);
              const ad = Math.abs(dz);
              const dGas = fr(Tg * fr(mob + fr(ad * fr(a * fr(rg * rg)))));
              const dBrine = fr(Tg * fr(mob + fr(ad * fr(b * fr(rb * rb)))));
              const vis = fr(Math.abs(U) * (up ? dfrac[m] : dfrac[n]));
              // A link between two dry cells cannot carry CO2.
              const wet = fr(lamG[m] + lamG[n]) > 0;
              const mine = wet ? fr((down ? dGas : dBrine) + (up ? vis : 0)) : 0;
              far[k] = wet ? fr((down ? dBrine : dGas) + (up ? 0 : vis)) : 0;
              own[k] = l ? fr(own[k] + mine) : mine;
            }
            for (let k = 0; k < 4; k++) net[c + k + off] += value[k];
            if (rates) for (let k = 0; k < 4; k++) rate[c + k + off] += far[k];
          }
          for (let k = 0; k < 4; k++) net[c + k] -= sum[k];
          if (rates) for (let k = 0; k < 4; k++) rate[c + k] += own[k];
        }
      }
    };
    const wasm = () => {
      const f = createFunc([F64, F64, F64, F64, F64, I32, I32], null);
      const run = f.i(), entry = f.i(), p = f.i(), last = f.i(), list = f.i();
      const va = f.v(), vb = f.v(), vtg = f.v(), vtiny = f.v(), vtop = f.v(), vdue = f.v();
      const hA = f.v(), gasA = f.v(), gasB = f.v(), brineA = f.v(), fracA = f.v(), dfracA = f.v(), perA = f.v();
      const dz = f.v(), down = f.v(), gas = f.v(), brine = f.v(), inv = f.v();
      const rg = f.v(), rb = f.v(), mob = f.v(), Tg = f.v(), ad = f.v(), dGas = f.v(), dBrine = f.v();
      const U = f.v(), up = f.v(), vis = f.v(), wet = f.v(), w = f.v(), value = f.v();
      const low = f.v(), high = f.v(), own = f.v(), far = f.v();
      const T = [F.T0, F.T1, F.T2, F.T3], DZ = [F.dz0, F.dz1, F.dz2, F.dz3], UU = [F.U0, F.U1, F.U2, F.U3];
      f.get(0).demoteF().splat4().set(va).get(1).demoteF().splat4().set(vb).get(2).demoteF().splat4().set(vtg);
      f.get(3).demoteF().splat4().set(vtop).get(4).demoteF().splat4().set(vdue).vec4(TINY).set(vtiny);
      f.get(5).int(4).mul32().set(list);
      f.for(run, 0, { local: 6 }, 1, () => {
        f.get(run).int(12).mul32().get(list).add32().set(entry);
        // p: the byte offset of the first cell of the run. last: after its last cell.
        f.get(entry).loadInt(F.runList).int(S * 4).mul32().int((S + PAD) * 4).add32().set(p);
        f.get(p).get(entry).loadInt(F.runList + 8).int(4).mul32().add32().set(last);
        f.get(p).get(entry).loadInt(F.runList + 4).int(4).mul32().add32().set(p);
        f.block().loop();
        f.get(p).get(last).ge32().brIf(1);
        f.get(p).load(F.h32.offset).set(hA);
        f.get(p).load(F.lamG.offset).set(gasA);
        f.get(p).load(F.brine.offset).set(brineA);
        f.get(p).load(F.frac.offset).set(fracA);
        f.get(p).load(F.per.offset).set(perA);
        if (rates) f.get(p).load(F.dfrac.offset).set(dfracA);
        for (let l = 0; l < 4; l++) {
          const off = OFF[l] * 4;
          f.get(p).load(DZ[l].offset).get(hA).add4().get(p).load(F.h32.offset + off).sub4().tee(dz).vec4(0).gt4().set(down);
          f.get(gasA).get(p).load(F.lamG.offset + off).tee(gasB).get(down).select().set(gas);
          f.get(p).load(F.brine.offset + off).get(brineA).get(down).select().set(brine);
          f.vec4(1).get(gas).get(brine).add4().get(vtiny).add4().div4().set(inv);
          f.get(brine).get(inv).mul4().set(rg);
          f.get(gas).get(rg).mul4().set(mob);
          f.get(p).load(T[l].offset).get(vtg).mul4().set(Tg);
          f.get(p).load(UU[l].offset).tee(U).vec4(0).gt4().set(up);
          // the weight: the period of the link, or 0 when the link is not due
          f.get(perA).get(p).load(F.per.offset + off).min4().get(vtop).min4().tee(w).get(w).get(vdue).le4().and().set(w);
          f.get(Tg).get(dz).mul4().get(mob).mul4();
          f.get(U).get(fracA).get(p).load(F.frac.offset + off).get(up).select().mul4().add4().get(w).mul4().set(value);
          // into the neighbour, 2 cells at a time in 64 bits; the sum of the own cells
          const east = 2 * off; // the byte offset of the neighbour in the 64-bit arrays
          f.get(p).get(p).add32().get(p).get(p).add32().load(F.net.offset + east).get(value).promote2().add2().store(F.net.offset + east);
          f.get(p).get(p).add32().get(p).get(p).add32().load(F.net.offset + east + 16).get(value).get(value).shuffle([2, 3, 2, 3]).promote2().add2().store(F.net.offset + east + 16);
          if (l === 0) {
            f.get(value).promote2().set(low);
            f.get(value).get(value).shuffle([2, 3, 2, 3]).promote2().set(high);
          } else {
            f.get(low).get(value).promote2().add2().set(low);
            f.get(high).get(value).get(value).shuffle([2, 3, 2, 3]).promote2().add2().set(high);
          }
          if (rates) {
            f.get(gas).get(inv).mul4().set(rb);
            f.get(dz).abs4().set(ad);
            f.get(Tg).get(mob).get(ad).get(va).get(rg).get(rg).mul4().mul4().mul4().add4().mul4().set(dGas);
            f.get(Tg).get(mob).get(ad).get(vb).get(rb).get(rb).mul4().mul4().mul4().add4().mul4().set(dBrine);
            f.get(U).abs4().get(dfracA).get(p).load(F.dfrac.offset + off).get(up).select().mul4().set(vis);
            f.get(gasA).get(gasB).add4().vec4(0).gt4().set(wet);
            f.get(dBrine).get(dGas).get(down).select().get(vis).get(up).andnot().add4().get(wet).and().set(far);
            f.get(p).get(p).load(F.rate.offset + off).get(far).add4().store(F.rate.offset + off);
            f.get(dGas).get(dBrine).get(down).select().get(vis).get(up).and().add4().get(wet).and();
            if (l === 0) f.set(own); else f.get(own).add4().set(own);
          }
        }
        f.get(p).get(p).add32().get(p).get(p).add32().load(F.net.offset).get(low).sub2().store(F.net.offset);
        f.get(p).get(p).add32().get(p).get(p).add32().load(F.net.offset + 16).get(high).sub2().store(F.net.offset + 16);
        if (rates) f.get(p).get(p).load(F.rate.offset).get(own).add4().store(F.rate.offset);
        f.get(p).int(16).add32().set(p);
        f.br(0).end().end();
      });
      return f;
    };
    return { js, wasm };
  };

  // The end of a base step for the cells of the runs: the new column from what the cell got,
  // then the dissolution over the period of the cell, the values of the cell that the flux and
  // the pressure use, and one bit for each block of 4 cells that holds CO2. It gives 1 when a
  // bit changed, and puts the mass that dissolved (kg per m² of a cell) in the scratch.
  // scale = base step / cell area. disDt = dissolution per base step.
  const transportUpdate = (L, F, words, scratch) => {
    const js = (V, scale, disDt, top, rhoG, drain, res, cap, a64, b64, list, count) => {
      const { s, hMax, h, md, net, per, h32, H32, runList, flag, out, lamG, lamT, brine, frac, dfrac } = V;
      const invDrain = 1 / drain, invRes = 1 / res, invSpan = 1 / (drain - res), invRho = 1 / rhoG;
      const a = fr(a64), b = fr(b64), ab = fr(a * b), eps = fr(H_EPS);
      let even = 0, odd = 0, changed = 0;
      const cell = n => {
        const s1 = Math.max(0, s[n] + net[n] * scale);
        net[n] = 0;
        const hm = hMax[n];
        const hm1 = s1 >= drain * hm ? s1 * invDrain : hm;
        let mass = Math.min(Math.min((per[n] < top ? per[n] : top) * disDt, cap * H32[n] - md[n]), rhoG * s1);
        if (!(mass > 0)) mass = 0;
        md[n] = md[n] + mass;
        const s2 = Math.max(0, s1 - mass * invRho);
        const full = s2 >= drain * hm1;
        const part = s2 >= res * hm1;
        const hFull = s2 * invDrain;
        const column = full ? hFull : part ? (s2 - res * hm1) * invSpan : 0;
        s[n] = s2;
        hMax[n] = full ? hFull : part ? hm1 : s2 * invRes;
        h[n] = column;
        h32[n] = column;
        const H = H32[n], x = h32[n];
        const gas = x > eps ? fr(a * Math.min(x, H)) : 0;
        const water = fr(b * Math.max(0, fr(H - x)));
        const total = fr(gas + water);
        const inv = fr(1 / total);
        lamG[n] = gas;
        brine[n] = water;
        lamT[n] = total;
        frac[n] = gas * inv;
        dfrac[n] = fr(fr(ab * H) * inv) * inv;
        return mass;
      };
      for (let run = 0; run < count; run++) {
        const j = runList[list + 3 * run], first = runList[list + 3 * run + 1], end = runList[list + 3 * run + 2];
        for (let c = rowStart(L, j) + first, last = rowStart(L, j) + end, i = first; c < last; c += 4, i += 4) {
          even += cell(c); odd += cell(c + 1); even += cell(c + 2); odd += cell(c + 3);
          const any = s[c] > S_MIN || s[c + 1] > S_MIN || s[c + 2] > S_MIN || s[c + 3] > S_MIN ? 1 : 0;
          const word = j * words + (i >> 7), bit = (i >> 2) & 31;
          const next = (flag[word] & ~(1 << bit)) | (any << bit);
          changed |= flag[word] ^ next;
          flag[word] = next;
        }
      }
      out[0] = even + odd;
      return changed ? 1 : 0;
    };
    const wasm = () => {
      const f = createFunc([F64, F64, F64, F64, F64, F64, F64, F64, F64, I32, I32], I32);
      const run = f.i(), entry = f.i(), p = f.i(), last = f.i(), block = f.i(), changed = f.i(), any = f.i(), word = f.i(), bit = f.i(), old = f.i(), next = f.i(), row = f.i(), list = f.i();
      const scale = f.v(), disDt = f.v(), top = f.v(), rhoG = f.v(), drain = f.v(), res = f.v(), cap = f.v(), va = f.v(), vb = f.v(), vab = f.v();
      const invDrain = f.v(), invRes = f.v(), invSpan = f.v(), invRho = f.v(), total = f.v(), wet = f.v();
      const s1 = f.v(), hm = f.v(), hm1 = f.v(), mass = f.v(), s2 = f.v(), full = f.v(), part = f.v(), hFull = f.v(), column = f.v();
      const H = f.v(), x = f.v(), gas = f.v(), water = f.v(), sum = f.v(), inv = f.v();
      [scale, disDt, top, rhoG, drain, res, cap].forEach((local, k) => f.get(k).splat2().set(local));
      f.get(7).demoteF().splat4().tee(va).get(8).demoteF().splat4().tee(vb).mul4().set(vab);
      f.vec2(1).get(drain).div2().set(invDrain).vec2(1).get(res).div2().set(invRes);
      f.vec2(1).get(drain).get(res).sub2().div2().set(invSpan).vec2(1).get(rhoG).div2().set(invRho);
      f.get(9).int(4).mul32().set(list);
      f.for(run, 0, { local: 10 }, 1, () => {
        f.get(run).int(12).mul32().get(list).add32().set(entry);
        f.get(entry).loadInt(F.runList).int(L.S * 4).mul32().int((L.S + PAD) * 4).add32().set(p);
        f.get(p).get(entry).loadInt(F.runList + 8).int(4).mul32().add32().set(last);
        f.get(p).get(entry).loadInt(F.runList + 4).int(4).mul32().add32().set(p);
        // block: the column of the block in its row. row: the address of the words of the row.
        f.get(entry).loadInt(F.runList + 4).int(2).shr32().set(block);
        f.get(entry).loadInt(F.runList).int(4 * words).mul32().int(F.flag).add32().set(row);
        f.block().loop();
        f.get(p).get(last).ge32().brIf(1);
        f.vec2(0).set(wet);
        for (const at of [0, 8]) { // two cells: 32-bit offset p + at, 64-bit offset 2 p + 2 at
          const here = () => f.get(p).get(p).add32();
          here().load(F.s.offset + 2 * at);
          here().load(F.net.offset + 2 * at).get(scale).mul2().add2().set(s1);
          here().vec2(0).store(F.net.offset + 2 * at);
          f.vec2(0).get(s1).max2().set(s1);
          here().load(F.hMax.offset + 2 * at).set(hm);
          f.get(s1).get(invDrain).mul2().get(hm).get(s1).get(drain).get(hm).mul2().ge2().select().set(hm1);
          f.get(p).load2f(F.per.offset + at).promote2().get(top).min2().get(disDt).mul2();
          f.get(cap).get(p).load2f(F.H32.offset + at).promote2().mul2();
          here().load(F.md.offset + 2 * at).sub2().min2().get(rhoG).get(s1).mul2().min2().set(mass);
          f.get(mass).get(mass).vec2(0).gt2().and().set(mass);
          here(); // the address of the store
          here().load(F.md.offset + 2 * at).get(mass).add2().store(F.md.offset + 2 * at);
          f.get(total).get(mass).add2().set(total);
          f.vec2(0).get(s1).get(mass).get(invRho).mul2().sub2().max2().set(s2);
          f.get(s2).get(drain).get(hm1).mul2().ge2().set(full);
          f.get(s2).get(res).get(hm1).mul2().ge2().set(part);
          f.get(s2).get(invDrain).mul2().set(hFull);
          f.get(hFull);
          f.get(s2).get(res).get(hm1).mul2().sub2().get(invSpan).mul2().vec2(0).get(part).select();
          f.get(full).select().set(column);
          here().get(s2).store(F.s.offset + 2 * at);
          here().get(hFull).get(hm1).get(s2).get(invRes).mul2().get(part).select().get(full).select().store(F.hMax.offset + 2 * at);
          here().get(column).store(F.h.offset + 2 * at);
          f.get(p).get(column).demote2().store2f(F.h32.offset + at);
          f.get(wet).get(s2).vec2(S_MIN).gt2().or().set(wet);
        }
        // the values of the 4 cells in 32 bits
        f.get(p).load(F.h32.offset).set(x);
        f.get(p).load(F.H32.offset).set(H);
        f.get(va).get(x).get(H).min4().mul4().get(x).vec4(H_EPS).gt4().and().set(gas);
        f.get(vb).vec4(0).get(H).get(x).sub4().max4().mul4().set(water);
        f.get(gas).get(water).add4().set(sum);
        f.vec4(1).get(sum).div4().set(inv);
        f.get(p).get(gas).store(F.lamG.offset);
        f.get(p).get(water).store(F.brine.offset);
        f.get(p).get(sum).store(F.lamT.offset);
        f.get(p).get(gas).get(inv).mul4().store(F.frac.offset);
        f.get(p).get(vab).get(H).mul4().get(inv).mul4().get(inv).mul4().store(F.dfrac.offset);
        f.get(wet).anyTrue().set(any);
        f.get(row).get(block).int(5).shr32().int(4).mul32().add32().tee(word).loadInt(0).set(old);
        f.get(block).int(31).and32().set(bit);
        f.get(old).int(1).get(bit).shl32().int(-1).xor32().and32().get(any).get(bit).shl32().or32().set(next);
        f.get(changed).get(old).get(next).xor32().or32().set(changed);
        f.get(word).get(next).storeInt(0);
        f.get(block).int(1).add32().set(block);
        f.get(p).int(16).add32().set(p);
        f.br(0).end().end();
      });
      f.int(scratch.offset).get(total).lane2(0).get(total).lane2(1).addF().storeDouble(0);
      f.get(changed).int(0).ne32();
      return f;
    };
    return { js, wasm };
  };

  // The largest rate of the cells with mobile CO2, into the scratch.
  const transportStiffest = (L, F, scratch) => {
    const js = (V, list, count) => {
      const { rate, lamG, runList, out } = V;
      let max = 0;
      for (let run = 0; run < count; run++) {
        const j = runList[list + 3 * run], first = runList[list + 3 * run + 1], end = runList[list + 3 * run + 2];
        for (let c = rowStart(L, j) + first, last = rowStart(L, j) + end; c < last; c++) {
          if (lamG[c] > 0 && rate[c] > max) max = rate[c];
        }
      }
      out[1] = max;
    };
    const wasm = () => {
      const f = createFunc([I32, I32], null);
      const run = f.i(), entry = f.i(), p = f.i(), last = f.i(), list = f.i();
      const max = f.v();
      f.get(0).int(4).mul32().set(list);
      f.for(run, 0, { local: 1 }, 1, () => {
        f.get(run).int(12).mul32().get(list).add32().set(entry);
        f.get(entry).loadInt(F.runList).int(L.S * 4).mul32().int((L.S + PAD) * 4).add32().set(p);
        f.get(p).get(entry).loadInt(F.runList + 8).int(4).mul32().add32().set(last);
        f.get(p).get(entry).loadInt(F.runList + 4).int(4).mul32().add32().set(p);
        f.block().loop();
        f.get(p).get(last).ge32().brIf(1);
        f.get(max).get(p).load(F.rate.offset).get(p).load(F.lamG.offset).vec4(0).gt4().and().max4().set(max);
        f.get(p).int(16).add32().set(p);
        f.br(0).end().end();
      });
      f.int(scratch.offset).get(max).lane4(0).get(max).lane4(1).max1f().get(max).lane4(2).max1f().get(max).lane4(3).max1f().promoteF().storeDouble(8);
      return f;
    };
    return { js, wasm };
  };

  // The period of each block from its stiffest cell with mobile CO2: 4 base steps when 4 times
  // its rate is not more than the largest rate, else 2, else 1. It sets the bits of the blocks
  // with period 1 and with period 1 or 2, and clears the rates for the next measure.
  const transportPeriods = (L, F, words) => {
    const js = (V, largest, list, count) => {
      const { rate, lamG, per, runList, fast, middle } = V;
      const max = fr(largest);
      for (let run = 0; run < count; run++) {
        const j = runList[list + 3 * run], first = runList[list + 3 * run + 1], end = runList[list + 3 * run + 2];
        for (let c = rowStart(L, j) + first, last = rowStart(L, j) + end, i = first; c < last; c += 4, i += 4) {
          let stiff = 0;
          for (let k = 0; k < 4; k++) {
            if (lamG[c + k] > 0 && rate[c + k] > stiff) stiff = rate[c + k];
            rate[c + k] = 0;
          }
          const period = fr(stiff * 4) <= max ? 4 : fr(stiff * 2) <= max ? 2 : 1;
          per[c] = per[c + 1] = per[c + 2] = per[c + 3] = period;
          const word = j * words + (i >> 7), bit = (i >> 2) & 31;
          fast[word] = (fast[word] & ~(1 << bit)) | ((period === 1) << bit);
          middle[word] = (middle[word] & ~(1 << bit)) | ((period <= 2) << bit);
        }
      }
    };
    const wasm = () => {
      const f = createFunc([F64, I32, I32], null);
      const run = f.i(), entry = f.i(), p = f.i(), last = f.i(), list = f.i(), block = f.i(), row = f.i(), word = f.i(), bit = f.i();
      const max = f.v(), stiff = f.v(), period = f.v();
      f.get(0).demoteF().splat4().set(max);
      f.get(1).int(4).mul32().set(list);
      f.for(run, 0, { local: 2 }, 1, () => {
        f.get(run).int(12).mul32().get(list).add32().set(entry);
        f.get(entry).loadInt(F.runList).int(L.S * 4).mul32().int((L.S + PAD) * 4).add32().set(p);
        f.get(p).get(entry).loadInt(F.runList + 8).int(4).mul32().add32().set(last);
        f.get(p).get(entry).loadInt(F.runList + 4).int(4).mul32().add32().set(p);
        f.get(entry).loadInt(F.runList + 4).int(2).shr32().set(block);
        f.get(entry).loadInt(F.runList).int(4 * words).mul32().set(row);
        f.block().loop();
        f.get(p).get(last).ge32().brIf(1);
        f.get(p).load(F.rate.offset).get(p).load(F.lamG.offset).vec4(0).gt4().and().tee(stiff);
        f.get(stiff).get(stiff).shuffle([2, 3, 0, 1]).max4().tee(stiff).get(stiff).get(stiff).shuffle([1, 0, 3, 2]).max4().set(stiff);
        f.get(p).vec4(0).store(F.rate.offset);
        f.vec4(4).vec4(2).vec4(1).get(stiff).vec4(2).mul4().get(max).le4().select().get(stiff).vec4(4).mul4().get(max).le4().select().set(period);
        f.get(p).get(period).store(F.per.offset);
        f.get(row).get(block).int(5).shr32().int(4).mul32().add32().set(word);
        f.get(block).int(31).and32().set(bit);
        for (const [array, limit] of [[F.fast, 1], [F.middle, 2]]) {
          f.get(word).get(word).loadInt(array).int(1).get(bit).shl32().int(-1).xor32().and32();
          f.get(period).vec4(limit).le4().anyTrue().get(bit).shl32().or32().storeInt(array);
        }
        f.get(block).int(1).add32().set(block);
        f.get(p).int(16).add32().set(p);
        f.br(0).end().end();
      });
      return f;
    };
    return { js, wasm };
  };

  // All kernels of one layout.
  const kernelsFor = layout => {
    const { levels, level, fine, scratch, row, words } = layout;
    const L = levels[0], A = level[0];
    const out = {
      assemble: assemble(L, A, fine), residual64: residual64(L, A, fine), apply64: apply64(L, A, fine), update64: update64(L, A, fine),
      measure: measure(L, A, fine, scratch), direction: direction(L, A, fine), fluxes: fluxes(L, A, fine),
      flux: transportFlux(L, fine, false), fluxRate: transportFlux(L, fine, true), update: transportUpdate(L, fine, words, scratch),
      stiffest: transportStiffest(L, fine, scratch), periods: transportPeriods(L, fine, words),
      crossing: crossing9(L, A, fine)
    };
    for (let l = 1; l < levels.length; l++) {
      const X = l === 1 ? fine.CX : level[l - 1].W0, Y = l === 1 ? fine.CY : level[l - 1].W1;
      out[`coarsen${l}`] = coarsen(levels[l - 1], X, Y, levels[l], level[l]);
    }
    for (let l = 0; l + 1 < levels.length; l++) {
      const nine = l === 0;
      out[`pre${l}`] = preSmooth(levels[l], level[l], nine, 'both');
      out[`first${l}`] = preSmooth(levels[l], level[l], nine, 'first');
      out[`rest${l}`] = preSmooth(levels[l], level[l], nine, 'rest');
      out[`post${l}`] = postSmooth(levels[l], level[l], nine);
      out[`restrict${l}`] = restrict(levels[l], level[l], levels[l + 1], level[l + 1], row);
      out[`prolong${l}`] = prolong(levels[l], level[l], levels[l + 1], level[l + 1], row);
    }
    return out;
  };

  // One compiled module for each grid size.
  const compiled = new Map();
  const compile = layout => {
    const key = `${layout.levels[0].nx}x${layout.levels[0].ny}`;
    if (!compiled.has(key)) {
      const kernels = kernelsFor(layout);
      const funcs = Object.fromEntries(Object.entries(kernels).map(([name, k]) => [name, k.wasm()]));
      compiled.set(key, new WebAssembly.Module(encodeModule(funcs)));
    }
    return compiled.get(key);
  };

  // ------------------------------------------------------------------ the fields of a site

  // The permeability changes from place to place. The factor is exp(s·G - s²/2), so its mean
  // is 1. G has unit variance: a sum of cosines with random directions and with wavelengths
  // from 4 km to 1 km.
  const PERM_MODES = 24;
  const permModes = seed => {
    const rng = VE2D.mulberry32(seed);
    return Array.from({ length: PERM_MODES }, (_, m) => {
      const k = 2 * Math.PI / (4000 * (1000 / 4000) ** ((m + rng()) / PERM_MODES));
      const angle = 2 * Math.PI * rng();
      return [k * Math.cos(angle), k * Math.sin(angle), 2 * Math.PI * rng()];
    });
  };
  const PERM_AMPLITUDE = Math.sqrt(2 / PERM_MODES);
  const factorOf = (sum, spread) => Math.exp(spread * PERM_AMPLITUDE * sum - spread * spread / 2);

  // A field on a coarse grid of nodes, read with cubic interpolation (Catmull-Rom). The
  // fields of the site are smooth at this scale, and one read is much less work.
  const cubicField = (field, step) => {
    const nx = Math.round(LX / step) + 3, ny = Math.round(LY / step) + 3;
    const values = new Float64Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) values[j * nx + i] = field((i - 1) * step, (j - 1) * step);
    // The first node and the four weights for the place t (in steps) among count nodes.
    const place = (t, count, weights, at) => {
      const i = clamp(Math.floor(t), 0, count - 4), u = t - i;
      weights[at] = ((-0.5 * u + 1) * u - 0.5) * u;
      weights[at + 1] = (1.5 * u - 2.5) * u * u + 1;
      weights[at + 2] = ((-1.5 * u + 2) * u + 0.5) * u;
      weights[at + 3] = (0.5 * u - 0.5) * u * u;
      return i;
    };
    const a = new Float64Array(4), b = new Float64Array(4);
    const read = (x, y) => {
      const i = place(x / step, nx, a, 0), j = place(y / step, ny, b, 0);
      let sum = 0;
      for (let row = 0, at = j * nx + i; row < 4; row++, at += nx) {
        sum += b[row] * (a[0] * values[at] + a[1] * values[at + 1] + a[2] * values[at + 2] + a[3] * values[at + 3]);
      }
      return sum;
    };
    // The values at all places (xs[i], ys[j]), row by row: first along x, then along y.
    read.grid = (xs, ys) => {
      const out = new Float64Array(xs.length * ys.length);
      const wx = new Float64Array(4 * xs.length), ix = Int32Array.from(xs, (x, k) => place(x / step, nx, wx, 4 * k));
      const along = new Float64Array(ny * xs.length);
      for (let j = 0; j < ny; j++) {
        for (let k = 0, w = 0, to = j * xs.length; k < xs.length; k++, w += 4, to++) {
          const at = j * nx + ix[k];
          along[to] = wx[w] * values[at] + wx[w + 1] * values[at + 1] + wx[w + 2] * values[at + 2] + wx[w + 3] * values[at + 3];
        }
      }
      for (let r = 0, to = 0; r < ys.length; r++) {
        const j = place(ys[r] / step, ny, b, 0), n = xs.length;
        for (let k = 0, at = j * n; k < n; k++, at++, to++) {
          out[to] = b[0] * along[at] + b[1] * along[at + n] + b[2] * along[at + 2 * n] + b[3] * along[at + 3 * n];
        }
      }
      return out;
    };
    return read;
  };

  // The place where the segment p-q crosses a fault trace, as a number from -1 to 1 along
  // the trace, or null. The end q does not count, so that two links do not count one place.
  const crossing = (line, px, py, qx, qy) => {
    const [ax, ay, bx, by] = line;
    const rx = qx - px, ry = qy - py, sx = bx - ax, sy = by - ay;
    const denominator = rx * sy - ry * sx;
    if (Math.abs(denominator) < 1e-12) return null;
    const u = ((ax - px) * sy - (ay - py) * sx) / denominator;
    const v = ((ax - px) * ry - (ay - py) * rx) / denominator;
    return u < 0 || u >= 1 || v < 0 || v > 1 ? null : 2 * v - 1;
  };

  // The level to which each cell fills before CO2 spills to the edge (priority flood on the top
  // of the rock, over all open links). A cell that is lower than the water level around it goes
  // to a plain queue, so the heap holds only the rising front.
  const spillDepths = model => {
    const { nx, ny, zt, shape, links } = model;
    const S = shape.S, OFF = linkOffsets(S);
    // On the padded grid: 8 offsets, and a link of cell q in direction d.
    const size = shape.size;
    const zSpill = new Float64Array(size).fill(Infinity);
    const top = new Float64Array(size);
    const done = new Uint8Array(size).fill(1);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const q = shape.index(i, j); top[q] = zt[j * nx + i]; done[q] = 0; }
    const open = new Uint8Array(size);
    for (let l = 0; l < 4; l++) {
      const link = links[l], off = OFF[l];
      for (let q = 0; q < size; q++) if (link[q] > 0) { open[q] |= 1 << l; open[q + off] |= 16 << l; }
    }
    const steps = [OFF[0], OFF[1], OFF[2], OFF[3], -OFF[0], -OFF[1], -OFF[2], -OFF[3]];
    const keys = new Float64Array(size + 8), cells = new Int32Array(size + 8), queue = new Int32Array(9 * nx * ny);
    let heap = 0, head = 0, tail = 0;
    const push = (key, cell) => {
      let i = heap++;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (keys[parent] <= key) break;
        keys[i] = keys[parent];
        cells[i] = cells[parent];
        i = parent;
      }
      keys[i] = key;
      cells[i] = cell;
    };
    const pop = () => {
      const first = cells[0];
      const key = keys[--heap], cell = cells[heap];
      let i = 0;
      for (;;) {
        let child = 2 * i + 1;
        if (child >= heap) break;
        if (child + 1 < heap && keys[child + 1] < keys[child]) child++;
        if (keys[child] >= key) break;
        keys[i] = keys[child];
        cells[i] = cells[child];
        i = child;
      }
      keys[i] = key;
      cells[i] = cell;
      return first;
    };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (i && j && i < nx - 1 && j < ny - 1) continue;
      const q = shape.index(i, j);
      zSpill[q] = top[q];
      push(top[q], q);
    }
    while (heap || head < tail) {
      const q = head < tail ? queue[head++] : pop();
      if (done[q]) continue;
      done[q] = 1;
      const level = zSpill[q], bits = open[q];
      for (let d = 0; d < 8; d++) {
        if (!(bits & (1 << d))) continue;
        const n = q + steps[d];
        if (done[n]) continue;
        if (top[n] < level) {
          if (level < zSpill[n]) { zSpill[n] = level; queue[tail++] = n; }
        } else if (top[n] < zSpill[n]) { zSpill[n] = top[n]; push(top[n], n); }
      }
    }
    const out = new Float64Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) out[j * nx + i] = zSpill[shape.index(i, j)];
    return out;
  };

  // The static data of a site on the grid of the solver. It takes the scenario of a site and
  // its permeability field { seed, spread, near }.
  const build = (rawScenario, perm, { nx = 320, ny = 192 } = {}) => {
    const scenario = VE2D.normalizeScenario(rawScenario);
    const dx = LX / nx, dy = LY / ny, area = dx * dy;
    const k = scenario.permMd * MD;
    const p = {
      k, phi: scenario.porosity,
      muG: scenario.muCo2 * 1e-3, muW: scenario.muBrine * 1e-3, krg: scenario.krg,
      rhoG: scenario.rhoCo2, rhoW: scenario.rhoBrine,
      swr: scenario.swr, sgr: Math.min(scenario.sgr, 0.95 - scenario.swr), ct: scenario.ct * 1e-4 / BAR,
      disRate: scenario.disRate / YEAR, disCap: scenario.disCap, open: scenario.boundary === 'open'
    };
    p.a = p.krg / p.muG;
    p.b = 1 / p.muW;
    p.tg = (p.rhoW - p.rhoG) * GRAVITY;

    // The top of the rock: a smooth part (slope, domes, rough roof) and the steps of the
    // faults. The steps are sharp, so they do not go through the interpolation.
    const smooth = cubicField(VE2D.depthField({ ...scenario, faults: [] }), 125);
    const stepField = scenario.faults.length
      ? VE2D.depthField({ ...scenario, domes: 0, roughness: 0, dipDeg: 0 }) : null;
    const depthAt = stepField ? (x, y) => smooth(x, y) + stepField(x, y) - scenario.depth : (x, y) => smooth(x, y);
    const thickAt = cubicField(VE2D.thicknessField(scenario), 250);

    const faultLines = scenario.faults.map(fault => {
      const strike = fault.strike * Math.PI / 180;
      const ax = Math.sin(strike), ay = Math.cos(strike), half = fault.length * 1000 / 2;
      return [fault.x * 1000 - ax * half, fault.y * 1000 - ay * half, fault.x * 1000 + ax * half, fault.y * 1000 + ay * half];
    });
    // The multiplier of a link from p to q.
    const multiplier = (px, py, qx, qy) => {
      let value = 1;
      for (let index = 0; index < faultLines.length; index++) {
        const fault = scenario.faults[index], line = faultLines[index];
        const t = crossing(line, px, py, qx, qy);
        if (t === null) continue;
        let m = fault.trans * Math.max(0, 1 - fault.throw * (1 - t * t) / thickAt((px + qx) / 2, (py + qy) / 2));
        if (m > 0) {
          // Only the part of the link across the fault counts.
          const lx = line[2] - line[0], ly = line[3] - line[1];
          const across = Math.abs((qx - px) * ly - (qy - py) * lx) / Math.sqrt(lx * lx + ly * ly);
          m = across / (across + FAULT_LENGTH * (1 / Math.min(1, m) - 1));
        }
        value = Math.min(value, m);
      }
      return value;
    };

    const xc = Float64Array.from({ length: nx }, (_, i) => (i + 0.5) * dx);
    const yc = Float64Array.from({ length: ny }, (_, j) => (j + 0.5) * dy);
    const n = nx * ny;
    const zt = smooth.grid(xc, yc), H = thickAt.grid(xc, yc);
    if (stepField) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) zt[j * nx + i] = zt[j * nx + i] + stepField(xc[i], yc[j]) - scenario.depth;

    // The permeability at the middle of each link. All middles are on the grid of half cells,
    // so each cosine splits into a part of x and a part of y.
    const modes = permModes(perm.seed);
    const halfX = 2 * nx + 1, halfY = 2 * ny + 1;
    const split = (count, step, axis) => {
      const cos = new Float64Array(count * PERM_MODES), sin = new Float64Array(count * PERM_MODES);
      modes.forEach((mode, m) => {
        for (let u = 0; u < count; u++) {
          const angle = mode[axis] * (u * step) + (axis === 0 ? mode[2] : 0);
          cos[u * PERM_MODES + m] = Math.cos(angle);
          sin[u * PERM_MODES + m] = Math.sin(angle);
        }
      });
      return { cos, sin };
    };
    const X = split(halfX, dx / 2, 0), Y = split(halfY, dy / 2, 1);
    const factorAt = (u, v, spread) => {
      let sum = 0;
      for (let m = 0, a = u * PERM_MODES, b = v * PERM_MODES; m < PERM_MODES; m++, a++, b++) sum += X.cos[a] * Y.cos[b] - X.sin[a] * Y.sin[b];
      return factorOf(sum, spread);
    };

    // The conductance of each link: permeability × weight of the stencil × fault.
    const shape = gridShape(nx, ny);
    const links = [0, 1, 2, 3].map(() => new Float64Array(shape.size));
    // True when a place is within the margin of a fault trace. A link that crosses a fault
    // starts near it, so only these places need the multiplier.
    const nearFault = (x, y, margin) => {
      for (const [x0, y0, x1, y1] of faultLines) {
        const u = x1 - x0, v = y1 - y0, t = clamp(((x - x0) * u + (y - y0) * v) / (u * u + v * v), 0, 1);
        const a = x - x0 - t * u, b = y - y0 - t * v;
        if (a * a + b * b <= margin * margin) return true;
      }
      return false;
    };
    // Each middle of a link is a point of the grid of half cells. The factor of a point is
    // the same for the two diagonals that cross there, so one row of points serves them.
    const scale = spread => spread * PERM_AMPLITUDE;
    const row = (v, first, spread, out) => {
      const b = v * PERM_MODES, shift = spread * spread / 2, gain = scale(spread);
      for (let u = first; u < halfX; u += 2) {
        let sum = 0;
        for (let m = 0, a = u * PERM_MODES; m < PERM_MODES; m++, a++) sum += X.cos[a] * Y.cos[b + m] - X.sin[a] * Y.sin[b + m];
        out[u] = Math.exp(gain * sum - shift);
      }
    };
    const east = new Float64Array(halfX), north = new Float64Array(halfX), corner = new Float64Array(halfX);
    for (let j = 0; j < ny; j++) {
      row(2 * j + 1, 2, perm.spread, east);
      if (j + 1 < ny) { row(2 * j + 2, 1, perm.spread, north); row(2 * j + 2, 0, perm.spread, corner); }
      const faceWeight = (j === 0 || j === ny - 1 ? 5 / 6 : 2 / 3) * (dy / dx) * k;
      for (let i = 0, q = shape.index(0, j); i < nx; i++, q++) {
        if (i + 1 < nx) links[0][q] = faceWeight * east[2 * i + 2];
        if (j + 1 === ny) continue;
        links[1][q] = (i === 0 || i === nx - 1 ? 5 / 6 : 2 / 3) * (dx / dy) * k * north[2 * i + 1];
        if (i + 1 < nx) links[2][q] = k * (1 / 6) * corner[2 * i + 2];
        if (i > 0) links[3][q] = k * (1 / 6) * corner[2 * i];
      }
    }
    if (faultLines.length) {
      LINK_STEPS.forEach(([di, dj], l) => {
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
          const q = shape.index(i, j);
          if (links[l][q] && nearFault(xc[i], yc[j], 2 * dx)) links[l][q] *= multiplier(xc[i], yc[j], xc[i + di], yc[j + dj]);
        }
      });
    }

    // The open edges: a fixed pressure at the face, half a cell away.
    const faces = [];
    if (p.open) {
      const face = (i, j, u, v, geometry) => {
        const x = u * dx / 2, y = v * dy / 2;
        const conductance = k * geometry * factorAt(u, v, perm.spread) * multiplier(xc[i], yc[j], x, y);
        if (conductance > 0) faces.push({ i, j, T: conductance, dz: zt[j * nx + i] - depthAt(x, y) });
      };
      for (let j = 0; j < ny; j++) { face(0, j, 0, 2 * j + 1, 2 * dy / dx); face(nx - 1, j, 2 * nx, 2 * j + 1, 2 * dy / dx); }
      for (let i = 0; i < nx; i++) { face(i, 0, 2 * i + 1, 0, 2 * dx / dy); face(i, ny - 1, 2 * i + 1, 2 * ny, 2 * dx / dy); }
    }

    // The permeability factor at a place, for the near-well term.
    const factor = (x, y, spread) => {
      let sum = 0;
      for (const [kx, ky, phase] of modes) sum += Math.cos(kx * x + ky * y + phase);
      return factorOf(sum, spread);
    };
    const near = perm.near === undefined ? perm.spread : perm.near;

    const model = { scenario, nx, ny, n, dx, dy, area, lx: LX, ly: LY, xc, yc, zt, H, p, perm, shape, links, faces, faultLines, multiplier, nearFault, depthAt, thickAt };
    model.wellFactor = cell => factor(xc[cell % nx], yc[(cell - cell % nx) / nx], near);
    model.zSpill = spillDepths(model);
    return model;
  };

  // ------------------------------------------------------------------ multigrid data

  // Transfer weights near a fault: the bilinear weight of each coarse cell times the
  // multiplier of the path to it, made to sum to 1. Only the cells that differ are in the
  // list, as differences from the plain weights.
  const faultTransfers = (model, levels) => {
    const { dx, dy, faultLines, multiplier, nearFault } = model;
    // The four coarse cells of a fine cell and their bilinear weights.
    const ci = new Int32Array(4), cj = new Int32Array(4), m = new Float64Array(4);
    const weights = [0.5625, 0.1875, 0.1875, 0.0625];
    return levels.slice(0, -1).map((F, l) => {
      const C = levels[l + 1], h = 2 ** l;
      const fine = [], coarse = [], delta = [];
      for (let j = 0; j < F.ny && faultLines.length; j++) for (let i = 0; i < F.nx; i++) {
        const px = (i + 0.5) * dx * h, py = (j + 0.5) * dy * h;
        if (!nearFault(px, py, 3 * dx * h)) continue;
        const I = i >> 1, J = j >> 1;
        const I2 = clamp(I + ((i & 1) ? 1 : -1), 0, C.nx - 1), J2 = clamp(J + ((j & 1) ? 1 : -1), 0, C.ny - 1);
        ci[0] = ci[2] = I; ci[1] = ci[3] = I2;
        cj[0] = cj[1] = J; cj[2] = cj[3] = J2;
        let sum = 0, plain = true;
        for (let k = 0; k < 4; k++) {
          m[k] = multiplier(px, py, (ci[k] + 0.5) * dx * 2 * h, (cj[k] + 0.5) * dy * 2 * h);
          sum += weights[k] * m[k];
          if (m[k] !== 1) plain = false;
        }
        if (plain || !(sum > 0)) continue;
        fine.push(F.index(i, j));
        for (let k = 0; k < 4; k++) { coarse.push(C.index(ci[k], cj[k])); delta.push(weights[k] * m[k] / sum - weights[k]); }
      }
      return { fine: Int32Array.from(fine), coarse: Int32Array.from(coarse), delta: Float32Array.from(delta) };
    });
  };

  // On each level, the cells next to a link that a fault closes by half or more. They get
  // extra Gauss-Seidel sweeps, because interpolation is weakest there.
  const faultBands = (model, levels) => {
    const { dx, dy, faultLines, multiplier } = model;
    return levels.slice(0, -1).map((L, l) => {
      if (!faultLines.length) return null;
      const h = 2 ** l, mark = new Uint8Array(L.nx * L.ny);
      for (let j = 0; j < L.ny; j++) for (let i = 0; i < L.nx; i++) {
        if (!model.nearFault((i + 0.5) * dx * h, (j + 0.5) * dy * h, 2 * dx * h)) continue;
        for (const [di, dj] of [[1, 0], [0, 1]]) {
          if (i + di >= L.nx || j + dj >= L.ny) continue;
          if (multiplier((i + 0.5) * dx * h, (j + 0.5) * dy * h, (i + di + 0.5) * dx * h, (j + dj + 0.5) * dy * h) >= 0.5) continue;
          for (const [ci, cj] of [[i, j], [i + di, j + dj]]) {
            for (let v = Math.max(0, cj - 1); v <= Math.min(L.ny - 1, cj + 1); v++) {
              for (let u = Math.max(0, ci - 1); u <= Math.min(L.nx - 1, ci + 1); u++) mark[v * L.nx + u] = 1;
            }
          }
        }
      }
      const cells = [];
      for (let j = 0; j < L.ny; j++) for (let i = 0; i < L.nx; i++) if (mark[j * L.nx + i]) cells.push(L.index(i, j));
      return cells.length ? Int32Array.from(cells) : null;
    });
  };

  // ------------------------------------------------------------------ a simulation

  // The state of one game on a model. simd false runs the JavaScript kernels.
  const createSim = (model, { simd = supportsSimd() } = {}) => {
    const { nx, ny, p, area, shape, links, faces, zt, H } = model;
    const layout = model.layout || (model.layout = layoutFor(nx, ny));
    const { levels, level } = layout;
    const L = levels[0];
    const OFF = linkOffsets(L.S);
    const memory = simd ? new WebAssembly.Memory({ initial: Math.ceil(layout.bytes / 65536) }) : null;
    const buffer = simd ? memory.buffer : new ArrayBuffer(Math.ceil(layout.bytes / 65536) * 65536);
    const view = entry => new entry.Type(buffer, entry.offset, entry.length);
    const viewsOf = set => Object.fromEntries(Object.entries(set).map(([name, entry]) => [name, view(entry)]));
    const fine = viewsOf(Object.fromEntries(Object.entries(layout.fine).filter(([, entry]) => typeof entry === 'object')));
    const grids = level.map(viewsOf);
    const scratch = view(layout.scratch);
    const row = view(layout.row);
    const flags = view(layout.flags), fast = view(layout.fast), middle = view(layout.middle);
    const runList = view(layout.runs);

    // The views that the JavaScript kernels take.
    const A = grids[0];
    const main = {
      ...fine, ...A, out: scratch, runList, flag: flags, fast, middle,
      W: [A.W0, A.W1, A.W2, A.W3], T: [fine.T0, fine.T1, fine.T2, fine.T3], dz: [fine.dz0, fine.dz1, fine.dz2, fine.dz3],
      G: [fine.G0, fine.G1, fine.G2, fine.G3], U: [fine.U0, fine.U1, fine.U2, fine.U3]
    };
    const transfer = grids.map((g, l) => (l + 1 < grids.length ? { r: g.r, cb: grids[l + 1].b, x: g.x, cy: grids[l + 1].y, row } : null));

    // The kernels by name, each as a function of its numbers only.
    const kernel = {};
    const js = simd ? null : kernelsFor(layout);
    const exports = simd ? new WebAssembly.Instance(compile(layout), { env: { memory } }).exports : null;
    const names = ['assemble', 'residual64', 'apply64', 'update64', 'measure', 'direction', 'fluxes', 'flux', 'fluxRate', 'update', 'stiffest', 'periods', 'crossing'];
    for (let l = 1; l < levels.length; l++) names.push('coarsen' + l);
    for (let l = 0; l + 1 < levels.length; l++) for (const part of ['pre', 'first', 'rest', 'post', 'restrict', 'prolong']) names.push(part + l);
    const coarseViews = grids.map((g, l) => (l ? {
      ...g, CX: l === 1 ? fine.CX : grids[l - 1].W0, CY: l === 1 ? fine.CY : grids[l - 1].W1
    } : null));
    for (const name of names) {
      if (simd) { kernel[name] = exports[name]; continue; }
      const found = /^(pre|first|rest|post|restrict|prolong|coarsen)(\d+)$/.exec(name);
      const views = !found ? main : found[1] === 'restrict' || found[1] === 'prolong' ? transfer[+found[2]]
        : found[1] === 'coarsen' ? coarseViews[+found[2]] : grids[+found[2]];
      const run = js[name].js;
      kernel[name] = (...args) => run(views, ...args);
    }

    // Static data of the site on the padded grid.
    const at = new Int32Array(nx * ny); // padded index of a cell
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) at[j * nx + i] = L.index(i, j);
    fine.H32.fill(1);
    for (let c = 0; c < nx * ny; c++) fine.H32[at[c]] = H[c];
    links.forEach((source, l) => {
      const T = main.T[l], dz = main.dz[l], off = OFF[l];
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const c = j * nx + i, q = at[c];
        const value = source[shape.index(i, j)];
        if (!value) continue;
        T[q] = value;
        const [di, dj] = LINK_STEPS[l];
        dz[q] = zt[c] - zt[c + dj * nx + di];
        void off;
      }
    });
    const faceCell = faces.map(face => L.index(face.i, face.j));
    // the values of the pads stay 0: they have no links
    const faceW = new Float64Array(faces.length), faceG = new Float64Array(faces.length);
    // The sum of the thickness of the fine cells of each coarse cell.
    for (let l = 1; l < levels.length; l++) {
      const F = levels[l - 1], C = levels[l], sum = grids[l].sumH;
      for (let j = 0; j < F.ny; j++) for (let i = 0; i < F.nx; i++) {
        sum[C.index(i >> 1, j >> 1)] += l === 1 ? H[j * nx + i] : grids[l - 1].sumH[F.index(i, j)];
      }
      // A cell that only fills a vector needs a diagonal above 0. It has no links.
      for (let j = 0; j < C.ny; j++) for (let i = C.nx; i < C.nxp; i++) sum[C.index(i, j)] = 1;
    }
    if (!model.transfers) { model.transfers = faultTransfers(model, levels); model.bands = faultBands(model, levels); }
    const { transfers, bands } = model;

    // ---------------------------------------------------------------- the coarse grids

    // The coarsest grid: a dense Cholesky factorisation.
    const last = levels.length - 1;
    const bottom = levels[last];
    const m = bottom.nx * bottom.ny;
    const lower = new Float64Array(m * m), vector = new Float64Array(m);
    const factorise = () => {
      const g = grids[last];
      lower.fill(0);
      for (let j = 0; j < bottom.ny; j++) for (let i = 0; i < bottom.nx; i++) {
        const q = bottom.index(i, j), row = j * bottom.nx + i;
        const set = (col, value) => { if (col < row) lower[row * m + col] = -value; };
        lower[row * m + row] = g.D[q];
        if (i > 0) set(row - 1, g.W0[q - 1]);
        if (j > 0) set(row - bottom.nx, g.W1[q - bottom.S]);
        if (last === 0) {
          if (i > 0 && j > 0) set(row - bottom.nx - 1, g.W2[q - bottom.S - 1]);
          if (j > 0 && i + 1 < bottom.nx) set(row - bottom.nx + 1, g.W3[q - bottom.S + 1]);
        }
      }
      for (let c = 0; c < m; c++) {
        for (let k = 0; k < c; k++) lower[c * m + c] -= lower[c * m + k] * lower[c * m + k];
        lower[c * m + c] = Math.sqrt(lower[c * m + c]);
        for (let r = c + 1; r < m; r++) {
          for (let k = 0; k < c; k++) lower[r * m + c] -= lower[r * m + k] * lower[c * m + k];
          lower[r * m + c] /= lower[c * m + c];
        }
      }
    };
    const direct = () => {
      const g = grids[last];
      for (let r = 0; r < m; r++) {
        let v = g.b[bottom.index(r % bottom.nx, (r - r % bottom.nx) / bottom.nx)];
        for (let k = 0; k < r; k++) v -= lower[r * m + k] * vector[k];
        vector[r] = v / lower[r * m + r];
      }
      for (let r = m - 1; r >= 0; r--) {
        let v = vector[r];
        for (let k = r + 1; k < m; k++) v -= lower[k * m + r] * vector[k];
        vector[r] = v / lower[r * m + r];
        g.y[bottom.index(r % bottom.nx, (r - r % bottom.nx) / bottom.nx)] = vector[r];
      }
    };

    // The value outside an edge is the value inside it.
    const mirror = (a, G) => {
      const S = G.S;
      for (let j = 0, q = rowStart(G, 0); j < G.ny; j++, q += S) { a[q - 1] = a[q]; a[q + G.nx] = a[q + G.nx - 1]; }
      for (let q = rowStart(G, 0) - 1, end = q + G.nx + 2, high = (G.ny - 1) * S; q < end; q++) { a[q - S] = a[q]; a[q + high + S] = a[q + high]; }
    };

    // Gauss-Seidel on the cells near a fault, in the order of the list or in reverse.
    const sweep = (l, forward) => {
      const g = grids[l], cells = bands[l], S = levels[l].S, nine = l === 0;
      const { x, b, iD } = g;
      for (let n = 0; n < BAND_SWEEPS; n++) {
        for (let k = 0; k < cells.length; k++) {
          const c = cells[forward ? k : cells.length - 1 - k];
          x[c] = (b[c] + offSumJs(g, x, c, S, nine)) * iD[c];
        }
      }
    };

    // One V-cycle from the right side b of the fine grid. The result is y of the fine grid.
    const vcycle = l => {
      if (l === last) { direct(); return; }
      const g = grids[l], G = levels[l], C = levels[l + 1];
      if (bands[l]) {
        kernel[`first${l}`]();
        sweep(l, true);
        kernel[`rest${l}`]();
      } else kernel[`pre${l}`]();
      mirror(g.r, G);
      kernel[`restrict${l}`]();
      const list = transfers[l], down = grids[l + 1].b;
      for (let k = 0; k < list.fine.length; k++) {
        const value = g.r[list.fine[k]];
        for (let s = 4 * k; s < 4 * k + 4; s++) down[list.coarse[s]] += list.delta[s] * value;
      }
      vcycle(l + 1);
      const up = grids[l + 1].y;
      mirror(up, C);
      kernel[`prolong${l}`]();
      for (let k = 0; k < list.fine.length; k++) {
        let value = 0;
        for (let s = 4 * k; s < 4 * k + 4; s++) value += list.delta[s] * up[list.coarse[s]];
        g.x[list.fine[k]] += value;
      }
      if (bands[l]) sweep(l, false);
      kernel[`post${l}`]();
    };

    // ---------------------------------------------------------------- pressure

    const sim = { t: 0, steps: 0, work: 0, solves: 0, iterations: 0, injected: 0, exited: 0, dissolved: 0, previous: 0, simd };
    let sources = [];
    let dirty = true; // the runs of active cells must be made again

    // sources: [{ cell, q }]. q is the volume rate in m³/s: above 0 puts CO2 in, below 0
    // takes salt water out.
    //
    // A well that takes salt water out can have a lower limit: floor, in Pa below the first
    // pressure, and factor, the permeability factor at the well. Such a well takes the rate q
    // while the pressure at it stays above -floor. Otherwise it stands at -floor and takes what
    // the rock gives.
    sim.setSources = list => {
      sources = list.map(({ cell, q, floor, factor }) => (floor === undefined ? { cell: at[cell], block: cell, q }
        : { cell: at[cell], block: cell, q, floor, J: wellIndex(cell, factor), fixed: false, taken: q }));
      dirty = true;
      fresh = false;
    };
    // The last pressure solve at a well with a lower limit: taken, the volume rate (0 or below),
    // and fixed, true when the well stood at the limit.
    sim.wellState = cell => sources.find(source => source.block === cell && source.floor !== undefined);

    // The pressure of the matrix and the right side that are ready: the coarse grids, then
    // conjugate gradients from the pressure of now.
    const solve = accPerH => {
      for (let l = 1; l < levels.length; l++) kernel[`coarsen${l}`](accPerH);
      factorise();

      kernel.residual64();
      let rzOld = 0;
      for (let iteration = 0; ; iteration++) {
        if (iteration === 100) throw new Error('the pressure solve does not converge');
        vcycle(0);
        const value = kernel.measure();
        if (scratch[0] <= PRESSURE_TOL) {
          // The V-cycle is the last correction: p += z.
          kernel.direction(0);
          kernel.update64(1);
          break;
        }
        kernel.direction(iteration ? value / rzOld : 0);
        const dq = kernel.apply64();
        kernel.update64(value / dq);
        rzOld = value;
        sim.iterations++;
      }
      sim.solves++;
    };

    // The solve with wells that have a lower limit. A well at its limit is a linear term,
    // q = -J (p + floor): J goes on the diagonal of each grid, and the rate comes from the
    // solution. The first mode of a well comes from the old pressure. A test after the solve
    // can change the mode. Then the same system of the same old state is solved one more time.
    const solveLimited = (accPerH, wells) => {
      const coarse = wells.map(({ block }) => {
        const i = block % nx, j = (block - i) / nx;
        return levels.map((G, l) => (l ? G.index(i >> l, j >> l) : 0));
      });
      const plain = wells.map(({ cell }, w) => ({
        dia: fine.dia[cell], rhs: fine.rhs[cell], bd: coarse[w].map((q, l) => (l ? grids[l].bd[q] : 0))
      }));
      for (const well of wells) well.fixed = fine.pPrev[well.cell] + well.q / well.J < -well.floor;
      for (let turn = 0; ; turn++) {
        wells.forEach((well, w) => {
          for (let l = 1; l < levels.length; l++) grids[l].bd[coarse[w][l]] = plain[w].bd[l];
        });
        wells.forEach((well, w) => {
          const c = well.cell;
          const d = well.fixed ? plain[w].dia + well.J : plain[w].dia;
          fine.dia[c] = d;
          fine.rhs[c] = well.fixed ? plain[w].rhs - well.J * well.floor : plain[w].rhs + well.q;
          A.D[c] = d;
          A.iD[c] = 1 / d;
          A.iO[c] = OMEGA / d;
          if (well.fixed) for (let l = 1; l < levels.length; l++) grids[l].bd[coarse[w][l]] += well.J;
        });
        solve(accPerH);
        if (turn === 1) break;
        let wrong = false;
        for (const well of wells) {
          const p0 = fine.p[well.cell];
          // At its limit the well takes J (p + floor). At the asked rate it has p + q / J.
          const fixed = well.fixed ? well.J * (p0 + well.floor) < -well.q : p0 + well.q / well.J < -well.floor;
          if (fixed !== well.fixed) { well.fixed = fixed; wrong = true; }
        }
        if (!wrong) break;
      }
      for (const well of wells) {
        well.taken = well.fixed ? -clamp(well.J * (fine.p[well.cell] + well.floor), 0, -well.q) : well.q;
      }
    };

    // One backward Euler step of the pressure over dt, from the columns of now.
    sim.solvePressure = dt => {
      const accPerH = p.phi * p.ct * area / dt;
      kernel.assemble(p.tg, accPerH, sim.previous > 0 ? Math.min(2, dt / sim.previous) : 0);
      sim.previous = dt;
      for (let l = 1; l < levels.length; l++) grids[l].bd.fill(0);
      for (let k = 0; k < faces.length; k++) {
        const c = faceCell[k], face = faces[k];
        const w = face.T * 0.5 * (fine.lamT[c] + p.b * fine.H32[c]);
        const g = face.T * 0.5 * fine.lamG[c] * p.tg * (fine.h32[c] + face.dz);
        faceW[k] = w;
        faceG[k] = g;
        fine.dia[c] += w;
        fine.rhs[c] -= g;
        const d = fine.dia[c];
        A.D[c] = d;
        A.iD[c] = 1 / d;
        A.iO[c] = OMEGA / d;
        for (let l = 1; l < levels.length; l++) grids[l].bd[levels[l].index(face.i >> l, face.j >> l)] += w * 0.5 ** l;
      }
      const limited = [];
      for (const source of sources) {
        if (source.floor === undefined) fine.rhs[source.cell] += source.q;
        else limited.push(source);
      }
      kernel.crossing();
      if (limited.length) solveLimited(accPerH, limited);
      else solve(accPerH);
      fresh = false;
      kernel.fluxes();
    };

    // ---------------------------------------------------------------- transport

    const nbx = L.nxp >> 2;
    const words = layout.words, space = layout.runSpace;
    const lastMask = nbx % 32 ? (1 << (nbx % 32)) - 1 : -1;
    const own = new Int32Array(ny * words), wide = new Int32Array((ny + 2) * words), active = new Int32Array(ny * words);
    // The run lists: the place of each in runList, and how many runs it has.
    const ALL = 0, DUE1 = 1, DUE2 = 2, CELLS1 = 3, CELLS2 = 4;
    const count = [0, 0, 0, 0, 0];
    // Make the run list "which" from one bit for each block. With grow, each set block also
    // takes its 8 neighbours.
    const makeList = (which, bits, grow) => {
      if (grow) {
        for (let j = 0, k = 0; j < ny; j++) {
          for (let w = 0; w < words; w++, k++) {
            const x = bits[k];
            let y = x | (x << 1) | (x >>> 1);
            if (w > 0) y |= bits[k - 1] >>> 31;
            if (w + 1 < words) y |= bits[k + 1] << 31;
            wide[k + words] = w + 1 < words ? y : y & lastMask;
          }
        }
      }
      const base = which * space;
      let runs = 0;
      for (let j = 0, k = 0; j < ny; j++) {
        let open = -1; // the end (in blocks) of the run that can continue
        for (let w = 0; w < words; w++, k++) {
          let x = grow ? wide[k] | wide[k + words] | wide[k + 2 * words] : bits[k];
          while (x) {
            const first = 31 - Math.clz32(x & -x);
            const rest = ~(x >>> first);
            const length = rest ? 31 - Math.clz32(rest & -rest) : 32;
            const start = 32 * w + first;
            if (start === open) runList[base + 3 * runs - 1] += 4 * length;
            else {
              runList[base + 3 * runs] = j;
              runList[base + 3 * runs + 1] = 4 * start;
              runList[base + 3 * runs + 2] = 4 * (start + length);
              runs++;
            }
            open = start + length;
            x = length === 32 ? 0 : x & ~(((1 << length) - 1) << first);
          }
        }
      }
      count[which] = runs;
    };
    // The blocks to compute: each block with CO2 or a well, and its 8 neighbours.
    const makeActive = () => {
      own.set(flags);
      for (const source of sources) {
        if (!(source.q > 0)) continue;
        const i = (source.block % nx) >> 2;
        own[((source.block - source.block % nx) / nx) * words + (i >> 5)] |= 1 << (i & 31);
      }
      makeList(ALL, own, true);
      // A block that stops must have the longest period again, and no old values.
      for (let j = 0, k = 0; j < ny; j++) {
        for (let w = 0; w < words; w++, k++) {
          const now = wide[k] | wide[k + words] | wide[k + 2 * words];
          for (let off = active[k] & ~now; off; off &= off - 1) {
            const q = L.index(4 * (32 * w + 31 - Math.clz32(off & -off)), j);
            fine.per.fill(4, q, q + 4);
            fine.rate.fill(0, q, q + 4);
            fast[k] &= ~(off & -off);
            middle[k] &= ~(off & -off);
          }
          active[k] = now;
        }
      }
      dirty = false;
    };

    // Open edges: CO2 leaves where its own potential drops outward. flux: kg... the volume rate.
    const edgeFlux = k => {
      const c = faceCell[k];
      if (!(fine.h32[c] > H_EPS)) return 0;
      const face = faces[k];
      const drop = fine.p[c] + p.tg * (fine.h[c] + face.dz);
      return drop > 0 ? face.T * p.a * Math.min(fine.h[c], fine.H32[c]) * drop : 0;
    };

    // The periods and the base step for the next super step, from the rates of this one.
    let fresh = false, largest = 0;
    const setPeriods = () => {
      const { h32, H32, rate } = fine;
      for (let k = 0; k < faces.length; k++) {
        const c = faceCell[k];
        if (!(h32[c] > H_EPS)) continue;
        const face = faces[k];
        const drop = fine.p[c] + p.tg * (fine.h[c] + face.dz);
        rate[c] += face.T * p.a * (Math.max(0, drop) + p.tg * Math.min(fine.h[c], H32[c]));
      }
      kernel.stiffest(ALL * space, count[ALL]);
      largest = scratch[1];
      // A well cell fills fast, and the rates are those of the state before. The flux out of a
      // well is at most its rate, and the derivative of the fractional flow is largest at the
      // column of now, so this bound holds for the steps to come. It also covers a dry well.
      for (const source of sources) {
        if (source.q > 0) largest = Math.max(largest, source.q * fine.dfrac[source.cell]);
      }
      kernel.periods(largest, ALL * space, count[ALL]);
      // A well cell gets its inflow in each base step.
      for (const source of sources) {
        if (!(source.q > 0)) continue;
        const i = (source.block % nx) >> 2, k = ((source.block - source.block % nx) / nx) * words + (i >> 5);
        fine.per.fill(1, source.cell - (source.block % 4), source.cell - (source.block % 4) + 4);
        fast[k] |= 1 << (i & 31);
        middle[k] |= 1 << (i & 31);
      }
      makeList(DUE1, fast, true);
      makeList(DUE2, middle, true);
      makeList(CELLS1, fast, false);
      makeList(CELLS2, middle, false);
    };

    // The values of all cells from their columns, as the update makes them.
    const derive = () => {
      const a = fr(p.a), b = fr(p.b), ab = fr(a * b), eps = fr(H_EPS);
      const { h32, H32, lamG, lamT, brine, frac, dfrac } = fine;
      for (let j = 0; j < ny; j++) {
        for (let q = L.index(0, j), end = q + nx; q < end; q++) {
          const H = H32[q], x = h32[q];
          const gas = x > eps ? fr(a * Math.min(x, H)) : 0;
          const water = fr(b * Math.max(0, fr(H - x)));
          const total = fr(gas + water);
          const inv = fr(1 / total);
          lamG[q] = gas;
          brine[q] = water;
          lamT[q] = total;
          frac[q] = gas * inv;
          dfrac[q] = fr(fr(ab * H) * inv) * inv;
        }
      }
    };

    // One super step of the transport, at most dtMax. Gives the time that it took.
    sim.transport = dtMax => {
      if (dirty) makeActive();
      if (!fresh) {
        // The rates of the state now, with no flux into the cells.
        kernel.fluxRate(p.a, p.b, p.tg, 4, 0, ALL * space, count[ALL]);
        setPeriods();
        fresh = true;
      }
      const storage = p.phi * Math.max(1e-3, 1 - p.swr - p.sgr) * area;
      const stable = largest > 0 ? CFL * storage / largest : dtMax;
      // The number of base steps in this super step: 1, 2 or 4.
      const need = Math.ceil(dtMax / stable);
      const top = need >= 3 ? TOP : need === 2 ? Math.min(2, TOP) : 1;
      const dt = Math.min(stable, dtMax / top);
      let rose = false;
      // The last super step of a run needs no rates: a pressure solve comes next, and it makes
      // them old. Without a solve, the next super step measures them again.
      const last = dtMax - dt * top <= 1;
      for (let m = 0; m < top; m++) {
        // Links with a period that divides m are due; cells with a period that divides m + 1 end.
        const due = m ? m & -m : top;
        const end = (m + 1) & -(m + 1);
        const links = m === 0 || due >= top ? ALL : due === 1 ? DUE1 : DUE2;
        const cells = end >= top ? ALL : end === 1 ? CELLS1 : CELLS2;
        kernel[m || last ? 'flux' : 'fluxRate'](p.a, p.b, p.tg, top, due, links * space, count[links]);
        let q = 0;
        for (const source of sources) {
          if (!(source.q > 0)) continue;
          fine.net[source.cell] += source.q;
          q += source.q;
        }
        let outflow = 0;
        for (let k = 0; k < faces.length; k++) {
          const period = Math.min(fine.per[faceCell[k]], top);
          if (m % period) continue;
          const flux = edgeFlux(k);
          if (!flux) continue;
          fine.net[faceCell[k]] -= flux * period;
          outflow += flux * period;
        }
        if (kernel.update(dt / area, p.disRate * dt, top, p.rhoG, p.phi * (1 - p.swr), p.phi * p.sgr, p.disCap * p.phi, p.a, p.b, cells * space, count[cells])) rose = true;
        sim.dissolved += scratch[0] * area;
        sim.exited += outflow * dt * p.rhoG;
        sim.injected += q * dt * p.rhoG;
        sim.work++;
      }
      // The rates of the first base step give the periods of the next super step.
      if (last) fresh = false;
      else setPeriods();
      sim.t += dt * top;
      sim.steps++;
      if (rose) { dirty = true; }
      return dt * top;
    };

    // No pressure solve: the total flux is zero.
    sim.stopFlux = () => { for (const U of main.U) U.fill(0); };

    // ---------------------------------------------------------------- reading

    sim.column = cell => fine.h[at[cell]];
    sim.trailColumn = cell => fine.hMax[at[cell]];
    sim.pressure = cell => fine.p[at[cell]];
    // Calls back for each cell whose mobile column is more than the threshold.
    sim.forColumns = (threshold, visit) => {
      if (dirty) makeActive();
      for (let r = 0; r < count[ALL]; r++) {
        const j = runList[3 * r], first = runList[3 * r + 1], end = Math.min(nx, runList[3 * r + 2]);
        for (let i = first, q = L.index(first, j); i < end; i++, q++) if (fine.h[q] > threshold) visit(j * nx + i);
      }
    };
    // Fills arrays of nx × ny: mobile column m, column with trapped CO2 m, pressure bar.
    sim.frameArrays = (column, trail, pressure) => {
      const { h32, hMax, h, p: rise } = fine;
      const scale = 1 / BAR;
      for (let j = 0, c = 0; j < ny; j++) {
        const start = L.index(0, j);
        column.set(h32.subarray(start, start + nx), c);
        for (let q = start, end = start + nx; q < end; q++, c++) {
          trail[c] = hMax[q] > h[q] ? hMax[q] - h[q] : 0;
          pressure[c] = rise[q] * scale;
        }
      }
    };
    // The pressure of a well: its cell plus the near-well term. q is the volume rate (above 0
    // CO2, below 0 salt water), factorValue the permeability factor at the well.
    //
    // Salt water: the term of Peaceman. CO2: buoyancy drives a part of the flow near the well,
    // outside the zone of the well itself.
    // There only CO2 flows, so the pressure of the salt water is flat and the column h falls
    // with the distance r: h² = he² + C ln(re / r), with C = q / (π k a Δρ g) and he the column
    // at the well radius re of the stencil. The cell holds the mean column, so he² = h² +
    // CELL_MEAN C. The viscous term of Peaceman acts only where CO2 fills the whole thickness
    // (the zone of the well, and farther out when C is large), and the change of the column
    // from the cell to re takes its share of the pressure.
    const wellLog = Math.log(WELL_RADIUS * model.dx / WELL_BORE);
    const zoneLog = Math.log(WELL_ZONE / WELL_BORE), outerLog = Math.log(WELL_RADIUS * model.dx / WELL_ZONE);
    // For salt water: the volume rate for each Pa between the cell and the bottom of the well.
    // It is the inverse of the term that wellPressure adds.
    const wellIndex = (cell, factorValue) => 2 * Math.PI * p.k * factorValue * H[cell] / (wellLog * p.muW);
    sim.wellPressure = (cell, q, water, factorValue) => {
      const c = at[cell], value = fine.p[c], k = p.k * factorValue, thick = H[cell];
      if (!q) return value;
      if (water || q < 0) return value + q * wellLog * p.muW / (2 * Math.PI * k * thick);
      const h = fine.h[c];
      const spread = q / (Math.PI * k * p.a * p.tg);
      const edge = Math.min(thick * thick, h * h + CELL_MEAN * spread);
      const he = Math.sqrt(edge);
      // The part of the buoyancy that the salt water pressure sees, at the mean of h and he.
      const mid = 0.5 * (h + he);
      const share = p.a * mid / (p.a * mid + p.b * Math.max(0, thick - mid));
      const filled = zoneLog + Math.max(0, outerLog - (thick * thick - edge) / spread);
      return value - p.tg * (he - h) * share + q * filled / (2 * Math.PI * k * p.a * thick);
    };

    // CO2 in kg by where it is, as VE2D.inventory counts it.
    sim.inventory = () => {
      const mobileFactor = p.rhoG * p.phi * (1 - p.swr) * area;
      const residualFactor = p.rhoG * p.phi * p.sgr * area;
      let mobile = 0, structural = 0, residual = 0, total = 0;
      const { s, h, hMax } = fine, { zSpill } = model;
      for (let j = 0, c = 0; j < ny; j++) {
        for (let q = L.index(0, j), end = q + nx; q < end; q++, c++) {
          if (!(s[q] > 0)) continue;
          total += s[q];
          mobile += h[q];
          residual += hMax[q] - h[q];
          const closure = zSpill[c] - zt[c];
          if (closure > 0) structural += h[q] < closure ? h[q] : closure;
        }
      }
      mobile *= mobileFactor;
      structural *= mobileFactor;
      residual *= residualFactor;
      const result = {
        injected: sim.injected, free: Math.max(0, mobile - structural), structural, residual: Math.max(0, residual),
        dissolved: sim.dissolved, exited: sim.exited, inRock: total * area * p.rhoG
      };
      result.balance = result.injected - (result.inRock + result.dissolved + result.exited);
      return result;
    };

    // ---------------------------------------------------------------- stored states

    // A stored year is small: the pressure on blocks of cells, and only the cells that hold or
    // held CO2. The pressure changes smoothly, except at a well and across a fault. So the
    // cells near a fault and the cells that the caller names (the wells) keep their own value.
    const nearFaults = [];
    for (let c = 0; c < nx * ny && model.faultLines.length; c++) {
      const x = model.xc[c % nx], y = model.yc[(c - c % nx) / nx];
      const near = model.faultLines.some(([x0, y0, x1, y1]) => {
        const u = x1 - x0, v = y1 - y0, t = clamp(((x - x0) * u + (y - y0) * v) / (u * u + v * v), 0, 1);
        return Math.max(Math.abs(x - x0 - t * u), Math.abs(y - y0 - t * v)) < 1.5 * BLOCK * model.dx;
      });
      if (near) nearFaults.push(c);
    }
    // The cells with their own pressure, and that pressure.
    const ownPressure = keep => {
      const kept = Int32Array.from(nearFaults.concat(keep));
      return { kept, keptP: Float32Array.from(kept, c => fine.p[at[c]]) };
    };
    const bnx = Math.ceil(nx / BLOCK), bny = Math.ceil(ny / BLOCK);
    const blockPressure = () => {
      const out = new Float32Array(bnx * bny);
      for (let b = 0, y = 0; y < ny; y += BLOCK) {
        const rows = Math.min(BLOCK, ny - y);
        for (let x = 0; x < nx; x += BLOCK, b++) {
          const columns = Math.min(BLOCK, nx - x);
          let sum = 0;
          for (let j = 0, start = L.index(x, y); j < rows; j++, start += L.S) {
            for (let q = start; q < start + columns; q++) sum += fine.p[q];
          }
          out[b] = sum / (rows * columns);
        }
      }
      return out;
    };
    // The place of each cell between the centres of the blocks, and the part of the way.
    const between = (cells, blocks) => {
      const first = new Int32Array(cells), part = new Float64Array(cells);
      for (let i = 0; i < cells; i++) {
        const x = (i + 0.5) / BLOCK - 0.5, at0 = clamp(Math.floor(x), 0, blocks - 2);
        first[i] = at0;
        part[i] = clamp(x - at0, 0, 1);
      }
      return { first, part };
    };
    const acrossX = between(nx, bnx), acrossY = between(ny, bny);
    // Gives the pressure of each cell from the values of the blocks (bilinear).
    const spreadPressure = (blocks, kept, values, write) => {
      for (let j = 0, c = 0; j < ny; j++) {
        const row = acrossY.first[j] * bnx, v = acrossY.part[j];
        for (let i = 0; i < nx; i++, c++) {
          const b = row + acrossX.first[i], u = acrossX.part[i];
          const low = blocks[b] + u * (blocks[b + 1] - blocks[b]), high = blocks[b + bnx] + u * (blocks[b + bnx + 1] - blocks[b + bnx]);
          write(c, low + v * (high - low));
        }
      }
      for (let k = 0; k < kept.length; k++) write(kept[k], values[k]);
    };
    // The cells that a test picks, as one bit for each cell.
    const pick = test => {
      const bits = new Uint32Array(Math.ceil(nx * ny / 32));
      let count = 0;
      for (let c = 0; c < nx * ny; c++) {
        if (!test(at[c])) continue;
        bits[c >> 5] |= 1 << (c & 31);
        count++;
      }
      return { bits, count };
    };
    const each = (bits, visit) => {
      for (let w = 0, k = 0; w < bits.length; w++) {
        for (let left = bits[w]; left; left &= left - 1, k++) visit(32 * w + 31 - Math.clz32(left & -left), k);
      }
    };

    // h from s and hMax. A stored state and the running state use the same values.
    const columnOf = (s, hm) => {
      const drain = p.phi * (1 - p.swr), res = p.phi * p.sgr;
      return s >= drain * hm ? s / drain : s >= res * hm ? (s - res * hm) / (drain - res) : 0;
    };
    const settle = q => { const value = columnOf(fine.s[q], fine.hMax[q]); fine.h[q] = value; fine.h32[q] = value; };

    // All that the next steps use and that a stored state does not hold starts again.
    const restart = () => {
      derive();
      fresh = false;
      fine.per.fill(4);
      fine.rate.fill(0);
      fine.net.fill(0);
      fast.fill(0);
      middle.fill(0);
      active.fill(0);
      flags.fill(0);
      for (let c = 0; c < nx * ny; c++) {
        if (fine.s[at[c]] > S_MIN) flags[((c - c % nx) / nx) * words + ((c % nx) >> 7)] |= 1 << (((c % nx) >> 2) & 31);
      }
      dirty = true;
      sim.previous = 0;
    };

    // The whole state, to go back to it. It also makes the running state equal to the stored
    // one: the same actions then give the same bits with and without a rewind. Only values of
    // the rock that do not carry mass are made shorter, so the mass stays exact.
    sim.save = (keep = []) => {
      const { bits, count } = pick(q => fine.s[q] > 0 || fine.md[q] > 0 || fine.hMax[q] > TRAIL_MIN);
      const saved = {
        t: sim.t, steps: sim.steps, injected: sim.injected, exited: sim.exited, dissolved: sim.dissolved,
        bits, s: new Float64Array(count), hMax: new Float32Array(count), md: new Float32Array(count),
        p: blockPressure(), ...ownPressure(keep)
      };
      each(bits, (c, k) => {
        const q = at[c];
        saved.s[k] = fine.s[q];
        saved.hMax[k] = fine.hMax[q];
        saved.md[k] = fine.md[q];
      });
      load(saved);
      return saved;
    };
    const load = saved => {
      for (const name of ['s', 'hMax', 'h', 'md', 'h32']) fine[name].fill(0);
      each(saved.bits, (c, k) => {
        const q = at[c];
        fine.s[q] = saved.s[k];
        fine.hMax[q] = saved.hMax[k];
        fine.md[q] = saved.md[k];
        settle(q);
      });
      spreadPressure(saved.p, saved.kept, saved.keptP, (c, value) => { fine.p[at[c]] = value; });
      restart();
    };
    sim.load = saved => {
      for (const U of main.U) U.fill(0);
      Object.assign(sim, { t: saved.t, steps: saved.steps, injected: saved.injected, exited: saved.exited, dissolved: saved.dissolved });
      load(saved);
    };

    // A picture of the state: only what a frame shows. The run does not change.
    sim.picture = (keep = []) => {
      const { bits, count } = pick(q => fine.h[q] > TRAIL_MIN || fine.hMax[q] > TRAIL_MIN);
      const picture = {
        bits, h: new Uint16Array(count), trail: new Uint16Array(count),
        p: blockPressure(), ...ownPressure(keep)
      };
      each(bits, (c, k) => {
        const q = at[c], unit = 65535 / H[c];
        picture.h[k] = Math.min(65535, Math.round(fine.h[q] * unit));
        picture.trail[k] = clamp(Math.round((fine.hMax[q] - fine.h[q]) * unit), 0, 65535);
      });
      return picture;
    };
    // Fills the arrays of a frame from a stored state or from a picture. The run does not change.
    sim.show = (stored, column, trail, pressureBar) => {
      column.fill(0);
      trail.fill(0);
      each(stored.bits, (c, k) => {
        if (stored.s) {
          const h = columnOf(stored.s[k], stored.hMax[k]);
          column[c] = h;
          trail[c] = Math.max(0, stored.hMax[k] - h);
        } else {
          column[c] = stored.h[k] * H[c] / 65535;
          trail[c] = stored.trail[k] * H[c] / 65535;
        }
      });
      const scale = 1 / BAR;
      spreadPressure(stored.p, stored.kept, stored.keptP, (c, value) => { pressureBar[c] = value * scale; });
    };

    derive();
    fine.per.fill(4);

    sim.views = fine;
    sim.index = at;
    sim.kernel = kernel; // for the tests and the profile
    return sim;
  };

  return { build, createSim, supportsSimd, layoutFor, kernelsFor, encodeModule, CFL, WELL_RADIUS, FAULT_LENGTH, PRESSURE_TOL };
});
