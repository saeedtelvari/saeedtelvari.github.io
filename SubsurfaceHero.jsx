// SubsurfaceHero.jsx — the landing hero: a moonlit Highland field site above a live
// vertical-equilibrium section of CO2 injected into a faulted saline aquifer.
// Geometry, physics and the depth scale live in hero-geology.js (shared with the worker and tests).

const { useEffect, useMemo, useRef, useState } = React;

// ---- hero playback helpers (pure; tests/hero-model.test.js evaluates this block)
const heroInitialPlayback = reducedMotion => ({ year: reducedMotion ? 400 : 0, playing: !reducedMotion });
const heroShouldTick = ({ playing, visible, hidden }) => playing && visible && !hidden;
const heroPhase = (year, injectionYears, ship = 'moored') => {
  if (year >= injectionYears) return 'migrating';
  if (ship === 'arriving' || ship === 'away') return 'carrier arriving';
  return ship === 'connecting' ? 'connecting the hose' : ship === 'filling' ? 'filling the line' : 'injecting';
};
// The CO2 carrier: away -> arriving -> connecting -> filling -> moored (injection runs) -> disconnecting -> departing -> away.
// Manoeuvres take real seconds; injection years only advance while the carrier is moored and connected.
const HERO_SHIP_SECONDS = { arriving: 2.8, connecting: 1.8, filling: 1.6, disconnecting: 1.4, departing: 10 };
const HERO_SHIP_NEXT = { arriving: 'connecting', connecting: 'filling', filling: 'moored', disconnecting: 'departing', departing: 'away' };
const heroShipStep = (ship, dt, wantMoored, seconds = HERO_SHIP_SECONDS) => {
  let { phase, p } = ship;
  if (wantMoored) {
    // A restart reconnects a hose that is still coming off, or brings the carrier back in.
    if (phase === 'disconnecting') { phase = 'connecting'; p = 1 - p; }
    else if (phase === 'away' || phase === 'departing') { phase = 'arriving'; p = 0; }
  } else if (phase === 'moored' || phase === 'filling') { phase = 'disconnecting'; p = 0; }
  else if (phase === 'connecting') { phase = 'disconnecting'; p = 1 - p; }
  else if (phase === 'arriving') return { phase: 'away', p: 1 };
  if (phase === 'moored' || phase === 'away') return { phase, p: 1 };
  p += seconds[phase] > 0 ? dt / seconds[phase] : 1;
  return p < 1 ? { phase, p } : { phase: HERO_SHIP_NEXT[phase], p: HERO_SHIP_NEXT[phase] === 'moored' || HERO_SHIP_NEXT[phase] === 'away' ? 1 : 0 };
};
const heroCanAdvance = (year, injectionYears, ship) => year >= injectionYears || ship === 'moored';
// Scrubbing is a jump in time, so the carrier jumps to where it belongs in that year.
const heroShipFor = (year, injectionYears) => (year < injectionYears ? { phase: 'moored', p: 1 } : { phase: 'away', p: 1 });
// Where the carrier is in its manoeuvre, as a sideways offset in site units at a constant size. It runs in
// from beyond the right edge, slowing as it comes alongside, and leaves bow-first to the left, behind the
// platform, fading into the dark.
const heroShipPose = ({ phase, p }) => {
  if (phase === 'away') return null;
  if (phase === 'arriving') {
    return { x: 640 * (1 - p) ** 3, opacity: Math.min(1, p / 0.1), wake: (1 - p) ** 2, hose: 0, lights: 0 };
  }
  if (phase === 'departing') {
    return { x: -1100 * p * p, opacity: p < 0.55 ? 1 : (1 - p) / 0.45, wake: Math.min(1, 2 * p), hose: 0, lights: 0 };
  }
  const hose = phase === 'connecting' ? p : phase === 'disconnecting' ? 1 - p : 1;
  return { x: 0, opacity: 1, wake: 0, hose, lights: 1 };
};
// The completion, in section units of depth: a packer in the caprock above the storage roof, then
// perforations every 8 units (24 m) down to a short sump above TD, which the model sets.
const heroWellLayout = (roofY, td) => {
  const perforations = [];
  for (let y = roofY + 5; y <= td - 5; y += 8) perforations.push(Math.round(y * 10) / 10);
  return { packer: roofY - 7, perforations, td };
};
// Where the CO2 in the pipes has got to: 16 section units per injection year, so the pulses move at
// about 35 px/s at normal speed, stand still when the hero is paused and stop with injection.
const heroFlowPhase = year => Math.round(year * 160) / 10;
// Shut-in at the end of injection. The pulses slow down and stop, and the hose empties, over 0.8 s of real time.
// The tubing then stays filled with CO2 for the rest of the run: a dim green core, no pulses and no glow.
// seconds is the real time since shut-in. Leave it out for the end state (a scrub, a restart or a pause).
// speed is the factor on the pulse speed. travel is the distance of the pulses since shut-in, in seconds at full speed.
// hose is the fill of the hose. dim is how far the tubing has gone to its dim end state.
const HERO_SHUTIN_SECONDS = 0.8;
const heroShutIn = (year, injectionYears, seconds = Infinity) => {
  if (year < injectionYears) return { speed: 1, travel: 0, hose: 1, dim: 0, tubing: 'flowing' };
  const t = seconds >= HERO_SHUTIN_SECONDS ? 1 : seconds > 0 ? seconds / HERO_SHUTIN_SECONDS : 0;
  const u = 1 - t;
  return { speed: u * u, travel: HERO_SHUTIN_SECONDS / 3 * (1 - u * u * u), hose: u, dim: t, tubing: t >= 1 ? 'dim' : 'settling' };
};
// How the filled tubing and hose look while they go to the shut-in state: a fading glow and a core that goes dim.
const heroShutStyle = dim => (dim <= 0 ? undefined : { filter: dim >= 1 ? 'none' : `drop-shadow(0 0 4px color-mix(in srgb, var(--sim-glow-free) ${Math.round(60 * (1 - dim))}%, transparent))` });
const heroShutCore = dim => (dim <= 0 ? undefined : { strokeOpacity: Math.round((0.85 - 0.5 * dim) * 100) / 100 });
// ---- end hero playback helpers

