// The picture of the storage site game: a block model on a printed map sheet.
// One WebGL2 canvas, no library, no rules. A plain 2D version covers the other devices.
// A static pass draws the block when the camera, the size or the site changes. A frame
// pass copies it and draws only what can change.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.StorageGameView = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEG = Math.PI / 180;
  const CAMERAS = Object.freeze({ block: Object.freeze({ az: 24, el: 48 }), above: Object.freeze({ az: 0, el: 90 }) });
  const STRETCH = 15;       // vertical stretch of the relief
  const RELIEF_FULL = 0.18; // km of real relief that fits at the full stretch
  const SLAB = 0.6;         // km, width of the two back walls
  const MOVE_MS = 600;
  const LOSS_MS = 1500;
  const SLIP = 0.2;         // km on the screen
  const LIGHT = [-0.56, 0.56, 0.61];

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = t => { const k = clamp(t, 0, 1); return k * k * (3 - 2 * k); };
  const hex = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16) / 255);

  const INK = '#2a2947';
  // Layers from the bottom of the block to the sea floor: colour and pattern.
  // Patterns: 1 dots, 2 dashes, 3 bricks, 4 crosses, 5 cross beds.
  const LAYERS = Object.freeze([
    ['#c4877a', 5], // old red rock
    ['#ecdbe0', 4], // salt
    ['#a98ba6', 2], // mudstone
    ['#e2bfc6', 1], // reservoir sandstone
    ['#a47a9d', 2], // mudstone seal
    ['#a6c6d1', 2], // Jurassic
    ['#b7c9a3', 1], // Lower Cretaceous
    ['#e4e8d5', 3], // chalk
    ['#ebc29d', 2], // Palaeogene
    ['#f2e5b9', 1]  // young sand
  ]);

  // ------------------------------------------------------------------ the rock surface

  const makeSurface = geometry => {
    const { lx, ly, top, thick } = geometry;
    let min = Infinity, max = -Infinity, sum = 0;
    for (const d of top.values) { if (d < min) min = d; if (d > max) max = d; sum += d; }
    const mean = sum / top.values.length;
    const relief = (max - min) / 1000;
    const stretch = relief > RELIEF_FULL ? Math.max(8, STRETCH * RELIEF_FULL / relief) : STRETCH;
    const zOf = depth => (mean - depth) * stretch / 1000;
    let thickMax = 0, thickSum = 0;
    for (const t of thick.values) { if (t > thickMax) thickMax = t; thickSum += t; }

    const sample = (field, x, y) => {
      const u = clamp(x / lx, 0, 1) * (field.nx - 1);
      const v = clamp(y / ly, 0, 1) * (field.ny - 1);
      const i = Math.min(field.nx - 2, Math.floor(u));
      const j = Math.min(field.ny - 2, Math.floor(v));
      const a = u - i, b = v - j, c = j * field.nx + i, z = field.values;
      return (z[c] * (1 - a) + z[c + 1] * a) * (1 - b) + (z[c + field.nx] * (1 - a) + z[c + field.nx + 1] * a) * b;
    };

    const faults = (geometry.faults || []).slice(0, 3).map(f => {
      const [x0, y0, x1, y1] = f.line;
      const len = Math.hypot(x1 - x0, y1 - y0) || 1;
      const tx = (x1 - x0) / len, ty = (y1 - y0) / len;
      return { x0, y0, x1, y1, mx: (x0 + x1) / 2, my: (y0 + y1) / 2, tx, ty, nx: -ty, ny: tx, half: len / 2, throw: f.throw, down: 1 };
    });
    const step = Math.max(lx / (top.nx - 1), ly / (top.ny - 1));
    const NEAR = 1.5 * step, FAR = 2.6 * step;
    const sideOf = (f, x, y) => (x - f.mx) * f.nx + (y - f.my) * f.ny;
    const alongOf = (f, x, y) => ((x - f.mx) * f.tx + (y - f.my) * f.ty) / f.half;

    // The depth on one side of a fault. Near the trace it comes from two points further out.
    const depthOnSide = (x, y, f, s) => {
      const d = sideOf(f, x, y);
      if (s * d >= NEAR) return sample(top, x, y);
      const fx = x - f.nx * d, fy = y - f.ny * d;
      const a = sample(top, fx + f.nx * s * NEAR, fy + f.ny * s * NEAR);
      const b = sample(top, fx + f.nx * s * FAR, fy + f.ny * s * FAR);
      return a + (b - a) * (s * d - NEAR) / (FAR - NEAR);
    };

    // side: an optional array with the side (+1 or -1) of each fault.
    const depthAt = (x, y, side) => {
      for (let k = 0; k < faults.length; k++) {
        const f = faults[k];
        if (Math.abs(alongOf(f, x, y)) > 1) continue;
        const d = sideOf(f, x, y);
        const s = side && side[k] ? side[k] : d >= 0 ? 1 : -1;
        if (s * d < NEAR) return depthOnSide(x, y, f, s);
      }
      return sample(top, x, y);
    };
    for (const f of faults) f.down = depthOnSide(f.mx, f.my, f, 1) >= depthOnSide(f.mx, f.my, f, -1) ? 1 : -1;

    const zMax = zOf(min), zMin = zOf(max);
    const zTop = zMax + 3.15;
    const zBase = zMin - thickMax * stretch / 1000 - 2.05;

    // The crest of the main dome. A slope has its high point at an edge and no salt pillow.
    const at = top.values.indexOf(min);
    const crest = { x: lx * (at % top.nx) / (top.nx - 1), y: ly * Math.floor(at / top.nx) / (top.ny - 1) };
    const domed = crest.x > 2500 && crest.x < lx - 2500 && crest.y > 2000 && crest.y < ly - 2000;

    // Look from the side that shows the walls of the fault steps.
    const seen = turn => faults.reduce((score, f) => score - f.down * (f.nx * Math.sin(turn * DEG) + f.ny * Math.cos(turn * DEG)) * f.half, 0);
    const mirror = seen(-CAMERAS.block.az) > seen(CAMERAS.block.az) + 1;
    const thickZ = (x, y) => sample(thick, x, y) * stretch / 1000;

    // The nine boundaries of the column at one place, from the salt base to the last layer
    // below the sea floor. floor is the height of the reservoir top, s runs along a face,
    // off is the distance along the face from the crest of the dome in km.
    // Each layer above: share of the height, how much it follows the floor, least thickness, wave.
    const ABOVE = [[0.11, 0.82, 0.3, 0.035], [0.33, 0.56, 0.24, 0.075], [0.47, 0.42, 0.18, 0.055], [0.71, 0.22, 0.3, 0.085], [0.855, 0.08, 0.2, 0.06]];
    const horizons = (x, y, floor, s, off) => {
      const resBase = floor - thickZ(x, y);
      // Beds below the reservoir are thin over the salt pillow and thick beside it.
      const beside = domed ? 1 - Math.exp(-((off / 3.6) ** 2)) : 0.35;
      const mudBase = resBase - 0.2 - 0.62 * beside - 0.035 * Math.sin(s * 1.3 + 0.6);
      let saltBase = zBase + 0.66 + 0.12 * (floor - zMin) + 0.05 * Math.sin(s * 0.62 + 2.1) + 0.02 * Math.sin(s * 2.6);
      saltBase = Math.min(saltBase, mudBase - 0.2);
      const out = [saltBase, mudBase, resBase, floor];
      let last = floor;
      for (let k = 0; k < ABOVE.length; k++) {
        const [share, damp, least, amp] = ABOVE[k];
        const wave = amp * (Math.sin(s * (0.42 + 0.17 * k) + 1.9 * k) + 0.45 * Math.sin(s * (1.35 + 0.29 * k) + 2.6 * k));
        let h = share * zTop + damp * floor + wave;
        if (k === 4) {
          // An erosion surface with two old channels.
          h += 0.03 * Math.sin(s * 5.1) * Math.sin(s * 1.9 + 1) - 0.24 * Math.exp(-(((s - 5.2) / 0.55) ** 2)) - 0.17 * Math.exp(-(((s - 13.4) / 0.8) ** 2));
        }
        h = Math.max(h, last + least);
        h = Math.min(h, zTop - (ABOVE.length - k) * 0.13);
        out.push(h);
        last = h;
      }
      return out;
    };

    return {
      lx, ly, mean, minDepth: min, maxDepth: max, stretch, zOf, zMin, zMax, zTop, zBase, faults, step, crest, domed, mirror,
      turn: mirror ? -CAMERAS.block.az : CAMERAS.block.az,
      thickMean: thickSum / thick.values.length,
      X: x => (x - lx / 2) / 1000,
      Y: y => (y - ly / 2) / 1000,
      sample, sideOf, alongOf, depthOnSide, depthAt, horizons, near: NEAR,
      zAt: (x, y, side) => zOf(depthAt(x, y, side))
    };
  };

  // ------------------------------------------------------------------ camera

  // A camera is one object that stays. A camera move writes new numbers into it, so a move
  // makes no garbage.
  const newCamera = () => {
    const camera = {
      az: 0, el: 90, above: 1, scale: 1, width: 0, height: 0, cx: 0, cy: 0, mx: 0, my: 0,
      r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, -1], view: [0, 0, 1], matrix: new Float32Array(16),
      box: { x0: 0, x1: 0, y0: 0, y1: 0, z0: 0, z1: 0 },
      toScreen: p => screenInto(camera, p[0], p[1], p[2], [0, 0, 0]),
      ray: (left, top) => {
        const sx = camera.mx + (left - camera.cx) / camera.scale, sy = camera.my - (top - camera.cy) / camera.scale;
        const { r, u } = camera;
        return { o: [r[0] * sx + u[0] * sy, r[1] * sx + u[1] * sy, r[2] * sx + u[2] * sy], d: camera.f };
      }
    };
    return camera;
  };

  // The screen place (CSS px) and the view depth of a point, written into out.
  const screenInto = (c, x, y, z, out) => {
    out[0] = c.cx + (x * c.r[0] + y * c.r[1] + z * c.r[2] - c.mx) * c.scale;
    out[1] = c.cy - (x * c.u[0] + y * c.u[1] + z * c.u[2] - c.my) * c.scale;
    out[2] = x * c.f[0] + y * c.f[1] + z * c.f[2];
    return out;
  };

  const boxOf = (surface, above, box) => {
    const w = surface.lx / 2000, h = surface.ly / 2000, slab = SLAB * (1 - above);
    box.x0 = -w - (surface.mirror ? slab : 0);
    box.x1 = w + (surface.mirror ? 0 : slab);
    box.y0 = -h;
    box.y1 = h + slab;
    box.z0 = lerp(surface.zBase, 0, above);
    box.z1 = lerp(surface.zTop, 0, above);
    return box;
  };

  // Parallel projection. az turns the view, el tilts it (90 is straight down).
  const HALF_DEPTH = 60;   // km from the middle of the depth range to its ends
  const makeCamera = (surface, az, el, width, height, into) => {
    const camera = into || newCamera();
    const a = az * DEG, e = el * DEG;
    const sa = Math.sin(a), ca = Math.cos(a), se = Math.sin(e), ce = el >= 90 ? 0 : Math.cos(e);
    const { r, u, f } = camera;
    r[0] = ca; r[1] = -sa; r[2] = 0;
    u[0] = sa * se; u[1] = ca * se; u[2] = ce;
    f[0] = sa * ce; f[1] = ca * ce; f[2] = -se;
    const above = smooth((el - CAMERAS.block.el) / (90 - CAMERAS.block.el));
    const box = boxOf(surface, above, camera.box);
    let ax = Infinity, bx = -Infinity, ay = Infinity, by = -Infinity;
    for (let k = 0; k < 8; k++) {
      const x = k & 1 ? box.x1 : box.x0, y = k & 2 ? box.y1 : box.y0, z = k & 4 ? box.z1 : box.z0;
      const sx = x * r[0] + y * r[1] + z * r[2], sy = x * u[0] + y * u[1] + z * u[2];
      ax = Math.min(ax, sx); bx = Math.max(bx, sx); ay = Math.min(ay, sy); by = Math.max(by, sy);
    }
    const padX = width * lerp(0.045, 0.06, above);
    const padTop = height * 0.06, padBottom = height * 0.07;
    const scale = Math.max(1e-6, Math.min((width - 2 * padX) / (bx - ax), (height - padTop - padBottom) / (by - ay)));
    const cx = width / 2, cy = padTop + (height - padTop - padBottom) / 2;
    const mx = (ax + bx) / 2, my = (ay + by) / 2;
    camera.az = az; camera.el = el; camera.above = above; camera.scale = scale;
    camera.width = width; camera.height = height;
    camera.cx = cx; camera.cy = cy; camera.mx = mx; camera.my = my;
    camera.view[0] = -f[0]; camera.view[1] = -f[1]; camera.view[2] = -f[2];
    // Column-major matrix from world km to clip space.
    const kx = 2 * scale / width, ky = 2 * scale / height;
    const m = camera.matrix;
    m[0] = r[0] * kx; m[1] = u[0] * ky; m[2] = f[0] / HALF_DEPTH; m[3] = 0;
    m[4] = r[1] * kx; m[5] = u[1] * ky; m[6] = f[1] / HALF_DEPTH; m[7] = 0;
    m[8] = r[2] * kx; m[9] = u[2] * ky; m[10] = f[2] / HALF_DEPTH; m[11] = 0;
    m[12] = 2 * (cx - mx * scale) / width - 1;
    m[13] = 1 - 2 * (cy + my * scale) / height;
    m[14] = 0; m[15] = 1;
    return camera;
  };

  // ------------------------------------------------------------------ project and pick

  // where: 'roof' is the top end of a well, 'top' is the point on the reservoir.
  const projectPoint = (surface, camera, x, y, where) => {
    const z = where === 'roof' ? surface.zTop : surface.zAt(x, y);
    const [left, top] = camera.toScreen([surface.X(x), surface.Y(y), z]);
    const visible = x >= 0 && x <= surface.lx && y >= 0 && y <= surface.ly && left >= 0 && left <= camera.width && top >= 0 && top <= camera.height;
    return { left, top, visible };
  };

  // The point of the reservoir top under a screen point, or null.
  const pickPoint = (surface, camera, left, top) => {
    const { o, d } = camera.ray(left, top);
    const { lx, ly } = surface;
    let t0 = (surface.zMax + 0.6 - o[2]) / d[2];
    let t1 = (surface.zMin - 0.6 - o[2]) / d[2];
    const entry = t0;
    // Clip the ray to the footprint of the block.
    for (const [axis, size] of [[0, lx / 2000], [1, ly / 2000]]) {
      const edge = size + 1e-7;
      if (Math.abs(d[axis]) < 1e-12) { if (Math.abs(o[axis]) > edge) return null; continue; }
      const a = (-edge - o[axis]) / d[axis], b = (edge - o[axis]) / d[axis];
      t0 = Math.max(t0, Math.min(a, b));
      t1 = Math.min(t1, Math.max(a, b));
    }
    if (t0 > t1) return null;
    const at = t => [clamp((o[0] + d[0] * t) * 1000 + lx / 2, 0, lx), clamp((o[1] + d[1] * t) * 1000 + ly / 2, 0, ly)];
    const gap = t => { const [x, y] = at(t); return o[2] + d[2] * t - surface.zAt(x, y); };
    let before = gap(t0);
    if (before <= 0) {
      // The ray comes in below the surface through a side of the block: a cut face.
      if (t0 > entry + 1e-9 || before < -1e-6) return null;
    }
    const steps = Math.max(8, Math.ceil((t1 - t0) * Math.hypot(d[0], d[1]) / 0.04));
    let last = t0;
    for (let i = 1; i <= steps; i++) {
      const t = lerp(t0, t1, i / steps);
      const g = gap(t);
      if (g <= 0) {
        let lo = last, hi = t;
        for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (gap(m) > 0) lo = m; else hi = m; }
        const [x, y] = at(hi);
        return { x, y };
      }
      last = t;
      before = g;
    }
    return null;
  };

  // Device pixels for each CSS pixel: the full resolution of the screen.
  const renderScale = (width, height, dpr) => dpr || 1;

  // ------------------------------------------------------------------ meshes
  // Nothing from here to prepare() uses the DOM, so a worker can make all of it.

  // Two passes of a moving mean in each direction.
  const boxBlur = (source, nx, ny, radius) => {
    let from = source;
    for (const along of [true, false, true, false]) {
      const to = new Float32Array(nx * ny);
      const len = along ? nx : ny, lines = along ? ny : nx, stride = along ? 1 : nx;
      for (let l = 0; l < lines; l++) {
        const base = along ? l * nx : l;
        let sum = 0;
        for (let i = -radius; i <= radius; i++) sum += from[base + clamp(i, 0, len - 1) * stride];
        for (let i = 0; i < len; i++) {
          to[base + i * stride] = sum / (2 * radius + 1);
          sum += from[base + clamp(i + radius + 1, 0, len - 1) * stride] - from[base + clamp(i - radius, 0, len - 1) * stride];
        }
      }
      from = to;
    }
    return from;
  };

  // Soft cast shadow and hollow/ridge value on the depth nodes.
  const nodeLight = (surface, top) => {
    const { nx, ny, values } = top;
    const { lx, ly } = surface;
    const n = nx * ny;
    const blur = (source, radius) => boxBlur(source, nx, ny, radius);
    const wide = blur(Float32Array.from(values), Math.round(1300 / (lx / (nx - 1))));
    const cast = new Float32Array(n), cavity = new Float32Array(n);
    // The 20 samples toward the sun have the same offsets for all nodes, so the offsets and
    // the four weights are made one time, in flat arrays.
    const SAMPLES = 20;
    const offset = new Int32Array(SAMPLES), rows = new Int32Array(SAMPLES), gain = new Float64Array(SAMPLES), left = new Float64Array(SAMPLES);
    const w00 = new Float64Array(SAMPLES), w10 = new Float64Array(SAMPLES), w01 = new Float64Array(SAMPLES), w11 = new Float64Array(SAMPLES);
    const across = new Float64Array(SAMPLES);
    for (let k = 0; k < SAMPLES; k++) {
      const r = 130 * (k + 1);
      const du = -Math.SQRT1_2 * r / (lx / (nx - 1)), dv = Math.SQRT1_2 * r / (ly / (ny - 1));
      const di = Math.floor(du), dj = Math.floor(dv), a = du - di, b = dv - dj;
      offset[k] = dj * nx + di;
      rows[k] = dj;
      gain[k] = surface.stretch / r;
      left[k] = -du;
      across[k] = a;
      w00[k] = (1 - a) * (1 - b); w10[k] = a * (1 - b); w01[k] = (1 - a) * b; w11[k] = a * b;
    }
    const down = Math.SQRT1_2 / (ly / (ny - 1)) * 130;
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const c = j * nx + i;
        const depth = values[c];
        let slope = -1;
        for (let k = 0; k < SAMPLES; k++) {
          // The samples end at the west and north borders of the grid.
          if (i < left[k] || j + down * (k + 1) > ny - 1) break;
          let there;
          if (j + rows[k] <= ny - 2) {
            const at = c + offset[k];
            there = values[at] * w00[k] + values[at + 1] * w10[k] + values[at + nx] * w01[k] + values[at + nx + 1] * w11[k];
          } else {
            // In the last row of cells the sample lies on the row itself.
            const at = c + offset[k] - nx, a = across[k];
            there = values[at + nx] * (1 - a) + values[at + nx + 1] * a;
          }
          const rise = (depth - there) * gain[k];
          if (rise > slope) slope = rise;
        }
        cast[c] = smooth((slope - 0.16) / 0.3);
        cavity[c] = clamp((wide[c] - depth) * surface.stretch / 1000 * 2.6, -1, 1);
      }
    }
    return { cast: blur(cast, 2), cavity };
  };

  // The slope of the rock at each node, from its two neighbours in the row and in the column
  // (2.5 node steps to each side), stretched as the picture is.
  const slopeStep = (lx, nx) => 2.5 * lx / (nx - 1);
  const between = (values, from, stride, size, u) => {
    const i = Math.min(size - 2, Math.floor(u));
    const a = u - i;
    return values[from + i * stride] * (1 - a) + values[from + (i + 1) * stride] * a;
  };
  const nodeSlope = (surface, top, i, j, out) => {
    const { nx, ny, values } = top;
    const { lx, ly } = surface;
    const delta = slopeStep(lx, nx), stepX = lx / (nx - 1), stepY = ly / (ny - 1);
    const x = lx * i / (nx - 1), y = ly * j / (ny - 1);
    const x0 = Math.max(0, x - delta), x1 = Math.min(lx, x + delta);
    const y0 = Math.max(0, y - delta), y1 = Math.min(ly, y + delta);
    out[0] = (between(values, j * nx, 1, nx, x1 / stepX) - between(values, j * nx, 1, nx, x0 / stepX)) / (x1 - x0) * surface.stretch;
    out[1] = (between(values, i, nx, ny, y1 / stepY) - between(values, i, nx, ny, y0 / stepY)) / (y1 - y0) * surface.stretch;
    return out;
  };

  // The shading data of the floor as a texture on the depth nodes: depth minus the mean, the
  // two slopes and the cast shadow; and the hollow or ridge value.
  const topMaps = (surface, top, light) => {
    const { nx, ny, values } = top;
    const data = new Float32Array(nx * ny * 4);
    const slope = [0, 0];
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const c = j * nx + i;
        nodeSlope(surface, top, i, j, slope);
        data[4 * c] = values[c] - surface.mean;
        data[4 * c + 1] = slope[0];
        data[4 * c + 2] = slope[1];
        data[4 * c + 3] = light.cast[c];
      }
    }
    return { nx, ny, data, cavity: light.cavity };
  };

  // Floor squares of BLOCK by BLOCK node cells get two triangles. The shading of their pixels
  // comes from the texture of topMaps, so the picture keeps the full detail of the depth grid.
  // Small triangles cost much: the card shades them in groups of four pixels.
  const BLOCK = 4;

  // The reservoir top as triangles. Squares near a fault keep all nodes, and each triangle
  // that a fault crosses is cut at the trace. The two sides are joined by an upright wall, so
  // a fault is a clean step. The block border keeps all nodes, because the side walls meet it.
  // Vertex: place, normal, [depth, cast, hollow], [side of fault 0..2, from texture].
  const FLOOR_STRIDE = 13;
  const floorMesh = (surface, geometry, light = nodeLight(surface, geometry.top)) => {
    const { top } = geometry;
    const { nx, ny, values } = top;
    const { lx, ly, faults, stretch } = surface;
    const STRIDE = FLOOR_STRIDE;
    const nf = faults.length;
    let vertices = new Float32Array(4096 * STRIDE);
    let used = 0;
    let indices = new Uint32Array(16384);
    let count = 0;
    const walls = [];
    const delta = slopeStep(lx, nx);

    const put = (x, y, d, gx, gy, cast, cavity, s0, s1, s2, mapped) => {
      if ((used + 1) * STRIDE > vertices.length) {
        const more = new Float32Array(vertices.length * 2);
        more.set(vertices);
        vertices = more;
      }
      const sx = gx * stretch, sy = gy * stretch;
      const len = Math.hypot(sx, sy, 1);
      const at = used * STRIDE;
      vertices[at] = surface.X(x);
      vertices[at + 1] = surface.Y(y);
      vertices[at + 2] = surface.zOf(d);
      vertices[at + 3] = sx / len;
      vertices[at + 4] = sy / len;
      vertices[at + 5] = 1 / len;
      vertices[at + 6] = d;
      vertices[at + 7] = cast;
      vertices[at + 8] = cavity;
      vertices[at + 9] = s0;
      vertices[at + 10] = s1;
      vertices[at + 11] = s2;
      vertices[at + 12] = mapped;
      return used++;
    };
    const index = v => {
      if (count === indices.length) {
        const more = new Uint32Array(indices.length * 2);
        more.set(indices);
        indices = more;
      }
      indices[count++] = v;
    };

    // A point on a cut triangle: the depth and the slope take the sides of the faults.
    const push = p => {
      const x = p.x, y = p.y;
      const x0 = Math.max(0, x - delta), x1 = Math.min(lx, x + delta);
      const y0 = Math.max(0, y - delta), y1 = Math.min(ly, y + delta);
      return put(x, y, p.d,
        (surface.depthAt(x1, y, p.side) - surface.depthAt(x0, y, p.side)) / (x1 - x0),
        (surface.depthAt(x, y1, p.side) - surface.depthAt(x, y0, p.side)) / (y1 - y0),
        surface.sample({ nx, ny, values: light.cast }, x, y), surface.sample({ nx, ny, values: light.cavity }, x, y),
        p.side[0] || 0, p.side[1] || 0, p.side[2] || 0, 0);
    };

    // The signed distance of each node from each fault. It is zero or more on the + side.
    const away = new Float64Array(nx * ny * nf);
    for (let c = 0; c < nx * ny; c++) {
      const x = lx * (c % nx) / (nx - 1), y = ly * Math.floor(c / nx) / (ny - 1);
      for (let k = 0; k < nf; k++) away[c * nf + k] = surface.sideOf(faults[k], x, y);
    }
    const sideAt = (c, k) => (k >= nf ? 0 : away[c * nf + k] >= 0 ? 1 : -1);
    const node = c => {
      const side = [];
      for (let k = 0; k < nf; k++) side.push(sideAt(c, k));
      return { x: lx * (c % nx) / (nx - 1), y: ly * Math.floor(c / nx) / (ny - 1), d: values[c], side };
    };
    // No fault is near: the slope comes from the two neighbours in the row and in the column.
    const clear = surface.near + delta + 1;
    const plain = c => {
      for (let k = 0; k < nf; k++) if (Math.abs(away[c * nf + k]) < clear) return false;
      return true;
    };
    const shared = new Int32Array(nx * ny).fill(-1);
    const slope = [0, 0];
    const nodeIndex = c => {
      if (shared[c] >= 0) return shared[c];
      if (!plain(c)) return (shared[c] = push(node(c)));
      const i = c % nx, j = (c - i) / nx;
      nodeSlope(surface, top, i, j, slope);
      return (shared[c] = put(lx * i / (nx - 1), ly * j / (ny - 1), values[c], slope[0] / stretch, slope[1] / stretch,
        light.cast[c], light.cavity[c], sideAt(c, 0), sideAt(c, 1), sideAt(c, 2), 0));
    };
    // A node of a large square. Its slope, shadow and hollow come from the texture.
    const coarse = new Int32Array(nx * ny).fill(-1);
    const mapped = c => {
      if (coarse[c] >= 0) return coarse[c];
      const i = c % nx, j = (c - i) / nx;
      return (coarse[c] = put(lx * i / (nx - 1), ly * j / (ny - 1), values[c], 0, 0, 0, 0, sideAt(c, 0), sideAt(c, 1), sideAt(c, 2), 1));
    };

    // Cut one triangle by fault k. It returns the pieces, or null when the trace misses it.
    const cut = (tri, k) => {
      const f = faults[k];
      const d = tri.map(p => surface.sideOf(f, p.x, p.y) || 1e-6);
      if (d[0] > 0 === d[1] > 0 && d[1] > 0 === d[2] > 0) return null;
      const crossings = [];
      for (let i = 0; i < 3; i++) {
        const j = (i + 1) % 3;
        if (d[i] > 0 === d[j] > 0) { crossings.push(null); continue; }
        const t = d[i] / (d[i] - d[j]);
        const x = lerp(tri[i].x, tri[j].x, t), y = lerp(tri[i].y, tri[j].y, t);
        crossings.push(Math.abs(surface.alongOf(f, x, y)) <= 1 ? { x, y } : null);
      }
      if (crossings.filter(Boolean).length < 2) return null;
      const pieces = [];
      const edge = {};
      for (const s of [1, -1]) {
        const poly = [];
        const onTrace = [];
        for (let i = 0; i < 3; i++) {
          if (d[i] * s > 0) poly.push({ ...tri[i], side: withSide(tri[i].side, k, s) });
          const c = crossings[i];
          if (c) {
            const side = withSide(tri[i].side, k, s);
            const p = { x: c.x, y: c.y, d: surface.depthOnSide(c.x, c.y, f, s), side };
            poly.push(p);
            onTrace.push(p);
          }
        }
        for (let i = 1; i + 1 < poly.length; i++) pieces.push([poly[0], poly[i], poly[i + 1]]);
        edge[s] = onTrace.sort((p, q) => surface.alongOf(f, p.x, p.y) - surface.alongOf(f, q.x, q.y));
      }
      walls.push({ fault: k, plus: edge[1], minus: edge[-1] });
      return pieces;
    };
    const withSide = (side, k, s) => { const out = side.slice(); out[k] = s; return out; };

    const triangle = (a, b, c) => {
      let crossed = false;
      for (let k = 0; k < nf && !crossed; k++) {
        const side = away[a * nf + k] >= 0;
        crossed = (away[b * nf + k] >= 0) !== side || (away[c * nf + k] >= 0) !== side;
      }
      if (crossed) {
        let tris = [[node(a), node(b), node(c)]];
        let changed = false;
        for (let k = 0; k < nf; k++) {
          const next = [];
          for (const tri of tris) {
            const pieces = cut(tri, k);
            if (pieces) { next.push(...pieces); changed = true; } else next.push(tri);
          }
          tris = next;
        }
        if (changed) {
          for (const tri of tris) for (const p of tri) index(push(p));
          return;
        }
      }
      index(nodeIndex(a));
      index(nodeIndex(b));
      index(nodeIndex(c));
    };

    // The large squares: which of them need all nodes.
    const across = Math.ceil((nx - 1) / BLOCK), down = Math.ceil((ny - 1) / BLOCK);
    const fine = new Uint8Array(across * down);
    for (let b = 0; b < down; b++) {
      for (let a = 0; a < across; a++) {
        const i0 = a * BLOCK, j0 = b * BLOCK, i1 = Math.min(nx - 1, i0 + BLOCK), j1 = Math.min(ny - 1, j0 + BLOCK);
        let near = i1 - i0 < 2 || j1 - j0 < 2;
        for (let j = j0; j <= j1 && !near; j++) {
          for (let i = i0; i <= i1 && !near; i++) {
            const c = j * nx + i;
            for (let k = 0; k < nf; k++) {
              const f = faults[k];
              if (Math.abs(away[c * nf + k]) < clear && Math.abs(surface.alongOf(f, lx * i / (nx - 1), ly * j / (ny - 1))) <= 1 + clear / f.half) near = true;
            }
          }
        }
        fine[b * across + a] = near ? 1 : 0;
      }
    }
    // A side of a large square needs all its nodes at the block border and next to a fine square.
    const full = (a, b) => a < 0 || b < 0 || a >= across || b >= down || fine[b * across + a] === 1;
    const ring = [];
    for (let b = 0; b < down; b++) {
      for (let a = 0; a < across; a++) {
        const i0 = a * BLOCK, j0 = b * BLOCK, i1 = Math.min(nx - 1, i0 + BLOCK), j1 = Math.min(ny - 1, j0 + BLOCK);
        if (fine[b * across + a]) {
          for (let j = j0; j < j1; j++) {
            for (let i = i0; i < i1; i++) {
              const c = j * nx + i;
              triangle(c, c + 1, c + nx + 1);
              triangle(c, c + nx + 1, c + nx);
            }
          }
          continue;
        }
        const south = full(a, b - 1), east = full(a + 1, b), north = full(a, b + 1), west = full(a - 1, b);
        const c00 = j0 * nx + i0, c10 = j0 * nx + i1, c11 = j1 * nx + i1, c01 = j1 * nx + i0;
        if (!south && !east && !north && !west) {
          for (const c of [c00, c10, c11, c00, c11, c01]) index(mapped(c));
          continue;
        }
        ring.length = 0;
        for (let i = i0; i < i1; i += south ? 1 : i1 - i0) ring.push(j0 * nx + i);
        for (let j = j0; j < j1; j += east ? 1 : j1 - j0) ring.push(j * nx + i1);
        for (let i = i1; i > i0; i -= north ? 1 : i1 - i0) ring.push(j1 * nx + i);
        for (let j = j1; j > j0; j -= west ? 1 : j1 - j0) ring.push(j * nx + i0);
        const centre = (j0 + (j1 - j0 >> 1)) * nx + i0 + (i1 - i0 >> 1);
        for (let k = 0; k < ring.length; k++) {
          index(mapped(centre));
          index(mapped(ring[k]));
          index(mapped(ring[(k + 1) % ring.length]));
        }
      }
    }
    return { vertices: vertices.slice(0, used * STRIDE), indices: indices.slice(0, count), walls, stride: STRIDE };
  };

  // All upright faces share one layout: place, nine boundaries, [along, light, kind], sides.
  const FACE_STRIDE = 18;
  // The reservoir band of the two cut faces at the front: place, [along, floor height, light], sides.
  const BAND_STRIDE = 9;
  const faceMeshes = (surface, walls) => {
    const data = [];
    const band = [];
    const cuts = [];       // upright lines across the band: [along, strength, width in CSS px]
    const lines = [];
    const { lx, ly, faults, zBase, zTop } = surface;
    const m = x => (surface.mirror ? lx - x : x);
    const vertex = (x, y, z, H, s, light, kind, side) => {
      data.push(surface.X(x), surface.Y(y), z, ...H, s, light, kind, side[0] || 0, side[1] || 0, side[2] || 0);
    };
    const quad = (a, b, c, e) => { for (const v of [a, b, c, a, c, e]) vertex(...v); };
    const bandQuad = (p, q, light, offset) => {
      const v = (a, z) => band.push(surface.X(a.x), surface.Y(a.y), z, a.s + offset, a.floor, light, a.side[0] || 0, a.side[1] || 0, a.side[2] || 0);
      v(p, p.H[2]); v(q, q.H[2]); v(q, q.floor); v(p, p.H[2]); v(q, q.floor); v(p, p.floor);
    };

    // Sample one straight face. Fault crossings give two samples at one place.
    const samples = (ax, ay, bx, by) => {
      const length = Math.hypot(bx - ax, by - ay);
      const count = Math.max(2, Math.ceil(length / 100));
      const stops = [];
      for (let i = 0; i <= count; i++) stops.push({ t: i / count, fault: -1 });
      faults.forEach((f, k) => {
        const d0 = surface.sideOf(f, ax, ay), d1 = surface.sideOf(f, bx, by);
        if (d0 > 0 === d1 > 0) return;
        const t = d0 / (d0 - d1);
        if (Math.abs(surface.alongOf(f, lerp(ax, bx, t), lerp(ay, by, t))) > 1) return;
        const first = d0 >= 0 ? 1 : -1;
        stops.push({ t, fault: k, s: first }, { t, fault: k, s: -first });
      });
      stops.sort((p, q) => p.t - q.t);
      return stops.map(stop => {
        const x = lerp(ax, bx, stop.t), y = lerp(ay, by, stop.t);
        const side = faults.map((f, k) => (k === stop.fault ? stop.s : surface.sideOf(f, x, y) >= 0 ? 1 : -1));
        const floor = surface.zAt(x, y, side);
        const s = stop.t * length / 1000;
        const off = (ay === by ? x - surface.crest.x : y - surface.crest.y) / 1000;
        return { x, y, s, floor, side, H: surface.horizons(x, y, floor, s, off), fault: stop.fault };
      });
    };
    const face = (ax, ay, bx, by, light, kind, offset) => {
      const list = samples(ax, ay, bx, by);
      for (let i = 0; i + 1 < list.length; i++) {
        const p = list[i], q = list[i + 1];
        if (q.s - p.s < 1e-6) continue;
        const low = v => (kind === 1 ? v.floor : zBase);
        const high = v => (kind === 0 ? v.floor : zTop);
        quad(
          [p.x, p.y, low(p), p.H, p.s + offset, light, kind, p.side],
          [q.x, q.y, low(q), q.H, q.s + offset, light, kind, q.side],
          [q.x, q.y, high(q), q.H, q.s + offset, light, kind, q.side],
          [p.x, p.y, high(p), p.H, p.s + offset, light, kind, p.side]);
        if (kind === 0) bandQuad(p, q, light, offset);
      }
      return list;
    };

    const slab = SLAB * 1000;
    // Back walls, the cut faces at the front, and the two full columns at the free corners.
    // m() mirrors x when the view comes from the south-east.
    const north = face(m(0), ly, m(lx), ly, 0.95, 1, 0);
    const east = face(m(lx), ly, m(lx), 0, surface.mirror ? 0.89 : 1.03, 1, lx / 1000);
    const south = face(m(0), 0, m(lx), 0, 0.9, 0, 0);
    const west = face(m(0), ly, m(0), 0, surface.mirror ? 0.84 : 1.01, 0, -ly / 1000);
    const column = (ax, ay, bx, by, atX, atY, light, offset, off) => {
      const floor = surface.zAt(atX, atY);
      const H = surface.horizons(atX, atY, floor, offset, off);
      const side = faults.map(f => (surface.sideOf(f, atX, atY) >= 0 ? 1 : -1));
      const w = Math.hypot(bx - ax, by - ay) / 1000;
      quad([ax, ay, zBase, H, offset, light, 2, side], [bx, by, zBase, H, offset + w, light, 2, side],
        [bx, by, zTop, H, offset + w, light, 2, side], [ax, ay, zTop, H, offset, light, 2, side]);
      return { floor, H };
    };
    column(m(lx), 0, m(lx + slab), 0, m(lx), 0, 0.9, lx / 1000, (m(lx) - surface.crest.x) / 1000);
    column(m(0), ly + slab, m(0), ly, m(0), ly, surface.mirror ? 0.84 : 1.01, -(ly + slab) / 1000, (ly - surface.crest.y) / 1000);

    const flat = surface.horizons(0, 0, 0, 0, 0);
    const sideAt = (x, y) => faults.map(f => (surface.sideOf(f, x, y) >= 0 ? 1 : -1));
    const top = (x, y, side) => [x, y, zTop, flat, 0, 1.06, 3, side];
    // One strip of sea floor along a back wall. (ox, oy) points out of the block.
    const cap = (list, ox, oy) => {
      for (let i = 0; i + 1 < list.length; i++) {
        const p = list[i], q = list[i + 1];
        if (q.s - p.s < 1e-6) continue;
        quad(top(p.x, p.y, p.side), top(q.x, q.y, q.side), top(q.x + ox, q.y + oy, q.side), top(p.x + ox, p.y + oy, p.side));
      }
    };
    const out = m(lx + slab) - m(lx);
    cap(north, 0, slab);
    cap(east, out, 0);
    const corner = sideAt(m(lx), ly);
    quad(top(m(lx), ly, corner), top(m(lx + slab), ly, corner), top(m(lx + slab), ly + slab, corner), top(m(lx), ly + slab, corner));

    // The walls of the fault steps. Their crest and foot get an edge line, as all other
    // edges of the block do.
    const steps = [];
    for (const wall of walls) {
      const f = faults[wall.fault];
      const { plus, minus } = wall;
      if (plus.length < 2 || minus.length < 2) continue;
      const corner = (p, q, i) => {
        const za = surface.zOf(p[i].d), zb = surface.zOf(q[i].d);
        return { x: p[i].x, y: p[i].y, hi: Math.max(za, zb), lo: Math.min(za, zb), s: (surface.alongOf(f, p[i].x, p[i].y) + 1) * f.half / 1000, side: za >= zb ? p[i].side : q[i].side, foot: za >= zb ? q[i].side : p[i].side };
      };
      const a = corner(plus, minus, 0), b = corner(plus, minus, plus.length - 1);
      const Ha = surface.horizons(a.x, a.y, a.hi, a.s, 0), Hb = surface.horizons(b.x, b.y, b.hi, b.s, 0);
      const shade = 0.8 + 0.22 * f.down * (f.nx * LIGHT[0] + f.ny * LIGHT[1]);
      quad([a.x, a.y, a.lo, Ha, a.s, shade, 4, a.foot], [b.x, b.y, b.lo, Hb, b.s, shade, 4, b.foot],
        [b.x, b.y, b.hi, Hb, b.s, shade, 4, b.side], [a.x, a.y, a.hi, Ha, a.s, shade, 4, a.side]);
      steps.push([a, b]);
    }

    // The drawn edges of the block.
    const line = (a, b, colour, alpha, width, sideA, sideB) => lines.push({ a: [surface.X(a[0]), surface.Y(a[1]), a[2]], b: [surface.X(b[0]), surface.Y(b[1]), b[2]], colour: hex(colour), alpha, width, side: sideA || [], sideB: sideB || sideA || [] });
    const profile = (list, colour, alpha, width, lift) => {
      for (let i = 0; i + 1 < list.length; i++) {
        const p = list[i], q = list[i + 1];
        if (q.s - p.s < 1e-6) continue;
        line([p.x, p.y, p.floor + lift], [q.x, q.y, q.floor + lift], colour, alpha, width, p.side, q.side);
      }
    };
    const N = ly + slab;
    const edge = (a, b, alpha, width) => line([m(a[0]), a[1], a[2]], [m(b[0]), b[1], b[2]], INK, alpha, width, sideAt(m(a[0]), a[1]), sideAt(m(b[0]), b[1]));
    const along = (list, ox, oy, z, alpha, width) => {
      for (let i = 0; i + 1 < list.length; i++) {
        const p = list[i], q = list[i + 1];
        if (q.s - p.s > 1e-6) line([p.x + ox, p.y + oy, z], [q.x + ox, q.y + oy, z], INK, alpha, width, p.side, q.side);
      }
    };
    const floorAt = (x, y) => surface.zAt(m(x), y);
    const W = lx + slab;
    along(north, 0, 0, zTop, 0.5, 1);
    along(east, 0, 0, zTop, 0.5, 1);
    along(north, 0, slab, zTop, 0.6, 1);
    along(east, out, 0, zTop, 0.6, 1);
    edge([lx, N, zTop], [W, N, zTop], 0.6, 1);
    edge([W, N, zTop], [W, ly, zTop], 0.6, 1);
    edge([0, ly, zTop], [0, N, zTop], 0.6, 1);
    edge([lx, 0, zTop], [W, 0, zTop], 0.6, 1);
    edge([0, N, zBase], [0, N, zTop], 0.55, 1);
    edge([W, 0, zBase], [W, 0, zTop], 0.55, 1);
    edge([lx, 0, floorAt(lx, 0)], [lx, 0, zTop], 0.5, 1);
    edge([0, ly, floorAt(0, ly)], [0, ly, zTop], 0.5, 1);
    edge([lx, ly, floorAt(lx, ly)], [lx, ly, zTop], 0.22, 1);
    edge([0, 0, zBase], [0, 0, floorAt(0, 0)], 0.55, 1);
    cuts.push(0, 0.55, 1);
    along(south, 0, 0, zBase, 0.75, 1.3);
    along(west, 0, 0, zBase, 0.75, 1.3);
    edge([lx, 0, zBase], [W, 0, zBase], 0.75, 1.3);
    edge([0, ly, zBase], [0, N, zBase], 0.75, 1.3);
    profile(south, '#ffffff', 0.85, 1.4, 0);
    profile(west, '#ffffff', 0.9, 1.4, 0);
    profile(south, INK, 0.45, 0.8, 0.012);
    profile(west, INK, 0.45, 0.8, 0.012);
    profile(north, INK, 0.4, 1, 0);
    profile(east, INK, 0.4, 1, 0);
    for (const [a, b] of steps) {
      if (Math.max(a.hi - a.lo, b.hi - b.lo) < 0.02) continue;
      line([a.x, a.y, a.hi], [b.x, b.y, b.hi], INK, 0.4, 1, a.side, b.side);
      line([a.x, a.y, a.lo], [b.x, b.y, b.lo], INK, 0.4, 1, a.foot, b.foot);
    }

    // The fault trace on the faces.
    for (const [list, back, offset] of [[north, true, 0], [east, true, 0], [south, false, 0], [west, false, -ly / 1000]]) {
      for (let i = 0; i + 1 < list.length; i++) {
        const p = list[i], q = list[i + 1];
        if (p.fault < 0 || p.fault !== q.fault) continue;
        if (back) line([p.x, p.y, Math.min(p.floor, q.floor)], [p.x, p.y, zTop], INK, 0.6, 1.2, p.side);
        else {
          line([p.x, p.y, zBase], [p.x, p.y, Math.max(p.floor, q.floor)], INK, 0.7, 1.3, p.side);
          if (cuts.length < 24) cuts.push(p.s + offset, 0.7, 1.3);
        }
      }
    }
    return { vertices: new Float32Array(data), band: new Float32Array(band), cuts: new Float32Array(cuts), lines, stride: FACE_STRIDE };
  };

  // Glass planes above the floor at each fault: place, along (km), height (0 to 1), fault.
  // ends holds the first and the last place of each plane along its fault.
  const glassMesh = surface => {
    const data = [];
    const ends = new Float32Array(6);
    surface.faults.forEach((f, k) => {
      const points = [];
      const count = Math.ceil(2 * f.half / 100);
      for (let i = 0; i <= count; i++) {
        const t = i / count;
        const x = lerp(f.x0, f.x1, t), y = lerp(f.y0, f.y1, t);
        if (x < 0 || x > surface.lx || y < 0 || y > surface.ly) continue;
        const floor = Math.min(surface.zOf(surface.depthOnSide(x, y, f, 1)), surface.zOf(surface.depthOnSide(x, y, f, -1)));
        points.push({ x, y, floor, s: t * 2 * f.half / 1000 });
      }
      const crest = surface.zMax + 1.15;
      // Height 1 is the top of the glass. Up to 2 there is room for climbing CO2.
      const high = surface.zTop - 0.25;
      for (let i = 0; i + 1 < points.length; i++) {
        const p = points[i], q = points[i + 1];
        const v = (a, up) => data.push(surface.X(a.x), surface.Y(a.y), up === 2 ? high : up ? crest : a.floor, a.s, up, k);
        for (const low of [0, 1]) { v(p, low); v(q, low); v(q, low + 1); v(p, low); v(q, low + 1); v(p, low + 1); }
      }
      if (points.length) ends.set([points[0].s, points[points.length - 1].s], 2 * k);
    });
    return { vertices: new Float32Array(data), ends, stride: 6 };
  };

  // Line segments as screen quads: a, b, corner, colour, [width, style, flow], side.
  const LINE_STRIDE = 18;
  const LINE_CORNERS = Object.freeze([0, -1, 1, -1, 1, 1, 0, -1, 1, 1, 0, 1]);
  const lineData = lines => {
    const data = new Float32Array(lines.length * 6 * LINE_STRIDE);
    let at = 0;
    // Direct writes: a list made with spread for each corner costs ten times more.
    for (const l of lines) {
      const { a, b, colour, alpha, width } = l, style = l.style || 0, flow = l.flow || 0;
      for (let k = 0; k < 12; k += 2) {
        const t = LINE_CORNERS[k];
        const side = t ? l.sideB || l.side : l.side;
        data[at] = a[0]; data[at + 1] = a[1]; data[at + 2] = a[2];
        data[at + 3] = b[0]; data[at + 4] = b[1]; data[at + 5] = b[2];
        data[at + 6] = t; data[at + 7] = LINE_CORNERS[k + 1];
        data[at + 8] = colour[0]; data[at + 9] = colour[1]; data[at + 10] = colour[2]; data[at + 11] = alpha;
        data[at + 12] = width; data[at + 13] = style; data[at + 14] = flow;
        data[at + 15] = side[0] || 0; data[at + 16] = side[1] || 0; data[at + 17] = side[2] || 0;
        at += LINE_STRIDE;
      }
    }
    return data;
  };

  // A small mark of a geometry, so that prepared arrays of another site are not used.
  const PREPARED = 3;
  const markOf = geometry => {
    const { top, faults, oldWells, lx, ly } = geometry;
    const v = top.values, n = v.length;
    return [top.nx, top.ny, lx, ly, (faults || []).length, (oldWells || []).length, v[0], v[n >> 1], v[n - 1]].join();
  };

  // All the mesh and texture work of one site, with no DOM and no graphics card. A worker
  // can call it and transfer the arrays (see buffersOf). setGeometry then only uploads.
  const prepare = geometry => {
    const surface = makeSurface(geometry);
    const light = nodeLight(surface, geometry.top);
    const floor = floorMesh(surface, geometry, light);
    const faces = faceMeshes(surface, floor.walls);
    const glass = glassMesh(surface);
    const oldWells = (geometry.oldWells || []).slice(0, 8);
    const oldLines = [];
    const oldHeads = new Float32Array(oldWells.length * 3);
    oldWells.forEach((w, i) => {
      const z = surface.zAt(w.x, w.y);
      const a = [surface.X(w.x), surface.Y(w.y), z + 0.75];
      oldLines.push({ a, b: [a[0], a[1], z], colour: hex('#8a8a9c'), alpha: 1, width: 2.4, style: 2, side: [] });
      oldHeads.set(a, 3 * i);
    });
    const around = geometry.around;
    const reach = Math.max(1, Math.round(450 / ((around.x1 - around.x0) / (around.nx - 1))));
    return {
      version: PREPARED,
      mark: markOf(geometry),
      floor: { vertices: floor.vertices, indices: floor.indices },
      top: topMaps(surface, geometry.top, light),
      face: faces.vertices,
      band: faces.band,
      cuts: faces.cuts,
      edges: lineData(faces.lines.concat(oldLines)),
      glass: glass.vertices,
      ends: glass.ends,
      around: { nx: around.nx, ny: around.ny, values: boxBlur(Float32Array.from(around.values, d => d - surface.mean), around.nx, around.ny, reach) },
      oldHeads
    };
  };

  // The buffers of prepare(), for the transfer list of postMessage.
  const buffersOf = prepared => [...new Set([prepared.floor.vertices, prepared.floor.indices, prepared.top.data, prepared.top.cavity,
    prepared.face, prepared.band, prepared.cuts, prepared.edges, prepared.glass, prepared.ends, prepared.around.values, prepared.oldHeads].map(a => a.buffer))];

  // ------------------------------------------------------------------ shaders
  // Two passes. The static pass draws the block and the map sheet: it runs only when the
  // camera, the size or the site changes. It stores, for each pixel, the colour, the depth
  // and "keep": how much of the marks of the frame pass show on the floor there. The frame
  // pass copies the static picture and then draws only what can change: CO2, the pressure
  // lines, the wells, the fault state.

  const HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n';
  // No program has two outputs. With two, the D3D translation of the browser builds the
  // pixel shader a second time at the first draw, and the screen stops for half a second.

  const SLIP_GLSL = `
uniform vec4 uSlip;      // fault index, drop in km, side that drops, unused
uniform vec4 uSlipLine;  // the slipping trace in km
vec3 slip(vec3 p, vec3 side) {
  if (uSlip.y == 0.0) return p;
  float s = uSlip.x < 0.5 ? side.x : uSlip.x < 1.5 ? side.y : side.z;
  if (s * uSlip.z <= 0.0) return p;
  vec2 d = uSlipLine.zw - uSlipLine.xy;
  float t = dot(p.xy - 0.5 * (uSlipLine.xy + uSlipLine.zw), d) / (0.5 * dot(d, d));
  p.z -= uSlip.y * max(0.0, 1.0 - t * t * t * t);
  return p;
}
`;

  const NOISE_GLSL = `
float hash1(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash2(vec2 p) { return vec2(hash1(p), hash1(p + 17.31)); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash1(i), hash1(i + vec2(1, 0)), f.x), mix(hash1(i + vec2(0, 1)), hash1(i + vec2(1, 1)), f.x), f.y);
}
`;

  // Cubic B-spline through four bilinear reads: smooth shores instead of model cells.
  const BICUBIC_GLSL = `
vec4 cubic(sampler2D tex, vec2 uv) {
  vec2 size = vec2(textureSize(tex, 0));
  vec2 p = uv * size - 0.5, f = fract(p); p -= f;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 g0 = w0 + w1, g1 = 1.0 - g0;
  vec2 a = (p - 0.5 + w1 / g0) / size, b = (p + 1.5 + w3 / g1) / size;
  return g0.y * (g0.x * textureLod(tex, a, 0.0) + g1.x * textureLod(tex, vec2(b.x, a.y), 0.0))
       + g1.y * (g0.x * textureLod(tex, vec2(a.x, b.y), 0.0) + g1.x * textureLod(tex, b, 0.0));
}
`;

  // The depth that the static pass stored, one texel for each pixel of the canvas.
  const STORED_GLSL = `
uniform sampler2D uDepthMap;
`;
  // The depth of the static picture at this pixel. The frame pass tests against it.
  const DEPTH_GLSL = STORED_GLSL + `
float staticDepth() { return texelFetch(uDepthMap, ivec2(gl_FragCoord.xy), 0).r; }
`;

  // The marks of the floor that stay above CO2 and pressure lines. Each one paints the
  // picture and takes its part from "keep".
  const MARKS_GLSL = `
uniform vec4 uLicence;
uniform float uHasLicence;
uniform int uOldCount;
uniform vec2 uOld[8];
uniform vec3 uTarget;       // x, y in km, 1 to show the ring
uniform float uPx;          // device pixels per km
uniform float uDpr;
const vec3 INK = vec3(0.165, 0.161, 0.278);
float line(float distancePx, float width) { return clamp(width * uDpr * 0.5 + 0.5 - distancePx, 0.0, 1.0); }

void boundaryMarks(vec2 q, inout vec3 col, inout float keep) {
  // Licence line: dashed ink.
  if (uHasLicence > 0.5) {
    vec2 d2 = max(uLicence.xy - q, q - uLicence.zw);
    float sd = length(max(d2, 0.0)) + min(max(d2.x, d2.y), 0.0);
    float along = d2.x > d2.y ? q.y : q.x;
    float dist = abs(sd) / max(fwidth(sd), 1e-6);
    float dash = 1.0 - smoothstep(0.58, 0.62, fract(along / 0.62));
    float halo = line(dist, 3.6) * dash * 0.55, ink = line(dist, 1.45) * dash * 0.9;
    col = mix(col, vec3(1.0), halo);
    col = mix(col, INK, ink);
    keep *= (1.0 - halo) * (1.0 - ink);
  }

  // Old wells: the map symbol of a closed well.
  for (int i = 0; i < 8; i++) {
    if (i >= uOldCount) break;
    vec2 rel = q - uOld[i];
    float r = length(rel);
    if (r > 0.75) continue;
    float ring = abs(r - 0.27) * uPx;
    float arm = min(abs(rel.x + rel.y), abs(rel.x - rel.y)) * 0.707 * uPx;
    float inCross = 1.0 - smoothstep(0.40, 0.43, r);
    float pale = (1.0 - smoothstep(0.34, 0.5, r)) * 0.75, ink = max(line(ring, 1.3), line(arm, 1.2) * inCross) * 0.9;
    col = mix(col, vec3(0.97, 0.95, 0.94), pale);
    col = mix(col, INK, ink);
    keep *= (1.0 - pale) * (1.0 - ink);
  }
}

void surveyor(vec2 q, inout vec3 col, inout float keep) {
  // The ring of a surveyor: the place where the player must tap.
  if (uTarget.z > 0.5) {
    vec2 rel = q - uTarget.xy;
    float r = length(rel) * uPx / uDpr;     // CSS px
    if (r < 28.0) {
      float arm = min(abs(rel.x), abs(rel.y)) * uPx;
      float out_ = clamp((r - 13.0) * uDpr + 0.5, 0.0, 1.0) * clamp((20.0 - r) * uDpr + 0.5, 0.0, 1.0);
      float halo = max(max(line(abs(r - 13.0) * uDpr, 5.6), line(r * uDpr, 8.4)), line(arm, 5.0) * out_);
      float ink = max(max(line(abs(r - 13.0) * uDpr, 2.4), line(r * uDpr, 5.2)), line(arm, 2.0) * out_);
      col = mix(col, vec3(1.0, 0.99, 0.96), halo * 0.88);
      col = mix(col, INK, ink * 0.95);
      keep *= (1.0 - halo * 0.88) * (1.0 - ink * 0.95);
    }
  }
}
`;

  // ---------------------------- static pass

  const FLOOR_VS = HEAD + SLIP_GLSL + `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aData;
layout(location=3) in vec4 aSide;   // side of fault 0..2, 1 when the data come from the texture
uniform mat4 uMat;
uniform vec2 uSize;
uniform vec2 uTopSize;
out vec3 vNormal;
out vec3 vData;
out vec2 vPos;
out vec3 vTop;
void main() {
  vNormal = aNormal; vData = aData; vPos = aPos.xy;
  vTop = vec3(((aPos.xy / uSize + 0.5) * (uTopSize - 1.0) + 0.5) / uTopSize, aSide.w);
  gl_Position = uMat * vec4(slip(aPos, aSide.xyz), 1.0);
}`;

  const FLOOR_FS = HEAD + '// PROG floor\n' + 'out vec4 outColor;\n' + NOISE_GLSL + MARKS_GLSL + `
in vec3 vNormal;
in vec3 vData;          // depth (m), cast shadow, hollow or ridge
in vec2 vPos;
in vec3 vTop;           // place in the texture of the floor data, 1 to use it
uniform sampler2D uTopMap;  // depth minus the mean, two slopes, cast shadow
uniform sampler2D uCavity;
uniform float uMean;
uniform vec2 uSize;         // block size in km
uniform vec4 uDepth;        // shallowest, range, contour step, unused
uniform float uDot;         // pattern spacing in km
uniform float uAbove;
uniform float uMirror;
uniform int uFaults;
uniform vec4 uFaultLine[3]; // km from the south-west corner
uniform vec3 uDown;         // side of each fault that drops
uniform float uBold;        // more hill light for a dome, less for a rough slope

const vec3 L = vec3(-0.56, 0.56, 0.61);

void main() {
  vec2 q = vPos + 0.5 * uSize;
  float depth = vData.x, cast_ = vData.y, hollow = vData.z;
  vec3 normal = vNormal;
  if (vTop.z > 0.5) {
    vec4 t = texture(uTopMap, vTop.xy);
    depth = t.r + uMean;
    normal = vec3(t.gb, 1.0);
    cast_ = t.a;
    hollow = texture(uCavity, vTop.xy).r;
  }
  float keep = 1.0;     // how much the marks of the frame pass show here

  // Sandstone, pale on the highs and deeper in the lows.
  float t = clamp((depth - uDepth.x) / uDepth.y, 0.0, 1.0);
  vec3 col = mix(vec3(0.948, 0.866, 0.846), vec3(0.895, 0.755, 0.785), smoothstep(0.0, 0.3, t));
  col = mix(col, vec3(0.778, 0.612, 0.720), smoothstep(0.3, 0.66, t));
  col = mix(col, vec3(0.598, 0.466, 0.632), smoothstep(0.66, 1.0, t));
  col *= 0.975 + 0.05 * noise(q * 9.0) + 0.02 * noise(q * 31.0) - 0.01;

  // Fine dots of the lithology.
  vec2 cell = floor(q / uDot);
  vec2 off = (hash2(cell) - 0.5) * 0.6;
  float d = length(fract(q / uDot) - 0.5 - off) * uDot * uPx / uDpr;
  col = mix(col, col * vec3(0.74, 0.66, 0.72), (1.0 - smoothstep(0.45, 1.15, d)) * 0.5 * step(0.35, hash1(cell + 3.0)));

  // Soft light from the north-west, warm on the lit side and cool in the shade.
  vec3 n = normalize(vec3(normal.xy * uBold, normal.z));
  float lit = dot(n, L) - L.z;
  col *= 1.0 + lit * 0.52;
  col = mix(col, col * vec3(0.80, 0.75, 0.93), clamp(-lit * 2.2, 0.0, 1.0) * 0.55);
  col += vec3(0.036, 0.028, 0.008) * clamp(lit * 2.6, 0.0, 1.0);
  col *= mix(vec3(1.0), vec3(0.76, 0.70, 0.86), cast_ * 0.62);
  col *= 1.0 + 0.085 * hollow;

  // Contour lines of the depth.
  float f = depth / uDepth.z, wf = max(fwidth(f), 1e-5);
  float fade = 1.0 - smoothstep(0.16, 0.34, wf * uDpr);
  float minor = line(abs(fract(f - 0.5) - 0.5) / wf, 0.7) * fade;
  float major = line(abs(fract(f / 5.0 - 0.5) - 0.5) * 5.0 / wf, 1.15);
  col = mix(col, vec3(0.38, 0.22, 0.38), max(minor * 0.36, major * 0.54));

  boundaryMarks(q, col, keep);

  // The low side of each fault is in the shade of the step. The frame pass draws the trace.
  for (int i = 0; i < 3; i++) {
    if (i >= uFaults) break;
    vec2 a = uFaultLine[i].xy, ab = uFaultLine[i].zw - a;
    float len = length(ab);
    vec2 dir = ab / len;
    float s = dot(q - a, dir);
    if (s < 0.0 || s > len) continue;
    float sd = dot(q - a, vec2(-dir.y, dir.x));
    float dist = abs(sd) * uPx;
    float reach = sd * uDown[i];   // positive on the low side
    float ends = smoothstep(0.0, 1.5, min(s, len - s));
    col = mix(col, col * vec3(0.62, 0.56, 0.74), step(0.0, reach) * exp(-reach / 0.3) * 0.75 * ends);
    col += vec3(0.11, 0.09, 0.08) * step(reach, 0.0) * line(abs(dist - 2.4 * uDpr), 1.6) * ends;
  }

  // The inner corner of the block is in its own shade.
  float qx = mix(q.x, uSize.x - q.x, uMirror);
  float ao = 0.2 * exp(-(uSize.x - qx) / 0.55) + 0.17 * exp(-(uSize.y - q.y) / 0.55);
  col *= 1.0 - ao * (1.0 - uAbove);
  col += 0.05 * (exp(-q.y / 0.14) + exp(-qx / 0.14)) * (1.0 - uAbove);

  surveyor(q, col, keep);

  outColor = vec4(col, 1.0);
}`;

  // "Keep" alone, for the floor squares that the picture shows.
  const KEEP_FS = HEAD + '// PROG keep\n' + MARKS_GLSL + `
in vec2 vPos;
uniform vec2 uSize;
out vec4 outColor;
void main() {
  vec2 q = vPos + 0.5 * uSize;
  vec3 col = vec3(0.0);
  float keep = 1.0;
  boundaryMarks(q, col, keep);
  surveyor(q, col, keep);
  outColor = vec4(keep);
}`;

  const FACE_VS = HEAD + SLIP_GLSL + `
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aH0;
layout(location=2) in vec4 aH1;
layout(location=3) in float aH2;
layout(location=4) in vec3 aMeta;
layout(location=5) in vec3 aSide;
uniform mat4 uMat;
out vec3 vPos;
out vec4 vH0;
out vec4 vH1;
out float vH2;
out vec3 vMeta;
void main() {
  vPos = aPos; vH0 = aH0; vH1 = aH1; vH2 = aH2; vMeta = aMeta;
  gl_Position = uMat * vec4(slip(aPos, aSide), 1.0);
}`;

  const FACE_FS = HEAD + '// PROG face\n' + 'out vec4 outColor;\n' + NOISE_GLSL + `
in vec3 vPos;
in vec4 vH0;
in vec4 vH1;
in float vH2;
in vec3 vMeta;          // km along the face, light, kind
uniform vec3 uLayer[10];
uniform int uPattern[10];
uniform vec4 uBox;      // base, sea floor, unused, alpha
uniform vec2 uCorner;   // the inner corner of the two back walls
uniform float uRise;    // screen height of one km of height, per km of width
uniform float uPx;
uniform float uDpr;

float lineA(float d, float half_) { return 1.0 - smoothstep(half_ - 0.45, half_ + 0.55, d); }

// p is in CSS pixels: along the bed, and square to it from its base. m is the slope of the bed
// on the screen, and r is the step of p.x for one screen pixel. upright() gives the screen
// offset of an offset in p, so that a cross stays upright.
vec2 upright(vec2 c, float m, float r) { float x = c.x / r; return vec2(x, c.y * sqrt(1.0 + m * m) + m * x); }
float pattern(int kind, vec2 p, float m, float r) {
  if (kind == 1) {
    vec2 g = p / vec2(7.0, 5.4);
    g.x += 0.5 * mod(floor(g.y), 2.0);
    vec2 c = (fract(g) - 0.5) * vec2(7.0, 5.4);
    c += (hash2(floor(g)) - 0.5) * 1.3;
    return 1.0 - smoothstep(0.55, 1.2, length(c));
  }
  if (kind == 2) {
    vec2 g = p / vec2(12.0, 5.0);
    g.x += 0.5 * mod(floor(g.y), 2.0) + 0.31 * floor(g.y);
    vec2 c = (fract(g) - 0.5) * vec2(12.0, 5.0);
    return (1.0 - smoothstep(0.3, 0.95, abs(c.y))) * (1.0 - smoothstep(2.4, 3.3, abs(c.x)));
  }
  if (kind == 3) {
    float row = floor(p.y / 6.6);
    float y = mod(p.y, 6.6), x = mod(p.x + 7.5 * mod(row, 2.0), 15.0);
    float d = min(min(y, 6.6 - y), min(x, 15.0 - x));
    return (1.0 - smoothstep(0.25, 0.9, d)) * 0.85;
  }
  if (kind == 4) {
    vec2 g = p / vec2(11.0, 8.8);
    g.x += 0.5 * mod(floor(g.y), 2.0);
    vec2 c = abs(upright((fract(g) - 0.5) * vec2(11.0, 8.8), m, r));
    float a = max((1.0 - smoothstep(0.35, 1.0, c.x)) * step(c.y, 2.6), (1.0 - smoothstep(0.35, 1.0, c.y)) * step(c.x, 2.6));
    return a * 0.95;
  }
  float set_ = floor(p.y / 10.0);
  float dir = mod(set_, 2.0) * 2.0 - 1.0;
  float f = mod(p.x * 0.55 + dir * p.y * 1.3 + hash1(vec2(set_, 4.0)) * 9.0, 6.0);   // cross beds at a low angle
  float y = fract(p.y / 10.0);
  return (1.0 - smoothstep(0.25, 0.95, abs(f - 3.0))) * smoothstep(0.02, 0.2, y) * (1.0 - smoothstep(0.75, 0.98, y));
}

void main() {
  float z = vPos.z;
  float kind = vMeta.z;
  float s = vMeta.x;
  vec2 frag = gl_FragCoord.xy;
  float H[9] = float[9](vH0.x, vH0.y, vH0.z, vH0.w, vH1.x, vH1.y, vH1.z, vH1.w, vH2);
  int k = 0;
  float lo = uBox.x, hi = H[0];
  for (int i = 0; i < 9; i++) {
    if (z >= H[i]) { k = i + 1; lo = H[i]; hi = i < 8 ? H[i + 1] : uBox.y; }
  }
  if (kind > 2.5 && kind < 3.5) { k = 9; lo = uBox.y - 0.3; hi = uBox.y + 0.3; }
  float fz = max(fwidth(z), 1e-5);
  float bed = max(hi - lo, 0.01);
  float rel = (z - lo) / bed;
  vec3 col = uLayer[k];
  float below = (z - lo) / fz;
  if (k > 0 && below < 1.0) col = mix(uLayer[k - 1], col, clamp(below, 0.0, 1.0));

  // Sub-beds, thin bedding lines and a grain that lies flat.
  float tall = bed * uPx * uRise / uDpr;
  float wob = 0.5 * sin(s * 0.9 + float(k) * 2.1) + 0.25 * sin(s * 2.3 + float(k));
  col *= 1.0 + 0.04 * sin(rel * 8.0 + float(k) * 1.7 + wob) * smoothstep(8.0, 16.0, tall);
  float sub = rel * (bed > 0.55 ? 4.0 : 3.0) + wob * 0.34;
  float subLine = lineA(abs(fract(sub + 0.5) - 0.5) / max(fwidth(sub), 1e-5), 0.45);
  col *= 1.0 - 0.11 * subLine * smoothstep(14.0, 24.0, tall) * step(0.12, rel) * step(rel, 0.9);
  vec2 grain = vec2(s * 7.0, (z - lo) * 38.0);
  if (kind > 2.5 && kind < 3.5) grain = vPos.xy * 14.0;
  col *= 0.965 + 0.07 * noise(grain) * 0.7 + 0.04 * noise(grain * 3.7) * 0.6;

  // Lithology.
  float q = z - lo;
  float slope = abs(dFdy(q)) > 1e-6 ? clamp(-dFdx(q) / dFdy(q), -3.0, 3.0) : 0.0;
  // Bricks have upright joints, so they use the screen x. The other marks follow the bed.
  float dir = dFdx(s) < 0.0 ? -1.0 : 1.0;
  float along = clamp(abs(dFdx(s)) * uPx * 0.9, 0.5, 4.0);
  vec2 p = vec2(s * dir * uPx * 0.9, q * uPx * uRise * inversesqrt(1.0 + slope * slope)) / uDpr;
  if (uPattern[k] == 3) p = vec2(frag.x, q * uPx * uRise) / uDpr;
  if (kind > 2.5 && kind < 3.5) { p = frag / uDpr; slope = 0.0; along = 1.0; }
  float mark = pattern(uPattern[k], p, slope, along) * smoothstep(3.5, 6.5, tall);
  col = mix(col, col * vec3(0.66, 0.60, 0.68), mark * 0.62);

  // Contacts between the layers.
  float edge = min(z - lo, hi - z) / fz;
  float contact = lineA(edge, 0.6 * uDpr) * step(0.5, float(k) + step(hi - z, z - lo));
  col = mix(col, col * vec3(0.55, 0.49, 0.62), contact * 0.62);

  if (kind > 2.5 && kind < 3.5) col = mix(col, vec3(0.885, 0.884, 0.845), 0.6);

  // Light: each face has its own tone, darker low down and in the inner corner.
  col *= vMeta.y;
  if (kind < 2.5 || kind > 3.5) col *= 1.0 - 0.17 * exp(-(z - uBox.x) / 0.5);
  if (kind > 0.5 && kind < 1.5) {
    float corner = length(vPos.xy - uCorner);
    col *= 1.0 - 0.16 * exp(-corner / 1.4);
    col = mix(col, col * vec3(0.74, 0.68, 0.84), 0.55 * exp(-max(z - H[3], 0.0) / 0.2));
    col *= 0.965 + 0.07 * clamp((z - H[3]) / (uBox.y - H[3]), 0.0, 1.0);
  }
  if (kind < 0.5) col += 0.055 * exp(-max(H[3] - z, 0.0) / 0.07);
  outColor = vec4(col, 1.0) * uBox.w;
}`;

  const SHEET_VS = HEAD + `
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  // At the far end: the sheet does not run where the block is.
  gl_Position = vec4(p, 1.0, 1.0);
}`;

  const SHEET_FS = HEAD + '// PROG sheet\n' + 'out vec4 outColor;\n' + NOISE_GLSL + `
uniform sampler2D uAround;   // depth minus the mean, coarse and wide
uniform vec4 uRect;          // its corners in km
uniform vec2 uO;
uniform vec2 uDX;
uniform vec2 uDY;
uniform vec4 uBlock;         // the footprint of the block in km
uniform vec2 uView;
uniform float uStep;
uniform float uDpr;
uniform float uPx;
uniform float uAbove;
uniform int uFaults;
uniform vec4 uFaultLine[3];
const vec3 INK = vec3(0.165, 0.161, 0.278);
float line(float d, float w) { return clamp(w * uDpr * 0.5 + 0.5 - d, 0.0, 1.0); }
float box(vec2 p, vec4 b) {
  vec2 d = max(b.xy - p, p - b.zw);
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
// The blend of four nodes, done here with full precision. A 16-bit texture rounds the depth,
// and a flat place at a contour level then fills with ink.
float around(vec2 uv) {
  ivec2 last = textureSize(uAround, 0) - 1;
  vec2 t = clamp(uv, 0.0, 1.0) * vec2(last);
  ivec2 i = min(ivec2(t), last - 1);
  vec2 f = t - vec2(i);
  float a = texelFetch(uAround, i, 0).r, b = texelFetch(uAround, i + ivec2(1, 0), 0).r;
  float c = texelFetch(uAround, i + ivec2(0, 1), 0).r, d = texelFetch(uAround, i + ivec2(1, 1), 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
vec4 over(vec4 top, vec4 under) { return top + under * (1.0 - top.a); }
void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 p = uO + frag.x * uDX + frag.y * uDY;
  vec2 uv = (p - uRect.xy) / (uRect.zw - uRect.xy);
  float depth = around(uv);
  // The lines end softly before the edge of the depth grid.
  vec2 spare = min(p - uRect.xy, uRect.zw - p);
  float known = smoothstep(0.0, 3.5, min(spare.x, spare.y));

  float out_ = box(p, uBlock);
  float edge = min(min(frag.x, uView.x - frag.x), min(frag.y, uView.y - frag.y));
  float vignette = smoothstep(0.0, 0.17 * min(uView.x, uView.y), edge);
  float reach = 1.0 - smoothstep(1.5, 8.5, out_);
  float show = vignette * mix(0.35, 1.0, reach) * known;

  // Printed contour lines of the same rock surface.
  float f = depth / uStep, wf = max(fwidth(f), 1e-5);
  float fade = 1.0 - smoothstep(0.14, 0.3, wf * uDpr);
  float a = max(line(abs(fract(f - 0.5) - 0.5) / wf, 0.8) * 0.2 * fade, line(abs(fract(f / 5.0 - 0.5) - 0.5) * 5.0 / wf, 1.1) * 0.36);
  a *= show;
  vec3 ink = vec3(0.33, 0.29, 0.47);
  vec4 col = vec4(ink * a, a);

  // A light map grid with small crosses.
  vec2 g = abs(fract(p / 4.0 + 0.5) - 0.5) * 4.0 * uPx;
  float grid = max(line(g.x, 0.8), line(g.y, 0.8)) * 0.055;
  float cross_ = max(line(g.x, 1.0) * step(g.y, 4.0 * uDpr), line(g.y, 1.0) * step(g.x, 4.0 * uDpr)) * 0.34;
  float ga = max(grid, cross_) * vignette;
  col = over(vec4(INK * ga, ga), col);

  // Faults go on across the paper as dashed lines.
  for (int i = 0; i < 3; i++) {
    if (i >= uFaults) break;
    vec2 a0 = uFaultLine[i].xy, ab = uFaultLine[i].zw - a0;
    float len = length(ab);
    vec2 dir = ab / len;
    float s = dot(p - a0, dir);
    if (s < 0.0 || s > len) continue;
    float d = abs(dot(p - a0, vec2(-dir.y, dir.x))) * uPx;
    float fa = line(d, 1.1) * (1.0 - smoothstep(0.55, 0.6, fract(s / 0.7))) * 0.45 * vignette * smoothstep(0.0, 2.0, min(s, len - s));
    col = over(vec4(INK * fa, fa), col);
  }

  // The block rests on the paper: a soft shadow to the south-east and a close dark line.
  float soft = box(p - vec2(0.85, -0.85), uBlock);
  float sh = 0.24 * (1.0 - smoothstep(-0.5, 1.7, soft)) + 0.22 * (1.0 - smoothstep(0.0, 0.34, out_));
  sh *= smoothstep(0.0, 0.05 * min(uView.x, uView.y), edge) * (1.0 - 0.6 * uAbove);
  col = over(col * (1.0 - 0.4 * sh), vec4(vec3(0.20, 0.19, 0.34) * sh, sh));
  float frame = max(line(abs(out_ * uPx - 1.0), 1.0) * 0.8, line(abs(out_ * uPx - 6.0 * uDpr), 1.6) * 0.55) * uAbove;
  col = over(vec4(INK * frame, frame), col);
  col += (hash1(frag) - 0.5) * 0.012 * col.a;
  outColor = col;
}`;

  // Lines as screen quads. The static pass draws the edges of the block with it. The frame
  // pass draws the well rods with it, against the stored depth (uTest 1).
  const LINE_VS = HEAD + SLIP_GLSL + `
layout(location=0) in vec3 aA;
layout(location=1) in vec3 aB;
layout(location=2) in vec2 aCorner;
layout(location=3) in vec4 aColor;
layout(location=4) in vec3 aStyle;  // width (CSS px), style, flow
layout(location=5) in vec3 aSide;
uniform mat4 uMat;
uniform vec2 uView;
uniform float uDpr;
out vec4 vColor;
out vec3 vStyle;
out vec3 vLine;                     // across (px), half width (px), km from the start
out vec2 vEnds;                     // px from the start, length in px
void main() {
  vec3 A = slip(aA, aSide), B = slip(aB, aSide);
  vec4 a = uMat * vec4(A, 1.0), b = uMat * vec4(B, 1.0);
  vec2 dir = (b.xy - a.xy) * uView * 0.5;
  float len = length(dir);
  dir = len > 0.01 ? dir / len : vec2(0.0, -1.0);
  vec2 normal = vec2(-dir.y, dir.x);
  float half_ = aStyle.x * uDpr * 0.5;
  float wide = half_ + 1.0;
  float more = min(half_, 1.0) * 0.5;
  vec4 p = mix(a, b, aCorner.x);
  vec2 off = normal * aCorner.y * wide + dir * (aCorner.x * 2.0 - 1.0) * more;
  p.xy += off / (uView * 0.5);
  p.z -= 0.0012;
  vColor = aColor; vStyle = aStyle;
  vLine = vec3(aCorner.y * wide, half_, distance(aA, aB) * aCorner.x);
  vEnds = vec2(aCorner.x * len + (aCorner.x * 2.0 - 1.0) * more, len);
  gl_Position = p;
}`;

  const LINE_FS = HEAD + '// PROG line\n' + 'out vec4 outColor;\n' + DEPTH_GLSL + `
in vec4 vColor;
in vec3 vStyle;
in vec3 vLine;
in vec2 vEnds;
uniform float uTime;
uniform float uFade;
uniform float uTest;
void main() {
  float across = vLine.x, half_ = vLine.y;
  float a = clamp(half_ + 0.5 - abs(across), 0.0, 1.0);
  if (uTest > 0.5) {
    if (gl_FragCoord.z > staticDepth() + 2e-5) discard;
    // No multisample in the frame pass: the two ends of a rod get soft edges here.
    a *= clamp(min(vEnds.x, vEnds.y - vEnds.x) + 1.0, 0.0, 1.0);
  }
  vec3 col = vColor.rgb;
  if (vStyle.y > 0.5) {
    // A round steel rod with light from the left.
    float u = clamp(across / half_, -1.0, 1.0);
    float nz = sqrt(1.0 - u * u);
    float diffuse = max(-0.66 * u + 0.75 * nz, 0.0);
    col = vColor.rgb * (0.42 + 0.78 * diffuse) + vec3(0.5) * pow(diffuse, 9.0);
    // The pulse of the flow: down for CO2, up for salt water.
    if (abs(vStyle.z) > 0.5) {
      float phase = fract(vLine.z / 0.95 - sign(vStyle.z) * uTime * 1.5);
      float band = smoothstep(0.0, 0.3, phase) * (1.0 - smoothstep(0.34, 0.5, phase));
      vec3 flow = vStyle.z > 0.0 ? vec3(0.20, 0.78, 0.90) : vec3(0.72, 0.86, 0.95);
      col = mix(col, flow * (0.75 + 0.35 * diffuse), band * 0.92);
    }
  }
  a *= vColor.a * uFade;
  outColor = vec4(col * a, a);
}`;

  // ---------------------------- frame pass

  // The state of this moment: the blend of the two frames, in one texture.
  const MIX_VS = HEAD + `
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;
  const MIX_FS = HEAD + `// PROG mix
