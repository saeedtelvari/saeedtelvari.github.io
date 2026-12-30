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
const block = page.slice(page.indexOf('// The finer coast comes in parts'), page.indexOf('// ---- end pure helpers'));
const names = ['smapY', 'smapLimit', 'smapViewFor', 'smapZoomAt', 'smapProject', 'smapNearest', 'smapLabels', 'smapLandPath',
  'smapAmount', 'smapDate', 'smapDepth', 'smapYears', 'smapBaseScale',
  'smapWells', 'smapWellPath', 'smapDetail',
  'smapGroups', 'smapGroupView', 'smapFind', 'smapPartsIn', 'smapRate', 'smapState', 'SMAP_PARTS', 'SMAP_STATUS', 'SMAP_TYPES', 'SMAP_STAGES',
  'smapPlain', 'smapPairView', 'smapCount', 'smapFacts', 'SMAP_HIDDEN', 'SMAP_FIRST'];
const lib = new Function(`${block}\nreturn { ${names.join(', ')} };`)();
const near = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not near ${b}`);

test('each site is complete and has a source', () => {
  assert.deepEqual(checkStorageSites(data), []);
  assert.ok(data.sites.filter(site => site.type !== 'oil').length >= 600);
});

test('the checker finds a wrong entry and an old entry', () => {
  const site = { ...data.sites[0], status: 'open', source: null };
  const errors = checkStorageSites({ updated: data.updated, sites: [site, data.sites[0]] });
  assert.equal(errors.length, 3, errors.join('\n'));
  const old = oldStorageSites({ sites: [{ status: 'planned', checked: '2026-01-01' }, { status: 'ended', checked: '2026-01-01' }] }, new Date('2026-12-29'));
  assert.deepEqual(old.map(item => item.status), ['planned']);
});

test('the checker finds a closed source, a weak note and a tour stop without a site', () => {
  const site = { ...data.sites[0], source: { name: 'Closed list', url: 'https://www.carbonstorage.io/storage/x', date: null }, note: 'The rock type is not public.' };
  const errors = checkStorageSites({ updated: data.updated, sites: [site], tour: [['no-site', 'Where?']] });
  assert.equal(errors.length, 3, errors.join('\n'));
  [/do not use/, /Our sources show no/, /tour: no-site/].forEach(text => assert.ok(errors.some(error => text.test(error)), String(text)));
});

test('the oil projects are a separate group that is off at the start', () => {
  assert.deepEqual(lib.SMAP_HIDDEN, ['cancelled', 'oil']);
  const oil = data.sites.filter(site => site.type === 'oil');
  assert.ok(oil.length > 50);
  const off = new Set(lib.SMAP_HIDDEN);
  // The numbers in the key do not mix the two groups.
  const all = lib.SMAP_STATUS.reduce((sum, [id]) => sum + lib.smapCount(data.sites, off, 'status', id), 0);
  assert.equal(all, data.sites.length - oil.length);
  assert.equal(lib.smapCount(data.sites, off, 'type', 'oil'), oil.filter(site => site.status !== 'cancelled').length);
  assert.equal(lib.smapFacts(oil[0])[0][1], 'Oil field in production');
});

test('the first site and each tour stop are on the map at the start', () => {
  [lib.SMAP_FIRST, ...data.tour.map(([id]) => id)].forEach(id => {
    const site = data.sites.find(item => item.id === id);
    assert.ok(site, id + ' has no entry');
    assert.ok(!lib.SMAP_HIDDEN.includes(site.status) && !lib.SMAP_HIDDEN.includes(site.type), id);
  });
});

test('the map and the story give the same place for the North Sea projects', () => {
  const story = JSON.parse(read('tools/north-sea-projects.json')).projects;
  // Frigg and Heimdal were only studies. Aramis is on the map as its separate stores.
  // The story gives the middle of all stores of a project, and the map gives a well or one store, so they can differ by some kilometres.
  story.filter(project => !['frigg', 'heimdal', 'aramis'].includes(project.id)).forEach(project => {
    const site = data.sites.find(item => item.id === project.id);
    assert.ok(site, project.id + ' is not on the map');
    near(site.lat, project.points.reduce((sum, point) => sum + point[0], 0) / project.points.length, 0.25);
    near(site.lon, project.points.reduce((sum, point) => sum + point[1], 0) / project.points.length, 0.25);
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

test('the world view on a laptop shows all sites beside the text panel', () => {
  const view = lib.smapViewFor(null, 1180, 620, 290);
  data.sites.forEach(site => {
    const [px, py] = lib.smapProject(site, view, 1180, 620);
    assert.ok(px > 300 && px < 1168 && py > 6 && py < 614, `${site.name} is outside at ${px}, ${py}`);
  });
});

test('on a phone the user can move the map to each site', () => {
  const [w, h] = [306, 420];
  const world = lib.smapViewFor(null, w, h);
  data.sites.forEach(site => {
    const [px, py] = lib.smapProject(site, lib.smapLimit({ s: world.s, x: site.lon, y: lib.smapY(site.lat) }, w, h), w, h);
    assert.ok(px > 0 && px < w && py > 0 && py < h, `${site.name} is outside at ${px}, ${py}`);
  });
});

test('a comparison shows both sites, and each line has its own place', () => {
  const pick = id => data.sites.find(site => site.id === id);
  [['sleipner', 'weyburn'], ['gorgon', 'quest'], ['hellisheidi', 'wallula'], ['snohvit', 'ngawha']].forEach(ids => {
    const pair = ids.map(pick).filter(Boolean);
    assert.equal(pair.length, 2, ids.join(' and '));
    [[1160, 700, 290], [306, 420, 0]].forEach(([w, h, pad]) => {
      const view = lib.smapPairView(pair, w, h, pad);
      pair.forEach(site => {
        const [px, py] = lib.smapProject(site, view, w, h);
        // A phone cannot show the full width of the world, so only the larger picture must have both sites.
        if (pad) assert.ok(px > pad && px < w && py > 0 && py < h, `${site.name} is outside at ${px}, ${py}`);
        else assert.ok(Number.isFinite(px) && Number.isFinite(py));
      });
    });
  });
  const [one, two] = [0, 1].map(lane => lib.smapWellPath({ px: 100, py: 300 }, { wx: 900 + lane * 50, y0: 200 }, 800, lane));
  assert.notEqual(one, two);
  [one, two].forEach(path => assert.doesNotMatch(path, /NaN/));
});

test('a chosen site keeps its name when the place above its line is not free', () => {
  const points = [{ site: { id: 'a', name: 'Sleipner' }, px: 200, py: 100 }];
  const group = { site: { id: 'x' }, members: [{ id: 'x' }, { id: 'y' }], px: 201, py: 74 };
  const [free] = lib.smapLabels(points, 'a', 400, 300, ['a']);
  assert.equal(free.anchor, 'start');
  const [moved] = lib.smapLabels(points, 'a', 400, 300, ['b', 'a'], [...points, group]);
  assert.ok(moved, 'the name is not on the map');
  assert.equal(moved.anchor, 'end');
  // The text panel at the left covers the names there, so a name goes to the other side.
  const beside = lib.smapLabels([{ site: { id: 'c', name: 'Site' }, px: 310, py: 100 }], 'a', 345, 300, [], undefined, [0, 44, 290, 300]);
  assert.deepEqual(beside, [], 'the name is below the text panel');
});

test('names do not cover other names', () => {
  const points = [0, 4, 60].map((dy, index) => ({ site: { id: 's' + index, name: 'Site' }, px: 200, py: 100 + dy }));
  const far = lib.smapLabels(points.map((point, index) => ({ ...point, px: 200 + index * 3 })), 's2', 400, 300);
  assert.equal(far[0].id, 's2', 'the selected site comes first');
  assert.equal(lib.smapNearest(points, 200, 103, 10).site.id, 's1');
  assert.equal(lib.smapNearest(points, 300, 103, 10), null);
});

test('the depth column shows one dot for each site with a depth, and no dot covers another dot', () => {
  const deep = data.sites.filter(site => site.depth);
  [[62, 100, 600], [30, 44, 420]].forEach(([x, room, h]) => {
    const wells = lib.smapWells(data.sites, x, room, h);
    assert.equal(wells.length, deep.length);
    const places = new Set(wells.map(well => `${well.wx.toFixed(2)} ${well.y.toFixed(2)}`));
    assert.equal(places.size, wells.length);
    wells.forEach(well => {
      assert.ok(well.wx >= x && well.wx <= x + room + 0.01, `${well.site.name} is outside of the column`);
      assert.ok(well.y > 50 && well.y < h && well.y1 <= h && well.y0 < well.y1, `${well.site.name} is too deep for the column`);
      assert.ok(well.y > well.y0 - 4 && well.y < well.y1 + 4, `the dot of ${well.site.name} is not at its depth`);
    });
  });
  assert.doesNotMatch(lib.smapWellPath({ px: 100, py: 16 }, { wx: 900, y0: 200 }, 800), /NaN/);
});

test('the finer coast has land and sea at the correct places, and each part is small', () => {
  const parts = lib.SMAP_PARTS.map(([name, box]) => {
    const file = JSON.parse(read(`assets/land-${name}.json`));
    assert.deepEqual(file.box, box, `run tools/land-parts.js again for ${name}`);
    assert.doesNotMatch(lib.smapDetail(file).path, /NaN/);
    assert.ok(fs.statSync(path.join(root, `assets/land-${name}.json`)).size < 90000);
    return file;
  });
  // Count the coast lines to the right of a point. An odd count is land.
  const isLand = (lon, lat) => parts.find(({ box }) => lon > box[0] && lon < box[2] && lat > box[1] && lat < box[3]).rings.reduce((count, ring) => {
    const points = [];
    for (let k = 0, x = 0, y = 0; k < ring.length; k += 2) points.push([(x += ring[k]) / 100, (y += ring[k + 1]) / 100]);
    return count + points.filter(([x, y], k) => {
      const [u, v] = points[(k + 1) % points.length];
      return (y > lat) !== (v > lat) && lon < x + (lat - y) * (u - x) / (v - y);
    }).length;
  }, 0) % 2 === 1;
  [[0, 67], [-19, 67.5], [3, 57], [-20, 60], [-10, 69], [-90, 27], [-150, 40], [120, 20], [115, -20], [5, -10], [58, 15]].forEach(point => assert.ok(!isLand(...point), `${point} is sea`));
  [[25, 67], [10, 50], [-19, 65], [-92, 31], [-114, 54], [-55, -10], [30, 0], [110, 35], [102, 15], [135, -25]].forEach(point => assert.ok(isLand(...point), `${point} is land`));
});

test('a view loads only the parts of the finer coast that it shows', () => {
  const [w, h] = [1180, 620];
  const see = box => lib.smapPartsIn(lib.smapViewFor(box, w, h), w, h);
  assert.deepEqual(see([-2, 52, 8, 60]), ['europe']);
  assert.deepEqual(see([-96, 29, -88, 33]), ['north-america']);
  assert.ok(see([95, -8, 125, 6]).includes('asia-south'));
});

test('marks that touch become a group, and a click on the group separates it', () => {
  const [w, h] = [1180, 620];
  const at = view => data.sites.map(site => { const [px, py] = lib.smapProject(site, view, w, h); return { site, px, py }; });
  const world = lib.smapViewFor(null, w, h, 290);
  const groups = lib.smapGroups(at(world), 'sleipner');
  const count = groups.reduce((sum, item) => sum + (item.members ? item.members.length : 1), 0);
  assert.equal(count, data.sites.length, 'no site is lost');
  assert.ok(groups.some(item => item.site.id === 'sleipner' && !item.members), 'the selected site stays alone');
  groups.filter(item => item.members).forEach(({ members }) => {
    const next = lib.smapGroupView(members, world, w, h, 290);
    if (next) assert.ok(next.s > world.s * 1.5);
    // These sites are too near to each other for the largest zoom, so each click selects the next one.
    else members.forEach(site => assert.ok(Math.hypot(site.lon - members[0].lon, site.lat - members[0].lat) < 0.1, site.name));
  });
});

test('the search finds names without accents, and countries', () => {
  assert.equal(lib.smapFind(data.sites, 'snohvit')[0].id, 'snohvit');
  assert.equal(lib.smapFind(data.sites, 'hellisheidi')[0].id, 'hellisheidi');
  assert.ok(lib.smapFind(data.sites, 'japan').every(site => site.country === 'Japan'));
  assert.deepEqual(lib.smapFind(data.sites, '  '), []);
  [['K12-B', 'k12b'], ['Þeistareykir', 'theistareykir'], ['CO₂', 'co2'], ['Žutica', 'zutica'], ['Børglum', 'borglum']].forEach(([name, plain]) => assert.equal(lib.smapPlain(name), plain));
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
  assert.equal(lib.smapYears({ since: '1995-04', until: '2001-08' }), 'Apr 1995 to Aug 2001');
  assert.equal(lib.smapRate(5), '5 million tonnes');
  assert.equal(lib.smapRate(0.032), '32,000 tonnes');
  assert.equal(lib.smapState({ status: 'planned', stage: 'licence', pilot: false }), 'Planned, exploration licence');
  assert.equal(lib.smapState({ status: 'operating', pilot: true, since: 2015 }), 'In operation (pilot), since 2015');
  assert.equal(lib.smapState({ status: 'ended', pilot: true, since: 2009, until: null }), 'Ended (pilot), started in 2009');
  assert.equal(lib.smapState({ status: 'planned', stage: 'application', pilot: true, since: 2024, until: 2025 }), 'Planned, storage permit requested, pilot 2024 to 2025');
  assert.deepEqual(lib.smapFacts({ type: 'field', status: 'operating', storedTonnes: 44000000, storedQualifier: 'more than', storedTo: '2025-09' }).at(-1), ['Stored', 'more than 44 million tonnes by Sep 2025']);
});

test('the page and the checker know the same status, rock types and stages', () => {
  const checker = read('tools/check-storage-sites.js');
  [['STATUS', lib.SMAP_STATUS], ['TYPES', lib.SMAP_TYPES], ['STAGES', lib.SMAP_STAGES]].forEach(([name, list]) => {
    assert.deepEqual(new Function(`return ${checker.match(new RegExp(`const ${name} = (\\[.*?\\]);`))[1]};`)(), list.map(([id]) => id), name);
  });
});

test('only the map page loads the map, and the projects list links to it', () => {
  const html = read('storage-map.html');
  assert.match(html, /data-page="storage-map"/);
  assert.ok(html.indexOf('storage-map-bundle.js') < html.indexOf('./bundle.js'), 'the page bundle comes first');
  ['index.html', 'cv.html', 'simulator.html', 've-story.html', 'geohackathon.html'].forEach(file => assert.doesNotMatch(read(file), /storage-map-bundle/));
  // The page loads no code from other servers.
  const scripts = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map(match => match[1].split('?')[0]);
  assert.ok(scripts.length >= 4);
  scripts.forEach(file => assert.ok(file.startsWith('./') && fs.existsSync(path.join(root, file)), file));
  assert.match(read('site-content.js'), /href: '\.\/storage-map\.html'/);
  assert.match(read('sitemap.xml'), /storage-map\.html/);
  const version = file => read(file).match(/\/bundle\.js\?v=(\d+)/)[1];
  assert.equal(version('storage-map.html'), version('index.html'));
});
