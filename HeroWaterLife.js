// HeroWaterLife.js - the animals and the inspection vehicle in the water band of the hero.
// The live canvas (HeroWaterLive.jsx) calls these functions at each frame. They hold no loop. The only state is the lead of the ROV by a visitor (heroLifeSteer).
// The animals live in the North Sea: harbour porpoises, cod and herring. The vehicle is an ROV that looks at the jacket.
// All sizes are larger than true, so that a visitor can see them. The layer draws no text.

// ---- hero life helpers (pure; tests/hero-water-life.test.js evaluates this block)
// Two porpoises cross the scene. first: the first start in s. period: the time between two starts. speed: px/s.
const HERO_LIFE_PORPOISE = { first: 5, period: 48, speed: 68, gap: 1.3, margin: 70 };
// The number of herring in the school, on desktop and on phones.
const HERO_LIFE_HERRING = [54, 24];
// The jacket leg that the ROV looks at: x at the sea level and at the seabed, in site units.
const HERO_LIFE_LEG = [8, -5];

// The place of porpoise k at time t, or null when it is out of the scene. dive is 0 at the surface and 1 at depth.
// A porpoise comes up to breathe every 420 px or so. Each crossing goes the other way.
const heroLifePorpoise = (t, k, width) => {
  const { first, period, speed, gap, margin } = HERO_LIFE_PORPOISE;
  const since = t - first - k * gap;
  if (since < 0) return null;
  const run = width + 2 * margin, cross = Math.min(period - 4, run / speed);
  const n = Math.floor(since / period), u = (since - n * period) / cross;
  if (u >= 1) return null;
  const dir = n % 2 ? -1 : 1, breaths = Math.max(2, Math.round(width / 420));
  const phase = (u * breaths + 0.12 * k) % 1;
  return { x: dir > 0 ? -margin + u * run : width + margin - u * run, dive: 1 - Math.exp(-(((phase - 0.5) / 0.15) ** 2)), dir };
};

// The centre of the herring school in the open water on the left, and its direction.
const heroLifeSchool = (t, width) => {
  const w = 2 * Math.PI / 76;
  return { x: width * (0.33 + 0.17 * Math.sin(w * t - 0.6)), z: 33 + 6 * Math.sin(w * 2.3 * t), dir: Math.cos(w * t - 0.6) >= 0 ? 1 : -1 };
};

// The ROV: it keeps its distance from the leg, moves up and down and turns its light a little. z is in m.
const heroLifeRov = (t, wellX, scale, size) => {
  const z = 40 + 15 * Math.sin(2 * Math.PI * t / 53 - 0.4);
  const leg = wellX + (HERO_LIFE_LEG[0] + (HERO_LIFE_LEG[1] - HERO_LIFE_LEG[0]) * z / 76 - 48) * scale;
  return { x: leg - (62 + 16 * Math.sin(2 * Math.PI * t / 37)) * size, z, leg, tilt: 0.16 * Math.sin(2 * Math.PI * t / 23) };
};

// The part of the water that the tether of the ROV allows, in px.
const heroLifeReach = (wellX, width, height, size) => ({
  left: Math.max(16, wellX - 330 * size), right: Math.min(width - 16, wellX + 250 * size), top: 24 * size, bottom: height - 13 * size,
});

// The state of a ROV that a visitor leads. dx, dy: px away from its own work. vx, vy: px/s. face: 1 right, -1 left.
// aim: the angle of the light, down is positive.
const heroLifeSteerNew = () => ({ dx: 0, dy: 0, vx: 0, vy: 0, face: 1, aim: 0, lead: 0 });

// One step of dt seconds. The ROV has mass and thrusters: it speeds up slowly, stops softly and has a top speed.
// Without a pointer it goes back to its work, more slowly.
const heroLifeSteer = (s, home, pointer, dt, reach) => {
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const toX = pointer ? clamp(pointer.x, reach.left, reach.right) - home.x : 0, toY = pointer ? clamp(pointer.y, reach.top, reach.bottom) - home.y : 0;
  const pull = pointer ? 3 : 1.3, top = pointer ? 210 : 90, steps = Math.max(1, Math.ceil(dt / 0.02));
  for (let i = 0; i < steps; i++) {
    const h = dt / steps;
    s.vx += (pull * pull * (toX - s.dx) - 2 * pull * s.vx) * h;
    s.vy += (pull * pull * (toY - s.dy) - 2 * pull * s.vy) * h;
    const speed = Math.hypot(s.vx, s.vy);
    if (speed > top) { s.vx *= top / speed; s.vy *= top / speed; }
    s.dx += s.vx * h; s.dy += s.vy * h;
  }
  const awayX = toX - s.dx, far = Math.abs(awayX) > 14;
  // It turns when the pointer is clearly on the other side. Back at work it looks at the jacket again.
  s.turn = pointer ? (far ? Math.sign(awayX) : s.turn || 1) : Math.abs(s.dx) > 30 && far ? Math.sign(awayX) : 1;
  s.face += (s.turn - s.face) * Math.min(1, 7 * dt);
  s.aim += ((pointer ? clamp(Math.atan2(toY - s.dy, Math.abs(awayX) + 30), -0.6, 0.6) : 0) - s.aim) * Math.min(1, 5 * dt);
  s.lead += ((pointer ? 1 : 0) - s.lead) * Math.min(1, 3 * dt);
  return s;
};

