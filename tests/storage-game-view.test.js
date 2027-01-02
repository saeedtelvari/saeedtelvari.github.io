// The picture of the storage game: the pure parts, and the view with stand-ins for the canvas.
const test = require('node:test');
const assert = require('node:assert/strict');
const View = require('../storage-game-view.js');
const V = View.internals;

const LX = 20000, LY = 12000, NX = 80, NY = 48;

// A wide dome on a gentle slope. A fault is a straight step: the down side gets the throw.
const makeGeometry = ({ relief = 90, dip = 20, faultDown = null, throwM = 40, oldWells = [] } = {}) => {
  const fault = faultDown ? { line: [13000, -1000, 14000, 13000], throw: throwM, limitBar: 30 } : null;
  const onDownSide = (x, y) => {
    if (!fault) return false;
    const [x0, y0, x1, y1] = fault.line;
    const east = (x - x0) * (y1 - y0) - (y - y0) * (x1 - x0) > 0;
    return faultDown === 'east' ? east : !east;
  };
  const depth = (x, y) => 1300 + dip * x / LX - relief * Math.exp(-0.5 * (((x - 9000) / 4000) ** 2 + ((y - 6500) / 2800) ** 2)) + (onDownSide(x, y) ? throwM : 0);
  const grid = (nx, ny, x0, y0, x1, y1, f) => {
    const values = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) values[j * nx + i] = f(x0 + (x1 - x0) * i / (nx - 1), y0 + (y1 - y0) * j / (ny - 1));
    return values;
  };
  return {
    id: 'test', lx: LX, ly: LY, nx: NX, ny: NY, dx: LX / NX, dy: LY / NY,
    top: { nx: 241, ny: 145, values: grid(241, 145, 0, 0, LX, LY, depth) },
    thick: { nx: 241, ny: 145, values: grid(241, 145, 0, 0, LX, LY, () => 40) },
    around: { x0: -12000, y0: -9000, x1: 32000, y1: 21000, nx: 89, ny: 61, values: grid(89, 61, -12000, -9000, 32000, 21000, depth) },
    faults: fault ? [fault] : [], licence: [1000, 1000, 19000, 11000], oldWells, closed: false, wellLimitBar: 64, site: { id: 'test' }
  };
};

const makeFrame = ({ time = 5, rate = 1, phase = 'inject', wells = true } = {}) => {
  const h = new Float32Array(NX * NY), trail = new Float32Array(NX * NY), p = new Float32Array(NX * NY);
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) {
      const r = Math.hypot(i - 32, j - 24);
      h[j * NX + i] = Math.max(0, 12 - 2 * r);
      p[j * NX + i] = Math.max(0, 30 - r);
    }
  }
  return {
    phase, time, h, trail, p,
    wells: wells ? [{ id: 1, name: 'A', kind: 'co2', x: 8125, y: 6125, rate, asked: rate, canMove: false }] : [],
    faults: [], events: []
  };
};

const SIZES = [[1000, 640], [1440, 900], [390, 300], [320, 260], [700, 900]];

test('depth maps to height: deeper is lower, the stretch is 15 and a long slope gets less', () => {
  const dome = V.makeSurface(makeGeometry());
  assert.equal(dome.stretch, 15);
  assert.ok(dome.zOf(dome.minDepth) > dome.zOf(dome.maxDepth));
  assert.ok(Math.abs((dome.zOf(1200) - dome.zOf(1300)) - 1.5) < 1e-9, '100 m of depth is 1.5 km on the screen');
  assert.ok(dome.zTop > dome.zMax + 2, 'the layers above have room');
  assert.ok(dome.zBase < dome.zMin - 40 * 15 / 1000 - 1, 'the base is below the reservoir');
  const slope = V.makeSurface(makeGeometry({ relief: 0, dip: 350 }));
  assert.ok(slope.stretch < 10 && slope.stretch >= 8);
});

