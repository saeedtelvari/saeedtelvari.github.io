// The finder for open data: the pure helpers, the checker and the page wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { checkOpenData, KINDS, NEEDS, ACCESS } = require('../tools/check-open-data.js');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const exists = file => fs.existsSync(path.join(root, file));
const page = read('OpenDataPage.jsx');
const block = page.slice(page.indexOf('// ---- pure helpers'), page.indexOf('// ---- end pure helpers'));
const names = ['OD_DATA', 'OPEN_DATA_START', 'odOpen', 'odEndless', 'odDoubt', 'OD_NEEDS', 'OD_TRAYS', 'OD_FILTERS', 'OD_MARKS', 'OD_ACCESS', 'OD_EMPTY', 'odBytes', 'odKinds', 'odAt', 'odLength', 'odShape',
  'odSizeShort', 'odSizeLine', 'odFacts', 'odDate', 'odSafe', 'odSpoken', 'odFits', 'odShown', 'odNeedCount', 'odRemovals', 'odGroups',
  'odRead', 'odWrite', 'odOurs', 'odClip'];
const lib = new Function(`${block}\nreturn { ${names.join(', ')} };`)();
const near = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not near ${b}`);

// A small set for these tests only. The page never reads it.
const short = bytes => (bytes >= 1e9 ? `${bytes / 1e9} GB` : `${bytes / 1e6} MB`);
const make = (id, kind, needs, bytes, extra = {}) => ({
  id, name: `Test ${id}`, place: 'Test place', publisher: 'Test office', kind,
  has: Object.fromEntries(['grid', 'maps', 'wells', 'seismic', 'injection', 'lab'].map(need => [need, needs.includes(need) ? 'Test phrase' : null])),
  size: { text: bytes ? short(bytes) : null, bytes, basis: bytes ? 'sum' : null },
  formats: ['CSV'],
  licence: { name: 'Test licence', url: 'https://example.org/licence', commercial: 'yes', changed: 'yes', credit: 'yes', note: null },
  access: { type: 'direct', note: null },
  good: 'A test entry for a check of the page.', watch: null,
  links: { data: 'https://example.org/data', doi: null, paper: null },
  year: 2020, checked: '2026-12-31', unconfirmed: bytes || kind === 'portal' ? [] : ['size'],
  ...extra,
});
const entries = [
  make('b', 'co2-site', ['grid', 'wells'], 40e9),
  make('a', 'co2-site', ['grid'], 2e6, { access: { type: 'form', note: null } }),
  make('c', 'co2-site', ['grid', 'seismic'], null),
  make('d', 'lab', ['lab'], 9e9, { licence: { name: 'Test BY-NC 4.0', url: null, commercial: 'no', changed: 'same', credit: 'yes', note: null } }),
  make('e', 'portal', ['wells', 'seismic'], null),
];
const state = change => ({ ...lib.OD_EMPTY, ...change });
const ids = list => list.map(entry => entry.id);

test('several needs together mean AND, and each filter has its own rule', () => {
  assert.deepEqual(ids(lib.odShown(entries, state({ needs: ['grid'] }))), ['b', 'a', 'c']);
  assert.deepEqual(ids(lib.odShown(entries, state({ needs: ['grid', 'wells'] }))), ['b']);
  assert.deepEqual(ids(lib.odShown(entries, state({ filters: ['use'] }))), ['b', 'a', 'c', 'e']);
  assert.deepEqual(ids(lib.odShown(entries, state({ filters: ['signup'] }))), ['b', 'c', 'd', 'e']);
  // Under 10 GB needs a known size.
  assert.deepEqual(ids(lib.odShown(entries, state({ filters: ['size'] }))), ['a', 'd']);
  assert.deepEqual(ids(lib.odShown(entries, state({ q: 'test D' }))), ['d']);
  assert.equal(lib.odShown(entries, state({ q: 'PLACE office' })).length, entries.length);
});

test('the number on a need is the result when the visitor adds it', () => {
  const now = state({ needs: ['grid'] });
  assert.equal(lib.odNeedCount(entries, now, 'wells'), 1);
  assert.equal(lib.odNeedCount(entries, now, 'grid'), 3);
  assert.equal(lib.odNeedCount(entries, now, 'lab'), 0, 'this button is off');
});

test('with no result, the page finds each single removal that helps', () => {
  const now = state({ needs: ['grid', 'lab'], filters: ['size'] });
  assert.equal(lib.odShown(entries, now).length, 0);
  const removals = lib.odRemovals(entries, now);
  assert.deepEqual(removals.map(item => [item.name, item.count]), [['“Grid”', 1], ['“Lab data”', 1]]);
  assert.deepEqual(removals[0].next.needs, ['lab']);
  assert.deepEqual(lib.odRemovals(entries, state({ q: 'nothing' })).map(item => [item.name, item.count]), [['the search text', 5]]);
  assert.deepEqual(lib.odRemovals(entries, state({ needs: ['lab', 'grid'], q: 'nothing' })), []);
});

test('the length of a core has one scale with the marks on the tray', () => {
  assert.equal(lib.OD_MARKS.length, 8);
  lib.OD_MARKS.forEach((mark, i) => near(lib.odLength(10 ** (6 + i)), lib.odAt(i)));
  near(lib.odAt(7), 1);
  near(lib.odLength(1e11) - lib.odLength(1e10), lib.odLength(1e8) - lib.odLength(1e7));
  assert.ok(lib.odLength(200e3) > 0 && lib.odLength(200e3) < lib.odAt(0), 'a small core has a short minimum length');
  near(lib.odLength(5e14), 1);
  assert.equal(lib.odShape(entries[2]).end, 'broken');
  assert.equal(lib.odShape(entries[4]).end, 'faded');
  assert.equal(lib.odShape(entries[0]).end, 'cut');
});

test('a size that is not confirmed is not used', () => {
  const doubt = make('f', 'field', ['wells'], 3e9, { unconfirmed: ['size'] });
  assert.equal(lib.odBytes(doubt), null);
  assert.equal(lib.odSizeShort(doubt), 'size not confirmed');
  assert.equal(lib.odSizeLine(doubt), '3 GB, sum of the files', 'the label adds the mark after this text');
  assert.equal(lib.odSizeShort(entries[4]), 'no single size');
  assert.equal(lib.odSizeLine(entries[0]), '40 GB, sum of the files');
  assert.equal(lib.odSizeLine(make('h', 'lab', ['lab'], null)), '', 'the label then has the mark only');
});

test('a service or a collection without one size has a faded core, in each tray', () => {
  const service = make('i', 'lab', ['lab'], null, { size: { text: null, bytes: null, basis: 'open' }, unconfirmed: [] });
  assert.equal(lib.odShape(service).end, 'faded');
  assert.equal(lib.odSizeShort(service), 'no single size');
  assert.equal(lib.odSizeLine(service), 'No single size');
  assert.equal(lib.odShown([service], state({ filters: ['size'] })).length, 0);
  // Known sizes, then broken cores, then cores without an end.
  const tray = lib.odGroups([service, make('j', 'lab', ['lab'], null), make('k', 'lab', ['lab'], 5e12)])[0];
  assert.deepEqual(ids(tray.entries), ['k', 'j', 'i']);
});

test('the trays have their order, small before large, and an empty tray goes', () => {
  const groups = lib.odGroups(entries);
  assert.deepEqual(groups.map(group => group.id), ['co2-site', 'lab', 'portal']);
  assert.deepEqual(ids(groups[0].entries), ['a', 'b', 'c']);
  assert.deepEqual(lib.OD_TRAYS.map(([id]) => id), ['co2-site', 'synthetic', 'field', 'lab', 'regional', 'portal']);
  assert.deepEqual(lib.OD_TRAYS.slice(4).map(([, title]) => title), ['Maps and registers', 'Collections and portals']);
});

test('the address keeps the choice and ignores unknown values', () => {
  const full = state({ needs: ['grid', 'wells'], filters: ['use', 'signup', 'size'], q: 'north sea', open: 'sleipner-2019' });
  const hash = lib.odWrite(full);
  assert.equal(hash, '#need=grid,wells&use=commercial&signup=none&size=small&q=north%20sea&open=sleipner-2019');
  assert.deepEqual(lib.odRead(hash), full);
  assert.deepEqual(lib.odRead('#need=wells,gold,grid&use=private&size=&open=<b>&more=1'), state({ needs: ['grid', 'wells'] }));
  assert.equal(lib.odWrite(lib.OD_EMPTY), '');
  assert.deepEqual(lib.odRead('#need=wells,maps').needs, ['maps', 'wells']);
  assert.deepEqual(lib.OD_NEEDS.map(([id]) => id), ['grid', 'maps', 'wells', 'seismic', 'injection', 'lab']);
  assert.ok(lib.odOurs('') && lib.odOurs('#need=grid'));
  assert.ok(!lib.odOurs('#main-content'), 'the skip link does not clear the choice');
});

test('the three facts of a licence say only what the data shows', () => {
  assert.deepEqual(lib.odFacts(entries[3].licence), [['Commercial use', 'no'], ['Changed copies', 'same licence'], ['Credit', 'needed']]);
  const none = { name: null, commercial: 'unclear', changed: 'unclear', credit: 'maybe' };
  assert.deepEqual(lib.odFacts(none).map(([, words]) => words), Array(3).fill('not clear'));
  assert.equal(lib.odFacts({ ...none, credit: 'no' })[2][1], 'not needed');
});

test('the label knows each field that no source confirms, and such access is not "No sign-up"', () => {
  const doubts = (unconfirmed, field) => lib.odDoubt({ unconfirmed }, field);
  assert.ok(doubts(['grid'], 'grid') && doubts(['has.wells'], 'wells') && doubts(['has'], 'lab'));
  assert.ok(doubts(['links.data'], 'links') && doubts(['licence'], 'licence') && doubts(['size.bytes'], 'size'));
  assert.ok(!doubts(['size'], 'grid') && !doubts(['has'], 'licence') && !lib.odDoubt({}, 'size'));
  const open = make('g', 'lab', ['lab'], 1e6, { access: { type: null, note: null } });
  assert.equal(lib.odShown([open], state({ filters: ['signup'] })).length, 0);
  // Each of these fields has the same mark in the label.
  ['place', 'publisher', 'good', 'watch', 'size', 'licence', 'access', 'links'].forEach(field => assert.ok(page.includes(`doubt('${field}')`), field));
});

test('a wide screen starts with the chosen dataset when the results have it', () => {
  assert.equal(lib.OPEN_DATA_START, 'sleipner-2019-benchmark');
  const start = make(lib.OPEN_DATA_START, 'synthetic', ['grid'], 5e7);
  const groups = lib.odGroups([...entries, start]);
  assert.equal(lib.odOpen(groups, null, true), lib.OPEN_DATA_START);
  assert.equal(lib.odOpen(groups, 'd', true), 'd', 'the choice of the visitor comes first');
  assert.equal(lib.odOpen(groups, 'zzz', true), lib.OPEN_DATA_START);
  assert.equal(lib.odOpen(lib.odGroups(entries), null, true), 'a', 'else the first result');
  assert.equal(lib.odOpen(lib.odGroups([]), null, true), null);
  assert.equal(lib.odOpen(groups, null, false), null, 'a phone starts closed');
  assert.equal(lib.odOpen(groups, 'd', false), 'd');
});

test('dates, links, spoken names and breaks', () => {
  assert.equal(lib.odDate('2026-12-31'), '31 Dec 2026');
  assert.equal(lib.odSafe('javascript:alert(1)'), null);
  assert.equal(lib.odSafe('https://example.org/a'), 'https://example.org/a');
  assert.equal(lib.odSpoken(entries[0]), 'Test b. Grid and wells. 40 GB.');
  assert.match(lib.odClip(null, [0, 1, 1, 3], 1, false), /^polygon\(0px 0, /);
  assert.equal(lib.odClip(null, null, 1, true).split(',').length, 11, 'a broken end has more points');
});

test('the checker accepts a good file and finds each kind of error', () => {
  const good = { checked: '2026-12-31', entries };
  assert.deepEqual(checkOpenData(good), []);
  const wrong = change => checkOpenData({ checked: '2026-12-31', entries: [{ ...entries[0], ...change }] });
  assert.equal(checkOpenData({ checked: '2026-12-31', entries: [entries[0], entries[0]] }).length, 1, 'the id comes two times');
  assert.match(wrong({ kind: 'mine' })[0], /kind must be/);
  assert.match(wrong({ links: { data: 'http://example.org', doi: null, paper: null } })[0], /https/);
  assert.match(wrong({ size: { text: null, bytes: 5, basis: 'sum' } })[0], /size\.text is necessary/);
  assert.match(wrong({ size: { text: 'about 2 MB of files', bytes: 2e6, basis: 'sum' } })[0], /short form/);
  assert.deepEqual(wrong({ access: { type: null, note: null }, year: '2019', unconfirmed: ['grid', 'access'] }), []);
  assert.deepEqual(wrong({ size: { text: null, bytes: null, basis: 'open' } }), []);
  assert.match(wrong({ size: { text: '2 MB', bytes: 2e6, basis: 'open' } })[0], /open needs/);
  assert.match(wrong({ year: 'soon' })[0], /year/);
  assert.match(wrong({ name: 'x'.repeat(81) })[0], /more than 80/);
  assert.match(wrong({ has: { grid: null, maps: null, wells: null, seismic: null, injection: null, lab: null } })[0], /has is empty/);
  assert.match(wrong({ has: { grid: 'Test phrase', wells: null, seismic: null, injection: null, lab: null } })[0], /exactly the keys/);
  ['You should look here.', 'It may help.', 'It is the best set.', 'It is the first one.', 'You can’t miss it.', "It's large.", 'This would fit.']
    .forEach(text => assert.equal(wrong({ good: text }).length, 1, text));
  assert.deepEqual(wrong({ good: 'The licence dates from May 2019. It has the data of Sleipner’s wells.' }), []);
  assert.match(wrong({ watch: 'x'.repeat(221) })[0], /more than 220/);
});

test('the page and the checker know the same trays, needs and ways of access', () => {
  assert.deepEqual(lib.OD_TRAYS.map(([id]) => id).sort(), [...KINDS].sort());
  assert.deepEqual(lib.OD_NEEDS.map(([id]) => id), NEEDS);
  assert.deepEqual(Object.keys(lib.OD_ACCESS), ACCESS);
});

test('each entry of the data file is correct', { skip: !exists('assets/co2-open-data.json') && 'the data file does not exist yet' }, () => {
  assert.deepEqual(checkOpenData(JSON.parse(read('assets/co2-open-data.json'))), []);
});

test('only the open data page loads the finder, and the site links to it', () => {
  const html = read('open-data.html');
  assert.match(html, /<html lang="en" class="site-cores">/);
  assert.match(html, /data-page="open-data"/);
  assert.match(html, /<title>Open data for CO₂ storage models<\/title>/);
  assert.match(html, /rel="canonical" href="https:\/\/saeedtelvari\.github\.io\/open-data\.html"/);
  assert.match(html, /property="og:image" content="https:\/\/saeedtelvari\.github\.io\/assets\/social-card-open-data\.jpg"/);
  assert.match(html, /"@type":"CollectionPage"/);
  assert.match(html, /<noscript>[\s\S]*href="\.\/assets\/co2-open-data\.json"/);
  assert.ok(html.includes(`rel="preload" as="fetch" href="${lib.OD_DATA}"`), 'the page asks for the data early');
  // The page loads no code from other servers.
  const scripts = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map(match => match[1].split('?')[0]);
  assert.equal(scripts.length, 4);
  scripts.forEach(file => assert.ok(file.startsWith('./') && exists(file), file));
  assert.ok(html.indexOf('open-data-bundle.js') < html.indexOf('./bundle.js'), 'the page bundle comes first');
  ['index.html', 'cv.html', 'simulator.html', 've-story.html', 'geohackathon.html', 'storage-map.html']
    .forEach(file => assert.doesNotMatch(read(file), /open-data-bundle|open-data\.css/));
  const version = file => read(file).match(/\/bundle\.js\?v=(\d+)/)[1];
  assert.equal(version('open-data.html'), version('index.html'));
  assert.match(read('App.jsx'), /sitePage === 'open-data' && typeof OpenDataPage === 'function' \? <OpenDataStandalone \/>/);
  assert.match(read('build.js'), /const openDataFiles = \['OpenDataPage\.jsx'\];/);
  assert.match(read('build.js'), /\['open data', 'open-data', \[openDataCombined, combined\]\]/);
  assert.match(read('open-data-bundle.js'), /OpenDataPage/);
  assert.match(read('sitemap.xml'), /open-data\.html/);
  const projects = require('../site-content.js').SITE_PROJECTS;
  const project = projects[projects.findIndex(item => item.id === 'storage-map') + 1];
  assert.equal(project.id, 'open-data');
  assert.deepEqual(project.links, [{ label: 'Open the finder', href: './open-data.html' }]);
});

test('the texture tool is in the repository, without a personal path', () => {
  const tool = read('tools/open-data-textures.js');
  assert.match(tool, /node tools\/open-data-textures\.js/);
  assert.match(tool, /path\.resolve\(__dirname, '\.\.\/assets\/open-data'\)/);
  assert.doesNotMatch(tool, /Users[\\/]|\/home\/|AppData|scratch/i);
  lib.OD_NEEDS.forEach(([id]) => assert.ok(tool.includes(`const ${id} = () => {`), id));
});

test('the rocks are small pictures, one for each of the six needs', () => {
  const sheet = read('open-data.css');
  let total = 0;
  lib.OD_NEEDS.forEach(([id]) => {
    const file = `assets/open-data/rock-${id}.webp`;
    assert.ok(exists(file), file);
    assert.ok(sheet.includes(`url('./${file}?v=1')`), `${file} is not in the styles`);
    assert.ok(read('open-data.html').includes(`href="./${file}?v=1"`), `${file} has no preload`);
    total += fs.statSync(path.join(root, file)).size;
  });
  assert.ok(total < 90000, `${total} bytes`);
});

test('the styles change only this page, and they stay light', () => {
  const sheet = read('open-data.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/url\('[^']*'\)/g, 'url()');
  assert.doesNotMatch(sheet, /will-change/);
  [...sheet.matchAll(/backdrop-filter:\s*([^;}]+)/g)].forEach(match => assert.equal(match[1].trim(), 'none'));
  const rules = [...sheet.matchAll(/([^{};]+)\{/g)].map(match => match[1].trim()).filter(rule => !/^@|^(from|to)$/.test(rule));
  assert.ok(rules.length > 100);
  rules.flatMap(rule => rule.split(/,(?![^(]*\))/)).forEach(rule => assert.match(rule.trim(), /site-cores|\.odx(?![a-z])|\.is-/, rule));
  assert.match(sheet, /prefers-reduced-motion/);
});

test('the words of the page follow the rules of the site', () => {
  const words = page + read('open-data.html');
  assert.doesNotMatch(words, /\b(should|could|would|might|the best|the first|complete)\b/i);
  assert.match(page, /This list is a selection, not a full catalogue\. The data stays with its publishers: read their licence before you use it\./);
});

// The two pictures come later. This test fails until both files are in assets.
test('the project picture and the social card of the page exist', () => {
  const card = fs.readFileSync(path.join(root, 'assets/social-card-open-data.jpg'));
  assert.ok(card[0] === 0xff && card[1] === 0xd8 && card.length < 200000, 'the social card is a JPEG under 200 KB');
  const project = require('../site-content.js').SITE_PROJECTS.find(item => item.id === 'open-data');
  assert.equal(project.image.src, './assets/project-open-data.webp');
  assert.deepEqual([project.image.width, project.image.height], [640, 360]);
  assert.ok(exists(project.image.src), 'the project picture is missing');
});