uniform sampler2D uH0;
uniform sampler2D uT0;
uniform sampler2D uP0;
uniform sampler2D uH1;
uniform sampler2D uT1;
uniform sampler2D uP1;
uniform float uMix;
out vec4 outColor;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec3 a = vec3(texelFetch(uH0, c, 0).r, texelFetch(uT0, c, 0).r, texelFetch(uP0, c, 0).r);
  vec3 b = vec3(texelFetch(uH1, c, 0).r, texelFetch(uT1, c, 0).r, texelFetch(uP1, c, 0).r);
  outColor = vec4(mix(a, b, uMix), 0.0);
}`;

  // The marks of the floor that can change. It draws the floor squares again over the copy
  // of the static picture, and only the pixels where something shows. The result goes over
  // the picture: premultiplied colour, and the part of the picture that it hides.
  const FILL_VS = HEAD + SLIP_GLSL + `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=3) in vec4 aSide;
uniform mat4 uMat;
uniform vec2 uSize;
uniform vec2 uTopSize;
out vec2 vPos;
out vec3 vNormal;
out vec3 vTop;
void main() {
  vPos = aPos.xy;
  vNormal = aNormal;
  vTop = vec3(((aPos.xy / uSize + 0.5) * (uTopSize - 1.0) + 0.5) / uTopSize, aSide.w);
  gl_Position = uMat * vec4(slip(aPos, aSide.xyz), 1.0);
}`;

  const FILL_FS = HEAD + '// PROG fill\n' + BICUBIC_GLSL + DEPTH_GLSL + `