test('the layers of one column stay in order and below the sea floor', () => {
  for (const geometry of [makeGeometry(), makeGeometry({ relief: 0, dip: 350 }), makeGeometry({ faultDown: 'east' })]) {
    const s = V.makeSurface(geometry);
    for (let x = 0; x <= LX; x += 500) {
      for (const y of [0, 6500, LY]) {
        const floor = s.zAt(x, y);
        const H = s.horizons(x, y, floor, x / 1000, (x - s.crest.x) / 1000);
        assert.equal(H.length, 9);
        assert.ok(H[0] > s.zBase, 'the salt base is above the block base');
        for (let k = 1; k < H.length; k++) assert.ok(H[k] > H[k - 1], `boundary ${k} at ${x}, ${y}`);
        assert.ok(H[8] < s.zTop);
      }
    }
  }
});

test('a fault is a clean step in the surface and in the mesh', () => {
  const geometry = makeGeometry({ faultDown: 'east' });
  const s = V.makeSurface(geometry);
  const f = s.faults[0];
  const west = s.depthAt(f.mx - 5, f.my), east = s.depthAt(f.mx + 5, f.my);
  assert.ok(Math.abs(east - west - 40) < 2, `the step is ${(east - west).toFixed(1)} m`);
  const mesh = V.floorMesh(s, geometry);
  assert.ok(mesh.walls.length > 100, 'the step has a wall');
  assert.ok(mesh.vertices.every(Number.isFinite));
  const count = mesh.vertices.length / mesh.stride;
  assert.ok(mesh.indices.every(i => i < count));
  const faces = V.faceMeshes(s, mesh.walls);
  assert.ok(faces.vertices.every(Number.isFinite));
});

test('the camera looks from the side that shows the wall of the step', () => {
  assert.equal(V.makeSurface(makeGeometry({ faultDown: 'east' })).turn, -24);
  assert.equal(V.makeSurface(makeGeometry({ faultDown: 'west' })).turn, 24);
  assert.equal(V.makeSurface(makeGeometry()).turn, 24);
});

test('project and pick are inverse for both cameras at several sizes', () => {
  for (const geometry of [makeGeometry(), makeGeometry({ faultDown: 'east' }), makeGeometry({ faultDown: 'west' }), makeGeometry({ relief: 0, dip: 350 })]) {
    const s = V.makeSurface(geometry);
    for (const [width, height] of SIZES) {
      for (const [az, el] of [[s.turn, 48], [0, 90]]) {
        const camera = V.makeCamera(s, az, el, width, height);
        let checked = 0;
        for (let x = 40; x < LX; x += 830) {
          for (let y = 40; y < LY; y += 710) {
            // A point close to a step can hide behind it.
            if (s.faults.some(f => Math.abs(s.sideOf(f, x, y)) < 900)) continue;
            const at = V.projectPoint(s, camera, x, y, 'top');
            assert.ok(at.visible, `${x}, ${y} is off the canvas at ${width} x ${height}`);
            const back = V.pickPoint(s, camera, at.left, at.top);
            assert.ok(back, `no pick for ${x}, ${y} at ${width} x ${height}, el ${el}`);
            assert.ok(Math.hypot(back.x - x, back.y - y) < 3, `${x}, ${y} came back as ${back.x}, ${back.y}`);
            checked++;
          }
        }
        assert.ok(checked > 200);
      }
    }
  }
});

