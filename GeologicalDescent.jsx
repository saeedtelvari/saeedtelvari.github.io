// A continuous material cutaway, from the hero's aquifer to crystalline basement. The rock is
// drawn below the hero, behind every section sheet and the footer (the last measured height).
// ---- rock colours (pure): sea blue, green slate, plum shale and indigo, from the top to the basement
const DESCENT_ZONES = [[34, 78, 116], [28, 92, 92], [88, 58, 104], [68, 78, 142]];
const DESCENT_LIGHTS = [[164, 208, 236], [156, 214, 204], [214, 180, 224], [178, 190, 246]];
const DESCENT_SHADE = { shale: .7, siltstone: .86, sandstone: 1.02, limestone: 1.12, dolomite: 1.06, basement: .66, chalk: 1.26, conglomerate: .94, coal: .4, salt: 1.34 };
// The rock starts in the slate of the hero's underburden.
const DESCENT_START = [42, 59, 86];
// Each zone keeps its colour beside its own section. The colour changes only near the join of two sections.
// tops has the top of each section and then the end of the last one.
const descentMix = (table, y, tops) => {
  let i = 0;
  while (i < table.length - 1 && y > (tops[i + 1] + tops[i + 2]) / 2) i++;
  // The nearest join above or below, and how far the colour is across it.
  const across = join => {
    const reach = Math.min(340, (tops[join] - tops[join - 1]) * .45, (tops[join + 1] - tops[join]) * .45);
    const t = Math.max(0, Math.min(1, (y - tops[join] + reach) / (2 * reach)));
    return t * t * (3 - 2 * t);
  };
  const t = i < table.length - 1 ? across(i + 1) : 1;
  const from = table[Math.min(i, table.length - 1)], to = table[Math.min(i + 1, table.length - 1)];
  // Halfway from green to plum the mix is grey, so the path goes through blue.
  const blue = i === 1 ? 4 * t * (1 - t) : 0;
  return from.map((value, n) => value + (to[n] - value) * t + blue * [-10, 0, 34][n]);
};
const descentColor = (y, tops, material) => {
  const lead = Math.max(0, Math.min(1, y / Math.min(620, tops[1] * .45)));
  // The beds near the hero have almost the same tone, as in the underburden.
  const shade = .74 + (DESCENT_SHADE[material] - .74) * (.25 + .75 * lead);
  return `rgb(${descentMix(DESCENT_ZONES, y, tops).map((value, n) => Math.round((DESCENT_START[n] + (value - DESCENT_START[n]) * lead) * shade)).join(' ')})`;
};
const descentLight = (y, tops) => descentMix(DESCENT_LIGHTS, y, tops).map(Math.round).join(' ');
// ---- end rock colours

// ---- rock section (pure; tests/geological-descent.test.js evaluates this block)
// The section below the hero, in px. From the top: sandstone, shale and chalk, an old erosion surface with tilted beds and coal
// below it, a salt dome that lifts the beds over it, and the basement. Each entry is a rock and its relative thickness.
const DESCENT_UPPER = [['shale', .6], ['siltstone', .4], ['sandstone', .9], ['shale', .25], ['sandstone', .5], ['siltstone', .3], ['shale', .85],
  ['chalk', 1.3], ['shale', .16], ['chalk', .8], ['siltstone', .3], ['sandstone', 1.35], ['shale', .3], ['siltstone', .45], ['shale', .6],
  ['sandstone', 1], ['siltstone', .35], ['limestone', .55], ['shale', .9], ['limestone', .35], ['shale', .2], ['sandstone', 1.4], ['siltstone', .4],
  ['shale', .65], ['sandstone', .75], ['conglomerate', .3]];
const DESCENT_LOWER = [['sandstone', .7], ['shale', .3], ['coal', .1], ['sandstone', .9], ['siltstone', .35], ['coal', .12], ['shale', .6], ['sandstone', .5],
  ['shale', .25], ['coal', .1], ['sandstone', 1.1], ['siltstone', .3], ['shale', .6], ['sandstone', .6], ['dolomite', .4]];
const DESCENT_DEEP = [['salt', 1], ['dolomite', .16], ['sandstone', .34], ['shale', .2], ['basement', 1]];
const descentRandom = seed => { const n = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return n - Math.floor(n); };
const DESCENT_STEP = 10; // px between two columns

