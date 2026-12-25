// The rock section behind the lower part of the home page: beds, faults, the erosion surface, the salt and the fossils.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'GeologicalDescent.jsx'), 'utf8');
const block = source.slice(source.indexOf('// ---- rock section'), source.indexOf('// ---- end rock section'));
const { descentRock, descentFossils } = new Function(`${block}\nreturn { descentRock, descentFossils };`)();
const cases = [];
for (const width of [360, 760, 1280, 1920]) for (const heights of [[1100, 1500, 850, 240], [2600, 1900, 1200, 350], [1000, 600, 800, 200], [1100, 900, 1500, 850, 240]]) cases.push([width, heights]);

test('the beds stay in order at each size, and the faults do not break the order', () => {
  for (const [width, heights] of cases) {
    const rock = descentRock(width, heights), total = heights.reduce((a, b) => a + b);
    assert.equal(rock.levels.length, rock.rocks.length + 1);
    for (let x = 0; x <= width; x += 23) {
      let last = 0;
      for (let i = 0; i < rock.levels.length; i++) {
        const y = rock.depth(i, x);
        assert.ok(y >= last - .01, `${width}/${heights}: contact ${i} at x ${x} is ${last - y} px above the one before`);
        last = y;
      }
      assert.equal(rock.depth(0, x), 0);
      assert.equal(last, total, 'the rock fills the whole section');
    }
  }
});

test('each contact goes across the full width, and a cut bed ends on the fault plane at both sides', () => {
  for (const [width, heights] of cases) {
    const rock = descentRock(width, heights);
    let cuts = 0, largest = 0;
    for (const line of rock.contacts) {
      assert.equal(line[0][0], 0);
      assert.equal(line.at(-1)[0], width);
      assert.ok(line.flat().every(Number.isFinite));
      for (let i = 1; i < line.length; i++) {
        const [, , n] = line[i];
        if (n === undefined || line[i - 1][2] !== n) continue;
        cuts++;
        const shift = line[i][1] - line[i - 1][1], plane = rock.plane(n);
        largest = Math.max(largest, Math.abs(shift));
        // A normal fault: the rock above the plane is lower than the rock below it.
        assert.ok(shift * rock.faults[n].slope > -.01, 'a normal fault');
        for (const [x, y] of [line[i - 1], line[i]]) {
          const off = Math.min(...plane.slice(1).map((b, k) => {
            const a = plane[k], [dx, dy] = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
            return Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y);
          }));
          // The page has five parts. With other parts two faults can cross, and there a few px are free.
          assert.ok(off < (heights.length === 5 ? 1 : 6), `the cut end is ${off} px from the drawn plane`);
        }
      }
      for (let i = 1; i < line.length; i++) assert.ok(line[i][0] >= line[i - 1][0], 'a contact never goes back');
    }
    assert.ok(cuts >= 12, `${width}/${heights}: ${cuts} cuts`);
    assert.ok(largest > 16, 'the shift is easy to see');
  }
});

test('the erosion surface cuts the tilted beds, and the salt lifts the beds over it', () => {
  for (const [width, heights] of cases) {
    const rock = descentRock(width, heights), at = Array.from({ length: 40 }, (_, k) => (k + .5) * width / 40);
    const first = at.map(x => rock.depth(rock.erosion + 1, x) - rock.depth(rock.erosion, x));
    assert.ok(Math.max(...first) - Math.min(...first) > 60 * rock.small, 'the first tilted bed is a wedge');
    assert.ok(rock.depth(rock.salt, width * .76) < rock.depth(rock.salt, width * .3) - 60, 'the salt dome');
  }
});

test('a fossil lies inside one bed, away from the faults, and never in salt or basement', () => {
  for (const [width, heights] of cases) {
    const rock = descentRock(width, heights), fossils = descentFossils(rock);
    assert.ok(fossils.length <= 10);
    for (const { bed, x, y, size } of fossils) {
      assert.ok(y - size * .8 >= rock.depth(bed, x) && y + size * .8 <= rock.depth(bed + 1, x));
      assert.ok(!['salt', 'basement', 'coal'].includes(rock.rocks[bed]));
    }
  }
  assert.ok(descentFossils(descentRock(1440, [1100, 900, 1500, 850, 240])).length >= 6);
});

test('the art, the photos and the join with the hero', () => {
  const code = source;
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'colors_and_type.css'), 'utf8'), /descent-inspection|descent-sensor/, 'remove unused inspection and monitoring styles');
  for (const material of ['shale', 'sandstone', 'limestone', 'basement', 'siltstone', 'dolomite']) {
    assert.ok(fs.statSync(path.join(root, `assets/geology-${material}.webp`)).size > 0, 'all referenced material textures must exist');
  }
  const hero = fs.readFileSync(path.join(root, 'SubsurfaceHero.jsx'), 'utf8');
  assert.match(hero, /clipPath id="hero-lower-rock"><path d=\{AQUIFER_PATH\}/, 'new hero textures must be clipped below the reservoir');
  assert.match(hero, /id="hero-lower-texture-mask" maskUnits="userSpaceOnUse" x="0" y="0"/, 'the texture mask must cover the entire lower rock without default negative offsets');
  const heroBridge = hero.match(/id="hero-descent-bridge"[\s\S]*?<stop stopColor="(#[0-9a-f]{6})"/)[1];
  const descentBridge = code.match(/id="descent-bridge"[\s\S]*?stopColor="(#[0-9a-f]{6})"/)[1];
  assert.equal(heroBridge, descentBridge, 'the hero and the descent must meet in the same colour');
});