in vec2 vPos;
in vec3 vNormal;
in vec3 vTop;               // place in the texture of the floor data, 1 to use it
out vec4 outColor;
uniform sampler2D uState;   // mobile column, trail, pressure
uniform sampler2D uKeep;    // of the static pass: how much the marks show
uniform sampler2D uTopMap;  // depth minus the mean, two slopes, cast shadow
uniform vec3 uView;
uniform float uBold;
uniform vec2 uSize;         // block size in km
uniform vec2 uPress;        // well limit in bar, strength of the lines
uniform float uPx;          // device pixels per km
uniform float uDpr;
uniform float uDot;         // pattern spacing in km
uniform float uAbove;
uniform float uMirror;
uniform int uFaults;
uniform vec4 uFaultLine[3]; // km from the south-west corner
uniform vec3 uRatio;        // pressure ratio of each fault
uniform vec3 uDown;         // side of each fault that drops
uniform vec3 uWarn;         // fault: ochre from, vermilion from. Well: full vermilion at.
uniform int uWellCount;
uniform vec4 uWell[8];      // x, y, chosen, unused
uniform int uLabelCount;
uniform vec4 uLabel[3];     // centre in px, cos and sin of the text line
uniform vec3 uLabelZ;       // depth of the floor at each label
uniform vec2 uGap;          // half size of the gap in the line, px

