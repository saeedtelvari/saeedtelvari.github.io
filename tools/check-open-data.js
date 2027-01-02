// check-open-data.js — checks assets/co2-open-data.json, the data of open-data.html.
//   node tools/check-open-data.js              checks the data file
//   node tools/check-open-data.js other.json   checks a different file
// The exit code is 1 when the file or an entry is wrong.
const fs = require('fs');
const path = require('path');

const KINDS = ['co2-site', 'synthetic', 'field', 'lab', 'regional', 'portal'];
const NEEDS = ['grid', 'maps', 'wells', 'seismic', 'injection', 'lab'];
// "open": a service or a collection without one size.
const BASIS = ['stated', 'sum', 'open', null];
const ACCESS = ['direct', 'form', 'account', 'approval', 'request'];
const YES = ['yes', 'no', 'unclear'];
const UNCONFIRMED = ['name', 'place', 'publisher', 'kind', 'has', 'size', 'formats', 'licence', 'access', 'good', 'watch', 'links', 'year'];
// The longest text of each field, in characters. The page has room for this much.
const MOST = { name: 80, publisher: 90, place: 60, has: 90, good: 220, watch: 220, note: 200 };
// The size text is the short form. The field size.basis says how we know it.
const SIZE = /^\d+(\.\d+)? (B|KB|MB|GB|TB)$/;
// Words that our own notes do not use. The month May is permitted.
const FORBIDDEN = [
  [/\b(should|could|would|might)\b/i, 'a forbidden verb'],
  [/\bmay\b|(^|[.!?]\s+)May\b(?!\s+\d)/, 'the word "may"'],
  [/\bthe (first|best)\b/i, 'a claim such as "the first" or "the best"'],
  [/\b[a-z]+n['’]t\b|\b[a-z]+['’](re|ve|ll|d|m)\b|\b(it|that|there|here|he|she|what|who|where|how|let)['’]s\b/i, 'a contraction'],
];

const isDay = text => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(text || '');
const isText = value => typeof value === 'string' && value.trim() !== '';
const isTextOrNull = value => value === null || isText(value);
const isLink = value => /^https:\/\/[^\s"<>]+$/.test(value || '');

const checkOpenData = data => {
  const errors = [];
  const seen = new Set();
  if (!isDay(data && data.checked)) errors.push('checked: write a full date, such as 2026-12-31');
  if (!data || !Array.isArray(data.entries) || !data.entries.length) return [...errors, 'entries: the list is empty'];
  data.entries.forEach((entry, index) => {
    const bad = text => errors.push(`${entry.id || entry.name || `entry ${index + 1}`}: ${text}`);
    const short = (field, value, most) => { if (typeof value === 'string' && value.length > most) bad(`${field} has more than ${most} characters`); };
    const note = (field, value, most) => {
      if (typeof value !== 'string') return;
      short(field, value, most);
      FORBIDDEN.forEach(([pattern, name]) => { if (pattern.test(value)) bad(`${field} has ${name}`); });
    };

    if (!/^[a-z0-9-]+$/.test(entry.id || '')) bad('id must have only a-z, 0-9 and -');
    if (seen.has(entry.id)) bad('id is not unique');
    seen.add(entry.id);
    for (const field of ['name', 'publisher']) {
      if (!isText(entry[field])) bad(`${field} is empty`);
      short(field, entry[field], MOST[field]);
    }
    if (!isTextOrNull(entry.place)) bad('place must be a text or null');
    short('place', entry.place, MOST.place);
    if (!KINDS.includes(entry.kind)) bad(`kind must be one of ${KINDS.join(', ')}`);

    const has = entry.has || {};
    if (NEEDS.some(need => !(need in has)) || Object.keys(has).length !== NEEDS.length) bad(`has must have exactly the keys ${NEEDS.join(', ')}`);
    if (NEEDS.every(need => !has[need])) bad('has is empty: give a phrase for one kind of data or more');
    NEEDS.forEach(need => {
      if (need in has && !isTextOrNull(has[need])) bad(`has.${need} must be a text or null`);
      note(`has.${need}`, has[need], MOST.has);
    });

    const unconfirmed = Array.isArray(entry.unconfirmed) ? entry.unconfirmed : null;
    if (!unconfirmed || unconfirmed.some(field => ![...UNCONFIRMED, ...NEEDS].includes(String(field).split('.')[0]))) bad('unconfirmed must be a list of field names');
    const size = entry.size || {};
    if (!(size.text === null || SIZE.test(size.text))) bad('size.text must be the short form, such as "1.6 MB", or null');
    if (!(size.bytes === null || (Number.isFinite(size.bytes) && size.bytes > 0))) bad('size.bytes must be a number above 0, or null');
    if (!BASIS.includes(size.basis)) bad('size.basis must be stated, sum, open or null');
    if (size.basis === 'open' && (size.text !== null || size.bytes !== null)) bad('size.basis open needs size.text and size.bytes null');
    const open = unconfirmed && unconfirmed.includes('size');
    if (size.bytes && !size.text) bad('size.text is necessary when size.bytes has a value');
    if (size.bytes && !size.basis && !open) bad('size.basis is necessary when size.bytes has a value');
    if (size.text && !size.bytes && !open && entry.kind !== 'portal') bad('size.text without size.bytes needs "size" in unconfirmed');

    if (!Array.isArray(entry.formats) || !entry.formats.every(isText)) bad('formats must be a list of texts');

    const licence = entry.licence || {};
    if (!isTextOrNull(licence.name)) bad('licence.name must be a text or null');
    if (!(licence.url === null || isLink(licence.url))) bad('licence.url must be an https link or null');
    if (!YES.includes(licence.commercial)) bad('licence.commercial must be yes, no or unclear');
    if (![...YES, 'same'].includes(licence.changed)) bad('licence.changed must be yes, no, same or unclear');
    if (!YES.includes(licence.credit)) bad('licence.credit must be yes, no or unclear');
    note('licence.note', licence.note, MOST.note);

    const access = entry.access || {};
    if (!(access.type === null || ACCESS.includes(access.type))) bad(`access.type must be one of ${ACCESS.join(', ')}, or null`);
    note('access.note', access.note, MOST.note);

    if (!isText(entry.good)) bad('good is empty');
    note('good', entry.good, MOST.good);
    if (!isTextOrNull(entry.watch)) bad('watch must be a text or null');
    note('watch', entry.watch, MOST.watch);

    const links = entry.links || {};
    if (!isLink(links.data)) bad('links.data must be an https link');
    for (const key of ['doi', 'paper']) {
      if (!(links[key] === null || isLink(links[key]))) bad(`links.${key} must be an https link or null`);
    }
    if (!(entry.year === null || /^(19[5-9]\d|20[0-3]\d)$/.test(String(entry.year)))) bad('year must be a year or null');
    if (!isDay(entry.checked)) bad('checked must be a full date');
    else if (isDay(data.checked) && entry.checked > data.checked) bad('checked is after the date of the file');
  });
  return errors;
};

if (require.main === module) {
  const file = path.resolve(process.argv[2] || path.join(__dirname, '../assets/co2-open-data.json'));
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    console.error(`✗ ${file}: ${error.message}`);
    process.exit(1);
  }
  const errors = checkOpenData(data);
  errors.forEach(error => console.error('✗ ' + error));
  const entries = (data && data.entries) || [];
  console.log(`${entries.length} entries (${KINDS.map(kind => `${entries.filter(entry => entry.kind === kind).length} ${kind}`).join(', ')}), ${errors.length} errors.`);
  process.exitCode = errors.length ? 1 : 0;
}

module.exports = { checkOpenData, KINDS, NEEDS, ACCESS };
