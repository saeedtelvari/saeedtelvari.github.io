// check-storage-sites.js — checks assets/co2-storage-sites.json, the data of storage-map.html.
//   node tools/check-storage-sites.js            checks the file and lists the entries that need a new look
//   node tools/check-storage-sites.js --months 3 uses a different age limit (the default is 6 months)
//   node tools/check-storage-sites.js --registers also lists the public registers to compare with the map
// The exit code is 1 only when an entry is wrong. Old entries are a reminder, not an error.
const fs = require('fs');
const path = require('path');

const STATUS = ['operating', 'construction', 'planned', 'ended', 'cancelled'];
const TYPES = ['saline', 'field', 'rock', 'coal', 'oil'];
const STAGES = ['permit', 'application', 'licence', 'announced'];
const CLOSED = /carbonstorage\.io|sonris|sonlite|udr\.epa\.gov|liuh886\.github\.io|gem\.wiki/;
const isDate = text => typeof text === 'string' && /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/.test(text);
const isDay = text => isDate(text) && text.length === 10;

const checkStorageSites = data => {
  const errors = [];
  const seen = new Set();
  if (!isDay(data.updated)) errors.push('updated: write a full date, such as 2027-06-30');
  (data.sites || []).forEach(site => {
    const bad = text => errors.push(`${site.id || site.name || '?'}: ${text}`);
    if (!/^[a-z0-9-]+$/.test(site.id || '')) bad('id must have only a-z, 0-9 and -');
    if (seen.has(site.id)) bad('id is not unique');
    seen.add(site.id);
    for (const key of ['name', 'country', 'note']) if (!site[key]) bad(`${key} is empty`);
    if (!(Math.abs(site.lat) <= 80)) bad('lat is out of range');
    if (!(Math.abs(site.lon) <= 180)) bad('lon is out of range');
    if (!STATUS.includes(site.status)) bad(`status must be one of ${STATUS.join(', ')}`);
    if (!TYPES.includes(site.type)) bad(`type must be one of ${TYPES.join(', ')}`);
    if (!['site', 'area'].includes(site.place)) bad('place must be site or area');
    if (typeof site.pilot !== 'boolean') bad('pilot must be true or false');
    if (site.since && site.until && String(site.since) > String(site.until) && !String(site.since).startsWith(String(site.until))) bad('since is after until');
    if (site.status === 'operating' && !site.since) bad('an operating site needs since');
    // The charts show a site in construction at its planned year. A year in the past is an old plan, so look for the new one or remove it.
    if ('expected' in site && !(site.status === 'construction' && Number.isInteger(site.expected) && site.expected >= Number(String(data.updated).slice(0, 4)))) bad('expected is the planned start year of a site in construction, not in the past');
    if (site.status === 'planned' ? !STAGES.includes(site.stage) : site.stage) bad(`only a planned site has a stage: ${STAGES.join(', ')}`);
    for (const key of ['rateMt', 'capacityMt']) if (key in site && !(site[key] > 0)) bad(`${key} must be a number, in million tonnes`);
    if (site.storedTonnes && !isDate(site.storedTo)) bad('storedTonnes needs storedTo');
    if (site.storedQualifier && !site.storedTonnes) bad('storedQualifier needs storedTonnes');
    if (site.depth) {
      const [top, bottom] = site.depth;
      if (site.depth.length !== 2 || !(top > 0 && top <= bottom && bottom < 8000)) bad('depth must be [top, bottom] in metres, less than 8000');
    }
    if (!site.source) bad('source is missing');
    for (const key of ['source', 'statusSource', 'depthSource', 'sizeSource', 'storedSource']) {
      const source = site[key];
      if (!source) continue;
      if (!source.name || !/^https?:\/\//.test(source.url || '')) bad(`${key} needs a name and a URL`);
      if (source.date !== null && !isDate(source.date)) bad(`${key} date must be YYYY, YYYY-MM or null`);
    }
    // A public page that we do not know can exist, so a note says only what our sources show.
    if ((site.note || '').length > 260) bad('note has more than 260 characters');
    if (/\bno [a-z ,]+ (is|are) public\b|\bnot public\b|\bthere (is|was) no (public|newer|news)\b/i.test(site.note)) bad('note: write "Our sources show no ...", not that something does not exist');
    if (/CO2|\bMt\b/.test(site.note)) bad('note: write CO₂ and million tonnes');
    if (!isDay(site.checked)) bad('checked must be a full date');
    else if (site.checked > data.updated) bad('checked is after updated');
    // These services do not allow automatic access or need a sign-in, so the map must not depend on them.
    Object.values(site).forEach(value => { if (value && value.url && CLOSED.test(value.url)) bad(`do not use ${value.url} as a source`); });
  });
  (data.tour || []).forEach(([id, question]) => { if (!seen.has(id) || !question) errors.push(`tour: ${id} must be the id of a site, with a question`); });
  (data.credits || []).forEach(credit => {
    if (!credit.name || !/^https?:\/\//.test(credit.url || '')) errors.push(`credits: ${credit.name || '?'} needs a name and a URL`);
    if (credit.licenceUrl && !/^https?:\/\//.test(credit.licenceUrl)) errors.push(`credits: ${credit.name} has a wrong licenceUrl`);
  });
  return errors;
};

// Entries with a checked date that is older than the limit. Ended and cancelled sites change seldom, so their limit is four times longer.
const oldStorageSites = (data, today, months = 6) => data.sites.filter(site => {
  const limit = new Date(today);
  limit.setMonth(limit.getMonth() - months * (['ended', 'cancelled'].includes(site.status) ? 4 : 1));
  return new Date(site.checked) < limit;
});

if (require.main === module) {
  const file = path.resolve(__dirname, '../assets/co2-storage-sites.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const at = process.argv.indexOf('--months');
  const months = at > 0 ? Number(process.argv[at + 1]) : 6;
  const errors = checkStorageSites(data);
  errors.forEach(error => console.error('✗ ' + error));
  const old = oldStorageSites(data, new Date(), months);
  console.log(`${data.sites.length} sites, ${errors.length} errors, ${old.length} entries to check again (older than ${months} months).`);
  old.forEach(site => console.log(`  ${site.checked}  ${site.name} (${site.status})  ${site.source.url}`));
  if (process.argv.includes('--registers')) {
    const { checked, registers } = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'storage-registers.json'), 'utf8'));
    console.log(`\n${registers.length} public registers, last compared on ${checked}:`);
    registers.forEach(item => console.log(`  ${item.region}: ${item.name}${item.rows ? ` (${item.rows} rows)` : ''}  ${item.url}`));
  }
  process.exitCode = errors.length ? 1 : 0;
}

module.exports = { checkStorageSites, oldStorageSites };
