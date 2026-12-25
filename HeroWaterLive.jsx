/* =====================================================
   Live water - the moving part of the water band in the hero.
   One canvas lies between the far and the near legs of the jacket.
   It draws the sea surface, marine snow, a warm layer in summer, a haze in a gale and a small school of fish.
   It draws no text.
   ===================================================== */

// ---- hero water helpers (pure; tests/hero-water-live.test.js evaluates this block)
const HERO_WATER_DEPTH = 76;          // m. The real sea depth at the site (GEBCO 2020, 57.5 N 2.5 E).
const HERO_WATER_EXAG = 6;            // The orbits are drawn 6 times larger than the true size.
const HERO_WATER_FRAME_MS = 30;       // The loop skips a frame that comes sooner than this (about 30 fps at 60 Hz).
const HERO_WATER_MAX_SNOW = 160;      // The most specks of marine snow.
const HERO_LIVE_LAMPS = [4, 22, 44, 70, 88, 104]; // Lamp positions in site units.
const HERO_WATER_LEG_TOPS = [8, 24, 88, 98]; // The jacket legs at the sea level, in site units.
const HERO_WATER_NIGHT = { near: 'rgb(5 11 22)', ripple: '134,166,204' }; // The near water of the sea strip above the wave line, and its strokes.
const HERO_WATER_SNOW_ALPHA = [0.2, 0.28, 0.36, 0.44]; // Four alpha levels. The specks of one level draw in one batch.
const HERO_WATER_WAVE_SCALE = [0.95, 0.58]; // px for 1 m of wave, on desktop and on phones.
const HERO_WATER_LIFT = 1.5;          // The surface is drawn 1.5 times steeper than true, so that a normal sea is easy to see.
const HERO_WATER_CREST = 20;          // px. The highest crest on desktop.
const HERO_WATER_STILL_TIME = 2;      // s. The time of the still frame for reduced motion.
const HERO_WATER_SPRAY = 48;         // px. The canvas starts this far above the sea level, so that the spray has room. The CSS has the same number.
const HERO_WATER_GALE_HEIGHT = 3.5;   // m. A haze of sediment shows from this wave height.