// The ROV of this frame in px: its own work plus the lead of the visitor.
const heroLifeRovNow = (t, wellX, scale, size, mpx, steer) => {
  const rov = heroLifeRov(t, wellX, scale, size), s = steer || heroLifeSteerNew();
  return { x: rov.x + s.dx, y: rov.z * mpx + s.dy, tilt: rov.tilt * (1 - s.lead) + s.aim, face: s.face, vx: s.vx, vy: s.vy };
};

// How far a point at the distance (dx, dy) moves away from a porpoise. It is 0 beyond the reach.
const heroLifeFlee = (dx, dy, reach) => {
  const d = Math.hypot(dx, dy);
  if (d >= reach) return [0, 0];
  const push = (1 - d / reach) * reach * 0.7, n = d || 1;
  return [dx / n * push, dy / n * push];
};
// ---- end hero life helpers

const HERO_LIFE_FISH = (() => {
  const random = heroLiveRandom(33);
  return Array.from({ length: HERO_LIFE_HERRING[0] }, () => {
    // More fish near the centre: the sum of two random numbers.
    return { ox: (random() + random() - 1) * 0.5, oy: (random() + random() - 1) * 0.5, phase: random() * 2 * Math.PI, length: 4.5 + random() * 2.5 };
  });
})();
// Four cod near the seabed. at: the centre in shares of the width. reach: px. up: px above the seabed. The wreck and the pipeline give them cover.
const HERO_LIFE_COD = [
  { at: 0.36, reach: 56, up: 17, period: 41, phase: 0, length: 17 },
  { at: 0.395, reach: 70, up: 27, period: 52, phase: 2.1, length: 14 },
  { at: 0.865, reach: 58, up: 20, period: 45, phase: 4, length: 18 },
  { at: 0.56, reach: 90, up: 13, period: 60, phase: 1.2, length: 13 },
];

// One fish with a body, two fins and a tail that swings. The drawing looks to the right.
const heroLifeDrawCod = (ctx, length, swing) => {
  const l = length;
  ctx.beginPath();
  ctx.moveTo(l * 0.5, 0.2);
  ctx.bezierCurveTo(l * 0.34, -l * 0.17, -l * 0.02, -l * 0.17, -l * 0.34, -l * 0.03);
  ctx.lineTo(-l * 0.5, -l * 0.11 + swing);
  ctx.lineTo(-l * 0.47, swing * 0.8);
  ctx.lineTo(-l * 0.5, l * 0.11 + swing);
  ctx.lineTo(-l * 0.34, l * 0.03);
  ctx.bezierCurveTo(-l * 0.02, l * 0.15, l * 0.34, l * 0.13, l * 0.5, 0.2);
  ctx.fillStyle = '#6f8a9e';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(l * 0.14, -l * 0.12); ctx.lineTo(l * 0.04, -l * 0.23); ctx.lineTo(-l * 0.03, -l * 0.11);
  ctx.moveTo(-l * 0.08, -l * 0.1); ctx.lineTo(-l * 0.16, -l * 0.18); ctx.lineTo(-l * 0.22, -l * 0.07);
  ctx.fill();
  // The pale line on the side.
  ctx.beginPath();
  ctx.moveTo(l * 0.32, -l * 0.02); ctx.quadraticCurveTo(0, -l * 0.07, -l * 0.34, 0);
  ctx.strokeStyle = 'rgba(206,220,230,0.65)';
  ctx.lineWidth = 0.7;
  ctx.stroke();
};

