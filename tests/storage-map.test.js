// The CO2 storage map: the data file, the pure helpers and the page.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { checkStorageSites, oldStorageSites } = require('../tools/check-storage-sites.js');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const data = JSON.parse(read('assets/co2-storage-sites.json'));
const page = read('StorageMapPage.jsx');
const block = page.slice(page.indexOf('// ---- pure helpers'), page.indexOf('// ---- end pure helpers'));
const names = ['smapY', 'smapLimit', 'smapViewFor', 'smapZoomAt', 'smapProject', 'smapNearest', 'smapLabels', 'smapLandPath',
  'smapAmount', 'smapDate', 'smapDepth', 'smapYears', 'smapBaseScale',
  'smapWells', 'smapWellPath', 'smapDetail', 'smapGroups', 'smapFiltered', 'smapMatches', 'smapToggle', 'smapEmpty'];
const lib = new Function(`${block}\nreturn { ${names.join(', ')} };`)();
const near = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not near ${b}`);

test('each site is complete and has a source', () => {
  assert.deepEqual(checkStorageSites(data), []);
  assert.ok(data.sites.length >= 60);
});

test('the checker finds a wrong entry and an old entry', () => {
  const site = { ...data.sites[0], status: 'open', source: null };
  const errors = checkStorageSites({ updated: data.updated, sites: [site, data.sites[0]] });
  assert.equal(errors.length, 3, errors.join('\n'));
  const old = oldStorageSites({ sites: [{ status: 'planned', checked: '2026-01-01' }, { status: 'ended', checked: '2026-01-01' }] }, new Date('2026-12-29'));
  assert.deepEqual(old.map(item => item.status), ['planned']);
});

test('the map and the story give the same place for the North Sea projects', () => {
  const story = JSON.parse(read('tools/north-sea-projects.json')).projects;
  story.filter(project => !['frigg', 'heimdal'].includes(project.id)).forEach(project => {
    const site = data.sites.find(item => item.id === project.id);
    assert.ok(site, project.id + ' is not on the map');
    near(site.lat, project.points.reduce((sum, point) => sum + point[0], 0) / project.points.length, 0.01);
    near(site.lon, project.points.reduce((sum, point) => sum + point[1], 0) / project.points.length, 0.01);
  });
});

test('a zoom keeps the point below the pointer, and the view stays in the world', () => {
  const view = lib.smapViewFor([-7, 50.8, 13, 61.5], 800, 480);
  const site = { lat: 58.4, lon: 1.9 };
  const [px, py] = lib.smapProject(site, view, 800, 480);
  const [qx, qy] = lib.smapProject(site, lib.smapZoomAt(view, 1.5, px, py, 800, 480), 800, 480);
  near(px, qx);
  near(py, qy);
  const far = lib.smapLimit({ s: 0.01, x: 900, y: -900 }, 800, 480);
  near(far.s, lib.smapBaseScale(800, 480));
  assert.ok(Math.abs(far.x) < 20, 'a small world stays in the middle');
});

test('the world view on a laptop shows all sites', () => {
  const view = lib.smapViewFor(null, 1180, 620);
  data.sites.forEach(site => {
    const [px, py] = lib.smapProject(site, view, 1180, 620);
    assert.ok(px > 6 && px < 1174 && py > 6 && py < 614, `${site.name} is outside at ${px}, ${py}`);
  });
});

test('names do not cover other names', () => {
  const points = [0, 4, 60].map((dy, index) => ({ site: { id: 's' + index, name: 'Site' }, px: 200, py: 100 + dy }));
  const far = lib.smapLabels(points.map((point, index) => ({ ...point, px: 200 + index * 3 })), 's2', 400, 300);
  assert.equal(far[0].id, 's2', 'the selected site comes first');
  assert.equal(lib.smapNearest(points, 200, 103, 10).site.id, 's1');
  assert.equal(lib.smapNearest(points, 300, 103, 10), null);
});

test('the depth column shows each site with a depth, and no bar covers another bar', () => {
  const deep = data.sites.filter(site => site.depth);
  [[62, 100, 600], [30, 44, 420]].forEach(([x, room, h]) => {
    const wells = lib.smapWells(data.sites, x, room, h);
    assert.equal(wells.length, deep.length);
    wells.forEach(a => {
      assert.ok(a.y0 > 0 && a.y1 <= h && a.wx <= x + room + 0.01, a.site.name);
      wells.forEach(b => assert.ok(a === b || Math.abs(a.wx - b.wx) > 1 || a.y1 < b.y0 || b.y1 < a.y0, `${a.site.name} covers ${b.site.name}`));
    });
  });
  assert.doesNotMatch(lib.smapWellPath({ px: 100, py: 16 }, { wx: 900, y0: 200 }, 800), /NaN/);
});

test('the finer coast covers the North Sea and is small', () => {
  const file = JSON.parse(read('assets/land-europe.json'));
  assert.ok(file.box[0] <= -20 && file.box[2] >= 30);
  assert.doesNotMatch(lib.smapDetail(file).path, /NaN/);
  assert.ok(fs.statSync(path.join(root, 'assets/land-europe.json')).size < 60000);
});

test('no land line crosses the full map', () => {
  const land = lib.smapLandPath(JSON.parse(read('assets/land-110m.json')));
  land.split('M').slice(1).forEach(ring => {
    const xs = ring.replace('Z', '').split('L').map(point => Number(point.split(' ')[0]));
    xs.forEach((x, k) => { if (k) assert.ok(Math.abs(x - xs[k - 1]) < 90, `a jump from ${xs[k - 1]} to ${x}`); });
  });
});

test('amounts, dates, depths and years read well', () => {
  assert.equal(lib.smapAmount(12000000), '12 million tonnes');
  assert.equal(lib.smapAmount(3856737), '3.9 million tonnes');
  assert.equal(lib.smapAmount(302000), '302,000 tonnes');
  assert.equal(lib.smapDate('2026-09'), 'Sep 2026');
  assert.equal(lib.smapDate('2013'), '2013');
  assert.equal(lib.smapDepth([800, 1000]), '800 to 1,000 m');
  assert.equal(lib.smapDepth([750, 750]), 'about 750 m');
  assert.equal(lib.smapYears({ since: 2004, until: 2004 }), '2004');
  assert.equal(lib.smapYears({ since: null, until: 2018 }), 'until 2018');
});

test('only the map page loads the map, and the projects list links to it', () => {
  const html = read('storage-map.html');
  assert.match(html, /data-page="storage-map"/);
  assert.ok(html.indexOf('storage-map-bundle.js') < html.indexOf('./bundle.js'), 'the page bundle comes first');
  ['index.html', 'cv.html', 'simulator.html', 've-story.html', 'geohackathon.html'].forEach(file => assert.doesNotMatch(read(file), /storage-map-bundle/));
  assert.match(read('site-content.js'), /href: '\.\/storage-map\.html'/);
  assert.match(read('sitemap.xml'), /storage-map\.html/);
  const version = file => read(file).match(/\/bundle\.js\?v=(\d+)/)[1];
  assert.equal(version('storage-map.html'), version('index.html'));
});

test('the phone world view fits every record and groups never lose a site or displace the selection', () => {
  const project = (site, w, h) => {
    const [px, py] = lib.smapProject(site, lib.smapViewFor(null, w, h), w, h);
    assert.ok(px >= 10 && px <= w - 10 && py >= 10 && py <= h - 10, site.name);
    return { site, px, py, rank: site.id === 'sleipner' ? 2 : 0 };
  };
  for (const [w, h] of [[320, 238], [390, 269], [430, 297], [997, 557]]) {
    const points = data.sites.map(s => project(s, w, h));
    const groups = lib.smapGroups(points, 32);
    assert.deepEqual(groups.flatMap(g => g.members.map(p => p.site.id)).sort(), data.sites.map(s => s.id).sort());
    const selected = groups.find(g => g.rank);
    const pin = points.find(p => p.rank);
    near(selected.px, pin.px);
    near(selected.py, pin.py);
    for (const a of groups) for (const b of groups) {
      if (a !== b) assert.ok(Math.hypot(a.px - b.px, a.py - b.py) >= 32);
    }
  }
});

test('coincident markers remain individually addressable and a label avoids its neighbours', () => {
  const points = ['acorn', 'peterhead'].map(id => ({
    site: data.sites.find(s => s.id === id), px: 120, py: 80,
  }));
  assert.equal(lib.smapGroups(points, 32)[0].members.length, 2);
  const first = { ...points[0], important: 1, width: 80 };
  const other = { ...points[1], px: 154, hide: true };
  const [label] = lib.smapLabels([first, other], first.site.id, 320, 260);
  assert.ok(label.x < first.px || Math.abs(label.y - first.py) > 18);
});

test('search accepts plain spellings, punctuation and country names', () => {
  for (const [query, id] of [['snohvit', 'snohvit'], ['Hellisheidi', 'hellisheidi'], ['K12B', 'k12b'], ['Rødby', 'rodby'], ['Japan', 'tomakomai']]) {
    assert.ok(lib.smapMatches(data.sites.find(site => site.id === id), query));
  }
  assert.ok(!data.sites.some(site => lib.smapMatches(site, 'no such project')));
});

test('combined filters honour missing depths and the guided tour references existing sources', () => {
  const one = lib.smapToggle(lib.smapEmpty, 'status', 'operating', 4);
  const two = lib.smapToggle(one, 'status', 'ended', 4);
  const filtered = lib.smapFiltered(data.sites, { ...two, type: ['saline'], depth: true });
  assert.deepEqual(filtered, data.sites.filter(site => site.depth && site.type === 'saline' && ['operating', 'ended'].includes(site.status)));
  assert.equal(lib.smapFiltered(data.sites, lib.smapEmpty).length, data.sites.length);
  for (const [id, question] of data.tour) {
    assert.ok(question && data.sites.some(site => site.id === id && site.source.url && site.checked), id);
  }
});

test('the date line does not leave a band of false land in the sea north of Iceland', () => {
  const { rings } = JSON.parse(read('assets/land-europe.json'));
  const inside = (lon, lat) => rings.some(ring => {
    let x = 0, y = 0, crosses = false;
    for (let i = 0; i < ring.length; i += 2) {
      const u = x + ring[i], v = y + ring[i + 1];
      if (i && (v > lat) !== (y > lat) && lon < x + (lat - y) * (u - x) / (v - y)) crosses = !crosses;
      x = u;
      y = v;
    }
    return crosses;
  });
  assert.ok(inside(-1900, 6500));
  assert.ok(!inside(-1900, 6750));
});
