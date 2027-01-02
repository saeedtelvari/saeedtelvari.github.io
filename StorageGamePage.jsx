// StorageGamePage.jsx — the page of the game "Run the storage site" (storage-game.html).
// The design and the contracts: docs/superpowers/specs/2026-12-31-storage-game-design.md.
// The rules and the model run in storage-game-worker.js. storage-game-view.js draws the block.
// Every top-level name starts with sg, Sg or SG_, because all bundles share one global scope.

const { useState, useEffect, useRef } = React;

// ---- pure helpers (tests/storage-game-page.test.js evaluates from here to "end of the game")
const SG_STORE = 'storage-game-v1';
// The player saw the first question of the game, so it does not show again.
const SG_GUIDE_KEY = 'storage-game-guide-v1';
const SG_WORKER = './storage-game-worker.js?v=5';
// The speed of the game. The worker needs only a small part of this time for each month.
const SG_MONTHS_PER_SECOND = 12;
const SG_WAIT_STEPS_PER_SECOND = 7.5;
const SG_FAST = 3;
// The engine gives the part of a limit at which a warning comes (geometry.warn).
// A warning goes away when the pressure falls this much below that part, so that it does not blink.
const SG_WARN_BACK = 0.02;
// A gauge shows up to 115 % of the limit, so that the limit line stands inside the gauge.
const SG_GAUGE_MAX = 1.15;
// The year line: the injection years take the first part, the wait has its own scale after a gap.
const SG_INJECT_END = 0.72;
const SG_WAIT_START = 0.76;
// The engine does not give these two numbers to the page. The test compares them with the engine.
const SG_SHUT_MONTHS = 12;
const SG_CONTACT_M = 0.5;
// The picture draws one pressure line for this pressure (storage-game-view.js).
const SG_BAR_LINE = 5;
// An arrow key moves a well by this distance, and by one square with Shift.
const SG_NUDGE_M = 250;
// The guided game asks for this rate on the dome. The test shows that it is safe there.
const SG_GUIDE_RATE = 1.5;
// A faster well than this can reach its limit in the guided game.
const SG_GUIDE_MAX = 2;
const SG_GUIDE_STEPS = 7;

// The order of the tabs and their names. All other texts and numbers of a site come from the engine (geometry.site).
const SG_SITES = [
  { id: 'dome', name: 'The dome' },
  { id: 'tight', name: 'Tight rock' },
  { id: 'fault', name: 'The fault' },
  { id: 'slope', name: 'The slope' },
  { id: 'box', name: 'The closed box' }
];
const SG_HAZARD = { fault: 'the fault', 'old-well': 'an old well', licence: 'the licence line' };
const SG_WHERE = [['dome', 'Under the dome'], ['pores', 'Held in the pores'], ['dissolved', 'Dissolved in salt water'], ['moving', 'Still moves']];
const SG_NUMBERS = ['no', 'one', 'two', 'three', 'four'];
const SG_ORDER = ['', 'first', 'second', 'third', 'fourth'];

const sgClamp = (value, low, high) => Math.max(low, Math.min(high, value));
const sgPercent = ratio => Math.round(ratio * 100);
const sgKm = metres => (metres >= 975 ? `${(metres / 1000).toFixed(1)} km` : `${Math.max(50, Math.round(metres / 50) * 50)} m`);
const sgPlural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// The task of a site: the goal for the heading, and the rest of its rules.
const sgTaskParts = task => {
  const cut = task.indexOf('. ');
  return cut < 0 ? [task.replace(/\.$/, ''), ''] : [task.slice(0, cut), task.slice(cut + 2)];
};

// A number stays on one line with the word that it counts.
const sgHold = text => text.replace(/(\d) (?=Mt\b|years?\b|wells?\b|relief\b|bar\b|m\b|%|km\b)/g, '$1\u00a0');

// A relief well can close for good, and the second mark stays.
const sgGoals = site => [`Store ${site.target} Mt and keep the site safe.`, `No ${site.relief ? 'CO₂ ' : ''}well closes itself.`, site.extra.text];

// The third mark after the player got it.
const sgExtraDone = site => {
  const { kind, value, text } = site.extra;
  if (kind === 'wells') return value === 1 ? 'You used one well only.' : `You used ${SG_NUMBERS[value] || value} wells or fewer.`;
  if (kind === 'amount') return `You stored ${value} Mt or more.`;
  if (kind === 'still') return `At the end, ${sgPercent(value)} % of the CO₂ did not move.`;
  return text;
};

const sgRefusal = (reason, site, kind) => ({
  phase: 'The wells are closed now. You can only watch.',
  'too-many': kind === 'water' ? 'This site has one relief well at most.' : `This site has at most ${sgPlural(site.maxWells, 'CO₂ well')}.`,
  outside: site.licence ? 'Keep the wells inside the licence line.' : 'Keep the wells inside the block.',
  'on-hazard': site.oldWells.length ? 'A well cannot go on an old well.' : 'A well cannot go on the fault.',
  'on-well': 'A well is there already.',
  fixed: 'A well that has injected stays where it is.',
  closed: 'This well is closed now. Wait until it can open again.',
  'no-well': 'Drill a CO₂ well first.',
  target: 'Reach the target first.'
}[reason] || 'That does not work now.');

// One sentence for the line below the block.
const sgMessage = c => {
  const say = (key, text, tone = null) => ({ key, text, tone });
  if (c.status === 'error') return say('error', 'The model stopped. Start the site again.', 'warn');
  if (c.status !== 'ready') return say('load', 'The site loads now.');
  if (c.note) return c.note;
  if (c.preview) return say('preview', 'This is what a model is for. A real site has no way back.');
  // rule: the rule that the game can show for this message.
  if (c.phase === 'failed') {
    const why = { time: 'The time ran out. Go back and try again.', closings: 'Wells closed themselves too many times, so the site is closed.' }[c.cause]
      || 'The site is lost. The block shows where it happened.';
    return { ...say('failed', why, 'warn'), rule: c.causeRule || c.cause };
  }
  if (c.phase === 'done') return say('done', 'The wait is over. See how you did.');
  if (c.faultWarn !== null && c.faultWarn !== undefined) return say('fault', `The fault is at ${c.faultWarn} % of its limit. Lower the rates near it.`, 'warn');
  // relief: 'drill' or 'raise' when the site has a relief well that can help more.
  if (c.wellWarn) {
    const help = { drill: ' A relief well also helps.', raise: ' Or raise the rate of the relief well.' }[c.relief] || '';
    return say(`well:${c.wellWarn.name}`, `Well ${c.wellWarn.name} is at ${c.wellWarn.pct} % of its limit. Lower its rate.${help}`, 'warn');
  }
  if ((c.phase === 'inject' || c.phase === 'wait') && c.nearest && c.nearest.distance < c.near) {
    const at = `CO₂ is ${sgKm(c.nearest.distance)} from ${SG_HAZARD[c.nearest.kind]}.`;
    return say(`near:${c.nearest.kind}`, c.phase === 'inject' ? `${at} Slow down the wells near it.` : at, 'warn');
  }
  // slow: at the rates of now, the target will be missed. In a closed box, more water must go out
  // first, or the next well closes.
  const slow = () => {
    const fix = { drill: 'Drill the relief well, then raise the rates.', raise: 'Raise the relief well rate, then the other rates.' }[c.relief]
      || `Raise a rate${c.canDrill ? ' or drill a well' : ''}.`;
    return say('slow', `At this pace you will miss the target. ${fix}`);
  };
  if (c.phase === 'plan') {
    if (c.co2Wells) return c.slow ? slow() : say('plan', 'Drag a well to move it. Then start the injection.');
    return say('empty', c.anyWells ? 'Now drill a CO₂ well. Tap the block.' : 'Tap the block to drill your first well.');
  }
  if (c.phase === 'wait') return say('wait', c.playing ? 'The wells are closed. The CO₂ still moves. Now you can only watch.' : 'Paused. Press Play to go on.');
  if (c.allClosed) return say('closed', 'All wells are closed. Wait until one can open again.');
  if (!c.flowing) return say('still', SG_NO_FLOW);
  if (c.reached) return say('reached', 'You reached the target. Stop now, or go on for a higher score at a higher risk.');
  if (!c.playing) return say('paused', 'Paused. Change the rates, then press Play.');
  return c.slow ? slow() : say('inject', 'Change the rates at any time. Watch the pressure.');
};

// The mass above the target. A game that stops at the target has none.
const sgAbove = (stored, site) => (stored - site.target < 0.05 ? 'You reached the target' : `${(stored - site.target).toFixed(1)} Mt above the target`);

const SG_NO_FLOW = 'No CO₂ flows. Raise the rate of a well, then press Play.';