test('the whole block is on the canvas, and pick gives null outside the reservoir top', () => {
  const s = V.makeSurface(makeGeometry());
  for (const [width, height] of SIZES) {
    const camera = V.makeCamera(s, 24, 48, width, height);
    for (const x of [-LX / 2000, LX / 2000 + 0.6]) {
      for (const y of [-LY / 2000, LY / 2000 + 0.6]) {
        for (const z of [s.zBase, s.zTop]) {
          const [left, top] = camera.toScreen([x, y, z]);
          assert.ok(left >= 0 && left <= width && top >= 0 && top <= height);
        }
      }
    }
    assert.equal(V.pickPoint(s, camera, 1, 1), null);
    assert.equal(V.pickPoint(s, camera, width - 1, height - 1), null);
    // Just below the front edge of the floor is a cut face, not the reservoir top.
    const edge = V.projectPoint(s, camera, 10000, 0, 'top');
    assert.equal(V.pickPoint(s, camera, edge.left, edge.top + 6), null);
    assert.ok(V.pickPoint(s, camera, edge.left, edge.top - 6));
    const roof = V.projectPoint(s, camera, 9000, 6000, 'roof');
    const top = V.projectPoint(s, camera, 9000, 6000, 'top');
    assert.ok(roof.top < top.top && Math.abs(roof.left - top.left) < 1e-6, 'a well hangs straight down');
  }
});

test('the canvas has one pixel for each pixel of the screen', () => {
  for (const [width, height] of [[1920, 1080], [390, 300], [2560, 1440]]) {
    for (const dpr of [1, 1.5, 2, 3]) assert.equal(V.renderScale(width, height, dpr), dpr);
  }
  const { canvas } = stubCanvas(true);
  const view = View.create(canvas, { lite: 1 });
  view.setGeometry(makeGeometry());
  view.resize(1400, 900, 2);
  assert.deepEqual([canvas.width, canvas.height], [2800, 1800]);
  view.destroy();
});

test('a picture that is larger than the graphics card can draw gets smaller and keeps its shape', () => {
  const { canvas } = stubCanvas(true, { getParameter: () => 2048 });
  const view = View.create(canvas, {});
  view.setGeometry(makeGeometry());
  view.resize(1400, 900, 2);
  assert.equal(canvas.width, 2048);
  assert.ok(Math.abs(canvas.width / canvas.height - 1400 / 900) < 0.01);
  view.destroy();
});

test('wells take the position from the newest list and the rate from the frame', () => {
  const frame = makeFrame({ rate: 0 }), next = makeFrame({ rate: 1.5 });
  const list = [{ id: 1, x: 500, y: 700 }, { id: 2, x: 900, y: 900, kind: 'water' }];
  const still = V.mergeWells(list, frame, next, 0, 2);
  assert.deepEqual(still.map(w => [w.x, w.rate, w.kind, w.chosen]), [[500, 0, 'co2', false], [900, 0, 'water', true]]);
  assert.equal(V.mergeWells(list, frame, next, 0.5, null)[0].rate, 1.5);
  assert.equal(V.mergeWells(null, frame, null, 0, 1)[0].x, 8125);
});

test('the leak starts where the CO2 meets the fault', () => {
  const geometry = makeGeometry({ faultDown: 'east' });
  const s = V.makeSurface(geometry);
  const h = new Float32Array(NX * NY);
  assert.equal(V.leakPlaces(s, geometry, h), null);
  for (let j = 20; j < 28; j++) for (let i = 52; i < 56; i++) h[j * NX + i] = 3;
  const found = V.leakPlaces(s, geometry, h);
  assert.equal(found.fault, 0);
  const f = s.faults[0];
  for (const km of found.at) {
    const y = f.y0 + (f.y1 - f.y0) * km * 1000 / (2 * f.half);
    assert.ok(y > 4500 && y < 7500, `a leak at y ${y.toFixed(0)}`);
  }
});

// ------------------------------------------------------------------ the view with stand-ins