const descentRock = (width, heights) => {
  const total = heights.reduce((sum, height) => sum + height, 0), footer = heights[heights.length - 1];
  const tops = heights.slice(0, -1).reduce((list, height) => [...list, list[list.length - 1] + height], [0]);
  const small = Math.max(.42, Math.min(1, width / 1100)); // a phone gets the same shapes at a smaller size
  const last = tops.length - 2, lastHeight = heights[last];
  // The erosion surface and the salt lie in the open gaps between the sheets.
  const erosion = tops[Math.max(1, last - 1)] - 24, salt = tops[last] + Math.min(150, lastHeight * .22);
  const saltBase = tops[last] + lastHeight * .5, floor = tops[last] + lastHeight * .7;
  const rocks = [...DESCENT_UPPER, ...DESCENT_LOWER, ...DESCENT_DEEP].map(([rock]) => rock);
  const nU = DESCENT_UPPER.length, nL = DESCENT_LOWER.length, nS = nU + nL;
  const spread = (list, from, to) => {
    const sum = list.reduce((all, [, part]) => all + part, 0);
    let y = from;
    return list.map(([, part]) => { const start = y; y += part / sum * (to - from); return start; });
  };
  const tilt = 150 * small;
  // The level of the top of each bed before folds. The tilted beds start above the erosion surface, which cuts them.
  const levels = [...spread(DESCENT_UPPER, 0, erosion), ...spread(DESCENT_LOWER, erosion - tilt, salt), salt,
    ...spread(DESCENT_DEEP.slice(1, 4), saltBase, floor), floor, total];
  const smooth = value => { const t = Math.max(0, Math.min(1, value)); return t * t * (3 - 2 * t); };
  const fold = (level, x) => {
    const u = x / small;
    return Math.min(1, level / 90) * (24 * Math.sin(u / 390 + .6 + level / 900) + 11 * Math.sin(u / 165 + level / 280)) * small;
  };
  const bump = x => Math.exp(-(((x / width) - .76) ** 2) / (2 * .125 ** 2));
  const rough = (x, seed) => (Math.sin(x / 37 / small + seed) + .6 * Math.sin(x / 17 / small + seed * 2.3)) * 2.4 * small;
  const count = Math.ceil(width / DESCENT_STEP) + 1;
  // Each column gives every contact in order. A contact never goes above the one before it: that makes the pinch-outs and the cut beds.
  const columns = Array.from({ length: count }, (_, k) => {
    const x = Math.min(width, k * DESCENT_STEP);
    const cut = erosion + fold(erosion, x) + rough(x, 3) + 9 * small * Math.sin(x / 95 / small);
    let y = 0;
    return levels.map((level, i) => {
      if (i === 0) return 0;
      if (i === levels.length - 1) return total;
      let at = level + fold(level, x);
      if (i < nU) {
        if (rocks[i - 1] === 'sandstone') at += rough(x, i); // a river cut the bed below the sand
        if (i === 4) at -= 60 * small * smooth((x / width - .55) / .4);  // the sand below thickens to the right
        if (i === 16) at -= 70 * small * smooth((.45 - x / width) / .4); // and here to the left
      } else if (i < nS) {
        const deep = (level - levels[nU]) / (salt - levels[nU]);
        at += tilt * (1 - deep) * (1 - 2 * x / width) - (salt - tops[last] + 78 * small) * bump(x) * deep ** 2.2;
        at = Math.max(at, cut);
      } else if (i === nS) at -= (salt - tops[last] + 78 * small) * bump(x);
      if (i === nU) at = cut;
      y = Math.max(y, at);
      return y;
    });
  });
  const base = (i, x) => {
    const p = Math.max(0, Math.min(count - 1.001, x / DESCENT_STEP)), k = Math.floor(p), n = Math.floor(i), f = i - n;
    const at = level => columns[k][level] + (columns[k + 1][level] - columns[k][level]) * (p - k);
    return f ? at(n) * (1 - f) + at(n + 1) * f : at(n);
  };
  // Normal faults: the rock above the plane slides down and the rock below it lifts a little. The shift is largest in the middle of
  // a fault and dies out at its two ends and away from it. x and y are the middle of the fault, and slope is its lean.
  const edge = Math.min(112, width * .16);
  const y1 = tops[1], y2 = tops[Math.max(1, last - 1)], h0 = heights[0], h1 = y2 - y1 || h0, h2 = tops[last] - y2 || lastHeight;
  const faults = [
    { x: edge, y: h0 * .36, slope: .3, length: 780, throw: 74 },
    { x: width - edge, y: h0 * .6, slope: -.32, length: 760, throw: 66 },
    { x: width * .3, y: y1 - 14, slope: .42, length: 560, throw: 58 },
    { x: width * .7, y: y1 + 8, slope: -.42, length: 520, throw: 46 },
    { x: width - edge, y: y1 + h1 * .5, slope: .28, length: 640, throw: 70 },
    { x: edge, y: y1 + h1 * .56, slope: -.28, length: 640, throw: 64 },
    { x: width * .27, y: y2 + 4, slope: -.42, length: 520, throw: 56 },
    { x: edge, y: y2 + h2 * .55, slope: .26, length: 460, throw: 48 },
    { x: width * .3, y: tops[last] + 30, slope: .4, length: 420, throw: 40 },
  ].map(fault => ({ ...fault, length: fault.length * Math.max(.6, small), throw: fault.throw * small }));
  const faultX = (fault, y) => fault.x + (y - fault.y) * fault.slope;
  // share is .72 for the rock above the plane and -.28 for the rock below it.
  const slide = (fault, x, y, share) => {
    const t = (y - fault.y) / fault.length + .5;
    return t <= 0 || t >= 1 ? 0 : fault.throw * share * Math.sin(Math.PI * t) ** 2 * Math.exp(-Math.abs(x - faultX(fault, y)) / (240 * small));
  };
  // One fault after the other moves the rock. At x, the rock above the plane goes down and stays above it, and the rock below goes up
  // and stays below it. Rock that has no place at x lies on the plane, so the order of the beds never changes.
  const carry = (x, y, from = 0, to = faults.length) => {
    for (let n = from; n < to; n++) {
      const plane = faults[n].y + (x - faults[n].x) / faults[n].slope, down = y + slide(faults[n], x, y, .72), up = y + slide(faults[n], x, y, -.28);
      y = down < plane ? down : up > plane ? up : plane;
    }
    return y;
  };
  // The depth of a contact, or of a place between two contacts, at x.
  const depth = (i, x) => (i === 0 || i >= levels.length - 1 ? base(i, x) : carry(x, base(i, x)));
  // A contact from left to right. At a fault it ends on the plane and starts again on the plane at the other side.
  // The two points at a fault have the number of the fault as their third value.
  const contact = i => {
    const cuts = [];
    if (i > 0 && i < levels.length - 1) faults.forEach((fault, n) => {
      const meet = share => {
        let y = fault.y, next = y;
        for (let k = 0; k < 40; k++) {
          const x = Math.max(0, Math.min(width, faultX(fault, y))), before = carry(x, base(i, x), 0, n);
          next = before + slide(fault, x, before, share);
          y = (y + next) / 2;
        }
        return { x: faultX(fault, y), y, met: Math.abs(next - y) < .3 };
      };
      const above = meet(.72), below = meet(-.28), [left, right] = fault.slope > 0 ? [below, above] : [above, below];
      if (above.met && below.met && above.y - below.y > .2 && left.x > 0 && right.x < width) {
        cuts.push([left, right].map(({ x, y }) => [x, carry(x, y, n + 1), n]));
      }
    });
    cuts.sort((a, b) => a[0][0] - b[0][0]);
    const points = [];
    let from = -1;
    for (const cut of [...cuts, null]) {
      const to = cut ? cut[0][0] : width + 1;
      for (let k = Math.max(0, Math.floor(from / DESCENT_STEP)); k < count; k++) {
        const x = Math.min(width, k * DESCENT_STEP);
        if (x >= to) break;
        if (x > from && !(points.length && x <= points[points.length - 1][0])) points.push([x, depth(i, x)]);
      }
      if (cut && to > from) { points.push(...cut); from = cut[1][0]; }
    }
    return points;
  };
  // A fault plane as a line. A later fault can move it a little.
  const plane = n => Array.from({ length: 41 }, (_, k) => {
    const y = faults[n].y + (k / 40 - .5) * faults[n].length, x = faultX(faults[n], y);
    return [x, carry(x, y, n + 1)];
  });
  return { width, total, tops, small, rocks, levels, faults, faultX, plane, depth, contact, contacts: levels.map((_, i) => contact(i)), erosion: nU, salt: nS };
};