// One porpoise. The drawing looks to the right and is 34 px long.
const heroLifeDrawPorpoise = (ctx, beat) => {
  ctx.beginPath();
  ctx.moveTo(16, 0.8);
  ctx.bezierCurveTo(14.5, -3.4, 8, -5.2, 1, -5);
  ctx.lineTo(-2.4, -8.4);
  ctx.lineTo(-4.2, -4.3);
  ctx.bezierCurveTo(-9, -3, -12, -1.4, -15, -0.6 + beat * 0.6);
  ctx.lineTo(-19, -2.6 + beat);
  ctx.lineTo(-17.6, 0.2 + beat);
  ctx.lineTo(-19, 2.6 + beat);
  ctx.lineTo(-14.4, 0.9 + beat * 0.6);
  ctx.bezierCurveTo(-8, 3.2, 0, 4.6, 7, 4.3);
  ctx.bezierCurveTo(12, 4, 15.4, 2.8, 16, 0.8);
  ctx.fillStyle = '#4a6179';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(15.4, 1.8);
  ctx.bezierCurveTo(10, 1.2, 2, 1.4, -9, 2.2);
  ctx.bezierCurveTo(-2, 4.4, 4, 4.5, 7, 4.3);
  ctx.bezierCurveTo(12, 4, 15, 3, 15.4, 1.8);
  ctx.fillStyle = '#9db1c2';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(6, 2.4); ctx.lineTo(2.4, 7); ctx.lineTo(2, 2.8);
  ctx.fillStyle = '#3a5068';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(15, -1.2);
  ctx.bezierCurveTo(12.5, -4, 7, -5.2, 1, -5);
  ctx.strokeStyle = 'rgba(214,230,244,0.6)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
};

// The porpoises of this frame, with their places in px. The school reads them too.
// surfaceY gives the y of the water line at x. A porpoise at the surface shows its back above that line.
const heroLifePorpoises = (t, width, height, surfaceY) => {
  const list = [];
  for (let k = 0; k < 2; k++) {
    const p = heroLifePorpoise(t, k, width);
    if (!p) continue;
    const q = heroLifePorpoise(t + 0.08, k, width) || p;
    const y = at => surfaceY(at.x) + 1.5 + at.dive * height * (0.27 + 0.07 * k);
    list.push({ ...p, y: y(p), angle: q === p ? 0 : Math.atan2(y(q) - y(p), Math.abs(q.x - p.x) || 1) });
  }
  return list;
};