const stubCanvas = (gl, own = {}) => {
  const calls = { draws: 0, deleted: 0 };
  const listeners = {};
  const flat = new Proxy({}, {
    get: (store, name) => {
      if (name in store) return store[name];
      if (name === 'createLinearGradient') return () => ({ addColorStop() {} });
      return () => { if (name === 'clearRect') calls.draws++; };
    },
    set: (store, name, value) => { store[name] = value; return true; }
  });
  const webgl = new Proxy({}, {
    get: (_, name) => {
      if (/^[A-Z_0-9]+$/.test(name)) return name;
      if (own[name]) return own[name];
      if (name === 'drawingBufferWidth') return canvas.width;
      if (name === 'drawingBufferHeight') return canvas.height;
      return (...args) => {
        // Each picture starts with one copy of the static picture to the canvas.
        if (name === 'blitFramebuffer') calls.draws++;
        if (name.startsWith('delete')) calls.deleted++;
        if (name === 'getProgramParameter') return args[1] === 'LINK_STATUS' ? true : 0;
        if (name === 'isContextLost') return false;
        return name.startsWith('create') ? {} : undefined;
      };
    }
  });
  const canvas = {
    width: 300, height: 150,
    getContext: type => (type === '2d' ? flat : gl ? webgl : null),
    addEventListener: (type, f) => { listeners[type] = f; },
    removeEventListener: type => { delete listeners[type]; }
  };
  return { canvas, calls, listeners };
};

test('without WebGL2, or with lite 2, the view draws the map from above', () => {
  for (const [gl, options] of [[false, {}], [true, { force2d: true }], [true, { lite: 2 }]]) {
    const { canvas, calls } = stubCanvas(gl);
    const view = View.create(canvas, options);
    assert.equal(view.kind, 'canvas');
    view.setGeometry(makeGeometry({ faultDown: 'east', oldWells: [{ x: 5000, y: 5000 }] }));
    assert.equal(calls.draws, 0, 'no size yet, so no picture');
    view.resize(1000, 640, 1);
    view.setFrame(makeFrame(), null, 0);
    assert.ok(calls.draws >= 2);
    const at = view.project(4000, 9000, 'top');
    const back = view.pick(at.left, at.top);
    assert.ok(Math.hypot(back.x - 4000, back.y - 9000) < 3);
    const above = view.project(4000, 9500, 'top');
    assert.ok(above.top < at.top && Math.abs(above.left - at.left) < 1e-6, 'north is up');
    assert.equal(view.pick(1, 1), null);
    view.destroy();
  }
});

test('the block stays in each picture when the browser clears the screen buffer late', () => {
  // After each shown picture Chrome owes the screen buffer a clear. It comes with the next clear
  // or draw to any buffer, but not with a copy.
  const screen = { owed: false, block: false, target: null };
  const late = () => { if (screen.owed) Object.assign(screen, { owed: false, block: false }); };
  const { canvas } = stubCanvas(true, {
    bindFramebuffer: (kind, buffer) => { if (kind !== 'READ_FRAMEBUFFER') screen.target = buffer; },
    clear: () => { late(); if (!screen.target) screen.block = false; },
    drawArrays: late,
    drawElements: late,
    blitFramebuffer: () => { if (!screen.target) screen.block = true; }
  });
  const view = View.create(canvas, {});
  view.setGeometry(makeGeometry());
  view.resize(1000, 640, 1);
  const frame = makeFrame(), next = makeFrame({ time: 5 + 1 / 12 });
  const wells = [{ id: 1, x: 500, y: 700 }, { id: 2, x: 900, y: 900 }];
  const changes = {
    'a frame': () => view.setFrame(frame, next, 0.25),
    'other wells': () => view.setWells(wells, 1),
    'another selected well': () => view.setWells(wells, 2),
    'a later moment': () => view.setFrame(frame, next, 0.5),
    'another size': () => view.resize(900, 640, 1)
  };
  for (const [name, change] of Object.entries(changes)) {
    screen.owed = true;
    change();
    assert.equal(screen.owed, false, `${name} makes a picture`);
    assert.equal(screen.block, true, `the block is in the picture after ${name}`);
  }
  view.destroy();
});

