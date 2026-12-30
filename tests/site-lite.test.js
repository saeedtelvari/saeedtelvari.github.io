// The light version for phones, and the still version after a crash.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const L = new Function(`${read('SiteLite.js')}\nreturn { siteLite, siteLiteLevel, siteLiteMark, SITE_LITE_KEY, SITE_STILL_KEY, SITE_STILL_MS };`)();
const storage = () => { const map = new Map(); return { map, getItem: key => (map.has(key) ? map.get(key) : null), setItem: (key, value) => map.set(key, String(value)), removeItem: key => map.delete(key) }; };

test('a computer has the full art, a touch screen has the light version, and the address can ask for a level', () => {
  assert.equal(L.siteLite, 0, 'no window, no light version');
  assert.equal(L.siteLiteLevel({ touch: false, store: storage(), now: 0 }), 0);
  assert.equal(L.siteLiteLevel({ touch: true, store: storage(), now: 0 }), 1);
  assert.equal(L.siteLiteLevel({ touch: true, store: null, now: 0 }), 1, 'blocked storage does not stop the page');
  assert.equal(L.siteLiteLevel({ touch: false, hash: '#lite=2&weather=rain', store: null, now: 0 }), 2);
});

test('a page that the browser closed by itself loads the still version for a week', () => {
  const store = storage(), day = 86400000;
  store.setItem(L.SITE_LITE_KEY, '1');
  assert.equal(L.siteLiteLevel({ touch: true, store, now: day }), 2, 'the mark is still there: a crash');
  assert.equal(L.siteLiteLevel({ touch: true, store, now: 7 * day }), 2);
  assert.equal(L.siteLiteLevel({ touch: true, store, now: 8 * day + 1 }), 1, 'then the light version again');
});

test('a normal exit, a hidden tab and a link to another page remove the mark', () => {
  const store = storage(), on = {}, win = { document: { hidden: false, addEventListener: (name, fn) => { on[name] = fn; } }, addEventListener: (name, fn) => { on[name] = fn; } };
  L.siteLiteMark(win, store);
  assert.ok(store.getItem(L.SITE_LITE_KEY));
  win.document.hidden = true; on.visibilitychange();
  assert.equal(store.getItem(L.SITE_LITE_KEY), null);
  win.document.hidden = false; on.visibilitychange();
  assert.ok(store.getItem(L.SITE_LITE_KEY));
  on.pagehide();
  assert.equal(store.getItem(L.SITE_LITE_KEY), null);
  on.pageshow();
  assert.ok(store.getItem(L.SITE_LITE_KEY), 'the page came back from the history');
});

test('the light version leaves out each heavy part', () => {
  const hero = read('SubsurfaceHero.jsx'), descent = read('GeologicalDescent.jsx'), css = read('colors_and_type.css');
  assert.match(read('HeroSea.jsx'), /useState\(siteLite \? 'svg' : 'gl'\)/);
  assert.match(hero, /\{!siteLite && \[\.\.\.new Set\(Object\.values\(photo\)\)\]/);
  assert.match(descent, /!canvasRef\.current \|\| siteLite\) return undefined/);
  assert.match(descent, /\{!siteLite && materials\.map/);
  assert.match(read('App.jsx'), /const siteReducedMotion = \(\) => siteLite === 2 \|\|/);
  assert.match(read('HeroPace.js'), /if \(siteLite\) heroPaceSet\(siteLite\);/);
  assert.match(css, /:root\[data-lite\] \* \{ -webkit-backdrop-filter: none !important; backdrop-filter: none !important; \}/);
  const build = read('build.js');
  assert.ok(build.indexOf("'SiteLite.js'") < build.indexOf("'Primitives.jsx'"), 'it runs before the art');
});