// Fossils: one path each, about 2 units wide, with the middle at 0 0.
const DESCENT_FOSSILS = (() => {
  const f = value => value.toFixed(3);
  const spiral = turn => { const r = .1 * Math.exp(.125 * turn); return [r * Math.cos(turn), r * Math.sin(turn)]; };
  const ammonite = `M${Array.from({ length: 74 }, (_, n) => spiral(n / 4)).map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}`
    + Array.from({ length: 34 }, (_, n) => { const t = 7.2 + n / 3; const [a, b] = spiral(t), [c, d] = spiral(t - 5.4); return `M${f(a)} ${f(b)}L${f(c)} ${f(d)}`; }).join('');
  const shell = `M0 .7C-.5 .6-1 .1-.9-.3C-.7-.8 .7-.8 .9-.3C1 .1 .5 .6 0 .7Z${[-.72, -.45, -.18, .1, .38, .66].map(x => `M0 .7Q${f(x * .7)} 0 ${f(x)} ${f(-.62 + x * x * .35)}`).join('')}`;
  const belemnite = 'M-1 0C-.6-.2 .5-.22 1-.2L1 .2C.5 .22-.6 .2-1 0ZM.45-.2L.9 0L.45 .2';
  const fern = `M-1 .15Q0-.1 1-.2${Array.from({ length: 13 }, (_, n) => { const x = -.85 + n * .14, y = .12 - (x + 1) * .16, l = .16 + .3 * Math.sin((n + 1.5) / 15 * Math.PI); return `M${f(x)} ${f(y)}q${f(l * .45)} ${f(-l * .5)} ${f(l * .35)} ${f(-l * 1.25)}M${f(x)} ${f(y)}q${f(l * .6)} ${f(l * .4)} ${f(l * .6)} ${f(l * 1.1)}`; }).join('')}`;
  const fish = `M-1 0C-.7-.35 0-.42 .62-.05L1-.32L.92 0L1 .32L.62 .05C0 .4-.7 .32-1 0ZM-.7-.02L.62 0${Array.from({ length: 9 }, (_, n) => { const x = -.4 + n * .11, l = .26 - n * .022; return `M${f(x)} ${f(-l)}L${f(x + .06)} 0L${f(x)} ${f(l)}`; }).join('')}M-.78-.08h.03`;
  return { ammonite, shell, belemnite, fern, fish };
})();
// Where a fossil lies: a target place, the size in px and the rocks that can hold it. The nearest bed with room takes it.
const descentFossils = rock => {
  const { width, tops, small, rocks, depth, faults, faultX } = rock, last = tops.length - 2;
  const y2 = tops[Math.max(1, last - 1)], side = Math.min(100, width * .1), wide = width > 1240;
  const marine = ['shale', 'chalk', 'limestone', 'siltstone'], land = ['shale', 'siltstone', 'sandstone'];
  return [
    ...(wide ? [['ammonite', side, tops[1] * .52, 25, marine], ['shell', width - side * .9, tops[1] * .3, 15, marine], ['belemnite', width - side, tops[1] * .82, 21, marine],
      ['fish', side * 1.05, tops[1] + (y2 - tops[1]) * .3, 30, marine], ['ammonite', width - side, tops[1] + (y2 - tops[1]) * .76, 20, marine],
      ['fern', side, y2 + (tops[last] - y2) * .3, 30, land], ['fern', width - side * .9, y2 + (tops[last] - y2) * .45, 26, land]] : []),
    ['shell', width * .52, tops[1] - 12, 15, marine], ['ammonite', width * .87, tops[1] - 8, 20, marine], ['fern', width * .5, y2 + 26, 24, land],
  ].flatMap(([kind, x, target, room, hosts]) => {
    const size = room * Math.max(.62, small);
    let best = null;
    rocks.forEach((name, i) => {
      if (!hosts.includes(name)) return;
      const top = depth(i, x), bottom = depth(i + 1, x), y = (top + bottom) / 2;
      const near = faults.some(fault => Math.abs(y - fault.y) < fault.length / 2 + size && Math.abs(x - faultX(fault, y)) < size * 1.5);
      if (bottom - top < size * 1.7 || near || Math.abs(y - target) > 330) return;
      if (!best || Math.abs(y - target) < Math.abs(best.y - target)) best = { kind, x, y, size, bed: i, turn: Math.atan2(depth(i + .5, x + 20) - depth(i + .5, x - 20), 40) * 180 / Math.PI };
    });
    return best ? [best] : [];
  });
};
// ---- end rock section