// A small seeded random generator, so that the scene looks the same at each visit.
const heroLiveRandom = seed => () => {
  seed = (seed + 0x6D2B79F5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// The drawn sea surface, from the waves of the sea state (HeroWaves.js). Its length and its height are both 6 times
// the true size, and the height has the lift on top. The numbers are y in px, down from the mean level.
// side is 1 when the waves run to the right (east) and -1 when they run to the left.
// mood is the slow factor on the height. The highest crests bend to a limit, so the water stays in its band.
const heroWaterSurface = (height, period, pxPerM, side = 1) => {
  const size = pxPerM * HERO_WATER_EXAG;
  const waves = heroWaveSpectrum(Math.max(0.12, height), period, 22).map(({ a, w, k, phase }) => ({ a: a * size * HERO_WATER_LIFT, w, k: side * k / size, deep: k, phase }));
  const rms = Math.max(0.12, height) / 4 * size * HERO_WATER_LIFT, limit = Math.min(3.2 * rms, HERO_WATER_CREST * pxPerM / HERO_WATER_WAVE_SCALE[0]);
  const long = [...waves].sort((p, q) => q.a - p.a).slice(0, 6);
  return {
    amplitude: limit, rms, waves, long,
    // Water moves in circles, so crests are sharper than troughs. The first sum finds the water that is now at x.
    y: (x, t, mood = 1) => {
      let from = x, up = 0;
      for (const { a, w, k, phase } of waves) from += 1.4 * mood * a * Math.sign(k) * Math.sin(k * x - w * t + phase);
      for (const { a, w, k, phase } of waves) up += a * Math.cos(k * from - w * t + phase);
      return -limit * Math.tanh(mood * up / limit);
    },
  };
};

// How hard the sea pushes on each leg now: 0 in a trough and 1 on a high crest.
const heroWaterPush = (up, high) => Math.pow(Math.max(0, Math.min(1, up / high)), 1.2);
// What the legs do to the surface, in px up. The water piles up on the side that the waves come from and drops behind the leg.
// Small rings leave each leg and die out. legs: [{ x, push }], side: the way of the waves, size: the scale of the site.
const heroWaterAround = (legs, x, t, side, size) => {
  let up = 0;
  for (const { x: at, push } of legs) {
    const d = (x - at) / size, far = Math.abs(d);
    if (far > 110) continue;
    const pile = d * side + 4, hole = d * side - 7;
    up += push * (7 * Math.exp(-pile * pile / 34) - 4 * Math.exp(-hole * hole / 60));
    up += (0.5 + 1.5 * push) * Math.sin(far / 3.4 - 4.6 * t) * Math.exp(-far / 34) * Math.min(1, far / 5);
  }
  return up * size;
};

// The place of a speck at depth z (m) relative to its rest: the sum of the orbits of the six largest waves.
const heroWaterOrbit = (surface, x, z, t, mood = 1) => {
  let dx = 0, dy = 0;
  for (const { a, w, k, deep, phase } of surface.long) {
    const r = mood * a * Math.exp(-deep * z), angle = k * x - w * t + phase;
    dx -= Math.sign(k) * r * Math.sin(angle);
    dy -= r * Math.cos(angle);
  }
  return [dx, dy];
};

// The pose of the carrier: heave in px and pitch in degrees. It is the straight line that fits the water along the hull
// best, so short waves pass below the ship and only long waves lift it. half is half of the hull length in px.
const heroWaterHullPose = (surface, x, t, half, mood = 1) => {
  let heave = 0, slope = 0;
  for (const { a, w, k, phase } of surface.waves) {
    const q = Math.abs(k) * half, angle = k * x - w * t + phase;
    heave -= a * Math.sin(q) / q * Math.cos(angle);
    slope += 3 * a * Math.sign(k) * (Math.sin(q) - q * Math.cos(q)) / (q * q * half) * Math.sin(angle);
  }
  return { heave: 6 * Math.tanh(0.7 * mood * heave / 6), pitch: 1.8 * Math.tanh(0.7 * mood * slope * 180 / Math.PI / 1.8) };
};

const heroWaterSnowCount = width => Math.min(HERO_WATER_MAX_SNOW, Math.round(width / 9));

// The specks. x is a fraction of the width. z is the depth in m. sink is in m/s. level is an index in HERO_WATER_SNOW_ALPHA.
const heroWaterSnow = (count, phone) => {
  const random = heroLiveRandom(7);
  return Array.from({ length: count }, () => {
    const x = random(), z = random() * HERO_WATER_DEPTH, phase = random() * 2 * Math.PI;
    const radius = (0.6 + random() * 0.8) * (phone ? 0.62 : 1), alpha = 0.16 + random() * 0.3, sink = 0.1 + random() * 0.2;
    return { x, z, phase, radius, alpha, sink, level: Math.min(HERO_WATER_SNOW_ALPHA.length - 1, Math.floor((alpha - 0.16) / 0.3 * HERO_WATER_SNOW_ALPHA.length)) };
  });
};

// The sideways drift in px/s. It is illustrative: 7 px/s at 0.6 km/h on desktop and 3 px/s on phones.
// Open-Meteo documents ocean_current_direction as the direction the current flows towards (0 north, 90 east).
// The scene looks south, so east is on the left and the drift on the screen is -sin(direction).
// A missing speed or direction gives no drift.
const heroWaterDrift = (current, direction, phone) => {
  if (current === null || current === undefined || direction === null || direction === undefined) return 0;
  return -(phone ? 3 : 7) * (current / 0.6) * Math.sin(direction * Math.PI / 180);
};

// The month is 0 for January. The warm layer shows from June to September.
const heroWaterIsSummer = month => month >= 5 && month <= 8;

// The scale of the site: the width of the site in px and the px for one site unit.
const heroWaterSiteScale = (viewportWidth, phone) => {
  const width = phone ? 0.62 * viewportWidth : Math.min(648, 0.504 * viewportWidth);
  return width / 540;
};

// The fish. The school has 28 fish on desktop and 16 on phones. ox, oy and phase are in 0..1 (ox and oy: -0.5..0.5).
const heroWaterFish = phone => {
  const random = heroLiveRandom(21);
  return Array.from({ length: phone ? 16 : 28 }, () => ({ ox: random() - 0.5, oy: random() - 0.5, phase: random() * 2 * Math.PI, speed: 0.8 + random() * 0.5, length: 4 + random() * 2.5 }));
};

// The place of the school at time t. The centre circles the jacket in about 28 s at 15 to 30 m of depth.
// dir is 1 when the school swims to the right and -1 when it swims to the left.
const heroWaterSchool = (t, wellX, phone) => {
  const w = 2 * Math.PI / 28;
  return {
    x: wellX + (phone ? 43 : 70) * Math.cos(w * t),
    z: 22 + 2 * Math.sin(w * 0.7 * t),
    dir: -Math.sin(w * t) >= 0 ? 1 : -1,
  };
};
// ---- end hero water helpers

// The numbers that the drawing reads: the wave, the drift and the layers. They change only with the weather.
const heroWaterParams = (weather, month) => {
  const height = heroWeatherWaves(weather);
  const period = heroWeatherPeriod(weather);
  return {
    height, period,
    drift: weather.current === null || weather.current === undefined ? null : { current: weather.current, direction: weather.currentDir },
    summer: heroWaterIsSummer(month),
    gale: height >= HERO_WATER_GALE_HEIGHT,
    light: Math.max(weather.moon >= 0 ? weather.moon : 1, weather.sky ? weather.sky.day * (1 - 0.4 * weather.sky.grey) : 0),
    // The daylight that comes through the surface: 0 at night, 1 at noon.
    day: weather.sky ? weather.sky.day * (1 - 0.45 * weather.sky.grey) : 0,
    near: weather.sky ? `rgb(${weather.sky.colours.near.map(Math.round).join(' ')})` : HERO_WATER_NIGHT.near,
    ripple: weather.sky ? weather.sky.colours.ripple.map(Math.round).join(',') : HERO_WATER_NIGHT.ripple,
    waveSide: heroWeatherSide(weather.waveDir),
  };
};

// The drawing engine of the canvas. It owns the size, the specks, the fish and two gradients.
const heroWaterEngine = canvas => {
  const ctx = canvas.getContext('2d');
  let width = 0, height = 0, phone = false, snow = [], fish = [], warm = null, haze = null, glow = null, beam = null, sunny = null;

  const resize = (cssWidth, cssHeight, ratio) => {
    if (!ctx || !cssWidth || !cssHeight) return;
    width = cssWidth; height = cssHeight;
    const next = width <= 600;
    if (next !== phone || !fish.length) { phone = next; fish = heroWaterFish(phone); }
    snow = heroWaterSnow(heroWaterSnowCount(width), phone);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round((height + HERO_WATER_SPRAY) * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, HERO_WATER_SPRAY * ratio);
    drops = []; foam = [];
    const mpx = height / HERO_WATER_DEPTH;
    // Two gradients that depend only on the height of the band.
    warm = ctx.createLinearGradient(0, 0, 0, 34 * mpx);
    warm.addColorStop(0, 'rgba(70,190,160,0.08)');
    warm.addColorStop(1, 'rgba(70,190,160,0)');
    // The light that enters through the surface.
    glow = ctx.createLinearGradient(0, 0, 0, 30 * mpx);
    glow.addColorStop(0, 'rgba(120,178,214,0.20)');
    glow.addColorStop(1, 'rgba(120,178,214,0)');
    // Daylight goes deeper and is stronger than moonlight.
    sunny = ctx.createLinearGradient(0, 0, 0, 52 * mpx);
    sunny.addColorStop(0, 'rgba(150,214,220,0.30)');
    sunny.addColorStop(1, 'rgba(150,214,220,0)');
    // The light of the ROV, in the coordinates of its lamp.
    beam = ctx.createLinearGradient(0, 0, 100, 0);
    beam.addColorStop(0, 'rgba(255,240,206,0.50)');
    beam.addColorStop(0.45, 'rgba(255,240,206,0.20)');
    beam.addColorStop(1, 'rgba(255,240,206,0)');
    haze = ctx.createLinearGradient(0, (HERO_WATER_DEPTH - 16) * mpx, 0, height);
    haze.addColorStop(0, 'rgba(126,108,78,0)');
    haze.addColorStop(1, 'rgba(126,108,78,0.28)');
  };

  let surface = null, key = '', before = null;
  // The spray and the foam that the legs make. pushed holds the last push on each leg.
  let drops = [], foam = [], pushed = [];
  const random = heroLiveRandom(71);
  const splash = (leg, energy, side, sz) => {
    const count = Math.round((8 + 26 * energy) * sz);
    for (let i = 0; i < count && drops.length < 180; i++) {
      drops.push({ x: leg.x - side * (2 + 3 * random()) * sz, y: leg.y - 2 * random(), r: (0.4 + 0.7 * random() * (0.5 + energy)) * Math.max(0.75, sz),
        vx: (side * (4 + 26 * random()) - side * 22 * (random() < 0.45 ? 1 : 0)) * (0.5 + energy) * sz, vy: -(22 + (30 + 62 * energy) * Math.sqrt(random())) * Math.sqrt(sz) });
    }
    if (foam.length < 24) foam.push({ x: leg.x, age: 0, reach: (12 + 24 * energy) * sz, seed: random() });
  };
  const paint = (p, t, wellXPct, mood = 1, steer = null) => {
    if (!ctx || !width) return;
    ctx.clearRect(0, -HERO_WATER_SPRAY, width, height + HERO_WATER_SPRAY);
    const mpx = height / HERO_WATER_DEPTH;
    const sz = phone ? 0.62 : 1;
    // The band is taller than its waves need. The waves keep their own scale, so they stay calm in a tall band.
    const wavePx = Math.min(mpx, HERO_WATER_WAVE_SCALE[phone ? 1 : 0]);
    const nextKey = [p.height, p.period, wavePx, p.waveSide].join();
    if (nextKey !== key) { key = nextKey; surface = heroWaterSurface(p.height, p.period, wavePx, p.waveSide); }
    const yAt = x => surface.y(x, t, mood), high = 2 * surface.rms;
    const base = surface.amplitude + 0.6;
    const dt = before === null ? 0 : Math.max(0, Math.min(0.1, t - before)), side = p.waveSide;
    before = t;
    const siteX = wellXPct / 100 * width, scale = heroWaterSiteScale(width, phone);
    const legs = HERO_WATER_LEG_TOPS.map(u => { const x = siteX + (u - 48) * scale, y = yAt(x); return { x, y: base + y, push: heroWaterPush(-y, high) }; });
    const energy = Math.min(1, 0.22 + surface.rms * mood / (6 * sz)), around = 0.6 + 0.5 * energy;
    const lineAt = x => base + yAt(x) - around * heroWaterAround(legs, x, t, side, sz);
    // The waves need one point every 6 px. The small shapes at the legs need one every 3 px.
    const line = [], smooth = [];
    for (let x = 0; x <= width + 6; x += 6) smooth.push(base + yAt(x));
    for (let i = 0; i < 2 * smooth.length - 1; i++) {
      line.push((i % 2 ? (smooth[(i - 1) / 2] + smooth[(i + 1) / 2]) / 2 : smooth[i / 2]) - around * heroWaterAround(legs, 3 * i, t, side, sz));
    }

    // The light under the surface, and shafts that lean and fade as the waves above them pass.
    if (p.day > 0) {
      ctx.globalAlpha = p.day;
      ctx.fillStyle = sunny;
      ctx.fillRect(0, 0, width, 52 * mpx);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, 30 * mpx);
    for (let i = 0, step = phone ? 74 : 118; i * step < width + step; i++) {
      const x = i * step + 26 * Math.sin(i * 2.4), bright = Math.max(-1, Math.min(1, yAt(x) / high));
      const right = 0.35 + 0.65 * Math.min(1, x / width);
      ctx.globalAlpha = Math.max(0, 0.18 + 0.5 * bright) * right * (0.35 + 0.65 * p.light);
      const lean = 16 * sz + 5 * bright, w = (5 + 3 * Math.sin(i * 1.7)) * sz;
      ctx.beginPath();
      ctx.moveTo(x - w, 0); ctx.lineTo(x + w, 0);
      ctx.lineTo(x + 2.4 * w - lean, 30 * mpx); ctx.lineTo(x - 2.4 * w - lean, 30 * mpx);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // The warm layer of summer: a faint tint in the top 34 m. It has no line and no label.
    if (p.summer) { ctx.fillStyle = warm; ctx.fillRect(0, 0, width, 34 * mpx); }
    // The haze of sediment in a gale, in the bottom 16 m.
    if (p.gale) { ctx.fillStyle = haze; ctx.fillRect(0, (HERO_WATER_DEPTH - 16) * mpx, width, 16 * mpx + 1); }

    // Marine snow: each speck moves on the orbit of the wave, sinks slowly and drifts with the current.
    const drift = p.drift ? heroWaterDrift(p.drift.current, p.drift.direction, phone) : 0;
    ctx.fillStyle = '#d3e0ec';
    for (let level = 0; level < HERO_WATER_SNOW_ALPHA.length; level++) {
      ctx.globalAlpha = HERO_WATER_SNOW_ALPHA[level];
      ctx.beginPath();
      for (let i = 0; i < snow.length; i++) {
        const s = snow[i];
        if (s.level !== level) continue;
        const z = (s.z + s.sink * t) % HERO_WATER_DEPTH;
        const x = (((s.x * width + drift * t) % width) + width) % width;
        // The specks under one crest move together, so the whole water column swings with the surface.
        const [dx, dy] = heroWaterOrbit(surface, x, z, t, mood);
        const cx = x + dx, cy = z * mpx + dy;
        ctx.moveTo(cx + s.radius, cy);
        ctx.arc(cx, cy, s.radius, 0, 2 * Math.PI);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // The fish: a loose school around the jacket. A fish in the lamp light is brighter.
    const wellX = wellXPct / 100 * width;
    const su = heroWaterSiteScale(width, phone);
    const lampX = HERO_LIVE_LAMPS.map(u => wellX + (u - 48) * su);
    const school = heroWaterSchool(t, wellX, phone);
    const rov = heroLifeRovNow(t, wellX, su, sz, mpx, steer);
    const dir = school.dir;
    ctx.lineWidth = Math.max(0.6, 0.9 * sz);
    ctx.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass ? 'rgba(220,232,244,0.8)' : 'rgba(150,176,204,0.5)';
      ctx.beginPath();
      for (let i = 0; i < fish.length; i++) {
        const f = fish[i];
        let x = school.x + f.ox * 64 * sz + 4 * sz * Math.sin(t * 1.3 * f.speed + f.phase);
        let y = (school.z + f.oy * 11) * mpx + 1.6 * sz * Math.cos(t * 1.1 * f.speed + f.phase);
        const [awayX, awayY] = heroLifeFlee(x - rov.x, y - rov.y, 34 * sz);
        x += awayX; y += awayY;
        let lit = false;
        if (y < 28 * mpx) for (let j = 0; j < lampX.length; j++) if (Math.abs(lampX[j] - x) < 14 * sz) { lit = true; break; }
        if ((pass === 1) !== lit) continue;
        const len = f.length * sz, tail = x - dir * len, fork = 1.3 * sz;
        ctx.moveTo(tail, y); ctx.lineTo(x, y);
        ctx.moveTo(tail, y); ctx.lineTo(tail - dir * fork, y - 0.9 * sz);
        ctx.moveTo(tail, y); ctx.lineTo(tail - dir * fork, y + 0.9 * sz);
      }
      ctx.stroke();
    }

    // The porpoises, the herring, the cod and the ROV.
    const surfaceY = x => base + yAt(x);
    const porpoises = heroLifePorpoises(t, width, height, surfaceY);
    heroLifePaint(ctx, { t, width, height, mpx, size: sz, wellX, scale: su, phone, porpoises, beam, rov });

    // The sea surface on the top edge. The strip above the line takes the colour of the near water.
    const trace = offset => { for (let i = 0; i < line.length; i++) if (i) ctx.lineTo(i * 3, line[i] + offset); else ctx.moveTo(0, line[0] + offset); };
    ctx.beginPath();
    trace(0);
    ctx.lineTo(width + 6, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fillStyle = p.near;
    ctx.fill();
    // Two broken ripple lines on the near water. They follow the surface, so the water in front of the cut has a shape.
    ctx.strokeStyle = `rgba(${p.ripple},0.26)`;
    ctx.lineWidth = 0.9;
    [[-5, [26, 34, 12, 48]], [-11, [18, 52, 30, 40]]].forEach(([offset, dash], i) => {
      ctx.setLineDash(dash);
      ctx.lineDashOffset = -t * (14 + 6 * i);
      ctx.beginPath();
      trace(offset);
      ctx.stroke();
    });
    ctx.setLineDash([]);
    ctx.beginPath();
    trace(0);
    ctx.strokeStyle = 'rgba(207,224,240,0.30)';
    ctx.lineWidth = 1;
    ctx.stroke();
    // The crests catch the light: a brighter, thicker stroke on the high parts of the line.
    // Four strokes start at four heights and add up, so the light fades towards the troughs.
    ctx.strokeStyle = 'rgba(226,238,250,0.2)';
    ctx.lineWidth = 1.4;
    for (let step = 0; step < 4; step++) {
      const limit = base - (0.1 + 0.2 * step) * high;
      let open = false;
      ctx.beginPath();
      for (let i = 0; i < line.length; i++) {
        if (line[i] >= limit) { open = false; continue; }
        if (open) ctx.lineTo(i * 3, line[i]); else ctx.moveTo(i * 3, line[i]);
        open = true;
      }
      ctx.stroke();
    }

    // Foam where the jacket legs cut the surface. A crest climbs the leg, breaks into spray and leaves foam that drifts away.
    legs.forEach((leg, i) => {
      if (dt && leg.push > 0.42 && !(pushed[i] > 0.42)) splash({ x: leg.x, y: lineAt(leg.x - 3 * side * sz) }, energy * (0.6 + 0.4 * random()), side, sz);
      pushed[i] = leg.push;
      const climb = (2 + 13 * leg.push * (0.35 + 0.65 * energy)) * sz, front = leg.x - side * 3 * sz, wide = (6 + 7 * leg.push) * sz;
      ctx.fillStyle = 'rgba(224,236,246,0.62)';
      ctx.beginPath();
      ctx.moveTo(front - side * wide, lineAt(front - side * wide) + 0.8);
      ctx.bezierCurveTo(front - side * 0.4 * wide, lineAt(front), leg.x - side * 5 * sz, lineAt(front) - climb, leg.x - side * sz, lineAt(front) - climb);
      ctx.bezierCurveTo(leg.x + side * 4 * sz, lineAt(front) - climb, leg.x + side * 4 * sz, lineAt(leg.x), leg.x + side * (8 + 6 * leg.push) * sz, lineAt(leg.x + side * 10 * sz) + 0.8);
      ctx.quadraticCurveTo(leg.x, lineAt(leg.x) + 2.6 * sz, front - side * wide, lineAt(front - side * wide) + 0.8);
      ctx.fill();
    });
    ctx.strokeStyle = '#dbe7f2';
    ctx.lineWidth = 1.3;
    foam = foam.filter(patch => (patch.age += dt) < 6);
    for (const patch of foam) {
      const x = patch.x + side * 9 * patch.age * sz, reach = patch.reach * (0.5 + 0.22 * patch.age);
      ctx.globalAlpha = 0.6 * (1 - patch.age / 6);
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const from = x + (i / 5 - 0.5) * 2 * reach + 3 * Math.sin(i * 7 + 9 * patch.seed), length = (3 + 3 * Math.sin(i * 3.7 + 20 * patch.seed)) * sz;
        if (length > 1) { ctx.moveTo(from, lineAt(from) + 0.6 + i % 2); ctx.lineTo(from + length, lineAt(from + length) + 0.6 + i % 2); }
      }
      ctx.stroke();
    }
    // The spray falls back to the water.
    drops = drops.filter(drop => {
      drop.vy += 125 * dt; drop.x += drop.vx * dt; drop.y += drop.vy * dt;
      return drop.vy < 0 || drop.y < lineAt(drop.x);
    });
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = '#e4eef7';
    ctx.beginPath();
    for (const drop of drops) { ctx.moveTo(drop.x + drop.r, drop.y); ctx.arc(drop.x, drop.y, drop.r, 0, 2 * Math.PI); }
    ctx.fill();
    ctx.globalAlpha = 1;
    heroLifePaintPorpoises(ctx, t, porpoises, sz, surfaceY);
    return surface;
  };

  // Move the ROV towards the pointer, or back to its work when pointer is null.
  const steerRov = (steer, pointer, t, dt, wellXPct) => {
    if (!width) return;
    const sz = phone ? 0.62 : 1, mpx = height / HERO_WATER_DEPTH, wellX = wellXPct / 100 * width;
    const home = heroLifeRovNow(t, wellX, heroWaterSiteScale(width, phone), sz, mpx, null);
    heroLifeSteer(steer, home, pointer, dt, heroLifeReach(wellX, width, height, sz));
  };

  return { resize, paint, steerRov };
};

// One canvas in the water band. It has its own loop at 30 fps at most.
// The loop runs only while the hero is in view and the tab is visible, and never with reduced motion.
// With reduced motion, the canvas shows one still frame and draws it again when the size changes.
const HeroWaterLive = ({ weather, wellXPct, visible, hidden }) => {
  const canvasRef = useRef(null);
  const engineRef = useRef(null);
  const timeRef = useRef(HERO_WATER_STILL_TIME);
  const reduced = useMemo(() => siteReducedMotion(), []);
  const month = useMemo(() => new Date().getUTCMonth(), []);
  const params = useMemo(() => heroWaterParams(weather, month),
    [weather.waves, weather.period, weather.windMs, weather.wind, weather.current, weather.currentDir, weather.moon, weather.waveDir, weather.sky, month]);
  const running = !reduced && heroShouldTick({ playing: true, visible, hidden });
  const pointerRef = useRef(null);
  const steerRef = useRef(null);
  if (!steerRef.current) steerRef.current = heroLifeSteerNew();
  const live = useRef(null);
  live.current = { params, wellXPct };

  useEffect(() => {
    const canvas = canvasRef.current;
    const engine = heroWaterEngine(canvas);
    engineRef.current = engine;
    const fit = () => {
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || height <= HERO_WATER_SPRAY) return;
      engine.resize(width, height - HERO_WATER_SPRAY, Math.min(heroPace.level ? 1 : 2, window.devicePixelRatio || 1));
      engine.paint(live.current.params, timeRef.current, live.current.wellXPct);
    };
    fit();
    heroPace.listeners.add(fit);
    const sizes = 'ResizeObserver' in window ? new ResizeObserver(fit) : null;
    if (sizes) sizes.observe(canvas);
    return () => { heroPace.listeners.delete(fit); if (sizes) sizes.disconnect(); engineRef.current = null; };
  }, []);

  useEffect(() => {
    if (!running) return undefined;
    let frameId = 0, last = 0, hull = null;
    const tick = now => {
      frameId = requestAnimationFrame(tick);
      if (last && now - last < HERO_WATER_FRAME_MS) return;
      if (last && now - last < heroPace.ms) return;
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      timeRef.current += dt;
      if (!engineRef.current) return;
      if (pointerRef.current && now > pointerRef.current.until) pointerRef.current = null;
      engineRef.current.steerRov(steerRef.current, pointerRef.current, timeRef.current, dt, live.current.wellXPct);
      const mood = heroWaveMood(Date.now() / 1000);
      const surface = engineRef.current.paint(live.current.params, timeRef.current, live.current.wellXPct, mood, steerRef.current);
      // The carrier rides the same wave. The attribute is on the SVG group, so React does not render.
      if (!hull) hull = document.querySelector('.hero-ship__hull');
      if (!hull || !surface) return;
      // The hose hangs and sways also while no carrier is there.
      if (!hull.getClientRects().length) { heroTransferPaint({ heave: 0, pitch: 0, t: timeRef.current }); return; }
      const width = canvasRef.current.clientWidth, scale = heroWaterSiteScale(width, width <= 600);
      const pose = heroWaterHullPose(surface, live.current.wellXPct / 100 * width + (270 - 48) * scale, timeRef.current, 126 * scale, mood);
      hull.setAttribute('transform', `translate(0 ${(pose.heave / scale).toFixed(2)}) rotate(${pose.pitch.toFixed(3)} 270 152)`);
      heroTransferPaint({ heave: pose.heave / scale, pitch: pose.pitch, t: timeRef.current });
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [running]);

  // The visitor can lead the ROV: it swims to the mouse in the water near the platform. On a touch screen it swims to a tap.
  // The canvas takes no pointer events, so scroll, links and buttons work as before.
  useEffect(() => {
    const scene = canvasRef.current.closest('.hero-scene');
    if (!running || !scene) return undefined;
    const lead = event => {
      const touch = event.pointerType === 'touch';
      if (touch !== (event.type === 'pointerdown')) return;
      const box = canvasRef.current.getBoundingClientRect(), x = event.clientX - box.left, y = event.clientY - box.top - HERO_WATER_SPRAY, deep = box.height - HERO_WATER_SPRAY;
      const reach = heroLifeReach(live.current.wellXPct / 100 * box.width, box.width, deep, box.width <= 600 ? 0.62 : 1);
      const inside = y > 0 && y < deep && x > reach.left - 40 && x < reach.right + 40 && !event.target.closest('a, button, input');
      pointerRef.current = inside ? { x, y, until: performance.now() + (touch ? 4000 : 20000) } : null;
    };
    const leave = event => { if (!event || event.pointerType !== 'touch') pointerRef.current = null; };
    scene.addEventListener('pointermove', lead);
    scene.addEventListener('pointerdown', lead);
    scene.addEventListener('pointerleave', leave);
    return () => {
      scene.removeEventListener('pointermove', lead);
      scene.removeEventListener('pointerdown', lead);
      scene.removeEventListener('pointerleave', leave);
      leave();
    };
  }, [running]);

  // A pause, reduced motion or a new weather: draw one frame at the current time.
  useEffect(() => {
    if (!running && engineRef.current) engineRef.current.paint(params, timeRef.current, wellXPct, 1, steerRef.current);
  }, [params, running, wellXPct]);

  return <canvas ref={canvasRef} className="hero-water__live" aria-hidden="true" />;
};