test('it draws only when something changed', () => {
  for (const gl of [true, false]) {
    const { canvas, calls } = stubCanvas(gl);
    const view = View.create(canvas, {});
    assert.equal(view.kind, gl ? 'webgl' : 'canvas');
    view.setGeometry(makeGeometry());
    view.resize(1000, 640, 2);
    const frame = makeFrame(), next = makeFrame({ time: 5 + 1 / 12 });
    view.setFrame(frame, next, 0.25);
    view.setWells(frame.wells, 1);
    const before = calls.draws;
    view.draw();
    view.draw();
    view.setFrame(frame, next, 0.25);
    view.resize(1000, 640, 2);
    view.setLayers({ pressure: true });
    view.setCamera('block', true);
    assert.equal(calls.draws, before);
    view.setFrame(frame, next, 0.5);
    assert.equal(calls.draws, before + 1);
    view.setLayers({ pressure: false });
    assert.equal(calls.draws, before + 2);
    view.destroy();
    view.setFrame(makeFrame(), null, 0);
    assert.equal(calls.draws, before + 2, 'nothing after destroy');
    if (gl) assert.ok(calls.deleted > 10, 'destroy frees the GPU objects');
  }
});

test('a lost context reports one time and stops the drawing', () => {
  const { canvas, calls, listeners } = stubCanvas(true);
  let lost = 0;
  const view = View.create(canvas, { onLost: () => { lost++; } });
  view.setGeometry(makeGeometry());
  view.resize(800, 500, 1);
  const before = calls.draws;
  const event = { preventDefault() {} };
  listeners.webglcontextlost(event);
  listeners.webglcontextlost(event);
  view.setFrame(makeFrame(), null, 0);
  assert.equal(lost, 1);
  assert.equal(calls.draws, before);
  view.destroy();
});

test('a lost game draws with reduced motion, and a rewind clears it', () => {
  const { canvas, calls } = stubCanvas(true);
  const view = View.create(canvas, { reduced: true });
  view.setGeometry(makeGeometry({ faultDown: 'east' }));
  view.resize(1000, 640, 1);
  for (const cause of ['fault-co2', 'fault-pressure', 'old-well', 'licence', 'time']) {
    const frame = { ...makeFrame({ phase: 'failed' }), faults: [{ bar: 31, ratio: 1.02, distance: 0 }], events: [{ type: 'lost', cause }] };
    const before = calls.draws;
    view.setFrame(frame, null, 0);
    assert.ok(calls.draws > before, cause);
    view.setCamera('above', true);
    view.setCamera('block', true);
    view.setFrame(makeFrame(), null, 0);
  }
  view.destroy();
});

// Animation frames that the test runs one at a time.
const withFrames = body => {
  const queue = new Map();
  let id = 0;
  globalThis.requestAnimationFrame = f => { queue.set(++id, f); return id; };
  globalThis.cancelAnimationFrame = n => { queue.delete(n); };
  const run = (count = 1) => {
    for (let k = 0; k < count; k++) {
      const now = [...queue];
      queue.clear();
      for (const [, f] of now) f();
    }
  };
  try { body(run, queue); } finally {
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
  }
};

// A driver with the parallel compile extension. It is ready when the test says so.
const slowDriver = () => {
  const driver = { done: false, lost: false, ok: true, linked: 0, asked: [] };
  driver.own = {
    getExtension: name => (name === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: 'DONE' } : null),
    linkProgram: () => { driver.linked++; },
    isContextLost: () => driver.lost,
    getProgramParameter: (program, what) => {
      driver.asked.push(what);
      if (what === 'DONE') return driver.done;
      return what === 'LINK_STATUS' ? driver.ok : 0;
    }
  };
  return driver;
};

const fill = view => {
  view.setGeometry(makeGeometry({ faultDown: 'east' }));
  view.resize(1000, 640, 1);
  view.setFrame(makeFrame(), null, 0);
  view.setWells(makeFrame().wells, 1);
  view.setCamera('above', false);
  view.setCamera('block', false);
};