const vec3 INK = vec3(0.165, 0.161, 0.278);
const vec3 AMBER = vec3(0.753, 0.478, 0.110), RED = vec3(0.749, 0.227, 0.169);
const vec3 L = vec3(-0.56, 0.56, 0.61);

vec3 P = vec3(0.0);         // the marks, premultiplied
float A = 0.0;
void over(vec3 colour, float a) { P = colour * a + P * (1.0 - a); A = a + A * (1.0 - a); }

vec4 spline(float f) {
  float f2 = f * f, f3 = f2 * f;
  return vec4(1.0 - 3.0 * f + 3.0 * f2 - f3, 4.0 - 6.0 * f2 + 3.0 * f3, 1.0 + 3.0 * f + 3.0 * f2 - 3.0 * f3, f3) / 6.0;
}

// The state at a point. A fault parts the rock, so near it only the cells of this side count.
vec4 stateAt(vec2 q) {
  ivec2 size = textureSize(uState, 0);
  vec2 cell = uSize / vec2(size);
  int fault = -1;
  for (int i = 0; i < 3; i++) {
    if (i >= uFaults) break;
    vec2 a = uFaultLine[i].xy, ab = uFaultLine[i].zw - a;
    float len = length(ab);
    float s = dot(q - a, ab / len);
    vec2 n = vec2(-ab.y, ab.x) / len;
    // Further than this, all 16 cells of the blend are on one side.
    if (s > -0.3 && s < len + 0.3 && abs(dot(q - a, n)) < 2.05 * dot(abs(n), cell)) fault = i;
  }
  if (fault < 0) return cubic(uState, q / uSize);
  vec2 g = q / cell - 0.5, base = floor(g);
  vec4 wx = spline(g.x - base.x), wy = spline(g.y - base.y);
  vec2 a = uFaultLine[fault].xy, ab = uFaultLine[fault].zw - a;
  vec2 normal = vec2(-ab.y, ab.x);
  float here = sign(dot(q - a, normal));
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int j = 0; j < 4; j++) {
    for (int i = 0; i < 4; i++) {
      ivec2 c = clamp(ivec2(base) + ivec2(i - 1, j - 1), ivec2(0), size - 1);
      if (sign(dot((vec2(c) + 0.5) * cell - a, normal)) * here < 0.0) continue;
      float w = wx[i] * wy[j];
      sum += w * texelFetch(uState, c, 0);
      total += w;
    }
  }
  return total > 1e-4 ? sum / total : vec4(0.0);
}

float line(float distancePx, float width) { return clamp(width * uDpr * 0.5 + 0.5 - distancePx, 0.0, 1.0); }

void main() {
  float z = gl_FragCoord.z, slack = 4e-5 + 2.0 * fwidth(z);
  vec2 q = vPos + 0.5 * uSize;
  vec4 state = stateAt(q);
  float h = state.r, trail = state.g, press = state.b;
  float w = max(fwidth(h), 0.015);
  float fp = press / 5.0, wf = max(fwidth(fp), 1e-5);

  // First: does anything show here?
  float held = smoothstep(0.2, 3.0, trail);
  bool gas = h > 0.02 || held > 0.0;
  float apart = abs(fract(fp - 0.5) - 0.5) / wf;     // px to the next line of equal pressure
  bool lines = uPress.y > 0.0 && fp > 0.6 && apart < 1.6 * uDpr + 0.5;
  bool near = false;
  for (int i = 0; i < 8; i++) {
    if (i >= uWellCount) break;
    vec2 rel = q - uWell[i].xy;
    if (dot(rel, rel) < 4.4) near = true;
  }
  for (int i = 0; i < 3; i++) {
    if (i >= uFaults) break;
    vec2 a = uFaultLine[i].xy, ab = uFaultLine[i].zw - a;
    float len = length(ab);
    vec2 dir = ab / len;
    float s = dot(q - a, dir);
    if (s >= 0.0 && s <= len && abs(dot(q - a, vec2(-dir.y, dir.x))) < max(9.0 * uDpr / uPx, 0.24)) near = true;
  }
  if (!gas && !lines && !near) discard;
  // The squares behind the visible surface do not count.
  if (abs(staticDepth() - z) > slack) discard;
  float keep = texelFetch(uKeep, ivec2(gl_FragCoord.xy), 0).r;
  if (keep <= 0.0) discard;

  // CO2: petrol glass under the roof, deeper for a thicker column.
  float edge = 0.3;
  float inside = smoothstep(edge - w, edge + w, h);
  float px = (h - edge) / w;

  // Trapped trail: a pale wash and a stipple.
  held *= 1.0 - inside;
  if (held > 0.0) {
    float S = uDot * 0.78;
    vec2 c2 = floor(q / S);
    float d2 = length(fract(q / S + vec2(0.5 * mod(c2.y, 2.0), 0.0)) - 0.5) * S * uPx / uDpr;
    over(vec3(0.62, 0.78, 0.83), held * 0.68);
    over(vec3(0.19, 0.45, 0.57), (1.0 - smoothstep(0.8, 1.6, d2)) * held * 0.9);
  }

  if (h > 0.02) {
    // The light and the gloss of the floor under the CO2, as the static pass has them.
    vec3 normal = vTop.z > 0.5 ? vec3(textureLod(uTopMap, vTop.xy, 0.0).gb, 1.0) : vNormal;
    float lit = dot(normalize(vec3(normal.xy * uBold, normal.z)), L) - L.z;
    float gloss = pow(max(dot(normalize(vec3(normal.xy * 2.2, normal.z)), normalize(L + uView)), 0.0), 30.0);
    float thick = 1.0 - exp(-h / 15.0);
    vec3 glass = mix(vec3(0.20, 0.51, 0.63), vec3(0.060, 0.375, 0.49), smoothstep(0.03, 0.45, thick));
    glass = mix(glass, vec3(0.040, 0.235, 0.335), smoothstep(0.42, 0.95, thick));
    glass *= 1.0 + lit * 0.55;
    float alpha = mix(0.68, 0.94, smoothstep(0.0, 0.7, thick));
    over(glass, inside * alpha);
    P += vec3(0.75, 0.9, 0.95) * inside * gloss * 0.14;
    P += vec3(0.085, 0.12, 0.13) * inside * smoothstep(1.0, 1.8 * uDpr, px) * (1.0 - smoothstep(2.0 * uDpr, 4.5 * uDpr, px));
    over(vec3(0.025, 0.205, 0.285), line(abs(px), 1.25) * 0.9 * smoothstep(0.04, 0.2, h));
  }

  // Lines of equal pressure, each 5 bar, from ochre to vermilion.
  if (lines) {
    float level = floor(fp + 0.5) * 5.0;
    vec3 tone = mix(AMBER, RED, smoothstep(0.35, uWarn.z, level / uPress.x));
    // A flat place must not fill with line colour.
    float sloped = smoothstep(0.0, 6e-4, wf);
    // The line stops where its number stands.
    float open_ = uPress.y * sloped;
    for (int i = 0; i < 3; i++) {
      if (i >= uLabelCount) break;
      if (abs(z - uLabelZ[i]) > 0.004) continue;
      vec2 d = gl_FragCoord.xy - uLabel[i].xy;
      vec2 r = abs(vec2(dot(d, uLabel[i].zw), dot(d, vec2(-uLabel[i].w, uLabel[i].z)))) - uGap;
      open_ *= clamp(max(r.x, r.y) + 0.5, 0.0, 1.0);
    }
    float a = line(apart, 1.25) * (1.0 - smoothstep(0.2, 0.4, wf * uDpr)) * open_;
    over(vec3(0.99, 0.95, 0.9), line(apart, 3.2) * open_ * 0.3 * (1.0 - inside));
    over(mix(tone, tone + 0.16, inside), a * mix(0.95, 0.5, inside));
  }

  // Wells: a soft shadow toward the south-east, a foot, and a ring for the chosen one.
  for (int i = 0; i < 8; i++) {
    if (i >= uWellCount) break;
    vec2 foot = uWell[i].xy;
    vec2 rel = q - foot;
    if (dot(rel, rel) > 4.4) continue;
    vec2 away = vec2(0.707, -0.707);
    float along = clamp(dot(rel, away) / 1.7, 0.0, 1.0);
    float off2 = length(rel - away * along * 1.7);
    float shade = 1.0 - 0.2 * (1.0 - along) * (1.0 - smoothstep(0.02 + along * 0.07, 0.09 + along * 0.16, off2));
    P *= shade;
    A = 1.0 - (1.0 - A) * shade;
    float r = length(rel);
    over(INK, (1.0 - smoothstep(0.10, 0.17, r)) * 0.55);
    if (uWell[i].z > 0.5) {
      float ring = abs(r - 0.48) * uPx;
      over(vec3(1.0), line(ring, 4.2) * 0.85);
      over(vec3(0.06, 0.353, 0.44), line(ring, 1.8));
    }
  }

  // Fault traces, with a tick on the side that dropped.
  for (int i = 0; i < 3; i++) {
    if (i >= uFaults) break;
    vec2 a = uFaultLine[i].xy, ab = uFaultLine[i].zw - a;
    float len = length(ab);
    vec2 dir = ab / len;
    float s = dot(q - a, dir);
    if (s < 0.0 || s > len) continue;
    float sd = dot(q - a, vec2(-dir.y, dir.x));
    float warn = smoothstep(uWarn.x, 1.0, uRatio[i]);
    vec3 tone = mix(INK, mix(AMBER, RED, smoothstep(uWarn.y, 1.0, uRatio[i])), warn);
    float dist = abs(sd) * uPx;
    float reach = sd * uDown[i];
    over(tone, warn * 0.3 * (1.0 - smoothstep(2.0, 9.0 * uDpr, dist)));
    over(tone, line(dist, 1.7));
    float tick = abs(mod(s + 0.6, 1.2) - 0.6) * uPx;
    over(tone, line(tick, 1.3) * step(0.0, reach) * (1.0 - smoothstep(0.2, 0.23, reach)) * 0.85);
  }

  // The light of the inner corner, as the static pass has it.
  float qx = mix(q.x, uSize.x - q.x, uMirror);
  float ao = 0.2 * exp(-(uSize.x - qx) / 0.55) + 0.17 * exp(-(uSize.y - q.y) / 0.55);
  P = P * (1.0 - ao * (1.0 - uAbove)) + A * 0.05 * (exp(-q.y / 0.14) + exp(-qx / 0.14)) * (1.0 - uAbove);

  outColor = vec4(P, A) * keep;
}`;

  // CO2 and its trail in the cut faces of the reservoir. Only the band of the reservoir is
  // drawn again.
  const BAND_VS = HEAD + SLIP_GLSL + `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aBand;   // km along the face, height of the floor there, light
