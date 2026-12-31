// The page of the game "Run the storage site": its helpers, its game state and its files.
// The numbers of the sites come from the engine. The full games use small copies of the sites,
// so that a change of the numbers does not break a test.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const StorageGame = require('../storage-game-engine.js');

const page = read('StorageGamePage.jsx');
const block = page.slice(page.indexOf('// ---- pure helpers'), page.indexOf('// ---- end of the game'));
const sg = new Function(`${block}
return { sgMakeGame, sgTaskParts, sgGoals, sgMessage, sgLossText, sgBackYear, sgLinePos, sgYearText, sgSnap,
  sgNearestHazard, sgFreePlaces, sgBetter, sgReadBest, sgVerdicts, sgRefusal, sgPlaceText, SG_SITES, SG_STORE, SG_WORKER };`)();

const geometryOf = site => StorageGame.create(site).geometry;

// The words that a player reads must follow the rules of the spec.
const plain = text => {
  assert.doesNotMatch(text, /[—!]| - /, text);
  assert.doesNotMatch(text, /n['’]t\b|['’](re|ve|ll)\b|\bit['’]s\b/i, text);
  assert.doesNotMatch(text, /undefined|NaN|null|\[object/, text);
};

// ------------------------------------------------------------------ helpers

test('the page names the sites of the engine, in the same order, and copies no text of a site', () => {
  assert.deepEqual(sg.SG_SITES.map(site => [site.id, site.name]), StorageGame.SITES.map(site => [site.id, site.name]));
  for (const site of StorageGame.SITES) {
    for (const text of [site.hook, site.task, site.lesson, site.extra.text]) {
      plain(text);
      assert.ok(!page.includes(text), `${site.id}: ${text}`);
    }
  }
  assert.match(page, /ui\.site\.hook/);
  assert.match(page, /ui\.site\.lesson/);
});

test('the targets and the limits of the sites are not written into the page', () => {
  for (const site of StorageGame.SITES) {
    assert.ok(!page.includes(`${site.target} Mt`), `${site.id}: the target`);
    assert.ok(!page.includes(`wait of ${site.waitYears}`), `${site.id}: the wait`);
  }
});

test('the task and the third mark of each site agree with its numbers', () => {
  const words = ['no', 'one', 'two', 'three', 'four'];
  for (const site of StorageGame.SITES) {
    const [goal, rules] = sg.sgTaskParts(site.task);
    assert.ok(goal.includes(`${site.target} Mt in ${site.years} years`), goal);
    assert.ok(!goal.endsWith('.') && (rules === '' || rules.endsWith('.')), site.task);
    const goals = sg.sgGoals(site);
    assert.equal(goals.length, 3);
    assert.ok(goals[0].includes(`${site.target} Mt`), goals[0]);
    assert.equal(goals[2], site.extra.text);
    const { kind, value } = site.extra;
    const number = { wells: words[value], amount: `${value} Mt`, still: `${Math.round(value * 100)} %` }[kind];
    assert.ok(number && site.extra.text.toLowerCase().includes(number.toLowerCase()), `${site.id}: ${site.extra.text}`);
  }
  assert.deepEqual(sg.sgTaskParts('Store 2 Mt. Keep it. Keep it dry.'), ['Store 2 Mt', 'Keep it. Keep it dry.']);
});

test('the year line, the year text and the year to go back to', () => {
  const site = { years: 20, waitYears: 400 };
  assert.equal(sg.sgLinePos(0, null, site), 0);
  assert.equal(sg.sgLinePos(20, null, site), 0.72);
  assert.ok(sg.sgLinePos(16, 15, site) > 0.76);
  assert.equal(sg.sgLinePos(415, 15, site), 1);
  assert.equal(sg.sgYearText(3.9, null, site), 'Year 3 of 20');
  assert.equal(sg.sgYearText(16, 15, site), '1 year after closing');
  assert.equal(sg.sgBackYear(9.5, null), 6);
  assert.equal(sg.sgBackYear(1.2, null), 0);
  // A loss in the wait goes back to before the wells closed.
  assert.equal(sg.sgBackYear(230, 17), 14);
});

test('a loss names its cause and the time as the year line shows it', () => {
  const site = { years: 25, target: 9 };
  for (const cause of ['fault-pressure', 'fault-co2', 'old-well', 'licence', 'time']) {
    const { text, tip } = sg.sgLossText(cause, 6.5, null, site);
    plain(text);
    plain(tip);
  }
  assert.match(sg.sgLossText('licence', 0.4, null, site).text, /in the first year/);
  assert.match(sg.sgLossText('licence', 6.5, null, site).text, /after 6 years\./);
  assert.match(sg.sgLossText('old-well', 230, 17, site).text, /213 years after the wells closed/);
  assert.match(sg.sgLossText('time', 25, null, site).text, /9 Mt/);
});

test('one message line: a warning comes before the advice of the phase', () => {
  const base = { status: 'ready', phase: 'inject', playing: true, co2Wells: 1, anyWells: 1, flowing: true, faultWarn: null, wellWarn: null, nearest: null };
  const say = change => {
    const message = sg.sgMessage({ ...base, ...change });
    plain(message.text);
    return message;
  };
  assert.match(say({ phase: 'plan', co2Wells: 0, anyWells: 0, playing: false }).text, /^Tap the block to drill your first well\.$/);
  assert.match(say({ faultWarn: 91, wellWarn: { name: 'B', pct: 88 } }).text, /fault is at 91 %/);
  assert.equal(say({ wellWarn: { name: 'B', pct: 88 } }).tone, 'warn');
  assert.match(say({ nearest: { kind: 'old-well', distance: 500 } }).text, /500 m from an old well/);
  assert.match(say({ reached: true }).text, /Stop now, or go on/);
  assert.match(say({ playing: false }).text, /Paused/);
  assert.match(say({ flowing: false }).text, /No CO₂ flows/);
  assert.match(say({ allClosed: true }).text, /All wells are closed/);
  assert.match(say({ phase: 'wait' }).text, /only watch/);
  assert.match(say({ preview: true }).text, /A real site has no way back/);
  assert.match(say({ status: 'error' }).text, /model stopped/);
  say({ phase: 'failed', cause: 'time' });
  say({ phase: 'failed', cause: 'licence' });
  say({ phase: 'done' });
});

test('each free place takes a well, and the wells stand apart', () => {
  for (const site of StorageGame.SITES) {
    const game = StorageGame.create(site.id);
    const wells = [];
    for (const kind of Array(site.maxWells).fill('co2').concat(site.relief ? ['water'] : [])) {
      const places = sg.sgFreePlaces(game.geometry, wells, kind);
      assert.ok(places.length, `${site.id}: no free place`);
      const result = game.addWell({ x: places[0].x, y: places[0].y, kind });
      assert.equal(result.ok, true, `${site.id}: ${result.reason}`);
      for (const other of wells) assert.ok(Math.hypot(other.x - places[0].x, other.y - places[0].y) >= 2000, `${site.id}: two wells are close`);
      wells.push(game.frame().wells.at(-1));
    }
  }
});

test('a well place in words, and the nearest danger', () => {
  const fault = geometryOf('fault');
  assert.equal(sg.sgNearestHazard(fault, 100, 6000).kind, 'fault');
  assert.match(sg.sgPlaceText(fault, 10125, 6125), /10\.1 km east and 6\.1 km north of the corner, .* from the fault/);
  assert.deepEqual(sg.sgSnap(fault, 1, 1), { x: fault.dx / 2, y: fault.dy / 2 });
  // Each reason of the engine has its own sentence. The page sends no rate that is not a number.
  const reasons = [...read('storage-game-engine.js').matchAll(/(?:fail\(|return )'(phase|too-many|outside|on-hazard|on-well|fixed|closed|rate|no-well|target)'/g)].map(match => match[1]);
  assert.ok(reasons.length >= 9, String(reasons));
  for (const reason of new Set(reasons)) {
    for (const site of StorageGame.SITES) plain(sg.sgRefusal(reason, site, 'co2'));
    if (reason !== 'rate') assert.notEqual(sg.sgRefusal(reason, StorageGame.SITES[0]), sg.sgRefusal('unknown', StorageGame.SITES[0]), reason);
  }
  assert.match(sg.sgRefusal('too-many', StorageGame.SITES[4], 'water'), /one relief well/);
});

test('the best result: more marks first, then more CO₂, and bad storage does no harm', () => {
  const two = { marks: [true, true, false], mt: 30 };
  assert.equal(sg.sgBetter({ marks: [true, true, true], mt: 20 }, two), true);
  assert.equal(sg.sgBetter({ marks: [true, false, true], mt: 29 }, two), false);
  assert.equal(sg.sgBetter(two, undefined), true);
  assert.deepEqual(sg.sgReadBest({ getItem: () => '{"dome":{"marks":[true],"mt":2},"box":5}' }), { dome: { marks: [true], mt: 2 } });
  assert.deepEqual(sg.sgReadBest({ getItem: () => 'not JSON' }), {});
  assert.deepEqual(sg.sgReadBest({ getItem: () => { throw new Error('blocked'); } }), {});
});

test('each mark of a result has one sentence', () => {
  const site = { target: 5, extra: { kind: 'amount', value: 9, text: 'Store 9 Mt or more.' } };
  const lines = sg.sgVerdicts({ marks: [true, false, false], trips: 2, mt: 6.25, co2Wells: 1, still: 0.5 }, site);
  lines.forEach(plain);
  assert.match(lines[0], /You stored 5 Mt/);
  assert.match(lines[1], /2 times/);
  assert.match(lines[2], /Not this time: Store 9 Mt or more\. You stored 6\.3 Mt\./);
  // A mark that the player got is in the past tense.
  for (const extra of [{ kind: 'wells', value: 1 }, { kind: 'wells', value: 2 }, { kind: 'amount', value: 9 }, { kind: 'still', value: 0.8 }]) {
    const done = sg.sgVerdicts({ marks: [true, true, true], trips: 0, mt: 10, co2Wells: 1, still: 0.9 }, { target: 5, extra: { ...extra, text: 'Do it.' } });
    done.forEach(plain);
    assert.doesNotMatch(done[2], /^(Use|Store)\b/);
  }
});

// ------------------------------------------------------------------ the game state

// A small copy of a site: a low target and a short time.
const small = (id, changes) => ({ ...StorageGame.SITES.find(site => site.id === id), target: 1, years: 3, waitYears: 4, ...changes });

// The clock, the storage and the worker of a browser, in memory. The worker is the real worker file.
const browser = (changes = {}) => {
  const workerSource = read('storage-game-worker.js');
  const state = { time: 0, id: 0, frames: new Map(), timers: new Map(), workers: [], sent: [], inbox: [], saved: {} };
  const env = {
    createWorker: () => {
      const worker = { onmessage: null, onerror: null, dead: false };
      const self = { postMessage: data => { if (!worker.dead) state.inbox.push([worker, structuredClone(data)]); } };
      const engine = { create: id => StorageGame.create(typeof id === 'string' ? small(id, changes) : id) };
      new Function('self', 'importScripts', 'StorageGame', workerSource)(self, () => {}, engine);
      worker.postMessage = data => {
        state.sent.push(data);
        self.onmessage({ data: structuredClone(data) });
      };
      worker.terminate = () => { worker.dead = true; };
      state.workers.push(worker);
      return worker;
    },
    requestFrame: callback => {
      state.frames.set(++state.id, callback);
      return state.id;
    },
    cancelFrame: id => state.frames.delete(id),
    later: (callback, ms) => {
      state.timers.set(++state.id, { callback, at: state.time + ms });
      return state.id;
    },
    cancelLater: id => state.timers.delete(id),
    now: () => state.time,
    storage: { getItem: key => state.saved[key] ?? null, setItem: (key, value) => { state.saved[key] = value; } }
  };
  const game = sg.sgMakeGame(env);
  let ui = game.state();
  game.connect(next => { ui = next; }, () => {});

  // One screen frame: the answers of the worker arrive, then the timers and the animation frames run.
  const tick = (ms = 20) => {
    state.time += ms;
    for (const [worker, data] of state.inbox.splice(0)) if (!worker.dead) worker.onmessage({ data });
    for (const [id, timer] of state.timers) {
      if (timer.at <= state.time) {
        state.timers.delete(id);
        timer.callback();
      }
    }
    const frames = [...state.frames.values()];
    state.frames.clear();
    frames.forEach(callback => callback(state.time));
  };
  const settle = () => {
    for (let i = 0; i < 6; i++) tick(1);
  };
  const until = (check, limit = 4000) => {
    for (let i = 0; i < limit; i++) {
      if (check(ui)) return;
      tick();
    }
    throw new Error(`the game did not get there: ${ui.phase}, ${ui.message.text}`);
  };
  const quiet = () => {
    const sent = state.sent.length;
    for (let i = 0; i < 20; i++) tick();
    assert.equal(state.frames.size, 0, 'no animation frame waits');
    assert.equal(state.sent.length, sent, 'no message to the worker');
  };
  return { game, state, tick, settle, until, quiet, get ui() { return ui; } };
};

const openSite = (changes, id = 'dome') => {
  const world = browser(changes);
  world.game.begin(id);
  world.until(ui => ui.status === 'ready');
  return world;
};
const drillOne = world => {
  world.game.drill(9875, 6125);
  world.settle();
  assert.equal(world.ui.wells.length, 1);
  return world.ui.wells[0].id;
};

test('the worker opens the site and nothing runs while the player plans', () => {
  const world = openSite();
  assert.equal(world.ui.phase, 'plan');
  assert.equal(world.ui.message.key, 'empty');
  assert.deepEqual(world.state.sent[0], { type: 'open', site: 'dome', id: 1 });
  world.quiet();
});

test('a full game: drill, inject, stop, wait, result, best result', () => {
  const world = openSite();
  const id = drillOne(world);
  world.game.setRate(id, 1.2);
  world.settle();
  assert.equal(world.ui.wells[0].asked, 1.2);
  world.game.start();
  world.until(ui => ui.canStop);
  assert.equal(world.ui.playing, true);
  assert.match(world.ui.message.text, /Stop now|Lower|Slow down/);
  world.game.stop();
  world.until(ui => ui.result);
  assert.equal(world.ui.phase, 'done');
  assert.deepEqual(world.ui.result.marks, [true, true, true]);
  assert.ok(world.ui.result.mt >= 1);
  const best = JSON.parse(world.state.saved[sg.SG_STORE]);
  assert.deepEqual(best.dome.marks, [true, true, true]);
  world.quiet();
});

test('pause, a hidden tab and a game out of view stop the loop and the messages', () => {
  const world = openSite({ years: 12, target: 50 });
  drillOne(world);
  world.game.start();
  world.until(ui => world.game.values().time > 1);
  world.game.pause();
  world.settle();
  world.quiet();
  const paused = world.game.values().time;
  world.game.play();
  world.until(() => world.game.values().time > paused + 1);
  for (const reason of ['tab', 'view']) {
    world.game.suspend(reason, true);
    world.settle();
    world.quiet();
    const held = world.game.values().time;
    world.game.suspend(reason, false);
    world.until(() => world.game.values().time > held);
  }
});

test('too little CO₂ in time is a loss, and the player can go back', () => {
  const world = openSite({ years: 5, target: 50 });
  const id = drillOne(world);
  world.game.start();
  world.game.setSpeed(true);
  world.until(ui => ui.loss);
  assert.equal(world.ui.loss.cause, 'time');
  assert.equal(world.ui.playing, false);
  world.quiet();
  world.game.goBack();
  world.until(ui => !ui.loss && ui.phase === 'inject');
  assert.ok(Math.abs(world.game.values().time - 2) < 1e-6, 'three years before');
  assert.match(world.ui.message.text, /You are back at year 2/);
  world.game.restart();
  world.until(ui => ui.phase === 'plan');
  assert.equal(world.ui.wells[0].id, id);
  assert.equal(world.ui.wells[0].canMove, true);
});

test('a look at an earlier year changes nothing until the player acts', () => {
  const world = openSite({ years: 8, target: 50 });
  const id = drillOne(world);
  world.game.start();
  world.until(() => world.game.values().time > 4.3);
  world.game.lookAt(0.72 * 2 / 8);
  world.settle();
  assert.equal(world.ui.preview, true);
  assert.equal(world.game.values().time, 2);
  world.game.lookLatest();
  assert.ok(world.game.values().time > 4);
  world.game.lookStep(-1);
  world.game.lookStep(-1);
  assert.ok(world.game.values().time < 4);
  world.game.lookAt(0.72 * 2 / 8);
  // A new rate goes on from the year that the player looks at.
  world.game.setRate(id, 0.5);
  // The stored year shows at once, also before the worker answers.
  assert.equal(world.game.values().time, 2);
  world.settle();
  assert.equal(world.game.values().time, 2);
  assert.equal(world.ui.wells[0].asked, 0.5);
  assert.match(world.ui.message.text, /back at year 2/);
});

test('a broken worker gives a message, and the site starts again with the planned wells', () => {
  const world = openSite();
  const id = drillOne(world);
  world.game.setRate(id, 0.7);
  world.settle();
  const before = world.ui.wells[0];
  world.state.workers[0].onerror({ preventDefault() {} });
  assert.equal(world.ui.status, 'error');
  assert.match(world.ui.message.text, /The model stopped/);
  world.quiet();
  world.game.retry();
  world.until(ui => ui.status === 'ready' && ui.wells.length === 1 && ui.wells[0].asked === 0.7);
  assert.equal(world.state.workers.length, 2);
  assert.deepEqual([world.ui.wells[0].x, world.ui.wells[0].y], [before.x, before.y]);
});

test('a worker that gives no answer is broken after 15 s', () => {
  const world = browser();
  world.game.begin('dome');
  world.state.inbox.length = 0;
  for (let i = 0; i < 25; i++) world.tick(1000);
  assert.equal(world.ui.status, 'error');
});

test('a tap on a place that takes no well gives the reason', () => {
  const world = openSite();
  world.game.drill(100, 100);
  world.settle();
  assert.equal(world.ui.wells.length, 0);
  assert.equal(world.ui.message.text, 'Keep the wells inside the licence line.');
});

// ------------------------------------------------------------------ files

test('the page loads its bundle after React and takes no script from another server', () => {
  const html = read('storage-game.html');
  const scripts = [...html.matchAll(/<script defer src="([^"]+)"/g)].map(match => match[1].split('?')[0]);
  assert.deepEqual(scripts, ['./assets/storage-map/react-18.3.1.min.js', './assets/storage-map/react-dom-18.3.1.min.js', './storage-game-bundle.js', './bundle.js']);
  assert.doesNotMatch(html, /<script[^>]+src="https?:/);
  assert.match(html, /<html lang="en" class="site-game">/);
  assert.match(html, /<title>Run the storage site: a CO₂ storage game<\/title>/);
  assert.match(html, /data-page="storage-game"/);
});

test('the build makes the bundle from the picture and the page, without the engine', () => {
  assert.match(read('build.js'), /const storageGameFiles = \['storage-game-view\.js', 'StorageGamePage\.jsx'\];/);
  const bundle = read('storage-game-bundle.js');
  assert.match(bundle, /StorageGamePage/);
  assert.match(bundle, /StorageGameView/);
  assert.doesNotMatch(bundle, /ve2d-model\.js\b|const SITES=deepFreeze/);
  assert.match(read('App.jsx'), /sitePage === 'storage-game' && typeof StorageGamePage === 'function'/);
  assert.equal(sg.SG_WORKER.split('?')[0], './storage-game-worker.js');
});

test('each top-level name of the page starts with sg, Sg or SG_', () => {
  const names = [...page.matchAll(/^const (\w+)\b/gm)].map(match => match[1]);
  assert.ok(names.length > 40);
  for (const name of names) assert.match(name, /^(sg|Sg|SG_)|^StorageGamePage$/, name);
});

test('the page says what is real, links the 90 % rule and leaves out what the spec leaves out', () => {
  assert.ok(page.includes('https://www.ecfr.gov/current/title-40/chapter-I/subchapter-D/part-146/subpart-H/section-146.88'));
  assert.ok(page.includes('The permeability of the rock changes from place to place. The field is made up.'));
  assert.ok(page.includes('Mt means million tonnes.'));
  assert.doesNotMatch(page, /methane|natural gas|three phase|the first game/i);
});