// ---- hero leak helpers (pure; tests/hero-leak.test.js evaluates this block)
// A droplet is a fixed small volume of leaked CO2. The leak rate sets how many droplets leave per second.
// Each droplet passes four stages: 0 gather (in the plume), 1 squeeze (damage zone), 2 rise (on the fault), 3 spread (under the roof).
// Points are [x, y] in CSS pixels.
const HERO_LEAK_PEAK_RATE = 5;   // droplets per second at the peak flow of the run, at full migration speed (1x)
const HERO_LEAK_MAX_DROPS = 140; // live droplets per fault
const heroLeakClamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const heroLeakLerp = (a, b, t) => a + (b - a) * t;
const heroLeakEase = t => 1 - Math.pow(1 - heroLeakClamp(t), 3);
// A small seeded generator, so that every replay draws the same droplets.
const heroLeakRandom = seed => () => {
  seed = (seed + 0x6D2B79F5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
// Droplets per real second for one fault. The flow is relative to the peak flow of the run.
const heroLeakRate = (flow, peak, yearsPerSecond, speed) =>
  flow > 0 && peak > 0 ? HERO_LEAK_PEAK_RATE * Math.min(1, flow / peak) * yearsPerSecond * speed / 100 : 0;
// End of the rise: the fault line from -> to, continued up to the height riseY.
const heroLeakRiseEnd = (from, to, riseY) => {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const u = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
  if (!(length > 0) || u[1] > -1e-6 || to[1] <= riseY) return [to[0], to[1]];
  const t = (to[1] - riseY) / -u[1];
  return [to[0] + u[0] * t, to[1] + u[1] * t];
};
// How far a droplet spreads under the roof. It never goes past the tip of the pool (reach plus 4 px).
const heroLeakSpreadLength = (reach, random) => Math.min(Math.max(8, reach) + 4, 12 + 56 * Math.pow(random, 0.8));
// Where a droplet is and how it looks. g holds the fault in pixels: from, to, u (up the fault), n (across it), capLen and roofAt(x).
// The radius R and the alpha a follow the stage: small in the plume, smallest in the caprock, a little larger in the rise, smaller again at the pool.
const heroLeakLook = (p, g) => {
  const { from, to, u, n, capLen } = g;
  const t = p.t;
  if (p.st === 0) {
    const ctrl = [heroLeakLerp(from[0], p.s0[0], 0.35), p.s0[1] - 0.5];
    const e = heroLeakEase(t * 0.9 + 0.1 * t * t);
    const q = (1 - e) * (1 - e), r = 2 * (1 - e) * e, s = e * e;
    return { x: q * p.s0[0] + r * ctrl[0] + s * from[0], y: q * p.s0[1] + r * ctrl[1] + s * from[1],
      c: t < 0.55 ? 'green' : 'mix', k: heroLeakClamp((t - 0.55) / 0.45), R: p.r * 0.7, a: 0.75 * heroLeakClamp(t / 0.3) };
  }
  if (p.st === 1) {
    const e = heroLeakClamp(t + 0.07 * Math.sin(6.283 * (2.5 * t) + p.phi));
    const off = 0.75 * Math.sin(6.283 * (1.6 * t) + p.phi2);
    return { x: from[0] + u[0] * capLen * e + n[0] * off, y: from[1] + u[1] * capLen * e + n[1] * off, c: 'amber', k: 0, R: p.r * 0.74, a: 1 };
  }
  if (p.st === 2) {
    const e = 0.55 * t + 0.45 * t * t;
    const off = (0.6 + 1.4 * e) * Math.sin(6.283 * (1.3 * t) + p.phi);
    return { x: heroLeakLerp(to[0], p.riseEnd[0], e) + n[0] * off, y: heroLeakLerp(to[1], p.riseEnd[1], e) + n[1] * off, c: 'cream', k: 0, R: p.r * 0.88, a: 1 };
  }
  const e = heroLeakEase(t);
  const x = p.riseEnd[0] + p.side * p.spreadLen * e;
  return { x, y: g.roofAt(x) + 1.6 + 0.3 * Math.sin(6.283 * t + p.phi), c: 'join', k: e,
    R: p.r * 0.88 * (1 - 0.45 * e), a: 1 - heroLeakClamp((t - 0.2) / 0.8) };
};
const heroLeakHead = l => {
  if (l.c === 'green') return '#7dffd2';
  if (l.c === 'amber') return '#ffd9a2';
  if (l.c === 'cream') return '#fff0d8';
  if (l.c === 'mix') return `rgb(${Math.round(heroLeakLerp(61, 255, l.k))},${Math.round(heroLeakLerp(255, 207, l.k))},${Math.round(heroLeakLerp(192, 135, l.k))})`;
  return `rgb(255,${Math.round(heroLeakLerp(230, 181, l.k))},${Math.round(heroLeakLerp(191, 71, l.k))})`;
};
const heroLeakTail = l => (l.c === 'green' || (l.c === 'mix' && l.k < 0.5) ? '61,255,192' : '255,181,71');
// The buoyancy in the card. A value that rounds to 0 while the fault leaks reads "< 0.1".
const heroLeakBuoyText = value => (value < 0.05 ? '< 0.1' : String(Math.round(value * 10) / 10));
const heroLeakLine = leak => {
  const over = leak.overpressure > 0;
  if (leak.state === 'above') return `Buoyancy ${heroLeakBuoyText(leak.buoyancy)} bar${over ? ` + overpressure ${leak.overpressure} bar` : ''} > seal limit ${leak.entry} bar`;
  // A fault that holds: the push and the seal limit with two decimals, so that rounding never shows "0.2 < 0.2".
  if (leak.state === 'holding') {
    const limit = leak.limit === undefined ? leak.entry : leak.limit;
    const push = leak.push === undefined ? leak.buoyancy + leak.overpressure : leak.push;
    if (Math.round(push * 100) >= Math.round(limit * 100)) return `Push at the ${limit.toFixed(2)} bar seal limit`;
    return `Push ${push < 0.005 ? '< 0.01' : push.toFixed(2)} bar < seal limit ${limit.toFixed(2)} bar`;
  }
  return `${over ? 'Buoyancy + overpressure' : 'Buoyancy'} held at the ${leak.entry} bar seal limit`;
};
// The fault that holds: CO2 touches it at the storage roof (h above 0.002) but it does not leak.
// faults lists { h, distance, entry } for each fault. The fault with the largest push against its seal limit wins.
// The terms are the same as in HeroGeology.leakReadout, rounded to 0.1 bar.
const heroLeakHold = (faults, year, injectionYears, barPerHead, overpressure) => {
  const tenth = v => Math.round(v * 10) / 10;
  let best = null;
  faults.forEach((f, i) => {
    if (!(f.h > 0.002)) return;
    const push = f.h * barPerHead + overpressure(f.distance, year, injectionYears);
    const ratio = push / f.entry;
    if (!best || ratio > best.ratio) best = { ratio, i, f, push };
  });
  if (!best) return null;
  const { i, f } = best;
  // push and limit keep more digits for the card line; the bar uses the values rounded to 0.1 bar.
  return { fault: i, state: 'holding', buoyancy: tenth(f.h * barPerHead), overpressure: tenth(overpressure(f.distance, year, injectionYears)), entry: tenth(f.entry),
    push: Math.round(best.push * 1000) / 1000, limit: f.entry };
};
// The mode of the card: holding, breaching (the first 1.2 s of a leak in playback) or leaking.
const HERO_BREACH_MS = 1200;
const heroLeakMode = (card, breachFault) => (card.state === 'holding' ? 'holding' : breachFault === card.fault ? 'breaching' : 'leaking');
const heroLeakTitle = (card, mode) => `F${card.fault + 1} ${mode}`;
// Which faults start to leak between two frames. flows are the fault flows of each frame (prev may be null).
const heroLeakStarted = (prev, next) => {
  const started = [];
  next.forEach((v, i) => { if (v > 0 && !(prev && prev[i] > 0)) started.push(i); });
  return started;
};
// Full scale of the bar: the largest push of the run, rounded up to a whole bar.
const heroLeakScaleBar = values => Math.max(1, Math.ceil(values.reduce((max, v) => Math.max(max, v), 0) - 1e-9));
// Fractions of the full scale: buoyancy, buoyancy plus overpressure, and the entry pressure.
const heroLeakGauge = (leak, scale) => ({
  buoyancy: heroLeakClamp(leak.buoyancy / scale),
  push: heroLeakClamp((leak.buoyancy + leak.overpressure) / scale),
  entry: heroLeakClamp(leak.entry / scale),
});
// First year with flow for each fault, or -1.
const heroLeakFirstYears = (faultFlow, faults, years) => {
  const first = new Array(faults).fill(-1);
  for (let y = 0; y <= years; y++) for (let i = 0; i < faults; i++) if (first[i] < 0 && faultFlow[y * faults + i] > 0) first[i] = y;
  return first;
};
// ---- end hero leak helpers

// Percent of injected CO2 for display: a trace that rounds to nothing still reads as "<0.1".
const heroPercentText = (value, total) => {
  const share = HeroGeology.percent(value, total);
  return share === 0 && value > 0 ? '<0.1' : String(share);
};

const HERO_YEARS = 2000;
const HERO_CLOCK_FRAME_MS = 30;

// The main-thread fallback times the run like the worker does. computeMs is in milliseconds.
const heroSimulateTimed = options => {
  const start = performance.now();
  const run = HeroGeology.simulate(heroGeology, options);
  run.computeMs = performance.now() - start;
  return run;
};

// ---- hero player helpers (pure; tests/hero-player.test.js evaluates this block)
// The scrubber runs 0 to 1000. The injection years take the first 30 %, because the replay shows them slowly.
const HERO_SCRUB_MAX = 1000;
const HERO_SCRUB_BREAK = 300;
const heroYearToScrub = (year, injectionYears, years) => {
  const y = Math.max(0, Math.min(years, year));
  if (!(injectionYears > 0) || !(injectionYears < years)) return HERO_SCRUB_MAX * y / years;
  if (y <= injectionYears) return HERO_SCRUB_BREAK * y / injectionYears;
  return HERO_SCRUB_BREAK + (HERO_SCRUB_MAX - HERO_SCRUB_BREAK) * (y - injectionYears) / (years - injectionYears);
};
const heroScrubToYear = (value, injectionYears, years) => {
  const v = Math.max(0, Math.min(HERO_SCRUB_MAX, value));
  if (!(injectionYears > 0) || !(injectionYears < years)) return years * v / HERO_SCRUB_MAX;
  if (v <= HERO_SCRUB_BREAK) return injectionYears * v / HERO_SCRUB_BREAK;
  return injectionYears + (years - injectionYears) * (v - HERO_SCRUB_BREAK) / (HERO_SCRUB_MAX - HERO_SCRUB_BREAK);
};
// The run time of this hero model, in browser seconds. A very short run reads "under 0.1 s".
const heroReceiptTime = milliseconds => {
  const seconds = milliseconds / 1000;
  return seconds < 0.05 ? 'under 0.1 s' : `${seconds.toFixed(1)} s`;
};
// The sentence is for screen readers. It states only the browser time of this hero model.
const heroReceiptText = (years, milliseconds) => {
  return `This model ran ${years.toLocaleString('en-US')} years in ${heroReceiptTime(milliseconds)} in your browser.`;
};
// ---- end hero player helpers
const HERO_UNIT = 15; // SVG units per solver unit of height
// One random section per page load; the worker simulates it.
const heroGeology = HeroGeology.randomGeology();
const heroSection = HeroGeology.section(heroGeology);
const [heroStorage, heroOverlying] = heroSection.layers;
const { getFaultIntersection, getStratumFaultIntersection } = HeroGeology;

const HERO_PROFILES = [
  { icon: 'scholar', label: 'Google Scholar profile', href: SITE_LINKS.scholar },
  { icon: 'orcid', label: 'ORCID record', href: SITE_LINKS.orcid },
  { icon: 'github', label: 'GitHub profile', href: SITE_LINKS.github },
  { icon: 'linkedin', label: 'LinkedIn profile', href: SITE_LINKS.linkedin },
  { icon: 'mail', label: 'Email Sa’eed Telvari', href: `mailto:${SITE_LINKS.email}` },
];

const heroFixed = value => Math.round(value * 10) / 10;

// ---- hero fault blocks (pure; tests/hero-faults.test.js evaluates this block)
// The two faults cut the section into three blocks. The model has one step per fault, at a grid node. The drawing cuts each
// contact exactly on the sloped fault, so both ends of a cut bed touch the fault line. Beds bend a little beside the fault (drag).
const HERO_DRAG = 0.1;   // the share of the throw that the bend takes on each side
const HERO_DRAG_W = 26;   // section units: the reach of the bend
const heroFaultBlocks = g => {
  const lines = g.faults.map(fault => ({ x: fault.xPercent * 10, s: fault.dipSlope }));
  const jumps = g.faults.map((fault, i) => (i % 2 ? -1 : 1) * g.faultThrow);
  const at = (table, x) => {
    const k = Math.max(0, Math.min(200, x / 5)), i = Math.min(199, Math.floor(k));
    return table[i] + (table[i + 1] - table[i]) * (k - i);
  };
  // A contact as one table of 201 depths for each block. base(x) is the depth with no faults. share is the part of the throw at this contact.
  const contact = (base, share) => [0, 1, 2].map(block => Float64Array.from({ length: 201 }, (_, k) => {
    const x = k * 5, y = base(x);
    let shift = 0;
    lines.forEach((line, i) => {
      const right = block > i, jump = jumps[i] * share;
      if (right) shift += jump;
      // Only the two blocks beside a fault bend at it.
      if (block === i || block === i + 1) {
        const away = Math.max(0, (x - line.x - line.s * y) * (right ? 1 : -1));
        shift += (right ? -1 : 1) * jump * HERO_DRAG * Math.exp(-away / HERO_DRAG_W);
      }
    });
    return y + shift;
  }));
  // The point where a table meets the fault i.
  const cross = (table, i) => {
    let y = at(table, lines[i].x);
    for (let n = 0; n < 12; n++) y = at(table, lines[i].x + lines[i].s * y);
    return [lines[i].x + lines[i].s * y, y];
  };
  // The points of one table inside its block, from left to right. from and to limit the range (section units).
  const inside = (table, block, from = 0, to = 1000) => {
    const start = block ? cross(table, block - 1) : [0, table[0]], end = block < 2 ? cross(table, block) : [1000, table[200]];
    if (from >= end[0] || to <= start[0]) return [];
    const points = [from > start[0] ? [from, at(table, from)] : start];
    for (let k = Math.floor(points[0][0] / 5) + 1; k * 5 < Math.min(end[0], to); k++) points.push([k * 5, table[k]]);
    points.push(to < end[0] ? [to, at(table, to)] : end);
    return points;
  };
  // The full contact. At a fault it follows the fault line from one block to the next.
  const line = tables => tables.flatMap((table, block) => inside(table, block));
  return { lines, contact, cross, inside, line };
};
// ---- end hero fault blocks
const heroBlocks = heroFaultBlocks(heroGeology);
const heroTrace = points => points.map(([x, y]) => `${heroFixed(x)} ${heroFixed(y)}`).join('L');
// A region between two lists of points, both from left to right.
const heroRibbon = (top, bottom) => (top.length && bottom.length ? `M${heroTrace(top)}L${heroTrace([...bottom].reverse())}Z` : '');
// The lower edge is below the picture, so no outline shows on the lower edge of the picture.
const HERO_BASE = [[0, 590], [1000, 590]];
const heroBase = (depth, offset = 0) => x => HeroGeology.stratumBaseProfile(x, depth, offset, heroGeology);
const heroEdges = [[heroStorage, 1, heroGeology.reservoirThickness, 1], [heroOverlying, 0.4, heroGeology.shallowThickness, 0.4]]
  .map(([layer, depth, thickness, share]) => ({ layer, roof: heroBlocks.contact(heroBase(depth), share), floor: heroBlocks.contact(heroBase(depth, thickness), share) }));
const [heroStorageEdges, heroOverlyingEdges] = heroEdges;

const HERO_PATHS = {
  storage: heroRibbon(heroBlocks.line(heroStorageEdges.roof), heroBlocks.line(heroStorageEdges.floor)),
  overlying: heroRibbon(heroBlocks.line(heroOverlyingEdges.roof), heroBlocks.line(heroOverlyingEdges.floor)),
  caprock: heroRibbon(heroBlocks.line(heroOverlyingEdges.floor), heroBlocks.line(heroStorageEdges.roof)),
  underburden: heroRibbon(heroBlocks.line(heroStorageEdges.floor), HERO_BASE),
};

// The rock is a stack of beds. Each bed is painted from its top contact down to the base of the picture, so the beds have
// no gaps. The contacts come from the model geometry, so they follow the folds and step at the faults.
// A list gives the position of each top contact, the tone of the bed below it and its rock. The rock sets the pattern in the bed.
const HERO_BEDS = {
  seals: [[0, '#353a52', 'gravel'], [0.08, '#2b2f49', 'shale'], [0.16, '#3d5070', 'chalk'], [0.28, '#30304d', 'shale'],
    [0.5, '#38294c', 'shale'], [0.64, '#40315a', 'siltstone'], [0.7, '#342647', 'shale'], [0.88, '#2f2342', 'shale']],
  overlying: [[0, '#285a80', 'sandstone'], [0.55, '#244f72', 'sandstone']],
  storage: [[0, '#285a80', 'sandstone'], [0.27, '#244f72', 'sandstone'], [0.5, '#1f4463', 'shale'], [0.54, '#265478', 'sandstone'], [0.8, '#224a6b', 'siltstone']],
  under: [[0, '#2d3b55', 'shale'], [30, '#384a66', 'limestone'], [76, '#2c3a53', 'shale'], [112, '#31455f', 'sandstone'], [170, '#2a374f', 'shale'], [212, '#33445e', 'limestone']],
};
const heroStack = (() => {
  const g = heroGeology;
  // Contacts with a swell, so that each bed changes its thickness along the section. A contact never goes above the one before it.
  const swell = (f, x) => f + Math.sin(Math.PI * Math.min(1, f)) * (0.026 * Math.sin(x / 86 + f * 11) + 0.022 * Math.sin(x / 210 + f * 23));
  const list = (beds, place, base, share, floor) => {
    const tops = beds.map(([at], i) => heroBlocks.contact(x => base(Math.max(...beds.slice(0, i + 1).map(([f]) => place(f, x))))(x), share(at)));
    // The throw differs between two contacts, so a thin bed can pinch out beside a fault. It never turns over.
    for (let i = 1; i < tops.length; i++) tops[i].forEach((table, b) => table.forEach((y, k) => { table[k] = Math.max(y, tops[i - 1][b][k]); }));
    return beds.map(([, fill, rock], i) => ({
      fill, rock, top: tops[i], floor: tops[i + 1] || floor,
      d: heroRibbon(heroBlocks.line(tops[i]), HERO_BASE),
      clip: heroRibbon(heroBlocks.line(tops[i]), heroBlocks.line(tops[i + 1] || floor)),
    }));
  };
  // A contact inside an aquifer moves with the aquifer.
  const inside = (depth, thickness) => f => x => {
    const roof = heroBase(depth)(x);
    return roof + f * (heroBase(depth, thickness)(x) - roof);
  };
  const flat = [0, 1, 2].map(() => new Float64Array(201).fill(590));
  return {
    // The throw starts at the seabed and grows with depth. It dies out in the underburden.
    seals: list(HERO_BEDS.seals, swell, heroBase, f => f, heroStorageEdges.roof),
    overlying: list(HERO_BEDS.overlying, swell, inside(0.4, g.shallowThickness), () => 0.4, heroOverlyingEdges.floor),
    storage: list(HERO_BEDS.storage, swell, inside(1, g.reservoirThickness), () => 1, heroStorageEdges.floor),
    under: list(HERO_BEDS.under, (y, x) => y * (1 + 0.16 * Math.sin(x / 120 + y)) + (y ? 7 * Math.sin(x / 74 + y / 9) : 0), y => heroBase(1, g.reservoirThickness + y), y => 1 - y / 320, flat),
  };
})();

// The pattern inside one bed shows how the rock formed. wide and tall are the size of the section in px, so that each mark
// keeps its shape at each window size. The result is a list of paths in section units.
const heroRandom = seed => { const n = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return n - Math.floor(n); };
const heroBedMarks = ({ rock, top, floor }, seed, wide, tall) => {
  const ux = 1000 / wide, uy = 580 / tall, random = n => heroRandom(seed * 37 + n), f = heroFixed, small = wide < 700 ? 0.8 : 1;
  const mix = share => top.map((table, b) => table.map((y, k) => y + (floor[b][k] - y) * share));
  const line = tables => tables.map((table, b) => { const points = heroBlocks.inside(table, b); return points.length ? `M${heroTrace(points)}` : ''; }).join('');
  // The depth at x of a place between the top and the floor. Beside a fault more than one block can hold x; the first one counts.
  const depth = (share, x) => {
    const k = Math.max(0, Math.min(199.999, x / 5)), i = Math.floor(k), at = table => table[i] + (table[i + 1] - table[i]) * (k - i);
    for (let b = 0; b < 3; b++) {
      const y = at(top[b]) + (at(floor[b]) - at(top[b])) * share, { lines } = heroBlocks;
      if ((b === 0 || x >= lines[b - 1].x + lines[b - 1].s * y) && (b === 2 || x <= lines[b].x + lines[b].s * y)) return y;
    }
    return NaN;
  };
  let sum = 0;
  for (let k = 5; k < 200; k += 10) sum += floor[k < 70 ? 0 : 2][k] - top[k < 70 ? 0 : 2][k];
  const thick = sum / 20 / uy; // the mean thickness in px
  const across = (gap, make) => Array.from({ length: Math.ceil(wide / gap) + 1 }, (_, n) => make((n + random(n) * 0.5) * gap, n)).join('');
  const oval = (x, y, a, b) => (Number.isFinite(y) ? `M${f((x - a) * ux)} ${f(y)}a${f(a * ux)} ${f(b * uy)} 0 1 0 ${f(2 * a * ux)} 0a${f(a * ux)} ${f(b * uy)} 0 1 0 ${f(-2 * a * ux)} 0Z` : '');
  if (rock === 'shale') { // thin mud layers that come and go
    const count = Math.max(1, Math.min(7, Math.round(thick / 5)));
    return [{ d: Array.from({ length: count }, (_, n) => line(mix((n + 0.35 + random(n) * 0.5) / (count + 0.2)))).join(''), stroke: '#cfe0f0', opacity: 0.1, width: 0.8, dash: `${70 + random(1) * 120} ${10 + random(2) * 26} ${30 + random(3) * 40} ${8 + random(4) * 18}` }];
  }
  if (rock === 'sandstone') { // cross-beds: the slopes of old sand bars
    const sets = Math.max(1, Math.min(4, Math.round(thick / 20)));
    const slopes = Array.from({ length: sets }, (_, n) => across(8.5, (x, k) => {
      const lean = heroRandom(seed + n * 5) > 0.35 ? 1 : -1, run = Math.min(34, thick / sets * 1.7) * lean, high = depth(n / sets, x * ux), low = depth((n + 1) / sets, (x + run) * ux);
      return Number.isFinite(high + low) && Math.abs(low - high) < thick / sets * uy * 2.4 && random(k * 3 + n) > 0.16 ? `M${f(x * ux)} ${f(high)}Q${f((x + run * 0.3) * ux)} ${f(high + (low - high) * 0.78)} ${f((x + run) * ux)} ${f(low)}` : '';
    })).join('');
    return [{ d: slopes, stroke: '#081425', opacity: 0.17, width: 0.8 },
      ...(sets > 1 ? [{ d: Array.from({ length: sets - 1 }, (_, n) => line(mix((n + 1) / sets))).join(''), stroke: '#dcebf7', opacity: 0.13, width: 0.9 }] : [])];
  }
  if (rock === 'chalk' || rock === 'limestone') { // blocks with joints, and flint in the chalk
    const rows = Math.max(2, Math.min(4, Math.round(thick / 9)));
    return [{ d: Array.from({ length: rows - 1 }, (_, n) => line(mix((n + 1) / rows))).join('')
      + Array.from({ length: rows }, (_, row) => across(27, (x, k) => {
        const at = x + (row % 2) * 13, high = depth(row / rows, at * ux), low = depth((row + 1) / rows, at * ux);
        return Number.isFinite(high + low) && random(k * 7 + row) > 0.25 ? `M${f(at * ux)} ${f(high)}L${f((at + (random(k + row) - 0.5) * 3) * ux)} ${f(low)}` : '';
      })).join(''), stroke: '#081425', opacity: 0.17, width: 0.8 },
    ...(rock === 'chalk' ? [{ d: across(23, (x, k) => (random(k + 50) < 0.45 ? '' : oval(x, depth(0.5, x * ux), (2 + random(k + 9) * 3) * small, 1.3 * small))), fill: '#0b1626', opacity: 0.4 }] : [])];
  }
  if (rock === 'siltstone') { // small sand lenses
    return [{ d: [0.32, 0.7].map((share, row) => across(34, (x, k) => (random(k * 3 + row) < 0.3 ? '' : oval(x + row * 15, depth(share, (x + row * 15) * ux), 5 + random(k + row * 9) * 8, 1.1)))).join(''), fill: '#dbe8f4', opacity: 0.15 }];
  }
  // Gravel from the ice age, just below the seabed.
  return [{ d: [0.3, 0.72].map((share, row) => across(9, (x, k) => oval(x + row * 4, depth(share, (x + row * 4) * ux), (1.2 + random(k + row * 31) * 2.2) * small, (0.9 + random(k + 5) * 1.1) * small))).join(''), fill: '#dbe8f4', opacity: 0.14 }];
};

// Fault traces and the segment each one leaks through: storage roof up to the overlying aquifer's base,
// then the buoyant rise through the overlying aquifer to its roof, where leaked CO2 pools.
const HERO_FAULTS = heroGeology.faults.map(fault => {
  const to = getStratumFaultIntersection(fault, 0.4, heroGeology.shallowThickness, heroGeology);
  return {
    top: { x: fault.xPercent * 10, y: 0 },
    bottom: { x: fault.xPercent * 10 + fault.dipSlope * 560, y: 560 },
    from: getFaultIntersection(fault, 1, heroGeology),
    to,
    rise: { x: to.x, y: heroOverlying.roofR[Math.max(0, Math.min(200, Math.round(to.x / 5)))] + 3 },
  };
});

// Labels sit at mid-depth of each unit on the right margin of the section.
const HERO_LABELS = [['wide', 980], ['narrow', 960]].flatMap(([set, x]) => {
  const k = Math.round(x / 5);
  const mid = (a, b) => (a + b) / 2;
  return [
    ['Overburden', heroOverlying.roofR[k] / 2, set === 'wide'],
    ['Overlying aquifer', mid(heroOverlying.roofR[k], heroOverlying.floorR[k]), true],
    ['Caprock', mid(heroOverlying.floorR[k], heroStorage.roofR[k]), true],
    ['Storage aquifer', mid(heroStorage.roofR[k], heroStorage.floorR[k]), true],
    ['Underburden', mid(heroStorage.floorR[k], 580), set === 'wide'],
  ].filter(([, , shown]) => shown).map(([text, y]) => ({ set, text, y }));
});

// The name of the methane cap sits below its flat contact, in the widest part of the cap.
const HERO_GAS_LABEL = (() => {
  const { gas } = heroSection, k = heroSection.faultCells[0][0];
  let first = k;
  while (first > 0 && gas[first - 1] > 0) first--;
  return { x: Math.max(95, (Math.max(first, k - 30) + k) / 2 * 5), y: heroStorage.roofL[k] + heroGeology.gasColumn };
})();

const heroDepthTop = y => `calc(var(--hero-surface) + var(--hero-depth) * ${heroFixed(y) / 580})`;

// Mobile plume (roof to roof + h) and swept residual zone (to roof + hMax) of one aquifer.
// above is the thickness of a lighter phase that lies on top.
const heroPlumePaths = ({ layer, roof, floor }, h, hMax, above = null) => {
  let a = -1, b = -1;
  for (let k = 0; k <= 200; k++) if (hMax[k] > 0.001 || h[k] > 0.001) { if (a < 0) a = k; b = k; }
  if (a < 0) return null;
  a = Math.max(0, a - 1);
  b = Math.min(200, b + 1);
  // The first node of the model on the right of each fault. A block reads only its own nodes.
  const steps = [0];
  for (let k = 1; k <= 200 && steps.length < 3; k++) if (layer.faultTop[k]) steps.push(k);
  let mobile = '', residual = '', contact = '';
  roof.forEach((table, block) => {
    const first = steps[block] || 0, last = block < 2 && steps[block + 1] ? steps[block + 1] - 1 : 200;
    if (last < a || first > b) return;
    // The whole block to the fault, when the CO2 reaches its last node.
    const from = first >= a && block ? 0 : a * 5, to = last <= b && block < 2 ? 1000 : b * 5;
    const own = k => Math.max(first, Math.min(last, k)), over = k => (above ? above[own(k)] : 0);
    const depth = values => table.map((y, k) => Math.min(floor[block][k], y + (over(k) + values[own(k)]) * HERO_UNIT));
    const top = heroBlocks.inside(above ? table.map((y, k) => y + over(k) * HERO_UNIT) : table, block, from, to), rest = heroBlocks.inside(depth(h), block, from, to);
    mobile += heroRibbon(top, rest);
    residual += heroRibbon(rest, heroBlocks.inside(depth(hMax), block, from, to));
    const wet = rest.filter(([x]) => h[Math.max(first, Math.min(last, Math.round(x / 5)))] > 0.002);
    if (wet.length > 1) contact += `M${heroTrace(wet)}`;
  });
  return { mobile, residual, contact };
};

// Linear interpolation between two recorded years, so slow playback moves smoothly.
const heroFrameAt = (run, year) => {
  const y0 = Math.floor(year), y1 = Math.min(run.years, y0 + 1), t = year - y0;
  const a = HeroGeology.frameOf(run, y0), b = HeroGeology.frameOf(run, y1);
  const mix = (p, q) => (t > 0 ? Float32Array.from(p, (v, i) => v + (q[i] - v) * t) : p);
  const inventory = {};
  for (const key of ['mobile', 'residual', 'leaked', 'injected']) inventory[key] = a.inventory[key] + (b.inventory[key] - a.inventory[key]) * t;
  return { h: mix(a.h, b.h), hMax: mix(a.hMax, b.hMax), h2: mix(a.h2, b.h2), h2Max: mix(a.h2Max, b.h2Max),
    faultFlow: b.faultFlow, faultLeaked: mix(a.faultLeaked, b.faultLeaked), inventory,
    g: mix(a.g, b.g), g2: mix(a.g2, b.g2), gasFlow: b.gasFlow,
    methane: { cap: a.methane.cap + (b.methane.cap - a.methane.cap) * t, leaked: a.methane.leaked + (b.methane.leaked - a.methane.leaked) * t } };
};

const SubsurfaceHero = ({ onNavigate }) => {
  const heroRef = useRef(null);
  const sectionRef = useRef(null);
  const yearRef = useRef(0);
  const initial = useMemo(() => heroInitialPlayback(siteReducedMotion()), []);
  const [run, setRun] = useState(null);
  const [year, setYear] = useState(initial.year);
  const [playing, setPlaying] = useState(initial.playing);
  const [speed, setSpeed] = useState(1);
  const [visible, setVisible] = useState(true);
  const [hidden, setHidden] = useState(() => document.hidden);
  const [exaggeration, setExaggeration] = useState(2);
  const [ship, setShip] = useState({ phase: 'away', p: 1 });
  // Two steps. Step 0 draws the identity, the sky colour and the section. Step 1 adds the sky decoration, the
  // sea, the platform and the carrier. Step 1 runs as a transition, so React time-slices it and the main
  // thread stays free for input and for the loader fade.
  const [step, setStep] = useState(0);
  const late = step >= 1;
  useEffect(() => {
    if (step < 1) React.startTransition(() => setStep(step + 1));
  }, [step]);
  useEffect(() => (late && !siteReducedMotion() ? heroPaceWatch() : undefined), [late]);
  // The first paint never waits for the network. The hero starts with the cache or the typical night, then applies the live weather.
  const [weather, setWeather] = useState(() => heroWeatherInitial(window));
  // The daylight follows the clock at the North Sea point: the first paint already has the right light.
  const [now, setNow] = useState(() => heroLightNow(window));
  const scene = useMemo(() => {
    const override = heroWeatherOverride(window.location && window.location.hash);
    return heroWeatherScene(weather, (override && override.moon) || heroMoonPhase(now), now);
  }, [weather, now]);
  useEffect(() => heroWeatherWatch(setWeather), []);
  useEffect(() => heroLightWatch(date => {
    const override = heroWeatherOverride(window.location && window.location.hash);
    if (override && override.weather) setWeather(override.weather);
    setNow(date);
  }), []);
  const shipRef = useRef(ship);
  // The 4D survey. The clock owns this ref: active, the pass time u, the clock factor, the survey year and the direction.
  // The leak flow and the injection flow read the factor from it. The state holds only the mounted pass.
  const surveyRef = useRef({ active: false, u: 0, factor: 1, year: 0, dir: 1 });
  const surveyCount = useRef(0);
  const [survey, setSurvey] = useState(null);
  // Real seconds since shut-in. The end state is the default: only a pass through year 30 during playback starts a fade.
  const shutRef = useRef(HERO_SHUTIN_SECONDS);
  const [shutSeconds, setShutSeconds] = useState(HERO_SHUTIN_SECONDS);
  // Under reduced motion the carrier's manoeuvres complete at once.
  const shipSeconds = useMemo(() => (siteReducedMotion() ? { arriving: 0, connecting: 0, filling: 0, disconnecting: 0, departing: 0 } : HERO_SHIP_SECONDS), []);
  yearRef.current = year;

  // The model runs once per page load, off the main thread when possible.
  useEffect(() => {
    const options = { years: HERO_YEARS };
    if (!window.Worker) {
      const timer = setTimeout(() => setRun(heroSimulateTimed(options)), 0);
      return () => clearTimeout(timer);
    }
    const worker = new Worker('./hero-simulation-worker.js?v=12');
    worker.onmessage = event => setRun(event.data);
    worker.onerror = () => setRun(heroSimulateTimed(options));
    worker.postMessage({ geology: heroGeology, options });
    return () => worker.terminate();
  }, []);

  // Playback stops while the hero is off-screen or the tab is hidden.
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    if (heroRef.current) observer.observe(heroRef.current);
    const onVisibility = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange', onVisibility); };
  }, []);

  // Vertical exaggeration of the rendered section (horizontal m/px over vertical m/px).
  useEffect(() => {
    const element = sectionRef.current;
    if (!element || !('ResizeObserver' in window)) return undefined;
    const sizes = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setExaggeration(HeroGeology.exaggeration(width, height));
    });
    sizes.observe(element);
    return () => sizes.disconnect();
  }, []);

  // A scrub, a restart or the end of the run cancels a pass at once.
  const cancelSurvey = () => {
    surveyRef.current = { active: false, u: 0, factor: 1, year: 0, dir: 1 };
    setSurvey(null);
  };
  // One start path for a pass: only the 4D button calls it. It sets a ref and one state only.
  // The image of a pass builds later, after the first painted frame, in the canvas.
  const startSurvey = at => {
    surveyRef.current = { active: true, u: 0, factor: 1, year: at, dir: heroSurveyDirection(surveyCount.current++) };
    setSurvey({ year: at, id: surveyCount.current });
  };
  // A pause stops the shut-in fade at once.
  useEffect(() => {
    if (!(late && heroShouldTick({ playing, visible, hidden })) && shutRef.current < HERO_SHUTIN_SECONDS) {
      shutRef.current = HERO_SHUTIN_SECONDS;
      setShutSeconds(HERO_SHUTIN_SECONDS);
    }
  }, [late, playing, visible, hidden]);

  // One clock drives the carrier and the model: injection years wait until the carrier is moored and connected.
  // The clock waits for the second step. A per-frame update would restart that transition at every frame.
  useEffect(() => {
    if (!late || !heroShouldTick({ playing, visible, hidden })) return undefined;
    let frameId = 0, last = 0;
    const tick = now => {
      // Each step draws the whole section again, so the clock makes 30 steps per second at most.
      if (last && now - last < Math.max(HERO_CLOCK_FRAME_MS, heroPace.ms)) { frameId = requestAnimationFrame(tick); return; }
      const dt = last ? Math.min(0.2, (now - last) / 1000) : 0;
      last = now;
      const injectionEnd = run ? run.injectionYears : 30;
      const injecting = yearRef.current < injectionEnd;
      // The carrier stays connected until the hose is empty.
      const nextShip = heroShipStep(shipRef.current, dt, injecting || shutRef.current < HERO_SHUTIN_SECONDS, shipSeconds);
      if (nextShip.phase !== shipRef.current.phase || nextShip.p !== shipRef.current.p) {
        shipRef.current = nextShip;
        setShip(nextShip);
      }
      if (run && heroCanAdvance(yearRef.current, injectionEnd, nextShip.phase)) {
        // The survey factor slows the model clock during a pass.
        const pass = surveyRef.current;
        const next = Math.min(HERO_YEARS, yearRef.current + dt * HeroGeology.yearsPerSecond(yearRef.current, injectionEnd) * speed * pass.factor);
        yearRef.current = next;
        setYear(next);
        if (next >= HERO_YEARS) { surveyRef.current = { active: false, u: 0, factor: 1, year: 0, dir: 1 }; setSurvey(null); setPlaying(false); return; }
      }
      // The pass time runs with the clock, so a pause, a hidden tab and a hero out of view freeze the pass.
      if (surveyRef.current.active) {
        const pass = surveyRef.current;
        pass.u += dt * speed;
        pass.factor = heroSurveyClock(pass.u);
        if (pass.u >= HERO_SURVEY_TOTAL) { surveyRef.current = { active: false, u: 0, factor: 1, year: 0, dir: 1 }; setSurvey(null); }
      }
      if (injecting && yearRef.current >= injectionEnd) shutRef.current = shipSeconds.arriving > 0 ? 0 : HERO_SHUTIN_SECONDS;
      else if (shutRef.current < HERO_SHUTIN_SECONDS) shutRef.current = Math.min(HERO_SHUTIN_SECONDS, shutRef.current + dt);
      setShutSeconds(shutRef.current);
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [late, run, playing, speed, visible, hidden, shipSeconds]);

  const frame = useMemo(() => (run ? heroFrameAt(run, year) : null), [run, year]);
  // The strongest leak of this run sets the scale of the droplet flow and of the band under the scrubber.
  const leakScale = useMemo(() => ({ peak: run ? run.faultFlow.reduce((max, v) => Math.max(max, v), 0) : 0 }), [run]);
  const firstLeakYears = useMemo(() => (run ? heroLeakFirstYears(run.faultFlow, run.faults, run.years) : []), [run]);
  // The methane that leaves its cap uses the same droplets, with its own flow, columns and tone.
  const gasScale = useMemo(() => (run ? { peak: run.gasFlow.reduce((max, v) => Math.max(max, v), 0), first: heroLeakFirstYears(run.gasFlow, run.faults, run.years) } : { peak: 0, first: [] }), [run]);
  const gasFrame = useMemo(() => (frame ? { faultFlow: frame.gasFlow, h: frame.g, h2: frame.g2 } : null), [frame]);
  // Full scale of the push bar for each fault: its largest buoyancy plus overpressure while it leaks, rounded up to a whole bar.
  // A fault that never leaks uses all years, and its seal limit, so that the whole bar stays in view.
  const pushScale = useMemo(() => (run ? HERO_FAULTS.map((fault, i) => {
    const cell = heroSection.faultCells[i][0], { distance } = heroSection.leak[i], sums = [];
    const leaks = firstLeakYears[i] >= 0;
    for (let y = 0; y <= run.years; y++) {
      if (!leaks || run.faultFlow[y * run.faults + i] > 0) sums.push(run.h[0][y * run.nodes + cell] * HeroGeology.BAR_PER_HEAD + HeroGeology.overpressure(distance, y, run.injectionYears));
    }
    if (!leaks) sums.push(heroGeology.faults[i].entryPressure);
    return heroLeakScaleBar(sums);
  }) : []), [run, firstLeakYears]);
  const injectionYears = run ? run.injectionYears : 30;
  const leak = useMemo(() => (frame ? HeroGeology.leakReadout(heroGeology, heroSection, frame, year, injectionYears) : null), [frame, year, injectionYears]);
  // No fault leaks, but the mobile CO2 touches one at the storage roof: the card shows the fault that holds.
  const hold = useMemo(() => (frame && !leak ? heroLeakHold(HERO_FAULTS.map((fault, i) => ({
    h: frame.h[heroSection.faultCells[i][0]], distance: heroSection.leak[i].distance, entry: heroGeology.faults[i].entryPressure,
  })), year, injectionYears, HeroGeology.BAR_PER_HEAD, HeroGeology.overpressure) : null), [frame, leak, year, injectionYears]);
  // A fault that starts to leak in playback reads "breaching" for 1.2 s. A scrub or a restart never starts it.
  const [breachFault, setBreachFault] = useState(-1);
  const flowsRef = useRef(null);
  const breachTimer = useRef(0);
  useEffect(() => {
    const flows = frame ? frame.faultFlow : null;
    const started = flows && playing ? heroLeakStarted(flowsRef.current, flows) : [];
    flowsRef.current = flows;
    if (!started.length) return;
    setBreachFault(started[0]);
    clearTimeout(breachTimer.current);
    breachTimer.current = setTimeout(() => setBreachFault(-1), HERO_BREACH_MS);
  }, [frame, playing]);
  useEffect(() => () => clearTimeout(breachTimer.current), []);
  const clearBreach = () => { clearTimeout(breachTimer.current); setBreachFault(-1); };
  // CO2 is in the pipes while the carrier is connected during the injection years; its flow follows the clock.
  // After shut-in the tubing stays filled: the pulses ease to a stop, then the core goes dim.
  const shut = heroShutIn(year, injectionYears, shutSeconds);
  const shutRate = 16 * HeroGeology.yearsPerSecond(injectionYears - 0.001, injectionYears) * speed;
  // Before the first year the CO2 fills the line at the speed of the pulses, so nothing jumps when the injection starts.
  const fill = year < injectionYears && ship.phase === 'filling' ? ship.p : 1;
  const flow = !run ? null : year < injectionYears ? (ship.phase === 'moored' ? heroFlowPhase(year)
    : ship.phase === 'filling' ? heroFlowPhase(year) - Math.round((1 - fill) * HERO_SHIP_SECONDS.filling * shutRate * 10) / 10 : null) : heroFlowPhase(injectionYears) + shut.travel * shutRate;
  const jumpShip = value => {
    shipRef.current = heroShipFor(value, injectionYears);
    setShip(shipRef.current);
    // A scrub sets the end state at once.
    shutRef.current = HERO_SHUTIN_SECONDS;
    setShutSeconds(HERO_SHUTIN_SECONDS);
  };
  const controls = {
    toggle: () => {
      if (!playing && yearRef.current >= HERO_YEARS) { setYear(0); cancelSurvey(); surveyCount.current = 0; }
      setPlaying(!playing);
    },
    scrub: value => { setYear(value); setPlaying(false); jumpShip(value); clearBreach(); cancelSurvey(); },
    restart: () => { setYear(0); setPlaying(true); clearBreach(); cancelSurvey(); surveyCount.current = 0; shutRef.current = HERO_SHUTIN_SECONDS; setShutSeconds(HERO_SHUTIN_SECONDS); },
    speed: () => setSpeed(s => (s === 1 ? 2 : s === 2 ? 4 : 1)),
    // A press starts a pass at the current year. A pass that runs, or a missing run, makes the press do nothing.
    survey: () => { if (run && !survey) startSurvey(yearRef.current); },
  };

  return (
    <section id="home" ref={heroRef} className="hero-scene" aria-labelledby="hero-name" data-visible={visible && !hidden ? 'true' : 'false'}
      style={{ '--hero-foam': scene.foam, ...scene.vars }}>
      <Sky weather={scene} late={step >= 1} />
      <HeroSection sectionRef={sectionRef} />
      <HeroPlume frame={frame} />
      {leakScale.peak > 0 && <HeroLeakFlow sectionRef={sectionRef} frame={frame} yearRef={yearRef} run={run} speed={speed} playing={playing} visible={visible} hidden={hidden}
        injectionYears={injectionYears} peak={leakScale.peak} firstYears={firstLeakYears} surveyRef={surveyRef} />}
      {gasScale.peak > 0 && <HeroLeakFlow gas sectionRef={sectionRef} frame={gasFrame} yearRef={yearRef} run={run} speed={speed} playing={playing} visible={visible} hidden={hidden}
        injectionYears={injectionYears} peak={gasScale.peak} firstYears={gasScale.first} surveyRef={surveyRef} />}
      <HeroWaterLive weather={scene} wellXPct={heroGeology.wellXPct} visible={visible} hidden={hidden} />
      <HeroOverlay />
      <HeroWell flow={flow} dim={shut.dim} fill={heroLineFill(fill, 'well')} />
      <HeroWater geology={heroGeology} faults={HERO_FAULTS} flow={flow} dim={shut.dim} fill={heroLineFill(fill, 'water')} />
      <HeroInjectionFlow sectionRef={sectionRef} injecting={!!run && year < injectionYears && ship.phase === 'moored'} speed={speed} playing={playing} visible={visible} hidden={hidden} surveyRef={surveyRef} />
      {survey && <HeroSurvey key={survey.id} sectionRef={sectionRef} run={run} surveyRef={surveyRef} year={survey.year} playing={playing} visible={visible} hidden={hidden} speed={speed} />}
      {late && <SurfaceSite geology={heroGeology} flow={flow} hose={shut.hose} dim={shut.dim} fill={fill} cargo={heroShipCargo(year, injectionYears)} ship={ship} />}
      <HeroLabels />
      <HeroLeakReadout frame={frame} card={leak || hold} breachFault={breachFault} pushScale={pushScale} />
      <Identity onNavigate={onNavigate} />
      <HeroPlayer year={year} playing={playing} speed={speed} frame={frame} run={run} injectionYears={injectionYears} leak={leak}
        ship={ship.phase} exaggeration={exaggeration} controls={controls} weather={scene} surveyOn={!!survey} />
    </section>
  );
};

/* =====================================================
   Section — rock units, bedding and textures (static per page load)
   ===================================================== */
const HeroSection = React.memo(({ sectionRef }) => {
  const AQUIFER_PATH = HERO_PATHS.underburden;
  // Fine bedding is decoration: draw it once the hero has painted.
  const [detail, setDetail] = useState(false);
  useEffect(() => {
    const show = () => setDetail(true);
    const idle = window.requestIdleCallback;
    const id = idle ? idle(show, { timeout: 1200 }) : window.setTimeout(show, 200);
    return () => (idle ? window.cancelIdleCallback(id) : window.clearTimeout(id));
  }, []);
  // The marks in the rock are drawn for the size of the section in px, in steps of 40 px.
  const [size, setSize] = useState([1440, 300]);
  useEffect(() => {
    const element = sectionRef.current;
    const sizes = new ResizeObserver(() => {
      const next = [element.clientWidth, element.clientHeight].map(value => Math.max(200, Math.round(value / 40) * 40));
      setSize(previous => (next.every((value, i) => value === previous[i]) ? previous : next));
    });
    sizes.observe(element);
    return () => sizes.disconnect();
  }, []);
  return (
    <svg ref={sectionRef} className="hero-svg hero-svg--rock" viewBox="0 0 1000 580" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <clipPath id="hero-in-sand-0"><path d={HERO_PATHS.overlying} /></clipPath>
        <clipPath id="hero-in-sand-1"><path d={HERO_PATHS.storage} /></clipPath>
        {/* The rock gets darker with depth. */}
        <linearGradient id="hero-depth-shade" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#060b16" stopOpacity="0" /><stop offset="1" stopColor="#060b16" stopOpacity=".3" />
        </linearGradient>
        <clipPath id="hero-lower-rock"><path d={AQUIFER_PATH}/></clipPath>
        <linearGradient id="hero-descent-bridge" x1="0" y1="515" x2="0" y2="580" gradientUnits="userSpaceOnUse">
          <stop stopColor="#1c2a40" stopOpacity="0"/><stop offset="1" stopColor="#1c2a40"/>
        </linearGradient>
      </defs>
      <rect width="1000" height="580" className="hero-rock--over" />
      <path d={HERO_PATHS.caprock} className="hero-rock--cap" />
      <HeroBeds beds={heroStack.seals} />
      <path d={AQUIFER_PATH} className="hero-rock--base" />
      <g clipPath="url(#hero-lower-rock)"><HeroBeds beds={heroStack.under} /></g>
      {[HERO_PATHS.overlying, HERO_PATHS.storage].map((d, i) => (
        <g key={i} clipPath={`url(#hero-in-sand-${i})`}>
          <path d={d} className="hero-rock--sand" />
          <HeroBeds beds={i ? heroStack.storage : heroStack.overlying} />
        </g>
      ))}
      {detail && <HeroRockDetail wide={size[0]} tall={size[1]} />}
      <rect width="1000" height="580" fill="url(#hero-depth-shade)" />
      {/* A light line on the outline of each aquifer. It shows where the seal starts. */}
      {[HERO_PATHS.overlying, HERO_PATHS.storage].map((d, i) => <path key={i} d={d} className="hero-sand-edge" fill="none" vectorEffect="non-scaling-stroke" />)}
      {/* Over the grain and the bedding, so the picture ends in one plain colour. The descent starts with the same colour. */}
      <g clipPath="url(#hero-lower-rock)">
        <rect width="1000" height="590" fill="url(#hero-descent-bridge)"/>
      </g>
      {/* Each fault's damage zone through the caprock: grey while it seals. */}
      {HERO_FAULTS.map((fault, i) => <line key={i} x1={fault.from.x} y1={fault.from.y} x2={fault.to.x} y2={fault.to.y}
        className="hero-fault-zone" vectorEffect="non-scaling-stroke" />)}
    </svg>
  );
});

const HeroBeds = ({ beds }) => beds.map(({ d, fill }, i) => <path key={i} d={d} fill={fill} className="hero-bed" vectorEffect="non-scaling-stroke" />);

// The rock detail: the grain of real rock, light on the top of each bed, shade on its floor and the pattern of the rock.
// It is built once for each size of the section, independent of simulation frames.
const HeroRockDetail = React.memo(({ wide, tall }) => {
  const ux = 1000 / wide, uy = 580 / tall;
  const photo = { sandstone: 'sandstone', chalk: 'limestone', limestone: 'limestone', shale: 'shale', siltstone: 'siltstone', gravel: 'siltstone' };
  const zones = [heroStack.seals, heroStack.under, heroStack.overlying, heroStack.storage];
  // Only the part of the seals above and below the overlying aquifer shows, and the underburden starts at the storage floor.
  const beds = zones.flatMap((list, zone) => list.map((bed, i) => ({ ...bed, zone, key: `${zone}-${i}`, seed: zone * 20 + i })));
  const line = tables => heroBlocks.line(tables);
  const cracks = heroBlocks.lines.flatMap((fault, n) => Array.from({ length: Math.round(tall / 7) }, (_, k) => {
    const random = i => heroRandom(k * 7 + n * 131 + i), y = (k + random(0)) * 7 * uy, off = (random(1) - 0.5) ** 3 * 150, reach = (5 + random(2) * 11);
    const x = fault.x + fault.s * y + off * ux, lean = (fault.s / ux * uy + (random(3) - 0.5) * 0.7) * reach;
    return y < 20 || y > 520 ? '' : `M${heroFixed(x)} ${heroFixed(y)}l${heroFixed(lean * ux)} ${heroFixed(reach * uy)}`;
  })).join('');
  return <g data-layer="geology-texture">
    <defs>
      <filter id="hero-grey" colorInterpolationFilters="sRGB"><feColorMatrix type="saturate" values="0" /></filter>
      {/* The photo and its three mirror images make a tile with no seam. */}
      {[...new Set(Object.values(photo))].map(name => (
        <pattern key={name} id={`hero-photo-${name}`} width="840" height="840" patternUnits="userSpaceOnUse" patternTransform={`scale(${ux} ${uy})`}>
          {[[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([a, b]) => <image key={`${a}${b}`} filter="url(#hero-grey)" href={`./assets/geology-${name}.webp?v=3`} width="421" height="421" preserveAspectRatio="none" transform={`translate(${a < 0 ? 840 : 0} ${b < 0 ? 840 : 0}) scale(${a} ${b})`} />)}
        </pattern>
      ))}
      {beds.map(bed => <clipPath key={bed.key} id={`hero-bed-${bed.key}`}><path d={bed.clip} /></clipPath>)}
      <mask id="hero-seal-window" maskUnits="userSpaceOnUse" x="0" y="0" width="1000" height="590">
        <rect width="1000" height="590" fill="white" /><path d={HERO_PATHS.overlying} fill="black" />
      </mask>
    </defs>
    {zones.map((_, zone) => (
      <g key={zone} mask={zone === 0 ? 'url(#hero-seal-window)' : undefined}>
        {beds.filter(bed => bed.zone === zone).map(bed => (
          <g key={bed.key} clipPath={`url(#hero-bed-${bed.key})`} data-rock={bed.rock}>
            {/* The tone is in the same group as the photo, so the photo blends with it. */}
            <path d={bed.d} fill={bed.fill} />
            <path d={bed.clip} fill={`url(#hero-photo-${photo[bed.rock]})`} className="hero-bed-photo" />
            {heroBedMarks(bed, bed.seed, wide, tall).map((mark, i) => <path key={i} d={mark.d} fill={mark.fill || 'none'} fillOpacity={mark.fill ? mark.opacity : undefined}
              stroke={mark.stroke} strokeOpacity={mark.stroke ? mark.opacity : undefined} strokeWidth={mark.width} strokeDasharray={mark.dash} vectorEffect="non-scaling-stroke" />)}
            <path d={`M${heroTrace(line(bed.floor))}`} className="hero-bed-shade" vectorEffect="non-scaling-stroke" />
            <path d={`M${heroTrace(line(bed.top))}`} className="hero-bed-light" vectorEffect="non-scaling-stroke" />
          </g>
        ))}
      </g>
    ))}
    {/* Small cracks in the damage zone beside each fault. */}
    <path d={cracks} fill="none" stroke="#0a1222" strokeOpacity=".28" strokeWidth=".9" vectorEffect="non-scaling-stroke" />
  </g>;
});

/* =====================================================
   Plume — CO2 in the simulator's class colours, redrawn per frame
   ===================================================== */
const HeroPlume = ({ frame }) => {
  if (!frame) return null;
  const storage = heroPlumePaths(heroStorageEdges, frame.h, frame.hMax, frame.g);
  const overlying = heroPlumePaths(heroOverlyingEdges, frame.h2, frame.h2Max, frame.g2);
  const gas = heroPlumePaths(heroStorageEdges, frame.g, frame.g), gasUp = heroPlumePaths(heroOverlyingEdges, frame.g2, frame.g2);
  return (
    <svg className="hero-svg hero-svg--plume" viewBox="0 0 1000 580" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <clipPath id="hero-in-storage"><path d={HERO_PATHS.storage} /></clipPath>
        <clipPath id="hero-in-overlying"><path d={HERO_PATHS.overlying} /></clipPath>
        <pattern id="hero-residual" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="6" height="6" className="hero-fill--residual-soft" /><rect width="2" height="6" className="hero-fill--residual" />
        </pattern>
        <pattern id="hero-leaked-residual" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="6" height="6" className="hero-fill--leaked-soft" /><rect width="2" height="6" className="hero-fill--leaked" />
        </pattern>
        <linearGradient id="hero-mobile" x1="0" x2="0" y1="0" y2="1">
          <stop className="hero-stop--free-glow" /><stop offset="1" className="hero-stop--free" />
        </linearGradient>
        <linearGradient id="hero-leaked" x1="0" x2="0" y1="0" y2="1">
          <stop className="hero-stop--leaked-glow" /><stop offset="1" className="hero-stop--leaked" />
        </linearGradient>
        {/* Methane: the pale straw tone and the small bubbles of the gas fields in the rock below. */}
        <pattern id="hero-gas" width="30" height="22" patternUnits="userSpaceOnUse" patternTransform={`scale(${heroFixed(0.7e4 / window.innerWidth * 10) / 100} ${heroFixed(1.24e4 / window.innerHeight * 10) / 100})`}>
          <path d="M3.8 6a2.200 2.200 0 1 0 4.400 0a2.200 2.200 0 1 0-4.400 0M16.600 4a1.400 1.400 0 1 0 2.800 0a1.400 1.400 0 1 0-2.800 0M22.600 13a2.400 2.400 0 1 0 4.800 0a2.400 2.400 0 1 0-4.800 0M10.400 15a1.600 1.600 0 1 0 3.200 0a1.600 1.600 0 1 0-3.200 0" fill="none" stroke="#fff6df" strokeOpacity=".7" strokeWidth=".8" />
        </pattern>
      </defs>
      {[[gas, 'storage', 'methane-cap'], [gasUp, 'overlying', 'methane-leaked']].map(([paths, layer, name]) => paths && (
        <g key={name} clipPath={`url(#hero-in-${layer})`} data-layer={name}>
          <path d={paths.mobile} className="hero-gas" /><path d={paths.mobile} fill="url(#hero-gas)" />
          <path d={paths.contact} className="hero-contact hero-contact--gas" fill="none" vectorEffect="non-scaling-stroke" />
        </g>
      ))}
      {storage && <g clipPath="url(#hero-in-storage)" data-layer="storage-plume">
        <path d={storage.residual} fill="url(#hero-residual)" />
        <path d={storage.mobile} fill="url(#hero-mobile)" />
        <path d={storage.contact} className="hero-contact" fill="none" vectorEffect="non-scaling-stroke" />
      </g>}
      {overlying && <g clipPath="url(#hero-in-overlying)" data-layer="leaked-plume">
        <path d={overlying.residual} fill="url(#hero-leaked-residual)" />
        <path d={overlying.mobile} fill="url(#hero-leaked)" />
        <path d={overlying.contact} className="hero-contact hero-contact--leaked" fill="none" vectorEffect="non-scaling-stroke" />
      </g>}
    </svg>
  );
};

/* =====================================================
   Leak flow — CO2 droplets along each leaking fault, on one canvas at true pixel scale
   ===================================================== */
const HERO_LEAK_JUMP = 50;        // a step of more than this many years is a jump (scrub, restart)
const HERO_LEAK_FRAME_MS = 30;    // the loop skips a frame that comes sooner than this (about 30 fps at 60 Hz)
const HERO_LEAK_WARM_STEP = 1 / 30;
const HERO_LEAK_WARM_STEPS = 120; // 4 s of updates, so that a stream shows at once
const HERO_LEAK_ONSET = 0.9;      // seconds: the band fills for 0.8 s, the ring fades for 0.9 s
const HERO_LEAK_AMBER = '255,181,71';
const HERO_GAS_DROPS = 26;        // the methane rises in the slow injection years, so one droplet is a smaller volume
const heroLeakFx = v => Math.round(v * 100) / 100;

// Paint one droplet: a soft round head, a faint halo and a tapered trail of the last positions.
const HERO_LEAK_GAS = '250,234,194'; // methane
const heroLeakDrawDrop = (ctx, q, gas = false) => {
  const l = q.l;
  if (l.a <= 0.01) return;
  const rgb = gas ? HERO_LEAK_GAS : heroLeakTail(l), h = q.h, n = h.length;
  ctx.lineCap = 'round';
  for (let i = 1; i < n; i++) {
    const k = i / (n - 1);
    ctx.strokeStyle = `rgba(${rgb},${heroLeakFx(l.a * 0.5 * k * k)})`;
    ctx.lineWidth = l.R * 1.6 * k;
    ctx.beginPath(); ctx.moveTo(h[i - 1][0], h[i - 1][1]); ctx.lineTo(h[i][0], h[i][1]); ctx.stroke();
  }
  ctx.globalAlpha = l.a * 0.16;
  ctx.fillStyle = `rgb(${rgb})`;
  ctx.beginPath(); ctx.arc(l.x, l.y, l.R * 2.6, 0, 6.2832); ctx.fill();
  ctx.globalAlpha = l.a;
  ctx.fillStyle = gas ? '#fff6df' : heroLeakHead(l);
  ctx.beginPath(); ctx.arc(l.x, l.y, l.R, 0, 6.2832); ctx.fill();
  ctx.globalAlpha = 1;
};

// The engine owns the droplets of each fault. React never sees them.
// tick() moves them in real time x speed while the hero clock advances. paint() draws one still frame.
const heroLeakEngine = canvas => {
  const ctx = canvas.getContext('2d');
  const size = { w: 0, h: 0, sx: 1, sy: 1, ox: 0, oy: 0 };
  const faults = HERO_FAULTS.map(() => ({ rand: null, drops: [], carry: 0, on: false, done: false, onset: 0, geo: null, box: null }));
  let lastYear = -1, lastRun = null, boxes = [];

  const roofLine = layer => x => {
    const k = heroLeakClamp(x / size.w * 200, 0, 200), a = Math.floor(k), b = Math.min(200, a + 1);
    return heroLeakLerp(layer.roofR[a], layer.roofR[b], k - a) / 580 * size.h;
  };
  const storageRoof = roofLine(heroStorage), overlyingRoof = roofLine(heroOverlying);
  const cellOf = x => Math.max(0, Math.min(200, Math.floor(x / size.w * 200)));

  // Fault geometry in pixels: section units map to x = vx / 1000 * width and y = vy / 580 * height.
  const geometry = () => faults.forEach((f, i) => {
    const fault = HERO_FAULTS[i];
    const pt = point => [point.x / 1000 * size.w, point.y / 580 * size.h];
    const from = pt(fault.from), to = pt(fault.to);
    const capLen = Math.max(1, Math.hypot(to[0] - from[0], to[1] - from[1]));
    const u = [(to[0] - from[0]) / capLen, (to[1] - from[1]) / capLen];
    const riseEnd = heroLeakRiseEnd(from, to, fault.rise.y / 580 * size.h);
    const xs = [from[0], to[0], riseEnd[0]];
    f.geo = { from, to, u, n: [-u[1], u[0]], capLen, riseEnd, roofAt: overlyingRoof };
    f.box = { x: Math.min(...xs) - 84, y: Math.min(to[1], riseEnd[1]) - 18, w: Math.max(...xs) - Math.min(...xs) + 168, h: from[1] - Math.min(to[1], riseEnd[1]) + 56 };
  });

  // The storage plume beside the fault: the side with more mobile CO2, and its columns 4-28 px from the entry point.
  const gatherOf = (i, frame) => {
    const { from } = faults[i].geo, c = heroSection.faultCells[i][0];
    let left = 0, right = 0;
    for (let j = 1; j <= 4; j++) { left += frame.h[Math.max(0, c - j)]; right += frame.h[Math.min(200, c + j)]; }
    const side = right >= left ? 1 : -1, cols = [];
    for (let k = 4; k <= 28; k += 2) {
      const x = from[0] + side * k, cell = cellOf(x);
      if (frame.h[cell] > 0.002) cols.push([x, frame.h[cell] * HERO_UNIT / 580 * size.h]);
    }
    return { side, cols };
  };
  // The leaked pool: how far it reaches each way from the fault, in pixels, and the side that reaches further.
  const poolOf = (i, frame) => {
    const c = heroSection.faultCells[i][1], cell = size.w / 200, reach = [0, 0];
    [-1, 1].forEach((dir, d) => {
      for (let k = 0; k <= 100; k++) {
        const j = c + dir * k;
        if (j < 0 || j > 200 || frame.h2[j] <= 0.002) break;
        reach[d]++;
      }
    });
    return { side: reach[1] >= reach[0] ? 1 : -1, reach: Math.max(reach[0], reach[1]) * cell };
  };

  const spawn = (f, gather, pool) => {
    const { rand, geo } = f, { from, to, capLen, riseEnd } = geo;
    let s0;
    if (gather.cols.length) {
      const [x, hPx] = gather.cols[Math.floor(rand() * gather.cols.length)];
      s0 = [x + (rand() - 0.5) * 1.6, storageRoof(x) + Math.min(1.2 + rand() * 3.8, Math.max(0.5, hPx))];
    } else s0 = [from[0] + gather.side * 4, from[1] + 1 + rand() * 2];
    const mul = 0.65 + 0.7 * rand();
    const spreadLen = heroLeakSpreadLength(pool.reach, rand());
    const p = { st: 0, t: 0, s0, mul, side: pool.side, spreadLen, riseEnd, h: [], l: null,
      phi: rand() * 6.283, phi2: rand() * 6.283, r: 1.15 + 0.75 * rand() };
    p.dur = [Math.max(0.35, Math.hypot(from[0] - s0[0], from[1] - s0[1]) / (16 * mul)), capLen / (26 * mul),
      Math.max(0.3, Math.hypot(riseEnd[0] - to[0], riseEnd[1] - to[1]) / (24 * mul)), spreadLen / (17 * mul)];
    f.drops.push(p);
  };
  // dt moves the droplets, dtEmit counts new ones. The history of a droplet grows only while it moves.
  const update = (i, frame, dt, dtEmit, rate) => {
    const f = faults[i];
    f.carry += rate * dtEmit;
    if (f.carry >= 1 && f.drops.length < HERO_LEAK_MAX_DROPS) {
      const gather = gatherOf(i, frame), pool = poolOf(i, frame);
      while (f.carry >= 1 && f.drops.length < HERO_LEAK_MAX_DROPS) { spawn(f, gather, pool); f.carry -= 1; }
    }
    if (f.carry > 1) f.carry = 1;
    for (let n = f.drops.length - 1; n >= 0; n--) {
      const p = f.drops[n];
      p.t += dt / p.dur[p.st];
      while (p.t >= 1 && p.st < 4) { p.t -= 1; p.st++; if (p.st < 4) p.t *= p.dur[p.st - 1] / p.dur[p.st]; }
      if (p.st >= 4) { f.drops.splice(n, 1); continue; }
      p.l = heroLeakLook(p, f.geo);
      p.h.push([p.l.x, p.l.y]);
      if (p.h.length > 7) p.h.shift();
    }
  };

  // Bring the droplets of every fault in line with the frame. mode: 'jump' starts again, 'tick' moves, 'still' only keeps up.
  const advance = (L, year, mode, dt) => {
    const frame = L.frame;
    if (!frame) return;
    faults.forEach((f, i) => {
      if (!(L.firstYears[i] >= 0 && year >= L.firstYears[i])) f.done = false;
      const flow = frame.faultFlow[i] || 0;
      if (mode === 'jump') { f.rand = heroLeakRandom(7 + i); f.drops.length = 0; f.carry = 0; f.on = false; }
      if (flow <= 0) { f.drops.length = 0; f.carry = 0; f.on = false; return; }
      const rate = heroLeakRate(flow, L.peak, HeroGeology.yearsPerSecond(year, L.injectionYears) * (L.gas ? HERO_GAS_DROPS : 1), L.speed);
      if (!f.on) {
        f.on = true;
        if (mode === 'tick' && !f.done && !L.reduced) f.onset = 0;
        else {
          // A scrub, a restart or a reduced-motion view: no fill and no ring, and a steady stream at once.
          f.done = true;
          for (let n = 0; n < HERO_LEAK_WARM_STEPS; n++) update(i, frame, HERO_LEAK_WARM_STEP * L.speed, HERO_LEAK_WARM_STEP, rate);
        }
      }
      if (mode !== 'tick') return;
      if (!f.done) { f.onset += dt; if (f.onset >= HERO_LEAK_ONSET) f.done = true; }
      // The survey factor cuts the emission: one droplet is one fixed leaked volume, and a pass runs fewer model years per second.
      update(i, frame, dt * L.speed, dt * L.surveyRef.current.factor, f.done || f.onset > 0.45 ? rate : 0);
    });
  };

  // Clear only the boxes round the fault paths, then draw the damage zones, the start marks and the droplets.
  const draw = L => {
    const frame = L.frame;
    const live = frame ? faults.filter((f, i) => f.on && f.geo && (frame.faultFlow[i] || 0) > 0) : [];
    if (!live.length && !boxes.length) return;
    ctx.setTransform(size.sx, 0, 0, size.sy, -size.ox * size.sx, -size.oy * size.sy);
    boxes.forEach(b => ctx.clearRect(b.x, b.y, b.w, b.h));
    boxes = live.map(f => f.box);
    boxes.forEach(b => ctx.clearRect(b.x, b.y, b.w, b.h));
    const tone = L.gas ? HERO_LEAK_GAS : HERO_LEAK_AMBER;
    live.forEach(f => {
      const { from, to } = f.geo, i = faults.indexOf(f);
      const strength = Math.sqrt(Math.min(1, (frame.faultFlow[i] || 0) / L.peak));
      const e = f.done ? 1 : heroLeakEase(f.onset / 0.8);
      const x = heroLeakLerp(from[0], to[0], e), y = heroLeakLerp(from[1], to[1], e);
      ctx.lineCap = 'round';
      ctx.strokeStyle = `rgba(${tone},${heroLeakFx(0.2 + 0.25 * strength)})`;
      ctx.lineWidth = 4.5;
      ctx.beginPath(); ctx.moveTo(from[0], from[1]); ctx.lineTo(x, y); ctx.stroke();
      ctx.strokeStyle = `rgba(${tone},0.9)`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(from[0], from[1]); ctx.lineTo(x, y); ctx.stroke();
      if (!f.done) {
        const r = heroLeakClamp(f.onset / HERO_LEAK_ONSET);
        ctx.strokeStyle = `rgba(${tone},${heroLeakFx(0.9 * (1 - r))})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(from[0], from[1], 3 + 15 * heroLeakEase(r), 0, 6.2832); ctx.stroke();
      }
      f.drops.forEach(q => { if (q.l) heroLeakDrawDrop(ctx, q, L.gas); });
    });
  };

  // Classify a step of the year: a jump goes back or far forward, or follows a new run.
  const classify = (L, year) => {
    const dy = year - lastYear;
    const jumped = lastYear < 0 || dy < 0 || dy > HERO_LEAK_JUMP || L.run !== lastRun;
    lastYear = year;
    lastRun = L.run;
    return { jumped, moving: dy > 1e-9 };
  };

  return {
    // width and height are the size of the section in CSS pixels. The canvas covers only the union of the boxes of the faults that leak in this run.
    resize(width, height, ratio, L) {
      size.w = width; size.h = height;
      geometry();
      const used = faults.filter((f, i) => L && L.firstYears[i] >= 0).map(f => f.box);
      const x0 = Math.max(0, Math.floor(Math.min(...used.map(b => b.x)))), y0 = Math.max(0, Math.floor(Math.min(...used.map(b => b.y))));
      const x1 = Math.min(width, Math.ceil(Math.max(...used.map(b => b.x + b.w)))), y1 = Math.min(height, Math.ceil(Math.max(...used.map(b => b.y + b.h))));
      const cw = Math.max(1, x1 - x0), ch = Math.max(1, y1 - y0);
      canvas.width = Math.max(1, Math.round(cw * ratio));
      canvas.height = Math.max(1, Math.round(ch * ratio));
      canvas.style.left = `${x0}px`;
      canvas.style.top = `calc(var(--hero-surface) + ${y0}px)`;
      canvas.style.width = `${cw}px`;
      canvas.style.height = `${ch}px`;
      size.sx = canvas.width / cw; size.sy = canvas.height / ch; size.ox = x0; size.oy = y0;
      boxes = [];
      lastYear = -1;
      if (L) this.paint(L);
    },
    tick(L, dt) {
      if (!size.w) return;
      const year = L.yearRef.current, { jumped, moving } = classify(L, year);
      advance(L, year, jumped ? 'jump' : moving ? 'tick' : 'still', dt);
      draw(L);
    },
    paint(L) {
      if (!size.w) return;
      const year = L.yearRef.current, { jumped } = classify(L, year);
      advance(L, year, jumped ? 'jump' : 'still', 0);
      draw(L);
    },
  };
};

// One canvas over the section. The loop runs only while a fault leaks, playback runs, the hero is in view and the tab is visible.
// It reads the frame, the year, the speed and the run through refs, so React does not render for each droplet.
const HeroLeakFlow = ({ sectionRef, frame, yearRef, run, speed, playing, visible, hidden, injectionYears, peak, firstYears, surveyRef, gas = false }) => {
  const canvasRef = useRef(null);
  const engineRef = useRef(null);
  const reduced = useMemo(() => siteReducedMotion(), []);
  const leaking = !!frame && frame.faultFlow.some(v => v > 0);
  const running = !reduced && leaking && heroShouldTick({ playing, visible, hidden });
  const live = useRef(null);
  live.current = { frame, yearRef, run, speed, injectionYears, peak, firstYears, reduced, surveyRef, gas };

  useEffect(() => {
    const canvas = canvasRef.current;
    const engine = heroLeakEngine(canvas);
    engineRef.current = engine;
    // The canvas box depends on the section size, so the observer watches the section.
    const section = sectionRef.current;
    const fit = () => {
      const { width, height } = section.getBoundingClientRect();
      if (width && height) engine.resize(width, height, Math.min(2, window.devicePixelRatio || 1), live.current);
    };
    fit();
    if (!('ResizeObserver' in window)) return () => { engineRef.current = null; };
    const sizes = new ResizeObserver(fit);
    sizes.observe(section);
    return () => { sizes.disconnect(); engineRef.current = null; };
  }, []);

  useEffect(() => {
    if (!running) return undefined;
    let frameId = 0, last = 0;
    const tick = now => {
      frameId = requestAnimationFrame(tick);
      // The loop draws at 30 fps at most: a smaller canvas upload for the same look.
      if (last && now - last < HERO_LEAK_FRAME_MS) return;
      if (last && now - last < heroPace.ms) return;
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      if (engineRef.current) engineRef.current.tick(live.current, dt);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [running]);

  // Pause, scrub and reduced motion: one still frame whenever the frame changes.
  useEffect(() => {
    if (!running && engineRef.current) engineRef.current.paint(live.current);
  }, [frame, run, running]);

  return <canvas ref={canvasRef} className="hero-leak-flow" aria-hidden="true" />;
};

/* =====================================================
   Overlay — ground surface and the fault traces
   ===================================================== */
const HeroOverlay = React.memo(() => (
  <svg className="hero-svg hero-svg--overlay" viewBox="0 0 1000 580" preserveAspectRatio="none" aria-hidden="true">
    {/* The fault fades out in the underburden, where its throw dies out. */}
    <defs><linearGradient id="hero-fault-fade" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="560">
      <stop stopColor="#e6edf3" stopOpacity=".12" /><stop offset=".15" stopColor="#e6edf3" stopOpacity=".42" /><stop offset=".6" stopColor="#e6edf3" stopOpacity=".34" /><stop offset="1" stopColor="#e6edf3" stopOpacity="0" />
    </linearGradient></defs>
    <line x1="0" y1="0.5" x2="1000" y2="0.5" className="hero-surface-line" vectorEffect="non-scaling-stroke" />
    {HERO_FAULTS.map((fault, i) => (
      <line key={i} x1={fault.top.x} y1={fault.top.y} x2={fault.bottom.x} y2={fault.bottom.y} className="hero-fault" vectorEffect="non-scaling-stroke" />
    ))}
  </svg>
));

/* =====================================================
   Well — a pixel-true strip over the section: x in px about the well, y in section units
   ===================================================== */
const HERO_WELL = heroWellLayout(heroStorage.roofR[heroSection.wellCell], heroSection.wellBottom);
const HeroWell = React.memo(({ flow, dim = 0, fill = 1 }) => {
  const { packer, perforations, td } = HERO_WELL;
  const bore = `M0 0V${heroFixed(td)}`, filled = fill < 1 ? `M0 0V${heroFixed(td * fill)}` : bore;
  return (
    <svg className="hero-well" viewBox="-40 0 80 580" preserveAspectRatio="none" aria-hidden="true" style={{ left: `${heroGeology.wellXPct}%` }}>
      <defs>
        {/* Soft pulses that repeat down the tubing; the clock slides them. */}
        <linearGradient id="hero-well-flow" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="32" spreadMethod="repeat"
          gradientTransform={`translate(0 ${flow || 0})`}>
          <stop stopColor="#fff" stopOpacity="0" /><stop offset=".72" stopColor="#fff" stopOpacity=".9" /><stop offset=".86" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* Production casing to TD and surface casing to the axis break, each a light wall round a dark bore. */}
      <path d={bore} className="hero-well__casing" vectorEffect="non-scaling-stroke" />
      <path d={bore} className="hero-well__bore" vectorEffect="non-scaling-stroke" />
      <path d="M0 0V28" className="hero-well__casing hero-well__casing--surface" vectorEffect="non-scaling-stroke" />
      <path d="M0 0V28" className="hero-well__bore hero-well__bore--surface" vectorEffect="non-scaling-stroke" />
      <path d={`M-5 ${heroFixed(packer)}H5`} className="hero-well__packer" vectorEffect="non-scaling-stroke" />
      <path d={perforations.map(y => `M-3.5 ${y}h-3M3.5 ${y}h3`).join('')} className="hero-well__perforations" vectorEffect="non-scaling-stroke" />
      {flow !== null && fill > 0 && <g className="hero-well__flow" style={heroShutStyle(dim)}>
        <path d={filled} className="hero-well__co2" vectorEffect="non-scaling-stroke" style={heroShutCore(dim)} />
        {dim < 1 && <path d={filled} className="hero-well__pulse" stroke="url(#hero-well-flow)" vectorEffect="non-scaling-stroke" opacity={heroSiteRound(1 - dim)} />}
      </g>}
    </svg>
  );
});

/* =====================================================
   Injection flow — CO2 droplets that leave the perforations, on one small canvas at true pixel scale
   ===================================================== */
const HERO_INJ_RATE = 16;       // droplets per second at 1x
const HERO_INJ_MAX = 90;       // live droplets
const HERO_INJ_BOX = 150;      // px, the reach of the jets on both sides of the well
const HERO_INJ_SEED = 11;
// One droplet leaves a perforation as a jet, goes up to 52 px into the aquifer, bends up because CO2 is lighter than
// brine, and fades into the plume.
const heroInjSpawn = (rand, perforations, cx) => {
  // The plume is a cone, so the jets are short at the bottom of the well and long under the caprock.
  const row = Math.floor(rand() * perforations.length), reach = 1 - 0.8 * row / Math.max(1, perforations.length - 1);
  const side = rand() < 0.5 ? -1 : 1, length = (16 + 36 * rand()) * reach;
  const dx = side * length * (0.6 + 0.3 * rand());
  return { x0: cx + side * 6.5, y0: perforations[row], dx,
    dy: -Math.min(Math.sqrt(length * length - dx * dx), perforations[row] - perforations[0] + 4), // the caprock stops the rise
   
    t: 0, dur: 1.1 + 0.9 * rand(), r: 1.3 + 0.9 * rand(), h: [], l: null };
};
const heroInjLook = p => {
  const e = heroLeakEase(p.t);
  return { x: p.x0 + p.dx * e, y: p.y0 + p.dy * p.t * p.t, c: 'green', k: 0, R: p.r * (1 - 0.3 * p.t),
    a: 0.9 * heroLeakClamp(p.t / 0.12) * (1 - heroLeakClamp((p.t - 0.4) / 0.6)) };
};
const heroInjectionEngine = canvas => {
  const ctx = canvas.getContext('2d');
  let drops = [], carry = 0, geo = null, drawn = false;
  const rand = heroLeakRandom(HERO_INJ_SEED);
  const size = { sx: 1, sy: 1 };
  return {
    // width and height are the size of the section in CSS pixels. The canvas covers the perforated interval only.
    resize(width, height, ratio) {
      const { perforations, td } = HERO_WELL, unit = height / 580;
      const x0 = Math.round(width * heroGeology.wellXPct / 100 - HERO_INJ_BOX / 2);
      const y0 = Math.max(0, Math.floor(perforations[0] * unit - 22)), y1 = Math.ceil(td * unit + 6);
      const ch = Math.max(1, y1 - y0);
      canvas.width = Math.round(HERO_INJ_BOX * ratio);
      canvas.height = Math.max(1, Math.round(ch * ratio));
      canvas.style.left = `${x0}px`;
      canvas.style.top = `calc(var(--hero-surface) + ${y0}px)`;
      canvas.style.width = `${HERO_INJ_BOX}px`;
      canvas.style.height = `${ch}px`;
      size.sx = canvas.width / HERO_INJ_BOX; size.sy = canvas.height / ch;
      geo = { cx: HERO_INJ_BOX / 2, ys: perforations.map(y => y * unit - y0) };
      drops = []; carry = 0; drawn = false;
    },
    count: () => drops.length,
    clear() {
      drops = []; carry = 0;
      if (drawn) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); drawn = false; }
    },
    // emit is false after shut-in: no new droplets start and the live ones finish.
    // emitScale is the survey factor. It cuts the emission only, and the droplets keep their speed.
    tick(dt, emit, speed, emitScale = 1) {
      if (!geo) return;
      if (emit) carry = Math.min(2, carry + HERO_INJ_RATE * speed * dt * emitScale);
      while (emit && carry >= 1 && drops.length < HERO_INJ_MAX) { drops.push(heroInjSpawn(rand, geo.ys, geo.cx)); carry -= 1; }
      for (let n = drops.length - 1; n >= 0; n--) {
        const p = drops[n];
        p.t += dt / p.dur;
        if (p.t >= 1) { drops.splice(n, 1); continue; }
        p.l = heroInjLook(p);
        p.h.push([p.l.x, p.l.y]);
        if (p.h.length > 6) p.h.shift();
      }
      if (!drops.length && !drawn) return;
      ctx.setTransform(size.sx, 0, 0, size.sy, 0, 0);
      // The canvas is small (the perforated interval only), so one full clear is cheap.
      ctx.clearRect(0, 0, HERO_INJ_BOX, canvas.height / size.sy);
      drops.forEach(q => { if (q.l) heroLeakDrawDrop(ctx, q); });
      drawn = drops.length > 0;
    },
  };
};

// The loop runs only while CO2 flows, playback runs, the hero is in view, the tab is visible and motion is allowed.
// After shut-in it runs on until the live droplets have finished, and then it stops.
const HeroInjectionFlow = ({ sectionRef, injecting, speed, playing, visible, hidden, surveyRef }) => {
  const canvasRef = useRef(null);
  const engineRef = useRef(null);
  const reduced = useMemo(() => siteReducedMotion(), []);
  const [tail, setTail] = useState(false);
  const canRun = !reduced && heroShouldTick({ playing, visible, hidden });
  const go = canRun && (injecting || tail);
  const live = useRef(null);
  live.current = { injecting, speed, surveyRef };

  useEffect(() => {
    const engine = heroInjectionEngine(canvasRef.current);
    engineRef.current = engine;
    const section = sectionRef.current;
    const fit = () => {
      const { width, height } = section.getBoundingClientRect();
      if (width && height) engine.resize(width, height, Math.min(2, window.devicePixelRatio || 1));
    };
    fit();
    if (!('ResizeObserver' in window)) return () => { engineRef.current = null; };
    const sizes = new ResizeObserver(fit);
    sizes.observe(section);
    return () => { sizes.disconnect(); engineRef.current = null; };
  }, []);

  useEffect(() => { if (injecting && !reduced) setTail(true); }, [injecting, reduced]);
  // No flow and no loop: a scrub, a restart or a pause after shut-in leaves no stale droplets.
  useEffect(() => {
    if (!go && !injecting && engineRef.current) { engineRef.current.clear(); setTail(false); }
  }, [go, injecting]);

  useEffect(() => {
    if (!go) return undefined;
    let frameId = 0, last = 0;
    const tick = now => {
      frameId = requestAnimationFrame(tick);
      // The loop draws at 30 fps at most.
      if (last && now - last < HERO_LEAK_FRAME_MS) return;
      if (last && now - last < heroPace.ms) return;
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      const engine = engineRef.current;
      if (!engine) return;
      engine.tick(dt, live.current.injecting, live.current.speed, live.current.surveyRef.current.factor);
      if (!live.current.injecting && !engine.count()) { cancelAnimationFrame(frameId); setTail(false); }
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [go]);

  return <canvas ref={canvasRef} className="hero-injection-flow" aria-hidden="true" />;
};

/* =====================================================
   Labels and the depth axis (HTML, so text is not stretched)
   ===================================================== */
const HeroLabels = React.memo(() => (
  <div className="hero-annotations">
    <p className="visually-hidden">
      Cross-section, from the sea surface down: 76 m of sea, the seabed, overburden, an overlying aquifer, a caprock, the storage aquifer the well injects into,
      and underburden, cut by two faults. A methane cap lies against the left fault, and the injection pressure pushes some of the methane up to the overlying aquifer. The 4D button runs a seismic survey that images the CO2 at any year.
    </p>
    <div className="hero-axis" aria-hidden="true">
      <span className="hero-axis__rule hero-axis__rule--upper" />
      <span className="hero-axis__break" style={{ top: `${heroFixed(100 * 14 / 580)}%` }} />
      <span className="hero-axis__rule hero-axis__rule--lower" style={{ top: `${heroFixed(100 * 21 / 580)}%` }} />
      {[[0, 'seabed'], ...HeroGeology.depthTicks().map(depth => [HeroGeology.depthToY(depth), `${depth} m`])].map(([y, label]) => (
        <span key={label} className="hero-axis__tick" style={{ top: `${heroFixed(100 * y / 580)}%` }}>{label}</span>
      ))}
    </div>
    {HERO_FAULTS.map((fault, i) => (
      <span key={i} className="hero-fault-label" aria-hidden="true" style={{ left: `${heroFixed(fault.top.x / 10 + 0.6)}%` }}>F{i + 1}</span>
    ))}
    <span className="hero-gas-label" aria-hidden="true" style={{ left: `${heroFixed(HERO_GAS_LABEL.x / 10)}%`, top: heroDepthTop(HERO_GAS_LABEL.y) }}>methane</span>
    {HERO_LABELS.map(label => (
      <span key={`${label.set}-${label.text}`} className={`hero-label hero-label--${label.set}`} aria-hidden="true"
        style={{ top: heroDepthTop(label.y) }}>{label.text}</span>
    ))}
  </div>
));

/* =====================================================
   Leak readout — beside a leaking fault, from the model's own numbers
   ===================================================== */
const HERO_LEAK_BAR_WIDTH = 150; // px
const HeroLeakReadout = ({ frame, card, breachFault, pushScale }) => {
  if (!card) return null;
  const mode = heroLeakMode(card, breachFault);
  const gauge = heroLeakGauge(card, pushScale[card.fault] || 1);
  const w = HERO_LEAK_BAR_WIDTH;
  const { to } = HERO_FAULTS[card.fault];
  // Sit on the side of the fault away from the well, unless that side has no room for the label.
  const placeLeft = to.x < heroGeology.wellX ? to.x > 380 : to.x > 750;
  const side = placeLeft ? { right: `calc(${heroFixed(100 - to.x / 10)}% + 22px)` } : { left: `calc(${heroFixed(to.x / 10)}% + 22px)` };
  // The seal limit label sits over its tick. It stays clear of the push label and inside the bar.
  const sealLeft = heroLeakClamp(gauge.entry * w - 4, 30, w - 64);
  return (
    <div className={`hero-leak-readout hero-leak-readout--${mode}`} aria-hidden="true" style={{ ...side, top: heroDepthTop(to.y) }}>
      <span className="hero-leak-readout__head">
        <strong>{heroLeakTitle(card, mode)}</strong>
        <span className="hero-leak-readout__share">{heroPercentText(frame.inventory.leaked, frame.inventory.injected)}% leaked</span>
      </span>
      {/* The push against the hold: buoyancy (solid), overpressure (striped) and the seal limit (tick). */}
      <span className="hero-leak-gauge" style={{ width: w }}>
        <b className="hero-leak-gauge__label hero-leak-gauge__push">push</b>
        <b className="hero-leak-gauge__label hero-leak-gauge__seal" style={{ left: sealLeft }}>▼ seal limit</b>
        <i className="hero-leak-gauge__b" style={{ width: heroFixed(gauge.buoyancy * w) }} />
        <i className="hero-leak-gauge__o" style={{ left: heroFixed(gauge.buoyancy * w), width: heroFixed((gauge.push - gauge.buoyancy) * w) }} />
        <i className="hero-leak-gauge__e" style={{ left: heroFixed(gauge.entry * w) }} />
      </span>
      <span>{heroLeakLine(card)}</span>
    </div>
  );
};

/* =====================================================
   Player — controls, the CO2 inventory and the scale note
   ===================================================== */
const HeroPlayer = ({ year, playing, speed, frame, run, injectionYears, leak, ship, exaggeration, controls, weather, surveyOn }) => {
  // The run time is known once per run. toLocaleString is slow, so the text is not built on every frame.
  const receipt = useMemo(() => (run && run.computeMs > 0 ? heroReceiptText(run.years, run.computeMs) : null), [run]);
  const done = year >= HERO_YEARS;
  const phase = done ? 'complete' : heroPhase(year, injectionYears, ship);
  const inventory = frame ? frame.inventory : { mobile: 0, residual: 0, leaked: 0, injected: 0 };
  const share = value => heroPercentText(value, inventory.injected);
  const classes = [['mobile', 'Mobile', inventory.mobile], ['residual', 'Residual', inventory.residual], ['leaked', 'Leaked', inventory.leaked]];
  const shownYear = Math.round(year);
  const weatherNote = weather ? heroWeatherNote(weather) : null;
  // The notes on the model and the weather open above the player, so the buttons do not move.
  const [info, setInfo] = useState(false);
  return (
    <div className="hero-player" role="group" aria-label="Live model controls">
      <div className="hero-player__controls">
        <button type="button" className="hero-player__play" onClick={controls.toggle} aria-label={playing ? 'Pause simulation' : 'Play simulation'}>
          <Icon name={playing ? 'pause' : 'play'} size={14} />
        </button>
        <span className="hero-player__track">
          <input className="hero-player__scrub" type="range" min="0" max={HERO_SCRUB_MAX} step="1" value={Math.round(heroYearToScrub(year, injectionYears, HERO_YEARS))}
            aria-label="Simulation year" aria-valuetext={`Year ${shownYear}, ${phase}${leak ? `, F${leak.fault + 1} leaking` : ''}`}
            onChange={event => controls.scrub(heroScrubToYear(parseFloat(event.target.value), injectionYears, HERO_YEARS))} />
          <i className="hero-player__injtick" aria-hidden="true" />
        </span>
        <button type="button" className="hero-player__small" onClick={controls.restart} aria-label="Restart simulation">
          <Icon name="restart" size={15} />
        </button>
      </div>
      <div className="hero-player__head">
        <p className="hero-player__title">Year <span className="hero-player__year">{shownYear}</span> <span className="hero-player__phase">{phase}</span>{leak && <span className="hero-player__leak"> · F{leak.fault + 1} leaking</span>}</p>
        <button type="button" className="hero-player__small hero-player__speed" onClick={controls.speed} aria-label={`${speed}× playback speed`}>{speed}×</button>
        <button type="button" className="hero-player__small hero-player__survey" onClick={controls.survey} disabled={!run}
          aria-pressed={surveyOn ? 'true' : 'false'} aria-label="Run a 4D seismic survey" title="Run a 4D seismic survey">4D</button>
        <button type="button" className="hero-player__small hero-player__about" onClick={() => setInfo(!info)} aria-expanded={info} aria-controls="hero-player-info"
          aria-label="About this model" title="About this model">i</button>
      </div>
      <div className="hero-player__bar" role="img"
        aria-label={`Of the CO₂ injected so far: ${share(inventory.mobile)}% mobile, ${share(inventory.residual)}% residually trapped, ${share(inventory.leaked)}% leaked into the overlying aquifer.`}>
        {classes.map(([key, , value]) => <span key={key} className={`is-${key}`} style={{ width: `${inventory.injected > 0 ? 100 * value / inventory.injected : 0}%` }} />)}
      </div>
      <ul className="hero-player__legend" aria-hidden="true">
        {classes.filter(([key, , value]) => key === 'mobile' || value > 0).map(([key, label, value]) => <li key={key}><i className={`is-${key}`} />{label} {share(value)}%</li>)}
      </ul>
      {done && <div className="hero-player__end"><a className="hero-player__cta" href="./simulator.html">Run your own case in the VE simulator →</a></div>}
      <div id="hero-player-info" className="hero-player__info" hidden={!info}>
        <p>Teaching model of a saline aquifer, 10 km wide, vertical exaggeration ×{exaggeration}. The depleted-gas model is in the 2026 paper.</p>
        <p>A methane cap fills the trap at F1 almost to its seal limit. After some years, the injection pressure passes the limit and pushes some of it up the fault.</p>
        {receipt && <p>{receipt}</p>}
        {weatherNote && <p>{weatherNote.text}{weatherNote.credit && <> Data: <a href={HERO_WEATHER_SOURCE_URL} target="_blank" rel="noopener noreferrer">Open-Meteo</a>.</>}</p>}
      </div>
    </div>
  );
};

/* =====================================================
   Sky — the real daylight or moonlight and drifting clouds above the North Sea.
   The colours are custom properties of the hero section (heroLightVars). They follow the height of the sun.
   The weather reaches the sky through CSS custom properties on one container, so the large static parts
   are built once. Only the moon phase and the number of rain drops can build again, and they are small.
   ===================================================== */
const Sky = ({ weather = HERO_WEATHER_DEFAULT, late = true } = {}) => {
  // The weather sets the art. Cloud sets the cloud layer, the overcast deck and the stars. Fog sets the haze.
  // Rain sets the number of drops. The moon disc shows the real phase (moonPath is the lit part).
  // The moon is pale in daylight and hidden under the horizon. Only low and middle cloud make the flat deck.
  const { cloud = 0.35, fog = 0, haze = 0, rain = 0.5, snow = 0, moonPath = null, sky = null } = weather;
  const { cloudLow = cloud, cloudMid = 0, cloudHigh = 0 } = weather;
  const closed = Math.max(cloudLow, 0.9 * cloudMid), day = sky ? sky.day : 0, dark = sky ? sky.dark : 1, moonUp = sky ? sky.moonUp : 1;
  const heroSkyRound = value => Math.round(value * 1000) / 1000;
  const deck = closed >= 0.7 ? 0.45 + 0.4 * Math.min(1, (closed - 0.7) / 0.3) : 0;
  const vars = {
    '--wx-stars': heroSkyRound(Math.max(0, dark * (1 - 0.9 * cloud) * (1 - 0.6 * fog))),
    '--wx-cloud': heroSkyRound(Math.min(1, 0.2 + Math.max(closed, 0.4 * cloud))),
    // High thin cloud shows only where the lower sky is open.
    '--wx-cirrus': heroSkyRound(0.85 * cloudHigh * (1 - closed)),
    '--wx-deck': heroSkyRound(deck),
    '--wx-fog': heroSkyRound(Math.max(fog, haze)),
    '--wx-horizon': fog > 0 ? heroSkyRound(1 - 0.85 * fog) : heroSkyRound(1 - 1.4 * haze),
    '--wx-moon-op': heroSkyRound((fog > 0 ? 0.5 : 1 - 0.4 * cloud) * moonUp * (1 - (0.55 + 0.45 * Math.min(1, cloud + fog)) * day)),
    // Behind an overcast deck the moon is a soft glow, not a grey disc.
    '--wx-cloud-time': `${heroWeatherCloudSeconds(weather.wind)}s`,
    '--wx-cloud-way': heroWeatherSide(weather.windDir) > 0 ? 'normal' : 'reverse',
    '--moon-glow': heroSkyRound(Math.max(weather.moon, 0.7 * (weather.breaks || 0)) * (1 - day)),
    '--moon-blur': deck > 0 ? '7px' : '0px',
  };
  return (
  <div data-layer="sky" aria-hidden="true" style={{
    position: 'absolute', inset: '0 0 auto', height: 'var(--hero-waterline)',
    overflow: 'hidden', pointerEvents: 'none',
    background: 'linear-gradient(180deg, var(--wx-top, #070d1a) 0%, var(--wx-mid, #111e32) 58%, var(--wx-low, #253449) 100%)',
    ...vars,
  }}>
    <div style={{
      position: 'absolute', inset: 0, opacity: 'calc(1 - var(--wx-light, 0))',
      background: 'radial-gradient(ellipse at 95.5% 28%, rgba(159,183,209,0.1), transparent 52%)',
    }}/>
    {late && <SkyBack stars={vars['--wx-stars'] > 0} moonPath={moonPath} source={sky ? sky.source : 'moon'} cirrus={cloudHigh * (1 - closed) > 0.05} />}
    {/* A dark left veil protects the identity. By day it is a deeper blue or grey of the same sky. */}
    <div className="hero-veil" />
    {late && <SkyFront weather={weather} rain={rain} snow={snow} />}
  </div>
  );
};

// Stars, sun, moon, clouds, overcast deck and fog. They mount in the second step, after the first paint.
// data-light marks the disc that lights the sea: the sea reads the place of its light path from it.
const SkyBack = ({ moonPath, source = 'moon', cirrus = false, stars = true }) => (
  <>
    {/* No stars by day: 16 of them twinkle, and each one is a layer that the browser must handle at each frame. */}
    {stars && <SkyStars />}
    <div className="hero-sunglow" />
    <div className="hero-moon" data-light={source === 'moon' ? 'on' : undefined} style={{ opacity: 'var(--wx-moon-op)' }}><SkyMoon moonPath={moonPath} /></div>
    <div className="hero-sun" data-light={source === 'sun' ? 'on' : undefined} />
    {cirrus && <SkyCirrus />}
    <SkyClouds />
    {/* A flat overcast deck covers the upper sky when low or middle cloud is 70 percent or more. Its lower edge is soft. */}
    <div className="hero-deck" style={{ opacity: 'var(--wx-deck)' }} />
    {/* Fog: a flat haze that rises from the horizon. */}
    <div className="hero-fog" style={{ opacity: 'var(--wx-fog)' }} />
  </>
);

// The horizon haze, the sea strip, the distant features, the rain and the snow.
const SkyFront = ({ weather, rain, snow = 0 }) => (
  <>
    <SkyHaze />
    <HeroSea weather={weather} />
    <SkyHorizon wind={weather.wind} />
    <SkyRain rain={rain} live={!!weather.live} wind={weather.wind} side={heroWeatherSide(weather.windDir)} />
    <SkySnow snow={snow} wind={weather.wind} side={heroWeatherSide(weather.windDir)} />
  </>
);

const SkyStars = React.memo(() => {
  const layerRef = useRef(null);
  useEffect(() => {
    const layer = layerRef.current;
    const sky = layer.closest('[data-layer="sky"]');
    const hero = layer.closest('#home');
    const stars = [...layer.children];
    const motion = window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
    let frame;
    const reset = () => {
      window.cancelAnimationFrame(frame);
      stars.forEach(star => star.style.setProperty('--star-near', '0'));
    };
    const move = event => {
      if (!motion.matches || event.pointerType !== 'mouse') return;
      const rect = sky.getBoundingClientRect();
      const x = event.clientX - rect.left, y = event.clientY - rect.top;
      if (!rect.width || !rect.height || x < 0 || x > rect.width || y < 0 || y > rect.height) {
        reset();
        return;
      }
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        stars.forEach(star => {
          const sx = parseFloat(star.style.left) / 100 * rect.width;
          const sy = parseFloat(star.style.top) / 100 * rect.height;
          const proximity = Math.max(0, 1 - Math.hypot(x - sx, y - sy) / 90);
          star.style.setProperty('--star-near', proximity.toFixed(3));
        });
      });
    };
    hero.addEventListener('pointermove', move, { passive: true });
    hero.addEventListener('pointerleave', reset);
    window.addEventListener('scroll', reset, { passive: true });
    motion.addEventListener('change', reset);
    return () => {
      reset();
      hero.removeEventListener('pointermove', move);
      hero.removeEventListener('pointerleave', reset);
      window.removeEventListener('scroll', reset);
      motion.removeEventListener('change', reset);
    };
  }, []);
  return (
    <div ref={layerRef} className="hero-stars" style={{ opacity: 'var(--wx-stars)' }}>
    {Array.from({ length: 108 }, (_, i) => <span key={i} className={`hero-star${i % 7 === 0 ? ' hero-star-twinkle' : ''}`} style={{
      left: `${(i * 61.803 + 3) % 100}%`, top: `${10 + (i * i * 17.31) % 67}%`,
      width: i % 11 === 0 ? 2 : 1.25, height: i % 11 === 0 ? 2 : 1.25,
      '--star-base': 0.32 + (i % 5) * 0.08,
      '--star-period': `${6 + i % 5}s`, '--star-delay': `${-i * .73}s`,
      boxShadow: i % 11 === 0 ? '0 0 5px rgba(176,206,238,0.35)' : 'none',
    }}/>) }
    
    </div>
  );
});

// The moon disc. It builds again only when the phase path changes.
const SkyMoon = React.memo(({ moonPath }) => {
  const newMoon = moonPath === '';
  return (
    <svg viewBox="0 0 64 64" width="100%" height="100%">
        <defs>
          <radialGradient id="moon-disc" cx=".35" cy=".3" r=".75">
            <stop stopColor="#edf0e5" /><stop offset=".7" stopColor="#c8d1cf" /><stop offset="1" stopColor="#97a8b6" />
          </radialGradient>
          <filter id="moon-soft"><feGaussianBlur stdDeviation=".6" /></filter>
        </defs>
        {moonPath !== null && <>
          <circle cx="32" cy="32" r="29" style={{ opacity: 'calc(1 - var(--wx-light, 0))' }} fill="#0b1527" fillOpacity={newMoon ? 0.35 : 0.6} stroke="#8aa0ba" strokeOpacity={newMoon ? 0.5 : 0.22} strokeWidth="1" />
          <clipPath id="moon-lit">{newMoon ? null : <path d={moonPath} />}</clipPath>
        </>}
        <g clipPath={moonPath ? 'url(#moon-lit)' : undefined}>
          {!newMoon && <circle cx="32" cy="32" r="29" fill="url(#moon-disc)" filter="url(#moon-soft)" />}
          {!newMoon && <g fill="#697f91" opacity=".15" filter="url(#moon-soft)">
            <ellipse cx="22" cy="23" rx="7" ry="9" />
            <ellipse cx="37" cy="41" rx="9" ry="7" />
            <circle cx="43" cy="22" r="4" /><circle cx="20" cy="42" r="3" />
          </g>}
        </g>
      </svg>
  );
});

// The clouds move with the wind. Two equal copies move 160 px and fade in and out half a cycle apart, so the motion has no end.
const SkyClouds = React.memo(() => (
  <div className="hero-night-clouds" style={{ opacity: 'var(--wx-cloud)' }}>
    <SkyCloudBank id="a" className="hero-cloud" />
    <SkyCloudBank id="b" className="hero-cloud hero-cloud--late" />
  </div>
));

const SkyCloudBank = ({ id, className }) => (
    <svg className={className} viewBox="0 0 1000 420" preserveAspectRatio="none" width="100%" height="100%">
        <defs>
          <linearGradient id={`night-cloud-lit-${id}`} x1="0" y1="0" x2="0.2" y2="1">
            <stop stopColor="var(--wx-cloud-1, #a1b6cd)" stopOpacity="0.45"/>
            <stop offset="25%" stopColor="var(--wx-cloud-2, #536780)" stopOpacity="0.60"/>
            <stop offset="65%" stopColor="var(--wx-cloud-3, #23324a)" stopOpacity="0.88"/>
            <stop offset="100%" stopColor="var(--wx-cloud-5, #152137)" stopOpacity="0"/>
          </linearGradient>
          <linearGradient id={`night-cloud-shadow-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="var(--wx-cloud-4, #34415d)" stopOpacity="0.72"/>
            <stop offset="30%" stopColor="var(--wx-cloud-5, #131d31)" stopOpacity="0.94"/>
            <stop offset="100%" stopColor="var(--wx-cloud-5, #101b2c)" stopOpacity="0"/>
          </linearGradient>
          <filter id={`night-cloud-texture-${id}`} x="-10%" y="-30%" width="120%" height="160%" colorInterpolationFilters="sRGB">
            <feTurbulence type="fractalNoise" baseFrequency="0.009 0.025" numOctaves="3" seed="12" result="cloud-noise"/>
            <feColorMatrix in="cloud-noise" type="matrix"
              values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  3 0 0 0 -1" result="cloud-density"/>
            <feDisplacementMap in="SourceGraphic" in2="cloud-noise" scale="38" xChannelSelector="R" yChannelSelector="G"/>
            <feGaussianBlur stdDeviation="6"/>
            <feComposite in2="cloud-density" operator="in"/>
            <feGaussianBlur stdDeviation="1"/>
          </filter>
        </defs>
        {/* Thin, textured banks drift in front of the moon. */}
        <g filter={`url(#night-cloud-texture-${id})`}>
          <g fill={`url(#night-cloud-lit-${id})`}>
            <path opacity="0.55" d="M 390 144 C 445 130 471 147 511 125 C 537 111 563 122 594 110 C 631 92 661 109 687 90 C 729 66 755 91 798 77 C 859 62 882 98 936 84 L 1100 81 L 1100 226 C 916 223 858 185 715 203 C 596 213 496 171 390 185 Z"/>
            <path d="M 557 215 C 603 188 625 207 650 187 C 677 165 699 182 722 159 C 741 143 764 163 782 149 C 816 121 839 147 864 136 C 887 126 917 155 943 140 C 991 114 1041 138 1100 118 L 1100 314 C 1023 294 960 317 885 284 C 787 252 723 284 651 250 C 611 235 585 240 557 248 Z"/>
            <path opacity="0.46" d="M 150 300 C 219 278 257 292 294 275 C 330 258 364 285 400 261 C 431 240 463 263 492 247 C 529 226 555 253 600 241 C 654 226 684 259 725 245 L 832 279 L 901 365 C 690 337 637 355 484 328 C 347 315 259 340 150 332 Z"/>
          </g>
          <g fill={`url(#night-cloud-shadow-${id})`}>
            <path d="M 731 256 C 778 228 808 250 831 225 C 854 206 877 223 901 203 C 929 176 956 207 983 190 C 1022 174 1055 194 1100 181 L 1100 408 L 833 390 C 815 328 778 301 731 295 Z"/>
            <path opacity="0.75" d="M -80 343 C 4 322 43 341 87 317 C 128 293 157 323 202 304 C 244 280 283 308 320 292 C 362 273 387 311 435 298 L 561 372 L 628 432 L -80 432 Z"/>
          </g>
        </g>
      </svg>
);

// High thin cloud: long wisps of ice that lie across the wind. They do not move, because they are very high.
const SkyCirrus = React.memo(() => (
  <svg className="hero-cirrus" viewBox="0 0 1000 300" preserveAspectRatio="none" fill="none" stroke="var(--wx-cloud-1, #a1b6cd)" strokeLinecap="round">
    <defs><filter id="cirrus-soft" x="-5%" y="-30%" width="110%" height="160%"><feGaussianBlur stdDeviation="5 1.6" /></filter></defs>
    <g filter="url(#cirrus-soft)">
      <path d="M380 92C470 70 560 84 660 58S850 40 960 22M430 108C540 92 640 96 760 70M700 88C790 74 880 72 1000 46" strokeWidth="5" strokeOpacity=".34" />
      <path d="M470 150C580 128 690 140 800 112S940 100 1010 84M560 164C650 150 740 154 850 132" strokeWidth="4" strokeOpacity=".26" />
      <path d="M520 44C600 34 680 36 770 18M820 132C890 118 940 122 1010 108M400 132C450 122 500 122 560 112" strokeWidth="3" strokeOpacity=".3" />
    </g>
  </svg>
));

const SkyHaze = React.memo(() => (
  <svg className="hero-landscape" viewBox="0 0 1440 20" preserveAspectRatio="none">
      <defs>
        <linearGradient id="sea-haze" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#a5bcd3" stopOpacity="0" /><stop offset="1" stopColor="#a5bcd3" stopOpacity=".14" />
        </linearGradient>
      </defs>
      <rect width="1440" height="20" fill="url(#sea-haze)" />
    </svg>
));

// The rotor period in seconds follows the wind in m/s. It is 0 below 1 m/s: the rotors stand still.
const heroTurbinePeriod = wind => {
  if (!(wind >= 1)) return 0;
  return Math.min(14, Math.max(2.5, 48 / Math.max(wind, 0.5)));
};

// The slant of the rain in degrees from the vertical. It follows the wind in m/s.
const heroRainSlant = wind => Math.min(18, Math.max(6, 4 + 0.9 * (wind >= 0 ? wind : 0)));

// The far ship stands at this share of the width. The main platform covers 68 to 72 percent,
// the far platform stands at 35.6 percent, clear of the buttons, and the wind farm covers about 43 to 57 percent.
const HERO_FAR_SHIP_LEFT = 38;

// One turbine of the far wind farm: x and the tower height in the 200 x 32 box, and the start angle of the blades.
const HERO_FARM = [[14, 26, 0], [44, 24, 40], [72, 22, 75], [98, 20, 20], [122, 18, 95], [144, 17, 55], [164, 15, 10], [182, 14, 80]];

// Distant offshore features sit on the horizon at fixed size, so they never stretch.
// The towers and the red hub lights are one static SVG. Each rotor is a small HTML box with its own SVG,
// so the compositor turns it and the main thread does not paint it again.
const SkyHorizon = React.memo(({ wind = 6 }) => {
  const period = heroTurbinePeriod(wind);
  return (
    <div className="hero-horizon" style={{ opacity: 'var(--wx-horizon)', '--turbine-period': `${Math.round(period * 100) / 100}s` }}>
      <svg className="hero-horizon__item" style={{ left: '35.6%' }} width="34" height="20" viewBox="0 0 34 20">
        <defs>
          <radialGradient id="far-platform-glow">
            <stop stopColor="#e3c286" stopOpacity=".09" /><stop offset="1" stopColor="#e3c286" stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx="17" cy="10" rx="17" ry="10" fill="url(#far-platform-glow)" style={{ opacity: 'var(--wx-lamps, 1)' }} />
        <path d="M8 20V11h18v9M10 11V6h8v5M22 11V2" stroke={heroTone('#2b3e57', '#7d8f9d')} strokeWidth="1.2" fill="none" />
        <circle className="hero-beacon hero-beacon--slow" cx="22" cy="2" r="1" fill="#ff5a4f" /><circle cx="13" cy="8.5" r=".9" fill="#e9c98f" />
        <circle cx="19" cy="14" r=".9" fill="#e9c98f" opacity=".7" />
      </svg>
      <div className={`hero-horizon__item hero-farm${period ? '' : ' hero-farm--calm'}`} style={{ left: '50%', width: 200, height: 32 }}>
        <svg width="200" height="32" viewBox="0 0 200 32" style={{ position: 'absolute', left: 0, top: 0 }}>
          {HERO_FARM.map(([x, h]) => <g key={x}>
            <path d={`M${x} 32V${32 - h}`} stroke={heroTone('#3a5070', '#e4ebef')} strokeWidth=".9" fill="none" />
            <circle className="hero-beacon" cx={x} cy={32 - h} r="1.1" fill="#ff5a4f" />
          </g>)}
        </svg>
        {HERO_FARM.map(([x, h, a]) => {
          const r = h * .42, blade = k => { const t = (a + k * 120) * Math.PI / 180; return `M${heroFixed(r)} ${heroFixed(r)}l${heroFixed(r * Math.cos(t))} ${heroFixed(r * Math.sin(t))}`; };
          return <div key={x} className="hero-rotor" style={{ left: heroFixed(x - r), top: heroFixed(32 - h - r), width: heroFixed(2 * r), height: heroFixed(2 * r) }}>
            <svg width={heroFixed(2 * r)} height={heroFixed(2 * r)} viewBox={`0 0 ${heroFixed(2 * r)} ${heroFixed(2 * r)}`} style={{ display: 'block', overflow: 'visible' }}>
              <path d={`${blade(0)}${blade(1)}${blade(2)}`} stroke={heroTone('#3a5070', '#e4ebef')} strokeWidth=".9" fill="none" />
            </svg>
          </div>;
        })}
      </div>
      {/* A distant ship: a white masthead light and a warm deck light. */}
      <svg className="hero-horizon__item hero-horizon__ship" style={{ left: `${HERO_FAR_SHIP_LEFT}%` }} width="24" height="10" viewBox="0 0 24 10">
        <path d="M3 10h18l-2 -2h-14z" fill={heroTone('#1a2738', '#6a7d8c')} />
        <circle cx="12" cy="5" r=".9" fill="#f4f7fb" /><circle cx="6" cy="9" r=".7" fill="#e9c98f" opacity=".8" />
      </svg>
    </div>
  );
});

// The rain layer. The drop count follows the rain strength. Zero rain draws nothing.
// The slant follows the wind. Each drop falls along its own tilted axis.
// side is 1 when the wind blows to the right. A drop then falls to the right, so its axis turns the other way.
const SkyRain = React.memo(({ rain, live, wind = 6, side = 1 }) => {
  if (!(rain > 0)) return null;
  const dropCount = Math.round(16 + 96 * rain);
  return (
    <div className={`hero-rain${live ? ' hero-rain--live' : ''}`} style={{ '--rain-slant': `${heroFixed(-side * heroRainSlant(wind))}deg` }}>
      {Array.from({ length: dropCount }, (_, i) => <span key={i} className="hero-rain-drop" style={{
        left: `${(i * 61.803 + 9) % 100}%`,
        '--rain-speed': `${.8 + i % 5 * .12}s`,
        '--rain-phase': `${-i * .13}s`,
        '--rain-length': `${14 + i % 6 * 3}px`,
        '--rain-alpha': .13 + i % 4 * .04,
      }}/>) }
    </div>
  );
});

// The snow. The flakes are slow and light, so the wind carries them far to the side. Zero snow draws nothing.
// Three sheets of flakes at three distances move by one tile, so the compositor moves only three layers.
const HERO_SNOW_SHEETS = [[260, 1.1, 26, .55], [320, 1.6, 20, .75], [400, 2.2, 12, .9]].map(([size, radius, count, alpha], sheet) => ({
  alpha,
  image: Array.from({ length: count }, (_, i) => {
    const x = (i * 61.803 + sheet * 17) % 92 + 4, y = (i * 38.197 + i * i * 7.3 + sheet * 29) % 92 + 4, r = radius * (0.7 + i % 3 * 0.25);
    return `radial-gradient(circle at ${x.toFixed(1)}% ${y.toFixed(1)}%, #f1f6fa ${(r * 0.6).toFixed(2)}px, transparent ${r.toFixed(2)}px)`;
  }).join(','),
  size,
}));
const SkySnow = React.memo(({ snow, wind = 6, side = 1 }) => {
  if (!(snow > 0)) return null;
  const slant = Math.min(48, 14 + 2.6 * (wind >= 0 ? wind : 0));
  return (
    <div className="hero-snow" style={{ '--snow-slant': `${heroFixed(-side * slant)}deg` }}>
      {HERO_SNOW_SHEETS.map(({ image, size, alpha }) => <span key={size} className={`hero-snow-sheet hero-snow-sheet--${size}`} style={{
        backgroundImage: image, backgroundSize: `${size}px ${size}px`, opacity: heroFixed(10 * alpha * (0.55 + 0.45 * snow)) / 10,
      }}/>)}
    </div>
  );
});

// Decorative equipment stays anchored to the same surface and well as the live model:
// an offshore injection platform over the well, and a CO₂ carrier moored alongside while injecting.
// The drawing of the carrier is static and builds once (HeroShipBody). The pose reaches it through three CSS
// custom properties on the wrapper: --ship-wake, --ship-lights and --ship-engine. Between the manoeuvres
// the wrapper is hidden, not removed, so the drawing never builds again.
const HeroShip = ({ ship, cargo }) => {
  const pose = heroShipPose(ship);
  const engine = pose ? 0.15 + 0.85 * pose.wake : 0;
  const hose = pose ? pose.hose : 0;
  React.useLayoutEffect(() => { heroTransferPaint({ p: hose, cargo }); }, [hose, cargo]);
  return (
    <g className="hero-ship" style={pose ? {
      transform: `translateX(${heroFixed(pose.x)}px)`, opacity: heroFixed(pose.opacity * 100) / 100,
      '--ship-wake': heroFixed(pose.wake), '--ship-lights': pose.lights, '--ship-engine': heroFixed(engine * .22),
      '--ship-cargo': Math.round(cargo * 200) / 200, '--ship-wash': ship.phase === 'arriving' ? heroFixed(10 * Math.max(0, ship.p - .5)) / 5 : 0,
      '--ship-joined': pose.hose >= 1 ? 1 : 0,
    } : { display: 'none' }}>
      <HeroShipBody />
      {/* A decorative label above the tanks. It moves and fades with the carrier. */}
      <text className="hero-ship__label" x="298" y="99" textAnchor="middle" aria-hidden="true">CO₂ carrier</text>
    </g>
  );
};

// A liquid CO₂ carrier like the first ships of the North Sea: two large cylinder tanks, a wind rotor on the bow and the
// house aft. A window in each tank shows the cargo. The hull goes on below the water and is cut at the waterline, so it
// shows more red paint as the tanks empty.
const HERO_SHIP_TANKS = [[182, 62], [260, 74]];
const HeroShipBody = React.memo(() => (
  <g transform="translate(0 -6)">
    {/* Wake astern and the bow wave grow with the carrier's speed. The side thrusters push white water at the end of the arrival. */}
    <g style={{ opacity: 'var(--ship-wake)' }}>
      <path d="M394 151q30 1 70 -1M392 153q50 2 120 0M396 155q30 3 80 3" stroke="#cfdbe8" strokeWidth="1" strokeDasharray="18 6 30 8" opacity=".75" />
      <ellipse cx="400" cy="153" rx="12" ry="1.6" fill="#dfe7f0" opacity=".55" />
      <path d="M156 151q-14 -5 -30 0M152 153.5q-20 -2 -42 4M160 155q-20 0 -40 4" stroke="#e7eef7" strokeWidth="1" opacity=".8" />
    </g>
    <path d="M150 153.4q10 -2.4 22 0t20 0M146 155.8q14 -2 30 0t24 0M352 153.6q10 -2 20 0t18 0" stroke="#e7eef7" strokeWidth="1.1" strokeLinecap="round"
      style={{ opacity: 'calc(var(--ship-wash, 0) * .8)' }} />
    <g clipPath="url(#ship-waterline)">
      <g className="hero-ship__trim"><g className="hero-ship__hull">
        {/* Funnel, mast and the wind rotor stand behind the deck line. */}
        {[[384, 71, 3.4], [393, 65, 4.8], [405, 60, 6.4]].map(([x, y, r]) => <circle key={x} cx={x} cy={y} r={r} fill={heroTone('#8b9bb0')} style={{ opacity: 'var(--ship-engine)' }} />)}
        <path d="M374 96L375.5 79H385.5L386 96Z" fill={heroTone('#1b2a3d', '#2f5876')} /><path d="M375.1 83.5H385.7" stroke={heroTone('#6b2f36', '#e6eaec')} strokeWidth="2.4" />
        <path d="M358 92V72M353.5 77h9M355 81h6" stroke={heroTone('#7d93ad')} strokeWidth=".9" />
        <circle cx="358" cy="71.4" r="1.2" fill="#f4f7fb" />
        <g>
          <path d="M160.5 118H175.5V121H160.5Z" fill={heroTone('#22344c')} />
          <path d="M163.5 118V81H172.5V118Z" fill="url(#ship-rotor)" />
          <g clipPath="url(#ship-rotor-clip)"><path id="ship-rotor-band" d="M166.4 81H169.6V118H166.4Z" fill={heroTone('#c5d5e6', '#ffffff')} opacity=".38" /></g>
          <path d="M161 81Q168 77.6 175 81V82.4H161Z" fill={heroTone('#5b7391', '#dfe5e8')} />
        </g>
        {/* Tanks: a white steel shell with bands, saddles, a dome and a window on the liquid. */}
        {HERO_SHIP_TANKS.map(([x, w], i) => <g key={x}>
          <path d={`M${x + w / 2 - 5} 113V109.6Q${x + w / 2} 106.6 ${x + w / 2 + 5} 109.6V113Z`} fill={heroTone('#5b7391', '#dfe5e8')} />
          <rect x={x} y="112" width={w} height="23" rx="10.5" fill="url(#ship-tank)" stroke={heroTone('#a9bfd8')} strokeOpacity=".4" strokeWidth=".5" />
          <path d={`M${x + 9} 114.6H${x + w - 9}`} stroke={heroTone('#dfe8f3', '#ffffff')} strokeOpacity=".5" strokeWidth=".9" strokeLinecap="round" />
          <path d={[14, w - 14].map(b => `M${x + b} 112.3V134`).join('')} stroke={heroTone('#16222f', '#8f9ca5')} strokeOpacity=".5" strokeWidth=".8" />
          <rect x={x + 18} y="117.4" width={w - 36} height="10.4" rx="2.6" fill={heroTone('#0d1826', '#25394a')} />
          <g clipPath={`url(#ship-window-${i})`}><rect className="hero-ship__cargo" x={x + 18} y="117.4" width={w - 36} height="10.4" fill="var(--sim-glow-free)" fillOpacity=".62" /></g>
          <rect x={x + 18} y="117.4" width={w - 36} height="10.4" rx="2.6" fill="none" stroke={heroTone('#89a0bd', '#f4f6f7')} strokeOpacity=".7" strokeWidth=".6" />
        </g>)}
        {/* The hull: a raked bow with a raised foredeck, red paint below, a light sheer line. */}
        <path d="M143 117H178L183 129H392.5V151Q392.5 160 386 160H168Q159 160 156 148Q152 131 143 117Z" fill="url(#ship-hull)" />
        <path d="M156.4 150.6H392.5V160H168Q159 160 156.4 150.6Z" fill={heroTone('#5a2830', '#a8443f')} />
        <path d="M156.4 150.4H392.5" stroke={heroTone('#c9d6e4', '#f0f3f4')} strokeOpacity=".55" strokeWidth=".7" />
        <path d="M143 117H178L183 129H392.5" stroke={heroTone('#b7c9de')} strokeOpacity=".6" strokeWidth=".8" strokeLinejoin="round" />
        <path d="M150 124q6 8 8.6 20" stroke={heroTone('#7c94b3')} strokeOpacity=".22" strokeWidth=".7" />
        <circle cx="156.4" cy="125.4" r="1" fill={heroTone('#0a111b', '#22384a')} />
        <path d="M156.4 126.4V131" stroke={heroTone('#0a111b', '#22384a')} strokeWidth=".9" />
        {/* Foredeck: light mast and winch. Main deck: rail and cargo pipes. */}
        <path d="M149.5 117V102M147 106h5" stroke={heroTone('#7d93ad')} strokeWidth=".9" /><circle cx="149.5" cy="101" r="1.2" fill="#f4f7fb" />
        <path d="M153 117v-3h5v3" fill={heroTone('#2f4462', '#8c9aa3')} />
        <path d={`M184 125.6H340${Array.from({ length: 27 }, (_, i) => `M${184 + i * 6} 129V125.6`).join('')}`} stroke={heroTone('#6d86a4', '#c0c9ce')} strokeOpacity=".7" strokeWidth=".5" />
        <path d="M200 131.4H338" stroke={heroTone('#4a6382', '#8fb0c4')} strokeOpacity=".6" strokeWidth="1" />
        {/* The midship manifold: a steel frame with the coupling on top. Its lamp is green while the hose is on. */}
        <path d="M247 129V110H257V129M247 129L257 119.5M257 129L247 119.5M247 119.5H257" stroke={heroTone('#7d93ad', '#c9a53c')} strokeWidth="1" />
        <path d="M252 129V108" stroke={heroTone('#4a6382', '#dfe5e8')} strokeWidth="2.2" />
        <path d="M248.6 108h6.8" stroke={heroTone('#a9bfd8', '#f4f6f7')} strokeWidth="1.6" />
        <circle cx="259.6" cy="111" r="1.2" fill="#647b79" /><circle cx="259.6" cy="111" r="1.4" fill="var(--sim-glow-free)" style={{ opacity: 'var(--ship-joined, 0)' }} />
        {/* The house aft: decks, bridge with wings, windows, and a free-fall lifeboat at the stern. */}
        <path d="M344 129V101H388V129Z" fill={heroTone('#3a4f6b', '#d9dfe2')} />
        <path d="M388 101V129" stroke={heroTone('#b5c8de', '#ffffff')} strokeOpacity=".5" strokeWidth=".8" />
        <path d="M344 110.2H388M344 119.4H388" stroke={heroTone('#223349', '#a9b4bb')} strokeOpacity=".7" strokeWidth=".6" />
        <path d="M340 101V93.6L343 92H385L387 93.6V101Z" fill={heroTone('#2f4462', '#eef1f2')} />
        <path d="M341.6 96.6H380" stroke={heroTone('#f0cd8e', '#22384a')} strokeWidth="2.6" strokeDasharray="4.4 .8" />
        {[105.6, 114.8, 124].map((y, i) => <path key={y} d="M348 0h34" transform={`translate(0 ${y})`} stroke={heroTone('#f0cd8e', '#33434f')} strokeWidth="2" strokeDasharray={i === 1 ? '2.4 3.6 2.4 7' : '2.4 3.6'} opacity={i ? .55 : .9} />)}
        <path d="M389 121L397 126" stroke={heroTone('#7d93ad')} strokeWidth=".9" /><path d="M388.5 118.4L395 122.4Q396.6 119.6 393.4 117.4L390 116.6Z" fill={heroTone('#b5652c', '#e8803a')} />
        <circle cx="341" cy="99" r="1.2" fill="#ff5a4f" /><circle cx="392.5" cy="131" r="1" fill="#f4f7fb" opacity=".8" />
        {/* Deck floodlights come on alongside, for the transfer. */}
        <g style={{ opacity: 'calc(var(--ship-lights, 0) * var(--wx-lamps, 1))' }}>
          <ellipse cx="252" cy="120" rx="30" ry="12" fill="url(#site-flood)" />
          <ellipse cx="364" cy="124" rx="26" ry="9" fill="url(#site-flood)" />
        </g>
      </g></g>
    </g>
    {/* The hull meets the water: a dark line, light foam, lamp reflections and the broken reflection of the hull. */}
    <path d="M160 152.2H391" stroke="var(--wx-near, #05090f)" strokeWidth="1.6" opacity=".6" />
    <path d="M155 152.4q5 -1.4 10 0M196 152.6h12M246 152.4h20M306 152.6h14M352 152.4h16M386 152.4q4 -1.2 8 0" stroke="#dfe9f5" strokeOpacity=".5" strokeWidth=".8" strokeLinecap="round" />
    <g style={{ opacity: 'var(--wx-lamps, 1)' }}>{HERO_SHIP_LAMPS.map(([x, color], i) => <g key={x} className="refl" style={{ '--rd': `${(-i * .37).toFixed(2)}s` }}>
      <path d={`M${x - 2.4} 153.6h4.8M${x - 1.5} 156.4h3M${x - 2} 159.2h4`} stroke={color} strokeOpacity=".55" strokeWidth="1" strokeLinecap="round" />
    </g>)}</g>
    <path d="M172 153.8H388M184 156H378M196 158.4H362" stroke="var(--wx-near, #02060c)" strokeWidth="1.5" strokeDasharray="22 3 40 4 16 3" opacity=".6" />
  </g>
));

// Both share the viewBox -140 0 540 160. The well is at x = 48. The cut line is at y = 160. The waterline is at y = 146.
const HERO_SITE_WATERLINE = 146;
// The hose (HeroTransfer.js) runs from the carrier to the loading arm. The flow then goes down the arm, left along the deck and down the conductor.
const HERO_SITE_PIPE_FLOW = 'M132 86L119 90V101H48V160';
const heroSiteRound = value => Math.round(value * 100) / 100;
// Lamp colours of the carrier's reflections: x position and colour.
const HERO_SHIP_LAMPS = [[180, '#f0cd8e'], [252, '#f6e3b8'], [352, '#f0cd8e'], [372, '#f0cd8e'], [347, '#ff6a5c']];
// Lamp reflections of the platform on the water: x position, colour and strength.
const HERO_PLATFORM_LAMPS = [[4, '#f0cd8e', 1], [22, '#f0cd8e', .8], [44, '#f6e3b8', 1], [70, '#f0cd8e', .9], [88, '#cfe0f0', .6], [104, '#f0cd8e', .8]];
// Accommodation windows: warm light, with some cold white and some dark.
const HERO_ACCOM_WINDOWS = (() => {
  const list = [];
  for (let row = 0; row < 5; row++) {
    for (let i = 0; i < 8; i++) {
      const lit = (i * 7 + row * 5) % 6;
      if (lit < 4) list.push([66 + i * 5.6, 60 + row * 7, lit === 3 ? '#cfe0f0' : '#f0cd8e', lit ? .62 : .95]);
    }
  }
  return list;
})();
const HERO_MODULE_WINDOWS = [[6, 78], [14, 78], [30, 84], [38, 84], [22, 72]];
// Path data for the repeated steel: module cladding, handrail posts, cellar deck truss, crane boom and derrick lattice.
const HERO_PLATFORM_STEEL = (() => {
  const make = (count, fn) => Array.from({ length: count }, (_, i) => fn(i)).join('');
  const boom = (() => {
    const x0 = 12, y0 = 54, x1 = -66, y1 = 20, n = 12;
    let d = `M${x0} ${y0}L${x1} ${y1}M${x0} ${y0 + 4}L${x1 + 2} ${y1 + 2}`;
    for (let i = 0; i < n; i++) {
      const a = i / n, b = (i + 1) / n;
      d += `M${heroSiteRound(x0 + (x1 - x0) * a)} ${heroSiteRound(y0 + (y1 - y0) * a)}L${heroSiteRound(x0 + (x1 + 2 - x0) * (a + b) / 2)} ${heroSiteRound(y0 + 4 + (y1 + 2 - y0 - 4) * (a + b) / 2)}L${heroSiteRound(x0 + (x1 - x0) * b)} ${heroSiteRound(y0 + (y1 - y0) * b)}`;
    }
    return d;
  })();
  const derrick = (() => {
    let d = 'M40 97L45 20H51L56 97';
    const levels = [88, 76, 64, 52, 40, 30];
    for (let i = 0; i < levels.length; i++) {
      const y = levels[i], k = (97 - y) / 77, xl = 40 + 5 * k, xr = 56 - 5 * k;
      d += `M${heroSiteRound(xl)} ${y}H${heroSiteRound(xr)}`;
      if (i) {
        const yp = levels[i - 1], kp = (97 - yp) / 77;
        d += `M${heroSiteRound(40 + 5 * kp)} ${yp}L${heroSiteRound(xr)} ${y}M${heroSiteRound(56 - 5 * kp)} ${yp}L${heroSiteRound(xl)} ${y}`;
      }
    }
    return d;
  })();
  return {
    cladding: make(20, i => `M${-2 + i * 3} 66V96`),
    rail: make(22, i => `M${-6 + i * 5.6} 97V94`),
    truss: make(20, i => `M${-6 + i * 6} 110L${-3 + i * 6} 104L${i * 6} 110`),
    boom,
    derrick,
  };
})();
// Floodlights on the decks: x, y. Each one has a soft glow.
const HERO_PLATFORM_FLOODS = [[10, 99], [40, 99], [70, 99], [100, 99], [30, 62], [88, 52]];

// The platform is split in three. SiteDefs, SitePlatformDeck and SitePlatformTop never build again: they are
// static. SurfaceSite builds only the parts that move: the flow gradients, the status light, the flow
// paths and the carrier wrapper. The order of the layers is the same as in one drawing.
const SurfaceSite = React.memo(({ geology, flow, hose = 1, dim = 0, fill = 1, cargo = 1, ship }) => (
  <div className="hero-surface-site" aria-hidden="true" style={{ left: `${geology.wellXPct}%` }}>
    <svg viewBox="-140 0 540 160" width="100%" height="100%" fill="none">
      <SiteDefs />
      <defs>
        {/* The same pulses as in the well: leftwards along the hose and deck, then down the conductor. */}
        <linearGradient id="site-flow-x" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="24" y2="0" spreadMethod="repeat"
          gradientTransform={`translate(${-(flow || 0)} 0)`}>
          <stop stopColor="#fff" stopOpacity="0" /><stop offset=".14" stopColor="#fff" stopOpacity="0" /><stop offset=".28" stopColor="#fff" stopOpacity=".9" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="site-flow-y" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="24" spreadMethod="repeat"
          gradientTransform={`translate(0 ${flow || 0})`}>
          <stop stopColor="#fff" stopOpacity="0" /><stop offset=".72" stopColor="#fff" stopOpacity=".9" /><stop offset=".86" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* A faint warm bloom in the night air around the platform. */}
      <ellipse cx="54" cy="78" rx="120" ry="64" fill="url(#site-bloom)" style={{ opacity: 'var(--wx-lamps, 1)' }} />
      <HeroShip ship={ship} cargo={cargo} />
      <SitePlatformDeck />
      <circle data-site-status="true" cx="48" cy="95" r="1.5" fill={flow !== null && dim < 1 ? 'var(--sim-glow-free)' : '#647b79'} style={{ fill: flow !== null && dim < 1 ? 'var(--sim-glow-free)' : '#647b79' }} />
      <SitePlatformTop />
      <SiteLoadingArm />
      {/* One route carries the hose, the CO₂ and the pulses, so all three move together with the carrier. */}
      <use href="#site-feed-route" stroke={heroTone('#0b1523', '#1d2a36')} strokeWidth="4.6" strokeLinecap="round" />
      <use href="#site-feed-route" stroke={heroTone('#6d86a4', '#8fa1ad')} strokeOpacity=".5" strokeWidth="3.4" strokeDasharray=".006 .02" />
      {/* CO₂ runs from the carrier up the hose, down the arm, across the deck and down the conductor; the well carries it on. */}
      {flow !== null && <>
        {/* The hose drains first after shut-in, from the carrier to the arm. */}
        {hose > 0 && <g className="hero-well__flow">
          <use href="#site-feed-route" className="hero-well__co2 hero-hose__co2" strokeWidth="2.2" strokeDasharray={heroFillDash(heroLineFill(fill, 'hose'), hose)} />
          {dim < 1 && <use href="#site-feed-route" className="hero-well__pulse hero-hose__co2" strokeWidth="2.2" stroke="url(#site-flow-x)" strokeDasharray={heroFillDash(heroLineFill(fill, 'hose'), hose)} />}
        </g>}
        {/* The deck pipe and the conductor stay filled after shut-in: dim, with no pulses and no glow. */}
        {heroLineFill(fill, 'deck') > 0 && <g className="hero-well__flow" style={heroShutStyle(dim)}>
          <path d={HERO_SITE_PIPE_FLOW} pathLength="1" className="hero-well__co2" strokeWidth="2" strokeDasharray={heroFillDash(heroLineFill(fill, 'deck'))} style={heroShutCore(dim)} />
          {dim < 1 && fill >= HERO_LINE_PARTS.deck[1] && <g opacity={heroSiteRound(1 - dim)}>
            <path d="M132 86L119 90V101H48" className="hero-well__pulse" strokeWidth="2" stroke="url(#site-flow-x)" />
            <path d="M48 101V160" className="hero-well__pulse" strokeWidth="2" stroke="url(#site-flow-y)" />
          </g>}
        </g>}
      </>}
      {/* The coupling at the free end of the hose. */}
      <g id="site-hose-end" transform={`translate(${HERO_HOSE_AT_REST.x} ${HERO_HOSE_AT_REST.y})`}>
        <path d="M-2.6 -1.6H2.6V3.4H-2.6Z" fill={heroTone('#8c7433', '#d9b03f')} /><path d="M-3.4 3.4H3.4" stroke={heroTone('#a9bfd8', '#f4f6f7')} strokeWidth="1.4" />
      </g>
    </svg>
  </div>
));

const SiteDefs = React.memo(() => (
  <defs>
    <linearGradient id="site-steel" x1="0" y1="0" x2="1" y2="0"><stop stopColor={heroTone('#16222f')} /><stop offset=".65" stopColor={heroTone('#2b3d53')} /><stop offset="1" stopColor={heroTone('#6d86a4')} /></linearGradient>
        <linearGradient id="site-module" x1="0" y1="0" x2="0" y2="1"><stop stopColor={heroTone('#2c3f57', '#8c9aa3')} /><stop offset="1" stopColor={heroTone('#172438', '#67757f')} /></linearGradient>
        <linearGradient id="site-accom" x1="0" y1="0" x2="1" y2="0"><stop stopColor={heroTone('#223349', '#a9b4bb')} /><stop offset=".8" stopColor={heroTone('#2c4058', '#c0c9ce')} /><stop offset="1" stopColor={heroTone('#3b5372', '#e3e8ea')} /></linearGradient>
        <radialGradient id="site-flood"><stop stopColor="#f6dca6" stopOpacity=".42" /><stop offset=".45" stopColor="#f0c987" stopOpacity=".12" /><stop offset="1" stopColor="#f0c987" stopOpacity="0" /></radialGradient>
        <radialGradient id="site-bloom"><stop stopColor="#efcf95" stopOpacity=".16" /><stop offset="1" stopColor="#efcf95" stopOpacity="0" /></radialGradient>
        <linearGradient id="ship-hull" x1="0" y1="0" x2="0" y2="1"><stop stopColor={heroTone('#27394f', '#4d6f8c')} /><stop offset=".55" stopColor={heroTone('#162334', '#395872')} /><stop offset="1" stopColor={heroTone('#0d1622', '#2a4357')} /></linearGradient>
        <linearGradient id="ship-tank" x1="0" y1="0" x2="0" y2="1"><stop stopColor={heroTone('#8ea4bd', '#f4f6f7')} /><stop offset=".3" stopColor={heroTone('#4b6180', '#d5dcdf')} /><stop offset="1" stopColor={heroTone('#1c2a3e', '#8f9ca5')} /></linearGradient>
        <linearGradient id="ship-rotor" x1="0" y1="0" x2="1" y2="0"><stop stopColor={heroTone('#22344c', '#aab6bd')} /><stop offset=".6" stopColor={heroTone('#4b6180', '#e6eaec')} /><stop offset="1" stopColor={heroTone('#7d93ad', '#c9d2d6')} /></linearGradient>
        <clipPath id="ship-rotor-clip"><path d="M163.5 81H172.5V118H163.5Z" /></clipPath>
        <clipPath id="ship-waterline"><path d="M100 0H440V152.4H100Z" /></clipPath>
        {HERO_SHIP_TANKS.map(([x, w], i) => <clipPath key={x} id={`ship-window-${i}`}><rect x={x + 18} y="117.4" width={w - 36} height="10.4" rx="2.6" fill="#fff" /></clipPath>)}
        <path id="site-feed-route" pathLength="1" d={HERO_HOSE_AT_REST.d} />
  </defs>
));

// The loading arm on the east side of the deck: a pedestal, a braced arm and the wheel that carries the hose.
const SiteLoadingArm = React.memo(() => (
  <g stroke={heroTone('#8c7433', '#d9b03f')} strokeLinejoin="round">
    <path d="M119 101V78" stroke={heroTone('#4f6683', '#7f8d97')} strokeWidth="3" />
    <path d="M119 79L132 83M119 88L132 85M119 88L123.4 80.4L127.6 86.2L132 83" strokeWidth="1.1" />
    <circle cx="132" cy="84.6" r="2.6" fill={heroTone('#16222f', '#3a4a57')} strokeWidth="1" />
    <circle cx="119" cy="77" r="1.2" fill="#f6e3b8" stroke="none" />
  </g>
));

// From the back legs to the derrick.
const SitePlatformDeck = React.memo(() => (
  <>
    {/* Back legs and bracing, thinner and hazier with distance. */}
      <g opacity=".55" stroke={heroTone('#2a3d56')}>
        <path d={`M32 101L24 ${HERO_SITE_WATERLINE + 14}M88 101L98 ${HERO_SITE_WATERLINE + 14}`} strokeWidth="3.6" />
        <path d={`M30 116H90M28 131H93M30 116L59 131L90 116M28 131L60 ${HERO_SITE_WATERLINE}L93 131`} strokeWidth="1.1" />
      </g>
      {/* Front legs: battered steel, a yellow splash zone above the waterline, moonlight on the right edge. */}
      <path d="M20 104L8 160M76 104L88 160" stroke="url(#site-steel)" strokeWidth="5.6" />
      <path d="M76.8 104L88.8 160" stroke={heroTone('#a9bfd8')} strokeOpacity=".5" strokeWidth=".8" />
      <path d={`M14.2 132L11.6 ${HERO_SITE_WATERLINE}M81.8 132L84.4 ${HERO_SITE_WATERLINE}`} stroke={heroTone('#8c7433', '#c9a53c')} strokeWidth="5.8" opacity=".85" />
      <path d={`M16 118H80M14 132H82M16 118L48 132L80 118M14 132L48 ${HERO_SITE_WATERLINE}L82 132M16 118L48 104L80 118`} stroke={heroTone('#35495f')} strokeWidth="1.5" />
      {/* The well conductor is clamped to the jacket. */}
      <path d="M48 104V160" stroke={heroTone('#3a4f69')} strokeWidth="2.4" />
      {[118, 132].map(y => <path key={y} d={`M45 ${y}h6`} stroke={heroTone('#6d86a4')} strokeWidth="1.2" />)}
      <path d={`M84 110L92 ${HERO_SITE_WATERLINE + 14}`} stroke={heroTone('#4a6382')} strokeWidth="1.4" />
      {/* The sea darkens the legs below the waterline. Foam rings the legs at the waterline. */}
      <path d={`M11.6 ${HERO_SITE_WATERLINE}L8 160M84.4 ${HERO_SITE_WATERLINE}L88 160M22.2 ${HERO_SITE_WATERLINE}L24 160M96.6 ${HERO_SITE_WATERLINE}L98 160M48 ${HERO_SITE_WATERLINE}V160`} stroke="var(--wx-near, #07101c)" strokeOpacity=".72" strokeWidth="6" />
      <g className="foam" stroke="#dfe9f5" strokeLinecap="round" fill="none">
        <path d={`M2 ${HERO_SITE_WATERLINE + .5}q6 -1.6 12 0M80 ${HERO_SITE_WATERLINE + .5}q6 -1.6 12 0M44 ${HERO_SITE_WATERLINE + .5}q4 -1.2 8 0`} strokeOpacity=".55" strokeWidth=".9" />
        <path d={`M0 ${HERO_SITE_WATERLINE + 2.2}q8 1 16 0M78 ${HERO_SITE_WATERLINE + 2.2}q8 1 16 0`} strokeOpacity=".25" strokeWidth=".7" />
      </g>
      {/* Lamp reflections on the water: short horizontal dashes that shimmer. */}
      <g style={{ opacity: 'var(--wx-lamps, 1)' }}>{HERO_PLATFORM_LAMPS.map(([x, color, strength], i) => <g key={x} className="refl" style={{ '--rd': `${(-i * .41).toFixed(2)}s` }}>
        <path d={`M${x - 2.6} ${HERO_SITE_WATERLINE + 2}h5.2M${x - 1.6} ${HERO_SITE_WATERLINE + 5}h3.4M${x - 2.2} ${HERO_SITE_WATERLINE + 8}h4.2M${x - 1.2} ${HERO_SITE_WATERLINE + 11}h2.6`}
          stroke={color} strokeOpacity={heroSiteRound(strength * .65)} strokeWidth="1" strokeLinecap="round" />
      </g>)}</g>
      {/* Cellar deck truss and main deck with handrail. */}
      <path d="M-8 104H118V111H-8Z" fill={heroTone('#111b28')} />
      <path d={HERO_PLATFORM_STEEL.truss} stroke={heroTone('#2f425a')} strokeWidth=".7" />
      <path d="M-8 104H118" stroke={heroTone('#4f6683')} strokeWidth=".8" />
      <path d="M-8 97H118V101H-8Z" fill={heroTone('#1d2c40')} stroke={heroTone('#89a0bd')} strokeOpacity=".35" strokeWidth=".5" />
      <path d={`M-6 94H116${HERO_PLATFORM_STEEL.rail}`} stroke={heroTone('#6d86a4')} strokeOpacity=".5" strokeWidth=".5" />
      {/* Process module with ribbed cladding and a stair tower. */}
      <path d="M-2 97V66H58V97Z" fill="url(#site-module)" stroke={heroTone('#89a0bd')} strokeOpacity=".3" strokeWidth=".5" />
      <path d={HERO_PLATFORM_STEEL.cladding} stroke={heroTone('#0e1826', '#4f5d68')} strokeOpacity=".55" strokeWidth=".6" />
      <path d="M-8 97V70H-2V97ZM-8 78L-2 74M-8 86L-2 82M-8 94L-2 90" stroke={heroTone('#4a6080')} strokeWidth=".6" fill={heroTone('#131f2f')} />
      {HERO_MODULE_WINDOWS.map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width="4" height="2.4" fill={heroTone('#f0cd8e', '#33434f')} opacity=".75" />)}
      <path d="M4 66V62H54V66" stroke={heroTone('#3d5170')} strokeWidth=".8" />
      {/* Accommodation, lit, with moonlight on its right face. */}
      <path d="M62 97V56H114V97Z" fill="url(#site-accom)" stroke={heroTone('#89a0bd')} strokeOpacity=".35" strokeWidth=".5" />
      <path d="M114 56V97" stroke={heroTone('#b5c8de')} strokeOpacity=".45" strokeWidth=".8" />
      {HERO_ACCOM_WINDOWS.map(([x, y, color, opacity]) => <rect key={`${x}-${y}`} x={heroSiteRound(x)} y={y} width="3.2" height="2.6" fill={heroTone(color, '#33434f')} opacity={opacity} />)}
      {/* Two orange lifeboats on davits, under the accommodation. */}
      {[94, 106].map(x => <g key={x}>
        <path d={`M${x} 101v3`} stroke={heroTone('#56708f')} strokeWidth=".6" />
        <rect x={x - 5} y="103.5" width="10" height="4.2" rx="2.1" fill="#d9822b" />
        <rect x={x - 4} y="103.8" width="8" height="1.3" rx=".6" fill="#f3b46a" opacity=".7" />
      </g>)}
      {/* Helideck on struts: green perimeter lights, the circle and the H in perspective. */}
      <path d="M66 56L74 51M112 56L104 51M120 52L110 56" stroke={heroTone('#3b5070')} strokeWidth="1" />
      <path d="M58 51H128L133 47H63Z" fill={heroTone('#26384f')} stroke={heroTone('#9fb3c8')} strokeOpacity=".5" strokeWidth=".5" />
      <ellipse cx="96" cy="49" rx="17" ry="1.6" fill="none" stroke="#e7c25a" strokeOpacity=".55" strokeWidth=".5" />
      <path d="M92 49.6h8M93 48.4v2.4M99 48.4v2.4" stroke="#e8edf2" strokeOpacity=".5" strokeWidth=".5" />
      {[60, 72, 84, 96, 108, 120, 130].map(x => <circle key={x} cx={x} cy={x > 125 ? 49 : 51} r=".75" fill="#7dfca0" />)}
      {/* Radio mast with a red light. */}
      <path d="M70 56V30M66 36h8M67 42h6" stroke={heroTone('#5c7392')} strokeWidth=".7" />
      <circle className="beacon" cx="70" cy="29" r="1.3" fill="#ff5a4f" />
      {/* Workover derrick over the well bay: the injection well runs straight down beneath it. */}
      <path d={HERO_PLATFORM_STEEL.derrick} stroke={heroTone('#4a5f7a', '#5d6c77')} strokeWidth=".85" />
      <path d="M56 97L51 20" stroke={heroTone('#a9bfd8')} strokeOpacity=".4" strokeWidth=".6" />
      <path d="M44 20H52V16H44Z" fill={heroTone('#2c4060')} />
      <circle className="beacon slow" cx="48" cy="14" r="1.8" fill="#ff5a4f" />
  </>
));

// The crane, the floodlights and the corner lights.
const SitePlatformTop = React.memo(() => (
  <>
    {/* Pedestal crane: lattice boom resting over the water, a lit cab. */}
      <path d="M6 66V58H14V66Z" fill={heroTone('#22344b')} />
      <path d="M2 50H16V58H2Z" fill={heroTone('#2b3e57', '#c39c42')} stroke={heroTone('#89a0bd')} strokeOpacity=".35" strokeWidth=".5" />
      <rect x="4" y="52" width="5" height="3" fill={heroTone('#f0cd8e', '#33434f')} opacity=".85" />
      <path d={HERO_PLATFORM_STEEL.boom} stroke={heroTone('#53698a', '#b8923a')} strokeWidth=".7" fill="none" />
      <path d="M-66 20V46" stroke={heroTone('#7d93ad', '#3f4f5b')} strokeOpacity=".55" strokeWidth=".5" />
      <circle className="beacon" cx="-66" cy="19" r="1.3" fill="#ff5a4f" />
      {/* Floodlights on the decks with their glow. White corner lights flash Morse U. */}
      {HERO_PLATFORM_FLOODS.map(([x, y]) => <g key={`${x}-${y}`}>
        <circle cx={x} cy={y} r="1" fill="#fff3d6" />
        <ellipse cx={x} cy={y + 5} rx="16" ry="9" fill="url(#site-flood)" style={{ opacity: 'var(--wx-lamps, 1)' }} />
      </g>)}
      <circle className="morse" cx="-7" cy="100" r="1.2" fill="#ffffff" /><circle className="morse" cx="117" cy="100" r="1.2" fill="#ffffff" />
  </>
));

const HeroName = ({ variant }) => {
  const titleRef = useRef(null);
  useEffect(() => {
    const title = titleRef.current;
    const hero = title.closest('#home');
    const words = [...title.querySelectorAll('.hero-name-word')];
    const contours = [...title.querySelectorAll('.hero-name-contour')];
    const motion = window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
    let frame;
    const reset = () => {
      window.cancelAnimationFrame(frame);
      title.style.transform = '';
      title.removeAttribute('data-lit');
      contours.forEach(contour => contour.style.transform = '');
    };
    const move = event => {
      if (!motion.matches || event.pointerType !== 'mouse') return;
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        const rect = title.getBoundingClientRect();
        if (!rect.width || !rect.height) return reset();
        const x = (event.clientX - rect.left) / rect.width;
        const y = (event.clientY - rect.top) / rect.height;
        const near = x > -0.25 && x < 1.25 && y > -1 && y < 2;
        if (!near) return reset();
        const dx = Math.max(-1, Math.min(1, (x - 0.5) * 2)) * 4;
        const dy = Math.max(-1, Math.min(1, (y - 0.5) * 2)) * 3;
        title.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
        title.setAttribute('data-lit', '');
        contours.forEach(contour => {
          const depth = Number(contour.dataset.depth);
          contour.style.transform = `translate3d(${depth * (0.3 + dx * 0.05)}px, ${depth * (0.2 + dy * 0.04)}px, 0)`;
        });
        words.forEach(word => {
          const bounds = word.getBoundingClientRect();
          word.style.setProperty('--name-light-x', `${(event.clientX - bounds.left) / bounds.width * 100}%`);
        });
      });
    };
    hero.addEventListener('pointermove', move, { passive: true });
    hero.addEventListener('pointerleave', reset);
    window.addEventListener('scroll', reset, { passive: true });
    motion.addEventListener('change', reset);
    return () => {
      reset();
      hero.removeEventListener('pointermove', move);
      hero.removeEventListener('pointerleave', reset);
      window.removeEventListener('scroll', reset);
      motion.removeEventListener('change', reset);
    };
  }, []);

  return (
    <h1 ref={titleRef} id="hero-name" className="hero-name" data-name-style={variant} aria-label="Sa’eed Telvari">
      {['Sa\u2019eed', 'Telvari'].map((word, index) => (
        <React.Fragment key={word}>
          {index > 0 && ' '}
          <span className="hero-name-word" data-word={word} aria-hidden="true">
            {variant === 'contour' && (
              <span className="hero-name-contours">
                {[1, 2, 3, 4, 5, 6].map(depth => (
                  <span key={depth} className="hero-name-contour" data-depth={depth} data-word={word}
                    style={{ '--contour-depth': depth }}>{word}</span>
                ))}
              </span>
            )}
            <span className="hero-name-ink" data-word={word}>{word}</span>
          </span>
        </React.Fragment>
      ))}
    </h1>
  );
};

const Identity = React.memo(({ onNavigate }) => (
  <div className="hero-identity" data-name-style="contour">
    <p className="hero-role hero-reveal">PhD candidate, Heriot-Watt University</p>
    <HeroName variant="contour" />
    <p className="hero-summary hero-reveal">
      I build fast models of CO<sub>2</sub> storage in depleted gas fields, about two orders of magnitude faster than full 3D{' '}
      (<a className="hero-summary__source" href="#pub-ve-depleted-gas-2026" onClick={event => onNavigate && onNavigate('publications', event)}>paper, 2026</a>).
    </p>
    <div className="hero-actions hero-reveal">
      <a className="btn btn--primary" href="./simulator.html" onClick={event => onNavigate && onNavigate('simulator', event)}>
        <Icon name="play" size={14} />Open the VE simulator
      </a>
      <a className="btn btn--quiet" href="./ve-story.html" onClick={event => onNavigate && onNavigate('story', event)}>How VE models work</a>
      <ul className="hero-profiles">
        {HERO_PROFILES.map(({ icon, label, href }) => (
          <li key={icon}>
            <a href={href} aria-label={label} title={label} {...(href.startsWith('http') ? { target: '_blank', rel: 'noreferrer' } : {})}>
              <Icon name={icon} size={18} />
            </a>
          </li>
        ))}
      </ul>
    </div>
  </div>
));

Object.assign(window, { SubsurfaceHero });