layout(location=2) in vec3 aSide;
uniform mat4 uMat;
out vec3 vPos;
out vec3 vBand;
void main() {
  vPos = aPos; vBand = aBand;
  gl_Position = uMat * vec4(slip(aPos, aSide), 1.0);
}`;

  const BAND_FS = HEAD + '// PROG band\n' + BICUBIC_GLSL + `
in vec3 vPos;
in vec3 vBand;
out vec4 outColor;
uniform sampler2D uState;
uniform vec2 uSize;
uniform vec4 uBox;      // base, height of 1 m, unused, alpha
uniform float uPx;
uniform float uDpr;
uniform int uCutCount;
uniform vec3 uCuts[8];  // upright lines over the band: along, strength, width

vec3 P = vec3(0.0);
float A = 0.0;
void over(vec3 colour, float a) { P = colour * a + P * (1.0 - a); A = a + A * (1.0 - a); }

void main() {
  float z = vPos.z, s = vBand.x;
  float fz = max(fwidth(z), 1e-5), fs = max(fwidth(s), 1e-6);
  vec4 state = cubic(uState, (vPos.xy + 0.5 * uSize) / uSize);
  float under = vBand.y - z;
  float hz = state.r * uBox.y, tz = (state.r + state.g) * uBox.y;
  float wet = smoothstep(-fz, fz, hz - under) * smoothstep(0.15, 0.5, state.r);
  float kept = smoothstep(-fz, fz, tz - under) * smoothstep(0.2, 1.5, state.g) * (1.0 - wet);
  float edge = (1.0 - smoothstep(0.7 * uDpr - 0.45, 0.7 * uDpr + 0.55, abs(under - hz) / fz)) * smoothstep(0.3, 0.8, state.r);
  if (wet <= 0.0 && kept <= 0.0 && edge <= 0.0) discard;
  vec2 dots = fract(vec2(s, z) * uPx / uDpr / 4.6) - 0.5;
  over(vec3(0.62, 0.76, 0.81), kept * 0.6);
  over(vec3(0.24, 0.49, 0.60), kept * (1.0 - smoothstep(0.16, 0.34, length(dots))) * 0.85);
  over(mix(vec3(0.12, 0.45, 0.55), vec3(0.05, 0.27, 0.37), smoothstep(0.0, 30.0, state.r)), wet * 0.93);
  over(vec3(0.025, 0.2, 0.28), edge);
  // The lines of the block that cross the band stay on top.
  float free = 1.0 - clamp(0.7 * uDpr + 0.5 - under / fz, 0.0, 1.0) * 0.87;
  free *= 1.0 - clamp(0.4 * uDpr + 0.5 - (under + 0.012) / fz, 0.0, 1.0) * 0.45;
  for (int i = 0; i < 8; i++) {
    if (i >= uCutCount) break;
    free *= 1.0 - clamp(uCuts[i].z * uDpr * 0.5 + 0.5 - abs(s - uCuts[i].x) / fs, 0.0, 1.0) * uCuts[i].y;
  }
  float light = vBand.z * (1.0 - 0.17 * exp(-(z - uBox.x) / 0.5));
  outColor = vec4(P * light + A * 0.055 * exp(-max(under, 0.0) / 0.07), A) * free * uBox.w;
}`;

  const GLASS_VS = HEAD + `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aData;
uniform mat4 uMat;
out vec3 vData;
void main() { vData = aData; gl_Position = uMat * vec4(aPos, 1.0); }`;

  const GLASS_FS = HEAD + '// PROG glass\n' + NOISE_GLSL + DEPTH_GLSL + `
in vec3 vData;        // km along the fault, height 0 to 1, fault
out vec4 outColor;
uniform vec2 uEnds[3];
uniform vec3 uRatio;
uniform vec3 uWarn;
uniform vec4 uLeak;   // fault, progress, count, strength
uniform vec4 uLeakAt; // places along the fault in km
uniform float uDpr;
uniform float uFade;
void main() {
  float s = vData.x, v = vData.y;
  float fv = max(fwidth(v), 1e-5), fs = max(fwidth(s), 1e-5);
  if (gl_FragCoord.z > staticDepth() + 4e-5 + 2.0 * fwidth(gl_FragCoord.z)) discard;
  int k = int(vData.z + 0.5);
  float ratio = k == 0 ? uRatio.x : k == 1 ? uRatio.y : uRatio.z;
  vec3 tone = vec3(0.36, 0.52, 0.66);
  float near = smoothstep(uWarn.x, 1.0, ratio);
  tone = mix(tone, mix(vec3(0.753, 0.478, 0.110), vec3(0.749, 0.227, 0.169), smoothstep(uWarn.y, 1.0, ratio)), near * 0.55);
  float a = 0.075 + 0.11 * v + 0.02 * near;
  a += 0.05 * smoothstep(0.55, 0.9, noise(vec2((s + v * 1.3) * 0.9, 3.0)));
  float top = abs(1.0 - v) / fv;
  float side = min(s - uEnds[k].x, uEnds[k].y - s) / fs;
  float rim = max(clamp(1.3 * uDpr - top, 0.0, 1.0), clamp(1.2 * uDpr - side, 0.0, 1.0));
  vec3 col = mix(tone, vec3(0.97, 0.99, 1.0), clamp(2.8 * uDpr - top, 0.0, 1.0) * (1.0 - rim) * 0.8);
  a = mix(a, 0.6, rim);

  // Above its top edge the plane shows only the CO2 that climbs.
  if (v > 1.001) a = 0.0;

  // CO2 that entered the fault climbs the plane. It is highest above the first place of
  // entry, and it gets thin and pale on the way up.
  if (uLeak.w > 0.0 && abs(float(k) - uLeak.x) < 0.5) {
    float from_ = uLeakAt.x, to = uLeakAt.y, peak = uLeakAt.z;
    float spread = smoothstep(from_ - 1.7, from_ - 0.1, s) * (1.0 - smoothstep(to + 0.1, to + 1.7, s));
    float high = 0.55 + 1.2 * exp(-pow((s - peak) / 1.1, 2.0)) + 0.035 * sin(s * 2.4 + 1.0);
    float reach = uLeak.y * high * spread;
    float there = step(0.02, spread);
    float fill = smoothstep(-0.02, 0.02, reach - v) * there;
    float depth = (reach - v) / fv;   // pixels below the front
    float streak = noise(vec2(s * 7.0 + 0.7 * sin(v * 4.0), v * 1.4 - uLeak.y * 2.5));
    float rise = clamp(v / max(reach, 0.05), 0.0, 1.0);
    vec3 gas = mix(vec3(0.075, 0.41, 0.50), vec3(0.62, 0.84, 0.88), rise * rise);
    gas += (streak - 0.5) * 0.1;
    col = mix(col, gas, fill);
    a = mix(a, mix(0.86, 0.56, rise), fill);
    float front = (1.0 - smoothstep(0.5 * uDpr, 1.6 * uDpr, abs(depth - 1.0 * uDpr))) * there * smoothstep(0.05, 0.2, reach);
    col = mix(col, vec3(0.02, 0.19, 0.28), front);
    a = max(a, front * 0.9);
    float lip = (1.0 - smoothstep(0.5 * uDpr, 1.6 * uDpr, abs(depth - 3.0 * uDpr))) * fill;
    col = mix(col, vec3(0.86, 0.96, 0.98), lip * 0.6);
  }
  // The two ends of the plane get soft edges.
  a *= uFade * clamp(side + 0.5, 0.0, 1.0);
  outColor = vec4(col * a, a);
}`;

  const HEAD_VS = HEAD + SLIP_GLSL + `
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aCorner;
layout(location=2) in vec3 aKind;   // size (CSS px), kind, chosen
layout(location=3) in vec3 aSide;
uniform mat4 uMat;
uniform vec2 uView;
uniform float uDpr;
out vec2 vP;
out vec3 vKind;
void main() {
  vec4 p = uMat * vec4(slip(aPos, aSide), 1.0);
  vP = aCorner * aKind.x;
  vKind = aKind;
  p.xy += vP * uDpr / (uView * 0.5);
  p.z -= 0.003;
  gl_Position = p;
}`;

  const HEAD_FS = HEAD + '// PROG head\n' + DEPTH_GLSL + `
in vec2 vP;
in vec3 vKind;
out vec4 outColor;
uniform float uDpr;
uniform float uFade;
uniform float uAbove;
float ell(vec2 p, vec2 r) { return (length(p / r) - 1.0) * min(r.x, r.y); }
float cover(float d) { return clamp(0.5 - d * uDpr, 0.0, 1.0); }
void main() {
  if (gl_FragCoord.z > staticDepth() + 2e-5) discard;
  float grow = vKind.z > 0.5 ? 1.45 : 1.18;
  vec2 p = vP / grow;
  vec3 col = vec3(0.0);
  float a = 0.0;
  if (vKind.y > 1.5) {
    // The cap of an old well.
    float d = ell(p, vec2(3.4, 2.2));
    col = mix(vec3(0.55, 0.55, 0.60), vec3(0.80, 0.80, 0.83), clamp(0.5 - p.x * 0.2 + p.y * 0.2, 0.0, 1.0));
    a = cover(d);
    col = mix(vec3(0.165, 0.161, 0.278), col, cover(d + 0.9));
  } else {
    // A small well head: flange, body and top plate.
    float body = max(abs(p.x) - 3.0, abs(p.y + 0.4) - 3.0);
    float foot = ell(p - vec2(0.0, -3.4), vec2(4.8, 2.3));
    float plate = ell(p - vec2(0.0, 2.9), vec2(4.3, 2.3));
    float all_ = min(min(body, foot), plate);
    float light = clamp(0.56 - p.x * 0.13, 0.0, 1.0);
    vec3 steel = mix(vec3(0.20, 0.21, 0.33), vec3(0.80, 0.83, 0.90), light);
    col = steel;
    vec3 top = vKind.z > 0.5 ? vec3(0.10, 0.50, 0.62) : vKind.y > 0.5 ? vec3(0.62, 0.74, 0.86) : vec3(0.90, 0.92, 0.95);
    col = mix(col, top, cover(plate));
    col = mix(col, vec3(0.165, 0.161, 0.278), cover(abs(plate) - 0.45) * 0.8);
    col = mix(col, steel * 0.82, cover(foot) * (1.0 - cover(body)));
    float outline = cover(all_ - 1.5);
    col = mix(vec3(0.97, 0.98, 0.99), col, cover(all_ - 0.1));
    a = outline * 0.96;
    if (uAbove > 0.5) {
      // Ring and dot, the map sign of a well.
      float r = length(p);
      col = mix(vec3(0.97, 0.98, 0.99), top, cover(r - 4.6));
      col = mix(col, vec3(0.165, 0.161, 0.278), max(cover(abs(r - 4.4) - 0.75), cover(r - 1.7)));
      a = cover(r - 6.2) * 0.97;
    }
  }
  a *= uFade;
  outColor = vec4(col * a, a);
}`;

  // The numbers on the lines of equal pressure. The text comes from a small atlas.
  const LABEL_VS = HEAD + STORED_GLSL + `
uniform vec4 uLabel[3];   // centre in px, cos and sin of the text line
uniform vec3 uLabelZ;     // depth of the floor at each label
uniform vec3 uLabelRow;   // row of the atlas for each label
uniform vec2 uHalf;       // half size of one cell, px
uniform vec2 uView;
uniform float uRows;
out vec2 vUv;
flat out int vWhich;
void main() {
  int k = gl_VertexID / 6, c = gl_VertexID % 6;
  vec2 corner = vec2(c == 1 || c == 2 || c == 4 ? 1.0 : -1.0, c == 2 || c == 4 || c == 5 ? 1.0 : -1.0);
  vec4 at = uLabel[k];
  vec2 o = corner * uHalf;
  vec2 p = at.xy + vec2(o.x * at.z - o.y * at.w, o.x * at.w + o.y * at.z);
  vUv = vec2(0.5 + 0.5 * corner.x, (uLabelRow[k] + 0.5 - 0.5 * corner.y) / uRows);
  vWhich = k;
  // A number behind the dome does not show.
  ivec2 here = clamp(ivec2(at.xy), ivec2(0), ivec2(uView) - 1);
  float front = texelFetch(uDepthMap, here, 0).r;
  gl_Position = vec4(front < uLabelZ[k] - 4e-4 ? vec2(3.0) : p / uView * 2.0 - 1.0, 0.0, 1.0);
}`;
  const LABEL_FS = HEAD + `// PROG label
