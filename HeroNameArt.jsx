// The art of the flow through the name. The page loads with the letters as dry rock. The apostrophe lets the fluid in, and the front
// goes through the letters. At the end the normal text comes back, and its fine lines are the positions of the front in this run.
const HERO_NAME_SECONDS = 3.1;      // from the first drop to full letters
const HERO_NAME_WAIT_MS = 650;      // the loader fades first
const HERO_NAME_LIMIT_MS = 9000;    // a slow computer shows the finished name after this time
const HERO_NAME_TAIL = 0.34;        // the colour of the front fades in this part of the clock
const HERO_NAME_CELLS = 165;        // grid cells along the name, so a phone has the same small job
const HERO_NAME_FRONT = [92, 214, 184];
const HERO_NAME_LINE = 0.24;         // the strength of the lines in the finished name
const HERO_NAME_WORDS = ['Sa’eed', 'Telvari'];

const heroNameClock = seconds => {  // the rate rises in the first part of a second, then it is constant
  const ramp = 0.5, s = Math.max(0, seconds);
  return (s < ramp ? s * s / (2 * ramp) : s - ramp / 2) / (HERO_NAME_SECONDS - ramp / 2);
};
// The mix for a point at `g` clock parts after the front: [final colour, front colour].
const heroNameMix = g => {
  const wet = Math.max(0, Math.min(1, g / 0.012 + 0.5));
  return [wet, wet * 0.85 * Math.exp(-Math.max(0, g) / 0.075) * Math.min(1, Math.max(0, (HERO_NAME_TAIL - g) / 0.1))];
};
// Each glyph at its place in the page. The browser can move glyphs (kerning), so the place comes from the page and not from the canvas.
const heroNameGlyphs = title => {
  const box = title.getBoundingClientRect(), glyphs = [];
  title.querySelectorAll('.hero-name-ink').forEach((ink, word) => {
    const text = ink.firstChild, range = document.createRange();
    for (let i = 0; i < text.length; i++) {
      range.setStart(text, i); range.setEnd(text, i + 1);
      const r = range.getBoundingClientRect();
      glyphs.push({ char: text.data[i], word, x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height });
    }
  });
  return glyphs;
};
const heroNamePaint = (ctx, glyphs, scale, x0, y0, font, base, fill) => {
  ctx.setTransform(scale, 0, 0, scale, -x0 * scale, -y0 * scale);
  ctx.font = font;
  glyphs.forEach(g => { ctx.fillStyle = fill(g); ctx.fillText(g.char, g.x, g.y + base); });
};
const heroNameCanvas = (w, h) => { const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; return canvas; };

const heroNameSetup = title => {
  const style = getComputedStyle(title), size = parseFloat(style.fontSize);
  const font = `${style.fontWeight} ${size}px ${style.fontFamily}`;
  const glyphs = heroNameGlyphs(title);
  if (!glyphs.length || !glyphs[0].w) return null;
  const probe = heroNameCanvas(1, 1).getContext('2d');
  probe.font = font;
  const metrics = probe.measureText('d'), ascent = metrics.fontBoundingBoxAscent, descent = metrics.fontBoundingBoxDescent;
  if (!ascent) return null;
  // The box of a glyph is its ascent and descent, with the baseline between them.
  const base = (glyphs[0].h - ascent - descent) / 2 + ascent;
  const last = glyphs[glyphs.length - 1], line = glyphs[0].y + base;
  // The grid stops at the top and the foot of the tall letters, so the fluid cannot go around them.
  const area = { x: glyphs[0].x, y: line - 0.752 * size, w: last.x + last.w - glyphs[0].x, h: 0.768 * size };
  const nx = HERO_NAME_CELLS, cell = area.w / nx, ny = Math.round(area.h / cell);
  const over = 4, big = heroNameCanvas(nx * over, ny * over), ctx = big.getContext('2d', { willReadFrequently: true });
  heroNamePaint(ctx, glyphs, over / cell, area.x, area.y, font, base, () => '#fff');
  const px = ctx.getImageData(0, 0, big.width, big.height).data, cover = new Float32Array(nx * ny);
  for (let y = 0; y < big.height; y++) for (let x = 0; x < big.width; x++) cover[Math.floor(y / over) * nx + Math.floor(x / over)] += px[(y * big.width + x) * 4 + 3] / 255 / over / over;
  const mark = glyphs[2], wells = [];
  for (let c = 0; c < nx * ny; c++) {
    const x = area.x + (c % nx + 0.5) * cell, y = (Math.floor(c / nx) + 0.5) * cell;
    if (x > mark.x && x < mark.x + mark.w && y < 0.18 * size && cover[c] > 0.4) wells.push(c);
  }
  return wells.length ? { glyphs, size, font, base, area, nx, ny, cell, cover, wells } : null;
};

