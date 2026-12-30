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
  'smapAmount', 'smapDate', 'smapDepth', 'smapYears', 'smapBaseScale', 'smapRadius', 'smapPlates', 'smapGrid',
  'smapDots', 'smapDepthY', 'smapDetail', 'smapShown', 'smapMix', 'smapSources',
  'smapGroups', 'smapGroupView', 'smapFind', 'smapPartsIn', 'smapRate', 'smapState', 'SMAP_PARTS', 'SMAP_STATUS', 'SMAP_TYPES', 'SMAP_STAGES',
  'smapPlain', 'smapPairView', 'smapCount', 'smapFacts', 'smapStageRows', 'smapStartYears', 'smapStoredRows', 'smapCountryRows', 'smapHome', 'smapPack', 'smapPackRadius', 'SMAP_HIDDEN', 'SMAP_FIRST'];
const lib = new Function(`${block}\nreturn { ${names.join(', ')} };`)();
const pick = id => data.sites.find(site => site.id === id);
// The size of the map on a small laptop, on a large screen and on a phone.
const SIZES = [[987, 516], [1040, 690], [1446, 868], [390, 289]];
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

test('the world view shows all sites', () => {
  SIZES.forEach(([w, h]) => {
    const view = lib.smapViewFor(null, w, h);
    data.sites.forEach(site => {
      const [px, py] = lib.smapProject(site, view, w, h);
      assert.ok(px > 5 && px < w - 5 && py > 40 && py < h - 5, `${site.name} is outside at ${px}, ${py} of ${w} x ${h}`);
    });
  });
});

test('the user can move the map to each site', () => {
  SIZES.forEach(([w, h]) => {
    data.sites.forEach(site => {
      const [px, py] = lib.smapProject(site, lib.smapLimit({ s: 18, x: site.lon, y: lib.smapY(site.lat) }, w, h), w, h);
      assert.ok(px > 0 && px < w && py > 0 && py < h, `${site.name} is outside at ${px}, ${py}`);
    });
  });
});

test('a comparison shows both sites', () => {
  [['sleipner', 'weyburn'], ['gorgon', 'quest'], ['hellisheidi', 'wallula'], ['snohvit', 'ngawha']].forEach(ids => {
    const pair = ids.map(pick).filter(Boolean);
    assert.equal(pair.length, 2, ids.join(' and '));
    SIZES.forEach(([w, h]) => {
      const view = lib.smapPairView(pair, w, h);
      pair.forEach(site => {
        const [px, py] = lib.smapProject(site, view, w, h);
        assert.ok(px > 0 && px < w && py > 0 && py < h, `${site.name} is outside at ${px}, ${py} of ${w} x ${h}`);
      });
    });
  });
});

test('the plate with the name of a chosen site does not hide the number of a group', () => {
  const group = (id, px, py) => ({ site: { id, name: '' }, members: Array.from({ length: 60 }, () => ({ id })), px, py });
  const item = { site: { id: 'a', name: 'Sleipner' }, px: 200, py: 150 };
  const inside = (box, { px, py }) => px > box[0] && px < box[2] && py > box[1] && py < box[3];
  const [free] = lib.smapPlates([item], ['a'], 400, 300);
  assert.ok(free.x > 200 && free.y === 150, 'the first place is at the right');
  const groups = [group('b', 262, 150), group('c', 138, 150), group('d', 250, 112)];
  const [moved] = lib.smapPlates([item, ...groups], ['a'], 400, 300);
  groups.forEach(other => assert.ok(!inside(moved.box, other), 'the plate covers ' + other.site.id));
  // The line from the plate to its mark must not go through another mark.
  const between = { site: { id: 'e', name: 'Other' }, px: 232, py: 150 };
  const [beside] = lib.smapPlates([item, between], ['a'], 400, 300);
  assert.ok(beside.x < 200 || Math.abs(beside.y - 150) > 20);
  // A plate stays out of the buttons, and two plates have different places.
  const two = lib.smapPlates([item, { site: { id: 'f', name: 'Quest' }, px: 206, py: 152 }], ['a', 'f'], 400, 300, [[0, 0, 400, 60]]);
  assert.equal(two.length, 2);
  two.forEach(plate => assert.ok(plate.box[1] >= 60, plate.name));
  const [one, other] = two.map(plate => plate.box);
  assert.ok(one[2] <= other[0] || other[2] <= one[0] || one[3] <= other[1] || other[3] <= one[1], 'the two plates touch');
  assert.deepEqual(lib.smapPlates([{ ...item, px: -10 }], ['a'], 400, 300), [], 'a site outside of the picture has no plate');
});

