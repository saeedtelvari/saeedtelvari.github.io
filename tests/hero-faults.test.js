// The drawing of the faults: each cut bed ends on the fault line, and both faults are normal faults.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const HeroGeology = require('../hero-geology.js');

const source = fs.readFileSync(path.join(__dirname, '../SubsurfaceHero.jsx'), 'utf8');
const block = source.slice(source.indexOf('// ---- hero fault blocks'), source.indexOf('// ---- end hero fault blocks'));
const heroFaultBlocks = new Function(`${block}\nreturn heroFaultBlocks;`)();
let seed = 42;
const random = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 2 ** 32);
const sections = Array.from({ length: 200 }, () => HeroGeology.randomGeology(random));

test('the block between the faults slides down along both faults, and the faults never cross', () => {
  for (const { faults: [a, b], faultThrow } of sections) {
    assert.ok(a.dipSlope > 0 && b.dipSlope < 0, 'the faults lean toward each other');
    assert.ok(a.angleDeg <= 20 && b.angleDeg <= 20 && a.angleDeg > 3 && b.angleDeg > 3);
    assert.ok((b.xPercent * 10 + b.dipSlope * 580) - (a.xPercent * 10 + a.dipSlope * 580) >= 59);
    assert.ok(faultThrow >= 20 && faultThrow <= 30);
  }
});

test('each cut bed ends on the fault line, on both sides, and the middle block is lower', () => {
  for (const g of sections) {
    const blocks = heroFaultBlocks(g);
    for (const [depth, offset, share] of [[0.3, 0, 0.3], [0.4, 0, 0.4], [1, 0, 1], [1, g.reservoirThickness, 1]]) {
      const tables = blocks.contact(x => HeroGeology.stratumBaseProfile(x, depth, offset, g), share);
      blocks.lines.forEach((line, i) => {
        const left = blocks.inside(tables[i], i).at(-1), right = blocks.inside(tables[i + 1], i + 1)[0];
        for (const [x, y] of [left, right]) assert.ok(Math.abs(x - line.x - line.s * y) < 0.2, `${x} ${y} is off the fault`);
        assert.ok(i ? left[1] > right[1] : right[1] > left[1], 'the middle block is lower');
      });
      assert.ok(blocks.line(tables).flat().every(Number.isFinite));
    }
  }
});

test('the drawing agrees with the model away from the faults', () => {
  for (const g of sections) {
    const blocks = heroFaultBlocks(g), [storage] = HeroGeology.section(g).layers;
    const roof = blocks.contact(x => HeroGeology.stratumBaseProfile(x, 1, 0, g), 1);
    const far = k => blocks.lines.every(line => Math.abs(k * 5 - line.x - line.s * storage.roofR[k]) > 60);
    for (let k = 0; k <= 200; k++) if (far(k)) {
      const block = blocks.lines.filter(line => k * 5 > line.x + line.s * storage.roofR[k]).length;
      assert.ok(Math.abs(roof[block][k] - storage.roofR[k]) < 0.5, `node ${k}`);
    }
  }
});
