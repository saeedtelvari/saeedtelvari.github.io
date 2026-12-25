// The rock detail in the top section: the beds follow the model geometry, and each mark lies in its own bed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const HeroGeology = require('../hero-geology.js');

const source = fs.readFileSync(path.join(__dirname, '../SubsurfaceHero.jsx'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '../colors_and_type.css'), 'utf8');
const code = source.slice(source.indexOf('// ---- hero fault blocks'), source.indexOf('// Fault traces and the segment'));
const make = new Function('HeroGeology', 'heroGeology', `
  const heroFixed = value => Math.round(value * 10) / 10;
  const [heroStorage, heroOverlying] = HeroGeology.section(heroGeology).layers;
  ${code}
  return { heroStack, heroBedMarks, heroBlocks, HERO_BEDS };`);
let seed = 7;
const random = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 2 ** 32);
const sections = Array.from({ length: 25 }, () => make(HeroGeology, HeroGeology.randomGeology(random)));

test('the contacts of a zone stay in order for each random geology', () => {
  for (const { heroStack } of sections) for (const [zone, beds] of Object.entries(heroStack)) beds.forEach((bed, i) => {
    bed.top.forEach((table, block) => table.forEach((y, k) => {
      assert.ok(Number.isFinite(y));
      if (zone !== 'seals' && i < beds.length - 1) assert.ok(bed.floor[block][k] >= y - 3, `${zone} ${i} at ${k * 5}: ${bed.floor[block][k]} above ${y}`);
    }));
  });
});

test('each rock has a pattern with finite numbers at each window size', () => {
  for (const { heroStack, heroBedMarks } of sections.slice(0, 6)) for (const [wide, tall] of [[400, 280], [1440, 280], [1920, 440]]) {
    for (const bed of Object.values(heroStack).flat()) for (const mark of heroBedMarks(bed, 3, wide, tall)) {
      assert.doesNotMatch(mark.d, /NaN|Infinity|undefined/, bed.rock);
      assert.ok(mark.opacity <= 0.55);
    }
  }
});

test('the aquifers are sand, a seal is shale at the storage roof, and the photo blends with the tone of its bed', () => {
  const { HERO_BEDS } = sections[0];
  assert.equal(HERO_BEDS.storage[0][2], 'sandstone');
  assert.equal(HERO_BEDS.overlying[0][2], 'sandstone');
  assert.equal(HERO_BEDS.seals.at(-1)[2], 'shale');
  assert.match(source, /<path d=\{bed\.d\} fill=\{bed\.fill\} \/>\s*\{!siteLite && <path d=\{bed\.clip\} fill=\{`url\(#hero-photo-/);
  assert.match(css, /\.hero-bed-photo \{[^}]*mix-blend-mode: soft-light/);
  for (const rock of ['sandstone', 'limestone', 'shale', 'siltstone']) assert.ok(fs.statSync(path.join(__dirname, `../assets/rock-${rock}.webp`)).size > 0);
});