test('the picture waits for the shader programs, and no status is read before their end', () => {
  withFrames(run => {
    const driver = slowDriver();
    const { canvas, calls } = stubCanvas(true, driver.own);
    const view = View.create(canvas, {});
    assert.equal(driver.linked, 11, 'all links start at once');
    assert.equal(view.kind, 'webgl');
    fill(view);
    const at = view.project(4000, 9000, 'top');
    assert.ok(view.pick(at.left, at.top), 'project and pick work before the picture');
    run(5);
    assert.equal(calls.draws, 0);
    assert.ok(!driver.asked.includes('LINK_STATUS'));
    driver.done = true;
    run();
    assert.equal(calls.draws, 1);
    view.setFrame(makeFrame({ time: 6 }), null, 0);
    assert.equal(calls.draws, 2);
    view.destroy();
  });
});

test('destroy and a lost context are safe while the programs compile', () => {
  withFrames((run, queue) => {
    const first = slowDriver();
    const a = stubCanvas(true, first.own);
    let view = View.create(a.canvas, {});
    fill(view);
    view.destroy();
    assert.equal(queue.size, 0, 'the wait stops');
    assert.ok(a.calls.deleted >= 6, 'the programs are deleted');
    first.done = true;
    run(3);
    assert.equal(a.calls.draws, 0);

    for (const withEvent of [true, false]) {
      const driver = slowDriver();
      const { canvas, calls, listeners } = stubCanvas(true, driver.own);
      let lost = 0;
      view = View.create(canvas, { onLost: () => { lost++; } });
      fill(view);
      run(2);
      driver.lost = true;
      driver.done = true;
      if (withEvent) listeners.webglcontextlost({ preventDefault() {} });
      run(3);
      assert.equal(lost, 1);
      assert.equal(calls.draws, 0);
      assert.equal(queue.size, 0);
      view.destroy();
    }
  });
});

test('a program that does not link reports a lost picture one time', () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    withFrames((run, queue) => {
      const driver = slowDriver();
      driver.ok = false;
      driver.done = true;
      const { canvas, calls } = stubCanvas(true, driver.own);
      let lost = 0;
      const view = View.create(canvas, { onLost: () => { lost++; } });
      fill(view);
      run(3);
      assert.equal(lost, 1);
      assert.equal(calls.draws, 0);
      assert.equal(queue.size, 0);
      view.destroy();
    });
  } finally { console.warn = warn; }
});

test('without the extension, the programs start in different frames', () => {
  withFrames(run => {
    const driver = slowDriver();
    driver.own.getExtension = () => null;
    driver.own.getSyncParameter = () => 'SIGNALED';
    const { canvas, calls } = stubCanvas(true, driver.own);
    const view = View.create(canvas, {});
    fill(view);
    const counts = [];
    for (let k = 0; k < 6; k++) {
      run();
      counts.push(driver.linked);
    }
    assert.deepEqual(counts, [1, 2, 3, 4, 5, 6]);
    assert.ok(!driver.asked.includes('LINK_STATUS'), 'no status in the frames of the links');
    run(60);
    assert.equal(driver.asked.filter(what => what === 'LINK_STATUS').length, 11);
    assert.equal(calls.draws, 1);
    view.destroy();
  });
});


// ------------------------------------------------------------------ the parts for speed