// Soft light moves slowly through the rock. Each bed has two wide lights in its own tone. They have their own speed, and
// they go left in one bed and right in the next, so the layers glow and fade at different times. Each light is a function
// of time. The canvas moves with the page, so a scroll does not shift the light against the rock.
const descentFlow = (canvas, flowRef) => {
  const box = canvas.parentElement, ctx = canvas.getContext('2d');
  const still = siteReducedMotion();
  const noise = seed => { const n = Math.sin(seed * 91.7 + 47.3) * 24634.6345; return n - Math.floor(n); };
  let frame = 0, last = 0, width = 0, height = 0, offset = -1;
  const lamp = { x: 0, y: 0, tx: 0, ty: 0, power: 0, on: false };
  const draw = now => {
    const flow = flowRef.current, area = box.getBoundingClientRect(), view = window.innerHeight;
    if (!flow || !area.height || area.top > view || area.bottom < 0) return;
    // The canvas is 1.6 windows tall. It moves only when the window comes near one of its ends.
    const tall = Math.min(area.height, Math.round(view * 1.6)), scroll = -area.top;
    if (offset < 0 || tall !== height || area.width !== width || (scroll < offset && offset > 0) || (scroll + view > offset + tall && offset + tall < area.height - 1)) {
      const ratio = Math.min(window.devicePixelRatio || 1, area.width < 700 ? 2 : 1.25);
      offset = Math.round(Math.max(0, Math.min(area.height - tall, scroll - view * .3)));
      if (tall !== height || area.width !== width) {
        width = area.width; height = tall;
        canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
        canvas.style.height = `${height}px`;
      }
      canvas.style.transform = `translateY(${offset}px)`;
    }
    const sx = width / 1440, sy = area.height / flow.total, k = canvas.width / width, time = now / 1000;
    ctx.setTransform(k, 0, 0, k, 0, -offset * k);
    ctx.clearRect(0, offset, width, height);
    for (const bed of flow.beds) {
      const low = Math.min(...bed.top) * sy, high = Math.max(...bed.bottom) * sy;
      if (high < offset || low > offset + height) continue;
      const shape = new Path2D();
      for (let n = 0; n <= 60; n++) shape.lineTo(n * 24 * sx, bed.top[n] * sy);
      for (let n = 60; n >= 0; n--) shape.lineTo(n * 24 * sx, bed.bottom[n] * sy);
      const reach = Math.max(240, width * .3), span = width + 2 * reach;
      for (let i = 0; i < 2; i++) {
        const travel = ((noise(bed.seed) + i / 2) * span + time * (30 + noise(bed.seed + .4) * 26)) % span - reach;
        const middle = bed.seed % 2 ? travel : width - travel;
        const light = ctx.createLinearGradient(middle - reach, 0, middle + reach, 0);
        [[0, 0], [.25, .3], [.5, 1], [.75, .3], [1, 0]].forEach(([at, share]) => light.addColorStop(at, `rgb(${bed.light} / ${share * bed.glow})`));
        ctx.fillStyle = light;
        ctx.fill(shape);
      }
    }
    // A soft lamp follows the mouse over the rock.
    if (lamp.power > .01) {
      const at = lamp.y - area.top, reach = 230;
      const light = ctx.createRadialGradient(lamp.x, at, 0, lamp.x, at, reach);
      [[0, 1], [.35, .55], [.7, .14], [1, 0]].forEach(([stop, share]) => light.addColorStop(stop, `rgb(196 220 244 / ${share * .15 * lamp.power})`));
      ctx.fillStyle = light;
      ctx.fillRect(lamp.x - reach, at - reach, 2 * reach, 2 * reach);
    }
  };
  const tick = now => {
    frame = requestAnimationFrame(tick);
    if (now - last < 32 || box.dataset.visible !== 'true') return;
    last = now;
    lamp.x += (lamp.tx - lamp.x) * .16; lamp.y += (lamp.ty - lamp.y) * .16;
    lamp.power += ((lamp.on ? 1 : 0) - lamp.power) * .08;
    draw(now);
  };
  // Under reduced motion one still picture follows the scroll.
  if (still) {
    const paint = () => draw(0);
    paint();
    window.addEventListener('scroll', paint, { passive: true });
    window.addEventListener('resize', paint);
    return () => { window.removeEventListener('scroll', paint); window.removeEventListener('resize', paint); };
  }
  const point = event => {
    if (event.pointerType !== 'mouse') return;
    lamp.tx = event.clientX; lamp.ty = event.clientY;
    if (!lamp.on && lamp.power < .02) { lamp.x = lamp.tx; lamp.y = lamp.ty; }
    lamp.on = event.clientY > box.getBoundingClientRect().top;
  };
  const leave = () => { lamp.on = false; };
  window.addEventListener('pointermove', point, { passive: true });
  document.documentElement.addEventListener('pointerleave', leave);
  frame = requestAnimationFrame(tick);
  return () => { cancelAnimationFrame(frame); window.removeEventListener('pointermove', point); document.documentElement.removeEventListener('pointerleave', leave); };
};

