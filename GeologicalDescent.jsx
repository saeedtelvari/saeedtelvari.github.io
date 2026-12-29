// A continuous material cutaway, from the hero's aquifer to crystalline basement. The rock is
// drawn below the hero, behind every section sheet and the footer (the last measured height).
// The CV page uses the same rock below its short head. It needs four .section-panel elements and a footer.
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
const DESCENT_FIELD = 15; // the sand of the large oil field, in DESCENT_UPPER
const DESCENT_SHEET = 1040; // the widest sheet in px; the rock at its two sides stays open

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
  // The sand of the oil field (DESCENT_FIELD) has its top at the open gap between the first two sheets.
  const field = Math.min(tops[1] + 12 * small, erosion * .62);
  const levels = [...spread(DESCENT_UPPER.slice(0, DESCENT_FIELD), 0, field), ...spread(DESCENT_UPPER.slice(DESCENT_FIELD), field, erosion), ...spread(DESCENT_LOWER, erosion - tilt, salt), salt,
    ...spread(DESCENT_DEEP.slice(1, 4), saltBase, floor), floor, total];
  const smooth = value => { const t = Math.max(0, Math.min(1, value)); return t * t * (3 - 2 * t); };
  const fold = (level, x) => {
    const u = x / small;
    return Math.min(1, level / 90) * (24 * Math.sin(u / 390 + .6 + level / 900) + 11 * Math.sin(u / 165 + level / 280)) * small;
  };
  const bump = x => Math.exp(-(((x / width) - .76) ** 2) / (2 * .125 ** 2));
  const rough = (x, seed) => (Math.sin(x / 37 / small + seed) + .6 * Math.sin(x / 17 / small + seed * 2.3)) * 2.4 * small;
  // Three soft domes that hold oil and gas: a wide one between the first two sheets, and one in each side margin.
  const margin = Math.max(0, (width - DESCENT_SHEET) / 2);
  const domes = [{ x: width * .5, y: tops[1], wide: width * .15, high: 46 * small, reach: 260 }, ...(margin >= 100 ? [
    { x: margin * .5, y: heights[0] * .8, wide: margin * .34, high: 58, reach: 150 }, { x: width - margin * .5, y: heights[0] * .17, wide: margin * .34, high: 52, reach: 120 }] : [])];
  const dome = (level, x) => domes.reduce((sum, d) => sum + d.high * Math.exp(-(((x - d.x) / d.wide) ** 2) - ((level - d.y) / d.reach) ** 2), 0);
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
        at -= dome(level, x);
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
    { x: width * .3, y: y1 - 14, slope: -.42, length: 560, throw: 58 },
    { x: width * .7, y: y1 + 8, slope: .42, length: 520, throw: 46 },
    { x: width - edge, y: y1 + h1 * .7, slope: .28, length: 640, throw: 70 },
    { x: edge, y: y1 + h1 * .3, slope: -.28, length: 640, throw: 64 },
    { x: width * .27, y: y2 + 4, slope: -.42, length: 520, throw: 56 },
    { x: edge, y: y2 + h2 * .7, slope: .26, length: 460, throw: 48 },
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
  return { width, total, tops, small, margin, domes, rocks, levels, faults, faultX, plane, depth, contact, contacts: levels.map((_, i) => contact(i)), erosion: nU, salt: nS };
};