// Draw the animals and the ROV that swim under the surface. scene holds the numbers of this frame.
const heroLifePaint = (ctx, scene) => {
  const { t, width, height, mpx, size, wellX, scale, phone, porpoises, beam, rov } = scene;
  ctx.lineCap = 'round';

  // The herring school. A flash of silver runs through the school when the fish turn together.
  const school = heroLifeSchool(t, width);
  const count = HERO_LIFE_HERRING[phone ? 1 : 0], long = (phone ? 78 : 156) * (1 + 0.16 * Math.sin(t * 0.31)), tall = (phone ? 15 : 34) * (1 - 0.2 * Math.sin(t * 0.31));
  const strokes = [[], [], []];
  for (let i = 0; i < count; i++) {
    const f = HERO_LIFE_FISH[i];
    let x = school.x + f.ox * long + 3 * Math.sin(t * 0.9 + f.phase);
    let y = school.z * mpx + f.oy * tall + 7 * Math.sin(t * 0.5 - f.ox * 5) * size + 1.4 * Math.sin(t * 1.7 + f.phase);
    for (const p of porpoises) {
      const [px, py] = heroLifeFlee(x - p.x, y - p.y, 58 * size);
      x += px; y += py;
    }
    const [awayX, awayY] = heroLifeFlee(x - rov.x, y - rov.y, 46 * size);
    x += awayX; y += awayY;
    const flash = Math.max(0, Math.sin(t * 1.25 - f.ox * 7)) ** 6;
    strokes[flash > 0.7 ? 2 : flash > 0.12 ? 1 : 0].push(x, y, f.length * size);
  }
  ['rgba(132,162,190,0.55)', 'rgba(178,204,226,0.75)', 'rgba(236,246,253,0.95)'].forEach((color, i) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = (1.1 + 0.1 * i) * Math.max(0.75, size);
    ctx.beginPath();
    for (let j = 0; j < strokes[i].length; j += 3) {
      const [x, y, l] = [strokes[i][j], strokes[i][j + 1], strokes[i][j + 2]];
      ctx.moveTo(x - school.dir * l * 0.5, y); ctx.lineTo(x + school.dir * l * 0.5, y);
    }
    ctx.stroke();
  });

  // The cod: slow, near the seabed. The scale in x goes through 0 at a turn, so a turn looks flat and quick.
  for (const cod of HERO_LIFE_COD) {
    if (phone && cod.at > 0.5) continue;
    const a = 2 * Math.PI * t / cod.period + cod.phase, turn = Math.max(-1, Math.min(1, Math.cos(a) * 5));
    ctx.save();
    ctx.translate(cod.at * width + cod.reach * size * Math.sin(a), height - cod.up * Math.max(0.75, size) + 1.6 * Math.sin(t * 0.8 + cod.phase));
    ctx.scale((Math.abs(turn) < 0.15 ? 0.15 * (turn < 0 ? -1 : 1) : turn) * size, size);
    heroLifeDrawCod(ctx, cod.length, 0.9 * Math.sin(t * 3.2 + cod.phase));
    ctx.restore();
  }

  // The ROV. The tether goes up to the platform. The light falls on the jacket leg.
  const y = rov.y, face = Math.abs(rov.face) < 0.2 ? 0.2 * (rov.face < 0 ? -1 : 1) : rov.face, speed = Math.hypot(rov.vx, rov.vy);
  const top = wellX + (2 - 48) * scale;
  ctx.beginPath();
  ctx.moveTo(top, 0);
  ctx.bezierCurveTo(top - 4 * size, y * 0.55, rov.x + 14 * size + 5 * Math.sin(t * 0.45), y * 0.45, rov.x, y - 6 * size);
  ctx.strokeStyle = 'rgba(226,196,120,0.5)';
  ctx.lineWidth = 0.9;
  ctx.stroke();
  ctx.save();
  ctx.translate(rov.x, y + 0.8 * Math.sin(t * 1.1));
  ctx.scale(size * face, size);
  // The nose goes down when the thrusters push forward.
  ctx.rotate(Math.max(-0.2, Math.min(0.2, 0.0016 * rov.vx * Math.sign(face))));
  if (speed > 25) {
    // The wash of the thrusters.
    ctx.globalAlpha = Math.min(0.6, (speed - 25) / 160);
    ctx.fillStyle = '#d6e8f2';
    ctx.beginPath();
    for (let i = 0; i < 7; i++) {
      const u = (i * 5.3 + t * 26) % 30, r = 0.5 + 0.035 * u;
      ctx.moveTo(-11 - u + r, 1 + 3 * Math.sin(i * 2.3) - 0.12 * u); ctx.arc(-11 - u, 1 + 3 * Math.sin(i * 2.3) - 0.12 * u, r, 0, 2 * Math.PI);
    }
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.save();
  ctx.translate(9, 1);
  ctx.rotate(rov.tilt);
  ctx.beginPath();
  ctx.moveTo(0, -1.5); ctx.lineTo(96, -25); ctx.quadraticCurveTo(104, 0, 96, 25); ctx.lineTo(0, 1.5);
  ctx.fillStyle = beam;
  ctx.fill();
  // Specks that shine in the light.
  ctx.fillStyle = 'rgba(255,248,228,0.75)';
  ctx.beginPath();
  for (let i = 0; i < 13; i++) {
    const u = 14 + (i * 23.7 + t * 2.2) % 74, v = Math.sin(i * 2.7 + t * 0.35) * u * 0.21, r = 0.45 + (i % 3) * 0.2;
    ctx.moveTo(u + r, v); ctx.arc(u, v, r, 0, 2 * Math.PI);
  }
  ctx.fill();
  ctx.restore();
  // The body: a yellow float on an open frame, with two lamps and an arm.
  ctx.fillStyle = '#16263a';
  ctx.fillRect(-8.5, -1.5, 17, 6.5);
  ctx.strokeStyle = '#8ba0b6';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-8.5, -1.5); ctx.lineTo(-8.5, 5.6); ctx.lineTo(8.5, 5.6); ctx.lineTo(8.5, -1.5);
  ctx.moveTo(-2.5, -1.5); ctx.lineTo(-2.5, 5.6);
  ctx.moveTo(8.5, 4); ctx.lineTo(12, 5.4); ctx.lineTo(14.4, 4);
  ctx.stroke();
  ctx.fillStyle = '#e2b94c';
  ctx.fillRect(-9.5, -6, 19, 4.8);
  ctx.fillStyle = 'rgba(255,240,196,0.8)';
  ctx.fillRect(-9.5, -6, 19, 1.1);
  ctx.fillStyle = '#fffaf0';
  ctx.beginPath();
  ctx.arc(9, 0.4, 1.3, 0, 2 * Math.PI); ctx.arc(9, 2.6, 1.1, 0, 2 * Math.PI);
  ctx.fill();
  ctx.restore();
};

// Draw the porpoises after the water surface, because a porpoise breaks the surface to breathe.
const heroLifePaintPorpoises = (ctx, t, porpoises, size, surfaceY) => {
  porpoises.forEach((p, k) => {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(p.dir * size, size);
    ctx.rotate(p.angle);
    heroLifeDrawPorpoise(ctx, 1.5 * Math.sin(t * 5.2 + k));
    ctx.restore();
    if (p.dive > 0.24) return;
    // The splash: short white strokes at the line, strongest when the back is highest.
    ctx.globalAlpha = 1 - p.dive / 0.24;
    ctx.strokeStyle = '#e8f2fb';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    [[-24, 9], [-10, 5], [15, 6], [25, 8]].forEach(([dx, w]) => {
      const x = p.x + dx * size * p.dir;
      ctx.moveTo(x, surfaceY(x) - 0.4); ctx.lineTo(x + w * size, surfaceY(x + w * size) - 0.4);
    });
    ctx.stroke();
    ctx.globalAlpha = 1;
  });
};
