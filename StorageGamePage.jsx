// StorageGamePage.jsx — the page of the game "Run the storage site" (storage-game.html).
// The design and the contracts: docs/superpowers/specs/2026-12-31-storage-game-design.md.
// The rules and the model run in storage-game-worker.js. storage-game-view.js draws the block.
// Every top-level name starts with sg, Sg or SG_, because all bundles share one global scope.

const { useState, useEffect, useRef } = React;

// ---- pure helpers (tests/storage-game-page.test.js evaluates from here to "end of the game")
const SG_STORE = 'storage-game-v1';
const SG_WORKER = './storage-game-worker.js?v=1';
const SG_MONTHS_PER_SECOND = 12;
const SG_WAIT_STEPS_PER_SECOND = 7.5;
// The least time between two draws of the picture, and between two writes of the numbers, in ms.
const SG_DRAW_GAP = 15;
const SG_DRAW_GAP_LIGHT = 31;
const SG_PAINT_GAP = 65;
const SG_FAST = 3;
// A gauge is in the warning colour from 85 % of its limit.
const SG_WARN = 0.85;
const SG_WARN_OFF = 0.83;
const SG_GAUGE_MAX = 1.15;
// The year line: the injection years take the first part, the wait has its own scale after a gap.
const SG_INJECT_END = 0.72;
const SG_WAIT_START = 0.76;

// The order of the tabs and their names. All other texts and numbers of a site come from the engine (geometry.site).
const SG_SITES = [
  { id: 'dome', name: 'The dome' },
  { id: 'tight', name: 'Tight rock' },
  { id: 'fault', name: 'The fault' },
  { id: 'slope', name: 'The slope' },
  { id: 'box', name: 'The closed box' }
];
const SG_HAZARD = { fault: 'the fault', 'old-well': 'an old well', licence: 'the licence line' };
const SG_WHERE = [['dome', 'Under the dome'], ['pores', 'Held in the pores'], ['dissolved', 'Dissolved in the water'], ['moving', 'Still moves']];
const SG_NUMBERS = ['no', 'one', 'two', 'three', 'four'];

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
const sgHold = text => text.replace(/(\d) (?=Mt\b|years?\b|wells?\b|relief\b|%|km\b)/g, '$1\u00a0');

const sgGoals = site => [`Store ${site.target} Mt and keep the site safe.`, 'No well closes itself.', site.extra.text];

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
  if (c.status !== 'ready') return say('load', 'Loading the site.');
  if (c.preview) return say('preview', 'This is what a model is for. A real site has no way back.');
  if (c.phase === 'failed') return say('failed', c.cause === 'time' ? 'The site is lost. Go back and try again.' : 'The site is lost. The block shows where it happened.', 'warn');
  if (c.phase === 'done') return say('done', 'The wait is over. See how you did.');
  if (c.note) return c.note;
  if (c.faultWarn !== null && c.faultWarn !== undefined) return say('fault', `The fault is at ${c.faultWarn} % of its limit. Lower the rates near it.`, 'warn');
  if (c.wellWarn) return say(`well:${c.wellWarn.name}`, `Well ${c.wellWarn.name} is at ${c.wellWarn.pct} % of its limit. Lower its rate.`, 'warn');
  if ((c.phase === 'inject' || c.phase === 'wait') && c.nearest && c.nearest.distance < 750) {
    const at = `CO₂ is ${sgKm(c.nearest.distance)} from ${SG_HAZARD[c.nearest.kind]}.`;
    return say(`near:${c.nearest.kind}`, c.phase === 'inject' ? `${at} Slow down the wells near it.` : at, 'warn');
  }
  if (c.phase === 'plan') {
    if (c.co2Wells) return say('plan', 'Drag a well to move it. Then start the injection.');
    return say('empty', c.anyWells ? 'Now drill a CO₂ well. Tap the block.' : 'Tap the block to drill your first well.');
  }
  if (c.phase === 'wait') return say('wait', c.playing ? 'The wells are closed. The CO₂ still moves. Now you can only watch.' : 'Paused. Press Play to go on.');
  if (c.reached) return say('reached', 'You reached the target. Stop now, or go on for a higher score at a higher risk.');
  if (c.allClosed) return say('closed', 'All wells are closed. Wait until one can open again.');
  if (!c.flowing) return say('still', 'No CO₂ flows. Raise the rate of a well.');
  if (!c.playing) return say('paused', 'Paused. Change the rates, then press Play.');
  return say('inject', 'Change the rates at any time. Watch the pressure.');
};

// One sentence with the cause of a loss, and one with what to try.
const sgLossText = (cause, time, closedAt, site) => {
  const after = closedAt !== null && time > closedAt + 1e-6 ? Math.max(1, Math.round(time - closedAt)) : null;
  // The same count of full years as the year line.
  const full = Math.floor(time + 1e-6);
  const when = after !== null ? `${sgPlural(after, 'year')} after the wells closed` : full < 1 ? 'in the first year' : `after ${sgPlural(full, 'year')}`;
  const [text, tip] = {
    'fault-pressure': [`The pressure on the fault reached its limit ${when}, and the fault slipped.`, 'Inject more slowly, or drill farther from the fault.'],
    'fault-co2': [`CO₂ reached the fault ${when}.`, 'Drill farther from the fault, or stop sooner.'],
    'old-well': [`CO₂ reached an old well ${when}, where it can leak.`, 'Drill farther down the slope, or inject less.'],
    licence: [`CO₂ crossed the licence line ${when}.`, 'Drill farther from the line, or inject less near it.'],
    time: [`The ${site.years} years ended before you stored ${site.target} Mt.`, 'Raise the rates, or drill one more well.']
  }[cause];
  return { text, tip };
};

// Three years before the loss. A loss in the wait goes back to three years before the wells closed.
const sgBackYear = (time, closedAt) => Math.max(0, Math.floor((closedAt !== null && time > closedAt + 1e-6 ? closedAt : time) - 3 + 1e-6));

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

// Where a well is, in words. It names the site in the label of a well.
const sgPlaceText = (g, x, y) => {
  const near = sgNearestHazard(g, x, y);
  const base = `${(x / 1000).toFixed(1)} km east and ${(y / 1000).toFixed(1)} km north of the corner`;
  return near ? `${base}, ${sgKm(near.distance)} from ${SG_HAZARD[near.kind]}` : base;
};