// Oil and gas in the sands at the top of the domes. Gas is the lightest, so it lies above the oil, and water fills the sand below.
// The two contacts are flat. A fault closes the field at its side. Each part is a closed line of points.
const descentTraps = rock => rock.domes.flatMap((dome, n) => {
  const { width, small, rocks, faults, depth } = rock, step = 4;
  let bed = 0, best = Infinity;
  rocks.forEach((name, i) => {
    const off = Math.abs(depth(i, dome.x) - dome.y) + (n === 0 && i !== DESCENT_FIELD ? 1e4 : 0);
    if (name === 'sandstone' && i < rock.erosion && off < best) { best = off; bed = i; }
  });
  let crest = dome.x;
  for (let x = Math.max(0, dome.x - dome.wide); x <= Math.min(width, dome.x + dome.wide); x += step) if (depth(bed, x) < depth(bed, crest)) crest = x;
  const top = depth(bed, crest), tall = Math.min(n ? 74 : 86 * Math.max(.62, small), (depth(bed + 1, crest) - top) * .86);
  const goc = top + tall * .42, owc = top + tall;
  // The rock block of the crest: the same side of each fault.
  const plane = (fault, x) => fault.y + (x - fault.x) / fault.slope;
  const near = faults.filter(fault => Math.abs(fault.y - (top + owc) / 2) < fault.length / 2);
  const limits = x => near.reduce(([low, high], fault) => (top + 2 < plane(fault, crest) ? [low, Math.min(high, plane(fault, x))] : [Math.max(low, plane(fault, x)), high]), [depth(bed, x), depth(bed + 1, x)]);
  const [start, end] = n === 0 ? [0, width] : crest < width / 2 ? [0, width / 2] : [width / 2, width]; // a side field ends behind the sheet
  const part = (from, to) => {
    const cut = x => { const [low, high] = limits(x); return [x, Math.max(low, from), Math.min(high, to)]; };
    const list = [cut(crest)];
    for (let x = crest - step; x > start - step; x -= step) { const c = cut(Math.max(start, x)); if (c[2] <= c[1]) break; list.unshift(c); }
    for (let x = crest + step; x < end + step; x += step) { const c = cut(Math.min(end, x)); if (c[2] <= c[1]) break; list.push(c); }
    return [...list.map(([x, low]) => [x, low]), ...list.map(([x, , high]) => [x, high]).reverse()];
  };
  return tall < 14 ? [] : [{ bed, crest, top, goc, owc, main: n === 0, gas: part(top - 1, goc), oil: part(goc, owc) }];
});