test('names do not cover other names', () => {
  const points = [0, 4, 60].map((dy, index) => ({ site: { id: 's' + index, name: 'Site' }, px: 200, py: 100 + dy }));
  const far = lib.smapLabels(points.map((point, index) => ({ ...point, px: 200 + index * 3 })), 's2', 400, 300);
  assert.equal(far[0].id, 's2', 'the first site comes first');
  assert.equal(lib.smapNearest(points, 200, 103, 10).site.id, 's1');
  assert.equal(lib.smapNearest(points, 300, 103, 10), null);
  const alone = [{ site: { id: 'c', name: 'Site' }, px: 200, py: 100 }];
  assert.equal(lib.smapLabels(alone, null, 400, 300)[0].anchor, 'start');
  assert.equal(lib.smapLabels(alone, null, 400, 300, alone, [[205, 60, 300, 140]])[0].anchor, 'end', 'a name is not below a button');
});

test('the rock section shows one dot for each site with a depth, and no dot covers another dot', () => {
  const deep = data.sites.filter(site => site.depth);
  const start = lib.smapShown(data.sites, new Set(lib.SMAP_HIDDEN));
  [[data.sites, 56, 260, 420], [start, 56, 137, 244], [start, 56, 128, 160]].forEach(([sites, x, room, h]) => {
    const dots = lib.smapDots(sites, x, room, h);
    assert.equal(dots.length, sites.filter(site => site.depth).length);
    assert.equal(new Set(dots.map(dot => `${dot.px.toFixed(2)} ${dot.py.toFixed(2)}`)).size, dots.length);
    dots.forEach(dot => {
      assert.ok(dot.px >= x && dot.px <= x + room + 0.01 && dot.py < h, `${dot.site.name} is outside of the drawing`);
      const [y0, y1] = dot.site.depth.map(depth => lib.smapDepthY(depth, h));
      assert.ok(dot.py > y0 - 7.1 && dot.py < y1 + 7.1, `the dot of ${dot.site.name} is not at its depth`);
    });
  });
  assert.ok(deep.length > 200);
  near(lib.smapDepthY(3000, 236), 136);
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
  SIZES.forEach(([w, h]) => {
    const world = lib.smapViewFor(null, w, h);
    const groups = lib.smapGroups(data.sites.map(site => { const [px, py] = lib.smapProject(site, world, w, h); return { site, px, py }; }), ['sleipner', 'quest']);
    const size = item => (item.members ? item.members.length : 1);
    assert.equal(groups.reduce((sum, item) => sum + size(item), 0), data.sites.length, 'no site is lost');
    ['sleipner', 'quest'].forEach(id => assert.ok(groups.some(item => item.site.id === id && !item.members), 'the chosen site stays alone'));
    // The numbers of two groups never cover each other.
    const circles = groups.filter(item => item.members);
    circles.forEach((one, k) => circles.slice(k + 1).forEach(two => {
      const distance = Math.hypot(one.px - two.px, one.py - two.py);
      assert.ok(distance > lib.smapRadius(size(one)) + lib.smapRadius(size(two)) - 4, `${size(one)} and ${size(two)} at ${distance.toFixed(1)}`);
    }));
    circles.forEach(({ members }) => {
      const next = lib.smapGroupView(members, world, w, h);
      if (next) assert.ok(next.s > world.s * 1.5);
      // These sites are too near to each other for the largest zoom, so a list opens.
      else members.forEach(site => assert.ok(Math.hypot(site.lon - members[0].lon, site.lat - members[0].lat) < 0.15, site.name));
    });
  });
  assert.equal(lib.smapMix([{ status: 'planned' }, { status: 'operating' }, { status: 'planned' }]), '1 in operation, 2 planned');
});

test('the filters show the correct sites', () => {
  const off = new Set(lib.SMAP_HIDDEN);
  const count = only => lib.smapShown(data.sites, off, only).length;
  assert.equal(count(), lib.SMAP_STATUS.reduce((sum, [id]) => sum + (off.has(id) ? 0 : lib.smapCount(data.sites, off, 'status', id)), 0));
  assert.ok(lib.smapShown(data.sites, off, { depth: true }).every(site => site.depth));
  assert.ok(lib.smapShown(data.sites, off, { pilot: true }).every(site => site.pilot));
  assert.ok(count({ depth: true }) > 100 && count({ pilot: true }) > 20 && count({ depth: true, pilot: true }) < count({ pilot: true }));
});