// Places for a well without a tap, best first. A CO₂ well goes near the middle and away from danger.
// A water well goes far from the CO₂ wells and deep, so that the CO₂ does not reach it soon.
const sgFreePlaces = (g, wells, kind) => {
  const [left, bottom, right, top] = g.licence || [0, 0, g.lx, g.ly];
  const depth = (x, y) => g.top.values[Math.round(y / g.ly * (g.top.ny - 1)) * g.top.nx + Math.round(x / g.lx * (g.top.nx - 1))];
  const places = [];
  for (let x = left + 1125; x < right - 1000; x += 750) {
    for (let y = bottom + 1125; y < top - 1000; y += 750) {
      const spot = sgSnap(g, x, y);
      const hazard = sgNearestHazard(g, spot.x, spot.y);
      const clear = hazard ? hazard.distance : 9000;
      const apart = Math.min(20000, ...wells.map(w => Math.hypot(w.x - spot.x, w.y - spot.y)));
      if (clear < 1000 || apart < 750) continue;
      const centre = Math.hypot(spot.x - g.lx / 2, spot.y - g.ly / 2);
      const score = kind === 'water'
        ? Math.min(apart, 8000) + depth(spot.x, spot.y) * 40
        : 2 * Math.min(apart, 4000) + Math.min(clear, 3000) - centre;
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

const sgResult = (frame, site, trips) => ({
  mt: frame.stored,
  marks: [frame.marks.target, frame.marks.calm, frame.marks.extra].map(Boolean),
  where: frame.where,
  trips,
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
    calm ? 'No well closed itself.' : `${result.trips === 1 ? 'A well closed itself one time.' : `Wells closed themselves ${result.trips} times.`}`,
    extra ? sgExtraDone(site) : `Not this time: ${site.extra.text} ${missed}`.trim()
  ];
};

// ---- the game: the worker, the clock and the state (plain JavaScript, no React)
// The page gives it the worker, the clock and the storage, so that a test can run a full game.
const sgMakeGame = env => {
  const { createWorker, requestFrame, cancelFrame, later, cancelLater, now, storage, drawGap = SG_DRAW_GAP } = env;
  let worker = null;
  let view = null;
  let show = () => {};
  let paint = () => {};
  let sent = 0;
  let handle = 0;
  let last = 0;
  let drawn = 0;
  let painted = 0;
  let emitted = 0;
  let watch = 0;
  let noteTimer = 0;
  let wellKey = '';
  const waiting = new Map();

  const s = {
    status: 'idle', siteId: 'dome', site: null, geometry: null, epoch: 0,
    latest: null, cur: null, next: null, queue: [], t: 0, asking: 0,
    history: [], preview: null, closedAt: null, events: [],
    playing: false, hidden: { tab: false, view: false }, speed: 1, camera: 'block',
    selected: null, rates: {}, sending: {}, again: {}, wanted: {},
    note: null, warned: {}, loss: null, result: null, plan: [], best: sgReadBest(storage)
  };

  // The stored years, and the newest frame when it is later than all of them.
  const timeline = () => {
    const end = s.history[s.history.length - 1];
    return s.cur && end && s.cur.time > end.time + 1e-6 ? s.history.concat(s.cur) : s.history;
  };
  const shown = () => (s.preview !== null ? timeline()[s.preview] : s.cur);
  const over = frame => !!frame && (frame.phase === 'done' || frame.phase === 'failed');
  const suspended = () => s.hidden.tab || s.hidden.view;
  const running = () => s.status === 'ready' && s.playing && !suspended();
  const editable = () => {
    const frame = s.status === 'ready' ? shown() : null;
    return !!frame && (frame.phase === 'plan' || frame.phase === 'inject');
  };

  // The numbers of this moment, between the two frames of the picture.
  const values = () => {
    if (s.status !== 'ready') return null;
    const a = shown();
    const b = s.preview === null ? s.next : null;
    const mix = (x, y) => (b && y !== undefined ? x + (y - x) * s.t : x);
    const wells = {};
    for (const well of a.wells) {
      const then = b && b.wells.find(w => w.id === well.id);
      wells[well.id] = { ratio: mix(well.ratio, then ? then.ratio : undefined), closedUntil: well.closedUntil, kind: well.kind };
    }
    const time = mix(a.time, b ? b.time : undefined);
    return {
      time, wells, stored: mix(a.stored, b ? b.stored : undefined),
      faults: a.faults.map((fault, i) => ({ ratio: mix(fault.ratio, b && b.faults[i] ? b.faults[i].ratio : undefined) })),
      nearest: (b && s.t > 0.5 ? b : a).nearest,
      phase: a.phase,
      line: sgLinePos(time, s.closedAt, s.site),
      injected: sgClamp((s.closedAt === null ? time : Math.min(time, s.closedAt)) / s.site.years, 0, 1),
      year: sgYearText(time, s.closedAt, s.site)
    };
  };

  // A warning keeps the number that it had when it came.
  const warning = (key, ratio) => {
    const on = ratio >= (s.warned[key] ? SG_WARN_OFF : SG_WARN);
    if (!on) delete s.warned[key];
    else if (!s.warned[key]) s.warned[key] = sgPercent(ratio);
    return on ? s.warned[key] : null;
  };

  const message = () => {
    const frame = s.status === 'ready' ? shown() : null;
    const v = frame ? values() : null;
    let faultWarn = null;
    let wellWarn = null;
    if (frame && (frame.phase === 'inject' || frame.phase === 'wait')) {
      v.faults.forEach((fault, i) => {
        const pct = warning(`f${i}`, fault.ratio);
        if (pct !== null) faultWarn = pct;
      });
      for (const well of frame.wells) {
        if (well.kind !== 'co2') continue;
        const pct = warning(`w${well.id}`, v.wells[well.id].ratio);
        if (pct !== null && !wellWarn && well.closedUntil === null) wellWarn = { name: well.name, pct };
      }
    }
    const list = frame ? (s.preview !== null ? frame : s.latest).wells : [];
    const co2 = list.filter(w => w.kind === 'co2');
    return sgMessage({
      status: s.status, phase: frame && frame.phase, preview: s.preview !== null, playing: s.playing, cause: s.loss && s.loss.cause,
      note: s.note && s.note.until > now() ? s.note : null, faultWarn, wellWarn, nearest: v && v.nearest,
      co2Wells: co2.length, anyWells: list.length,
      reached: !!frame && frame.stored >= s.site.target - 1e-6,
      allClosed: co2.length > 0 && co2.every(w => w.closedUntil !== null),
      flowing: co2.some(w => w.closedUntil === null && (s.sending[w.id] ? s.rates[w.id] : w.asked) > 0)
    });
  };

  const state = () => {
    const ready = s.status === 'ready';
    const frame = ready ? shown() : null;
    const wells = frame ? (s.preview !== null ? frame : s.latest).wells : [];
    const items = ready ? timeline() : [];
    return {
      status: s.status, siteId: s.siteId, site: s.site, geometry: s.geometry, best: s.best,
      phase: frame ? frame.phase : 'plan', playing: s.playing, speed: s.speed, camera: s.camera,
      selected: s.selected, preview: s.preview !== null, years: items.length,
      wells: wells.map(w => ({
        id: w.id, name: w.name, kind: w.kind, x: w.x, y: w.y, closedUntil: w.closedUntil,
        canMove: w.canMove && s.preview === null, asked: s.sending[w.id] ? s.rates[w.id] : w.asked
      })),
      canStop: !!frame && s.preview === null && frame.phase === 'inject' && frame.stored >= s.site.target - 1e-6,
      marks: frame ? [frame.marks.target, frame.marks.calm, frame.marks.extra] : [null, null, null],
      loss: ready && s.preview === null ? s.loss : null,
      result: ready && s.preview === null ? s.result : null,
      closedAt: s.closedAt,
      lineMarks: ready ? s.events.map(e => ({ kind: e.kind, at: sgLinePos(e.time, s.closedAt, s.site) })) : [],
      message: message()
    };
  };

  const emit = () => {
    emitted = now();
    show(state());
  };
  const repaint = () => {
    const v = values();
    if (v) paint(v, s.site);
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
  };

  // ---------------------------------------------------------------- the worker

  const fail = () => {
    stopLoop();
    if (worker) worker.terminate();
    worker = null;
    waiting.clear();
    Object.assign(s, { status: 'error', playing: false, asking: 0, queue: [], next: null, sending: {}, again: {}, preview: null });
    emit();
  };

  // A model that gives no answer for 15 s is broken. No timer runs when nothing is on the way.
  const guard = () => {
    if (watch || !waiting.size) return;
    watch = later(() => {
      watch = 0;
      const first = waiting.values().next().value;
      if (first && now() - first.at > 15000) fail();
      else guard();
    }, 5000);
  };

  const send = (message_, done) => {
    if (!worker) return;
    const id = ++sent;
    waiting.set(id, { done, at: now(), epoch: s.epoch });
    worker.postMessage({ ...message_, id });
    guard();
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

  const note = (text, tone = null, ms = 4500, keep = false) => {
    s.note = { key: `note:${text}`, text, tone, keep, until: now() + ms };
    if (noteTimer) cancelLater(noteTimer);
    noteTimer = later(() => {
      noteTimer = 0;
      s.note = null;
      emit();
    }, ms);
    emit();
  };

  // Keep the years that the engine stores: each full year of the injection, and each step of the wait.
  const remember = frame => {
    if (frame.phase === 'failed' || frame.phase === 'plan') return;
    if (frame.phase === 'inject' && Math.abs(frame.time - Math.round(frame.time)) > 1e-6) return;
    const end = s.history[s.history.length - 1];
    if (!end || frame.time > end.time + 1e-6) s.history.push(frame);
  };

  const finish = frame => {
    s.playing = false;
    s.note = null;
    if (frame.phase === 'failed') {
      if (!s.loss) s.loss = { cause: 'time', time: frame.time };
    } else if (!s.result) {
      s.result = sgResult(frame, s.site, s.events.filter(e => e.kind === 'trip').length);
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
    for (const event of frame.events) {
      if (event.type === 'trip') {
        const well = frame.wells.find(w => w.id === event.well);
        const months = well && Number.isFinite(well.closedUntil) ? Math.round((well.closedUntil - frame.time) * 12) : 0;
        s.events.push({ time: frame.time, kind: 'trip' });
        note(`Well ${event.name} reached its limit and closed itself${months > 0 ? ` for ${sgPlural(months, 'month')}` : ''}.`, 'warn');
      }
      if (event.type === 'reopen') note(`Well ${event.name} can open again. Raise its rate to use it.`);
      if (event.type === 'relief-closed') note(`CO₂ reached well ${event.name}, so it closed for good.`, 'warn');
      if (event.type === 'target') s.events.push({ time: frame.time, kind: 'target' });
      if (event.type === 'closed') s.closedAt = frame.time;
      if (event.type === 'lost') s.loss = { cause: event.cause, time: frame.time };
    }
    remember(frame);
    if (over(frame)) finish(frame);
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
    // One frame in store, and three when the clock runs fast.
    const want = s.speed === SG_FAST ? 3 : 1;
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
    const dt = last ? Math.min(0.1, Math.max(0, time - last) / 1000) : 0;
    last = time;
    if (!s.next && s.queue.length) {
      s.next = s.queue.shift();
      s.t = 0;
    }
    if (s.next) {
      const rate = s.next.phase === 'wait' && s.cur.phase === 'wait' ? SG_WAIT_STEPS_PER_SECOND : SG_MONTHS_PER_SECOND;
      s.t += dt * s.speed * rate;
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
    // The last frame of a run is always shown.
    if (!s.playing || time - drawn >= drawGap) {
      drawn = time;
      draw();
    }
    if (!s.playing || time - painted >= SG_PAINT_GAP) {
      painted = time;
      repaint();
    }
    if (s.playing && now() - emitted >= 180) emit();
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
    if (data.result && data.result.ok === false && !s.note) note(sgRefusal(data.result.reason, s.site), 'warn', 2500);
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
    waiting.clear();
    Object.assign(s, {
      status: 'loading', siteId, site: null, geometry: null, latest: null, cur: null, next: null, queue: [], t: 0, asking: 0,
      history: [], preview: null, closedAt: null, events: [], playing: false, selected: null, rates: {}, sending: {}, again: {},
      wanted: {}, note: null, warned: {}, loss: null, result: null, plan: []
    });
    wellKey = '';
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
      s.site = data.geometry.site;
      s.latest = s.cur = data.frame;
      s.history = [data.frame];
      if (view) view.setGeometry(s.geometry);
      draw();
      emit();
    });
  };

  // After a broken worker: open the site again and drill the planned wells again.
  const retry = () => {
    const plan = s.plan;
    open(s.siteId);
    for (const well of plan) {
      send({ type: 'do', call: 'addWell', args: [{ x: well.x, y: well.y, kind: well.kind }] }, data => {
        take(data);
        if (data.result && data.result.ok) setRate(data.result.id, well.asked);
      });
    }
    s.plan = plan;
  };

  // Go back to a stored year. The later years are gone.
  const rewind = (year, then) => {
    stopLoop();
    s.epoch++;
    Object.assign(s, { playing: false, asking: 0, queue: [], next: null, t: 0, preview: null, loss: null, result: null, note: null, warned: {}, sending: {}, again: {} });
    s.history = s.history.filter(f => f.time <= year + 1e-6);
    // Show the stored year now, so that no newer frame comes into view before the worker answers.
    const stored = s.history[s.history.length - 1];
    if (stored && Math.abs(stored.time - year) < 1e-6) s.latest = s.cur = stored;
    s.events = s.events.filter(e => e.time <= year + 1e-6);
    if (s.closedAt !== null && year < s.closedAt - 1e-6) s.closedAt = null;
    send({ type: 'do', call: 'rewind', args: [year] }, data => {
      s.latest = s.cur = data.frame;
      if (data.frame.phase === 'plan' || data.frame.phase === 'inject') s.closedAt = null;
      const end = s.history[s.history.length - 1];
      if (!end || end.time < data.frame.time - 1e-6) s.history.push(data.frame);
      wellKey = '';
      draw();
      repaint();
      emit();
      if (then) then();
    });
  };

  // A change in an earlier year goes on from that year.
  const commit = () => {
    if (s.preview === null) return;
    const year = shown().time;
    rewind(year, () => note(`You are back at year ${Math.floor(year + 1e-6)}. The later years are gone.`, null, 6000, true));
  };

  const select = id => {
    s.selected = id;
    draw();
    emit();
  };

  const drilled = (id, done) => {
    select(id);
    const well = s.latest.wells.find(w => w.id === id);
    if (s.latest.phase === 'inject' && well) note(`Well ${well.name} is ready. Raise its rate to open it.`);
    else s.note = null;
    emit();
    if (done) done(id);
  };

  const drill = (x, y, kind = 'co2', done) => {
    if (!editable()) return;
    commit();
    act('addWell', [{ x, y, kind }], result => {
      if (result.ok) drilled(result.id, done);
      else note(sgRefusal(result.reason, s.site, kind), 'warn', 3500);
    });
  };

  // A well in a free place, for the keyboard.
  const drillFree = (kind, done) => {
    if (!editable()) return;
    const places = sgFreePlaces(s.geometry, shown().wells, kind);
    commit();
    const attempt = i => {
      if (i >= Math.min(places.length, 12)) {
        note('There is no free place. Move a well first.', 'warn');
        return;
      }
      act('addWell', [{ x: places[i].x, y: places[i].y, kind }], result => {
        if (result.ok) drilled(result.id, done);
        else if (result.reason === 'too-many' || result.reason === 'phase') note(sgRefusal(result.reason, s.site, kind), 'warn', 3500);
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

  // A drag. The engine gets one message for each new cell.
  const move = (id, x, y) => {
    const well = movable(id);
    if (!well) return;
    const spot = sgSnap(s.geometry, x, y);
    const at = s.wanted[id] || well;
    if (spot.x === at.x && spot.y === at.y) return;
    s.wanted[id] = spot;
    act('moveWell', [id, spot], result => {
      if (s.wanted[id] === spot) delete s.wanted[id];
      if (!result.ok) note(sgRefusal(result.reason, s.site), 'warn', 2500);
    });
  };

  // The arrow keys move a well by cells. They jump over a place where a well cannot stand.
  const nudge = (id, dx, dy, reach = 6) => {
    const well = movable(id);
    if (!well) {
      note(sgRefusal('fixed', s.site), 'warn', 2500);
      return;
    }
    const { lx, ly, dx: cellX, dy: cellY } = s.geometry;
    const step = k => {
      const x = well.x + dx * k * cellX;
      const y = well.y + dy * k * cellY;
      if (x < 0 || y < 0 || x > lx || y > ly) {
        note(sgRefusal('outside', s.site), 'warn', 2500);
        return;
      }
      act('moveWell', [id, { x, y }], result => {
        if (result.ok) {
          const moved = s.latest.wells.find(w => w.id === id);
          note(`Well ${moved.name} is ${sgPlaceText(s.geometry, moved.x, moved.y)}.`, null, 3000);
        } else if (k < reach) step(k + 1);
        else note(sgRefusal(result.reason, s.site), 'warn', 2500);
      });
    };
    step(1);
  };

  const remove = id => {
    if (!movable(id)) return;
    act('removeWell', [id], result => {
      if (!result.ok) note(sgRefusal(result.reason, s.site), 'warn', 2500);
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
      } else take(data);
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
    if (s.status !== 'ready' || s.preview !== null || over(s.latest)) return;
    if (s.latest.phase === 'plan') {
      start();
      return;
    }
    s.playing = true;
    s.note = null;
    last = 0;
    request();
    schedule();
    draw();
    emit();
  };

  const start = () => {
    if (s.status !== 'ready' || s.preview !== null || s.latest.phase !== 'plan') return;
    act('start', [], result => {
      if (!result.ok) {
        note(sgRefusal(result.reason, s.site), 'warn');
        return;
      }
      s.history = [s.latest];
      s.closedAt = null;
      s.events = [];
      play();
    });
  };

  const pause = () => {
    if (!s.playing) return;
    s.playing = false;
    stopLoop();
    drain();
    draw();
    repaint();
    emit();
  };

  const stop = () => act('stop', [], result => {
    if (result.ok) play();
    else if (result.reason !== 'phase') note(sgRefusal(result.reason, s.site), 'warn');
  });

  // The year line: a look at an earlier year. Nothing changes until the player acts.
  const look = index => {
    if (s.status !== 'ready') return;
    const items = timeline();
    const i = sgClamp(index, 0, items.length - 1);
    s.preview = i === items.length - 1 ? null : i;
    s.note = null;
    draw();
    repaint();
    emit();
  };
  const lookAt = position => {
    if (s.status !== 'ready') return;
    pause();
    const items = timeline();
    let best = 0;
    items.forEach((frame, i) => {
      if (Math.abs(sgLinePos(frame.time, s.closedAt, s.site) - position) < Math.abs(sgLinePos(items[best].time, s.closedAt, s.site) - position)) best = i;
    });
    look(best);
  };
  const lookStep = steps => {
    if (s.status !== 'ready') return;
    pause();
    const items = timeline();
    const year = i => sgYearText(items[i].time, s.closedAt, s.site);
    const from = s.preview !== null ? s.preview : items.length - 1;
    let i = sgClamp(from + steps, 0, items.length - 1);
    if (Math.abs(steps) === 1) while (i > 0 && i < items.length - 1 && year(i) === year(from)) i += steps;
    look(i);
  };

  const playFromHere = () => {
    if (s.preview === null) return;
    rewind(shown().time, () => play());
  };

  const goBack = () => {
    if (!s.loss) return;
    rewind(sgBackYear(s.loss.time, s.closedAt), () => note(s.latest.phase === 'plan'
      ? 'You are back at the plan. Move the wells, then start.'
      : `You are back at year ${Math.floor(s.latest.time + 1e-6)}. Change the rates, then press Play.`, null, 9000, true));
  };

  const restart = () => rewind(0, () => note('Back at the plan. Move the wells or change the rates, then start.', null, 9000, true));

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
      if (view && s.geometry) {
        view.setGeometry(s.geometry);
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
    lookLatest() { look(timeline().length - 1); },
    toggle() {
      if (s.preview !== null) playFromHere();
      else if (s.playing) pause();
      else play();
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
      if (watch) cancelLater(watch);
      if (noteTimer) cancelLater(noteTimer);
      if (worker) worker.terminate();
      worker = null;
      waiting.clear();
    }
  };
};
// ---- end of the game

// ---------------------------------------------------------------- the page

const SG_WIDE = '(min-width: 1000px), (orientation: landscape) and (min-width: 640px) and (max-height: 560px)';

const sgBrowserEnv = () => {
  let storage = null;
  try { storage = window.localStorage; } catch (error) { /* blocked */ }
  return {
    createWorker: () => new Worker(SG_WORKER),
    requestFrame: callback => window.requestAnimationFrame(callback),
    cancelFrame: id => window.cancelAnimationFrame(id),
    later: (callback, ms) => window.setTimeout(callback, ms),
    cancelLater: id => window.clearTimeout(id),
    now: () => window.performance.now(),
    storage: storage || { getItem: () => null, setItem: () => {} },
    drawGap: siteLite > 0 ? SG_DRAW_GAP_LIGHT : SG_DRAW_GAP
  };
};

const sgSiteFromUrl = () => {
  const asked = new URLSearchParams(window.location.search).get('site');
  return SG_SITES.some(site => site.id === asked) ? asked : SG_SITES[0].id;
};

// Writes the fast numbers into the page. React renders the structure, not these.
// all(key) gives the elements with data-sg="key".
const sgPaint = (all, v, site) => {
  const text = (key, value) => all(key).forEach(node => { if (node.textContent !== value) node.textContent = value; });
  const width = (key, share) => all(key).forEach(node => { node.style.width = `${(sgClamp(share, 0, 1) * 100).toFixed(2)}%`; });
  const gauge = (key, ratio) => {
    const pct = sgPercent(ratio);
    const warn = ratio >= SG_WARN;
    all(`gauge:${key}`).forEach(node => {
      node.classList.toggle('is-warn', warn);
      node.style.setProperty('--share', Math.min(1, ratio / SG_GAUGE_MAX).toFixed(4));
      if (node.getAttribute('aria-valuenow') !== String(pct)) {
        node.setAttribute('aria-valuenow', pct);
        node.setAttribute('aria-valuetext', `${pct} % of the limit`);
      }
    });
    all(`pct:${key}`).forEach(node => node.classList.toggle('is-warn', warn));
    text(`pct:${key}`, `${pct} % of the limit`);
  };

  const scale = Math.max(site.target * 1.28, v.stored);
  text('year', v.year);
  text('stored', `${v.stored.toFixed(1)} Mt`);
  text('above', v.stored >= site.target ? `${(v.stored - site.target).toFixed(1)} Mt above the target` : `of ${site.target} Mt`);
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
    if (well.kind !== 'co2') continue;
    gauge(`w${id}`, well.ratio);
    if (well.closedUntil !== null && well.closedUntil !== Infinity) {
      const months = Math.max(1, Math.ceil((well.closedUntil - v.time) * 12 - 1e-6));
      text(`pct:w${id}`, `Closed for ${sgPlural(Math.min(12, months), 'month')}`);
    }
  }
  v.faults.forEach((fault, i) => gauge(`f${i}`, fault.ratio));
  text('nearest', v.nearest ? `Nearest danger to the CO₂: ${SG_HAZARD[v.nearest.kind]}, ${sgKm(v.nearest.distance)} away.` : '');
};

const sgPlaceTags = (root, view, wells) => {
  if (!view) return;
  for (const node of root.querySelectorAll('[data-tag]')) {
    const well = wells.find(w => String(w.id) === node.dataset.tag);
    if (!well) continue;
    const head = view.project(well.x, well.y, 'roof');
    const foot = view.project(well.x, well.y, 'top');
    node.style.transform = `translate(${(head.left - 22).toFixed(1)}px, ${(head.top - 31).toFixed(1)}px)`;
    node.style.height = `${Math.max(48, foot.top - head.top + 52).toFixed(0)}px`;
    node.style.visibility = head.visible || foot.visible ? '' : 'hidden';
  }
};

// The north arrow and a length of 2 km, both as the picture shows them.
const sgPlaceCompass = (root, view, geometry) => {
  const node = root.querySelector('.sg-compass');
  if (!node || !view || !geometry) return;
  const at = (x, y) => view.project(x, y, 'roof');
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

const SgTask = ({ ui, name }) => {
  const [goal, rules] = ui.site ? sgTaskParts(ui.site.task) : [name, ''];
  return (
  <div className="sg-task">
    <h2>{sgHold(goal)}</h2>
    {rules && <p className="sg-rules">{sgHold(rules)}</p>}
    {ui.site && <p className="sg-hook">{ui.site.hook}</p>}
    {ui.site && (
      <div className="sg-progress">
        <div className="sg-progress__track" role="progressbar" aria-label="CO₂ stored" aria-valuemin="0" aria-valuemax={ui.site.target} data-sg="progress">
          <span className="sg-progress__fill" data-sg="bar" />
          <span className="sg-progress__over" data-sg="bar-over" />
          <span className="sg-progress__target" data-sg="target" />
        </div>
        <p className="sg-progress__text"><strong data-sg="stored" /> <span data-sg="above" /></p>
      </div>
    )}
  </div>
  );
};

const SgGoals = ({ ui }) => ui.site && (
  <div className="sg-goals">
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

const SgWell = ({ game, ui, well, onRemove }) => {
  const water = well.kind === 'water';
  const max = water ? ui.site.maxWater : ui.site.maxRate;
  const closed = well.closedUntil !== null;
  const live = ui.phase === 'plan' || ui.phase === 'inject';
  return (
    <li className={`sg-well${ui.selected === well.id ? ' is-chosen' : ''}`}>
      <button type="button" className="sg-letter" aria-pressed={ui.selected === well.id} onClick={() => game.select(well.id)} aria-label={`Choose well ${well.name}`}>{well.name}</button>
      <input type="range" className="sg-range" min="0" max={max} step="0.1" value={well.asked} disabled={!live || closed}
        style={{ '--fill': `${max ? well.asked / max * 100 : 0}%` }}
        aria-label={water ? 'Salt water that well W takes out' : `Rate of well ${well.name}`}
        aria-valuetext={`${well.asked.toFixed(1)} million tonnes per year`}
        onChange={event => game.setRate(well.id, Number(event.target.value))}
        onFocus={() => game.select(well.id)} />
      <span className="sg-rate"><strong>{well.asked.toFixed(1)}</strong> Mt per year</span>
      {water ? (
        <span className="sg-water">{well.closedUntil === Infinity ? 'Closed for good.' : 'Takes salt water out.'}</span>
      ) : (
        <React.Fragment>
          <div className="sg-gauge" role="meter" aria-label={`Pressure of well ${well.name}`} aria-valuemin="0" aria-valuemax="115" data-sg={`gauge:w${well.id}`}><i /><b /></div>
          {!well.canMove && <span className={`sg-pct${closed ? ' is-closed' : ''}`} data-sg={`pct:w${well.id}`} />}
        </React.Fragment>
      )}
      {well.canMove && <button type="button" className="sg-remove" onClick={() => onRemove(well.id)} aria-label={`Remove well ${well.name}`}>Remove</button>}
    </li>
  );
};

const SgControls = ({ game, ui, onDrill, onRemove }) => {
  const site = ui.site;
  if (!site) return null;
  const co2 = ui.wells.filter(w => w.kind === 'co2').length;
  const water = ui.wells.some(w => w.kind === 'water');
  const live = ui.phase === 'plan' || ui.phase === 'inject';
  return (
    <React.Fragment>
      {ui.wells.length > 0 && (
        <ul className="sg-wells" aria-label="Wells">
          {[...ui.wells].sort((a, b) => (a.kind === 'water') - (b.kind === 'water') || a.name.localeCompare(b.name))
            .map(well => <SgWell key={well.id} game={game} ui={ui} well={well} onRemove={onRemove} />)}
        </ul>
      )}
      {live && (
        <div className="sg-drill">
          {co2 < site.maxWells && (
            <button type="button" className="sg-btn sg-btn--line" onClick={() => onDrill('co2')} data-focus="drill">Drill a well</button>
          )}
          {site.relief && !water && (
            <button type="button" className="sg-btn sg-btn--line" onClick={() => onDrill('water')}>Drill the water well</button>
          )}
          <span>{`${co2} of ${sgPlural(site.maxWells, 'CO₂ well')} drilled`}</span>
        </div>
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

const SgActions = ({ game, ui, onStop, onNow }) => {
  if (ui.status !== 'ready') return null;
  const co2 = ui.wells.some(w => w.kind === 'co2');
  if (ui.preview) {
    return (
      <div className="sg-actions">
        <button key="run" type="button" className="sg-btn sg-btn--main" onClick={game.playFromHere} data-focus="run">Play from here</button>
        <button type="button" className="sg-btn sg-btn--line" onClick={onNow}>Back to now</button>
      </div>
    );
  }
  if (ui.phase === 'plan') {
    return (
      <div className="sg-actions">
        <button key="run" type="button" className="sg-btn sg-btn--main" disabled={!co2} onClick={game.start} data-focus="run">Start injection</button>
      </div>
    );
  }
  if (ui.phase !== 'inject' && ui.phase !== 'wait') return null;
  return (
    <div className="sg-actions">
      {ui.canStop && <button key="stop" type="button" className="sg-btn sg-btn--main sg-btn--stop" onClick={onStop}>Stop and close the wells</button>}
      <button key="run" type="button" className={`sg-btn ${ui.canStop ? 'sg-btn--line' : 'sg-btn--main'}`} onClick={game.toggle} data-focus="run">{ui.playing ? 'Pause' : 'Play'}</button>
      <button key="fast" type="button" className="sg-btn sg-btn--line sg-btn--fast" aria-pressed={ui.speed === SG_FAST} onClick={() => game.setSpeed(ui.speed !== SG_FAST)}>3× faster</button>
    </div>
  );
};

const SgLoss = ({ game, ui }) => {
  const { text, tip } = sgLossText(ui.loss.cause, ui.loss.time, ui.closedAt, ui.site);
  const late = ui.closedAt !== null && ui.loss.time > ui.closedAt + 1e-6;
  const year = sgBackYear(ui.loss.time, ui.closedAt);
  return (
    <div className="sg-loss">
      <h3 tabIndex={-1} data-focus="end">{text}</h3>
      <p>{tip}</p>
      <div className="sg-actions">
        <button type="button" className="sg-btn sg-btn--main" onClick={game.goBack}>{year < 1 ? 'Go back to the plan' : late ? `Go back to year ${year}` : 'Go back 3 years'}</button>
        {year >= 1 && <button type="button" className="sg-btn sg-btn--line" onClick={game.restart}>Start again</button>}
      </div>
      <p className="sg-why">This is what a model is for. A real site has no way back.</p>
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
        {result.mt >= site.target ? `${(result.mt - site.target).toFixed(1)} Mt above the target.` : `The target was ${site.target} Mt.`}
        {best ? ` Your best here: ${best.mt.toFixed(1)} Mt.` : ''}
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
        <button type="button" className="sg-btn sg-btn--main" onClick={onNext}>Next site</button>
        <button type="button" className="sg-btn sg-btn--line" onClick={game.restart}>Try again</button>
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

const SgMessage = ({ message }) => (
  <p className={`sg-message${message.tone ? ` is-${message.tone}` : ''}`} aria-live="polite">
    {message.key === 'empty' && <svg className="sg-message__tap" viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><circle cx="9" cy="9" r="7" /><circle className="sg-message__dot" cx="9" cy="9" r="2.6" /></svg>}
    {message.tone === 'warn' && <svg viewBox="0 0 16 14" width="16" height="14" aria-hidden="true"><path d="M8 1l7 12H1z" /><path className="sg-message__mark" d="M8 5.5v3.4M8 10.6v.6" /></svg>}
    <span>{message.text}</span>
  </p>
);

const SgPicture = ({ game, ui, hostRef, viewRef }) => {
  const down = useRef(null);
  const drag = useRef(null);
  const place = event => {
    const box = hostRef.current.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };
  const tap = {
    onPointerDown: event => {
      down.current = event.button === 0 && !event.target.closest('button, [data-tag]')
        ? { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp } : null;
    },
    onPointerUp: event => {
      const start = down.current;
      down.current = null;
      if (!start || start.id !== event.pointerId || !viewRef.current || ui.status !== 'ready') return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8 || event.timeStamp - start.at > 700) return;
      const at = viewRef.current.pick(...place(event));
      if (at) game.drill(at.x, at.y, 'co2');
    },
    onPointerCancel: () => { down.current = null; }
  };
  const grab = well => ({
    onPointerDown: event => {
      if (event.button !== 0 || !viewRef.current) return;
      game.select(well.id);
      const [x, y] = place(event);
      const foot = viewRef.current.project(well.x, well.y, 'top');
      drag.current = { id: well.id, pointer: event.pointerId, x, y, dx: foot.left - x, dy: foot.top - y, moved: false, free: well.canMove };
      if (well.canMove) event.target.setPointerCapture(event.pointerId);
    },
    onPointerMove: event => {
      const held = drag.current;
      if (!held || held.pointer !== event.pointerId) return;
      const [x, y] = place(event);
      if (!held.moved && Math.hypot(x - held.x, y - held.y) < 5) return;
      held.moved = true;
      if (!held.free) return;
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
      const cells = event.shiftKey ? 4 : 1;
      game.nudge(well.id, step[0] * cells, step[1] * cells);
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && well.canMove) {
      event.preventDefault();
      game.remove(well.id);
    }
  };
  return (
    <div className="sg-picture" ref={hostRef} {...tap}>
      {ui.status === 'ready' && ui.wells.map(well => (
        <div key={well.id} data-tag={well.id} className={`sg-tag${ui.selected === well.id ? ' is-chosen' : ''}${well.canMove ? ' is-movable' : ''}`} {...grab(well)}>
          <button type="button" onClick={() => game.select(well.id)} onKeyDown={arrows(well)} onFocus={() => game.select(well.id)}
            aria-label={`Well ${well.name}, ${sgPlaceText(ui.geometry, well.x, well.y)}.${well.canMove ? ' Use the arrow keys to move it.' : ''}`}>
            <span>{well.name}</span>
          </button>
          <i />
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
        <button type="button" className="sg-camera" aria-pressed={ui.camera === 'above'} onClick={() => game.setCamera(ui.camera === 'above' ? 'block' : 'above')}>From above</button>
      )}
      {ui.status !== 'ready' && ui.status !== 'error' && <p className="sg-wait">Loading the site.</p>}
      {ui.status === 'error' && (
        <div className="sg-wait">
          <p>The model stopped.</p>
          <button type="button" className="sg-btn sg-btn--main" onClick={game.retry}>Start the site again</button>
        </div>
      )}
    </div>
  );
};

// A small map legend for the block.
const SgKey = () => {
  const swatch = (name, drawing) => <svg className={`sg-swatch sg-swatch--${name}`} viewBox="0 0 34 20" width="34" height="20" aria-hidden="true">{drawing}</svg>;
  const rock = <rect x="0.5" y="0.5" width="33" height="19" />;
  const items = [
    ['co2', <path d="M3 13c0-6 7-10 15-9s14 5 13 9-7 4-14 4-14 1-14-4z" />, 'CO₂ that can still move'],
    ['trail', <React.Fragment><rect x="0.5" y="0.5" width="33" height="19" /><path d="M6 6h.1M14 9h.1M22 5h.1M28 11h.1M9 14h.1M18 15h.1M25 16h.1" /></React.Fragment>, 'CO₂ held in the pores behind it'],
    ['pressure', <path d="M2 15c6-9 16-12 30-8" />, 'Pressure, one line for each 5 bar'],
    ['well', <React.Fragment><path d="M17 5v13" /><ellipse cx="17" cy="5" rx="5" ry="3" /></React.Fragment>, 'Well. A pulse runs down while CO₂ flows.'],
    ['fault', <path d="M22 2L12 18M19.5 6l5 2M16 11.5l5 2" />, 'Fault'],
    ['licence', <path d="M2 10h30" />, 'Licence line. CO₂ must not cross it.'],
    ['oldwell', <React.Fragment><circle cx="17" cy="10" r="6" /><path d="M13 6l8 8M21 6l-8 8" /></React.Fragment>, 'Old well, a possible way out'],
    ['sandstone', <React.Fragment>{rock}<path d="M6 6h.1M15 11h.1M24 5h.1M28 14h.1M9 15h.1M19 16h.1" /></React.Fragment>, 'Sandstone, the storage rock'],
    ['mudstone', <React.Fragment>{rock}<path d="M4 6h6M18 9h6M9 14h6M24 15h6M25 4h5" /></React.Fragment>, 'Mudstone, the seal above it'],
    ['chalk', <React.Fragment>{rock}<path d="M1 7h32M1 13h32M10 1v6M24 1v6M17 7v6M10 13v6M24 13v6" /></React.Fragment>, 'Chalk'],
    ['salt', <React.Fragment>{rock}<path d="M7 4v5M4.5 6.5h5M20 11v5M17.5 13.5h5M26 4v5M23.5 6.5h5" /></React.Fragment>, 'Salt']
  ];
  return (
    <div className="sg-key">
      <h2>What the picture shows</h2>
      <ul>{items.map(([name, drawing, text]) => <li key={name}>{swatch(name, drawing)}<span>{text}</span></li>)}</ul>
      <p>The bar is a unit of pressure. The air around you has about 1 bar. Heights in the block are stretched 8 to 15 times.</p>
    </div>
  );
};

const SgAbout = () => (
  <div className="sg-about">
    <h2>What is real, and what is simple</h2>
    <h3>The physics</h3>
    <ul>
      <li>The game runs the same vertical equilibrium (VE) model as the VE simulator on this site, live in your browser.</li>
      <li>Each well raises the pressure in the whole rock, and the wells add up.</li>
      <li>CO₂ is lighter than salt water. It rises, spreads below the seal and follows the shape of the rock. A part stays in the pores behind it, and a part dissolves.</li>
    </ul>
    <h3>The simple parts</h3>
    <ul>
      <li>The sites are made up. They are not real places.</li>
      <li>Permeability is the measure of how easily fluid moves in rock. The permeability of the rock changes from place to place. The field is made up.</li>
      <li>The density and the thickness (viscosity) of the CO₂ do not change with pressure or temperature.</li>
      <li>The well limit comes from the depth only. It is 90 % of a typical fracture margin, after the <a href="https://www.ecfr.gov/current/title-40/chapter-I/subchapter-D/part-146/subpart-H/section-146.88">90 % rule for CO₂ wells in the US</a>. The game does no rock mechanics.</li>
      <li>We chose the limit of each fault. A real fault needs its own study. Many faults hold CO₂ for a very long time, but in this game a fault must stay dry.</li>
      <li>Wells open and close at once. The game has no costs, ships, pipes or surveys.</li>
      <li>The model uses cells of 250 m. The picture stretches the heights, and the layers above the storage rock are a drawing.</li>
      <li>A real site has no way back in time. That is why people use models first.</li>
    </ul>
    <p>Use it to get a feeling for the problem, not to design a site.</p>
    <p className="sg-about__links"><a href="./simulator.html">Open the VE simulator</a><a href="./simulator.html#method">Read the method of the VE model</a></p>
  </div>
);

const SgPlay = () => {
  const gameRef = useRef(null);
  if (!gameRef.current) gameRef.current = sgMakeGame(sgBrowserEnv());
  const game = gameRef.current;
  const [ui, setUi] = useState(() => ({ ...game.state(), siteId: sgSiteFromUrl() }));
  const [wide, setWide] = useState(() => window.matchMedia(SG_WIDE).matches);
  const rootRef = useRef(null);
  const hostRef = useRef(null);
  const playRef = useRef(null);
  const viewRef = useRef(null);
  const uiRef = useRef(ui);
  const focusRef = useRef(null);
  const nodesRef = useRef(new Map());
  uiRef.current = ui;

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
    game.connect(setUi, (values, site) => { if (rootRef.current) sgPaint(nodes, values, site); });
    const media = window.matchMedia(SG_WIDE);
    const onMedia = () => setWide(media.matches);
    media.addEventListener('change', onMedia);

    // The height of the fixed block, for the scroll margin of the controls below it.
    const stage = rootRef.current.querySelector('.sg-stage');
    const tall = new ResizeObserver(() => rootRef.current.style.setProperty('--sg-stage', `${stage.offsetHeight || 0}px`));
    tall.observe(stage);

    // The picture and the worker start when the game is near the view.
    const host = hostRef.current;
    let canvas = null;
    let sizes = null;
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
    const begin = () => {
      makeView(false);
      sizes = new ResizeObserver(size);
      sizes.observe(host);
      game.begin(sgSiteFromUrl());
    };
    const near = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      near.disconnect();
      begin();
    }, { rootMargin: '300px' });
    near.observe(host);
    const seen = new IntersectionObserver(entries => game.suspend('view', !entries[entries.length - 1].isIntersecting));
    // The whole game area. The stage has no box of its own on the wide page.
    seen.observe(playRef.current);
    const onVisible = () => game.suspend('tab', document.hidden);
    document.addEventListener('visibilitychange', onVisible);
    onVisible();

    // Space plays and pauses when no control has the focus.
    const onKey = event => {
      if (event.key !== ' ' || event.repeat || event.defaultPrevented) return;
      const active = document.activeElement;
      if (active && active !== document.body && active.closest('button, a, input, select, textarea, summary')) return;
      const phase = uiRef.current.phase;
      if (phase !== 'inject' && phase !== 'wait') return;
      event.preventDefault();
      game.toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      media.removeEventListener('change', onMedia);
      near.disconnect();
      seen.disconnect();
      tall.disconnect();
      if (sizes) sizes.disconnect();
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
    const target = rootRef.current.querySelector(want.selector);
    const lost = !document.activeElement || document.activeElement === document.body;
    if (target && (lost || !want.ifLost)) {
      focusRef.current = null;
      target.focus({ preventScroll: true });
    } else if (performance.now() - want.from > 4000) focusRef.current = null;
  });

  // The labels follow the camera while it turns.
  useEffect(() => {
    let frame = 0;
    const from = performance.now();
    const follow = () => {
      placeOverlay();
      if (performance.now() - from < 700) frame = requestAnimationFrame(follow);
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
      const node = rootRef.current.querySelector('[data-focus="run"]');
      if (node) node.focus({ preventScroll: true });
    }
    hadEnd.current = end;
  }, [end, ui.phase]);

  const { name } = SG_SITES.find(site => site.id === ui.siteId);
  const openSite = id => {
    if (id === ui.siteId && ui.status === 'ready' && ui.phase === 'plan') return;
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?site=${id}${window.location.hash}`);
    game.open(id);
  };
  const focusSoon = (selector, ifLost = true) => { focusRef.current = { selector, ifLost, from: performance.now() }; };
  const next = () => {
    focusSoon('[data-focus="drill"]');
    openSite(SG_SITES[(SG_SITES.findIndex(site => site.id === ui.siteId) + 1) % SG_SITES.length].id);
  };
  const onDrill = kind => game.drillFree(kind, id => focusSoon(`[data-tag="${id}"] button`, false));
  const onRemove = id => {
    focusSoon('[data-focus="drill"]');
    game.remove(id);
  };
  const onStop = () => {
    focusSoon('[data-focus="run"]');
    game.stop();
  };
  const onNow = () => {
    focusSoon('[data-focus="run"]');
    game.lookLatest();
  };

  const task = <SgTask ui={ui} name={name} />;
  const loss = ui.loss && <SgLoss game={game} ui={ui} />;
  const result = ui.result && <SgResult game={game} ui={ui} onNext={next} />;
  const controls = !loss && !result && <SgControls game={game} ui={ui} onDrill={onDrill} onRemove={onRemove} />;
  const actions = !loss && !result && <SgActions game={game} ui={ui} onStop={onStop} onNow={onNow} />;

  return (
    <div className={`sg-game${end ? ' is-over' : ''} is-${ui.phase}`} ref={rootRef}>
      <div className="sg-top">
        <h1>Run the storage site</h1>
        <SgTabs siteId={ui.siteId} best={ui.best} onSite={openSite} />
      </div>
      {!wide && !result && task}
      <div className="sg-play" ref={playRef}>
        <div className="sg-stage">
          <SgPicture game={game} ui={ui} hostRef={hostRef} viewRef={viewRef} />
          <SgTimeline game={game} ui={ui} />
          <SgMessage message={ui.message} />
          {!wide && (loss || actions)}
        </div>
        <div className="sg-side">
          {wide && !loss && !result && task}
          {wide && loss}
          {result}
          {controls}
          {wide && actions}
          {!result && !loss && <SgGoals ui={ui} />}
        </div>
      </div>
    </div>
  );
};

const StorageGamePage = () => (
  <div className="sg">
    <SgPlay />
    <section className="sg-more" aria-label="About the game">
      <SgKey />
      <SgAbout />
    </section>
  </div>
);
