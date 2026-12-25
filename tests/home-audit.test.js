// Checks for the homepage audit: sources for the speed-up claim, the amount of text, the CV PDF and small accessibility fixes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('the hero summary links to the id of the paper card', () => {
  const hero = read('SubsurfaceHero.jsx');
  const sections = read('HomeSections.jsx');
  const content = read('site-content.js');
  const link = hero.match(/href="#(pub-[a-z0-9-]+)".*>paper, 2026<\/a>/);
  assert.ok(link, 'the summary has a "paper, 2026" link');
  const paper = content.match(/id: '(ve-depleted-gas-2026)'/);
  assert.ok(paper, 'the paper has a publication id');
  assert.equal(link[1], `pub-${paper[1]}`);
  assert.match(sections, /id=\{`pub-\$\{pub\.id\}`\}/, 'each publication card gets the id pub-<id>');
  assert.match(hero, /about two orders of magnitude faster than full 3D/);
  assert.match(read('index.html'), /about two orders of magnitude faster \(paper, 2026\)/);
});

test('the top section stays short, and the publications show the two latest papers first', () => {
  const words = text => text.split(/\s+/).filter(Boolean).length;
  const content = new Function(`${read('site-content.js')}\nreturn { SITE_PUBLICATIONS };`)();
  const years = content.SITE_PUBLICATIONS.map(pub => Number(pub.year));
  assert.deepEqual(years, [...years].sort((a, b) => b - a), 'the latest papers come first');
  const sections = read('HomeSections.jsx');
  assert.match(sections, /const SITE_PUBS_SHOWN = 2;/);
  assert.match(sections, /aria-expanded=\{expanded\} aria-controls="pubs-list"/, 'a button opens the older papers');
  const plain = html => html.replace(/<[^>]*>/g, ' ').replace(/\{' '\}/g, ' ').replace(/\s+/g, ' ').trim();
  const hero = read('SubsurfaceHero.jsx').match(/<p className="hero-summary[^>]*>([\s\S]*?)<\/p>/)[1];
  const loader = read('index.html').match(/<p class="hero-summary">([\s\S]*?)<\/p>/)[1];
  assert.match(plain(hero), /^I build fast models of CO 2 storage in depleted gas fields, about two orders of magnitude faster than full 3D/);
  assert.ok(words(plain(hero)) <= 28, 'the hero has one sentence');
  assert.match(plain(loader), /^I build fast models of CO 2 storage in depleted gas fields, about two orders of magnitude faster than full 3D/, 'the loader shows the same text');
  assert.doesNotMatch(read('SubsurfaceHero.jsx') + read('colors_and_type.css'), /hero-doors/);
});

test('the CV PDF is off the site until its print layout is fixed, and the Contact section links to the web CV', () => {
  assert.ok(!fs.existsSync(path.join(root, 'assets', 'cv.pdf')), 'no cv.pdf in the site');
  for (const file of ['SubsurfaceHero.jsx', 'HomeSections.jsx', 'CVPage.jsx', 'site-content.js', 'Header.jsx', 'Footer.jsx']) {
    assert.doesNotMatch(read(file), /cv\.pdf|CV \(PDF\)/, `${file} has no link to the CV PDF`);
  }
  assert.match(read('HomeSections.jsx'), /<p className="contact__cv"><a href="\.\/cv\.html">CV<\/a><\/p>/);
});

test('the speed button name contains its visible text', () => {
  const hero = read('SubsurfaceHero.jsx');
  const button = hero.match(/hero-player__speed"[^>]*aria-label=\{`([^`]*)`\}>([^<]*)</);
  assert.ok(button, 'the speed button was found');
  assert.equal(button[2], '{speed}×');
  assert.ok(button[1].includes('${speed}×'), `the name "${button[1]}" starts with the visible text`);
});

test('the BibTeX of the VE paper is an @article entry with the journal, the DOI and the year', () => {
  const sandbox = new Function(`${read('site-content.js')}\nreturn SITE_PUBLICATIONS;`);
  const paper = sandbox().find(pub => pub.id === 've-depleted-gas-2026');
  assert.ok(paper, 'the paper is in the list');
  assert.match(paper.bibtex, /^@article\{/);
  assert.match(paper.bibtex, /journal=\{Geoenergy Science and Engineering\}/);
  assert.match(paper.bibtex, /pages=\{214990\}/);
  assert.match(paper.bibtex, /doi=\{10\.1016\/j\.geoen\.2026\.214990\}/);
  assert.match(paper.bibtex, /year=\{2026\}/);
});

test('the JSON-LD email is a plain address', () => {
  const html = read('index.html');
  const json = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1]);
  assert.equal(json.email, 'st4014@hw.ac.uk');
  assert.ok(!json.email.includes('mailto:'));
});

test('the demos say which model they show, and the receipt does not claim a speed-up', () => {
  const hero = read('SubsurfaceHero.jsx');
  assert.match(hero, /<p>Teaching model of a saline aquifer, 10 km wide/);
  assert.match(hero, /The depleted-gas model is in the 2026 paper\./);
  const receipt = hero.match(/const heroReceiptText = [\s\S]*?\n};/)[0];
  assert.doesNotMatch(receipt, /100×/);
  assert.match(read('hero-simulation-worker.js'), /performance\.now\(\)/);
  assert.match(hero, /hero-simulation-worker\.js\?v=12/);
  assert.match(read('site-content.js'), /It is a teaching model of a saline aquifer\. The depleted-gas model is in the 2026 paper\./);
});

test('the loader shows the hero text, and the font sheets do not block the first paint', () => {
  for (const page of ['index.html', 'cv.html']) {
    const html = read(page);
    assert.match(html, /<link rel="preload" as="style" href="https:\/\/fonts\.googleapis\.com[^"]*display=swap" onload="this\.onload=null;this\.rel='stylesheet'">/, page);
    assert.match(html, /<noscript><link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com/, page);
  }
  const loader = read('index.html').match(/<div id="app-loader"[\s\S]*?<div class="shell-progress">/)[0];
  assert.match(loader, /class="hero-role"/);
  assert.match(loader, /Sa’eed Telvari/);
  assert.match(loader, /class="hero-summary"/);
});

test('the footer links are at least 24 px tall, and the simulator main can take focus', () => {
  assert.match(read('colors_and_type.css'), /\.site-footer__links a \{[^}]*min-height: 2[4-9]px/);
  assert.match(read('App.jsx'), /<main id="main-content" tabIndex=\{-1\}><SimulatorPage \/><\/main>/);
});