test('a source that gives two facts comes one time', () => {
  const list = lib.smapSources({ source: { name: 'A', url: 'https://a' }, statusSource: { name: 'B', url: 'https://b' }, depthSource: { name: 'A', url: 'https://a' } });
  assert.deepEqual(list.map(({ labels, source }) => [labels.join(', '), source.name]), [['Project, Depth', 'A'], ['Status', 'B']]);
  data.sites.forEach(site => assert.ok(lib.smapSources(site).length >= 1, site.id));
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

test('the charts count each storage site one time, and no oil project', () => {
  const stores = data.sites.filter(site => site.type !== 'oil');
  const sum = list => list.reduce((total, item) => total + item, 0);
  assert.equal(sum(lib.smapStageRows(stores).map(row => row.count)), stores.length);
  const now = Number(data.updated.slice(0, 4));
  const { years, last, ahead, undated, known, unknown } = lib.smapStartYears(stores, now);
  assert.equal(sum(years.filter(item => item.year <= now).map(item => item.operating.length + item.ended.length)), known, 'no site started after the last update');
  assert.equal(sum(years.map(item => item.construction.length)), ahead);
  assert.equal(ahead + undated, stores.filter(site => site.status === 'construction').length);
  assert.equal(years[years.length - 1].year, last);
  assert.equal(known + unknown, stores.filter(site => ['operating', 'ended'].includes(site.status)).length);
  const stored = lib.smapStoredRows(stores, 8);
  assert.equal(stored.rows.length, 8);
  stored.rows.forEach((site, k) => assert.ok(site.storedTo && (!k || site.storedTonnes <= stored.rows[k - 1].storedTonnes), site.id));
  assert.ok(stored.share > 0 && stored.share <= 100);
  const all = lib.smapCountryRows(stores, 999);
  assert.equal(sum(all.rows.map(row => row.sites.length)), all.total);
  // The note below the chart names these countries, so they must stay in the data.
  ['China', 'Russia'].forEach(country => assert.ok(all.rows.some(row => row.country === country)));
  const small = [{ status: 'ended', since: '2004-05', storedTonnes: 1 }, { status: 'operating', since: 2006, storedTonnes: 3 }, { status: 'ended', until: 2018 }, { status: 'construction', expected: 2009 }, { status: 'construction' }];
  const few = lib.smapStartYears(small, 2007);
  assert.deepEqual(few.years.map(item => [item.year, item.operating.length, item.ended.length]), [[2004, 0, 1], [2005, 0, 0], [2006, 1, 0], [2007, 0, 0], [2008, 0, 0], [2009, 0, 0]]);
  assert.deepEqual([few.known, few.unknown, few.ahead, few.undated, few.last], [2, 1, 1, 1, 2009]);
});

test('the UK part counts each UK site one time, by rock', () => {
  const stores = data.sites.filter(site => site.type !== 'oil');
  const { list, rows, room, known, fields } = lib.smapHome(stores, 'United Kingdom', 10);
  assert.ok(list.length > 20 && known >= room.length && room.length === 10);
  assert.equal(rows.reduce((sum, row) => sum + row.count, 0), list.length);
  assert.ok(rows.some(row => row.status === 'operating'), 'the row In operation stays, also without a site');
  // The colours of this part have only these two kinds of rock.
  list.forEach(site => assert.ok(['field', 'saline'].includes(site.type), site.id));
  room.forEach(site => assert.ok(!['ended', 'cancelled'].includes(site.status), site.id));
  assert.ok(fields > 0 && fields <= 100);
});

test('no text of the map shows a date as a number with a line', () => {
  data.sites.forEach(site => {
    const text = [lib.smapState(site), ...lib.smapFacts(site).flat()].join(' ');
    assert.doesNotMatch(text, /\d{4}-\d{2}|NaN|undefined|null/, site.id);
  });
});

test('the styles of the map change only the map page', () => {
  const sheet = read('storage-map.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...sheet.matchAll(/([^{}]+)\{/g)].map(match => match[1].trim()).filter(rule => !/^@|^(from|to)$/.test(rule));
  assert.ok(rules.length > 150);
  rules.flatMap(rule => rule.split(/,(?![^(]*\))/)).forEach(rule => assert.match(rule.trim(), /site-atlas|\.smap(?![a-z])/, rule));
  // Each class in the styles is in the page, so no old rule stays.
  const used = page + read('App.jsx') + read('Header.jsx') + read('Footer.jsx') + read('Primitives.jsx');
  new Set([...sheet.matchAll(/\.(smap[\w-]*)/g)].map(match => match[1])).forEach(name => assert.ok(used.includes(name), name + ' is not in the page'));
});

test('the dots of a group do not touch, and they stay in the group', () => {
  assert.equal(lib.smapPack(0, 10).length, 0);
  [1, 4, 25, 225].forEach(n => {
    const list = lib.smapPack(n, 10);
    assert.equal(list.length, n);
    list.forEach(([x, y], k) => {
      assert.ok(Math.hypot(x, y) + 5 <= lib.smapPackRadius(n, 10) + 2, `${n}: dot ${k} is out of the group`);
      list.slice(0, k).forEach(([a, b]) => assert.ok(Math.hypot(x - a, y - b) >= 9.5, `${n}: dot ${k} is on a different dot`));
    });
  });
});

test('the page asks for the pictures of the mountains one time, and they are small', () => {
  const html = read('storage-map.html');
  const early = [...html.matchAll(/<link rel="preload" as="image"[^>]* href="([^"]+)"/g)].map(match => match[1]);
  assert.equal(early.length, 2);
  early.forEach(url => {
    assert.ok(page.includes(`'${url}'`), `${url} is not the address in the page`);
    assert.ok(fs.statSync(path.join(root, url.split('?')[0])).size < 100000, url);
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
