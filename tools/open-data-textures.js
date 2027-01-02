#!/usr/bin/env node
// open-data-textures.js — makes the six rock textures of open-data.html again.
//   node tools/open-data-textures.js
// It draws each texture on a canvas in headless Chrome and writes assets/open-data/rock-<name>.webp.
// Each picture is 768 x 96 pixels (384 x 48 CSS pixels) and has no seam. The random numbers have fixed seeds.
// The tool needs Node 22 or later and Chrome. Set CHROME_PATH to use another Chrome.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const out = path.resolve(__dirname, '../assets/open-data');
const chrome = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

// The page runs this function. It uses no value from this file.
function draw() {
  const W = 768;
  const H = 96;
  const rng = seed => () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // Value noise that repeats after W and after H.
  const noise = (seed, nx, ny) => {
    const r = rng(seed);
    const g = Float32Array.from({ length: nx * ny }, () => r());
    const at = (i, j) => g[((j % ny) + ny) % ny * nx + ((i % nx) + nx) % nx];
    const s = t => t * t * (3 - 2 * t);
    return (x, y) => {
      const u = x / W * nx;
      const v = y / H * ny;
      const i = Math.floor(u);
      const j = Math.floor(v);
      const a = s(u - i);
      const b = s(v - j);
      return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
    };
  };
  const fbm = (seed, nx, ny, octaves = 3) => {
    const layers = Array.from({ length: octaves }, (_, k) => noise(seed + k * 17, nx << k, ny << k));
    return (x, y) => {
      let sum = 0;
      let total = 0;
      layers.forEach((layer, k) => { const w = 1 / (1 << k); sum += (layer(x, y) - 0.5) * w; total += w; });
      return sum / total * 2;
    };
  };
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const clamp = v => Math.max(0, Math.min(1, v));
  const mod = (v, m) => ((v % m) + m) % m;
  const pixels = (shade) => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(W, H);
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const c = shade(x, y);
        const k = (y * W + x) * 4;
        image.data[k] = c[0];
        image.data[k + 1] = c[1];
        image.data[k + 2] = c[2];
        image.data[k + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    return { canvas, ctx };
  };
  // Draws a shape on all sides of the tile, so that the tile has no seam.
  const wrap = (ctx, paint) => [-W, 0, W].forEach(dx => [-H, 0, H].forEach(dy => { ctx.save(); ctx.translate(dx, dy); paint(); ctx.restore(); }));
  const grain = (seed, amount) => {
    const r = rng(seed);
    const g = Float32Array.from({ length: W * H }, () => r() - 0.5);
    const soft = noise(seed + 1, 384, 48);
    return (x, y) => (g[y * W + x] * 0.55 + (soft(x, y) - 0.5) * 0.9) * amount;
  };
  const add = (c, v) => [c[0] + v, c[1] + v, c[2] + v];

  // ---- grid: buff sandstone with cross-beds and the fine lines of model cells
  const grid = () => {
    const g = grain(11, 26);
    const tone = fbm(21, 6, 2, 3);
    const wobble = fbm(31, 8, 2, 2);
    const fine = fbm(41, 96, 24, 2);
    const sets = 3;
    const thick = H / sets;
    const dirs = [1, -1, 1];
    const { canvas, ctx } = pixels((x, y) => {
      const v0 = y + wobble(x, y) * 5 + 9;
      const set = mod(Math.floor(v0 / thick), sets);
      const v = mod(v0, thick) / thick;
      // Foresets: steep at the top of a set and flat at its bottom.
      const lean = dirs[set] * Math.pow(1 - v, 1.7) * 46;
      const phase = (x + lean + wobble(x + 100, y) * 5 + set * 13) / 19.2;
      const wave = Math.sin(phase * Math.PI * 2);
      const dark = Math.pow(clamp(wave), 2.6);
      const light = Math.pow(clamp(-wave), 2);
      const band = noise(51 + set, 40, 1)(mod(Math.floor(phase), 40) * 19.2 + 2, 0);
      let c = [216, 185, 140];
      c = mix(c, tone(x, y) > 0 ? [233, 207, 165] : [193, 154, 106], Math.min(1, Math.abs(tone(x, y)) * 1.5));
      c = mix(c, [164, 120, 78], dark * (0.25 + band * 0.6));
      c = mix(c, [240, 220, 184], light * 0.5);
      // The surface between two sets.
      if (v < 0.07) c = mix(c, [150, 110, 72], 0.6);
      else if (v < 0.13) c = mix(c, [242, 222, 188], 0.5);
      return add(c, g(x, y) + fine(x, y) * 9);
    });
    const r = rng(61);
    for (let i = 0; i < 900; i += 1) {
      const x = r() * W;
      const y = r() * H;
      const size = 0.6 + r() * 1.1;
      ctx.fillStyle = r() < 0.55 ? 'rgba(112,78,50,.42)' : 'rgba(255,244,218,.55)';
      wrap(ctx, () => { ctx.beginPath(); ctx.arc(x, y, size, 0, 7); ctx.fill(); });
    }
    // Fine cell lines: the pillars lean a little, the layers dip a little.
    const line = (path) => {
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(255,246,224,.5)';
      wrap(ctx, () => { ctx.save(); ctx.translate(1.4, 1.2); ctx.stroke(path); ctx.restore(); });
      ctx.strokeStyle = 'rgba(74,50,30,.66)';
      wrap(ctx, () => ctx.stroke(path));
    };
    const pillars = new Path2D();
    for (let k = 0; k < 16; k += 1) {
      const x = k * 48 + 20;
      pillars.moveTo(x - 7, -4);
      pillars.lineTo(x + 7, H + 4);
    }
    line(pillars);
    [30, 62].forEach((base, n) => {
      const layer = new Path2D();
      for (let x = 0; x <= W; x += 8) {
        const y = base + Math.sin((x / W) * Math.PI * 2 * 2 + n * 2) * 3.2;
        if (x) layer.lineTo(x, y); else layer.moveTo(x, y);
      }
      line(layer);
    });
    return canvas;
  };

  // ---- maps: pale chalk with fine depth contours, as on a structure map
  const maps = () => {
    const g = grain(16, 9);
    const tone = fbm(26, 10, 3, 3);
    // A smooth surface without a seam. Its lines of equal height are the contours.
    const surface = fbm(36, 7, 2, 2);
    const level = (x, y) => surface(x, y) * 7;
    const { canvas } = pixels((x, y) => {
      let c = [236, 237, 230];
      const t = tone(x, y);
      c = mix(c, t > 0 ? [244, 245, 240] : [222, 224, 218], Math.min(1, Math.abs(t) * 1.5));
      c = add(c, g(x, y));
      // The distance to the nearest contour, in pixels.
      const v = level(x, y);
      const slope = Math.hypot(level(x + 1, y) - level(x - 1, y), level(x, y + 1) - level(x, y - 1)) / 2;
      const near = Math.round(v);
      const away = Math.abs(v - near) / Math.max(slope, 0.004);
      // Each fourth line is an index contour, a little wider.
      const main = near % 4 === 0;
      return mix(c, [124, 112, 100], clamp((main ? 1.9 : 1.15) - away + 0.5) * (main ? 0.9 : 0.72));
    });
    return canvas;
  };

  // ---- wells: slate-grey shale with a thin pale log curve along the core
  const wells = () => {
    const g = grain(12, 18);
    const flake = fbm(22, 24, 48, 3);
    const beds = fbm(32, 4, 12, 3);
    const warp = fbm(42, 6, 3, 2);
    const { canvas, ctx } = pixels((x, y) => {
      const yy = y + warp(x, y) * 4;
      let c = [94, 108, 116];
      const b = beds(x, yy);
      c = mix(c, b > 0 ? [124, 139, 146] : [66, 79, 88], Math.min(1, Math.abs(b) * 1.8));
      c = add(c, flake(x, yy) * 20);
      return add(c, g(x, y));
    });
    const r = rng(62);
    // Fissile partings: thin flat cracks, dark with a light lip.
    for (let i = 0; i < 170; i += 1) {
      const x = r() * W;
      const y = r() * H;
      const length = 12 + r() * 74;
      const tilt = (r() - 0.5) * 2.4;
      wrap(ctx, () => {
        ctx.lineWidth = 1 + r() * 0.3;
        ctx.strokeStyle = 'rgba(30,40,48,.42)';
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + length, y + tilt); ctx.stroke();
        ctx.strokeStyle = 'rgba(176,192,198,.3)';
        ctx.beginPath(); ctx.moveTo(x + 2, y + 1.6); ctx.lineTo(x + length - 2, y + tilt + 1.6); ctx.stroke();
      });
    }
    for (let i = 0; i < 420; i += 1) {
      const x = r() * W;
      const y = r() * H;
      ctx.fillStyle = 'rgba(205,215,218,' + (0.18 + r() * 0.34) + ')';
      wrap(ctx, () => ctx.fillRect(x, y, 1 + r() * 2.4, 1));
    }
    // The log curve, as on a plot of a gamma-ray tool.
    const low = fbm(72, 9, 1, 2);
    const spike = fbm(73, 48, 1, 2);
    const curve = new Path2D();
    for (let x = 0; x <= W; x += 3) {
      const y = 49 + low(x % W, 0) * 17 + spike(x % W, 0) * 8;
      if (x) curve.lineTo(x, y); else curve.moveTo(x, y);
    }
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(24,34,42,.55)';
    ctx.lineWidth = 3.4;
    ctx.save(); ctx.translate(0, 1.8); ctx.stroke(curve); ctx.restore();
    ctx.strokeStyle = 'rgba(231,238,234,.95)';
    ctx.lineWidth = 2.5;
    ctx.stroke(curve);
    return canvas;
  };

  // ---- seismic: blue-grey laminated siltstone, gentle reflectors with one small offset
  const seismic = () => {
    const g = grain(13, 20);
    const tone = fbm(23, 8, 4, 3);
    // The beds: [thickness, tone]. The sum of the thickness values is the height of the tile.
    const beds = [[9, 0], [6, -1], [5, 1], [11, 0], [4, -1], [7, 1], [10, 0], [5, -0.6], [8, 0.7], [6, -1], [9, 0.3], [5, 1], [11, -0.3]];
    const total = beds.reduce((sum, bed) => sum + bed[0], 0);
    const faultX = y => 452 + (y - H / 2) * 0.55;
    const shift = (x, y) => Math.sin((x / W) * Math.PI * 4 + 0.6) * 4.2 + Math.sin((x / W) * Math.PI * 10) * 1.1
      + (x > faultX(y) ? 8 : 0) - 8 * x / W;
    const rough = fbm(33, 96, 12, 3);
    const at = (x, y) => {
      let v = mod(y + shift(x, y) + rough(x, y) * 1.9, H) / H * total;
      for (const [size, level] of beds) {
        if (v < size) return { level, v, size };
        v -= size;
      }
      return { level: 0, v: 0, size: 1 };
    };
    const { canvas, ctx } = pixels((x, y) => {
      const bed = at(x, y);
      let c = [141, 163, 173];
      if (bed.level > 0) c = mix(c, [190, 206, 212], bed.level * 0.85);
      else if (bed.level < 0) c = mix(c, [92, 115, 131], -bed.level * 0.85);
      // A thin dark reflector at the base of each dark bed, with a pale line below it.
      if (bed.level < 0 && bed.v > bed.size - 1.7) c = mix(c, [58, 80, 98], 0.7);
      if (bed.level > 0 && bed.v < 1.4) c = mix(c, [222, 232, 235], 0.7);
      c = add(c, tone(x, y) * 16);
      return add(c, g(x, y) * 1.15);
    });
    const r = rng(63);
    for (let i = 0; i < 500; i += 1) {
      const x = r() * W;
      const y = r() * H;
      ctx.fillStyle = r() < 0.5 ? 'rgba(48,68,84,.3)' : 'rgba(232,240,242,.35)';
      wrap(ctx, () => ctx.fillRect(x, y, 2 + r() * 3, 1));
    }
    const fault = new Path2D();
    fault.moveTo(faultX(-6), -6);
    fault.lineTo(faultX(H * 0.34) + 1, H * 0.34);
    fault.lineTo(faultX(H * 0.7) - 1.5, H * 0.7);
    fault.lineTo(faultX(H + 6), H + 6);
    ctx.strokeStyle = 'rgba(224,233,236,.6)';
    ctx.lineWidth = 1.4;
    wrap(ctx, () => { ctx.save(); ctx.translate(2.2, 0); ctx.stroke(fault); ctx.restore(); });
    ctx.strokeStyle = 'rgba(33,50,66,.8)';
    ctx.lineWidth = 2;
    wrap(ctx, () => ctx.stroke(fault));
    return canvas;
  };

  // Points that are not too near each other. The distance counts across the edges of the tile.
  const spread = (seed, count, sizeOf, gap) => {
    const r = rng(seed);
    const list = [];
    for (let i = 0; i < count * 60 && list.length < count; i += 1) {
      const x = r() * W;
      const y = r() * H;
      const size = sizeOf(r(), list.length);
      const free = list.every(other => {
        const dx = Math.min(Math.abs(other.x - x), W - Math.abs(other.x - x));
        const dy = Math.min(Math.abs(other.y - y), H - Math.abs(other.y - y));
        return Math.hypot(dx, dy) > other.size + size + gap;
      });
      if (free) list.push({ x, y, size, turn: r() * Math.PI, squash: 0.62 + r() * 0.34, pick: r(), seed: r() * 1e9 });
    }
    return list;
  };

  // ---- injection: dusty red-brown Bunter sandstone, fine faint beds and small round pores
  const injection = () => {
    const g = grain(14, 22);
    const tone = fbm(24, 10, 3, 3);
    const wave = fbm(34, 6, 2, 2);
    const beds = noise(44, 1, 26);
    const { canvas, ctx } = pixels((x, y) => {
      let c = [174, 129, 114];
      const t = tone(x, y);
      c = mix(c, t > 0 ? [188, 146, 129] : [156, 112, 99], Math.min(1, Math.abs(t) * 1.4));
      // Thin beds that are almost flat.
      const bed = beds(0, mod(y + wave(x, y) * 4, H)) - 0.5;
      c = mix(c, bed > 0 ? [205, 171, 151] : [136, 94, 84], Math.min(0.65, Math.abs(bed) * 1.3));
      return add(c, g(x, y));
    });
    const r = rng(64);
    for (let i = 0; i < 1300; i += 1) {
      const x = r() * W;
      const y = r() * H;
      const size = 0.7 + r() * 1.3;
      ctx.fillStyle = r() < 0.55 ? 'rgba(228,204,186,.5)' : 'rgba(104,66,56,.4)';
      wrap(ctx, () => { ctx.beginPath(); ctx.arc(x, y, size, 0, 7); ctx.fill(); });
    }
    spread(74, 150, n => (n > 0.9 ? 4.8 + (n - 0.9) * 20 : 2 + n * 2.5), 3.5).forEach(pore => {
      const { x, y, size } = pore;
      wrap(ctx, () => {
        const fill = ctx.createLinearGradient(x, y - size, x, y + size);
        fill.addColorStop(0, 'rgba(72,40,34,.95)');
        fill.addColorStop(1, 'rgba(112,72,60,.9)');
        ctx.fillStyle = fill;
        ctx.beginPath(); ctx.ellipse(x, y, size, size * (0.9 + pore.squash * 0.1), 0, 0, 7); ctx.fill();
        // Light from above falls on the lower wall of a pore.
        ctx.strokeStyle = 'rgba(238,214,198,.85)';
        ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.arc(x, y, size + 0.4, 0.35, Math.PI - 0.35); ctx.stroke();
      });
    });
    return canvas;
  };

  // ---- lab: pale conglomerate with round plum and grey grains
  const lab = () => {
    const g = grain(15, 26);
    const tone = fbm(25, 12, 3, 3);
    const { canvas, ctx } = pixels((x, y) => add(add([205, 198, 191], tone(x, y) * 14), g(x, y)));
    const r = rng(65);
    for (let i = 0; i < 1700; i += 1) {
      const x = r() * W;
      const y = r() * H;
      const size = 0.7 + r() * 1.6;
      ctx.fillStyle = ['rgba(122,100,112,.55)', 'rgba(116,120,124,.5)', 'rgba(246,242,234,.8)', 'rgba(160,140,122,.5)'][Math.floor(r() * 4)];
      wrap(ctx, () => { ctx.beginPath(); ctx.arc(x, y, size, 0, 7); ctx.fill(); });
    }
    const colours = [[140, 111, 128], [140, 111, 128], [112, 86, 106], [139, 144, 150], [112, 118, 125], [171, 164, 156], [164, 136, 143]];
    const stones = spread(75, 96, (n, placed) => (placed < 20 ? 11 + n * 9 : 4 + n * 5.5), 2.2);
    stones.forEach(stone => {
      const base = colours[Math.floor(stone.pick * colours.length)];
      const own = rng(Math.floor(stone.seed));
      const corners = Array.from({ length: 9 }, (_, k) => {
        const angle = k / 9 * Math.PI * 2;
        const reach = stone.size * (0.86 + own() * 0.26);
        const u = Math.cos(angle) * reach * 1.1;
        const v = Math.sin(angle) * reach * stone.squash;
        const turn = (stone.turn - Math.PI / 2) * 0.5;
        return [stone.x + u * Math.cos(turn) - v * Math.sin(turn), stone.y + u * Math.sin(turn) + v * Math.cos(turn)];
      });
      const shape = new Path2D();
      for (let k = 0; k < 9; k += 1) {
        const a = corners[k];
        const b = corners[(k + 1) % 9];
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (!k) { const z = corners[8]; shape.moveTo((z[0] + a[0]) / 2, (z[1] + a[1]) / 2); }
        shape.quadraticCurveTo(a[0], a[1], mid[0], mid[1]);
      }
      shape.closePath();
      wrap(ctx, () => {
        ctx.save();
        ctx.translate(0.6, 1.8);
        ctx.fillStyle = 'rgba(70,56,58,.4)';
        ctx.fill(shape);
        ctx.restore();
        const fill = ctx.createLinearGradient(stone.x, stone.y - stone.size, stone.x, stone.y + stone.size);
        fill.addColorStop(0, 'rgb(' + mix(base, [255, 252, 246], 0.36).join(',') + ')');
        fill.addColorStop(0.5, 'rgb(' + base.join(',') + ')');
        fill.addColorStop(1, 'rgb(' + mix(base, [40, 30, 40], 0.2).join(',') + ')');
        ctx.fillStyle = fill;
        ctx.fill(shape);
        ctx.save();
        ctx.clip(shape);
        for (let k = 0; k < stone.size * 2.2; k += 1) {
          ctx.fillStyle = own() < 0.5 ? 'rgba(255,248,240,.3)' : 'rgba(46,34,46,.26)';
          ctx.fillRect(stone.x + (own() - 0.5) * stone.size * 2, stone.y + (own() - 0.5) * stone.size * 1.6, 1.5, 1.5);
        }
        ctx.restore();
      });
    });
    return canvas;
  };

  // Each picture as a WebP address, with its mean colour for a check by eye.
  const list = { grid, maps, wells, seismic, injection, lab };
  return Object.fromEntries(Object.entries(list).map(([name, make]) => {
    const canvas = make();
    const data = canvas.getContext('2d').getImageData(0, 0, W, H).data;
    const sum = [0, 0, 0];
    for (let k = 0; k < data.length; k += 4) sum.forEach((value, i) => { sum[i] += data[k + i]; });
    const mean = '#' + sum.map(value => Math.round(value / (W * H)).toString(16).padStart(2, '0')).join('');
    return [name, { mean, url: canvas.toDataURL('image/webp', 0.72) }];
  }));
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Runs one expression on a blank page of a new headless Chrome, then closes that Chrome.
const inChrome = async expression => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rock-'));
  const child = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--force-color-profile=srgb', 'about:blank'], { stdio: 'ignore' });
  const gone = new Promise(resolve => child.on('exit', resolve));
  try {
    // With port 0, Chrome writes the port that it took into this file.
    const portFile = path.join(profile, 'DevToolsActivePort');
    let page;
    for (let i = 0; i < 100 && !page; i += 1) {
      await sleep(150);
      try {
        const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
        page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(item => item.type === 'page');
      } catch (error) { /* Chrome is not ready. */ }
    }
    if (!page) throw new Error('Chrome did not start.');
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    const answer = id => new Promise(resolve => { socket.onmessage = message => { const data = JSON.parse(message.data); if (data.id === id) resolve(data); }; });
    const first = answer(1);
    socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
    const { result } = await first;
    socket.send(JSON.stringify({ id: 2, method: 'Browser.close' }));
    await Promise.race([gone, sleep(3000)]);
    socket.close();
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  } finally {
    if (child.exitCode === null) child.kill();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
};

(async () => {
  if (!fs.existsSync(chrome)) throw new Error(`Chrome not found at ${chrome}. Set CHROME_PATH.`);
  const pictures = await inChrome(`(${draw})()`);
  fs.mkdirSync(out, { recursive: true });
  let total = 0;
  for (const [name, { mean, url }] of Object.entries(pictures)) {
    const bytes = Buffer.from(url.split(',')[1], 'base64');
    total += bytes.length;
    fs.writeFileSync(path.join(out, `rock-${name}.webp`), bytes);
    console.log(`rock-${name}.webp  ${(bytes.length / 1024).toFixed(1)} KB  mean ${mean}`);
  }
  console.log(`total ${(total / 1024).toFixed(1)} KB`);
})().catch(error => { console.error(error.message); process.exitCode = 1; });