// Where a large skeleton lies: in the open rock beside the sheets, or in the gap between two sheets. Each skeleton lies in one bed, turned
// with the bed, and no fault cuts it. sizes has the half width and the half height of each skeleton for a size of 1.
const descentSkeletons = (rock, sizes, traps = []) => {
  const { width, tops, margin, rocks, depth, faults, faultX } = rock, last = tops.length - 2, y2 = tops[Math.max(1, last - 1)], open = margin >= 100;
  const sea = ['shale', 'siltstone', 'limestone', 'chalk'], land = ['sandstone', 'siltstone', 'shale'];
  const [above, below] = width > 760 ? [73, 47] : [40, 24]; // the open gap above and below the join of two sections
  const side = Math.min(175, margin / 2 - 9);
  const wants = [
    ...(open ? [
      { kind: 'pterosaur', hidden: true, x: width - margin / 2, y: tops[1] + (y2 - tops[1]) * .2, room: side, hosts: ['limestone', ...land], age: 'Late Jurassic' },
      { kind: 'ichthyosaur', x: margin / 2, y: tops[1] + (y2 - tops[1]) * .74, room: side, hosts: sea, age: 'Jurassic' },
      { kind: 'plesiosaur', hidden: true, x: width - margin / 2, y: tops[1] - 210, room: side, hosts: sea, age: 'Jurassic' },
      { kind: 'megalosaur', x: width - margin / 2, y: y2 + (tops[last] - y2) * .4, room: side, hosts: land, age: 'Middle Jurassic' },
      { kind: 'stegosaur', hidden: true, x: margin / 2, y: y2 + (tops[last] - y2) * .3, room: side, hosts: land, age: 'Middle Jurassic' },
    ] : [{ kind: 'stegosaur', x: width * .5, y: y2, gap: true, room: 150, hosts: land, age: 'Middle Jurassic' }]),
    { kind: 'sauropod', hidden: open, x: width * .46, y: tops[last], gap: true, room: 170, hosts: land, age: 'Middle Jurassic' },
  ];
  const placed = [];
  wants.forEach(want => {
    const { w, h } = sizes[want.kind];
    let best = null;
    const consider = (i, x, y, size) => {
      const lean = Math.atan2(depth(i + .5, x + size * .6) - depth(i + .5, x - size * .6), size * 1.2), c = Math.cos(lean), s = Math.sin(lean);
      const score = size / want.room - Math.abs(y - want.y) / 700 - Math.abs(x - want.x) / width;
      if ((best && score <= best.score) || placed.some(it => Math.hypot(x - it.x, y - it.y) < it.size + size + 40)) return;
      let first = 0;
      for (let k = 0; k <= 8; k++) for (const v of [-.86, .86]) {
        const a = (k / 4 - 1) * w * size * .94, b = v * h * size, px = x + a * c - b * s, py = y + a * s + b * c;
        if (px < 4 || px > width - 4 || py < depth(i, px) || py > depth(i + 1, px)) return;
        if (want.gap && (py < want.y - above + 3 || py > want.y + below - 3)) return;
        const block = faults.reduce((sum, fault, n) => sum + (Math.abs(py - fault.y) < fault.length / 2 && px > faultX(fault, py) ? 2 ** n : 0), 0);
        if (k === 0 && v < 0) first = block;
        else if (block !== first) return;
      }
      best = { kind: want.kind, hidden: Boolean(want.hidden), gap: Boolean(want.gap), age: want.age, bed: i, x, y, size, turn: lean * 180 / Math.PI, score };
    };
    rocks.forEach((name, i) => {
      if (!want.hosts.includes(name) || traps.some(trap => trap.bed === i)) return;
      for (const share of want.gap ? [-.28, -.2, -.12, -.06, 0, .06, .12, .2, .28] : [-.12, 0, .12]) {
        const x = want.x + share * (want.gap ? width : margin), top = depth(i, x), bottom = depth(i + 1, x);
        for (const at of [.42, .5, .58]) {
          const y = want.gap ? want.y + (below - above) / 2 + (at - .5) * 60 : top + (bottom - top) * at;
          if (y < top || y > bottom || Math.abs(y - want.y) > 420) continue;
          for (const part of [1, .9, .8, .7, .6, .5, .42, .36, .31]) if (want.room * part >= 44) consider(i, x, y, want.room * part);
        }
      }
    });
    if (best) placed.push(best);
  });
  return placed;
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
  // A trilobite from above: head, ribs and tail.
  const trilobite = `M-.62 -.3C-.6 -1 .6 -1 .62 -.3C.2 -.44-.2 -.44-.62 -.3ZM-.2 -.42C-.24 -.86 .24 -.86 .2 -.42M-.2 -.4L-.09 .86M.2 -.4L.09 .86${Array.from({ length: 9 }, (_, n) => { const y = -.24 + n * .115, w = .58 - n * n * .0035, v = .19 - n * .012; return `M${f(-v)} ${f(y)}Q${f(-w * .8)} ${f(y - .03)} ${f(-w)} ${f(y + .13)}M${f(v)} ${f(y)}Q${f(w * .8)} ${f(y - .03)} ${f(w)} ${f(y + .13)}M${f(-v)} ${f(y)}H${f(v)}`; }).join('')}M-.36 .8C-.3 1.05 .3 1.05 .36 .8`;
  return { ammonite, shell, belemnite, fern, fish, trilobite };
})();
// Where a fossil lies: a target place, the size in px and the rocks that can hold it. The nearest bed with room takes it.
const descentFossils = (rock, large = []) => {
  const { width, tops, small, rocks, depth, faults, faultX } = rock, last = tops.length - 2;
  const y2 = tops[Math.max(1, last - 1)], side = Math.min(100, width * .1), wide = width > 1240;
  const marine = ['shale', 'chalk', 'limestone', 'siltstone'], land = ['shale', 'siltstone', 'sandstone'], old = ['shale', 'sandstone'];
  return [
    ...(wide ? [['ammonite', side, tops[1] * .52, 25, marine], ['shell', width - side * .9, tops[1] * .3, 15, marine], ['belemnite', width - side, tops[1] * .82, 21, marine],
      ['fish', side * 1.05, tops[1] + (y2 - tops[1]) * .3, 30, marine], ['ammonite', width - side, tops[1] + (y2 - tops[1]) * .76, 20, marine],
      ['fern', side, y2 + (tops[last] - y2) * .6, 30, land], ['fern', width - side * .9, y2 + (tops[last] - y2) * .75, 26, land],
      ['trilobite', side * .7, rock.levels[rock.salt + 2], 17, old], ['trilobite', side * 1.45, rock.levels[rock.salt + 2] + 20, 12, old], ['trilobite', width - side * .8, rock.levels[rock.salt + 2], 19, old]] : []),
    ['shell', width * .52, tops[1] - 12, 15, marine], ['ammonite', width * .87, tops[1] - 8, 20, marine], ['fern', width * .5, y2 + 26, 24, land],
  ].flatMap(([kind, x, target, room, hosts]) => {
    const size = room * Math.max(.62, small);
    let best = null;
    rocks.forEach((name, i) => {
      if (!hosts.includes(name) || (kind === 'trilobite') !== (i > rock.salt)) return;
      const top = depth(i, x), bottom = depth(i + 1, x), y = (top + bottom) / 2;
      const near = faults.some(fault => Math.abs(y - fault.y) < fault.length / 2 + size && Math.abs(x - faultX(fault, y)) < size * 1.5);
      if (bottom - top < size * 1.7 || near || large.some(it => Math.hypot(x - it.x, y - it.y) < it.size + size + 6) || Math.abs(y - target) > 330) return;
      if (!best || Math.abs(y - target) < Math.abs(best.y - target)) best = { kind, x, y, size, bed: i, turn: Math.atan2(depth(i + .5, x + 20) - depth(i + .5, x - 20), 40) * 180 / Math.PI };
    });
    return best ? [best] : [];
  });
};
// ---- end rock section

