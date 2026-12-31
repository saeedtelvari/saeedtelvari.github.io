const test = require('node:test');
const assert = require('node:assert/strict');
const { heroNameRock, heroNameSolve, heroNameSpread } = require('../HeroNameFlow.js');

// Two blocks of sand with a thin tight gap between them. The well is in the first block.
const nx = 40, ny = 10, gap = [22, 23];
const cover = Float32Array.from({ length: nx * ny }, (_, c) => (gap.includes(c % nx) ? 0 : 1));
const wells = [10, 50];
const solve = seed => heroNameSolve({ nx, ny, cover, wells, rock: heroNameRock(nx, ny, 3, seed) });

test('the fluid fills all of the name, and the clock is the share of the letters that is full', () => {
  for (const seed of [1, 2, 3, 40, 500]) {
    const arrival = solve(seed);
    assert.ok(arrival.every(v => v > 0 && v <= 1), 'each cell has an arrival in the run');
    const half = arrival.reduce((sum, v, c) => sum + (v <= 0.5 ? cover[c] : 0), 0) / cover.reduce((a, b) => a + b);
    assert.ok(Math.abs(half - 0.5) < 0.12, 'half of the letters are full at half of the clock');
  }
});

test('nothing is wet before the fluid arrives from a wet neighbour', () => {
  const arrival = solve(7), first = Math.min(...arrival);
  assert.ok(wells.some(c => arrival[c] === first), 'the run starts at the well');
  for (let c = 0; c < nx * ny; c++) {
    if (wells.includes(c)) continue;
    const x = c % nx, around = [x && c - 1, x < nx - 1 && c + 1, c - nx, c + nx].filter(i => i !== false && i >= 0 && i < nx * ny).map(i => arrival[i]);
    assert.ok(Math.min(...around) <= arrival[c] + 1e-6, `cell ${c} has a wet neighbour first`);
  }
});

test('the same rock gives the same run, and a different rock gives a different run', () => {
  assert.deepEqual(solve(4), solve(4));
  assert.notDeepEqual(solve(4), solve(5));
});

test('the spread keeps the ink values and fills the cells next to the ink', () => {
  const values = Float32Array.from(cover, c => (c ? 0.4 : 1)), out = heroNameSpread(values, cover, nx, ny);
  assert.ok(out.every(v => Math.abs(v - 0.4) < 1e-6));
});