// The lines use a smoothed field, so they are few and long.
const heroNameCalm = (field, nx, ny) => {
  let a = field;
  for (let round = 0; round < 4; round++) {
    a = a.map((v, c) => {
      const x = c % nx;
      return (4 * v + a[x ? c - 1 : c] + a[x < nx - 1 ? c + 1 : c] + a[c >= nx ? c - nx : c] + a[c + nx < nx * ny ? c + nx : c]) / 8;
    });
  }
  return a;
};
// The picture has one value of the clock for each pixel of ink, so a frame is one short loop.
const heroNamePicture = (canvas, setup, { rock, arrival }, light) => {
  const { glyphs, size, font, base, area, nx, ny } = setup;
  const pad = size * 0.05, scale = Math.min(light ? 2 : 2.5, window.devicePixelRatio || 1);
  const box = { x: area.x - pad, y: area.y - pad, w: area.w + 2 * pad, h: area.h + 2 * pad };
  canvas.width = Math.round(box.w * scale); canvas.height = Math.round(box.h * scale);
  Object.assign(canvas.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${canvas.width / scale}px`, height: `${canvas.height / scale}px` });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const { width, height } = canvas;
  // The final colours: the same gradient as the text in the page.
  const inks = HERO_NAME_WORDS.map((_, word) => {
    const own = glyphs.filter(g => g.word === word), first = own[0], end = own[own.length - 1];
    const w = end.x + end.w - first.x, h = first.h, a = 165 * Math.PI / 180, dx = Math.sin(a), dy = -Math.cos(a);
    const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2, cx = first.x + w / 2, cy = first.y + h / 2;
    const ink = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
    [[0.12, '#f6f9fc'], [0.44, '#d5e4ef'], [0.72, '#b0c7da'], [1, '#d9e7f1']].forEach(([at, colour]) => ink.addColorStop(at, colour));
    return ink;
  });
  heroNamePaint(ctx, glyphs, scale, box.x, box.y, font, base, g => inks[g.word]);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const image = ctx.getImageData(0, 0, width, height), data = image.data;
  let count = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]) count++;
  const place = new Uint32Array(count), time = new Float32Array(count), dry = new Uint8Array(count * 3), wet = new Uint8Array(count * 3);
  const lines = ctx.createImageData(width, height), calm = heroNameCalm(arrival, nx, ny), parts = light ? 8 : 10;
  for (let y = 0, k = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    if (!data[i + 3]) continue;
    const gx = (x + 0.5 - pad * scale) / scale / area.w * nx, gy = (y + 0.5 - pad * scale) / scale / area.h * ny;
    const t = heroNameSample(arrival, nx, ny, gx, gy), sand = heroNameSample(rock, nx, ny, gx, gy);
    // One line at each equal part of the run. The width stays near one pixel where the front was slow or fast.
    const slope = Math.hypot(heroNameSample(calm, nx, ny, gx + 0.5, gy) - heroNameSample(calm, nx, ny, gx - 0.5, gy),
      heroNameSample(calm, nx, ny, gx, gy + 0.5) - heroNameSample(calm, nx, ny, gx, gy - 0.5)) * nx / area.w;
    const mean = heroNameSample(calm, nx, ny, gx, gy) * parts, away = Math.abs(mean - Math.round(mean)) / parts, line = slope < 0.05 ? Math.max(0, 1 - away / Math.max(1e-4, slope * 0.55)) : 0;
    place[k] = i; time[k] = t;
    for (let c = 0; c < 3; c++) {
      dry[k * 3 + c] = [150, 170, 191][c] + 30 * sand;
      wet[k * 3 + c] = data[i + c] + ([37, 67, 90][c] - data[i + c]) * HERO_NAME_LINE * line;
      lines.data[i + c] = [37, 67, 90][c];
    }
    lines.data[i + 3] = 255 * HERO_NAME_LINE * line;
    k++;
  }
  const draw = clock => {
    for (let k = 0, j = 0; k < count; k++, j += 3) {
      const i = place[k], g = clock - time[k];
      if (g < -0.007) { data[i] = dry[j]; data[i + 1] = dry[j + 1]; data[i + 2] = dry[j + 2]; continue; }
      const m = Math.min(1023, Math.max(0, Math.round((g + 0.01) * 700))), a = mix[m * 2], b = mix[m * 2 + 1];
      for (let c = 0; c < 3; c++) data[i + c] = (dry[j + c] * (1 - a) + wet[j + c] * a) * (1 - b) + HERO_NAME_FRONT[c] * b;
    }
    ctx.putImageData(image, 0, 0);
  };
  const mix = new Float32Array(2048);
  for (let m = 0; m < 1024; m++) { const [a, b] = heroNameMix(m / 700 - 0.01); mix[m * 2] = a; mix[m * 2 + 1] = b; }
  // The lines go into the text of the page. The sizes are in em, so they stay correct when the text changes its size.
  const keepLines = () => {
    const sheet = heroNameCanvas(width, height);
    sheet.getContext('2d').putImageData(lines, 0, 0);
    const url = sheet.toDataURL();
    setup.title.querySelectorAll('.hero-name-ink').forEach((ink, word) => {
      const first = glyphs.find(g => g.word === word);
      ink.style.setProperty('--name-lines', `url(${url})`);
      ink.style.setProperty('--name-lines-size', `${width / scale / size}em ${height / scale / size}em`);
      ink.style.setProperty('--name-lines-at', `${(box.x - first.x) / size}em ${(box.y - (ink.getBoundingClientRect().top - setup.title.getBoundingClientRect().top)) / size}em`);
    });
  };
  return { draw, keepLines };
};

// The flow needs motion, a worker and a page that did not crash before. If not, the finished name shows at once.
const heroNameFlows = () => !!window.Worker && !siteReducedMotion() && siteLite < 2;

const HeroNameFlow = ({ titleRef }) => {
  const canvasRef = useRef(null);
  useEffect(() => {
    const title = titleRef.current, canvas = canvasRef.current;
    if (!title || title.dataset.flow !== 'dry') return undefined;
    const mounted = performance.now();
    let worker = null, frame = 0, over = false, watch = null;
    const finish = () => {
      if (over) return;
      over = true;
      cancelAnimationFrame(frame); clearTimeout(limit);
      if (watch) watch.disconnect();
      if (worker) worker.terminate();
      window.removeEventListener('resize', resized);
      title.dataset.flow = 'done';
      setTimeout(() => { canvas.width = canvas.height = 0; }, 700); // after the fade: give the memory back
    };
    // A phone changes the height of its window when the address bar hides. Only a new width moves the letters.
    const wide = window.innerWidth, resized = () => { if (window.innerWidth !== wide) finish(); };
    const limit = setTimeout(finish, HERO_NAME_LIMIT_MS);
    window.addEventListener('resize', resized);
    const play = picture => {
      let seconds = 0, last = 0;
      picture.draw(-1);
      title.dataset.flow = 'ready';
      const tick = now => {
        const step = last ? now - last : 0;
        if (!last || step >= (siteLite ? 30 : 0)) {
          last = now;
          if (now - mounted > HERO_NAME_WAIT_MS) { title.dataset.flow = 'wet'; seconds += Math.min(50, step) / 1000; }
          const clock = heroNameClock(seconds);
          picture.draw(clock);
          if (clock > 1.02 + HERO_NAME_TAIL) { picture.keepLines(); finish(); return; }
        }
        frame = requestAnimationFrame(tick);
      };
      // The run starts when the name is in view.
      watch = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) return;
        watch.disconnect(); clearTimeout(limit);
        frame = requestAnimationFrame(tick);
      });
      watch.observe(title);
    };
    const style = getComputedStyle(title);
    Promise.resolve(document.fonts && document.fonts.load(`${style.fontWeight} ${style.fontSize} ${style.fontFamily}`)).catch(() => {}).then(() => {
      const setup = over ? null : heroNameSetup(title);
      if (!setup) return finish();
      setup.title = title;
      worker = new Worker('./hero-name-worker.js?v=1');
      worker.onerror = finish;
      worker.onmessage = event => { worker.terminate(); if (!over) play(heroNamePicture(canvas, setup, event.data, siteLite > 0)); };
      worker.postMessage({ nx: setup.nx, ny: setup.ny, cover: setup.cover, wells: setup.wells, cell: setup.cell * 64 / setup.size, seed: Math.floor(Math.random() * 1e6) });
    });
    return finish;
  }, []);
  return <canvas ref={canvasRef} className="hero-name-flow" width="0" height="0" aria-hidden="true" />;
};