// Soft light moves slowly through the rock. Each bed has two wide lights in its own tone. They have their own speed, and
// they go left in one bed and right in the next, so the layers glow and fade at different times. Each light is a function
// of time. The canvas moves with the page, so a scroll does not shift the light against the rock.
const DESCENT_LIGHT_SCALE = 1 / 3;
const descentFlow = (canvas, flowRef) => {
  // Two canvases. The lights are soft, so theirs has a third of the resolution. The things that the light finds are sharp,
  // so theirs is only as large as the things that show at the moment, and it is empty at most times.
  const box = canvas.parentElement, sharp = canvas.nextElementSibling, soft = canvas.getContext('2d'), ctx = sharp.getContext('2d');
  let sheet = '';
  const still = siteReducedMotion();
  const noise = seed => { const n = Math.sin(seed * 91.7 + 47.3) * 24634.6345; return n - Math.floor(n); };
  let frame = 0, last = 0, width = 0, height = 0, offset = -1;
  const lamp = { x: 0, y: 0, tx: 0, ty: 0, power: 0, on: false };
  const touch = window.matchMedia('(hover: none)').matches; // no mouse: a hidden skeleton shows when it is in the middle of the window
  const found = new Map(); // how clear each hidden thing is now, from 0 to 1
  // The place and the size of the sharp canvas: round the things that show, with their words.
  const paper = (show, fy) => {
    const edge = 64, x0 = [], x1 = [], y0 = [], y1 = [];
    for (const { it, x, y } of show) {
      const wide = Math.max(it.reach, ...it.words.map(([, dx]) => Math.abs(dx) + 100)) + 20, tall = it.reach * fy + 60;
      x0.push(x - wide); x1.push(x + wide); y0.push(y - tall); y1.push(y + tall);
    }
    const left = Math.max(0, Math.floor(Math.min(...x0) / edge) * edge), top = Math.max(offset, Math.floor(Math.min(...y0) / edge) * edge);
    const right = Math.min(width, Math.ceil(Math.max(...x1) / edge) * edge), low = Math.min(offset + height, Math.ceil(Math.max(...y1) / edge) * edge);
    const empty = !show.length || right <= left || low <= top, next = empty ? '' : [left, top, right, low].join();
    const ratio = Math.min(window.devicePixelRatio || 1, width < 700 ? 2 : 1.25);
    if (next !== sheet) {
      sheet = next;
      sharp.hidden = empty;
      sharp.width = empty ? 1 : Math.round((right - left) * ratio); sharp.height = empty ? 1 : Math.round((low - top) * ratio);
      sharp.style.cssText = empty ? '' : `width:${right - left}px;height:${low - top}px;transform:translate(${left}px,${top}px)`;
    }
    if (empty) return false;
    ctx.setTransform(ratio, 0, 0, ratio, -left * ratio, -top * ratio);
    ctx.clearRect(left, top, right - left, low - top);
    return true;
  };
  // Things that the light finds: the bones and the oil fields. They are in the px of the drawing.
  const finds = (flow, area, view) => {
    if (still) return;
    const fx = width / flow.width, fy = area.height / flow.total, at = lamp.y - area.top;
    const glow = (x, y, color, reach, power) => {
      const light = ctx.createRadialGradient(x, y, 0, x, y, reach);
      [[0, 1], [.45, .8], [.8, .22], [1, 0]].forEach(([stop, share]) => light.addColorStop(stop, `rgb(${color} / ${share * power})`));
      return light;
    };
    const show = [];
    for (const it of flow.finds) {
      const x = it.x * fx, y = it.y * fy;
      if (y + it.reach < offset || y - it.reach > offset + height) continue;
      const near = touch ? Math.abs(y + area.top - view / 2) < view * .27 : lamp.on && Math.hypot((lamp.x - x) / (it.wide * fx + 70), (at - y) / (it.tall * fy + 70)) < 1;
      const was = found.get(it.key) || 0, share = was + ((near ? 1 : 0) - was) * (near ? .07 : .018);
      found.set(it.key, share);
      const lit = !touch && lamp.power > .01 && Math.hypot(lamp.x - x, at - y) < it.reach + 190;
      if (lit || share > .02) show.push({ it, share, lit, x, y });
    }
    if (!paper(show, fy)) return;
    ctx.textAlign = 'center';
    ctx.font = '500 12px "JetBrains Mono", ui-monospace, monospace';
    for (const { it, share, lit } of show) {
      ctx.save();
      ctx.scale(fx, fy);
      if (it.hidden) { // a clear picture for some seconds after the light; the faint trace is in the drawing
        const seen = .4 * share;
        ctx.fillStyle = `rgb(${it.color} / ${seen * .22})`; ctx.fill(it.skin);
        ctx.fillStyle = `rgb(${it.color} / ${seen})`; ctx.fill(it.path);
      }
      if (lit) { ctx.fillStyle = glow(lamp.x / fx, at / fy, it.color, 190, it.light * lamp.power); ctx.fill(it.path); }
      ctx.restore();
      if (width > 700 && share > .03) for (const [text, dx, dy] of it.words) {
        ctx.fillStyle = `rgb(8 14 26 / ${.7 * share})`; ctx.fillText(text, (it.x + dx) * fx + .8, (it.y + dy) * fy + 1);
        ctx.fillStyle = `rgb(240 234 220 / ${.92 * share})`; ctx.fillText(text, (it.x + dx) * fx, (it.y + dy) * fy);
      }
    }
  };
  const draw = now => {
    const flow = flowRef.current, area = box.getBoundingClientRect(), view = window.innerHeight;
    if (!flow || !area.height || area.top > view || area.bottom < 0) return;
    // The canvas is 1.6 windows tall. It moves only when the window comes near one of its ends.
    const tall = Math.min(area.height, Math.round(view * 1.6)), scroll = -area.top;
    if (offset < 0 || tall !== height || area.width !== width || (scroll < offset && offset > 0) || (scroll + view > offset + tall && offset + tall < area.height - 1)) {
      const ratio = DESCENT_LIGHT_SCALE;
      offset = Math.round(Math.max(0, Math.min(area.height - tall, scroll - view * .3)));
      if (tall !== height || area.width !== width) {
        width = area.width; height = tall;
        canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
        canvas.style.height = `${height}px`;
      }
      canvas.style.transform = `translateY(${offset}px)`;
    }
    const sx = width / 1440, sy = area.height / flow.total, k = canvas.width / width, time = now / 1000;
    soft.setTransform(k, 0, 0, canvas.height / height, 0, -offset * canvas.height / height);
    soft.clearRect(0, offset, width, height);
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
        const light = soft.createLinearGradient(middle - reach, 0, middle + reach, 0);
        [[0, 0], [.25, .3], [.5, 1], [.75, .3], [1, 0]].forEach(([at, share]) => light.addColorStop(at, `rgb(${bed.light} / ${share * bed.glow})`));
        soft.fillStyle = light;
        soft.fill(shape);
      }
    }
    // A soft lamp follows the mouse over the rock.
    if (lamp.power > .01) {
      const at = lamp.y - area.top, reach = 230;
      const light = soft.createRadialGradient(lamp.x, at, 0, lamp.x, at, reach);
      [[0, 1], [.35, .55], [.7, .14], [1, 0]].forEach(([stop, share]) => light.addColorStop(stop, `rgb(196 220 244 / ${share * .15 * lamp.power})`));
      soft.fillStyle = light;
      soft.fillRect(lamp.x - reach, at - reach, 2 * reach, 2 * reach);
    }
    finds(flow, area, view);
  };
  let place = -1;
  const tick = now => {
    frame = requestAnimationFrame(tick);
    if (now - last < Math.max(32, heroPace.ms) || box.dataset.visible !== 'true') return;
    // On the slowest computers the light in the beds stands still. It draws again only for a scroll or for the mouse.
    if (heroPace.level === 2 && !lamp.on && lamp.power < .01 && window.scrollY === place) return;
    last = now; place = window.scrollY;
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
    if (!artReady || !canvasRef.current || siteLite) return undefined; // a phone has no canvas over the rock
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
    // The rock starts at the lower edge of the first window. An edge that only touches the window does not count.
    }, { rootMargin: '0px 0px -8px 0px' });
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
  const traps = descentTraps(rock), skeletons = descentSkeletons(rock, DESCENT_SKELETONS, traps);
  const outline = points => `${trace(points)}Z`;
  const finds = [
    ...traps.map((trap, i) => {
      const xs = trap.oil.map(([x]) => x), low = Math.min(...xs), high = Math.max(...xs), y = (trap.top + trap.owc) / 2, middleX = trap.main ? trap.crest : (Math.max(0, low) + high) / 2;
      const x = trap.main ? trap.crest : Math.max(rock.margin * .5, 0) + (trap.crest > width / 2 ? width - rock.margin : 0);
      return { key: `oil${i}`, x, y, wide: trap.main ? (high - low) / 2 : rock.margin / 2, tall: 40, reach: Math.max(high - middleX, middleX - low), color: '255 196 112', light: .3,
        path: new Path2D(outline(trap.oil)), words: [['gas', 0, (trap.top + trap.goc) / 2 - y + 5], ['oil', 0, (trap.goc + trap.owc) / 2 - y + 5]] };
    }),
    ...skeletons.map(({ kind, hidden, gap, age, x, y, size, turn }) => {
      const place = new DOMMatrix().translate(x, y).rotate(turn).scale(size), put = d => { const path = new Path2D(); path.addPath(new Path2D(d), place); return path; };
      const { w, h, d, skin } = DESCENT_SKELETONS[kind], lean = Math.abs(turn) * Math.PI / 180, low = size * (h * Math.cos(lean) + w * Math.sin(lean) * .5);
      return { key: kind, hidden, x, y, wide: size * w, tall: size * h, reach: size, color: '240 231 208', light: hidden ? .62 : .5, path: put(d), skin: put(skin),
        words: size < 60 ? [] : [[kind[0].toUpperCase() + kind.slice(1), gap ? size + 62 : 0, gap ? 2 : low + 18], [age, gap ? size + 62 : 0, gap ? 18 : low + 34]] };
    }),
  ];
  flowRef.current = { total, width, finds, beds: rocks.slice(0, -1).map((name, i) => ({ seed: i, glow: i === 0 ? 0 : name === 'shale' || name === 'coal' ? .06 : .12,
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
  const fossils = descentFossils(rock, skeletons);
  // Oil that went up along a fault from the dark shale below into the large field.
  const field = traps.find(trap => trap.main), path = field ? plane(2).filter(([, y]) => y > field.owc - 16) : [];

  return (
    <React.Fragment>
      <svg className="geological-descent-art" viewBox={`0 0 ${width} ${total}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          {/* The photos give the grain only: each file is one grey tile with no seam. The colour comes from the flat bed below them.
              Filters and masks inside a pattern gave the same picture, but the browser kept many large copies of it in memory. */}
          {!siteLite && materials.map(material => (
            <pattern className="descent-material" key={material} id={`descent-rock-${material}`} width="840" height="840" patternUnits="userSpaceOnUse">
              <image href={texturesOn ? `./assets/rock-${material}.webp?v=1` : undefined} width="840" height="840" preserveAspectRatio="none" />
            </pattern>
          ))}
          {beds.map((bed, i) => <clipPath key={i} id={`descent-bed-${i}`}><path d={bed} /></clipPath>)}
          <pattern id="descent-grain" width="160" height="160" patternUnits="userSpaceOnUse">
            <image href={texturesOn ? './assets/rock-grain.webp?v=1' : undefined} width="160" height="160" />
          </pattern>
          <linearGradient id="descent-bridge" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#1c2a40" /><stop offset="1" stopColor="#1c2a40" stopOpacity="0" />
          </linearGradient>
          {/* Each bed is a little lighter at its top, so the beds read as solid rock. */}
          <linearGradient id="descent-bed-light" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#e6f0fa" stopOpacity=".1" /><stop offset=".45" stopColor="#e6f0fa" stopOpacity="0" /><stop offset="1" stopColor="#050a14" stopOpacity=".2" />
          </linearGradient>
          {traps.map((trap, i) => (
            <linearGradient key={i} id={`descent-oil-${i}`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={trap.goc} y2={trap.owc}>
              <stop stopColor="#b57a38" stopOpacity=".84" /><stop offset="1" stopColor="#4c2d18" stopOpacity=".88" />
            </linearGradient>
          ))}
          <linearGradient id="descent-oil-path" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={path.length ? path[0][1] : 0} y2={path.length ? path[path.length - 1][1] : 1}>
            <stop stopColor="#c98a42" stopOpacity=".55" /><stop offset="1" stopColor="#c98a42" stopOpacity="0" />
          </linearGradient>
          <pattern id="descent-pores" width="38" height="26" patternUnits="userSpaceOnUse" patternTransform="scale(.62)">
            <path d={[[5, 5, 4], [16, 4, 3.4], [27, 7, 4.4], [35, 17, 3.2], [9, 15, 4.2], [20, 14, 3.6], [28, 20, 3.8], [15, 22, 3.2], [3, 23, 2.6]].map(([x, y, a]) => `M${x - a} ${y}a${a} ${(a * .62).toFixed(2)} 0 1 0 ${2 * a} 0a${a} ${(a * .62).toFixed(2)} 0 1 0 ${-2 * a} 0Z`).join('')} fill="#17120f" fillOpacity=".3" />
          </pattern>
          <pattern id="descent-gas" width="30" height="22" patternUnits="userSpaceOnUse">
            <path d={[[6, 6, 2.2], [18, 4, 1.4], [25, 13, 2.4], [12, 15, 1.6], [3, 18, 1.2]].map(([x, y, a]) => `M${x - a} ${y}a${a} ${a} 0 1 0 ${2 * a} 0a${a} ${a} 0 1 0 ${-2 * a} 0Z`).join('')} fill="none" stroke="#fff3d6" strokeOpacity=".5" strokeWidth=".8" />
          </pattern>
          <linearGradient id="descent-reading-veil">
            <stop stopColor="#0f1722" stopOpacity=".08" /><stop offset=".2" stopColor="#0f1722" stopOpacity=".3" />
            <stop offset=".8" stopColor="#0f1722" stopOpacity=".3" /><stop offset="1" stopColor="#0f1722" stopOpacity=".08" />
          </linearGradient>
        </defs>
        <rect width={width} height={total} fill="#0f1722" />
        {rocks.map((name, i) => (
          <g key={i}>
            <path data-bed={i} data-rock={name} d={beds[i]} fill={colors[i]} />
            {name !== 'salt' && !siteLite && <path className="descent-rock" d={beds[i]} fill={`url(#descent-rock-${photo[name] || name})`} />}
            <path d={beds[i]} fill="url(#descent-bed-light)" />
            {!siteLite && <path d={beds[i]} fill="url(#descent-grain)" opacity={name === 'sandstone' || name === 'siltstone' || name === 'conglomerate' ? '.09' : '.04'} />}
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
        {/* Oil and gas in the sand: the grains stay dark and the oil fills the space between them. */}
        {path.length > 1 && <path data-oil="path" d={trace(path)} fill="none" stroke="url(#descent-oil-path)" strokeWidth="4" />}
        {traps.map((trap, i) => (
          <g key={i} data-trap={trap.main ? 'field' : 'side'} clipPath={`url(#descent-bed-${trap.bed})`}>
            <path d={outline(trap.gas)} fill="#f2dcae" fillOpacity=".34" />
            <path d={outline(trap.gas)} fill="url(#descent-gas)" />
            <path className="descent-oil" d={outline(trap.oil)} fill={`url(#descent-oil-${i})`} />
            <path d={outline(trap.oil)} fill="url(#descent-pores)" />
            {[[trap.goc, trap.oil], [trap.owc, trap.oil]].map(([y, points], n) => {
              const flat = points.filter(point => Math.abs(point[1] - y) < .5).map(([x]) => x);
              return flat.length > 1 && <path key={n} d={`M${fix(Math.min(...flat))} ${fix(y)}H${fix(Math.max(...flat))}`} stroke="#ffe2b0" strokeOpacity={n ? '.5' : '.75'} strokeWidth="1.1" />;
            })}
          </g>
        ))}
        {skeletons.filter(it => !it.hidden).map(it => (
          <g key={it.kind} data-skeleton={it.kind} transform={`translate(${fix(it.x)} ${fix(it.y)}) rotate(${fix(it.turn)}) scale(${fix(it.size)})`} fill="#ece4d0">
            <path d={DESCENT_SKELETONS[it.kind].skin} fillOpacity=".09" />
            <path d={DESCENT_SKELETONS[it.kind].d} fill="#050a14" fillOpacity=".4" transform="translate(.008 .014)" />
            <path d={DESCENT_SKELETONS[it.kind].d} fillOpacity=".62" />
          </g>
        ))}
        {fossils.map((fossil, i) => (
          <g key={i} data-fossil={fossil.kind} transform={`translate(${fix(fossil.x)} ${fix(fossil.y)}) rotate(${fix(fossil.turn)}) scale(${fix(fossil.size)})`}>
            <path className="descent-fossil" style={{ '--wait': `${-(i * 3.7).toFixed(1)}s` }} d={DESCENT_FOSSILS[fossil.kind]} vectorEffect="non-scaling-stroke" />
          </g>
        ))}
        <rect width={width} height={total} fill="url(#descent-reading-veil)" />
        <rect width={width} height="90" fill="url(#descent-bridge)" />
        {/* The faint trace of each hidden skeleton. The light draws the clear picture (descentFlow). */}
        {skeletons.filter(it => it.hidden).map(it => (
          <g key={it.kind} data-skeleton-trace={it.kind} transform={`translate(${fix(it.x)} ${fix(it.y)}) rotate(${fix(it.turn)}) scale(${fix(it.size)})`} fill="rgb(240 231 208)">
            <path d={DESCENT_SKELETONS[it.kind].skin} fillOpacity={siteLite || siteReducedMotion() ? .11 : .012} />
            <path d={DESCENT_SKELETONS[it.kind].d} fillOpacity={siteLite || siteReducedMotion() ? .5 : .055} />
          </g>
        ))}
      </svg>
      <div className="descent-live descent-motion" data-visible="false" aria-hidden="true">{!siteLite && <><canvas ref={canvasRef} /><canvas className="descent-finds" hidden /></>}</div>
    </React.Fragment>
  );
  }, [artReady, heights, width, texturesOn]);

  return (
    <div ref={rootRef} className="geological-descent" style={{ '--descent-total': `${heights.reduce((sum, height) => sum + height, 0)}px` }}>
      {art}
      {children}
    </div>
  );
};

Object.assign(window, { GeologicalDescent });