test('without the compile extension, no status is read before the card process ends the links', () => {
  withFrames(run => {
    const order = [];
    const driver = { done: false };
    const { canvas, calls } = stubCanvas(true, {
      linkProgram: () => order.push('link'),
      detachShader: () => order.push('detach'),
      fenceSync: () => { order.push('fence'); return {}; },
      getSyncParameter: () => (driver.done ? 'SIGNALED' : 'UNSIGNALED'),
      getProgramParameter: (program, what) => { order.push(what); return what === 'LINK_STATUS'; }
    });
    const view = View.create(canvas, {});
    fill(view);
    run(30);
    assert.equal(calls.draws, 0);
    assert.equal(order.filter(x => x === 'link').length, 11);
    assert.equal(order.filter(x => x === 'detach').length, 22, 'two shaders of each program');
    assert.ok(order.lastIndexOf('link') < order.indexOf('detach'));
    assert.ok(order.lastIndexOf('detach') < order.indexOf('fence'), 'the links end before the fence');
    assert.equal(order.filter(x => x === 'fence').length, 1);
    assert.ok(!order.includes('LINK_STATUS'), 'the fence has not passed yet');
    driver.done = true;
    run(3);
    assert.equal(calls.draws, 1);
    view.destroy();
  });
});

test('no program has two outputs: the browser would build it a second time at the first draw', () => {
  const sources = [];
  const { canvas } = stubCanvas(true, { shaderSource: (shader, source) => sources.push(source) });
  View.create(canvas, {}).destroy();
  const fragments = sources.filter(source => !source.includes('gl_Position'));
  assert.equal(fragments.length, 11);
  for (const source of fragments) assert.equal(source.match(/^(layout\([^)]*\) )?out /gm).length, 1);
});

test('the static pass runs only when the camera, the size, the site or the ring changes', () => {
  let meshes = 0;
  const { canvas } = stubCanvas(true, { drawElements: () => meshes++ });
  const view = View.create(canvas, {});
  view.setGeometry(makeGeometry());
  view.resize(1000, 640, 1);
  const frame = makeFrame();
  view.setFrame(frame, null, 0);
  view.setWells(frame.wells, 1);
  // The static pass draws the floor mesh two times (colour and "keep"), the frame pass once.
  const count = action => { const before = meshes; action(); return meshes - before; };
  assert.equal(count(() => view.setFrame(makeFrame({ time: 6 }), null, 0)), 1);
  assert.equal(count(() => view.setLayers({ pressure: false })), 1);
  assert.equal(count(() => view.setWells(frame.wells, 1)), 1, 'a new frame brought its own wells');
  assert.equal(count(() => view.setWells(frame.wells, 1)), 0, 'the same list again');
  assert.equal(count(() => view.setCamera('above', false)), 3);
  assert.equal(count(() => view.resize(900, 600, 1)), 3);
  assert.equal(count(() => view.setTarget(4000, 5000)), 3);
  assert.equal(count(() => view.setTarget(4000, 5000)), 0);
  assert.equal(count(() => view.setTarget(null)), 3);
  assert.equal(count(() => view.setTarget(null)), 0);
  assert.equal(count(() => view.redraw()), 3);
  view.destroy();
});

test('the ring of the surveyor also shows in the 2D picture', () => {
  const { canvas, calls } = stubCanvas(false);
  const view = View.create(canvas, {});
  view.setGeometry(makeGeometry());
  view.resize(600, 400, 1);
  const before = calls.draws;
  view.setTarget(4000, 5000);
  view.setTarget(4000, 5000);
  assert.equal(calls.draws, before + 1);
  view.setTarget(null);
  assert.equal(calls.draws, before + 2);
  view.destroy();
});