in vec2 vUv;
flat in int vWhich;
out vec4 outColor;
uniform sampler2D uAtlas;   // red: the digits, green: the digits and their halo
uniform vec3 uTone[3];
uniform float uFade;
void main() {
  vec2 ink = texture(uAtlas, vUv).rg;
  float a = max(ink.r, ink.g * 0.9) * uFade;
  vec3 col = mix(vec3(0.99, 0.96, 0.92), uTone[vWhich], ink.r);
  outColor = vec4(col * a, a);
}`;

  // Where the marks change colour, from the warning limits of the page: the fault ratio at
  // ochre, the fault ratio at vermilion, and the well ratio at full vermilion.
  const warnSteps = geometry => {
    const fault = geometry.warn?.fault ?? 0.7, well = geometry.warn?.well ?? 0.85;
    return [clamp(fault - 0.08, 0, 0.97), clamp(fault + 0.12, 0.01, 0.99), clamp(well + 0.05, 0.4, 1.5)];
  };

  // The colour of a line of equal pressure, and of its number.
  const AMBER = [0.753, 0.478, 0.110], RED = [0.749, 0.227, 0.169];

  // ------------------------------------------------------------------ WebGL renderer

  const ROWS = 16;          // numbers in the atlas: 10, 20 … 160 bar
  const MAX_WELLS = 8;

  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  const makeGL = gl => {
    const shader = (type, source) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      return s;
    };
    // A status question before the end of a link stops the main thread until the driver
    // is ready. So a program starts here, and its status is read later.
    const SOURCES = {
      sheet: [SHEET_VS, SHEET_FS],
      floor: [FLOOR_VS, FLOOR_FS],
      keep: [FLOOR_VS, KEEP_FS],
      face: [FACE_VS, FACE_FS],
      line: [LINE_VS, LINE_FS],
      mix: [MIX_VS, MIX_FS],
      fill: [FILL_VS, FILL_FS],
      band: [BAND_VS, BAND_FS],
      glass: [GLASS_VS, GLASS_FS],
      head: [HEAD_VS, HEAD_FS],
      label: [LABEL_VS, LABEL_FS]
    };
    const start = name => {
      const p = gl.createProgram();
      const a = shader(gl.VERTEX_SHADER, SOURCES[name][0]), b = shader(gl.FRAGMENT_SHADER, SOURCES[name][1]);
      gl.attachShader(p, a);
      gl.attachShader(p, b);
      gl.linkProgram(p);
      return { name, p, a, b };
    };
    const programs = {};
    // The texture unit of each sampler. It stays the same for the life of the program.
    const UNITS = { uAround: 0, uState: 0, uTopMap: 1, uDepthMap: 2, uCavity: 3, uKeep: 4, uAtlas: 5, uH0: 6, uT0: 7, uP0: 8, uH1: 9, uT1: 10, uP1: 11 };
    const check = ({ name, p, a, b }) => {
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
        throw new Error(gl.getShaderInfoLog(a) || gl.getShaderInfoLog(b) || gl.getProgramInfoLog(p));
      }
      gl.deleteShader(a);
      gl.deleteShader(b);
      const u = {};
      const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
      gl.useProgram(p);
      for (let i = 0; i < count; i++) {
        const uniform = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, '');
        u[uniform] = gl.getUniformLocation(p, uniform);
        if (uniform in UNITS) gl.uniform1i(u[uniform], UNITS[uniform]);
      }
      programs[name] = { p, u };
    };
    const checkAll = () => {
      while (jobs.length) {
        check(jobs[0]);
        jobs.shift();
      }
    };
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    const names = Object.keys(SOURCES);
    // With the extension, all programs start now and the driver tells when each one is
    // ready. Without it, one program starts in each frame: a driver that compiles at once
    // then stops the screen for one program only, not for all of them. After the last one,
    // a fence tells when the card process took all the commands before it. A fence alone
    // can pass before the driver ends a link, and then the status read blocks.
    // detachShader needs the end of the link, but does not make the page wait for it. So
    // the card process ends each link before the fence.
    const jobs = names.splice(0, parallel ? names.length : 0).map(start);
    let fence = null, sent = false;

    // ---------------------------------------------------------- small helpers

    const mesh = (sizes, data, indices, usage) => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, usage || gl.STATIC_DRAW);
      const stride = sizes.reduce((a, b) => a + b, 0) * 4;
      let offset = 0;
      sizes.forEach((size, i) => {
        if (size) {
          gl.enableVertexAttribArray(i);
          gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride, offset);
        }
        offset += size * 4;
      });
      let element = null;
      if (indices) {
        element = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, element);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
      }
      gl.bindVertexArray(null);
      return { vao, buffer, element, count: indices ? indices.length : data.length !== undefined ? data.length * 4 / stride : 0, stride };
    };
    const drop = m => {
      if (!m) return;
      gl.deleteVertexArray(m.vao);
      gl.deleteBuffer(m.buffer);
      if (m.element) gl.deleteBuffer(m.element);
    };
    const settings = (target, filter) => {
      gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    };
    // A 2D texture on a texture unit. data may be null.
    const texture = (unit, internal, w, h, format, type, data, filter) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
      settings(gl.TEXTURE_2D, filter);
      return t;
    };
    const bind = (unit, target, t) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(target, t);
    };

    const empty = gl.createVertexArray();
    // Stands on the depth unit while the static pass draws into the depth texture.
    const blank = texture(2, gl.RGBA8, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.NEAREST);

    // Wells change often, so their buffers have a fixed size and take new numbers.
    const rodData = new Float32Array(MAX_WELLS * 2 * 6 * LINE_STRIDE);
    const capData = new Float32Array((MAX_WELLS * 2) * 6 * 11);
    const rods = mesh([3, 3, 2, 4, 3, 3], rodData.byteLength, null, gl.DYNAMIC_DRAW);
    const heads = mesh([3, 2, 3, 3], capData.byteLength, null, gl.DYNAMIC_DRAW);

    // ---------------------------------------------------------- the scene of one site

    let parts = null;
    let stateSize = [0, 0];
    let stateTex = null;
    let mixBuffer = null;        // null when the card cannot draw into a 16-bit float texture
    let cpuState = null;
    const slots = [{ frame: null, t: null }, { frame: null, t: null }];
    const last = { a: null, b: null, mix: -1 };
    const floats = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));

    const freeScene = () => {
      if (!parts) return;
      for (const m of [parts.floor, parts.face, parts.band, parts.glass, parts.edges]) drop(m);
      for (const t of [stateTex, parts.aroundTex, parts.topTex, parts.cavityTex]) gl.deleteTexture(t);
      for (const slot of slots) {
        if (slot.t) for (const t of slot.t) gl.deleteTexture(t);
        slot.t = null;
        slot.frame = null;
      }
      if (mixBuffer) gl.deleteFramebuffer(mixBuffer);
      mixBuffer = stateTex = cpuState = null;
      parts = null;
    };

    // ---------------------------------------------------------- the stored static picture

    // Colour, "keep" (one byte) and depth of the static pass, one texel for each pixel.
    // No multisample: each edge of the block and of a fault step has a line with its own
    // coverage, so the samples add memory and time and no visible difference.
    let targets = null;          // { w, h, color, keep, depth, fbo, keepFbo }
    const freeTargets = () => {
      if (!targets) return;
      gl.deleteFramebuffer(targets.fbo);
      gl.deleteFramebuffer(targets.keepFbo);
      for (const t of [targets.color, targets.keep, targets.depth]) gl.deleteTexture(t);
      targets = null;
    };
    const stored = (unit, internal, w, h) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, internal, w, h);
      settings(gl.TEXTURE_2D, gl.NEAREST);
      return t;
    };
    const makeTargets = (w, h) => {
      if (targets && targets.w === w && targets.h === h) return;
      freeTargets();
      const color = stored(12, gl.RGBA8, w, h);
      const keep = stored(4, gl.R8, w, h);
      const depth = stored(2, gl.DEPTH_COMPONENT16, w, h);
      // Two targets that share the depth: the colour, then "keep".
      const [fbo, keepFbo] = [color, keep].map(target => {
        const f = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
        return f;
      });
      targets = { w, h, color, keep, depth, fbo, keepFbo };
    };

    // ---------------------------------------------------------- numbers on the lines

    let atlas = null;            // { texture, w, h, scale }
    const freeAtlas = () => {
      if (atlas) gl.deleteTexture(atlas.texture);
      atlas = null;
    };
    const makeAtlas = (doc, scale) => {
      if (atlas && atlas.scale === scale) return atlas;
      freeAtlas();
      const w = Math.ceil(30 * scale), h = Math.ceil(17 * scale);
      const page = doc?.createElement?.('canvas');
      const c = page?.getContext?.('2d');
      if (!c) return null;
      page.width = w;
      page.height = h * ROWS;
      c.fillStyle = '#000000';
      c.fillRect(0, 0, w, h * ROWS);
      c.globalCompositeOperation = 'lighter';
      c.font = '700 ' + (11.5 * scale).toFixed(1) + 'px system-ui, "Segoe UI", Roboto, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineJoin = 'round';
      c.lineWidth = 3.4 * scale;
      for (let k = 0; k < ROWS; k++) {
        const text = String(10 * (k + 1)), y = h * k + h / 2 + 0.5 * scale;
        c.strokeStyle = '#00ff00';
        c.strokeText(text, w / 2, y);
        c.fillStyle = '#ff0000';
        c.fillText(text, w / 2, y);
      }
      gl.activeTexture(gl.TEXTURE5);
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, gl.RG, gl.UNSIGNED_BYTE, page);
      settings(gl.TEXTURE_2D, gl.LINEAR);
      atlas = { texture: t, w, h, scale };
      page.width = page.height = 0;
      return atlas;
    };

    // ---------------------------------------------------------- state of this moment

    const slotOf = frame => (slots[0].frame === frame ? 0 : slots[1].frame === frame ? 1 : -1);
    const load = (slot, frame) => {
      const [w, h] = stateSize;
      gl.activeTexture(gl.TEXTURE13);
      const fields = [frame.h, frame.trail, frame.p];
      for (let k = 0; k < 3; k++) {
        gl.bindTexture(gl.TEXTURE_2D, slots[slot].t[k]);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RED, gl.FLOAT, fields[k]);
      }
      slots[slot].frame = frame;
    };
    // The state texture holds a blend of the frames a and b. It is made only on a change.
    const mixState = (a, b, mix) => {
      if (a === last.a && b === last.b && mix === last.mix) return;
      last.a = a; last.b = b; last.mix = mix;
      const [w, h] = stateSize;
      if (!mixBuffer) {
        // The card cannot draw into the state texture, so the processor makes the blend.
        const n = w * h;
        for (let c = 0; c < n; c++) {
          cpuState[4 * c] = a ? a.h[c] + (b.h[c] - a.h[c]) * mix : 0;
          cpuState[4 * c + 1] = a ? a.trail[c] + (b.trail[c] - a.trail[c]) * mix : 0;
          cpuState[4 * c + 2] = a ? a.p[c] + (b.p[c] - a.p[c]) * mix : 0;
        }
        bind(0, gl.TEXTURE_2D, stateTex);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.FLOAT, cpuState);
        return;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, mixBuffer);
      if (!a) {
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        return;
      }
      // Two months next to each other share one frame, so one of them is there already.
      let ia = slotOf(a), ib = slotOf(b);
      if (ia < 0) { ia = ib === 0 ? 1 : 0; load(ia, a); }
      if (ib < 0) { ib = b === a ? ia : 1 - ia; if (ib !== ia) load(ib, b); }
      for (let k = 0; k < 3; k++) {
        bind(6 + k, gl.TEXTURE_2D, slots[ia].t[k]);
        bind(9 + k, gl.TEXTURE_2D, slots[ib].t[k]);
      }
      gl.viewport(0, 0, w, h);
      gl.disable(gl.BLEND);
      gl.useProgram(programs.mix.p);
      gl.uniform1f(programs.mix.u.uMix, mix);
      gl.bindVertexArray(empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    // ---------------------------------------------------------- uniforms

    // Scratch arrays, so that a picture makes no garbage.
    const vec12 = new Float32Array(12), sheet12 = new Float32Array(12), down3 = new Float32Array(3);
    const old16 = new Float32Array(16), cuts24 = new Float32Array(24), ends6 = new Float32Array(6);
    const layerColours = new Float32Array(LAYERS.flatMap(l => hex(l[0])));
    const layerPatterns = new Int32Array(LAYERS.map(l => l[1]));
    const wellData = new Float32Array(MAX_WELLS * 4);
    const labelData = new Float32Array(12), labelZ = new Float32Array(3), labelRow = new Float32Array(3), tones = new Float32Array(9);
    const corner = new Float32Array(6);   // the map point of three canvas pixels

    // The point of the base plane under a screen point, for the sheet.
    const plane = (camera, z, left, top, at) => {
      const { r, u, f } = camera;
      const sx = camera.mx + (left - camera.cx) / camera.scale, sy = camera.my - (top - camera.cy) / camera.scale;
      const t = (z - (r[2] * sx + u[2] * sy)) / f[2];
      corner[at] = r[0] * sx + u[0] * sy + f[0] * t;
      corner[at + 1] = r[1] * sx + u[1] * sy + f[1] * t;
    };

    const setSlip = (u, slip, fault, surface) => {
      if (!u.uSlip) return;
      if (fault) {
        gl.uniform4f(u.uSlip, slip.fault, SLIP * slip.progress, fault.down, 0);
        gl.uniform4f(u.uSlipLine, surface.X(fault.x0), surface.Y(fault.y0), surface.X(fault.x1), surface.Y(fault.y1));
      } else gl.uniform4f(u.uSlip, 0, 0, 0, 0);
    };

    // All that changes only with the camera, the size, the site or the slip of a fault.
    const setView = m => {
      const { surface, geometry } = parts;
      const { camera, ratio } = m;
      const fine = ratio * clamp(camera.width / 900, 0.62, 1);
      const bold = ratio * clamp(camera.width / 900, 0.82, 1);
      const pxPerKm = camera.scale * ratio;
      const width = targets.w, height = targets.h;
      const sx = surface.lx / 1000, sy = surface.ly / 1000;
      const range = surface.maxDepth - surface.minDepth;
      const contour = range > 220 ? 20 : 10;
      const warn = warnSteps(geometry);
      const slip = m.loss && m.loss.kind === 'slip' ? m.loss : null;
      const slipFault = slip ? surface.faults[slip.fault] : null;
      const nf = surface.faults.length;
      for (let i = 0; i < nf; i++) {
        const f = surface.faults[i];
        vec12[4 * i] = f.x0 / 1000; vec12[4 * i + 1] = f.y0 / 1000; vec12[4 * i + 2] = f.x1 / 1000; vec12[4 * i + 3] = f.y1 / 1000;
        sheet12[4 * i] = surface.X(f.x0); sheet12[4 * i + 1] = surface.Y(f.y0); sheet12[4 * i + 2] = surface.X(f.x1); sheet12[4 * i + 3] = surface.Y(f.y1);
        down3[i] = f.down;
      }
      // The marks that the floor program and the "keep" program share.
      const marks = u => {
        const licence = geometry.licence;
        gl.uniform1f(u.uHasLicence, licence ? 1 : 0);
        if (licence) gl.uniform4f(u.uLicence, licence[0] / 1000, licence[1] / 1000, licence[2] / 1000, licence[3] / 1000);
        const oldWells = geometry.oldWells || [], oldCount = Math.min(8, oldWells.length);
        for (let i = 0; i < oldCount; i++) { old16[2 * i] = oldWells[i].x / 1000; old16[2 * i + 1] = oldWells[i].y / 1000; }
        gl.uniform1i(u.uOldCount, oldCount);
        gl.uniform2fv(u.uOld, old16);
        gl.uniform3f(u.uTarget, m.target.x / 1000, m.target.y / 1000, m.target.on ? 1 : 0);
      };
      const use = (name, point) => {
        const prog = programs[name], u = prog.u;
        gl.useProgram(prog.p);
        if (u.uMat) gl.uniformMatrix4fv(u.uMat, false, camera.matrix);
        if (u.uDpr) gl.uniform1f(u.uDpr, point);
        if (u.uWarn) gl.uniform3f(u.uWarn, warn[0], warn[1], warn[2]);
        if (u.uAbove) gl.uniform1f(u.uAbove, camera.above);
        if (u.uPx) gl.uniform1f(u.uPx, pxPerKm);
        if (u.uSize) gl.uniform2f(u.uSize, sx, sy);
        setSlip(u, slip, slipFault, surface);
        return u;
      };
      const fade = 1 - smooth((camera.above - 0.35) / 0.5);

      let u = use('sheet', fine);
      plane(camera, surface.zBase, 0, height / ratio, 0);
      plane(camera, surface.zBase, 1 / ratio, height / ratio, 2);
      plane(camera, surface.zBase, 0, (height - 1) / ratio, 4);
      gl.uniform2f(u.uO, corner[0], corner[1]);
      gl.uniform2f(u.uDX, corner[2] - corner[0], corner[3] - corner[1]);
      gl.uniform2f(u.uDY, corner[4] - corner[0], corner[5] - corner[1]);
      gl.uniform2f(u.uView, width, height);
      const around = geometry.around;
      gl.uniform4f(u.uRect, surface.X(around.x0), surface.Y(around.y0), surface.X(around.x1), surface.Y(around.y1));
      const slab = SLAB * (1 - camera.above);
      gl.uniform4f(u.uBlock, -sx / 2 - (surface.mirror ? slab : 0), -sy / 2, sx / 2 + (surface.mirror ? 0 : slab), sy / 2 + slab);
      gl.uniform1f(u.uStep, contour);
      gl.uniform1i(u.uFaults, nf);
      if (u.uFaultLine) gl.uniform4fv(u.uFaultLine, sheet12);

      u = use('floor', fine);
      gl.uniform1f(u.uBold, surface.domed ? 1.45 : 0.85);
      gl.uniform4f(u.uDepth, surface.minDepth, Math.max(range, 90), contour, 0);
      gl.uniform1f(u.uMean, surface.mean);
      gl.uniform2f(u.uTopSize, geometry.top.nx, geometry.top.ny);
      gl.uniform3f(u.uView, camera.view[0], camera.view[1], camera.view[2]);
      gl.uniform1f(u.uDot, 6.4 * fine / pxPerKm);
      gl.uniform1f(u.uMirror, surface.mirror ? 1 : 0);
      gl.uniform1i(u.uFaults, nf);
      if (u.uFaultLine) gl.uniform4fv(u.uFaultLine, vec12);
      if (u.uDown) gl.uniform3fv(u.uDown, down3);
      marks(u);
      marks(use('keep', fine));

      u = use('face', fine);
      gl.uniform3fv(u.uLayer, layerColours);
      gl.uniform1iv(u.uPattern, layerPatterns);
      gl.uniform4f(u.uBox, surface.zBase, surface.zTop, 0, fade);
      gl.uniform2f(u.uCorner, (surface.mirror ? -0.5 : 0.5) * sx, 0.5 * sy);
      gl.uniform1f(u.uRise, Math.max(Math.cos(camera.el * DEG), 0.35));

      u = use('line', fine);
      gl.uniform2f(u.uView, width, height);
      gl.uniform1f(u.uFade, fade);
      gl.uniform1f(u.uTest, 0);
      gl.uniform1f(u.uTime, 0);

      u = use('fill', fine);
      gl.uniform1f(u.uBold, surface.domed ? 1.45 : 0.85);
      gl.uniform2f(u.uTopSize, geometry.top.nx, geometry.top.ny);
      gl.uniform3f(u.uView, camera.view[0], camera.view[1], camera.view[2]);
      gl.uniform1f(u.uDot, 6.4 * fine / pxPerKm);
      gl.uniform1f(u.uMirror, surface.mirror ? 1 : 0);
      gl.uniform1i(u.uFaults, nf);
      if (u.uFaultLine) gl.uniform4fv(u.uFaultLine, vec12);
      if (u.uDown) gl.uniform3fv(u.uDown, down3);
      gl.uniform2f(u.uGap, 11 * bold, 7 * bold);

      u = use('band', fine);
      gl.uniform4f(u.uBox, surface.zBase, surface.stretch / 1000, 0, fade);
      const cuts = parts.cuts, n = Math.min(8, cuts.length / 3);
      cuts24.set(cuts.length > 24 ? cuts.subarray(0, 24) : cuts);
      gl.uniform1i(u.uCutCount, n);
      if (u.uCuts) gl.uniform3fv(u.uCuts, cuts24);

      u = use('glass', fine);
      ends6.set(parts.ends);
      if (u.uEnds) gl.uniform2fv(u.uEnds, ends6);
      gl.uniform1f(u.uFade, fade);

      u = use('head', bold);
      gl.uniform2f(u.uView, width, height);
      gl.uniform1f(u.uFade, 1);

      u = use('label', bold);
      gl.uniform2f(u.uView, width, height);
      gl.uniform1f(u.uRows, ROWS);
      parts.fine = fine;
      parts.bold = bold;
      parts.fade = fade;
    };

    // ---------------------------------------------------------- static pass

    const scene = () => {
      const { fade } = parts;
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(true);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const sheet = () => {
        gl.useProgram(programs.sheet.p);
        gl.bindVertexArray(empty);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      // The block covers much of the sheet. While its walls are solid, the sheet comes after
      // them and runs only where they are not.
      const late = fade > 0.999;
      gl.disable(gl.DEPTH_TEST);
      if (!late) sheet();
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.useProgram(programs.floor.p);
      gl.bindVertexArray(parts.floor.vao);
      gl.drawElements(gl.TRIANGLES, parts.floor.count, gl.UNSIGNED_INT, 0);
      if (fade > 0.01) {
        gl.useProgram(programs.face.p);
        gl.bindVertexArray(parts.face.vao);
        gl.drawArrays(gl.TRIANGLES, 0, parts.face.count);
      }
      gl.depthMask(false);
      if (late) sheet();
      // Edges of the block.
      gl.useProgram(programs.line.p);
      gl.bindVertexArray(parts.edges.vao);
      gl.drawArrays(gl.TRIANGLES, 0, parts.edges.count);
      gl.depthMask(true);
    };

    const staticPass = () => {
      bind(2, gl.TEXTURE_2D, blank);
      bind(4, gl.TEXTURE_2D, blank);
      bind(0, gl.TEXTURE_2D, parts.aroundTex);
      bind(1, gl.TEXTURE_2D, parts.topTex);
      bind(3, gl.TEXTURE_2D, parts.cavityTex);
      gl.bindFramebuffer(gl.FRAMEBUFFER, targets.fbo);
      gl.viewport(0, 0, targets.w, targets.h);
      scene();
      keepPass();
    };

    // "Keep": 1 on the floor that the picture shows, less under the marks and the edge
    // lines, 0 in all other places. The depth of the colour pass hides the rest.
    const keepPass = () => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, targets.keepFbo);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.depthMask(false);
      // The same squares as in the colour pass. The offset covers the rounding of the depth.
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-1, -2);
      gl.disable(gl.BLEND);
      gl.useProgram(programs.keep.p);
      gl.bindVertexArray(parts.floor.vao);
      gl.drawElements(gl.TRIANGLES, parts.floor.count, gl.UNSIGNED_INT, 0);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      // The edge lines take their coverage away, as they cover the floor.
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(programs.line.p);
      gl.bindVertexArray(parts.edges.vao);
      gl.drawArrays(gl.TRIANGLES, 0, parts.edges.count);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(true);
    };

    // ---------------------------------------------------------- frame pass

    const WHITE = hex('#f4f6f9'), STEEL = hex('#6d7391'), WATER = hex('#728aa6');
    const CORNERS = Object.freeze([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);
    let rodsBehind = 0, rodsFront = 0, capCount = 0;

    // One line segment of a well rod, written into rodData.
    const rod = (at, x, y, top, foot, colour, alpha, width, style, flow) => {
      for (let k = 0; k < 12; k += 2) {
        rodData[at] = x; rodData[at + 1] = y; rodData[at + 2] = top;
        rodData[at + 3] = x; rodData[at + 4] = y; rodData[at + 5] = foot;
        rodData[at + 6] = LINE_CORNERS[k]; rodData[at + 7] = LINE_CORNERS[k + 1];
        rodData[at + 8] = colour[0]; rodData[at + 9] = colour[1]; rodData[at + 10] = colour[2]; rodData[at + 11] = alpha;
        rodData[at + 12] = width; rodData[at + 13] = style; rodData[at + 14] = flow;
        rodData[at + 15] = 0; rodData[at + 16] = 0; rodData[at + 17] = 0;
        at += LINE_STRIDE;
      }
      return at;
    };
    const cap = (at, x, y, z, size, kind, chosen) => {
      for (let k = 0; k < 12; k += 2) {
        capData[at] = x; capData[at + 1] = y; capData[at + 2] = z;
        capData[at + 3] = CORNERS[k]; capData[at + 4] = CORNERS[k + 1];
        capData[at + 5] = size; capData[at + 6] = kind; capData[at + 7] = chosen;
        capData[at + 8] = 0; capData[at + 9] = 0; capData[at + 10] = 0;
        at += 11;
      }
      return at;
    };
    // A rod on the far side of a fault plane comes before the glass, the others after it.
    const behindGlass = (surface, camera, w) => {
      for (let i = 0; i < surface.faults.length; i++) {
        const f = surface.faults[i];
        const toward = f.nx * camera.view[0] + f.ny * camera.view[1];
        if (toward * surface.sideOf(f, w.x, w.y) < 0 && Math.abs(surface.alongOf(f, w.x, w.y)) <= 1.3) return true;
      }
      return false;
    };
    const setWells = m => {
      const { surface, oldHeads } = parts;
      const { camera, wells } = m;
      const count = Math.min(MAX_WELLS, m.wellCount);
      let at = 0, head = 0;
      rodsBehind = 0;
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < count; i++) {
          const w = wells[i];
          if (behindGlass(surface, camera, w) !== (pass === 0)) continue;
          const x = surface.X(w.x), y = surface.Y(w.y), z = surface.zAt(w.x, w.y);
          const water = w.kind === 'water';
          at = rod(at, x, y, surface.zTop, z, WHITE, 0.62, w.chosen ? 5.6 : 4.6, 0, 0);
          at = rod(at, x, y, surface.zTop, z, water ? WATER : STEEL, 1, w.chosen ? 3.6 : 2.8, 1, w.rate > 0 ? (water ? -1 : 1) : 0);
        }
        if (pass === 0) rodsBehind = at / LINE_STRIDE;
      }
      rodsFront = at / LINE_STRIDE - rodsBehind;
      for (let i = 0; i < count; i++) {
        const w = wells[i];
        head = cap(head, surface.X(w.x), surface.Y(w.y), surface.zTop, 12, w.kind === 'water' ? 1 : 0, w.chosen ? 1 : 0);
      }
      for (let i = 0; i < oldHeads.length; i += 3) head = cap(head, oldHeads[i], oldHeads[i + 1], oldHeads[i + 2], 6, 2, 0);
      capCount = head / 11;
      for (let i = 0; i < count; i++) {
        wellData[4 * i] = wells[i].x / 1000; wellData[4 * i + 1] = wells[i].y / 1000; wellData[4 * i + 2] = wells[i].chosen ? 1 : 0;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, rods.buffer);
      if (at) gl.bufferSubData(gl.ARRAY_BUFFER, 0, rodData, 0, at);
      gl.bindBuffer(gl.ARRAY_BUFFER, heads.buffer);
      if (head) gl.bufferSubData(gl.ARRAY_BUFFER, 0, capData, 0, head);
      gl.useProgram(programs.fill.p);
      gl.uniform1i(programs.fill.u.uWellCount, count);
      gl.uniform4fv(programs.fill.u.uWell, wellData);
    };

    const setLabels = (m, doc) => {
      const count = m.labelCount && makeAtlas(doc, parts.bold) ? m.labelCount : 0;
      for (let i = 0; i < count; i++) {
        const l = m.labels[i];
        labelData[4 * i] = l.x; labelData[4 * i + 1] = l.y; labelData[4 * i + 2] = l.cos; labelData[4 * i + 3] = l.sin;
        labelZ[i] = l.z;
        labelRow[i] = clamp(Math.round(l.level / 10) - 1, 0, ROWS - 1);
        const k = smooth((l.level / (parts.geometry.wellLimitBar || 60) - 0.35) / (warnSteps(parts.geometry)[2] - 0.35));
        for (let c = 0; c < 3; c++) tones[3 * i + c] = (AMBER[c] + (RED[c] - AMBER[c]) * k) * 0.82;
      }
      gl.useProgram(programs.fill.p);
      gl.uniform1i(programs.fill.u.uLabelCount, count);
      if (!count) return 0;
      gl.uniform4fv(programs.fill.u.uLabel, labelData);
      gl.uniform3fv(programs.fill.u.uLabelZ, labelZ);
      const u = programs.label.u;
      gl.useProgram(programs.label.p);
      gl.uniform4fv(u.uLabel, labelData);
      gl.uniform3fv(u.uLabelZ, labelZ);
      gl.uniform3fv(u.uLabelRow, labelRow);
      gl.uniform3fv(u.uTone, tones);
      gl.uniform2f(u.uHalf, atlas.w / 2, atlas.h / 2);
      gl.uniform1f(u.uFade, m.pressure);
      return count;
    };

    const framePass = (m, doc) => {
      const { w, h, fbo, keep, depth } = targets;
      // The static picture, copied as it is. Only the draws below run shaders.
      // After each shown frame the browser owes the screen buffer a clear. Chrome does it at
      // the next clear or draw, but not at a copy. Without this clear it came after the
      // copy, and the block was gone.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fbo);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      bind(0, gl.TEXTURE_2D, stateTex);
      bind(1, gl.TEXTURE_2D, parts.topTex);
      bind(2, gl.TEXTURE_2D, depth);
      bind(4, gl.TEXTURE_2D, keep);

      const labels = setLabels(m, doc);
      let prog = programs.fill;
      gl.useProgram(prog.p);
      gl.uniform2f(prog.u.uPress, parts.geometry.wellLimitBar || 60, m.pressure);
      gl.uniform3f(prog.u.uRatio, m.ratios[0], m.ratios[1], m.ratios[2]);
      gl.bindVertexArray(parts.floor.vao);
      gl.drawElements(gl.TRIANGLES, parts.floor.count, gl.UNSIGNED_INT, 0);

      // The cut faces of the reservoir.
      if (parts.fade > 0.01) {
        gl.useProgram(programs.band.p);
        gl.bindVertexArray(parts.band.vao);
        gl.drawArrays(gl.TRIANGLES, 0, parts.band.count);
      }

      // Well rods, then the glass planes of the faults, then the rods in front of the glass.
      const rodsOf = (first, number) => {
        if (!number) return;
        const u = programs.line.u;
        gl.useProgram(programs.line.p);
        gl.uniform1f(u.uTest, 1);
        gl.uniform1f(u.uFade, 1);
        gl.uniform1f(u.uTime, m.time);
        gl.uniform1f(u.uDpr, parts.bold);
        gl.bindVertexArray(rods.vao);
        gl.drawArrays(gl.TRIANGLES, first, number);
      };
      rodsOf(0, rodsBehind);
      if (parts.surface.faults.length && parts.fade > 0.01) {
        const u = programs.glass.u;
        gl.useProgram(programs.glass.p);
        gl.uniform3f(u.uRatio, m.ratios[0], m.ratios[1], m.ratios[2]);
        const leak = m.loss && m.loss.kind === 'leak' ? m.loss : null;
        if (leak) {
          let lo = Infinity, hi = -Infinity;
          for (let i = 0; i < leak.at.length; i++) { lo = Math.min(lo, leak.at[i]); hi = Math.max(hi, leak.at[i]); }
          gl.uniform4f(u.uLeak, leak.fault, leak.progress, 0, 1);
          gl.uniform4f(u.uLeakAt, lo, hi, leak.at[0], 0);
        } else gl.uniform4f(u.uLeak, 0, 0, 0, 0);
        gl.bindVertexArray(parts.glass.vao);
        gl.drawArrays(gl.TRIANGLES, 0, parts.glass.count);
      }
      rodsOf(rodsBehind, rodsFront);

      if (capCount) {
        gl.useProgram(programs.head.p);
        gl.bindVertexArray(heads.vao);
        gl.drawArrays(gl.TRIANGLES, 0, capCount);
      }
      if (labels) {
        gl.useProgram(programs.label.p);
        gl.bindVertexArray(empty);
        gl.drawArrays(gl.TRIANGLES, 0, 6 * labels);
      }
      gl.bindVertexArray(null);
    };

    return {
      kind: 'webgl',
      // One step of the wait for the programs. It gives true when they are all ready.
      // It gives false to ask for one more frame, and null when the context is lost.
      poll() {
        if (gl.isContextLost()) return null;
        if (parallel) {
          for (let i = 0; i < jobs.length; i++) if (!gl.getProgramParameter(jobs[i].p, parallel.COMPLETION_STATUS_KHR)) return false;
          checkAll();
          return true;
        }
        if (names.length) {
          jobs.push(start(names.shift()));
          return false;
        }
        if (!sent) {
          sent = true;
          for (const job of jobs) {
            gl.detachShader(job.p, job.a);
            gl.detachShader(job.p, job.b);
          }
          fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          return false;
        }
        if (fence) {
          if (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED) return false;
          gl.deleteSync(fence);
          fence = null;
        }
        // The links are ready now. If a driver still works on one, the time limit keeps
        // the task short, and the rest waits for the next frame.
        const from = now();
        while (jobs.length && now() - from < 4) {
          check(jobs[0]);
          jobs.shift();
        }
        return !jobs.length;
      },
      // All programs at once, for a place that has no animation frames.
      finish() {
        jobs.push(...names.splice(0).map(start));
        checkAll();
      },
      setGeometry(surface, geometry, prepared) {
        freeScene();
        const p = prepared && prepared.version === PREPARED && prepared.mark === markOf(geometry) ? prepared : prepare(geometry);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        parts = {
          surface, geometry,
          floor: mesh([3, 3, 3, 4], p.floor.vertices, p.floor.indices),
          face: mesh([3, 4, 4, 1, 3, 3], p.face),
          band: mesh([3, 3, 3], p.band),
          glass: mesh([3, 3], p.glass),
          edges: mesh([3, 3, 2, 4, 3, 3], p.edges),
          cuts: p.cuts, ends: p.ends, oldHeads: p.oldHeads,
          topTex: texture(1, gl.RGBA16F, p.top.nx, p.top.ny, gl.RGBA, gl.FLOAT, p.top.data, gl.LINEAR),
          cavityTex: texture(3, gl.R16F, p.top.nx, p.top.ny, gl.RED, gl.FLOAT, p.top.cavity, gl.LINEAR),
          aroundTex: texture(0, gl.R32F, p.around.nx, p.around.ny, gl.RED, gl.FLOAT, p.around.values, gl.NEAREST),
          fine: 1, bold: 1, fade: 1
        };
        stateSize = [geometry.nx, geometry.ny];
        const [w, h] = stateSize;
        stateTex = texture(0, gl.RGBA16F, w, h, gl.RGBA, gl.FLOAT, null, gl.LINEAR);
        // Each of the two float extensions makes a 16-bit float target complete. So no
        // status question, which would wait for all earlier work of the card.
        if (floats) {
          mixBuffer = gl.createFramebuffer();
          gl.bindFramebuffer(gl.FRAMEBUFFER, mixBuffer);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, stateTex, 0);
        }
        if (mixBuffer) {
          for (const slot of slots) slot.t = [0, 1, 2].map(() => texture(13, gl.R32F, w, h, gl.RED, gl.FLOAT, null, gl.NEAREST));
        } else cpuState = new Float32Array(w * h * 4);
        last.a = last.b = null;
        last.mix = -1;
      },
      // One picture. m.redo asks for a new static picture, m.wellsNew for new well buffers.
      draw(m, canvas) {
        if (!parts || gl.isContextLost()) return;
        makeTargets(gl.drawingBufferWidth, gl.drawingBufferHeight);
        mixState(m.a, m.b, m.mix);
        if (m.redo || targets !== parts.drawn) {
          setView(m);
          staticPass();
          parts.drawn = targets;
          m.wellsNew = true;
        }
        if (m.wellsNew) setWells(m);
        framePass(m, canvas.ownerDocument);
      },
      destroy() {
        freeScene();
        freeTargets();
        freeAtlas();
        drop(rods);
        drop(heads);
        gl.deleteTexture(blank);
        gl.deleteVertexArray(empty);
        if (fence) gl.deleteSync(fence);
        for (const job of jobs) {
          gl.deleteShader(job.a);
          gl.deleteShader(job.b);
        }
        for (const job of jobs) gl.deleteProgram(job.p);
        for (const name in programs) gl.deleteProgram(programs[name].p);
      }
    };
  };

  // ------------------------------------------------------------------ wells, leak, numbers

  // The wells to draw: positions from the newest call, rates from the frame on screen. It
  // writes into pool, whose objects stay, and it says how many there are. changed(i) is true
  // when a well differs from the last call in a way that changes the picture.
  const NONE = Object.freeze([]);
  let wellsChanged = false;
  const mergeInto = (pool, list, frame, next, t, chosen) => {
    const now = (t > 0 && next) || frame;
    const source = list || frame?.wells || NONE;
    const live = now?.wells;
    wellsChanged = false;
    for (let i = 0; i < source.length; i++) {
      const w = source[i];
      let v = null;
      if (live) for (let k = 0; k < live.length; k++) if (live[k].id === w.id) { v = live[k]; break; }
      const kind = w.kind || (v && v.kind) || 'co2', rate = v ? v.rate : w.rate || 0, isChosen = w.id === chosen;
      let o = pool[i];
      if (!o) { o = pool[i] = { id: 0, x: 0, y: 0, kind: '', rate: 0, chosen: false }; wellsChanged = true; }
      if (o.id !== w.id || o.x !== w.x || o.y !== w.y || o.kind !== kind || (o.rate > 0) !== (rate > 0) || o.chosen !== isChosen) wellsChanged = true;
      o.id = w.id; o.x = w.x; o.y = w.y; o.kind = kind; o.rate = rate; o.chosen = isChosen;
    }
    return source.length;
  };
  const mergeWells = (list, frame, next, t, chosen) => {
    const pool = [];
    mergeInto(pool, list, frame, next, t, chosen);
    return pool;
  };

  // Where the CO2 meets each fault: the places along the trace, in km.
  const leakPlaces = (surface, geometry, h) => {
    let best = null;
    surface.faults.forEach((f, index) => {
      const found = [];
      for (let s = 0; s <= 2 * f.half; s += 120) {
        const t = s / (2 * f.half);
        const x = lerp(f.x0, f.x1, t), y = lerp(f.y0, f.y1, t);
        if (x < 0 || x >= surface.lx || y < 0 || y >= surface.ly) continue;
        let column = 0;
        for (const off of [0, -geometry.dx * 0.7, geometry.dx * 0.7]) {
          const i = clamp(Math.floor((x + f.nx * off) / geometry.dx), 0, geometry.nx - 1);
          const j = clamp(Math.floor((y + f.ny * off) / geometry.dy), 0, geometry.ny - 1);
          column = Math.max(column, h[j * geometry.nx + i] * (off ? 0.6 : 1));
        }
        if (column > 0.3) found.push({ s: s / 1000, column });
      }
      found.sort((a, b) => b.column - a.column);
      const at = [];
      for (const p of found) if (at.length < 4 && at.every(s => Math.abs(s - p.s) > 0.9)) at.push(p.s);
      if (at.length && (!best || found[0].column > best.column)) best = { fault: index, at, column: found[0].column };
    });
    return best;
  };

  // The numbers on the lines of equal pressure, as on a weather map: 10, 20, 30 bar, at most
  // three. Each stands on its line, on a ray from the strongest injector, where there is room:
  // away from the wells, the faults, the other numbers and the next line.
  const DIRECTIONS = [90, 135, 45, 180, 0, 225, 315, 270];   // degrees on the screen
  const makeLabels = () => {
    const list = [0, 1, 2].map(() => ({ x: 0, y: 0, left: 0, top: 0, cos: 1, sin: 0, z: 0, level: 0 }));
    const prefer = new Int8Array(17);
    const spot = [0, 0, 0];
    let a = null, b = null, mix = 0, geometry = null;
    // The pressure rise at a place, between the cell centres.
    const at = (x, y) => {
      const { nx, ny, dx, dy } = geometry;
      const u = clamp(x / dx - 0.5, 0, nx - 1), v = clamp(y / dy - 0.5, 0, ny - 1);
      const i = Math.min(nx - 2, u | 0), j = Math.min(ny - 2, v | 0);
      const s = u - i, t = v - j, c = j * nx + i, p = a.p, q = b.p;
      const p00 = p[c] + (q[c] - p[c]) * mix, p10 = p[c + 1] + (q[c + 1] - p[c + 1]) * mix;
      const p01 = p[c + nx] + (q[c + nx] - p[c + nx]) * mix, p11 = p[c + nx + 1] + (q[c + nx + 1] - p[c + nx + 1]) * mix;
      return (p00 * (1 - s) + p10 * s) * (1 - t) + (p01 * (1 - s) + p11 * s) * t;
    };
    // The screen distance from the last spot to a point of the block, in CSS px.
    const other = [0, 0, 0];
    const gapTo = (surface, camera, x, y, z) => {
      screenInto(camera, surface.X(x), surface.Y(y), z, other);
      return Math.hypot(other[0] - spot[0], other[1] - spot[1]);
    };
    const room = (surface, camera, x, y, wells, wellCount, target, count) => {
      if (x < 450 || y < 450 || x > surface.lx - 450 || y > surface.ly - 450) return false;
      for (let i = 0; i < surface.faults.length; i++) {
        const f = surface.faults[i];
        if (Math.abs(surface.alongOf(f, x, y)) <= 1.05 && Math.abs(surface.sideOf(f, x, y)) < 350) return false;
      }
      screenInto(camera, surface.X(x), surface.Y(y), surface.zAt(x, y), spot);
      if (spot[0] < 22 || spot[1] < 16 || spot[0] > camera.width - 22 || spot[1] > camera.height - 16) return false;
      for (let i = 0; i < wellCount; i++) {
        const w = wells[i];
        if (gapTo(surface, camera, w.x, w.y, surface.zTop) < 28) return false;
        if (gapTo(surface, camera, w.x, w.y, surface.zAt(w.x, w.y)) < 22) return false;
      }
      const old = geometry.oldWells;
      if (old) for (let i = 0; i < old.length; i++) if (gapTo(surface, camera, old[i].x, old[i].y, surface.zAt(old[i].x, old[i].y)) < 20) return false;
      if (target.on && gapTo(surface, camera, target.x, target.y, surface.zAt(target.x, target.y)) < 32) return false;
      for (let i = 0; i < count; i++) if (Math.hypot(list[i].left - spot[0], list[i].top - spot[1]) < 40) return false;
      return true;
    };

    const layout = (surface, view, camera, ratio, height, frameA, frameB, t, wells, wellCount, target) => {
      geometry = view; a = frameA; b = frameB; mix = t;
      if (!a) return 0;
      let source = null, strongest = -1;
      for (let i = 0; i < wellCount; i++) {
        const w = wells[i];
        if (w.kind !== 'water' && w.rate > strongest) { source = w; strongest = w.rate; }
      }
      if (!source) return 0;
      const top = at(source.x, source.y);
      const { r, u } = camera;
      const flat = Math.hypot(u[0], u[1]) || 1;
      const reach = 14 / camera.scale * 1000;     // 14 CSS px on the ground, in m
      const step = Math.max(view.dx, view.dy, 100);
      const end = Math.hypot(surface.lx, surface.ly);
      let count = 0;
      for (let k = 1; k <= 16 && count < 3; k++) {
        const level = 10 * k;
        if (level > top - 1) break;
        for (let n = -1; n < DIRECTIONS.length; n++) {
          const d = n < 0 ? prefer[k] : n;
          const angle = DIRECTIONS[d] * DEG, ca = Math.cos(angle), sa = Math.sin(angle);
          const dx = r[0] * ca + u[0] / flat * sa, dy = r[1] * ca + u[1] / flat * sa;
          // The first place on the ray where the pressure falls below the level.
          let from = top, s = step, found = -1;
          for (; s < end; s += step) {
            const x = source.x + dx * s, y = source.y + dy * s;
            if (x < 0 || y < 0 || x > surface.lx || y > surface.ly) break;
            const here = at(x, y);
            if (here < level) { found = s - step * (level - here) / Math.max(1e-6, from - here); break; }
            from = here;
          }
          if (found < 0) continue;
          const x = source.x + dx * found, y = source.y + dy * found;
          // The next lines must not crowd this one: at least 11 CSS px between lines 5 bar apart.
          if (Math.abs(at(x - dx * reach, y - dy * reach) - at(x + dx * reach, y + dy * reach)) > 13) continue;
          if (!room(surface, camera, x, y, wells, wellCount, target, count)) continue;
          // The text runs along the line and stays upright.
          const gx = at(x + reach, y) - at(x - reach, y), gy = at(x, y + reach) - at(x, y - reach);
          let sx = r[0] * -gy + r[1] * gx, sy = u[0] * -gy + u[1] * gx;
          const length = Math.hypot(sx, sy) || 1;
          if (sx < 0) { sx = -sx; sy = -sy; }
          const label = list[count++];
          label.level = level;
          label.left = spot[0];
          label.top = spot[1];
          label.x = spot[0] * ratio;
          label.y = height - spot[1] * ratio;
          label.z = spot[2] / HALF_DEPTH * 0.5 + 0.5;
          label.cos = sx / length;
          label.sin = sy / length;
          prefer[k] = d;
          break;
        }
      }
      return count;
    };
    return { list, layout };
  };

  // ------------------------------------------------------------------ the view

  const sameWells = (a, b) => {
    if (!a || !b) return a === b || (!a && !b);
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      const p = a[i], q = b[i];
      if (p.id !== q.id || p.x !== q.x || p.y !== q.y || p.kind !== q.kind || p.rate !== q.rate) return false;
    }
    return true;
  };

  const create = (canvas, options = {}) => {
    const lite = options.lite | 0;
    const reduced = !!options.reduced;
    const scope = typeof globalThis !== 'undefined' ? globalThis : {};
    const now = () => (scope.performance ? scope.performance.now() : Date.now());

    let renderer = null;
    let lost = false;
    let gone = false;
    const reportLost = () => {
      if (lost) return;
      lost = true;
      if (options.onLost) options.onLost();
    };
    const onContextLost = event => { event.preventDefault(); reportLost(); };
    let ready = true;     // false while the shader programs compile
    let waiting = 0;
    let largest = Infinity;      // the longest side that the graphics card can draw
    if (!options.force2d && lite < 2) {
      // Depth is in the buffers of the static pass, not in the canvas.
      const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
      if (gl) {
        canvas.addEventListener('webglcontextlost', onContextLost);
        try {
          largest = gl.getParameter(gl.MAX_TEXTURE_SIZE) || Infinity;
          renderer = makeGL(gl);
          if (scope.requestAnimationFrame) ready = false;
          else renderer.finish();
        } catch (error) {
          // This canvas has a WebGL context, so the page must make a new one for 2D.
          renderer = { kind: 'webgl', setGeometry() {}, draw() {}, destroy() {} };
          Promise.resolve().then(reportLost);
          if (scope.console) scope.console.warn(error.message);
        }
      }
    }
    if (!renderer) renderer = makeFlat(canvas);
    const flat = renderer.kind === 'canvas';

    let surface = null;
    let geometry = null;
    let frame = null;
    let next = null;
    let mix = 0;
    let list = null;
    let chosen = null;
    const layers = { pressure: true };
    let mode = 'block';
    let view = { ...CAMERAS[flat ? 'above' : 'block'] };
    const goal = name => (name === 'block' && surface ? { az: surface.turn, el: CAMERAS.block.el } : CAMERAS[name]);
    let move = null;
    let loss = null;
    let size = null;
    let ratio = 1;
    let camera = null;
    const lens = newCamera();
    let dirty = false;
    let stale = false;       // the 2D picture needs its state again
    let slipped = 0;         // the drop of the fault in the static picture
    let state = null;
    let handle = 0;
    const labels = makeLabels();

    // The one object that goes to the renderer. It stays, so a picture makes no garbage.
    const shown = {
      camera: null, ratio: 1, a: null, b: null, mix: 0, time: 0, pressure: 0, ratios: [0, 0, 0],
      loss: null, state: null, wells: [], wellCount: 0, wellsNew: true, redo: true,
      target: { x: 0, y: 0, on: false }, labels: labels.list, labelCount: 0
    };
    const lossView = { kind: 'none', fault: 0, at: NONE, progress: 0, done: true };

    const aim = () => {
      camera = surface && size ? makeCamera(surface, view.az, view.el, size.width, size.height, lens) : null;
      shown.redo = true;
    };

    const fillState = () => {
      const n = geometry.nx * geometry.ny;
      if (!state || state.length !== n * 4) state = new Float32Array(n * 4);
      const a = frame, b = next && mix > 0 ? next : null;
      for (let c = 0; c < n; c++) {
        state[4 * c] = a ? (b ? lerp(a.h[c], b.h[c], mix) : a.h[c]) : 0;
        state[4 * c + 1] = a ? (b ? lerp(a.trail[c], b.trail[c], mix) : a.trail[c]) : 0;
        state[4 * c + 2] = a ? (b ? lerp(a.p[c], b.p[c], mix) : a.p[c]) : 0;
      }
    };

    const running = f => {
      const wells = f?.wells;
      if (wells) for (let i = 0; i < wells.length; i++) if (wells[i].rate > 0) return 1;
      return 0;
    };

    const lossNow = () => {
      if (!loss) return null;
      const progress = reduced ? 1 : clamp((now() - loss.start) / LOSS_MS, 0, 1);
      lossView.kind = loss.kind;
      lossView.fault = loss.fault;
      lossView.at = loss.at;
      lossView.progress = loss.kind === 'slip' ? 1 - (1 - clamp(progress * 2.4, 0, 1)) ** 3 : 1 - (1 - progress) ** 2;
      lossView.done = progress >= 1;
      return lossView;
    };

    const schedule = () => {
      if (!handle && !gone && scope.requestAnimationFrame) handle = scope.requestAnimationFrame(tick);
    };
    const tick = () => {
      handle = 0;
      if (gone) return;
      let again = false;
      if (move) {
        const k = clamp((now() - move.start) / MOVE_MS, 0, 1);
        const e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
        view.az = lerp(move.from.az, move.to.az, e);
        view.el = lerp(move.from.el, move.to.el, e);
        aim();
        if (k >= 1) move = null; else again = true;
        dirty = true;
      }
      if (loss && !loss.settled) {
        if (lossNow().done) loss.settled = true; else again = true;
        dirty = true;
      }
      api.draw();
      if (again) schedule();
    };

    // The loss shows once, from the first frame that says the game failed.
    const watchLoss = () => {
      const seen = next && mix >= 1 ? next : frame;
      if (!seen || seen.phase !== 'failed') { loss = null; return; }
      if (loss) return;
      const event = seen.events?.find(e => e.type === 'lost') || next?.events?.find(e => e.type === 'lost');
      const ratios = (seen.faults || []).map(f => f.ratio || 0);
      let cause = event?.cause;
      // Without the event, show a loss at a fault only when the frame shows it.
      if (!cause) cause = ratios.some(r => r >= 0.999) ? 'fault-pressure' : seen.faults?.some(f => f.distance === 0) ? 'fault-co2' : null;
      let found = null;
      if (cause === 'fault-pressure' && surface.faults.length) {
        found = { kind: 'slip', fault: Math.max(0, ratios.indexOf(Math.max(...ratios))), at: NONE };
      } else if (cause === 'fault-co2') {
        const places = leakPlaces(surface, geometry, seen.h);
        if (places) found = { kind: 'leak', fault: places.fault, at: places.at };
      }
      loss = found ? { ...found, start: now(), settled: reduced } : { kind: 'none', fault: 0, at: NONE, start: 0, settled: true };
      if (!loss.settled) schedule();
    };

    const api = {
      kind: renderer.kind,
      // prepared is the result of prepare(value), made in a worker. Without it the view
      // makes the meshes here.
      setGeometry(value, prepared) {
        geometry = value;
        surface = makeSurface(value);
        if (!flat) { view = { ...goal(mode) }; move = null; }
        frame = next = list = null;
        mix = 0;
        loss = null;
        slipped = 0;
        shown.target.on = false;
        renderer.setGeometry(surface, value, prepared);
        stale = true;
        aim();
        shown.wellsNew = true;
        dirty = true;
        api.draw();
      },
      setFrame(a, b, t) {
        const k = b ? clamp(+t || 0, 0, 1) : 0;
        const same = a === frame && (b || null) === next;
        if (same && k === mix) return;
        frame = a;
        next = b || null;
        mix = k;
        // A new frame brings its own wells. They replace the list from setWells.
        if (!same) list = null;
        stale = true;
        if (surface) watchLoss();
        dirty = true;
        api.draw();
      },
      setWells(wells, selectedId) {
        const id = selectedId ?? null;
        if (id === chosen && sameWells(list, wells || null)) return;
        list = wells ? wells.map(w => ({ ...w })) : null;
        chosen = id;
        dirty = true;
        api.draw();
      },
      // The ring of a surveyor on the floor, at (x, y) in m. setTarget(null) takes it away.
      setTarget(x, y) {
        const on = x !== null && x !== undefined && Number.isFinite(+x) && Number.isFinite(+y);
        const target = shown.target;
        if (on === target.on && (!on || (+x === target.x && +y === target.y))) return;
        target.on = on;
        if (on) { target.x = +x; target.y = +y; }
        shown.redo = true;
        dirty = true;
        api.draw();
      },
      setCamera(name, animate) {
        if (!CAMERAS[name] || (name === mode && !move)) return;
        mode = name;
        if (flat) return;
        if (animate && !reduced && camera && scope.requestAnimationFrame) {
          move = { from: { ...view }, to: goal(name), start: now() };
          schedule();
        } else {
          move = null;
          view = { ...goal(name) };
          aim();
          dirty = true;
          api.draw();
        }
      },
      setLayers(value) {
        if (!value || value.pressure === undefined || !!value.pressure === layers.pressure) return;
        layers.pressure = !!value.pressure;
        dirty = true;
        api.draw();
      },
      resize(cssWidth, cssHeight, devicePixelRatio) {
        if (!(cssWidth > 0 && cssHeight > 0)) return;
        const scale = Math.min(renderScale(cssWidth, cssHeight, devicePixelRatio), largest / Math.max(cssWidth, cssHeight));
        const w = Math.max(1, Math.round(cssWidth * scale)), h = Math.max(1, Math.round(cssHeight * scale));
        if (size && size.width === cssWidth && size.height === cssHeight && canvas.width === w && canvas.height === h) return;
        size = { width: cssWidth, height: cssHeight };
        ratio = w / cssWidth;
        canvas.width = w;
        canvas.height = h;
        renderer.resize?.(w, h);
        aim();
        dirty = true;
        api.draw();
      },
      // Draws the whole picture again, the static part too.
      redraw() {
        shown.redo = true;
        stale = true;
        dirty = true;
        api.draw();
      },
      pick(cssX, cssY) {
        return camera ? pickPoint(surface, camera, cssX, cssY) : null;
      },
      project(x, y, where) {
        return camera ? projectPoint(surface, camera, x, y, where) : { left: 0, top: 0, visible: false };
      },
      draw() {
        if (!dirty || gone || lost || !ready || !camera) return;
        dirty = false;
        if (flat && stale) {
          fillState();
          stale = false;
        }
        const fall = lossNow();
        const drop = fall && fall.kind === 'slip' ? fall.progress : 0;
        if (drop !== slipped) { slipped = drop; shown.redo = true; }
        const blend = next && mix > 0;
        shown.camera = camera;
        shown.ratio = ratio;
        shown.a = frame;
        shown.b = blend ? next : frame;
        shown.mix = blend ? mix : 0;
        shown.state = state;
        shown.loss = fall;
        shown.time = frame ? frame.time + (next ? (next.time - frame.time) * mix : 0) : 0;
        shown.pressure = layers.pressure ? lerp(running(frame), next ? running(next) : running(frame), mix) : 0;
        for (let i = 0; i < 3; i++) {
          const f = frame?.faults?.[i], g = next?.faults?.[i];
          const value = f ? f.ratio || 0 : 0;
          shown.ratios[i] = g ? lerp(value, g.ratio || 0, mix) : value;
        }
        const count = mergeInto(shown.wells, list, frame, next, mix, chosen);
        if (wellsChanged || count !== shown.wellCount) shown.wellsNew = true;
        shown.wellCount = count;
        shown.labelCount = shown.pressure > 0 && surface
          ? labels.layout(surface, geometry, camera, ratio, canvas.height, shown.a, shown.b, shown.mix, shown.wells, shown.wellCount, shown.target) : 0;
        renderer.draw(shown, canvas);
        shown.redo = false;
        shown.wellsNew = false;
      },
      destroy() {
        if (gone) return;
        gone = true;
        if (handle && scope.cancelAnimationFrame) scope.cancelAnimationFrame(handle);
        if (waiting && scope.cancelAnimationFrame) scope.cancelAnimationFrame(waiting);
        handle = waiting = 0;
        canvas.removeEventListener?.('webglcontextlost', onContextLost);
        renderer.destroy();
      }
    };

    // The programs compile while the page goes on. The canvas stays empty in that time,
    // and then the picture comes with a short fade.
    const wait = () => {
      waiting = 0;
      if (gone || lost) return;
      let done = null;
      try { done = renderer.poll(); } catch (error) { if (scope.console) scope.console.warn(error.message); }
      // A lost context or a bad program: the page makes a new canvas for the 2D picture.
      if (done === null) { reportLost(); return; }
      if (!done) { waiting = scope.requestAnimationFrame(wait); return; }
      ready = true;
      const shows = dirty && !!camera;
      api.draw();
      if (shows && !reduced) canvas.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
    };
    if (!ready) waiting = scope.requestAnimationFrame(wait);
    return api;
  };

  // ------------------------------------------------------------------ 2D version

  // Marching squares. It calls line(x0, y0, x1, y1) in node coordinates for one level.
  const cutX = new Float64Array(4), cutY = new Float64Array(4);
  const march = (v, nx, ny, level, line) => {
    for (let j = 0; j < ny - 1; j++) {
      for (let c = j * nx, i = 0; i < nx - 1; i++, c++) {
        const a = v[c] - level, b = v[c + 1] - level, d = v[c + nx + 1] - level, e = v[c + nx] - level;
        const up = a > 0;
        if (b > 0 === up && d > 0 === up && e > 0 === up) continue;
        let n = 0;
        if (up !== b > 0) { cutX[n] = i + a / (a - b); cutY[n++] = j; }
        if (b > 0 !== d > 0) { cutX[n] = i + 1; cutY[n++] = j + b / (b - d); }
        if (e > 0 !== d > 0) { cutX[n] = i + e / (e - d); cutY[n++] = j + 1; }
        if (up !== e > 0) { cutX[n] = i; cutY[n++] = j + a / (a - e); }
        for (let k = 0; k + 1 < n; k += 2) line(cutX[k], cutY[k], cutX[k + 1], cutY[k + 1]);
      }
    }
  };

  // Cubic B-spline weights from the model cells to a finer node grid. The cells on the other
  // side of a fault are left out. The weights are made one time for each geometry.
  const smoother = (surface, geometry, wx, wy) => {
    const { nx, ny, dx, dy } = geometry;
    const cells = new Int32Array(wx * wy * 16), weights = new Float32Array(wx * wy * 16);
    const basis = f => {
      const f2 = f * f, f3 = f2 * f;
      return [(1 - 3 * f + 3 * f2 - f3) / 6, (4 - 6 * f2 + 3 * f3) / 6, (1 + 3 * f + 3 * f2 - 3 * f3) / 6, f3 / 6];
    };
    for (let j = 0; j < wy; j++) {
      const v = j / (wy - 1) * ny - 0.5, bj = Math.floor(v), ky = basis(v - bj);
      for (let i = 0; i < wx; i++) {
        const u = i / (wx - 1) * nx - 0.5, bi = Math.floor(u), kx = basis(u - bi);
        const x = surface.lx * i / (wx - 1), y = surface.ly * j / (wy - 1);
        const at = 16 * (j * wx + i);
        let total = 0;
        for (let b = 0; b < 4; b++) {
          const cj = clamp(bj + b - 1, 0, ny - 1);
          for (let a = 0; a < 4; a++) {
            const ci = clamp(bi + a - 1, 0, nx - 1);
            const parted = surface.faults.some(f => Math.abs(surface.alongOf(f, x, y)) <= 1
              && surface.sideOf(f, x, y) * surface.sideOf(f, (ci + 0.5) * dx, (cj + 0.5) * dy) < 0);
            const w = parted ? 0 : kx[a] * ky[b];
            cells[at + 4 * b + a] = cj * nx + ci;
            weights[at + 4 * b + a] = w;
            total += w;
          }
        }
        if (total > 1e-4) for (let k = at; k < at + 16; k++) weights[k] /= total;
      }
    }
    return (source, offset, out) => {
      for (let n = 0; n < out.length; n++) {
        let sum = 0;
        for (let k = 16 * n, end = k + 16; k < end; k++) sum += weights[k] * source[4 * cells[k] + offset];
        out[n] = sum;
      }
      return out;
    };
  };

  const TINT = [[0, [0.948, 0.866, 0.846]], [0.3, [0.895, 0.755, 0.785]], [0.66, [0.778, 0.612, 0.72]], [1, [0.598, 0.466, 0.632]]];
  const tintAt = t => {
    let i = 1;
    while (i < TINT.length - 1 && t > TINT[i][0]) i++;
    const [a, p] = TINT[i - 1], [b, q] = TINT[i];
    const k = clamp((t - a) / (b - a), 0, 1);
    return [lerp(p[0], q[0], k), lerp(p[1], q[1], k), lerp(p[2], q[2], k)];
  };

  const makeFlat = canvas => {
    const ctx = canvas.getContext('2d');
    const doc = canvas.ownerDocument;
    const layer = (w, h) => {
      if (!doc || !doc.createElement) return null;
      const c = doc.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    };
    let surface = null;
    let geometry = null;
    let tint = null;
    let base = null;
    let gas = null;
    let fine = null;
    let smoothed = null;
    const WX = 161, WY = 97;
    const column = new Float32Array(WX * WY), trail = new Float32Array(WX * WY), press = new Float32Array(WX * WY);

    const rgba = (colour, alpha) => 'rgba(' + colour.map(v => Math.round(v * 255)).join(',') + ',' + alpha + ')';
    const ink = a => rgba(hex(INK), a);

    const strokeLevel = (values, nx, ny, level, at, style, width, c, skip) => {
      c.beginPath();
      march(values, nx, ny, level, (x0, y0, x1, y1) => {
        if (skip && skip((x0 + x1) / 2 / (nx - 1), (y0 + y1) / 2 / (ny - 1))) return;
        c.moveTo(at.x(x0 / (nx - 1)), at.y(y0 / (ny - 1)));
        c.lineTo(at.x(x1 / (nx - 1)), at.y(y1 / (ny - 1)));
      });
      c.strokeStyle = style;
      c.lineWidth = width;
      c.stroke();
    };

    // Tint by depth with hill light, one pixel for each sample.
    const makeTint = () => {
      const w = 401, h = 241;
      const image = layer(w, h);
      if (!image) return null;
      const c = image.getContext('2d');
      const data = c.createImageData(w, h);
      const range = Math.max(surface.maxDepth - surface.minDepth, 90);
      const reach = 3 * surface.lx / (w - 1);
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
          const x = surface.lx * i / (w - 1), y = surface.ly * (h - 1 - j) / (h - 1);
          const side = surface.faults.map(f => (surface.sideOf(f, x, y) >= 0 ? 1 : -1));
          const depth = surface.depthAt(x, y, side);
          const gx = (surface.depthAt(x + reach, y, side) - surface.depthAt(x - reach, y, side)) / (2 * reach) * surface.stretch * 1.3;
          const gy = (surface.depthAt(x, y + reach, side) - surface.depthAt(x, y - reach, side)) / (2 * reach) * surface.stretch * 1.3;
          const lit = (gx * LIGHT[0] + gy * LIGHT[1] + LIGHT[2]) / Math.hypot(gx, gy, 1) - LIGHT[2];
          const col = tintAt(clamp((depth - surface.minDepth) / range, 0, 1));
          const shade = 1 + lit * 0.5;
          data.data.set([col[0] * shade * 255, col[1] * shade * 255, col[2] * shade * (lit < 0 ? 1 - lit * 0.1 : 1) * 255, 255], 4 * (j * w + i));
        }
      }
      c.putImageData(data, 0, 0);
      return image;
    };

    // Everything that stays the same between frames.
    const paintBase = (c, m) => {
      const { camera } = m;
      const { lx, ly } = surface;
      const screen = (x, y) => camera.toScreen([surface.X(x), surface.Y(y), 0]);
      const [left, bottom] = screen(0, 0), [right, top] = screen(lx, ly);
      const at = { x: u => lerp(left, right, u), y: v => lerp(bottom, top, v) };
      const step = surface.maxDepth - surface.minDepth > 220 ? 20 : 10;

      const around = geometry.around;
      const [ax, ay] = screen(around.x0, around.y0), [bx, by] = screen(around.x1, around.y1);
      const wide = { x: u => lerp(ax, bx, u), y: v => lerp(ay, by, v) };
      let lo = Infinity, hi = -Infinity;
      for (const d of around.values) { if (d < lo) lo = d; if (d > hi) hi = d; }
      for (let level = Math.ceil(lo / step) * step; level < hi; level += step) {
        const major = level % (step * 5) === 0;
        strokeLevel(around.values, around.nx, around.ny, level, wide, ink(major ? 0.26 : 0.13), major ? 1 : 0.7, c);
      }
      // The paper lines end softly before the edge of the canvas.
      if (c.createLinearGradient) {
        c.save();
        c.globalCompositeOperation = 'destination-out';
        const W = camera.width, H = camera.height, m2 = 0.14 * Math.min(W, H);
        for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [[0, 0, m2, 0, 0, 0, m2, H], [W, 0, W - m2, 0, W - m2, 0, m2, H], [0, 0, 0, m2, 0, 0, W, m2], [0, H, 0, H - m2, 0, H - m2, W, m2]]) {
          const g = c.createLinearGradient(x0, y0, x1, y1);
          g.addColorStop(0, 'rgba(0,0,0,1)');
          g.addColorStop(1, 'rgba(0,0,0,0)');
          c.fillStyle = g;
          c.fillRect(rx, ry, rw, rh);
        }
        c.restore();
      }

      c.save();
      c.shadowColor = 'rgba(42,41,71,0.3)';
      c.shadowBlur = 18;
      c.shadowOffsetX = 5;
      c.shadowOffsetY = 6;
      c.fillStyle = '#d9c1cd';
      c.fillRect(left, top, right - left, bottom - top);
      c.restore();
      if (tint) {
        c.imageSmoothingEnabled = true;
        c.drawImage(tint, 0.5, 0.5, tint.width - 1, tint.height - 1, left, top, right - left, bottom - top);
      }
      const values = geometry.top.values;
      for (let level = Math.ceil(surface.minDepth / step) * step; level < surface.maxDepth; level += step) {
        const major = level % (step * 5) === 0;
        strokeLevel(values, geometry.top.nx, geometry.top.ny, level, at, rgba([0.38, 0.22, 0.38], major ? 0.5 : 0.28), major ? 1.1 : 0.7, c);
      }
      c.strokeStyle = ink(0.6);
      c.lineWidth = 1;
      c.strokeRect(left, top, right - left, bottom - top);
      if (geometry.licence) {
        const [x0, y0, x1, y1] = geometry.licence;
        const [a, b] = screen(x0, y0), [d, e] = screen(x1, y1);
        c.save();
        c.setLineDash([7, 5]);
        c.strokeStyle = 'rgba(255,255,255,0.55)';
        c.lineWidth = 3.2;
        c.strokeRect(a, e, d - a, b - e);
        c.strokeStyle = ink(0.95);
        c.lineWidth = 1.6;
        c.strokeRect(a, e, d - a, b - e);
        c.restore();
      }
    };

    return {
      kind: 'canvas',
      setGeometry(s, g) {
        surface = s;
        geometry = g;
        tint = makeTint();
        base = null;
        smoothed = smoother(s, g, WX, WY);
      },
      resize() { base = null; },
      upload() {},
      draw(m) {
        const { camera, ratio, state } = m;
        const { lx, ly } = surface;
        const screen = (x, y) => camera.toScreen([surface.X(x), surface.Y(y), 0]);
        const [left, bottom] = screen(0, 0), [right, top] = screen(lx, ly);
        const at = { x: u => lerp(left, right, u), y: v => lerp(bottom, top, v) };
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (!base) {
          base = layer(canvas.width, canvas.height);
          if (base) {
            const c = base.getContext('2d');
            c.setTransform(ratio, 0, 0, ratio, 0, 0);
            paintBase(c, m);
          }
        }
        if (base) ctx.drawImage(base, 0, 0);
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        if (!base) paintBase(ctx, m);
        ctx.lineCap = 'round';

        // CO2 and its trail.
        smoothed(state, 0, column);
        smoothed(state, 1, trail);
        if (!gas) gas = layer(WX, WY);
        if (gas) {
          const c = gas.getContext('2d');
          if (!fine) fine = c.createImageData(WX, WY);
          const data = fine.data;
          for (let j = 0; j < WY; j++) {
            for (let i = 0; i < WX; i++) {
              const k = j * WX + i, o = 4 * ((WY - 1 - j) * WX + i);
              const h = column[k];
              if (h > 0.15) {
                const thick = 1 - Math.exp(-h / 15);
                const t = smooth((thick - 0.03) / 0.42), d = smooth((thick - 0.45) / 0.5);
                data[o] = 255 * lerp(lerp(0.2, 0.06, t), 0.04, d);
                data[o + 1] = 255 * lerp(lerp(0.51, 0.375, t), 0.235, d);
                data[o + 2] = 255 * lerp(lerp(0.63, 0.49, t), 0.335, d);
                data[o + 3] = 255 * smooth((h - 0.15) / 0.3) * lerp(0.68, 0.94, smooth(thick / 0.7));
              } else {
                data[o] = 128;
                data[o + 1] = 178;
                data[o + 2] = 199;
                data[o + 3] = 178 * smooth((trail[k] - 0.2) / 2.8);
              }
            }
          }
          c.putImageData(fine, 0, 0);
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(gas, 0.5, 0.5, WX - 1, WY - 1, left, top, right - left, bottom - top);
        }
        // The stipple of the trapped trail.
        ctx.fillStyle = 'rgba(48,115,146,0.8)';
        for (let j = 0; j < WY; j++) {
          for (let i = j % 2; i < WX; i += 2) {
            const k = j * WX + i;
            if (trail[k] > 0.8 && column[k] < 0.3) ctx.fillRect(at.x(i / (WX - 1)) - 0.9, at.y(j / (WY - 1)) - 0.9, 1.8, 1.8);
          }
        }
        strokeLevel(column, WX, WY, 0.3, at, rgba([0.025, 0.2, 0.28], 0.95), 1.3, ctx);

        // Lines of equal pressure.
        if (m.pressure > 0) {
          smoothed(state, 2, press);
          let most = 0;
          for (const v of press) if (v > most) most = v;
          // The jump in pressure across a fault is not a line of equal pressure.
          const onFault = (u, v) => surface.faults.some(f => Math.abs(surface.alongOf(f, u * surface.lx, v * surface.ly)) <= 1
            && Math.abs(surface.sideOf(f, u * surface.lx, v * surface.ly)) < surface.lx / (WX - 1));
          for (let level = 5; level < most; level += 5) {
            const t = smooth((level / (geometry.wellLimitBar || 60) - 0.35) / (warnSteps(geometry)[2] - 0.35));
            const colour = [lerp(0.753, 0.749, t), lerp(0.478, 0.227, t), lerp(0.11, 0.169, t)];
            strokeLevel(press, WX, WY, level, at, rgba(colour, 0.95 * m.pressure), 1.2, ctx, onFault);
          }
        }

        surface.faults.forEach((f, i) => {
          const [a, b] = screen(f.x0, f.y0), [d, e] = screen(f.x1, f.y1);
          const hit = m.loss && m.loss.kind !== 'none' && m.loss.fault === i;
          const amber = warnSteps(geometry)[0];
          const near = smooth(((m.ratios[i] || 0) - amber) / (1 - amber));
          ctx.save();
          ctx.beginPath();
          ctx.rect(left, top, right - left, bottom - top);
          ctx.clip();
          ctx.beginPath();
          ctx.moveTo(a, b);
          ctx.lineTo(d, e);
          if (hit) {
            ctx.strokeStyle = m.loss.kind === 'leak' ? 'rgba(15,90,112,0.55)' : 'rgba(191,58,43,0.4)';
            ctx.lineWidth = 9;
            ctx.stroke();
          }
          ctx.strokeStyle = near > 0.5 ? '#bf3a2b' : near > 0 ? '#c07a1c' : INK;
          ctx.lineWidth = 2;
          ctx.stroke();
          // Ticks on the side that dropped.
          const len = Math.hypot(d - a, e - b) || 1;
          const px = (e - b) / len, py = -(d - a) / len;
          const flip = -f.down;
          ctx.beginPath();
          for (let s = 16; s < len; s += 30) {
            const x = a + (d - a) * s / len, y = b + (e - b) * s / len;
            ctx.moveTo(x, y);
            ctx.lineTo(x + px * flip * 6, y + py * flip * 6);
          }
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.restore();
        });

        for (const w of geometry.oldWells || []) {
          const [x, y] = screen(w.x, w.y);
          ctx.beginPath();
          ctx.arc(x, y, 6.5, 0, 2 * Math.PI);
          ctx.fillStyle = 'rgba(248,242,240,0.85)';
          ctx.fill();
          ctx.moveTo(x - 6.5, y - 6.5);
          ctx.lineTo(x + 6.5, y + 6.5);
          ctx.moveTo(x + 6.5, y - 6.5);
          ctx.lineTo(x - 6.5, y + 6.5);
          ctx.strokeStyle = ink(0.9);
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }

        // The ring of a surveyor: the place where the player must tap.
        if (m.target.on) {
          const [x, y] = screen(m.target.x, m.target.y);
          ctx.beginPath();
          ctx.arc(x, y, 13, 0, 2 * Math.PI);
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            ctx.moveTo(x + 13 * dx, y + 13 * dy);
            ctx.lineTo(x + 20 * dx, y + 20 * dy);
          }
          ctx.moveTo(x + 2, y);
          ctx.arc(x, y, 2, 0, 2 * Math.PI);
          for (const [colour, width] of [['rgba(255,252,245,0.9)', 5.6], [INK, 2.2]]) {
            ctx.strokeStyle = colour;
            ctx.lineWidth = width;
            ctx.stroke();
          }
        }

        for (let i = 0; i < m.wellCount; i++) {
          const w = m.wells[i];
          const [x, y] = screen(w.x, w.y);
          if (w.chosen) {
            ctx.beginPath();
            ctx.arc(x, y, 11, 0, 2 * Math.PI);
            for (const [colour, width] of [['rgba(255,255,255,0.9)', 5], ['#0f5a70', 2]]) {
              ctx.strokeStyle = colour;
              ctx.lineWidth = width;
              ctx.stroke();
            }
          }
          ctx.beginPath();
          ctx.arc(x, y, 6, 0, 2 * Math.PI);
          ctx.fillStyle = w.kind === 'water' ? '#c3d3e4' : '#f7f8fa';
          ctx.fill();
          ctx.strokeStyle = INK;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(x, y, 2, 0, 2 * Math.PI);
          ctx.fillStyle = w.rate > 0 ? '#0f5a70' : INK;
          ctx.fill();
        }

        // The numbers on the lines of equal pressure.
        ctx.font = '700 11.5px system-ui, "Segoe UI", Roboto, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let i = 0; i < m.labelCount; i++) {
          const l = m.labels[i];
          ctx.save();
          ctx.translate(l.left, l.top);
          ctx.rotate(-Math.atan2(l.sin, l.cos));
          ctx.strokeStyle = 'rgba(252,245,235,0.95)';
          ctx.lineWidth = 3.4;
          ctx.strokeText(String(l.level), 0, 0.5);
          ctx.fillStyle = '#8a5512';
          ctx.fillText(String(l.level), 0, 0.5);
          ctx.restore();
        }
      },
      destroy() { tint = base = gas = fine = smoothed = null; }
    };
  };

  return {
    create,
    prepare,
    buffersOf,
    internals: Object.freeze({ CAMERAS, LAYERS, makeSurface, makeCamera, projectPoint, pickPoint, renderScale, floorMesh, faceMeshes, mergeWells, leakPlaces, makeLabels })
  };
});