const GeologicalDescent = ({ children }) => {
  const rootRef = React.useRef(null);
  const [heights, setHeights] = React.useState([1100, 900, 1500, 850, 240]);
  const [width, setWidth] = React.useState(1440);
  // Photographic textures load once the rock scrolls into view; flat colours stand in until then.
  const [texturesOn, setTexturesOn] = React.useState(false);
  // The rock lies below the fold: build it after the hero has painted.
  const [artReady, setArtReady] = React.useState(false);
  const liveRef = React.useRef(null);
  // The live layer: a slow light in each bed. The art below fills flowRef with the beds.
  const flowRef = React.useRef(null);
  const canvasRef = React.useRef(null);

  React.useEffect(() => {
    if (!artReady || !canvasRef.current) return undefined;
    return descentFlow(canvasRef.current, flowRef);
  }, [artReady]);

  React.useEffect(() => {
    const ready = () => setArtReady(() => true);
    const idle = window.requestIdleCallback;
    const id = idle ? idle(ready, { timeout: 1500 }) : window.setTimeout(ready, 250);
    return () => (idle ? window.cancelIdleCallback(id) : window.clearTimeout(id));
  }, []);

  // Once drawn: size the textures and pause the flow streaks while they are off-screen.
  React.useEffect(() => {
    const live = liveRef.current;
    if (!artReady || !live || !live.measure) return;
    live.measure();
    live.root.querySelectorAll('.descent-motion').forEach(element => live.visibility.observe(element));
  }, [artReady]);

  React.useEffect(() => {
    // Captured once: a resize callback can still arrive after React has detached the ref.
    const root = rootRef.current;
    const sections = [...root.querySelectorAll('.section-panel'), root.querySelector('footer')];
    const measure = () => {
      const next = sections.map(section => Math.round(section.offsetHeight));
      setHeights(previous => next.some((height, i) => height !== previous[i]) ? next : previous);
      // The section is drawn in px, so the grains and the folds keep their shape. It follows the window in steps of 20 px.
      const wide = Math.max(320, Math.round(root.clientWidth / 20) * 20);
      setWidth(previous => (root.clientWidth && wide !== previous ? wide : previous));
    };
    const sizes = new ResizeObserver(measure);
    sections.forEach(section => sizes.observe(section));
    sizes.observe(root);
    measure();
    const visibility = new IntersectionObserver(entries => {
      entries.forEach(entry => { entry.target.dataset.visible = String(entry.isIntersecting); });
    });
    root.querySelectorAll('.descent-motion').forEach(element => visibility.observe(element));
    liveRef.current = { root, measure, visibility };
    const textures = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setTexturesOn(() => true);
      textures.disconnect();
    }, { rootMargin: '0px 0px -5% 0px' });
    textures.observe(root.querySelector('.section-panel') || root);
    return () => { sizes.disconnect(); visibility.disconnect(); textures.disconnect(); };
  }, []);

  const art = React.useMemo(() => {
  if (!artReady) return null;
  const rock = descentRock(width, heights);
  const { total, tops, small, rocks, levels, faults, plane, depth, contact, contacts } = rock;
  const random = descentRandom, fix = value => value.toFixed(1);
  // The photo for each rock. Salt has no photo.
  const photo = { chalk: 'limestone', conglomerate: 'siltstone', coal: 'shale' };
  const materials = [...new Set(rocks.filter(name => name !== 'salt').map(name => photo[name] || name))];
  const middle = i => (levels[i] + levels[i + 1]) / 2;
  const colors = rocks.map((name, i) => descentColor(middle(i) + (random(i + 90) - .5) * 160, tops, name));
  const trace = points => 'M' + points.map(([x, y]) => `${fix(x)} ${fix(y)}`).join('L');
  const beds = rocks.map((_, i) => `${trace(contacts[i])}L${trace([...contacts[i + 1]].reverse()).slice(1)}Z`);
  // The beds for the live layer, sampled at 61 points from left to right.
  const sampled = i => Float32Array.from({ length: 61 }, (_, n) => depth(i, n * width / 60));
  flowRef.current = { total, beds: rocks.slice(0, -1).map((name, i) => ({ seed: i, glow: i === 0 ? 0 : name === 'shale' || name === 'coal' ? .06 : .12,
    top: sampled(i), bottom: sampled(i + 1), light: descentLight(middle(i), tops) })) };
  const across = (gap, make) => Array.from({ length: Math.ceil(width / gap) + 1 }, (_, n) => make(n * gap, n)).join('');
  // The pattern inside a bed shows how the rock formed.
  const inner = (name, i) => {
    const lines = shares => shares.map(share => trace(contact(i + share))).join('');
    const thick = (levels[i + 1] - levels[i]);
    if (name === 'shale' || name === 'coal') { // thin mud layers that come and go
      return <path d={lines(Array.from({ length: Math.max(1, Math.min(9, Math.round(thick / 11))) }).map((_, n, all) => (n + .4 + random(i * 9 + n) * .5) / (all.length + .4)))}
        stroke="#cfe0f0" strokeOpacity=".13" strokeWidth=".8" strokeDasharray={`${90 + random(i) * 160} ${14 + random(i + 1) * 40} ${40 + random(i + 2) * 60} ${10 + random(i + 3) * 26}`} />;
    }
    if (name === 'sandstone') { // cross-beds: the slopes of old dunes and sand bars
      const sets = Math.max(1, Math.min(4, Math.round(thick / 46))), at = Array.from({ length: sets + 1 }, (_, n) => (n === 0 ? 0 : n === sets ? 1 : (n + (random(i * 7 + n) - .5) * .4) / sets));
      return <React.Fragment>
        <path d={at.slice(1).map((share, n) => across(15 + random(i * 3 + n) * 9, (x, k) => {
          const high = depth(i + at[n], x), low = depth(i + share, x), run = (low - high) * (1.5 + .5 * random(i + n)) * (random(i * 5 + n) > .3 ? -1 : 1);
          return random(k * 3 + i * 17 + n) < .16 ? '' : `M${fix(x)} ${fix(high)}q${fix(run * .28)} ${fix((low - high) * .78)} ${fix(run)} ${fix(low - high)}`;
        })).join('')} stroke="#0a1426" strokeOpacity=".2" strokeWidth=".9" />
        {sets > 1 && <path d={lines(at.slice(1, -1))} stroke="#dbe8f4" strokeOpacity=".2" strokeWidth="1" />}
      </React.Fragment>;
    }
    if (name === 'chalk' || name === 'limestone' || name === 'dolomite') { // blocks with joints, and flint in the chalk
      const rows = Math.max(1, Math.min(7, Math.round(thick / 24)));
      return <React.Fragment>
        <path d={lines(Array.from({ length: rows - 1 }, (_, n) => (n + 1) / rows))} stroke="#0a1426" strokeOpacity=".22" strokeWidth=".9" />
        <path d={Array.from({ length: rows }, (_, row) => across(58, (x, k) => {
          const at = x + (row % 2) * 29 + random(k + row * 13 + i) * 22, high = depth(i + row / rows, at), low = depth(i + (row + 1) / rows, at);
          return random(k * 7 + row + i) < .3 ? '' : `M${fix(at)} ${fix(high)}l${fix((random(k + i) - .5) * 5)} ${fix(low - high)}`;
        })).join('')} stroke="#0a1426" strokeOpacity=".17" strokeWidth=".8" />
        {name === 'chalk' && <path d={Array.from({ length: rows - 1 }, (_, row) => (row % 2 ? '' : across(34, (x, k) => {
          const seed = k * 5 + row * 31 + i, at = x + random(seed) * 24, a = (3.5 + random(seed + 1) * 6) * Math.max(.7, small), b = a * .42;
          return random(seed + 2) < .35 ? '' : `M${fix(at - a)} ${fix(depth(i + (row + 1) / rows, at))}a${fix(a)} ${fix(b)} 0 1 0 ${fix(2 * a)} 0a${fix(a)} ${fix(b)} 0 1 0 ${fix(-2 * a)} 0Z`;
        }))).join('')} fill="#0b1626" fillOpacity=".5" stroke="#eaf2fa" strokeOpacity=".22" strokeWidth=".8" />}
      </React.Fragment>;
    }
    if (name === 'siltstone') { // small sand lenses
      return <path d={[.3, .68].map((share, row) => across(52, (x, k) => {
        const seed = k * 3 + row * 41 + i, at = x + random(seed) * 34, a = 9 + random(seed + 1) * 15, y = depth(i + share, at);
const rise = depth(i + share, at + a) - depth(i + share, at - a);
        return Math.abs(rise) > a ? '' : `M${fix(at - a)} ${fix(y - rise / 2)}q${fix(a)} ${fix(rise / 2 - a * .3)} ${fix(2 * a)} ${fix(rise)}q${fix(-a)} ${fix(-rise / 2 + a * .2)} ${fix(-2 * a)} ${fix(-rise)}Z`;
      })).join('')} fill="#dbe8f4" fillOpacity=".12" />;
    }
    if (name === 'conglomerate') { // pebbles on the old erosion surface
      return <path d={[.32, .62, .86].map((share, row) => across(13, (x, k) => {
        const seed = k * 7 + row * 53, at = x + random(seed) * 9, a = (2.4 + random(seed + 1) * 4.6) * Math.max(.75, small), b = a * (.55 + random(seed + 2) * .3);
        return `M${fix(at - a)} ${fix(depth(i + share, at))}a${fix(a)} ${fix(b)} 0 1 0 ${fix(2 * a)} 0a${fix(a)} ${fix(b)} 0 1 0 ${fix(-2 * a)} 0Z`;
      })).join('')} fill="#dbe8f4" fillOpacity=".2" stroke="#0a1426" strokeOpacity=".3" strokeWidth=".7" />;
    }
    if (name === 'salt') { // salt flows: its bands follow the dome
      return <path d={lines([.08, .17, .3, .46, .64, .82])} stroke="#eef3ff" strokeOpacity=".2" strokeWidth="1.6" />;
    }
    // Basement: joints and two old dykes.
    const deep = total - levels[i];
    return <React.Fragment>
      <path d={[.17, .83].map((at, n) => { const x = width * at, lean = (n ? -.5 : .42) * deep; return `M${fix(x)} ${fix(levels[i] - 60)}l${fix(lean)} ${fix(deep + 60)}h${20 * small + 6}l${fix(-lean)} ${fix(-deep - 60)}Z`; }).join('')} fill="#dbe8f4" fillOpacity=".09" />
      <path d={across(38, (x, k) => { const y = levels[i] + random(k + 5) * deep, l = 26 + random(k + 9) * 60, lean = k % 3 ? .6 : -.5; return `M${fix(x)} ${fix(y)}l${fix(l * lean)} ${fix(l)}m${fix(-l * lean * .5)} ${fix(-l * .5)}l${fix(-l * lean * .7)} ${fix(l * .3)}`; })} stroke="#0a1426" strokeOpacity=".32" strokeWidth=".9" />
    </React.Fragment>;
  };
  const fossils = descentFossils(rock);

  return (
    <React.Fragment>
      <svg className="geological-descent-art" viewBox={`0 0 ${width} ${total}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          {/* The photos give the grain only. The colour comes from the flat bed below them. */}
          <filter id="descent-grey" colorInterpolationFilters="sRGB"><feColorMatrix type="saturate" values="0" /></filter>
          <linearGradient id="descent-wrap-x">
            {[0, .15, .5, .85, 1].map((offset, i) => <stop key={i} offset={offset} stopColor="#fff" stopOpacity={[0, .2, 1, .2, 0][i]} />)}
          </linearGradient>
          <linearGradient id="descent-wrap-y" x1="0" y1="0" x2="0" y2="1" href="#descent-wrap-x" />
          <mask id="descent-wrap-mask-x" x="0" y="0" width="840" height="840" maskUnits="userSpaceOnUse"><rect width="840" height="840" fill="url(#descent-wrap-x)" /></mask>
          <mask id="descent-wrap-mask-y" x="0" y="0" width="840" height="840" maskUnits="userSpaceOnUse"><rect width="840" height="840" fill="url(#descent-wrap-y)" /></mask>
          {/* Shared origins keep texture continuous across beds of the same material. */}
          {materials.map(material => (
            <React.Fragment key={material}>
              <pattern id={`descent-raw-${material}`} width="840" height="840" patternUnits="userSpaceOnUse">
                <image filter="url(#descent-grey)" href={texturesOn ? `./assets/geology-${material}.webp?v=3` : undefined} width="840" height="840" preserveAspectRatio="none" />
              </pattern>
              <pattern id={`descent-raw-${material}-x`} href={`#descent-raw-${material}`} patternTransform="translate(420 0)" />
              <pattern id={`descent-raw-${material}-y`} href={`#descent-raw-${material}`} patternTransform="translate(0 420)" />
              <pattern id={`descent-raw-${material}-xy`} href={`#descent-raw-${material}`} patternTransform="translate(420 420)" />
              {/* Each raw image edge is covered by its continuous half-tile offset. */}
              <pattern className="descent-material" id={`descent-rock-${material}`} width="840" height="840" patternUnits="userSpaceOnUse">
                <g className="descent-tile">
                  <rect width="840" height="840" fill={`url(#descent-raw-${material}-xy)`} />
                  <rect width="840" height="840" fill={`url(#descent-raw-${material}-y)`} mask="url(#descent-wrap-mask-x)" />
                  <g mask="url(#descent-wrap-mask-y)">
                    <rect width="840" height="840" fill={`url(#descent-raw-${material}-x)`} />
                    <rect width="840" height="840" fill={`url(#descent-raw-${material})`} mask="url(#descent-wrap-mask-x)" />
                  </g>
                </g>
              </pattern>
            </React.Fragment>
          ))}
          {beds.map((bed, i) => <clipPath key={i} id={`descent-bed-${i}`}><path d={bed} /></clipPath>)}
          <filter id="descent-mineral-grain">
            <feTurbulence type="fractalNoise" baseFrequency=".55" numOctaves="3" seed="19" stitchTiles="stitch" />
            <feColorMatrix type="saturate" values="0" />
          </filter>
          <pattern id="descent-grain" width="160" height="160" patternUnits="userSpaceOnUse">
            <rect width="160" height="160" filter="url(#descent-mineral-grain)" />
          </pattern>
          <linearGradient id="descent-bridge" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#1c2a40" /><stop offset="1" stopColor="#1c2a40" stopOpacity="0" />
          </linearGradient>
          {/* Each bed is a little lighter at its top, so the beds read as solid rock. */}
          <linearGradient id="descent-bed-light" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#e6f0fa" stopOpacity=".1" /><stop offset=".45" stopColor="#e6f0fa" stopOpacity="0" /><stop offset="1" stopColor="#050a14" stopOpacity=".2" />
          </linearGradient>
          <linearGradient id="descent-reading-veil">
            <stop stopColor="#0f1722" stopOpacity=".08" /><stop offset=".2" stopColor="#0f1722" stopOpacity=".3" />
            <stop offset=".8" stopColor="#0f1722" stopOpacity=".3" /><stop offset="1" stopColor="#0f1722" stopOpacity=".08" />
          </linearGradient>
        </defs>
        <rect width={width} height={total} fill="#0f1722" />
        {rocks.map((name, i) => (
          <g key={i}>
            <path data-bed={i} data-rock={name} d={beds[i]} fill={colors[i]} />
            {name !== 'salt' && <path className="descent-rock" d={beds[i]} fill={`url(#descent-rock-${photo[name] || name})`} />}
            <path d={beds[i]} fill="url(#descent-bed-light)" />
            <path d={beds[i]} fill="url(#descent-grain)" opacity={name === 'sandstone' || name === 'siltstone' || name === 'conglomerate' ? '.09' : '.04'} />
            <g clipPath={`url(#descent-bed-${i})`} fill="none">{inner(name, i)}</g>
          </g>
        ))}
        {contacts.slice(1, -1).map((points, i) => (
          <path key={i} data-contact={i + 1} d={trace(points)} fill="none" stroke="#cfe0f0"
            strokeOpacity={i + 1 === rock.erosion || i + 1 === rock.salt || i + 1 === rocks.length - 1 ? '.38' : '.16'} strokeWidth={i + 1 === rock.erosion || i + 1 === rock.salt ? 1.4 : .8} />
        ))}
        {/* The fault planes. Each one fades out at its two ends, where its shift is zero. */}
        {faults.map((fault, i) => {
          const from = fault.y - fault.length / 2, to = fault.y + fault.length / 2;
          return <g key={i} data-fault={i} fill="none">
            <linearGradient id={`descent-fault-${i}`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={from} y2={to}>
              <stop stopColor="#e6edf3" stopOpacity="0" /><stop offset=".25" stopColor="#e6edf3" stopOpacity=".42" /><stop offset=".75" stopColor="#e6edf3" stopOpacity=".42" /><stop offset="1" stopColor="#e6edf3" stopOpacity="0" />
            </linearGradient>
            <path d={trace(plane(i))} stroke={`url(#descent-fault-${i})`} strokeWidth="1.2" />
          </g>;
        })}
        {fossils.map((fossil, i) => (
          <g key={i} data-fossil={fossil.kind} transform={`translate(${fix(fossil.x)} ${fix(fossil.y)}) rotate(${fix(fossil.turn)}) scale(${fix(fossil.size)})`}>
            <path className="descent-fossil" style={{ '--wait': `${-(i * 3.7).toFixed(1)}s` }} d={DESCENT_FOSSILS[fossil.kind]} vectorEffect="non-scaling-stroke" />
          </g>
        ))}
        <rect width={width} height={total} fill="url(#descent-reading-veil)" />
        <rect width={width} height="90" fill="url(#descent-bridge)" />
      </svg>
      <div className="descent-live descent-motion" data-visible="false" aria-hidden="true"><canvas ref={canvasRef} /></div>
    </React.Fragment>
  );
  }, [artReady, heights, width, texturesOn]);

  return (
    <div ref={rootRef} className="geological-descent">
      {art}
      {children}
    </div>
  );
};

Object.assign(window, { GeologicalDescent });