test('prepare() makes all meshes with no DOM, and the arrays can move to another thread', () => {
  assert.equal(typeof document, 'undefined');
  const prepared = View.prepare(makeGeometry({ faultDown: 'east', oldWells: [{ x: 5000, y: 5000 }] }));
  const buffers = View.buffersOf(prepared);
  assert.equal(new Set(buffers).size, buffers.length, 'no buffer two times');
  const arrays = [];
  const walk = value => {
    if (ArrayBuffer.isView(value)) arrays.push(value);
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  walk(prepared);
  assert.ok(arrays.length >= 12);
  assert.ok(arrays.every(a => buffers.includes(a.buffer)), 'each array is in the transfer list');
  const length = prepared.floor.vertices.length;
  const moved = structuredClone(prepared, { transfer: buffers });
  assert.equal(moved.floor.vertices.length, length);
  assert.equal(prepared.floor.vertices.length, 0);
});

test('setGeometry uploads the prepared arrays, and makes its own when they do not fit', () => {
  const uploads = [];
  const { canvas } = stubCanvas(true, { bufferData: (target, data) => uploads.push(data) });
  const view = View.create(canvas, {});
  const geometry = makeGeometry({ faultDown: 'east' });
  const prepared = View.prepare(geometry);
  view.setGeometry(geometry, prepared);
  assert.ok(uploads.includes(prepared.floor.vertices));
  assert.ok(uploads.includes(prepared.face));
  for (const [site, given] of [[geometry, undefined], [geometry, null], [makeGeometry(), prepared], [geometry, { ...prepared, version: 0 }]]) {
    uploads.length = 0;
    view.setGeometry(site, given);
    assert.ok(uploads.length > 4);
    assert.ok(!uploads.includes(prepared.floor.vertices));
  }
  view.destroy();
});

test('the numbers on the pressure lines: at most three, away from the wells, and only for CO2', () => {
  const geometry = makeGeometry();
  const surface = V.makeSurface(geometry);
  const camera = V.makeCamera(surface, 24, 48, 1000, 640);
  const frame = makeFrame();
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) frame.p[j * NX + i] = Math.max(0, 48 - 1.6 * Math.hypot(i - 32, j - 24));
  const well = { x: 8125, y: 6125, rate: 1, kind: 'co2' };
  const labels = V.makeLabels();
  const layout = (a, wells) => labels.layout(surface, geometry, camera, 1, 640, a, a, 0, wells, wells.length, { on: false });
  const count = layout(frame, [well]);
  assert.ok(count >= 1 && count <= 3, `${count} numbers`);
  const head = camera.toScreen([surface.X(well.x), surface.Y(well.y), surface.zTop]);
  const foot = camera.toScreen([surface.X(well.x), surface.Y(well.y), surface.zAt(well.x, well.y)]);
  const levels = new Set();
  for (const label of labels.list.slice(0, count)) {
    assert.equal(label.level % 10, 0);
    levels.add(label.level);
    assert.ok(Math.hypot(label.left - head[0], label.top - head[1]) >= 28);
    assert.ok(Math.hypot(label.left - foot[0], label.top - foot[1]) >= 22);
  }
  assert.equal(levels.size, count);
  assert.equal(layout(frame, [{ ...well, kind: 'water' }]), 0);
  assert.equal(layout({ ...frame, p: frame.p.map(v => v * 0.1) }, [well]), 0, 'below 10 bar there is no number');
});

// The worker, with stand-ins for the model and the rules.
const runWorker = pictureLoads => {
  const vm = require('node:vm');
  const sent = [];
  const scope = {
    postMessage: (message, transfer) => sent.push(structuredClone(message, { transfer })),
    importScripts: (...files) => {
      for (const file of files) {
        if (file.includes('storage-game-view')) {
          if (!pictureLoads) throw new Error('not found');
          scope.StorageGameView = View;
        }
        if (file.includes('storage-game-engine')) scope.StorageGame = { create: () => ({ geometry: makeGeometry(), frame: () => makeFrame() }) };
      }
    }
  };
  scope.self = scope;
  vm.runInNewContext(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'storage-game-worker.js'), 'utf8'), scope);
  scope.onmessage({ data: { type: 'open', id: 1, site: 'dome' } });
  return sent;
};

test('the worker sends the meshes with the site, and goes on without them if the picture does not load', () => {
  const [opened] = runWorker(true);
  assert.equal(opened.type, 'opened');
  assert.equal(opened.prepared.version, View.prepare(makeGeometry()).version);
  assert.ok(opened.prepared.floor.vertices.length > 1000);
  const [plain] = runWorker(false);
  assert.equal(plain.type, 'opened');
  assert.equal(plain.prepared, null);
});