const sgNames = names => `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
// The messages for wells that close at their limits, and for the moment when they can open again.
// left: how many more times end the game.
const sgTripText = (names, months, left = 0, total = 0) => `${names.length === 1
  ? `Well ${names[0]} reached its limit and closed itself${months > 0 ? ` for ${sgPlural(months, 'month')}` : ''}.`
  : `Wells ${sgNames(names)} reached their limits and closed themselves.`}${
  left === 1 ? ' One more time ends the game.' : left > 1 ? ` The ${SG_ORDER[total]} time ends the game.` : ''}`;
// relief: 'drill' or 'raise' when the site has a relief well that can help more.
const sgReopenText = (names, relief, left = 0) => {
  const one = names.length === 1;
  const who = `${one ? `Well ${names[0]} closed at its pressure limit.` : `Wells ${sgNames(names)} closed at their pressure limits.`}${
    left === 1 ? ' One more time ends the game.' : ''}`;
  const fix = one ? 'Set a lower rate' : 'Set lower rates';
  const more = { drill: 'A relief well also helps.', raise: 'Or raise the rate of the relief well.' }[relief];
  return more ? `${who} ${fix}. ${more} Then press Play.` : `${who} ${fix}, then press Play.`;
};

// The mass at the end of the injection years, if the present rates do not change.
const sgPace = (stored, rate, time, site) => {
  if (!(rate > 0)) return null;
  const end = stored + rate * Math.max(0, site.years - time);
  return { text: `At this pace: ${Math.floor(end + 1e-6)} Mt by year ${site.years}.`, low: end < site.target - 1e-6 };
};

// The rock at a well, from the flow that the engine gives: permeability × thickness, and 1 is the
// mean of the site. It tells how much the pressure rises.
const sgRock = flow => (flow > 1.15 ? 'Easy rock' : flow < 0.75 ? 'Slow rock' : 'Average rock');

// What to try after the time ran out. facts: what the player did in this game.
const sgTimeTip = ({ closings = 0, relief = null, canDrill = true, atMax = false }) => {
  if (relief === 'drill') return 'Drill the relief well first. It takes salt water out and makes room for CO₂.';
  if (relief === 'raise') return 'Raise the rate of the relief well first. Then raise the other rates.';
  if (closings) return `A closed well stores nothing. Set lower rates${canDrill ? ', and drill one more well' : ', so that no well closes'}.`;
  if (canDrill) return atMax ? 'Drill one more well.' : 'Raise the rates, or drill one more well.';
  return 'Raise the rates.';
};
// The rule that explains a loss. Wells that closed can be the cause of too little CO₂.
const sgLossRule = (cause, facts = {}) => (cause === 'time' && facts.closings && !facts.relief ? 'well' : cause);

// One sentence with the cause of a loss, and one with what to try.
const sgLossText = (cause, time, closedAt, site, facts = {}) => {
  const after = closedAt !== null && time > closedAt + 1e-6 ? Math.max(1, Math.round(time - closedAt)) : null;
  // The same count of full years as the year line.
  const full = Math.floor(time + 1e-6);
  const when = after !== null ? `${sgPlural(after, 'year')} after the wells closed` : full < 1 ? 'in the first year' : `after ${sgPlural(full, 'year')}`;
  const [text, tip] = {
    'fault-pressure': [`The pressure on the fault reached its limit ${when}, and the fault slipped.`, 'Inject more slowly, or drill farther from the fault.'],
    'fault-co2': [`CO₂ reached the fault ${when}.`, 'Drill farther from the fault, or stop sooner.'],
    'old-well': [`CO₂ reached an old well ${when}, where it can leak.`, 'Drill farther down the slope, or inject less.'],
    licence: [`CO₂ crossed the licence line ${when}.`, 'Drill farther from the line, or inject less near it.'],
    closings: [`Wells closed themselves for the ${SG_ORDER[facts.closings] || 'last'} time ${when}, so the site is closed.`,
      `Set lower rates${facts.relief === 'drill' ? ', and drill the relief well' : facts.canDrill ? ', or use more wells' : ''}. Keep each gauge below its limit line.`],
    time: [`The ${site.years} years ended before you stored ${site.target} Mt.`, sgTimeTip(facts)]
  }[cause];
  return { text, tip };
};

// A loss in the injection goes back three years. A loss in the wait, or at the end of the time,
// goes back to the plan, because a change in the last years cannot save the site. The guided game
// always goes back to the plan, because its steps start there.
const sgBackYear = (time, closedAt, cause, guided = false) => {
  if (guided || cause === 'time' || (closedAt !== null && time > closedAt + 1e-6)) return 0;
  return Math.max(0, Math.floor(time - 3 + 1e-6));
};

const sgLinePos = (time, closedAt, site) => {
  if (closedAt === null || time <= closedAt + 1e-6) return SG_INJECT_END * sgClamp(time / site.years, 0, 1);
  return SG_WAIT_START + (1 - SG_WAIT_START) * sgClamp((time - closedAt) / site.waitYears, 0, 1);
};

const sgYearText = (time, closedAt, site) => (closedAt !== null && time > closedAt + 1e-6
  ? `${sgPlural(Math.max(1, Math.round(time - closedAt)), 'year')} after closing`
  : `Year ${Math.floor(time + 1e-6)} of ${site.years}`);

// The centre of the model cell at a place.
const sgSnap = (g, x, y) => ({
  x: (sgClamp(Math.floor(x / g.dx), 0, g.nx - 1) + 0.5) * g.dx,
  y: (sgClamp(Math.floor(y / g.dy), 0, g.ny - 1) + 0.5) * g.dy
});

const sgSegmentDistance = (x, y, [x0, y0, x1, y1]) => {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const at = sgClamp(((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(x - x0 - at * dx, y - y0 - at * dy);
};

// The nearest thing that CO₂ must not reach: { kind, distance } or null.
const sgNearestHazard = (g, x, y) => {
  const list = g.faults.map(f => ({ kind: 'fault', distance: sgSegmentDistance(x, y, f.line) }))
    .concat(g.oldWells.map(w => ({ kind: 'old-well', distance: Math.hypot(w.x - x, w.y - y) })));
  if (g.licence) {
    const [x0, y0, x1, y1] = g.licence;
    list.push({ kind: 'licence', distance: Math.max(0, Math.min(x - x0, x1 - x, y - y0, y1 - y)) });
  }
  return list.sort((a, b) => a.distance - b.distance)[0] || null;
};

// A place as a distance to the east and to the north of the south-west corner.
const sgAt = (x, y) => `${(x / 1000).toFixed(1)} km east and ${(y / 1000).toFixed(1)} km north`;

// Where a well is, in words. It names the site in the label of a well.
const sgPlaceText = (g, x, y) => {
  const near = sgNearestHazard(g, x, y);
  const base = `${sgAt(x, y)} of the south-west corner`;
  return near ? `${base}, ${sgKm(near.distance)} from ${SG_HAZARD[near.kind]}` : base;
};

// The depth of the roof at a place, from the grid of the geometry.
const sgDepthAt = (g, x, y) => g.top.values[Math.round(sgClamp(y / g.ly, 0, 1) * (g.top.ny - 1)) * g.top.nx + Math.round(sgClamp(x / g.lx, 0, 1) * (g.top.nx - 1))];

// 16 directions.
const SG_AROUND = Array.from({ length: 16 }, (_, k) => [Math.cos(k * Math.PI / 8), Math.sin(k * Math.PI / 8)]);
// The places at a distance around a place.
const sgRing = (x, y, radius) => SG_AROUND.map(([east, north]) => ({ x: x + radius * east, y: y + radius * north }));

// The likely path of the CO₂ from a place: always to the highest roof at 500 m, until none is higher.
const sgUphill = (g, x, y) => {
  const path = [{ x, y }];
  let depth = sgDepthAt(g, x, y);
  // Each step goes to lower ground, so the walk always ends.
  for (;;) {
    let next = null;
    for (const to of sgRing(x, y, 500)) {
      if (to.x < 0 || to.y < 0 || to.x > g.lx || to.y > g.ly) continue;
      const d = sgDepthAt(g, to.x, to.y);
      if (d < depth) { depth = d; next = to; }
    }
    if (!next) break;
    ({ x, y } = next);
    path.push(next);
  }
  return path;
};

// The tops of the domes: no roof is higher within 1 km. The highest come first.
const sgTops = (g, count) => {
  // Most places fail at one of the first directions, so the test stops there and makes no lists.
  const highest = (x, y, depth) => {
    for (const radius of [500, 1000]) {
      for (const [east, north] of SG_AROUND) if (sgDepthAt(g, x + radius * east, y + radius * north) < depth) return false;
    }
    return true;
  };
  const found = [];
  for (let x = 1000; x <= g.lx - 1000; x += 250) {
    for (let y = 1000; y <= g.ly - 1000; y += 250) {
      const depth = sgDepthAt(g, x, y);
      if (highest(x, y, depth)) found.push({ x, y, depth });
    }
  }
  return found.sort((a, b) => a.depth - b.depth)
    .filter((p, i, list) => list.slice(0, i).every(q => Math.hypot(q.x - p.x, q.y - p.y) > 2000))
    .slice(0, count);
};

// The part of a fault line inside the block, from the south end to the north end, or null.
const sgInBlock = (g, [x0, y0, x1, y1]) => {
  let enter = 0;
  let leave = 1;
  for (const [d, q] of [[x0 - x1, x0], [x1 - x0, g.lx - x0], [y0 - y1, y0], [y1 - y0, g.ly - y0]]) {
    if (d === 0 && q < 0) return null;
    if (d < 0) enter = Math.max(enter, q / d);
    else if (d > 0) leave = Math.min(leave, q / d);
  }
  if (!(leave > enter)) return null;
  const ends = [enter, leave].map(t => ({ x: x0 + t * (x1 - x0), y: y0 + t * (y1 - y0) }));
  return ends.sort((a, b) => a.y - b.y);
};

// Where the high rock, the faults and the old wells are, for a reader who cannot see the block.
const sgMapText = g => {
  const domes = g.site.scenario.domes;
  const tops = domes ? sgTops(g, domes) : [];
  let first = null;
  if (tops.length === 1) first = `From the south-west corner, the top of the dome is at ${sgAt(tops[0].x, tops[0].y)}.`;
  else if (tops.length) first = `From the south-west corner, the tops of the domes are at ${tops.map(p => sgAt(p.x, p.y)).join('; and at ')}.`;
  else {
    const mean = keep => {
      let sum = 0;
      let count = 0;
      g.top.values.forEach((depth, i) => {
        if (!keep(i % g.top.nx, Math.floor(i / g.top.nx))) return;
        sum += depth;
        count++;
      });
      return sum / count;
    };
    const east = mean(i => i > g.top.nx / 2) - mean(i => i < g.top.nx / 2);
    const north = mean((i, j) => j > g.top.ny / 2) - mean((i, j) => j < g.top.ny / 2);
    first = `This site has no dome, and the rock rises to the ${Math.abs(east) > Math.abs(north) ? (east > 0 ? 'west' : 'east') : (north > 0 ? 'south' : 'north')}.`;
  }
  const faults = g.faults.map(f => sgInBlock(g, f.line)).filter(Boolean)
    .map(([a, b]) => `a fault runs from ${sgAt(a.x, a.y)} to ${sgAt(b.x, b.y)}`);
  const old = g.oldWells.length ? [`old wells are at ${g.oldWells.map(w => sgAt(w.x, w.y)).join('; at ')}`] : [];
  let danger = faults.concat(old).join(', and ');
  if (danger && !tops.length) danger = `from the south-west corner, ${danger}`;
  return danger ? `${first} ${danger[0].toUpperCase()}${danger.slice(1)}.` : first;
};

// Places for a well without a tap, best first. A CO₂ well stays far from faults and old wells and
// from the licence line, also on the path that the CO₂ will take uphill. Then high rock is better.
// A water well goes far from the CO₂ wells and deep, so that the CO₂ does not reach it soon.
const sgFreePlaces = (g, wells, kind) => {
  const [left, bottom, right, top] = g.licence || [0, 0, g.lx, g.ly];
  const solid = { ...g, licence: null };
  const danger = (x, y) => { const near = sgNearestHazard(solid, x, y); return near ? near.distance : 20000; };
  const line = (x, y) => (g.licence ? Math.min(x - left, right - x, y - bottom, top - y) : 20000);
  let high = Infinity;
  let deep = -Infinity;
  for (const d of g.top.values) {
    high = Math.min(high, d);
    deep = Math.max(deep, d);
  }
  const places = [];
  for (let x = left + 1125; x < right - 1000; x += 750) {
    for (let y = bottom + 1125; y < top - 1000; y += 750) {
      const spot = sgSnap(g, x, y);
      const clear = danger(spot.x, spot.y);
      const edge = line(spot.x, spot.y);
      const apart = Math.min(20000, ...wells.map(w => Math.hypot(w.x - spot.x, w.y - spot.y)));
      if (clear < 1000 || edge < 1000 || apart < 2000) continue;
      const depth = sgDepthAt(g, spot.x, spot.y);
      let score;
      if (kind === 'water') score = Math.min(apart, 8000) + depth * 40;
      else {
        // How far the CO₂ can go uphill before it meets a danger.
        const met = sgUphill(g, spot.x, spot.y).findIndex(p => danger(p.x, p.y) < 1000 || line(p.x, p.y) < 500);
        const way = met < 0 ? 12000 : Math.min(12000, 500 * met);
        const centre = Math.hypot(spot.x - g.lx / 2, spot.y - g.ly / 2);
        score = 1.5 * Math.min(clear, 9000) + way + Math.min(apart, 4000) + Math.min(edge, 3000)
          + 1000 * (deep - depth) / (deep - high || 1) - 0.1 * centre;
        // A place with little room to a danger comes after all the places with more room.
        if (Math.min(clear, edge) < 2000) score -= 1e6;
      }
      places.push({ ...spot, score });
    }
  }
  return places.sort((a, b) => b.score - a.score);
};

const sgCount = marks => marks.filter(Boolean).length;
// The best result of a site: more marks, then more CO₂.
const sgBetter = (a, b) => !b || sgCount(a.marks) > sgCount(b.marks) || (sgCount(a.marks) === sgCount(b.marks) && a.mt > b.mt);
const sgReadBest = storage => {
  try {
    const best = JSON.parse(storage.getItem(SG_STORE));
    if (!best || typeof best !== 'object') return {};
    return Object.fromEntries(Object.entries(best).filter(([, v]) => v && Array.isArray(v.marks) && Number.isFinite(v.mt)));
  } catch (error) { return {}; }
};

const sgResult = (frame, site) => ({
  mt: frame.stored,
  marks: [frame.marks.target, frame.marks.calm, frame.marks.extra].map(Boolean),
  where: frame.where,
  trips: frame.closings,
  co2Wells: frame.wells.filter(w => w.kind === 'co2' && w.total > 0).length,
  still: frame.stored > 0 ? 1 - frame.where.moving / frame.stored : 0
});

// One sentence for each mark of a result.
const sgVerdicts = (result, site) => {
  const [target, calm, extra] = result.marks;
  const missed = {
    wells: `You used ${sgPlural(result.co2Wells, 'well')}.`,
    amount: `You stored ${result.mt.toFixed(1)} Mt.`,
    still: `Only ${Math.floor(result.still * 100)} % no longer moves.`
  }[site.extra.kind] || '';
  return [
    target ? `You stored ${site.target} Mt and the site stayed safe.` : `The site did not keep ${site.target} Mt.`,
    calm ? `No ${site.relief ? 'CO₂ ' : ''}well closed itself.` : `${result.trips === 1 ? 'A well closed itself one time.' : `Wells closed themselves ${result.trips} times.`}`,
    extra ? sgExtraDone(site) : `Not this time: ${site.extra.text} ${missed}`.trim()
  ];
};

// ---- the rules in words, for "How to play". Each rule is what storage-game-engine.js does.
// The ways to lose a game, with the id of the cause in the engine. has: the site has this danger.
const sgRules = (site, geometry) => {
  const fault = site.faultLimits.length > 0;
  const old = site.oldWells.length > 0;
  const line = !!site.licence;
  const pct = sgPercent(geometry.warn.fault);
  return [
    {
      id: 'fault-pressure', title: 'The fault slips', has: fault,
      rule: fault ? `The game ends when the pressure on the fault is ${site.faultLimits[0]} bar above its first value. The highest pressure along the fault counts.` : 'This site has no fault.',
      avoid: fault ? `Drill far from the fault and inject slowly. The fault gauge turns red at ${pct} %.` : ''
    },
    {
      id: 'fault-co2', title: 'CO₂ reaches the fault', has: fault,
      rule: fault ? `The game ends when CO₂ that can still move reaches the fault. A layer of more than ${SG_CONTACT_M} m counts.` : 'This site has no fault.',
      avoid: fault ? 'Drill far from the fault, or stop sooner. CO₂ also moves after the wells close.' : ''
    },
    {
      id: 'old-well', title: 'CO₂ reaches an old well', has: old,
      rule: old ? `The game ends when CO₂ that can still move reaches an old well, where it can leak. A layer of more than ${SG_CONTACT_M} m counts.` : 'This site has no old wells.',
      avoid: old ? 'Drill far down the slope from the old wells, or inject less.' : ''
    },
    {
      id: 'licence', title: 'CO₂ crosses the licence line', has: line,
      rule: line ? `The game ends when CO₂ that can still move crosses the dashed licence line. A layer of more than ${SG_CONTACT_M} m counts.` : 'This block has no licence line.',
      avoid: line ? 'Drill far from the line, or inject less near it. You cannot drill outside the line.' : ''
    },
    {
      id: 'closings', title: `Wells close ${SG_NUMBERS[geometry.maxClosings]} times`, has: true,
      rule: `The game ends when CO₂ wells close themselves for the ${SG_ORDER[geometry.maxClosings]} time. Wells that close in the same month count as one time.`,
      avoid: 'Set lower rates after the first time. The rule below tells what closes a well.'
    },
    {
      id: 'time', title: 'The time runs out', has: true,
      rule: `The game ends when year ${site.years} ends with less than ${site.target} Mt in the rock.`,
      avoid: `${site.relief ? 'Use the relief well, or raise the rates.' : 'Raise the rates, or drill one more well.'} The line "At this pace" shows the result before it comes.`
    }
  ];
};

// What closes a well. It does not end the game.
const sgWellRule = (site, geometry) => [
  `A well closes itself when the pressure at it is about ${Math.round(geometry.wellLimitBar)} bar above its first value.`,
  `It stays closed for ${SG_SHUT_MONTHS} months. Then it opens with a rate of 0, and the game pauses. Raise the rate again.`,
  `The first time that a well closes, you lose the mark "${sgGoals(site)[1].replace(/\.$/, '')}". The ${SG_ORDER[geometry.maxClosings]} time ends the game.`
];
// What the relief well does, for a site that has one.
const SG_RELIEF_RULE = [
  'The relief well takes salt water out of the rock. This lowers the pressure and makes room for CO₂.',
  'The pressure at this well falls. It cannot go below a limit, so the well gives less water in thin or slow rock.',
  'It closes for good when CO₂ reaches it. You keep your marks.'
];

// A hint for each site. A test plays each hint with the engine and gets all three marks.
const SG_HINTS = {
  dome: 'Drill near the top of the dome. For the third mark, use two wells and give each the same rate.',
  tight: 'Use every well. Put the wells far apart, but about 4 km inside the dashed line. Keep each rate low.',
  fault: 'Drill far to the east of the fault, but about 4 km inside the dashed line. Use three wells with low rates.',
  slope: 'Drill low on the slope, in the east, but about 4 km inside the dashed line. Then the CO₂ must go a long way to reach an old well.',
  box: 'Use three CO₂ wells with low rates. Drill the relief well far from them and set its rate to the maximum.'
};

// ---- the guided game. Each step ends with an action of the player or a state of the game.
// The light ground at the top of the first dome: near it, and not much deeper.
const sgOnTop = (g, top, x, y) => !!top && Math.hypot(x - top.x, y - top.y) <= 3000
  && sgDepthAt(g, x, y) - top.depth <= 0.4 * g.site.scenario.domeRelief;

// The step that the state of the game asks for: 1 to 7, and 8 when the game is over.
// f: { phase, co2: [{ asked, onTop }], startRate }. flags: { placed, paused, resumed }.
// A well that stands or flows wrong keeps its step open. So after a loss, the guide starts with the
// thing that the player must change.
const sgTooFast = well => well.asked > SG_GUIDE_MAX + 1e-9;
const sgGuideAt = (flags, f) => {
  if (f.phase === 'done') return SG_GUIDE_STEPS + 1;
  if (f.phase === 'wait') return 7;
  if (f.phase === 'inject' || f.phase === 'failed') return flags.paused && flags.resumed ? 6 : 5;
  if (!f.co2.length) return 1;
  if (f.co2.some(w => !w.onTop) || (!flags.placed && f.co2.every(w => w.asked === f.startRate))) return 2;
  if (f.co2.some(sgTooFast) || !f.co2.some(w => w.asked >= SG_GUIDE_RATE - 1e-9)) return 3;
  return 4;
};

// The words of a step. target: the control that the step talks about.
// f: { name, site, playing, canStop, closed, idle, lost, look, closings, lastTime, off, fast, count }.
const sgGuideText = (step, flags, f) => {
  const { site } = f;
  const say = (title, text, act, target = null) => ({ title, text, act, target });
  if (f.lost) return say('The game is over', 'Read why below. Then you can go back and change your plan.', 'Press Go back to the plan. The guide goes on.', 'back');
  if (f.look) return say('You look at an earlier year', `The picture shows ${f.look}. The game did not change.`, 'Press Back to now. Play from here deletes the later years.', 'now');
  if (f.closed) return say('A well closed itself', `Its pressure reached the limit. It stays closed for ${SG_SHUT_MONTHS} months. The ${f.lastTime} time ends the game.`, 'When it opens, set a lower rate and press Play.');
  if (f.idle) {
    return say('Set a rate again', 'No CO₂ flows now. A well that opens again has a rate of 0.',
      f.closings ? 'Set a lower rate than before, then press Play.' : 'Raise the rate of a well, then press Play.', 'rate');
  }
  if (step === 1) return say('Read the rock', 'You look at the top of the storage rock, without its seal. Light ground is high. CO₂ is lighter than salt water, so it goes to high ground.', 'Tap the light top of the dome, or press Drill a well.', 'drill');
  if (step === 2 && f.off) return say('Choose the place', `Well ${f.name} is not on the light top. CO₂ from there can cross the dashed line.`, `Drag well ${f.name} to the ring.`);
  if (step === 2) return say('Choose the place', `The words below well ${f.name} tell how easily the rock there takes fluid. In slow rock, pressure rises more. You can drag the well.`, 'Then press Next.', 'next');
  if (step === 3 && f.fast) return say('Set the rate', `Well ${f.name} is fast. Its pressure can reach the limit.`, `Move the slider of well ${f.name} to ${SG_GUIDE_RATE} Mt per year.`, 'rate');
  if (step === 3) return say('Set the rate', `The line "At this pace" shows how much you will store. You need ${site.target} Mt or more. Mt means million tonnes.`, `Move the slider of well ${f.name} to ${SG_GUIDE_RATE} Mt per year.`, 'rate');
  if (step === 4) return say('Start the injection', `A gauge below the slider will show the pressure at the well. At its limit, the well closes for ${SG_SHUT_MONTHS} months.`, 'Press Start injection.', 'start');
  if (step === 5) {
    return flags.paused
      ? say('Read the picture', 'While paused, you can change a rate, drill a well, or move the year line back.', 'Press Play.', 'play')
      : say('Read the picture', 'Blue is CO₂. Orange lines are pressure. Pressure spreads much faster than CO₂.', 'Press Pause.', 'pause');
  }
  if (step === 6) {
    if (f.canStop) return say('Stop or go on', `${site.target} Mt are in the rock. The third mark: ${site.extra.text}${f.count < 2 ? ' That needs a second well.' : ''}`, 'Press Stop and close the wells, or go on.', 'stop');
    return say('Reach the target', `The wells fill the rock with CO₂. Watch the stored amount grow to ${site.target} Mt.`,
      f.playing ? 'Let the years run. 3× faster speeds them up.' : 'Press Play.', f.playing ? null : 'play');
  }
  if (step === 7) {
    return say('Wait', `The wells are closed. Now the CO₂ moves by itself for ${site.waitYears} years.${site.licence ? ' It must stay inside the dashed line.' : ''}`,
      f.playing ? 'Watch the CO₂. 3× faster speeds up the wait.' : 'Press Play.', f.playing ? null : 'play');
  }
  return say('You know the game', 'Each filled piece of rock is one mark. Each site has three marks.', 'Next, try the site Tight rock. Its rock lets fluid move slowly.');
};

// ---- the game: the worker, the clock and the state (plain JavaScript, no React)

// What React shows. A new render comes only when one of these changes.
const sgSignature = ui => JSON.stringify([ui.status, ui.phase, ui.playing, ui.speed, ui.camera, ui.preview, ui.years, ui.selected,
  ui.canStop, ui.ask, ui.closings, ui.wells, ui.marks, ui.lineMarks, ui.guide, ui.message]);

const sgMakeGame = env => {
  const { createWorker, requestFrame, cancelFrame, storage } = env;
  let worker = null;
  let view = null;
  let show = () => {};
  let paint = () => {};
  let sent = 0;
  let handle = 0;
  let last = 0;
  // The time of the last two screen frames, in seconds.
  let frames = [0, 0];
  let wellKey = '';
  let ringKey = '';
  let shownKey = '';
  const waiting = new Map();

  const readSeen = () => {
    try { return storage.getItem(SG_GUIDE_KEY) === 'seen'; } catch (error) { return false; }
  };
  const best = sgReadBest(storage);
  const s = {
    status: 'idle', siteId: 'dome', site: null, geometry: null, prepared: null, top: null, epoch: 0,
    latest: null, cur: null, next: null, queue: [], t: 0, asking: 0,
    years: [], seeking: false, rewinding: false, preview: null, past: null, closedAt: null, events: [],
    playing: false, hidden: { tab: false, view: false }, speed: 1, camera: 'block',
    selected: null, rates: {}, sending: {}, again: {}, wanted: {},
    note: null, warned: {}, loss: null, result: null, plan: [], best,
    // seen: the player answered the first question.
    seen: readSeen() || Object.keys(best).length > 0, guide: null
  };

  // ---------------------------------------------------------------- the stored years

  // The worker keeps the years. The page knows only their times.
  const keep = frame => {
    const end = s.years[s.years.length - 1];
    if (end === undefined || frame.time > end + 1e-6) s.years.push(frame.time);
  };
  // The times of the year line: the stored years, and the newest frame when it is later.
  const yearList = () => {
    const end = s.years[s.years.length - 1];
    return s.cur && end !== undefined && s.cur.time > end + 1e-6 ? s.years.concat(s.cur.time) : s.years;
  };

  const shown = () => (s.preview !== null && s.past ? s.past : s.cur);
  const over = frame => !!frame && (frame.phase === 'done' || frame.phase === 'failed');
  const suspended = () => s.hidden.tab || s.hidden.view;
  const running = () => s.status === 'ready' && s.playing && !suspended();
  const editable = () => {
    const frame = s.status === 'ready' ? shown() : null;
    return !!frame && (frame.phase === 'plan' || frame.phase === 'inject');
  };

  // The rate of a well, also while the message with a new rate is on the way.
  const askedNow = well => (s.sending[well.id] ? s.rates[well.id] : well.asked);

  // The numbers of this moment, between the two frames of the picture.
  const values = () => {
    if (s.status !== 'ready') return null;
    const a = shown();
    const b = s.preview === null ? s.next : null;
    const mix = (x, y) => (b && y !== undefined ? x + (y - x) * s.t : x);
    const wells = {};
    for (const well of a.wells) {
      const then = b && b.wells.find(w => w.id === well.id);
      wells[well.id] = { ratio: mix(well.ratio, then ? then.ratio : undefined), closedUntil: well.closedUntil, kind: well.kind, rate: well.rate, atFloor: well.atFloor };
    }
    const time = mix(a.time, b ? b.time : undefined);
    const stored = mix(a.stored, b ? b.stored : undefined);
    const rate = s.latest.wells.reduce((sum, w) => sum + (w.kind === 'co2' && w.closedUntil === null ? askedNow(w) : 0), 0);
    return {
      time, wells, stored,
      pace: s.preview === null && (a.phase === 'plan' || a.phase === 'inject') ? sgPace(stored, rate, time, s.site) : null,
      faults: a.faults.map((fault, i) => ({ ratio: mix(fault.ratio, b && b.faults[i] ? b.faults[i].ratio : undefined) })),
      nearest: (b && s.t > 0.5 ? b : a).nearest,
      phase: a.phase,
      line: sgLinePos(time, s.closedAt, s.site),
      injected: sgClamp((s.closedAt === null ? time : Math.min(time, s.closedAt)) / s.site.years, 0, 1),
      year: sgYearText(time, s.closedAt, s.site)
    };
  };

  // ---------------------------------------------------------------- warnings and notes

  // A warning keeps the number that it had when it came.
  const warning = (key, ratio, from) => {
    const on = ratio >= (s.warned[key] ? from - SG_WARN_BACK : from);
    if (!on) delete s.warned[key];
    else if (!s.warned[key]) s.warned[key] = sgPercent(ratio);
    return on ? s.warned[key] : null;
  };

  // The warnings that are true now, and the key of each.
  const warnings = () => {
    const frame = s.status === 'ready' ? shown() : null;
    const v = frame ? values() : null;
    let faultWarn = null;
    let wellWarn = null;
    if (frame && (frame.phase === 'inject' || frame.phase === 'wait')) {
      v.faults.forEach((fault, i) => {
        const pct = warning(`f${i}`, fault.ratio, s.geometry.warn.fault);
        if (pct !== null) faultWarn = pct;
      });
      for (const well of frame.wells) {
        if (well.kind !== 'co2') continue;
        const pct = warning(`w${well.id}`, v.wells[well.id].ratio, s.geometry.warn.well);
        if (pct !== null && !wellWarn && well.closedUntil === null) wellWarn = { name: well.name, pct };
      }
    }
    const close = v && v.nearest && v.nearest.distance < s.geometry.warn.near ? [`near:${v.nearest.kind}`] : [];
    return { frame, v, faultWarn, wellWarn, keys: Object.keys(s.warned).concat(close) };
  };

  const reliefHelp = list => {
    if (!s.site || !s.site.relief) return null;
    const water = list.find(w => w.kind === 'water');
    if (!water) return 'drill';
    return water.closedUntil === null && !water.atFloor && askedNow(water) < s.site.maxWater ? 'raise' : null;
  };

  const message = () => {
    const { frame, v, faultWarn, wellWarn, keys } = warnings();
    // A note goes when it is no longer true: its condition ends, the phase changes, or a warning comes.
    const held = s.note;
    if (held && frame && (held.phase !== frame.phase || (held.holds && !held.holds(frame)) || keys.some(key => !held.warned.has(key)))) s.note = null;
    const list = frame ? (s.preview !== null ? frame : s.latest).wells : [];
    const co2 = list.filter(w => w.kind === 'co2');
    return sgMessage({
      status: s.status, phase: frame && frame.phase, preview: s.preview !== null, playing: s.playing, cause: s.loss && s.loss.cause,
      causeRule: s.loss && sgLossRule(s.loss.cause, s.loss.facts),
      note: s.note && { key: s.note.key, text: s.note.text, tone: s.note.tone, rule: s.note.rule }, faultWarn, wellWarn, nearest: v && v.nearest,
      near: s.geometry && s.geometry.warn.near,
      co2Wells: co2.length, anyWells: list.length,
      slow: !!(v && v.pace && v.pace.low), canDrill: !!s.site && co2.length < s.site.maxWells, relief: reliefHelp(list),
      reached: !!frame && frame.stored >= s.site.target - 1e-6,
      allClosed: co2.length > 0 && co2.every(w => w.closedUntil !== null),
      // In the last month the newest frame can already have closed wells. That is not a stop of the player.
      flowing: s.latest !== null && s.latest.phase === 'wait' || co2.some(w => w.closedUntil === null && askedNow(w) > 0)
    });
  };

  const canStop = () => {
    const frame = s.status === 'ready' ? shown() : null;
    return !!frame && s.preview === null && frame.phase === 'inject' && frame.stored >= s.site.target - 1e-6;
  };

  // ---------------------------------------------------------------- the guided game

  // The guide follows the game itself, also while the player looks at an earlier year.
  const guideFacts = () => {
    const frame = s.status === 'ready' ? s.cur : null;
    const co2 = (frame ? s.latest.wells : []).filter(w => w.kind === 'co2')
      .map(w => ({ ...w, asked: askedNow(w), onTop: sgOnTop(s.geometry, s.top, w.x, w.y) }));
    return { phase: frame ? frame.phase : 'plan', co2, startRate: s.site ? s.site.startRate : 0 };
  };
  const guideAt = () => (s.guide && s.site ? sgGuideAt(s.guide.flags, guideFacts()) : 0);

  const guideNow = () => {
    const guide = s.guide;
    if (!guide) return null;
    if (s.status !== 'ready') return { step: 1, title: 'Read the rock', text: 'Wait while the dome site loads.', act: '', target: null, wrong: '' };
    const at = guideAt();
    // A new state of the game ends a look at an earlier step.
    if (at !== guide.at) Object.assign(guide, { at, view: null, wrong: '' });
    const review = guide.view !== null;
    const step = review ? guide.view : at;
    const facts = guideFacts();
    const lost = !review && !!s.loss && s.preview === null;
    const closed = !review && !lost && facts.phase === 'inject' && facts.co2.some(w => w.closedUntil !== null);
    const idle = !review && !lost && !closed && s.preview === null && facts.phase === 'inject' && !s.playing && !facts.co2.some(w => w.asked > 0);
    // The well that the step talks about: the first one that is wrong, or the first one.
    const off = !review && facts.co2.find(w => !w.onTop);
    const fast = !review && facts.co2.find(sgTooFast);
    const well = (step === 2 && off) || (step === 3 && fast) || facts.co2.find(w => w.closedUntil === null) || facts.co2[0] || { id: null, name: 'A' };
    const look = !review && s.preview !== null ? sgYearText(shown().time, s.closedAt, s.site).replace(/^Year/, 'year') : '';
    const words = sgGuideText(step, review ? { ...guide.flags, paused: false } : guide.flags, {
      name: well.name, site: s.site, playing: review || s.playing, canStop: canStop(), closed, idle, lost, look,
      closings: s.latest.closings, lastTime: SG_ORDER[s.geometry.maxClosings], off: !!off, fast: !!fast, count: facts.co2.length
    });
    return {
      well: well.id,
      step: Math.min(step, SG_GUIDE_STEPS), done: step > SG_GUIDE_STEPS, ...words,
      ...(review ? { act: 'This step is done. Press Next.', target: 'next' } : {}),
      wrong: guide.wrong, canBack: step > 1 && step <= SG_GUIDE_STEPS, next: review || (step === 2 && !off)
    };
  };

  // The place that the guide talks about on the floor of the block, or null.
  const ringPlace = () => {
    if (!s.guide || s.status !== 'ready') return null;
    const step = s.guide.view !== null ? s.guide.view : guideAt();
    if (step === 1) return s.top;
    if (step === 2) {
      const co2 = guideFacts().co2;
      return s.guide.view === null && co2.some(w => !w.onTop) ? s.top : co2[0] || null;
    }
    return null;
  };

  const state = () => {
    const ready = s.status === 'ready';
    const frame = ready ? shown() : null;
    const wells = frame ? (s.preview !== null ? frame : s.latest).wells : [];
    const guide = guideNow();
    const line = message();
    return {
      status: s.status, siteId: s.siteId, site: s.site, geometry: s.geometry, best: s.best,
      phase: frame ? frame.phase : 'plan', playing: s.playing, speed: s.speed, camera: s.camera,
      selected: s.selected, preview: s.preview !== null, years: ready ? yearList().length : 0,
      wells: wells.map(w => ({
        id: w.id, name: w.name, kind: w.kind, x: w.x, y: w.y, closedUntil: w.closedUntil, flow: w.flow,
        canMove: w.canMove && s.preview === null, asked: askedNow(w)
      })),
      canStop: canStop(),
      marks: frame ? [frame.marks.target, frame.marks.calm, frame.marks.extra] : [null, null, null],
      loss: ready && s.preview === null ? s.loss : null,
      result: ready && s.preview === null ? s.result : null,
      closedAt: s.closedAt,
      closings: frame ? frame.closings : 0,
      lineMarks: ready ? s.events.map(e => ({ kind: e.kind, at: sgLinePos(e.time, s.closedAt, s.site) })) : [],
      message: line,
      guide,
      // The first question: only before the player did anything.
      ask: !s.seen && !guide && (!frame || (frame.phase === 'plan' && !wells.length))
    };
  };

  const emit = () => {
    const ui = state();
    shownKey = sgSignature(ui);
    show(ui);
  };
  // In the clock: a render only when something that React shows changed.
  const emitChanged = () => {
    const ui = state();
    const key = sgSignature(ui);
    if (key === shownKey) return;
    shownKey = key;
    show(ui);
  };
  const repaint = () => {
    const v = values();
    if (v) paint(v, s.site, s.geometry.warn);
  };

  // The picture. The page gives the places of the wells itself while the clock stands.
  const draw = () => {
    if (!view || s.status !== 'ready') return;
    if (s.preview !== null) view.setFrame(shown(), null, 0);
    else view.setFrame(s.cur, s.next, s.next ? s.t : 0);
    const own = s.preview === null && !running() ? s.latest.wells : null;
    const key = `${own ? 'own' : 'live'}:${s.selected}`;
    if (own || key !== wellKey) view.setWells(own, s.selected);
    wellKey = key;
    // The ring of the guided game, when the picture can draw one.
    const ring = ringPlace();
    const ringNow = ring ? `${ring.x},${ring.y}` : '';
    if (ringNow === ringKey) return;
    ringKey = ringNow;
    if (ring) view.setTarget?.(ring.x, ring.y);
    else view.setTarget?.(null);
  };

  // ---------------------------------------------------------------- the worker

  const fail = () => {
    stopLoop();
    if (worker) worker.terminate();
    worker = null;
    waiting.clear();
    Object.assign(s, { status: 'error', playing: false, asking: 0, queue: [], next: null, sending: {}, again: {}, seeking: false, rewinding: false, preview: null, past: null });
    emit();
  };

  const send = (message_, done) => {
    if (!worker) return;
    const id = ++sent;
    waiting.set(id, { done, epoch: s.epoch });
    worker.postMessage({ ...message_, id });
  };

  const boot = () => {
    worker = createWorker();
    worker.onmessage = ({ data }) => {
      const entry = waiting.get(data.id);
      if (!entry) return;
      waiting.delete(data.id);
      if (data.type === 'error') fail();
      // An answer from before a rewind or a new site has no use.
      else if (entry.epoch === s.epoch) entry.done(data);
    };
    worker.onerror = event => {
      if (event && event.preventDefault) event.preventDefault();
      fail();
    };
    worker.onmessageerror = () => fail();
  };

  // ---------------------------------------------------------------- the clock

  const stopLoop = () => {
    if (handle) cancelFrame(handle);
    handle = 0;
    last = 0;
  };
  const schedule = () => {
    if (!handle && running()) handle = requestFrame(tick);
  };

  const note = (text, tone = null, { holds = null, keep: stays = false, rule = null } = {}) => {
    const { frame, keys } = warnings();
    s.note = { key: `note:${text}`, text, tone, holds, keep: stays, rule, phase: frame && frame.phase, warned: new Set(keys) };
    emit();
  };
  // An action of the player ends the note and the sentence of the guide about a former action.
  const acted = () => {
    s.note = null;
    if (s.guide) s.guide.wrong = '';
  };
  const markSeen = () => {
    if (s.seen) return;
    s.seen = true;
    try { storage.setItem(SG_GUIDE_KEY, 'seen'); } catch (error) { /* no storage */ }
  };

  // The clock stops at the frame in view, and a message says why.
  const halt = (text, rule = null) => {
    s.playing = false;
    s.t = 0;
    stopLoop();
    if (s.guide) s.guide.flags.paused = true;
    note(text, 'warn', { holds: () => !s.playing, rule });
  };
  // No CO₂ flows and no well waits to open, so the years would run with nothing to see.
  const empty = frame => frame.phase === 'inject'
    && !frame.wells.some(w => w.kind === 'co2' && (w.closedUntil !== null || askedNow(w) > 0));

  // Keep the years that the engine stores: each full year of the injection, and each step of the wait.
  const remember = frame => {
    if (frame.phase === 'failed' || frame.phase === 'plan') return;
    if (frame.phase === 'inject' && Math.abs(frame.time - Math.round(frame.time)) > 1e-6) return;
    keep(frame);
  };

  // What the player did in this game, for the advice after a loss.
  const factsOf = frame => {
    const co2 = frame.wells.filter(w => w.kind === 'co2');
    return {
      closings: frame.closings, relief: reliefHelp(frame.wells), canDrill: co2.length < s.site.maxWells,
      atMax: co2.every(w => w.asked > s.site.maxRate - 1e-9)
    };
  };

  const finish = frame => {
    s.playing = false;
    s.note = null;
    if (frame.phase === 'failed') {
      if (!s.loss) s.loss = { cause: 'time', time: frame.time, facts: factsOf(frame) };
    } else if (!s.result) {
      s.result = sgResult(frame, s.site);
      const entry = { marks: s.result.marks, mt: s.result.mt };
      if (s.result.marks[0] && sgBetter(entry, s.best[s.siteId])) {
        s.best = { ...s.best, [s.siteId]: entry };
        try { storage.setItem(SG_STORE, JSON.stringify(s.best)); } catch (error) { /* no storage */ }
      }
    }
    emit();
  };

  // A frame comes into view. Its events happen now.
  const arrive = frame => {
    const reopened = [];
    const tripped = [];
    const trippedIds = [];
    let months = 0;
    for (const event of frame.events) {
      if (event.type === 'trip') {
        const well = frame.wells.find(w => w.id === event.well);
        months = well && Number.isFinite(well.closedUntil) ? Math.round((well.closedUntil - frame.time) * 12) : 0;
        s.events.push({ time: frame.time, kind: 'trip' });
        tripped.push(event.name);
        trippedIds.push(event.well);
      }
      if (event.type === 'reopen') reopened.push(event.name);
      if (event.type === 'relief-closed') note(`CO₂ reached well ${event.name}, so it closed for good.`, 'warn', { rule: 'relief' });
      if (event.type === 'target') s.events.push({ time: frame.time, kind: 'target' });
      if (event.type === 'closed') s.closedAt = frame.time;
      if (event.type === 'lost') s.loss = { cause: event.cause, time: frame.time, facts: factsOf(frame) };
    }
    if (tripped.length) {
      note(sgTripText(tripped, months, s.geometry.maxClosings - frame.closings, s.geometry.maxClosings), 'warn', { rule: 'well', holds: then => then.wells.some(w => trippedIds.includes(w.id) && w.closedUntil !== null) });
    }
    remember(frame);
    if (over(frame)) finish(frame);
    else if (reopened.length) halt(sgReopenText(reopened, reliefHelp(frame.wells), s.geometry.maxClosings - frame.closings), 'well');
    // The newest frame of the engine must agree: it knows a rate that the player just set.
    else if (s.playing && empty(frame) && empty(s.latest)) halt(SG_NO_FLOW);
    else if (frame.events.length) emit();
  };

  // The picture catches up with the engine, for a pause.
  const drain = () => {
    const rest = (s.next ? [s.next] : []).concat(s.queue);
    s.next = null;
    s.queue = [];
    s.t = 0;
    for (const frame of rest) {
      s.cur = frame;
      arrive(frame);
    }
  };

  // A frame from a step. While the clock runs it waits its turn.
  const receive = frame => {
    if (over(s.latest)) return;
    s.latest = frame;
    if (running()) {
      s.queue.push(frame);
      return;
    }
    s.cur = frame;
    arrive(frame);
    draw();
    repaint();
    emit();
  };

  const request = () => {
    if (!running() || over(s.latest)) return;
    // The picture moves between two months, so one month comes ahead. On a slow screen, more than
    // one month passes in a screen frame, and they all come ahead. The shorter of the last two
    // frames counts, so that one long frame does not make the game jump.
    const rate = s.latest.phase === 'wait' ? SG_WAIT_STEPS_PER_SECOND : SG_MONTHS_PER_SECOND;
    const want = 1 + Math.floor(Math.min(...frames) * s.speed * rate);
    while (s.queue.length + s.asking < want) {
      s.asking++;
      send({ type: 'step', count: 1 }, data => {
        s.asking--;
        receive(data.frame);
      });
    }
  };

  const tick = time => {
    handle = 0;
    if (!running()) return;
    const dt = last ? Math.max(0, time - last) / 1000 : 0;
    last = time;
    frames = [frames[1], dt];
    if (!s.next && s.queue.length) {
      s.next = s.queue.shift();
      s.t = 0;
    }
    if (s.next) {
      const rate = s.next.phase === 'wait' && s.cur.phase === 'wait' ? SG_WAIT_STEPS_PER_SECOND : SG_MONTHS_PER_SECOND;
      s.t += dt * s.speed * rate;
      // After a long screen frame the clock takes only the months that are ready.
      while (s.next && s.t >= 1) {
        const frame = s.next;
        s.cur = frame;
        s.next = s.queue.shift() || null;
        s.t = s.next ? s.t - 1 : 0;
        arrive(frame);
        if (!s.playing) break;
      }
    }
    request();
    // Each screen frame shows the picture and the numbers. The browser sets the pace.
    draw();
    repaint();
    emitChanged();
    schedule();
  };

  // ---------------------------------------------------------------- actions of the player

  // The answer to an action holds the newest state of the engine.
  const take = data => {
    s.latest = data.frame;
    if (running()) {
      for (const event of data.frame.events) if (event.type === 'closed') s.closedAt = data.frame.time;
    } else {
      drain();
      s.cur = data.frame;
      arrive(data.frame);
    }
    if (data.frame.phase === 'plan') s.plan = data.frame.wells.map(w => ({ x: w.x, y: w.y, kind: w.kind, asked: w.asked }));
    draw();
    repaint();
    emit();
  };
  const act = (call, args, then) => send({ type: 'do', call, args }, data => {
    take(data);
    if (then) then(data.result);
  });

  const open = siteId => {
    stopLoop();
    s.epoch++;
    // Work on the old site has no use now. A new worker also ends one that does not answer.
    if (worker && waiting.size) {
      worker.terminate();
      worker = null;
    }
    waiting.clear();
    Object.assign(s, {
      status: 'loading', siteId, site: null, geometry: null, prepared: null, top: null, latest: null, cur: null, next: null, queue: [], t: 0, asking: 0,
      years: [], seeking: false, rewinding: false, preview: null, past: null, closedAt: null, events: [], playing: false, selected: null, rates: {},
      sending: {}, again: {}, wanted: {}, note: null, warned: {}, loss: null, result: null, plan: [], guide: null
    });
    wellKey = '';
    ringKey = '';
    emit();
    try {
      if (!worker) boot();
    } catch (error) {
      fail();
      return;
    }
    send({ type: 'open', site: siteId }, data => {
      s.status = 'ready';
      s.geometry = data.geometry;
      // The worker makes the meshes of the picture, so that the page does not stop for them.
      s.prepared = data.prepared || null;
      s.site = data.geometry.site;
      s.top = sgTops(s.geometry, 1)[0] || null;
      s.latest = s.cur = data.frame;
      keep(data.frame);
      if (view) view.setGeometry(s.geometry, s.prepared);
      draw();
      emit();
    });
  };

  // After a broken worker: open the site again and drill the planned wells again.
  const retry = () => {
    const plan = s.plan;
    const guide = s.guide;
    open(s.siteId);
    s.guide = guide;
    for (const well of plan) {
      send({ type: 'do', call: 'addWell', args: [{ x: well.x, y: well.y, kind: well.kind }] }, data => {
        take(data);
        if (data.result && data.result.ok) setRate(data.result.id, well.asked);
      });
    }
    s.plan = plan;
  };

  // Go back to a stored year. The later years are gone. The picture and the texts change when the
  // worker answers, all at the same time.
  const rewind = (year, then) => {
    stopLoop();
    s.epoch++;
    Object.assign(s, { playing: false, asking: 0, queue: [], next: null, t: 0, seeking: false, rewinding: true, sending: {}, again: {} });
    send({ type: 'do', call: 'rewind', args: [year] }, data => {
      Object.assign(s, { rewinding: false, preview: null, past: null, loss: null, result: null, note: null, warned: {} });
      s.years = s.years.filter(t => t <= year + 1e-6);
      s.events = s.events.filter(e => e.time <= year + 1e-6);
      if (data.frame.phase === 'plan' || data.frame.phase === 'inject' || year < s.closedAt - 1e-6) s.closedAt = null;
      s.latest = s.cur = data.frame;
      keep(data.frame);
      wellKey = '';
      draw();
      repaint();
      emit();
      if (then) then();
    });
  };

  // A new rate in an earlier year goes on from that year.
  const commit = () => {
    if (s.preview === null || s.rewinding) return;
    const year = yearList()[s.preview];
    rewind(year, () => note(`You are back at year ${Math.floor(year + 1e-6)}. The later years are gone.`, null, { keep: true }));
  };

  // A tap, a drill button or a drag in an earlier year does nothing, so that no year gets lost.
  const held = () => {
    if (s.status !== 'ready' || s.preview === null) return false;
    note('Press Play from here first.', null, { holds: () => s.preview !== null });
    return true;
  };
  // A well cannot come or move after the wells close. The player gets the reason.
  const late = () => {
    if (s.status !== 'ready') return;
    note(shown().phase === 'failed' ? 'The game is over. Press Go back to try again.' : sgRefusal('phase', s.site), 'warn');
  };

  const select = id => {
    s.selected = id;
    draw();
    emit();
  };

  const drilled = (id, done) => {
    select(id);
    const well = s.latest.wells.find(w => w.id === id);
    if (s.latest.phase === 'inject' && well) {
      note(`Well ${well.name} is ready. Raise its rate to open it.`, null, { holds: then => then.wells.some(w => w.id === id && askedNow(w) === 0) });
    } else emit();
    if (done) done(id);
  };

  const drill = (x, y, kind = 'co2', done) => {
    if (held()) return;
    if (!editable()) {
      late();
      return;
    }
    markSeen();
    // In the first step of the guided game the well goes on the top of the dome.
    if (s.guide && kind === 'co2' && guideAt() === 1 && !sgOnTop(s.geometry, s.top, x, y)) {
      s.note = null;
      s.guide.wrong = 'CO₂ runs uphill. Tap the light ground.';
      emit();
      return;
    }
    acted();
    act('addWell', [{ x, y, kind }], result => {
      if (result.ok) drilled(result.id, done);
      else note(sgRefusal(result.reason, s.site, kind), 'warn');
    });
  };

  // A well in a free place, for the button and the keyboard.
  const drillFree = (kind, done) => {
    if (held()) return;
    if (!editable()) {
      late();
      return;
    }
    markSeen();
    let places = sgFreePlaces(s.geometry, shown().wells, kind);
    // The guided game starts on the top of the dome.
    if (s.guide && kind === 'co2' && s.top && guideAt() === 1) places = [sgSnap(s.geometry, s.top.x, s.top.y), ...places];
    acted();
    const attempt = i => {
      if (i >= places.length) {
        note('There is no free place. Move a well first.', 'warn');
        return;
      }
      act('addWell', [{ x: places[i].x, y: places[i].y, kind }], result => {
        if (result.ok) drilled(result.id, done);
        else if (result.reason === 'too-many' || result.reason === 'phase') note(sgRefusal(result.reason, s.site, kind), 'warn');
        else attempt(i + 1);
      });
    };
    attempt(0);
  };

  const movable = id => {
    if (!editable() || s.preview !== null) return null;
    const well = s.latest.wells.find(w => w.id === id);
    return well && well.canMove ? well : null;
  };
  const fixed = () => {
    if (editable()) note(sgRefusal('fixed', s.site), 'warn');
    else late();
  };

  // A drag. The engine gets one message for each new square.
  const move = (id, x, y) => {
    if (held()) return;
    const well = movable(id);
    if (!well) {
      fixed();
      return;
    }
    const spot = sgSnap(s.geometry, x, y);
    const at = s.wanted[id] || well;
    if (spot.x === at.x && spot.y === at.y) return;
    s.wanted[id] = spot;
    acted();
    act('moveWell', [id, spot], result => {
      if (s.wanted[id] === spot) delete s.wanted[id];
      if (!result.ok) note(sgRefusal(result.reason, s.site), 'warn');
    });
  };

  // An arrow key moves a well by about 250 m, or by one square with Shift (fine). It jumps over a
  // fault or an old well, where a well cannot stand.
  const nudge = (id, dx, dy, fine = false) => {
    if (held()) return;
    const well = movable(id);
    if (!well) {
      fixed();
      return;
    }
    const g = s.geometry;
    const stepX = dx * (fine ? 1 : Math.max(1, Math.round(SG_NUDGE_M / g.dx))) * g.dx;
    const stepY = dy * (fine ? 1 : Math.max(1, Math.round(SG_NUDGE_M / g.dy))) * g.dy;
    // From the place that a former key press asked for, so that quick presses add up.
    const from = s.wanted[id] || well;
    acted();
    const step = k => {
      const x = from.x + k * stepX;
      const y = from.y + k * stepY;
      if (x < 0 || y < 0 || x > g.lx || y > g.ly) {
        note(sgRefusal('outside', s.site), 'warn');
        return;
      }
      const spot = sgSnap(g, x, y);
      s.wanted[id] = spot;
      act('moveWell', [id, spot], result => {
        const latest = s.wanted[id] === spot;
        if (latest) delete s.wanted[id];
        if (result.ok) {
          const moved = s.latest.wells.find(w => w.id === id);
          note(`Well ${moved.name} is ${sgPlaceText(g, moved.x, moved.y)}. ${moved.kind === 'co2' ? `${sgRock(moved.flow)}.` : ''}`.trim(), null,
            { holds: then => then.wells.some(w => w.id === id) });
        } else if (latest && (result.reason === 'on-hazard' || result.reason === 'on-well')) step(k + 1);
        else note(sgRefusal(result.reason, s.site), 'warn');
      });
    };
    step(1);
  };

  const remove = id => {
    if (held()) return;
    if (!movable(id)) {
      fixed();
      return;
    }
    acted();
    act('removeWell', [id], result => {
      if (!result.ok) note(sgRefusal(result.reason, s.site), 'warn');
      else if (s.selected === id) select(null);
    });
  };

  const push = id => {
    s.sending[id] = true;
    send({ type: 'do', call: 'setRate', args: [id, s.rates[id]] }, data => {
      s.sending[id] = false;
      if (s.again[id]) {
        s.again[id] = false;
        push(id);
        return;
      }
      take(data);
      if (data.result && data.result.ok === false) note(sgRefusal(data.result.reason, s.site), 'warn');
    });
  };
  // One rate message at a time for each well. The newest value wins.
  const setRate = (id, value) => {
    if (!editable()) return;
    commit();
    s.rates[id] = value;
    if (s.note && !s.note.keep) s.note = null;
    if (s.sending[id]) s.again[id] = true;
    else push(id);
    emit();
  };

  const play = () => {
    if (s.status !== 'ready' || s.preview !== null || s.rewinding || over(s.latest)) return;
    if (s.latest.phase === 'plan') {
      start();
      return;
    }
    s.note = null;
    if (empty(s.latest)) {
      halt(SG_NO_FLOW);
      draw();
      return;
    }
    if (s.guide && s.guide.flags.paused) s.guide.flags.resumed = true;
    s.playing = true;
    last = 0;
    request();
    schedule();
    draw();
    emit();
  };

  const start = () => {
    if (s.status !== 'ready' || s.preview !== null || s.latest.phase !== 'plan') return;
    if (!s.latest.wells.some(w => w.kind === 'co2')) {
      note(sgRefusal('no-well', s.site), 'warn');
      return;
    }
    acted();
    act('start', [], result => {
      if (!result.ok) {
        note(sgRefusal(result.reason, s.site), 'warn');
        return;
      }
      s.years = [];
      keep(s.latest);
      s.closedAt = null;
      s.events = [];
      if (s.guide) Object.assign(s.guide.flags, { paused: false, resumed: false });
      play();
    });
  };

  const pause = () => {
    if (!s.playing) return;
    s.playing = false;
    if (s.guide) s.guide.flags.paused = true;
    s.note = null;
    stopLoop();
    drain();
    draw();
    repaint();
    emit();
  };

  const stop = () => {
    acted();
    act('stop', [], result => {
      if (result.ok) play();
      else if (result.reason !== 'phase') note(sgRefusal(result.reason, s.site), 'warn');
    });
  };

  // The worker gives one earlier year at a time. In a fast drag the newest place wins.
  const seek = () => {
    if (s.seeking || s.preview === null) return;
    const year = yearList()[s.preview];
    s.seeking = true;
    send({ type: 'do', call: 'frameAt', args: [year] }, data => {
      s.seeking = false;
      if (s.preview === null) return;
      if (yearList()[s.preview] !== year) {
        seek();
        return;
      }
      s.past = data.frame;
      draw();
      repaint();
      emit();
    });
  };

  // The year line: a look at an earlier year. Nothing changes until the player acts.
  const look = index => {
    if (s.status !== 'ready') return;
    const list = yearList();
    const i = sgClamp(index, 0, list.length - 1);
    s.note = null;
    if (i === list.length - 1) {
      s.preview = null;
      s.past = null;
    } else {
      s.preview = i;
      seek();
    }
    draw();
    repaint();
    emit();
  };
  const lookAt = position => {
    if (s.status !== 'ready') return;
    pause();
    const list = yearList();
    const off = i => Math.abs(sgLinePos(list[i], s.closedAt, s.site) - position);
    let nearest = 0;
    for (let i = 1; i < list.length; i++) if (off(i) < off(nearest)) nearest = i;
    look(nearest);
  };
  const lookStep = steps => {
    if (s.status !== 'ready') return;
    pause();
    const list = yearList();
    const year = i => sgYearText(list[i], s.closedAt, s.site);
    const from = s.preview !== null ? s.preview : list.length - 1;
    let i = sgClamp(from + steps, 0, list.length - 1);
    if (Math.abs(steps) === 1) while (i > 0 && i < list.length - 1 && year(i) === year(from)) i += steps;
    look(i);
  };

  const playFromHere = () => {
    if (s.preview === null) return;
    rewind(yearList()[s.preview], () => play());
  };

  const goBack = () => {
    if (!s.loss) return;
    rewind(sgBackYear(s.loss.time, s.closedAt, s.loss.cause, !!s.guide), () => note(s.latest.phase === 'plan'
      ? `You are back at the plan.${s.guide ? '' : ' Move the wells or change the rates, then start.'}`
      : `You are back at year ${Math.floor(s.latest.time + 1e-6)}. Change the rates, then press Play.`, null, { keep: true }));
  };

  const restart = () => rewind(0, () => note('Back at the plan. Move the wells or change the rates, then start.', null, { keep: true }));

  // The guided game runs on the dome, from the start.
  const guideStart = () => {
    markSeen();
    const fresh = s.siteId === 'dome' && (s.status === 'loading' || (s.status === 'ready' && s.latest.phase === 'plan' && !s.latest.wells.length));
    if (!fresh) open('dome');
    s.note = null;
    s.guide = { flags: { placed: false, paused: false, resumed: false }, view: null, at: 0, wrong: '' };
    draw();
    emit();
  };
  const guideSet = change => {
    if (!s.guide) return;
    change(s.guide);
    draw();
    emit();
  };

  return {
    connect(onState, onPaint) { show = onState; paint = onPaint; },
    state,
    values,
    repaint,
    begin(siteId) { if (s.status === 'idle') open(siteId); },
    open,
    retry,
    setView(next) {
      view = next;
      wellKey = '';
      ringKey = '';
      if (view && s.geometry) {
        view.setGeometry(s.geometry, s.prepared);
        view.setCamera(s.camera, false);
        draw();
      }
      emit();
    },
    setCamera(name) {
      s.camera = name;
      if (view) view.setCamera(name, true);
      emit();
    },
    setSpeed(fast) {
      s.speed = fast ? SG_FAST : 1;
      request();
      emit();
    },
    select, drill, drillFree, move, nudge, remove, setRate, start, stop, play, pause, goBack, restart, playFromHere,
    lookAt, lookStep,
    lookLatest() { look(yearList().length - 1); },
    toggle() {
      if (s.preview !== null) playFromHere();
      else if (s.playing) pause();
      else play();
    },
    guideStart,
    guideSkip() {
      markSeen();
      emit();
    },
    guideEnd() { guideSet(() => { s.guide = null; }); },
    guideNext() {
      guideSet(guide => {
        if (guide.view !== null) guide.view = guide.view + 1 >= guide.at ? null : guide.view + 1;
        else if (guideAt() === 2) guide.flags.placed = true;
      });
    },
    guideBack() {
      guideSet(guide => {
        const step = guide.view !== null ? guide.view : guide.at;
        if (step > 1) guide.view = step - 1;
      });
    },
    // No loop and no message when the tab is hidden or the game is out of view.
    suspend(reason, on) {
      if (s.hidden[reason] === on) return;
      s.hidden[reason] = on;
      if (on) {
        stopLoop();
        if (s.status === 'ready') {
          drain();
          draw();
        }
      } else if (s.playing) {
        last = 0;
        request();
        schedule();
      }
    },
    destroy() {
      stopLoop();
      if (worker) worker.terminate();
      worker = null;
      waiting.clear();
    }
  };
};
// ---- end of the game

// ---------------------------------------------------------------- the page

const SG_WIDE = '(min-width: 1000px), (orientation: landscape) and (min-width: 640px) and (max-height: 560px)';
// On a low wide screen the run buttons come first in the column beside the block.
const SG_SHORT = '(max-height: 560px)';

const sgBrowserEnv = () => {
  let storage = null;
  try { storage = window.localStorage; } catch (error) { /* blocked */ }
  return {
    createWorker: () => new Worker(SG_WORKER),
    requestFrame: callback => window.requestAnimationFrame(callback),
    cancelFrame: id => window.cancelAnimationFrame(id),
    storage: storage || { getItem: () => null, setItem: () => {} }
  };
};

// The second click of a double click does nothing, so that it does not press the next button.
// The browser counts the clicks, also for a double tap. A key press counts as zero clicks.
const sgOnce = action => event => { if (event.detail < 2) action(); };
// A hand moves a little in a click. More movement than this, in pixels, is a drag.
const SG_CLICK_SLOP = 8;
const SG_DRAG_SLOP = 5;

const sgSiteFromUrl = () => {
  const asked = new URLSearchParams(window.location.search).get('site');
  return SG_SITES.some(site => site.id === asked) ? asked : SG_SITES[0].id;
};

// Writes the fast numbers into the page. React renders the structure, not these.
// all(key) gives the elements with data-sg="key".
const sgPaint = (all, v, site, warnAt) => {
  const text = (key, value) => all(key).forEach(node => { if (node.textContent !== value) node.textContent = value; });
  const width = (key, share) => all(key).forEach(node => { node.style.width = `${(sgClamp(share, 0, 1) * 100).toFixed(2)}%`; });
  const gauge = (key, ratio, from, name = 'pressure limit') => {
    const pct = sgPercent(ratio);
    const warn = ratio >= from;
    const words = `${pct} % of the ${name}`;
    all(`gauge:${key}`).forEach(node => {
      node.classList.toggle('is-warn', warn);
      node.style.setProperty('--share', Math.min(1, ratio / SG_GAUGE_MAX).toFixed(4));
      if (node.getAttribute('aria-valuenow') !== String(pct)) {
        node.setAttribute('aria-valuenow', pct);
        node.setAttribute('aria-valuetext', words);
      }
    });
    all(`pct:${key}`).forEach(node => node.classList.toggle('is-warn', warn));
    text(`pct:${key}`, words);
  };

  const scale = Math.max(site.target * 1.28, v.stored);
  text('year', v.year);
  text('pace', v.pace ? v.pace.text : '');
  all('pace').forEach(node => node.classList.toggle('is-low', !!v.pace && v.pace.low));
  text('stored', `${v.stored.toFixed(1)} Mt`);
  text('above', v.stored >= site.target ? sgAbove(v.stored, site) : `of ${site.target} Mt`);
  width('bar', Math.min(v.stored, site.target) / scale);
  width('bar-over', Math.max(0, v.stored - site.target) / scale);
  all('target').forEach(node => { node.style.left = `${(site.target / scale * 100).toFixed(2)}%`; });
  all('progress').forEach(node => {
    node.setAttribute('aria-valuenow', v.stored.toFixed(1));
    node.setAttribute('aria-valuetext', `${v.stored.toFixed(1)} of ${site.target} Mt`);
  });
  all('line').forEach(input => {
    const at = String(Math.round(v.line * 1000));
    if (input.value !== at) input.value = at;
    input.setAttribute('aria-valuetext', v.year);
  });
  width('done', v.injected);
  width('done-wait', (v.line - SG_WAIT_START) / (1 - SG_WAIT_START));
  for (const [id, well] of Object.entries(v.wells)) {
    if (well.kind !== 'co2') {
      gauge(`w${id}`, well.ratio, Infinity, 'lower limit');
      if (well.closedUntil !== null) text(`pct:w${id}`, 'Closed for good');
      else if (well.atFloor) text(`pct:w${id}`, `At its limit. It gives ${well.rate.toFixed(1)}.`);
      continue;
    }
    gauge(`w${id}`, well.ratio, warnAt.well);
    if (well.closedUntil !== null && well.closedUntil !== Infinity) {
      const months = Math.max(1, Math.ceil((well.closedUntil - v.time) * 12 - 1e-6));
      text(`pct:w${id}`, `Closed for ${sgPlural(months, 'month')}`);
    }
  }
  v.faults.forEach((fault, i) => gauge(`f${i}`, fault.ratio, warnAt.fault));
  text('nearest', v.nearest ? `Nearest danger to the CO₂: ${SG_HAZARD[v.nearest.kind]}, ${sgKm(v.nearest.distance)} away.` : '');
};

// A well on the screen has a head with its name, a rod and a foot. Only these parts take the
// pointer, so that a tap on the ground beside or behind a well drills there.
const sgPlaceTags = (root, view, wells) => {
  if (!view) return;
  for (const node of root.querySelectorAll('[data-tag]')) {
    const well = wells.find(w => String(w.id) === node.dataset.tag);
    if (!well) continue;
    const head = view.project(well.x, well.y, 'roof');
    const foot = view.project(well.x, well.y, 'top');
    node.style.transform = `translate(${head.left.toFixed(1)}px, ${head.top.toFixed(1)}px)`;
    node.style.setProperty('--rod', `${Math.max(0, foot.top - head.top).toFixed(1)}px`);
    node.style.visibility = head.visible || foot.visible ? '' : 'hidden';
  }
};

// The north arrow and a length of 2 km, both as the picture shows them. The button of the view
// from above goes to the top corner that the turn of the camera leaves free.
const sgPlaceCompass = (root, view, geometry) => {
  const node = root.querySelector('.sg-compass');
  if (!node || !view || !geometry) return;
  const at = (x, y) => view.project(x, y, 'roof');
  const camera = root.querySelector('.sg-camera');
  if (camera) {
    // To the right when north points up and right. The view from above has no turn, and there the
    // button stays where it is, so that a second press finds it.
    const turn = at(geometry.lx / 2, geometry.ly).left - at(geometry.lx / 2, 0).left;
    if (Math.abs(turn) > 4) {
      camera.classList.toggle('is-left', turn < 0);
      camera.classList.toggle('is-right', turn > 0);
    }
  }
  const middle = at(geometry.lx / 2, geometry.ly / 2);
  const north = at(geometry.lx / 2, geometry.ly / 2 + 2000);
  const east = at(geometry.lx / 2 + 2000, geometry.ly / 2);
  const ex = east.left - middle.left;
  const ey = east.top - middle.top;
  const angle = Math.atan2(north.left - middle.left, middle.top - north.top) * 180 / Math.PI;
  const length = Math.hypot(ex, ey);
  if (!(length > 0)) return;
  const x0 = 14;
  const y0 = 40;
  node.querySelector('.sg-compass__north').setAttribute('transform', `rotate(${angle.toFixed(1)} ${x0} ${y0})`);
  node.querySelector('.sg-compass__scale').setAttribute('d', `M${x0} ${y0}l${ex.toFixed(1)} ${ey.toFixed(1)}`);
  const label = node.querySelector('.sg-compass__km');
  label.setAttribute('x', (x0 + ex + 6).toFixed(1));
  label.setAttribute('y', (y0 + ey + 4).toFixed(1));
};

const SG_CORE_TINTS = ['sand', 'clay', 'chalk'];

// The marks: three short pieces of a drill core in a tray. A won mark is a piece of rock.
const SgCore = ({ marks = [], title }) => (
  <svg className="sg-core" viewBox="0 0 46 14" width="46" height="14" role="img" aria-label={title}>
    <path className="sg-core__tray" d="M0.75 7v5.75h44.5V7" />
    {SG_CORE_TINTS.map((tint, i) => <rect key={tint} className={`sg-core__piece${marks[i] ? ` is-${tint}` : ''}`} x={3 + i * 14} y="1.75" width="12" height="8.5" rx="2.5" />)}
  </svg>
);

// The same tray, large, with the pattern of each rock.
const SgCoreBig = ({ marks }) => (
  <svg className="sg-tray" viewBox="0 0 240 48" aria-hidden="true">
    <path className="sg-core__tray" d="M1 24v20h238V24" />
    {SG_CORE_TINTS.map((tint, i) => {
      const x = 8 + i * 76;
      return (
        <g key={tint} className={marks[i] ? 'sg-tray__won' : 'sg-tray__open'} style={{ animationDelay: `${0.25 + i * 0.4}s` }}>
          <rect className={`sg-core__piece${marks[i] ? ` is-${tint}` : ''}`} x={x} y="6" width="72" height="30" rx="9" />
          {marks[i] && <path className="sg-tray__grain" d={[
            `M${x + 9} 14h1M${x + 22} 26h1M${x + 30} 12h1M${x + 41} 21h1M${x + 52} 30h1M${x + 60} 16h1M${x + 15} 31h1M${x + 47} 11h1M${x + 66} 25h1`,
            `M${x + 8} 15h8M${x + 26} 24h8M${x + 44} 13h8M${x + 58} 28h8M${x + 14} 30h8M${x + 48} 22h8`,
            `M${x + 1} 16h70M${x + 1} 26h70M${x + 16} 7v9M${x + 44} 7v9M${x + 30} 16v10M${x + 58} 16v10M${x + 16} 26v9M${x + 44} 26v9`
          ][i]} />}
          <ellipse className="sg-tray__end" cx={x + 66} cy="21" rx="6" ry="15" />
        </g>
      );
    })}
  </svg>
);

const SgTabs = ({ siteId, best, onSite }) => {
  const list = useRef(null);
  useEffect(() => {
    const node = list.current;
    const tab = node && node.querySelector('[aria-current="true"]');
    if (tab) node.scrollLeft = tab.offsetLeft - (node.clientWidth - tab.offsetWidth) / 2;
  }, [siteId]);
  return (
    <nav className="sg-tabs" aria-label="Sites" ref={list}>
      {SG_SITES.map(site => {
        const marks = best[site.id] ? best[site.id].marks : [];
        return (
          <button key={site.id} type="button" className="sg-tab" aria-current={site.id === siteId ? 'true' : undefined} onClick={() => onSite(site.id)}>
            <span>{site.name}</span>
            <SgCore marks={marks} title={`${sgCount(marks)} of 3 marks`} />
          </button>
        );
      })}
    </nav>
  );
};

// lean: the guided game gives the advice, so the rules and the hook of the site do not show.
const SgTask = ({ ui, name, lean }) => {
  const [goal, rules] = ui.site ? sgTaskParts(ui.site.task) : [name, ''];
  return (
  <div className="sg-task">
    <h2>{sgHold(goal)}</h2>
    {rules && !lean && <p className="sg-rules">{sgHold(rules)}</p>}
    {ui.site && !lean && <p className="sg-hook">{ui.site.hook}</p>}
    {ui.site && (
      <div className="sg-progress">
        <div className="sg-progress__track" role="progressbar" aria-label="CO₂ stored" aria-valuemin="0" aria-valuemax={ui.site.target} data-sg="progress">
          <span className="sg-progress__fill" data-sg="bar" />
          <span className="sg-progress__over" data-sg="bar-over" />
          <span className="sg-progress__target" data-sg="target" />
        </div>
        <p className="sg-progress__text"><strong data-sg="stored" /> <span data-sg="above" /></p>
        {(ui.phase === 'plan' || ui.phase === 'inject') && <p className="sg-pace sg-pace--task" data-sg="pace" />}
      </div>
    )}
  </div>
  );
};

const SgGoals = ({ ui }) => ui.site && (
  <div className="sg-goals">
    <p className="sg-goals__head">You can win three marks.</p>
    <ul aria-label="Three marks">
      {sgGoals(ui.site).map((goal, i) => (
        <li key={goal} className={ui.marks[i] === false ? 'is-missed' : ''}>
          <span className={`sg-piece is-${SG_CORE_TINTS[i]}`} aria-hidden="true" />{sgHold(goal)}
          {ui.marks[i] === false && <span className="visually-hidden"> Not this time.</span>}
        </li>
      ))}
    </ul>
    <p className="sg-unit">Mt means million tonnes.</p>
  </div>
);

// mark: 'rate' or 'rock' when the guided game talks about this control of this well.
const SgWell = ({ game, ui, well, onRemove, mark }) => {
  const water = well.kind === 'water';
  const max = water ? ui.site.maxWater : ui.site.maxRate;
  const closed = well.closedUntil !== null;
  const live = ui.phase === 'plan' || ui.phase === 'inject';
  return (
    <li className={`sg-well${ui.selected === well.id ? ' is-chosen' : ''}`}>
      <button type="button" className="sg-letter" aria-pressed={ui.selected === well.id} onClick={() => game.select(well.id)} aria-label={`Choose well ${well.name}`}>{well.name}</button>
      <input type="range" className={`sg-range${mark === 'rate' ? ' sg-target' : ''}`} min="0" max={max} step="0.1" value={well.asked} disabled={!live || closed}
        data-focus={mark ? 'rate' : undefined}
        style={{ '--fill': `${max ? well.asked / max * 100 : 0}%` }}
        aria-label={water ? 'Salt water that the relief well takes out' : `Rate of well ${well.name}`}
        aria-valuetext={`${well.asked.toFixed(1)} million tonnes per year`}
        onChange={event => game.setRate(well.id, Number(event.target.value))}
        onFocus={() => game.select(well.id)} />
      <span className="sg-rate"><strong>{well.asked.toFixed(1)}</strong> Mt per year</span>
      {well.canMove && water ? (
        <span className="sg-water">Takes salt water out, so the pressure falls.</span>
      ) : well.canMove ? (
        // While the well can still move, its rock is the fact that helps. It has no pressure yet.
        <span className={`sg-rock${mark === 'rock' ? ' sg-target' : ''}`}>{sgRock(well.flow)}</span>
      ) : (
        <React.Fragment>
          <div className="sg-gauge" role="meter" aria-label={water ? `Fall of the pressure at relief well ${well.name}` : `Pressure of well ${well.name}`} aria-valuemin="0" aria-valuemax="115" data-sg={`gauge:w${well.id}`}><i /><b /></div>
          <span className={`sg-pct${closed ? ' is-closed' : ''}`} data-sg={`pct:w${well.id}`} />
        </React.Fragment>
      )}
      {well.canMove && <button type="button" className="sg-remove" onClick={sgOnce(() => onRemove(well.id))} aria-label={`Remove well ${well.name}`}>Remove</button>}
    </li>
  );
};

const SgControls = ({ game, ui, onDrill, onRemove }) => {
  const site = ui.site;
  if (!site) return null;
  const co2 = ui.wells.filter(w => w.kind === 'co2').length;
  const water = ui.wells.some(w => w.kind === 'water');
  const live = ui.phase === 'plan' || ui.phase === 'inject';
  const wells = [...ui.wells].sort((a, b) => (a.kind === 'water') - (b.kind === 'water') || a.name.localeCompare(b.name));
  const target = ui.guide ? ui.guide.target : null;
  const markOf = well => {
    if (!ui.guide || well.id !== ui.guide.well) return null;
    if (target === 'rate') return 'rate';
    return ui.guide.step === 2 && target === 'next' ? 'rock' : null;
  };
  return (
    <React.Fragment>
      {wells.length > 0 && (
        <ul className="sg-wells" aria-label="Wells">
          {wells.map(well => <SgWell key={well.id} game={game} ui={ui} well={well} onRemove={onRemove} mark={markOf(well)} />)}
        </ul>
      )}
      {/* In the guided game, step 2 says this. The page does not say it two times. */}
      {!ui.guide && ui.wells.some(w => w.kind === 'co2' && w.canMove) && <p className="sg-rock-note">In easy rock, a well raises the pressure less than in slow rock.</p>}
      {live && (
        <div className="sg-drill">
          {co2 < site.maxWells && (
            <button type="button" className={`sg-btn sg-btn--line${target === 'drill' ? ' sg-target' : ''}`} onClick={sgOnce(() => onDrill('co2'))} data-focus="drill">Drill a well</button>
          )}
          {site.relief && !water && (
            <button type="button" className="sg-btn sg-btn--line" onClick={sgOnce(() => onDrill('water'))}>Drill the relief well</button>
          )}
          <span>{`${co2} of ${sgPlural(site.maxWells, 'CO₂ well')} drilled`}</span>
        </div>
      )}
      {ui.phase === 'inject' && ui.closings > 0 && (
        <p className="sg-closings">{`Wells closed themselves ${SG_NUMBERS[ui.closings]} ${ui.closings === 1 ? 'time' : 'times'}. The ${SG_ORDER[ui.geometry.maxClosings]} time ends the game.`}</p>
      )}
      {site.faultLimits.map((limit, i) => (
        <div key={limit + i} className="sg-fault">
          <span className="sg-fault__name">
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M11 1L5 15M9.4 4.6l3 1.3M7.6 9l3 1.3" /></svg>
            Fault
          </span>
          <div className="sg-gauge" role="meter" aria-label="Pressure on the fault" aria-valuemin="0" aria-valuemax="115" data-sg={`gauge:f${i}`}><i /><b /></div>
          <span className="sg-pct" data-sg={`pct:f${i}`} />
        </div>
      ))}
      <p className="sg-nearest" data-sg="nearest" />
    </React.Fragment>
  );
};

// The run buttons in two rows. The first row holds Start in the plan and Stop in the injection, so
// that a second tap on Start meets a text or a Stop button that is not there yet, and not Pause.
const SgActions = ({ game, ui, onStart, onStop, onNow }) => {
  if (ui.status !== 'ready' || ui.phase === 'done' || ui.phase === 'failed') return null;
  const target = ui.guide ? ui.guide.target : null;
  const mark = key => (target === key ? ' sg-target' : '');
  const co2 = ui.wells.some(w => w.kind === 'co2');
  let top;
  let row = null;
  if (ui.preview) {
    top = <p className="sg-run__note">You look at an earlier year.</p>;
    row = (
      <React.Fragment>
        <button key="run" type="button" className="sg-btn sg-btn--main" onClick={sgOnce(game.playFromHere)} data-focus="run">Play from here</button>
        <button key="now" type="button" className={`sg-btn sg-btn--line${mark('now')}`} onClick={sgOnce(onNow)}>Back to now</button>
      </React.Fragment>
    );
  } else if (ui.phase === 'plan') {
    // A button that is off gives the reason when the player presses it.
    top = <button key="start" type="button" className={`sg-btn sg-btn--main${co2 ? '' : ' is-off'}${mark('start')}`} aria-disabled={co2 ? undefined : 'true'} onClick={sgOnce(onStart)} data-focus="start">Start injection</button>;
  } else {
    top = ui.canStop
      ? <button key="stop" type="button" className={`sg-btn sg-btn--main sg-btn--stop${mark('stop')}`} onClick={sgOnce(onStop)}>Stop and close the wells</button>
      : <p key="note" className="sg-run__note">{ui.phase === 'wait' ? 'The wells are closed.' : sgHold(`You can stop when ${ui.site.target} Mt are stored.`)}</p>;
    row = (
      <React.Fragment>
        <button key="run" type="button" className={`sg-btn ${ui.canStop ? 'sg-btn--line' : 'sg-btn--main'}${mark(ui.playing ? 'pause' : 'play')}`} onClick={sgOnce(game.toggle)} data-focus="run">{ui.playing ? 'Pause' : 'Play'}</button>
        <button key="fast" type="button" className="sg-btn sg-btn--line sg-btn--fast" aria-pressed={ui.speed === SG_FAST} onClick={sgOnce(() => game.setSpeed(ui.speed !== SG_FAST))}>3× faster</button>
      </React.Fragment>
    );
  }
  return (
    <div className="sg-run">
      <div className="sg-run__top">{top}</div>
      {row && <div className="sg-run__row">{row}</div>}
    </div>
  );
};

const SgLoss = ({ game, ui, onRule }) => {
  const { text, tip } = sgLossText(ui.loss.cause, ui.loss.time, ui.closedAt, ui.site, ui.loss.facts);
  const year = sgBackYear(ui.loss.time, ui.closedAt, ui.loss.cause, !!ui.guide);
  return (
    <div className="sg-loss">
      <h3 tabIndex={-1} data-focus="end">{sgHold(text)}</h3>
      <p>{tip}</p>
      <div className="sg-actions">
        <button type="button" className={`sg-btn sg-btn--main${ui.guide && ui.guide.target === 'back' ? ' sg-target' : ''}`} onClick={sgOnce(game.goBack)}>{year < 1 ? 'Go back to the plan' : 'Go back 3 years'}</button>
        {year >= 1 && <button type="button" className="sg-btn sg-btn--line" onClick={sgOnce(game.restart)}>Start again</button>}
      </div>
      <p className="sg-why"><button type="button" className="sg-link" onClick={() => onRule(sgLossRule(ui.loss.cause, ui.loss.facts))}>See the rule</button> This is what a model is for. A real site has no way back.</p>
    </div>
  );
};

const SgResult = ({ game, ui, onNext }) => {
  const { result, site } = ui;
  const count = sgCount(result.marks);
  const best = ui.best[ui.siteId];
  const verdicts = sgVerdicts(result, site);
  const total = SG_WHERE.reduce((sum, [key]) => sum + result.where[key], 0) || 1;
  const names = SG_WHERE.map(([key, name]) => [key, key === 'dome' && !site.scenario.domes ? 'Caught in high spots' : name]);
  return (
    <div className="sg-result">
      <h3 tabIndex={-1} data-focus="end">{['No mark this time.', 'One mark of three.', 'Two marks of three.', 'All three marks.'][count]}</h3>
      <SgCoreBig marks={result.marks} />
      <p className="sg-amount"><strong>{result.mt.toFixed(1)}</strong> Mt stored</p>
      <p className="sg-score">
        {sgHold(result.mt >= site.target ? `${sgAbove(result.mt, site)}.` : `The target was ${site.target} Mt.`)}
        {best ? sgHold(` Your best here: ${best.mt.toFixed(1)} Mt.`) : ''}
      </p>
      <ul className="sg-verdicts">
        {verdicts.map((line, i) => (
          <li key={line} className={result.marks[i] ? '' : 'is-missed'}>
            <span className={`sg-piece${result.marks[i] ? ` is-${SG_CORE_TINTS[i]}` : ''}`} aria-hidden="true" />{line}
          </li>
        ))}
      </ul>
      <h4>Where the CO₂ is now</h4>
      <div className="sg-where" aria-hidden="true">
        {names.map(([key]) => <span key={key} className={`sg-where--${key}`} style={{ flexGrow: Math.max(0, result.where[key]) / total }} />)}
      </div>
      <ul className="sg-where__list">
        {names.map(([key, name]) => <li key={key}><span className={`sg-where--${key}`} aria-hidden="true" />{name}<strong>{Math.max(0, result.where[key]).toFixed(1)} Mt</strong></li>)}
      </ul>
      <p className="sg-lesson">{ui.site.lesson}</p>
      <div className="sg-actions">
        <button type="button" className="sg-btn sg-btn--main" onClick={sgOnce(onNext)}>Next site</button>
        <button type="button" className="sg-btn sg-btn--line" onClick={sgOnce(game.restart)}>Try again</button>
      </div>
    </div>
  );
};

// The year line, drawn as the scale bar of a map: 5-year blocks, then the wait on its own scale.
const SgTimeline = ({ game, ui }) => {
  const site = ui.site;
  const years = site ? site.years : 0;
  const blocks = Array.from({ length: Math.ceil(years / 5) }, (_, i) => Math.min(5, years - i * 5) / years);
  const onKey = event => {
    const steps = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -5, PageUp: 5, Home: -1000, End: 1000 }[event.key];
    if (!steps) return;
    event.preventDefault();
    game.lookStep(steps);
  };
  return (
    <div className="sg-time">
      <p className="sg-time__now">
        <strong data-sg="year" />
        <span className="sg-time__stored"><span data-sg="stored" /> <span data-sg="above" /></span>
        {(ui.phase === 'plan' || ui.phase === 'inject') && <span className="sg-pace sg-pace--time" data-sg="pace" />}
      </p>
      <div className="sg-time__bar">
        <div className="sg-scale" aria-hidden="true">
          <div className="sg-scale__inject" style={{ width: `${SG_INJECT_END * 100}%` }}>
            {blocks.map((share, i) => <span key={i} style={{ width: `${share * 100}%` }} />)}
            <i data-sg="done" />
          </div>
          <div className="sg-scale__wait" style={{ left: `${SG_WAIT_START * 100}%` }}><i data-sg="done-wait" /></div>
          {ui.lineMarks.map((mark, i) => <b key={i} className={`sg-scale__mark sg-scale__mark--${mark.kind}`} style={{ left: `${mark.at * 100}%` }} />)}
        </div>
        <input type="range" className="sg-line" min="0" max="1000" step="1" defaultValue="0" data-sg="line" aria-label="Look at an earlier year"
          disabled={ui.status !== 'ready' || ui.years < 2} onChange={event => game.lookAt(event.target.value / 1000)} onKeyDown={onKey} />
      </div>
      <div className="sg-time__ticks" aria-hidden="true">
        {site && Array.from({ length: Math.floor(years / 5) + 1 }, (_, i) => i * 5).map(year => (
          <span key={year} style={{ left: `${year / years * SG_INJECT_END * 100}%` }}>{year}</span>
        ))}
        {site && <span className="sg-time__wait" style={{ left: `${SG_WAIT_START * 100}%` }}><b>then a wait of </b>{`${site.waitYears} years`}</span>}
      </div>
    </div>
  );
};

// guided: the guide gives the advice, so the line shows only warnings and news.
const SgMessage = ({ message, guided, onRule }) => {
  const quiet = guided && message.tone !== 'warn' && !message.key.startsWith('note:');
  // The loss panel has its own link to the rule.
  const rule = !quiet && !!onRule && message.key !== 'failed' && message.rule;
  return (
    <p className={`sg-message${message.tone ? ` is-${message.tone}` : ''}${quiet ? ' is-quiet' : ''}`}>
      {message.key === 'empty' && !quiet && <svg className="sg-message__tap" viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><circle cx="9" cy="9" r="7" /><circle className="sg-message__dot" cx="9" cy="9" r="2.6" /></svg>}
      {message.tone === 'warn' && <svg viewBox="0 0 16 14" width="16" height="14" aria-hidden="true"><path d="M8 1l7 12H1z" /><path className="sg-message__mark" d="M8 5.5v3.4M8 10.6v.6" /></svg>}
      <span aria-live="polite">{quiet ? '' : message.text}</span>
      {rule && <button type="button" className="sg-link" onClick={() => onRule(rule)}>See the rule</button>}
    </p>
  );
};

const SgPicture = ({ game, ui, hostRef, viewRef }) => {
  const down = useRef(null);
  const drag = useRef(null);
  const place = event => {
    const box = hostRef.current.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };
  // A tap drills at the true place of the pointer. A touch screen can give a tap near a well to
  // the well, so the page asks what is under that place, and not what the browser chose.
  const tap = {
    onPointerDown: event => {
      const under = document.elementFromPoint(event.clientX, event.clientY);
      down.current = { clientX: event.clientX, clientY: event.clientY, mouse: event.pointerType === 'mouse', part: !!(under && under.closest('[data-tag], button')) };
    },
    // The browser calls a click for a tap only, not for a scroll or a long press.
    onClick: event => {
      const start = down.current;
      down.current = null;
      if (event.detail !== 1 || !start || start.part || event.target.closest('.sg-camera') || !viewRef.current || ui.status !== 'ready') return;
      // A mouse that moved did not click on one place.
      if (start.mouse && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > SG_CLICK_SLOP) return;
      const at = viewRef.current.pick(...place(start));
      if (at) game.drill(at.x, at.y, 'co2');
    }
  };
  const grab = well => ({
    onPointerDown: event => {
      if (event.button !== 0 || !viewRef.current) return;
      game.select(well.id);
      const [x, y] = place(event);
      const foot = viewRef.current.project(well.x, well.y, 'top');
      drag.current = { id: well.id, pointer: event.pointerId, x, y, dx: foot.left - x, dy: foot.top - y, moved: false, free: well.canMove };
      event.target.setPointerCapture(event.pointerId);
    },
    onPointerMove: event => {
      const held = drag.current;
      if (!held || held.pointer !== event.pointerId) return;
      const [x, y] = place(event);
      if (!held.moved && Math.hypot(x - held.x, y - held.y) < SG_DRAG_SLOP) return;
      held.moved = true;
      // A well that cannot move now stays. The game says why, one time for each drag.
      if (ui.preview || !held.free) {
        if (!held.told) game.move(held.id);
        held.told = true;
        return;
      }
      const at = viewRef.current.pick(x + held.dx, y + held.dy);
      if (at) game.move(held.id, at.x, at.y);
    },
    onPointerUp: () => { drag.current = null; },
    onPointerCancel: () => { drag.current = null; }
  });
  const arrows = well => event => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
    if (step) {
      event.preventDefault();
      game.nudge(well.id, step[0], step[1], event.shiftKey);
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && well.canMove) {
      event.preventDefault();
      game.remove(well.id);
    }
  };
  // Read one time for each site: the live region gets new words only with a new geometry.
  const map = React.useMemo(() => (ui.geometry ? sgMapText(ui.geometry) : ''), [ui.geometry]);
  return (
    <div className="sg-picture" ref={hostRef} {...tap}>
      <p className="visually-hidden" aria-live="polite">{map}</p>
      {ui.status === 'ready' && ui.wells.map(well => (
        <div key={well.id} data-tag={well.id} className={`sg-tag${ui.selected === well.id ? ' is-chosen' : ''}${well.canMove ? ' is-movable' : ''}${ui.preview ? ' is-past' : ''}`} {...grab(well)}>
          <i className="sg-tag__rod" />
          <i className="sg-tag__foot" />
          <button type="button" className="sg-tag__head" onClick={() => game.select(well.id)} onKeyDown={arrows(well)} onFocus={() => game.select(well.id)}
            aria-label={`Well ${well.name}, ${sgPlaceText(ui.geometry, well.x, well.y)}.${well.canMove ? `${well.kind === 'co2' ? ` ${sgRock(well.perm)}.` : ''} Use the arrow keys to move it.${ui.geometry.dx < SG_NUDGE_M ? ' With Shift, it moves one square.' : ''}` : ''}`}>
            <span>{well.name}</span>
          </button>
        </div>
      ))}
      {ui.status === 'ready' && (
        <svg className="sg-compass" width="120" height="64" viewBox="0 0 120 64" aria-hidden="true">
          <g className="sg-compass__north"><path d="M14 40V16" /><path className="sg-compass__tip" d="M14 10l4 9h-8z" /><text x="14" y="7">N</text></g>
          <path className="sg-compass__scale" />
          <text className="sg-compass__km">2 km</text>
        </svg>
      )}
      {ui.status === 'ready' && viewRef.current && viewRef.current.kind === 'webgl' && (
        <button type="button" className="sg-camera" aria-pressed={ui.camera === 'above'} onClick={sgOnce(() => game.setCamera(ui.camera === 'above' ? 'block' : 'above'))}>From above</button>
      )}
      {ui.status !== 'ready' && ui.status !== 'error' && <p className="sg-wait">The site loads now.</p>}
      {ui.status === 'error' && (
        <div className="sg-wait">
          <p>The model stopped.</p>
          <button type="button" className="sg-btn sg-btn--main" onClick={game.retry}>Start the site again</button>
        </div>
      )}
    </div>
  );
};

// ---- the guided game and the first question

const SgAsk = ({ game, onGuide }) => (
  <div className="sg-ask">
    <h2>You run a CO₂ storage site.</h2>
    <p>Put the CO₂ deep under the sea floor and keep it there.</p>
    <div className="sg-actions">
      <button type="button" className="sg-btn sg-btn--main" onClick={sgOnce(onGuide)}>Show me how to play</button>
      <button type="button" className="sg-btn sg-btn--line" onClick={sgOnce(game.guideSkip)}>Play without help</button>
    </div>
  </div>
);

// One step of the guided game. A screen reader hears the step one time, when it changes.
// stored: this screen shows the stored CO₂ at no other place near the guide.
const SgGuide = ({ guide, message, stored, onNext, onBack, onEnd, onRule }) => {
  const news = message.tone === 'warn' || message.key.startsWith('note:');
  return (
    <section className={`sg-guide${news ? ' has-news' : ''}`} aria-label="Guide">
      <div className={`sg-guide__step${guide.next ? ' has-next' : ''}`}>
        <div aria-live="polite" aria-atomic="true">
          <p className="sg-guide__count">{guide.done ? 'The guide is done' : `Step ${guide.step} of ${SG_GUIDE_STEPS}`}</p>
          <h2 tabIndex={-1} data-focus="guide">{guide.title}</h2>
          <p className="sg-guide__text">{sgHold(guide.text)}</p>
          <p className="sg-guide__act">{sgHold(guide.act)}</p>
        </div>
        {guide.next && <button type="button" className={`sg-btn sg-btn--line sg-guide__next${guide.target === 'next' ? ' sg-target' : ''}`} onClick={sgOnce(onNext)}>Next</button>}
      </div>
      {stored && <p className="sg-guide__stored"><strong data-sg="stored" /> <span data-sg="above" /></p>}
      {/* On a small screen the news of the game takes the place of the text, so that it shows. */}
      {news && (
        <p className="sg-guide__news">
          <span aria-hidden="true">{message.text}</span>
          {message.rule && message.key !== 'failed' && <button type="button" className="sg-link" onClick={() => onRule(message.rule)}>See the rule</button>}
        </p>
      )}
      <p className="sg-guide__wrong" aria-live="polite">{guide.wrong}</p>
      <div className="sg-guide__tools">
        {guide.canBack && <button type="button" className="sg-link sg-guide__back" onClick={sgOnce(onBack)}>Back</button>}
        <button type="button" className="sg-link" onClick={onEnd}>{guide.done ? 'Close the guide' : 'Leave the guide'}</button>
      </div>
    </section>
  );
};

// ---- the drawings of "How to play": cuts through the rock, in the patterns of the key

// The roof of the storage rock in a cut, with a dome in the middle.
const sgRoof = x => 58 - 18 * Math.exp(-(((x - 80) / 34) ** 2));
const sgRoofLine = (from, to) => {
  const points = [];
  for (let x = from; x < to; x += 4) points.push(`${x} ${sgRoof(x).toFixed(1)}`);
  points.push(`${to} ${sgRoof(to).toFixed(1)}`);
  return points.join(' L');
};
// CO₂ below the roof, down to a flat contact at the height y, between x0 and x1.
const sgPool = (x0, x1, y) => {
  const points = [];
  for (let x = x0; x <= x1; x += 2) if (sgRoof(x) < y) points.push(x);
  if (!points.length) return '';
  return `M${points.map(x => `${x} ${sgRoof(x).toFixed(1)}`).join(' L')} L${points[points.length - 1]} ${y} L${points[0]} ${y}Z`;
};

// The patterns of the rocks, one time for the page.
const SgPatterns = () => (
  <svg width="0" height="0" aria-hidden="true" focusable="false" className="sg-patterns">
    <defs>
      <pattern id="sg-pat-chalk" width="14" height="8" patternUnits="userSpaceOnUse"><rect width="14" height="8" fill="#e4e8d5" /><path d="M0 4h14M3 0v4M10 4v4" stroke="rgba(42,41,71,.3)" strokeWidth=".6" fill="none" /></pattern>
      <pattern id="sg-pat-mud" width="12" height="7" patternUnits="userSpaceOnUse"><rect width="12" height="7" fill="#a98ba6" /><path d="M1 2h4M7 5.5h4" stroke="rgba(42,41,71,.45)" strokeWidth=".7" fill="none" /></pattern>
      <pattern id="sg-pat-sand" width="9" height="8" patternUnits="userSpaceOnUse"><rect width="9" height="8" fill="#e2bfc6" /><path d="M2 2h.1M6.5 6h.1" stroke="rgba(42,41,71,.5)" strokeWidth="1.3" strokeLinecap="round" /></pattern>
    </defs>
  </svg>
);

const SgCut = ({ label, children, className = '' }) => (
  <svg className={`sg-cut ${className}`} viewBox="0 0 160 96" role="img" aria-label={label}>
    <rect className="sg-cut__sea" width="160" height="12" />
    <rect y="12" width="160" height="16" fill="url(#sg-pat-chalk)" />
    <rect y="28" width="160" height="58" fill="url(#sg-pat-mud)" />
    <path d={`M${sgRoofLine(0, 160)} L160 86 L0 86Z`} fill="url(#sg-pat-sand)" />
    <rect className="sg-cut__deep" y="86" width="160" height="10" />
    <path className="sg-cut__line" d={`M0 12H160M0 28H160M0 86H160M${sgRoofLine(0, 160)}`} />
    {children}
  </svg>
);
const SgCutWell = ({ x, to, closed }) => (
  <g className="sg-cut__well">
    <path d={`M${x} 12V${to}`} />
    <ellipse cx={x} cy="11" rx="5" ry="3" />
    {closed && <path className="sg-cut__cap" d={`M${x - 5} 5l10 6M${x + 5} 5l-10 6`} />}
  </g>
);
const SgRings = ({ x, y, sizes }) => (
  <g className="sg-cut__pressure">{sizes.map(r => <ellipse key={r} cx={x} cy={y} rx={r} ry={r * 0.42} />)}</g>
);
const sgFaultLine = 'M104 14L126 94';

// The whole idea in one picture.
const SgJobDrawing = () => (
  <SgCut className="sg-cut--big" label="A cut through the rock. A well puts CO₂ into the storage rock. The CO₂ rises and collects below the seal, at the top of the dome.">
    <path className="sg-cut__co2" d={sgPool(48, 112, 51)} />
    <path className="sg-cut__co2" d="M30 72c2-6 12-8 16-5s2 9-5 9-12-1-11-4z" />
    <path className="sg-cut__arrow" d="M44 65C50 60 54 57 60 54M60 54l-6 0M60 54l-2.5 5" />
    <SgCutWell x={36} to={72} />
    <text x="4" y="9">sea floor</text>
    <text x="118" y="40" className="sg-cut__rockname is-seal">seal</text>
    <text x="98" y="78" className="sg-cut__rockname">storage rock</text>
    <text className="sg-cut__on" x="72" y="48">CO₂</text>
  </SgCut>
);

const sgStepDrawings = (geometry, site) => [
  <SgCut key="drill" label="A well goes down into the storage rock."><SgCutWell x={56} to={66} /><circle className="sg-cut__tap" cx="56" cy="11" r="9" /></SgCut>,
  <svg key="rate" className="sg-cut sg-cut--plain" viewBox="0 0 160 96" role="img" aria-label="The slider of a well sets its rate.">
    <path className="sg-cut__track" d="M16 52H144" />
    <path className="sg-cut__fill" d="M16 52H80" />
    <circle className="sg-cut__knob" cx="80" cy="52" r="9" />
    <text x="12" y="76">0</text>
    <text x="148" y="76" textAnchor="end">{`${site.maxRate} Mt per year`}</text>
  </svg>,
  <svg key="watch" className="sg-cut sg-cut--plain" viewBox="0 0 160 96" role="img" aria-label="The gauge of a well shows its pressure.">
    <rect className="sg-cut__gauge" x="16" y="42" width="128" height="16" />
    <rect className="sg-cut__level" x="16" y="42" width="74" height="16" />
    <path className="sg-cut__limit" d="M127 34v32" />
    <text x="127" y="28" textAnchor="middle">limit</text>
  </svg>,
  <SgCut key="wait" label="The wells are closed. The CO₂ stays below the seal.">
    <path className="sg-cut__co2" d={sgPool(46, 114, 52)} />
    <SgCutWell x={56} to={66} closed />
    {site.licence && <path className="sg-cut__licence" d="M144 12V96" />}
  </SgCut>
];

// One drawing for each way to lose.
const sgRuleDrawing = (id, site) => {
  if (id === 'fault-pressure') {
    return (
      <SgCut label="Pressure from a well reaches the fault, and the fault slips.">
        <SgRings x={50} y={68} sizes={[14, 30, 48, 66]} />
        <path className="sg-cut__fault" d={sgFaultLine} />
        <path className="sg-cut__arrow is-danger" d="M100 52l-5-18M95 34l-2 6M95 34l5 4M128 58l5 18M133 76l2-6M133 76l-5-4" />
        <SgCutWell x={50} to={68} />
      </SgCut>
    );
  }
  if (id === 'fault-co2') {
    return (
      <SgCut label="CO₂ spreads until it reaches the fault.">
        <path className="sg-cut__co2" d={sgPool(46, 116, 56)} />
        <path className="sg-cut__fault" d={sgFaultLine} />
        <circle className="sg-cut__hit" cx="114" cy="52" r="7" />
        <SgCutWell x={56} to={66} />
      </SgCut>
    );
  }
  if (id === 'old-well') {
    return (
      <SgCut label="CO₂ reaches an old well and leaks up.">
        <path className="sg-cut__co2" d={sgPool(46, 122, 58)} />
        <path className="sg-cut__old" d="M118 12V56" />
        <g className="sg-cut__cross"><circle cx="118" cy="12" r="5" /><path d="M115 9l6 6M121 9l-6 6" /></g>
        <path className="sg-cut__drops" d="M118 44v.1M118 34v.1M118 24v.1M118 4v.1" />
        <SgCutWell x={56} to={66} />
      </SgCut>
    );
  }
  if (id === 'licence') {
    return (
      <SgCut label="CO₂ goes past the dashed licence line.">
        <path className="sg-cut__co2" d={sgPool(56, 140, 61)} />
        <path className="sg-cut__licence" d="M126 12V96" />
        <circle className="sg-cut__hit" cx="130" cy="58" r="7" />
        <SgCutWell x={56} to={66} />
      </SgCut>
    );
  }
  if (id === 'closings') {
    return (
      <svg className="sg-cut sg-cut--plain" viewBox="0 0 160 96" role="img" aria-label="Wells close three times in one game.">
        <rect className="sg-cut__gauge" x="12" y="42" width="136" height="14" />
        <rect className="sg-cut__stored" x="12" y="42" width="98" height="14" />
        {[42, 76, 110].map((x, i) => (
          <React.Fragment key={x}>
            <circle className="sg-cut__hit" cx={x} cy="49" r="7" />
            <text x={x} y="80" textAnchor="middle">{i + 1}</text>
          </React.Fragment>
        ))}
      </svg>
    );
  }
  return (
    <svg className="sg-cut sg-cut--plain" viewBox="0 0 160 96" role="img" aria-label="The last year comes before the target is reached.">
      <rect className="sg-cut__gauge" x="12" y="42" width="136" height="14" />
      <rect className="sg-cut__stored" x="12" y="42" width="72" height="14" />
      <path className="sg-cut__limit" d="M118 32v34" />
      <text x="118" y="26" textAnchor="middle">{`${site.target} Mt`}</text>
      <text x="148" y="80" textAnchor="end">{`year ${site.years}`}</text>
    </svg>
  );
};

const SgClosedDrawing = () => (
  <SgCut label="The pressure at a well reaches the limit, and the well closes.">
    <SgRings x={60} y={68} sizes={[10, 18, 26]} />
    <SgCutWell x={60} to={68} closed />
  </SgCut>
);

const SgReliefDrawing = () => (
  <SgCut label="The relief well takes salt water up, far from the CO₂.">
    <path className="sg-cut__co2" d={sgPool(50, 110, 54)} />
    <SgCutWell x={70} to={64} />
    <SgCutWell x={134} to={76} />
    <path className="sg-cut__arrow" d="M147 36V16M147 16l-4 6M147 16l4 6" />
  </SgCut>
);

// The dangers of a site, in one list.
const sgDangers = site => {
  const list = [site.faultLimits.length && SG_HAZARD.fault, site.oldWells.length && SG_HAZARD['old-well'], site.licence && SG_HAZARD.licence].filter(Boolean);
  return list.length > 1 ? `${list.slice(0, -1).join(', ')} or ${list[list.length - 1]}` : list[0];
};

// The parts of a gauge.
const SgGaugeDrawing = ({ geometry }) => {
  const at = share => 12 + 256 * share / SG_GAUGE_MAX;
  const warn = geometry.warn.well;
  return (
    <svg className="sg-cut sg-cut--plain sg-cut--gauge" viewBox="0 0 280 78" role="img"
      aria-label={`A pressure gauge. The fill is the pressure now. It turns red at ${sgPercent(warn)} % of the limit. The black line is the limit.`}>
      <rect className="sg-cut__gauge" x="12" y="30" width="256" height="14" />
      <rect className="sg-cut__level" x="12" y="30" width={at(0.62) - 12} height="14" />
      <path className="sg-cut__warnmark" d={`M${at(warn)} 30v14`} />
      <path className="sg-cut__limit" d={`M${at(1)} 22v30`} />
      <text x="12" y="66">pressure now</text>
      <text x={at(warn)} y="18" textAnchor="end">{`red from ${sgPercent(warn)} %`}</text>
      <text x={at(1) + 4} y="66" textAnchor="middle">limit</text>
    </svg>
  );
};

// ---- "How to play"

// The legend of the block.
const SgKey = () => {
  const swatch = (name, drawing) => <svg className={`sg-swatch sg-swatch--${name}`} viewBox="0 0 34 20" width="34" height="20" aria-hidden="true">{drawing}</svg>;
  const rock = <rect x="0.5" y="0.5" width="33" height="19" />;
  const items = [
    ['co2', <path d="M3 13c0-6 7-10 15-9s14 5 13 9-7 4-14 4-14 1-14-4z" />, 'CO₂ that can still move'],
    ['trail', <React.Fragment><rect x="0.5" y="0.5" width="33" height="19" /><path d="M6 6h.1M14 9h.1M22 5h.1M28 11h.1M9 14h.1M18 15h.1M25 16h.1" /></React.Fragment>, 'CO₂ held in the pores behind it'],
    ['pressure', <path d="M2 15c6-9 16-12 30-8" />, `Pressure, one line for each ${SG_BAR_LINE} bar`],
    ['well', <React.Fragment><path d="M17 5v13" /><ellipse cx="17" cy="5" rx="5" ry="3" /></React.Fragment>, 'Well. A pulse runs down while CO₂ flows.'],
    ['fault', <path d="M22 2L12 18M19.5 6l5 2M16 11.5l5 2" />, 'Fault, a break in the rock'],
    ['licence', <path d="M2 10h30" />, 'Licence line. CO₂ must not cross it.'],
    ['oldwell', <React.Fragment><circle cx="17" cy="10" r="6" /><path d="M13 6l8 8M21 6l-8 8" /></React.Fragment>, 'Old well, a possible way out'],
    ['sandstone', <React.Fragment>{rock}<path d="M6 6h.1M15 11h.1M24 5h.1M28 14h.1M9 15h.1M19 16h.1" /></React.Fragment>, 'Sandstone, the storage rock'],
    ['mudstone', <React.Fragment>{rock}<path d="M4 6h6M18 9h6M9 14h6M24 15h6M25 4h5" /></React.Fragment>, 'Mudstone, the seal above it'],
    ['chalk', <React.Fragment>{rock}<path d="M1 7h32M1 13h32M10 1v6M24 1v6M17 7v6M10 13v6M24 13v6" /></React.Fragment>, 'Chalk'],
    ['salt', <React.Fragment>{rock}<path d="M7 4v5M4.5 6.5h5M20 11v5M17.5 13.5h5M26 4v5M23.5 6.5h5" /></React.Fragment>, 'Salt']
  ];
  return (
    <div className="sg-key">
      <ul>{items.map(([name, drawing, text]) => <li key={name}>{swatch(name, drawing)}<span>{text}</span></li>)}</ul>
      <p>A bar is a unit of pressure. The air around you has about 1 bar. Heights in the block are stretched, so that the domes show.</p>
    </div>
  );
};

// The rules of the site that is open. marked: the rule that the player asked for.
const SgHowTo = ({ known, marked, onBack, onGuide }) => {
  const back = <button type="button" className="sg-link sg-how__back" onClick={onBack}>Back to the game</button>;
  const head = (
    <div className="sg-how__head">
      <h2 id="sg-how" tabIndex={-1}>How to play</h2>
      {back}
    </div>
  );
  if (!known) return <div className="sg-how">{head}<p>The rules show when the site is loaded.</p></div>;
  const { site, geometry } = known;
  const pictures = sgStepDrawings(geometry, site);
  const steps = [
    ['Drill a well', `Tap the block where you want a well. This site takes up to ${sgPlural(site.maxWells, 'CO₂ well')}${site.relief ? ' and one relief well' : ''}.`],
    ['Set the rate', `Move the slider of a well, up to ${site.maxRate} Mt per year. Mt means million tonnes. You can change a rate at any time.`],
    ['Watch', `Press Start injection. The wells inject for ${site.years} years at most. Watch the gauges.`],
    ['Wait', `Stop when ${site.target} Mt are stored, or go on. Then the wells close. Watch ${site.waitYears} more years.`]
  ];
  const ruleClass = id => (marked === id ? 'is-marked' : undefined);
  const rules = sgRules(site, geometry);
  // What this site does not have, in one sentence.
  const absent = rules.filter(rule => !rule.has);
  const none = [
    absent.some(rule => rule.id === 'fault-pressure') && 'no fault',
    absent.some(rule => rule.id === 'old-well') && 'no old wells',
    absent.some(rule => rule.id === 'licence') && 'no licence line'
  ].filter(Boolean);
  const without = none.length ? `This site has ${none.length > 1 ? `${none.slice(0, -1).join(', ')} and ` : ''}${none[none.length - 1]}.` : '';
  return (
    <div className="sg-how">
      <SgPatterns />
      {head}
      <div className="sg-how__job">
        <div>
          <h3>Your job</h3>
          <p>You run a CO₂ storage site. Put the CO₂ deep under the sea floor and keep it there.</p>
          <p>{sgHold(`On this site, store ${site.target} Mt in ${site.years} years.`)}</p>
          <p>CO₂ is lighter than salt water. It rises, spreads below the seal and follows the shape of the rock.</p>
        </div>
        <SgJobDrawing />
      </div>
      <h3>One game in four steps</h3>
      <ol className="sg-steps">
        {steps.map(([title, text], i) => (
          <li key={title}>
            {pictures[i]}
            <h4><span aria-hidden="true">{i + 1}. </span>{title}</h4>
            <p>{sgHold(text)}</p>
          </li>
        ))}
      </ol>
      <p className="sg-how__guide">
        <button type="button" className="sg-btn sg-btn--line" onClick={sgOnce(onGuide)}>Play the guided game</button>
        <span>It starts on The dome. A game in progress ends.</span>
      </p>
      <h3>Read the picture</h3>
      <SgKey />
      <h3>What ends the game</h3>
      <p>{`The game checks these rules all the time, also during the wait. ${without}`.trim()}</p>
      <ul className="sg-rulelist">
        {rules.filter(rule => rule.has).map(rule => (
          <li key={rule.id} id={`sg-rule-${rule.id}`} tabIndex={-1} className={ruleClass(rule.id)}>
            {sgRuleDrawing(rule.id, site)}
            <div>
              <h4>{rule.title}</h4>
              <p>{sgHold(rule.rule)}</p>
              {rule.avoid && <p className="sg-avoid">{sgHold(rule.avoid)}</p>}
              {marked === rule.id && back}
            </div>
          </li>
        ))}
      </ul>
      <ul className="sg-rulelist">
        <li id="sg-rule-well" tabIndex={-1} className={ruleClass('well')}>
          <SgClosedDrawing />
          <div>
            <h3>What closes a well</h3>
            {sgWellRule(site, geometry).map(line => <p key={line}>{sgHold(line)}</p>)}
            {marked === 'well' && back}
          </div>
        </li>
        {site.relief && (
          <li id="sg-rule-relief" tabIndex={-1} className={ruleClass('relief')}>
            <SgReliefDrawing />
            <div>
              <h3>What the relief well does</h3>
              {SG_RELIEF_RULE.map(line => <p key={line}>{line}</p>)}
              {marked === 'relief' && back}
            </div>
          </li>
        )}
      </ul>
      <h3>The three marks</h3>
      <ul className="sg-marklist">
        {sgGoals(site).map((goal, i) => <li key={goal}><span className={`sg-piece is-${SG_CORE_TINTS[i]}`} aria-hidden="true" />{sgHold(goal)}</li>)}
      </ul>
      <p>You get the marks at the end of the wait. The third mark counts only with the first one.</p>
      <h3>The gauges</h3>
      <SgGaugeDrawing geometry={geometry} />
      {site.faultLimits.length > 0 && <p>{sgHold(`The fault has its own gauge. It turns red at ${sgPercent(geometry.warn.fault)} %, earlier than a well.`)}</p>}
      {none.length < 3 && <p>{sgHold(`The game also warns you when CO₂ is closer than ${geometry.warn.near} m to ${sgDangers(site)}.`)}</p>}
      <h3>Good habits</h3>
      <ul className="sg-habits">
        <li>Wells that stand far apart share less pressure.</li>
        <li>Lower a rate before its gauge reaches the limit line.</li>
        <li>Some slow wells can store more than one fast well.</li>
        {site.faultLimits.length > 0 && <li>Pressure reaches a fault long before the CO₂ does.</li>}
        {site.licence && <li>CO₂ spreads for centuries, so keep the wells well inside the dashed line.</li>}
        {site.relief && <li>Put the relief well far from the CO₂ wells.</li>}
      </ul>
      <h3>Controls</h3>
      <dl className="sg-controls">
        <dt>Mouse or finger</dt>
        <dd>Tap or click the block to drill. Drag a well to move it. A well can move only before it injects. A well that you drill during the injection starts with a rate of 0.</dd>
        <dt>Space</dt>
        <dd>{sgHold(`Wells stand at least ${geometry.space.well} m apart${site.faultLimits.length || site.oldWells.length ? `, and ${geometry.space.hazard} m from ${site.faultLimits.length ? 'the fault' : 'an old well'}` : ''}.`)}</dd>
        <dt>Keyboard</dt>
        <dd>{sgHold(`Tab goes to each control. The arrow keys move the chosen well by ${SG_NUDGE_M} m${geometry.dx < SG_NUDGE_M ? `, and with Shift by one square of ${geometry.dx} m` : ''}. Delete removes a well. Space plays and pauses.`)}</dd>
        <dt>Year line</dt>
        <dd>Move it to look at an earlier year. Press Play from here to change the game from that year.</dd>
        <dt>From above</dt>
        <dd>This button shows the block as a flat map.</dd>
      </dl>
      <h3>A hint for each site</h3>
      <div className="sg-hints">
        {SG_SITES.map(entry => (
          <details key={entry.id}>
            <summary>{entry.name}</summary>
            <p>{SG_HINTS[entry.id]}</p>
          </details>
        ))}
      </div>
      <p>{back}</p>
    </div>
  );
};

const SgAbout = ({ geometry }) => (
  <div className="sg-about">
    <h2>What is real, and what is simple</h2>
    <h3>The physics</h3>
    <ul>
      <li>The game solves the same vertical equilibrium (VE) equations as the VE simulator on this site, live in your browser. It uses smaller squares and its own fast solver.</li>
      <li>Each well raises the pressure in the whole rock, and the wells add up.</li>
      <li>A part of the CO₂ stays in the pores behind it, and a part dissolves in the salt water.</li>
    </ul>
    <h3>The simple parts</h3>
    <ul>
      <li>The sites are made up. They are not real places.</li>
      <li>Permeability is the measure of how easily fluid moves in rock. The permeability of the rock changes from place to place. The field is made up.</li>
      <li>The density and the thickness (viscosity) of the CO₂ do not change with pressure or temperature.</li>
      <li>The limit of a well is 90 % of a typical fracture pressure, after the <a href="https://www.ecfr.gov/current/title-40/chapter-I/subchapter-D/part-146/subpart-H/section-146.88">US rule for CO₂ wells (40 CFR 146.88)</a>. The depth alone sets it.</li>
      <li>{geometry && geometry.closed ? 'The edges of this block are closed, so no fluid leaves it.' : 'The pressure stays fixed at the open edges of the block. Thus the pressure is lower than in a very large rock, often about half.'}</li>
      <li>We chose the limit of each fault. A real fault needs its own study. Many faults hold CO₂ for a very long time, but in this game a fault must stay dry.</li>
      <li>Wells open and close at once. The game has no costs, ships, pipes or surveys.</li>
      <li>{geometry ? `The model uses squares of ${geometry.dx} m.` : 'The model uses squares.'} The layers above the storage rock are a drawing.</li>
      <li>A real site has no way back in time. That is why people use models first.</li>
    </ul>
    <p>Use it to learn about the problem, not to design a site.</p>
    <p className="sg-about__links"><a href="./simulator.html">Open the VE simulator</a><a href="./simulator.html#method">Read the method of the VE model</a></p>
  </div>
);

// Very faint contour lines behind the lower part of the sheet. The field repeats after one tile,
// so the lines of one tile go on in the next one.
const sgContourPath = (size, cells) => {
  // The height at each corner, one time. Each corner belongs to four cells and to all levels.
  const wide = cells + 1;
  const heights = new Float64Array(wide * wide);
  for (let j = 0; j < wide; j++) {
    for (let i = 0; i < wide; i++) {
      const a = 2 * Math.PI * i / cells;
      const b = 2 * Math.PI * j / cells;
      heights[j * wide + i] = Math.sin(a + 1.3 * Math.sin(b)) + 0.7 * Math.cos(2 * b + Math.sin(2 * a + 1)) + 0.35 * Math.sin(3 * a - 2 * b + 0.5);
    }
  }
  const step = size / cells;
  const east = [0, 1, 1, 0];
  const north = [0, 0, 1, 1];
  const parts = [];
  for (let level = -1.45; level < 1.6; level += 0.34) {
    for (let j = 0; j < cells; j++) {
      for (let i = 0; i < cells; i++) {
        let crossings = 0;
        for (let k = 0; k < 4; k++) {
          const n = (k + 1) % 4;
          const v0 = heights[(j + north[k]) * wide + i + east[k]] - level;
          const v1 = heights[(j + north[n]) * wide + i + east[n]] - level;
          if (v0 > 0 === v1 > 0) continue;
          const t = v0 / (v0 - v1);
          const x = (i + east[k] + t * (east[n] - east[k])) * step;
          const y = (j + north[k] + t * (north[n] - north[k])) * step;
          parts.push(`${crossings++ % 2 ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`);
        }
      }
    }
  }
  return parts.join('');
};

const SgContours = () => {
  const lines = React.useMemo(() => sgContourPath(720, 48), []);
  return (
    <svg className="sg-contours" width="100%" height="100%" aria-hidden="true" focusable="false">
      <defs><pattern id="sg-contour-tile" width="720" height="720" patternUnits="userSpaceOnUse"><path d={lines} /></pattern></defs>
      <rect width="100%" height="100%" fill="url(#sg-contour-tile)" />
    </svg>
  );
};

// The texts below the game change only with the site and with the marked rule. Without this, each
// new number of a running game makes them again. Their actions read only references.
const SgHowToOnce = React.memo(SgHowTo, (a, b) => a.known === b.known && a.marked === b.marked);
const SgAboutOnce = React.memo(SgAbout);
const SgContoursOnce = React.memo(SgContours);

const SgPlay = () => {
  const gameRef = useRef(null);
  if (!gameRef.current) gameRef.current = sgMakeGame(sgBrowserEnv());
  const game = gameRef.current;
  const [ui, setUi] = useState(() => ({ ...game.state(), siteId: sgSiteFromUrl() }));
  const [wide, setWide] = useState(() => window.matchMedia(SG_WIDE).matches);
  const [short, setShort] = useState(() => window.matchMedia(SG_SHORT).matches);
  // The place that a link asked for, and the rule that it marks.
  const [going, setGoing] = useState(null);
  const [marked, setMarked] = useState(null);
  const [, setTouched] = useState(0);
  const rootRef = useRef(null);
  const hostRef = useRef(null);
  const playRef = useRef(null);
  const viewRef = useRef(null);
  const uiRef = useRef(ui);
  const focusRef = useRef(null);
  const returnRef = useRef(null);
  const knownRef = useRef(null);
  const nodesRef = useRef(new Map());
  uiRef.current = ui;
  // "How to play" keeps the numbers of the last site while the next one loads.
  if (ui.site && (!knownRef.current || knownRef.current.geometry !== ui.geometry)) knownRef.current = { site: ui.site, geometry: ui.geometry };

  const nodes = key => {
    if (!nodesRef.current.has(key)) nodesRef.current.set(key, rootRef.current.querySelectorAll(`[data-sg="${key}"]`));
    return nodesRef.current.get(key);
  };

  const placeOverlay = () => {
    const root = rootRef.current;
    if (!root) return;
    sgPlaceTags(root, viewRef.current, uiRef.current.wells);
    sgPlaceCompass(root, viewRef.current, uiRef.current.geometry);
  };

  useEffect(() => {
    game.connect(setUi, (values, site, warn) => { if (rootRef.current) sgPaint(nodes, values, site, warn); });
    const media = window.matchMedia(SG_WIDE);
    const low = window.matchMedia(SG_SHORT);
    const onMedia = () => {
      setWide(media.matches);
      setShort(low.matches);
    };
    media.addEventListener('change', onMedia);
    low.addEventListener('change', onMedia);

    // The height of the fixed block, for the scroll margin of the controls below it.
    const stage = rootRef.current.querySelector('.sg-stage');
    const tall = new ResizeObserver(() => rootRef.current.style.setProperty('--sg-stage', `${stage.offsetHeight || 0}px`));
    tall.observe(stage);

    const host = hostRef.current;
    let canvas = null;
    const size = () => {
      if (!viewRef.current || !host.clientWidth) return;
      viewRef.current.resize(host.clientWidth, host.clientHeight, window.devicePixelRatio || 1);
      placeOverlay();
    };
    const makeView = force2d => {
      canvas = document.createElement('canvas');
      canvas.className = 'sg-canvas';
      canvas.setAttribute('aria-hidden', 'true');
      host.prepend(canvas);
      const view = StorageGameView.create(canvas, {
        lite: siteLite, force2d, reduced: siteReducedMotion(),
        onLost: () => {
          view.destroy();
          canvas.remove();
          makeView(true);
        }
      });
      viewRef.current = view;
      size();
      game.setView(view);
      size();
    };
    makeView(false);
    const sizes = new ResizeObserver(size);
    sizes.observe(host);
    game.begin(sgSiteFromUrl());
    const seen = new IntersectionObserver(entries => game.suspend('view', !entries[entries.length - 1].isIntersecting));
    // The whole game area. The stage has no box of its own on the wide page.
    seen.observe(playRef.current);
    const onVisible = () => game.suspend('tab', document.hidden);
    document.addEventListener('visibilitychange', onVisible);
    onVisible();

    // Space plays and pauses when no control has the focus and the player is at the game.
    const onKey = event => {
      if (event.key !== ' ' || event.repeat || event.defaultPrevented) return;
      const active = document.activeElement;
      if (active && active !== document.body && active.closest('button, a, input, select, textarea, summary, .sg-more')) return;
      const phase = uiRef.current.phase;
      if (phase !== 'inject' && phase !== 'wait') return;
      event.preventDefault();
      game.toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      media.removeEventListener('change', onMedia);
      low.removeEventListener('change', onMedia);
      seen.disconnect();
      tall.disconnect();
      sizes.disconnect();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('keydown', onKey);
      if (viewRef.current) viewRef.current.destroy();
      if (canvas) canvas.remove();
      game.destroy();
    };
  }, []);

  // After each render: put the fast numbers into the new elements and move the labels of the wells.
  React.useLayoutEffect(() => {
    nodesRef.current.clear();
    game.repaint();
    placeOverlay();
    const want = focusRef.current;
    if (!want) return;
    // A focus that follows a pressed button waits until that button goes away.
    const active = document.activeElement;
    if (want.from && active === want.from && want.from.isConnected) return;
    const target = rootRef.current.querySelector(want.selector);
    if (want.from && active && active !== document.body) focusRef.current = null; // The player moved on.
    else if (target) {
      focusRef.current = null;
      target.focus({ preventScroll: true });
    }
  });

  // The labels follow the camera while it turns: until two screen frames show the same places.
  useEffect(() => {
    let frame = 0;
    let before = '';
    let still = 0;
    const follow = () => {
      placeOverlay();
      const view = viewRef.current;
      const g = uiRef.current.geometry;
      const at = view && g ? JSON.stringify([view.project(0, 0, 'roof'), view.project(g.lx, g.ly, 'roof')]) : '';
      still = at === before ? still + 1 : 0;
      before = at;
      if (still < 2) frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(frame);
  }, [ui.camera]);

  // A loss or a result takes the focus, so that a keyboard and a screen reader find it.
  const end = ui.loss ? 'loss' : ui.result ? 'result' : '';
  useEffect(() => {
    if (!end) return;
    const node = rootRef.current.querySelector('[data-focus="end"]');
    if (node) node.focus({ preventScroll: true });
  }, [end]);
  // After a rewind from an end panel, the focus goes to the Play button.
  const hadEnd = useRef('');
  useEffect(() => {
    if (hadEnd.current && !end && (!document.activeElement || document.activeElement === document.body)) {
      const node = rootRef.current.querySelector('.sg-run button');
      if (node) node.focus({ preventScroll: true });
    }
    hadEnd.current = end;
  }, [end, ui.phase]);

  // A small screen: narrow, or low like a phone on its side.
  const compact = !wide || short;
  // On a small screen, a new step of the guide and the control that it talks about are both in view.
  const step = ui.guide ? `${ui.guide.step}:${ui.guide.target}` : '';
  useEffect(() => {
    if (!step || !compact) return;
    const stage = rootRef.current.querySelector('.sg-stage');
    const below = [...rootRef.current.querySelectorAll('.sg-side .sg-target')];
    if (below.some(node => node.getBoundingClientRect().bottom > window.innerHeight || node.getBoundingClientRect().top < stage.getBoundingClientRect().bottom)) {
      playRef.current.scrollIntoView({ block: 'start' });
    }
  }, [step, compact]);

  // "How to play" and "See the rule" move to their place.
  useEffect(() => {
    const node = going && document.getElementById(going.id);
    if (!node) return;
    node.scrollIntoView({ block: 'start' });
    node.focus({ preventScroll: true });
  }, [going]);

  const { name } = SG_SITES.find(site => site.id === ui.siteId);
  const address = id => window.history.replaceState(window.history.state, '', `${window.location.pathname}?site=${id}${window.location.hash}`);
  const openSite = id => {
    // The tab of the site in play must not erase the run.
    if (id === ui.siteId && ui.status !== 'error') return;
    address(id);
    setMarked(null);
    game.open(id);
  };
  // Give the focus to a control that a later render makes. focusAfter: when the pressed button
  // goes away. focusNext: as soon as the control is there.
  const focusAfter = selector => { focusRef.current = { selector, from: document.activeElement }; };
  const focusNext = selector => { focusRef.current = { selector, from: null }; };
  const next = () => {
    focusAfter('[data-focus="drill"]');
    openSite(SG_SITES[(SG_SITES.findIndex(site => site.id === ui.siteId) + 1) % SG_SITES.length].id);
  };
  const onDrill = kind => game.drillFree(kind, id => {
    focusNext(`[data-tag="${id}"] button`);
    setTouched(count => count + 1);
  });
  const onRemove = id => {
    focusAfter('[data-focus="drill"]');
    game.remove(id);
  };
  const onStart = () => {
    focusAfter('[data-focus="run"]');
    game.start();
  };
  const onStop = () => {
    focusAfter('[data-focus="run"]');
    game.stop();
  };
  const onNow = () => {
    focusNext('[data-focus="run"]');
    game.lookLatest();
  };

  const showPlace = (id, rule = null) => {
    game.pause();
    returnRef.current = document.activeElement;
    setMarked(rule);
    setGoing({ id });
  };
  const onRule = cause => showPlace(`sg-rule-${cause}`, cause);
  const backToGame = () => {
    setMarked(null);
    const from = returnRef.current;
    const target = from && from !== document.body && from.isConnected && rootRef.current.contains(from) ? from : rootRef.current.querySelector('[data-focus="how"]');
    window.scrollTo(0, 0);
    target.focus();
  };
  const startGuide = () => {
    address('dome');
    setMarked(null);
    window.scrollTo(0, 0);
    focusNext('[data-focus="guide"]');
    game.guideStart();
  };
  const onGuideNext = () => {
    if (!ui.guide.review) focusNext('[data-focus="rate"]');
    game.guideNext();
  };
  const onGuideBack = () => {
    // The Back button goes away at the first step.
    if (ui.guide.step <= 2) focusNext('.sg-guide__next');
    game.guideBack();
  };
  const onGuideEnd = () => {
    focusNext('[data-focus="how"]');
    game.guideEnd();
  };

  const guided = !!ui.guide;
  const guide = guided && <SgGuide guide={ui.guide} message={ui.message} stored={wide && short && ui.guide.step === 6} onNext={onGuideNext} onBack={onGuideBack} onEnd={onGuideEnd} onRule={onRule} />;
  const ask = ui.ask && <SgAsk game={game} onGuide={startGuide} />;
  const task = ask || <SgTask ui={ui} name={name} lean={guided} />;
  const loss = ui.loss && <SgLoss game={game} ui={ui} onRule={onRule} />;
  const result = ui.result && <SgResult game={game} ui={ui} onNext={next} />;
  const controls = !loss && !result && <SgControls game={game} ui={ui} onDrill={onDrill} onRemove={onRemove} />;
  const actions = !loss && !result && <SgActions game={game} ui={ui} onStart={onStart} onStop={onStop} onNow={onNow} />;

  return (
    <React.Fragment>
      <div className={`sg-game${end ? ' is-over' : ''}${guided ? ' is-guided' : ''}${wide ? '' : ' is-narrow'}${compact ? ' is-compact' : ''} is-${ui.phase}`} ref={rootRef}>
        <div className="sg-top">
          <div className="sg-title">
            <h1>Run the storage site</h1>
            <button type="button" className="sg-how-button" onClick={() => showPlace('sg-how')} data-focus="how">How to play</button>
          </div>
          <SgTabs siteId={ui.siteId} best={ui.best} onSite={openSite} />
        </div>
        {/* On a narrow screen the guide stands in the fixed block, so the task goes away then. */}
        {!wide && !result && !guided && task}
        <div className="sg-play" ref={playRef}>
          <div className="sg-stage">
            <SgPicture game={game} ui={ui} hostRef={hostRef} viewRef={viewRef} />
            <SgTimeline game={game} ui={ui} />
            {!wide && guide}
            {/* On a small screen the guide shows the link to the rule, and this line is not in view. */}
            <SgMessage message={ui.message} guided={guided} onRule={guided && compact ? null : onRule} />
            {!wide && (loss || actions)}
          </div>
          <div className="sg-side">
            {wide && (guide || ask)}
            {wide && short && (loss || actions)}
            {wide && !loss && !result && !ask && !(guided && short) && task}
            {wide && !short && loss}
            {result}
            {controls}
            {wide && !short && actions}
            {!result && !loss && !guided && <SgGoals ui={ui} />}
          </div>
        </div>
      </div>
      <section className="sg-more" aria-label="About the game">
        <SgContoursOnce />
        <SgHowToOnce known={knownRef.current} marked={marked} onBack={backToGame} onGuide={startGuide} />
        <SgAboutOnce geometry={knownRef.current && knownRef.current.geometry} />
      </section>
    </React.Fragment>
  );
};

const StorageGamePage = () => (
  <div className="sg">
    <SgPlay />
  </div>
);
