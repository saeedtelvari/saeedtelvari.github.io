// OpenDataPage.jsx — a finder for public datasets that suit CO₂ storage models (open-data.html).
// Each dataset is a rock core in a steel tray. The length of the core shows the download size.
// Each name here starts with od or OD, because the page shares the global names with bundle.js.

const { useState, useEffect, useRef } = React;

// ---- pure helpers (tests/open-data.test.js evaluates this block)
const OD_DATA = './assets/co2-open-data.json';
// The dataset that is open at the start on a wide screen. Without it in the results, the top result opens.
const OPEN_DATA_START = 'sleipner-2019-benchmark';
const OD_NEEDS = [['grid', 'Grid'], ['maps', 'Maps'], ['wells', 'Wells'], ['seismic', 'Seismic'], ['injection', 'Injection history'], ['lab', 'Lab data']];
const OD_TRAYS = [['co2-site', 'CO₂ storage sites'], ['synthetic', 'Model benchmarks'], ['field', 'Oil and gas fields'],
  ['lab', 'Laboratory'], ['regional', 'Maps and registers'], ['portal', 'Collections and portals']];
// Each filter has a key and a value for the address, and its label.
const OD_FILTERS = [['use', 'commercial', 'Commercial use allowed'], ['signup', 'none', 'No sign-up'], ['size', 'small', 'Under 10 GB']];
const OD_MARKS = ['1 MB', '10 MB', '100 MB', '1 GB', '10 GB', '100 GB', '1 TB', '10 TB'];
// The mark of 1 MB has this part of the tray before it.
const OD_LEAST = 0.08;
const OD_SAY = { yes: 'yes', no: 'no', same: 'same licence', unclear: 'not clear' };
const OD_ACCESS = { direct: 'Direct download', form: 'Fill in a form first', account: 'Account needed', approval: 'Approval needed', request: 'Ask for the data' };
const OD_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// True when no source confirms this field of the entry, or this kind of data.
const odDoubt = (entry, field) => {
  const names = [field, `has.${field}`, ...(OD_NEEDS.some(([id]) => id === field) ? ['has'] : [])];
  return (entry.unconfirmed || []).some(name => names.includes(name) || String(name).startsWith(`${field}.`));
};
// A size counts only when it is confirmed.
const odBytes = entry => (entry.size.bytes > 0 && !odDoubt(entry, 'size') ? entry.size.bytes : null);
// A service or a collection has no one size.
const odEndless = entry => entry.kind === 'portal' || entry.size.basis === 'open';
const odKinds = entry => OD_NEEDS.map(([id]) => id).filter(id => entry.has[id]);
const odLabelOf = (list, id) => (list.find(item => item[0] === id) || [id, id])[1];
// The position of mark i on the tray, from 0 to 1.
const odAt = mark => OD_LEAST + (1 - OD_LEAST) * mark / (OD_MARKS.length - 1);
// The length of a core. A decade of bytes has the same length everywhere on the scale.
const odLength = bytes => (bytes < 1e6 ? OD_LEAST * 0.7 : odAt(Math.min(OD_MARKS.length - 1, Math.log10(bytes) - 6)));
const odShape = entry => {
  if (odEndless(entry)) return { length: 1, end: 'faded' };
  const bytes = odBytes(entry);
  return bytes === null ? { length: 0.3, end: 'broken' } : { length: odLength(bytes), end: 'cut' };
};
// The size in a row. A broken core always says that its size is not confirmed.
const odSizeShort = entry => {
  const { text } = entry.size;
  if (odEndless(entry)) return text && !odDoubt(entry, 'size') ? text : 'no single size';
  return odBytes(entry) !== null && text ? text : 'size not confirmed';
};
// The size in a label. An empty text means that we do not know the size.
const odSizeLine = entry => {
  const { text, basis } = entry.size;
  if (odEndless(entry) && !text) return 'No single size';
  if (!text) return '';
  return basis === 'sum' ? `${text}, sum of the files` : basis === 'stated' ? `${text}, stated by the publisher` : text;
};
// The three facts of a licence, as one line of text.
const odFacts = licence => [['Commercial use', licence.commercial], ['Changed copies', licence.changed], ['Credit', licence.credit]]
  .map(([label, value], i) => [label, i === 2 && value === 'yes' ? 'needed' : i === 2 && value === 'no' ? 'not needed' : OD_SAY[value] || OD_SAY.unclear]);
// A short date, so that it stays in the line of the size: 31 Dec 2026.
const odDate = text => {
  const [year, month, day] = String(text).split('-').map(Number);
  return OD_MONTHS[month - 1] ? `${day} ${OD_MONTHS[month - 1].slice(0, 3)} ${year}` : String(text);
};
const odSafe = url => (/^https:\/\//.test(url || '') ? url : null);
// A short last word stays with the word before it, so that it does not stand alone on a line.
const odTail = text => String(text || '').replace(/ (\S{1,8})$/, '\u00a0$1');
const odCountText = count => `${count} ${count === 1 ? 'dataset' : 'datasets'}`;
const odSpoken = entry => {
  const names = odKinds(entry).map(id => odLabelOf(OD_NEEDS, id).toLowerCase());
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names.join('');
  return [entry.name, list && list[0].toUpperCase() + list.slice(1), odSizeShort(entry)].filter(Boolean).join('. ') + '.';
};

// Text without accents and marks, for the search.
const odPlain = text => String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/₂/g, '2').replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const OD_TESTS = {
  use: entry => entry.licence.commercial === 'yes',
  signup: entry => entry.access.type === 'direct',
  size: entry => odBytes(entry) !== null && odBytes(entry) < 10e9,
};
const odFits = (entry, state) => {
  if (!state.needs.every(id => entry.has[id]) || !state.filters.every(key => OD_TESTS[key](entry))) return false;
  const text = odPlain(`${entry.name} ${entry.place || ''} ${entry.publisher}`);
  return odPlain(state.q).split(' ').every(word => text.includes(word));
};
const odShown = (entries, state) => entries.filter(entry => odFits(entry, state));
// The number on a need button: the result when this need is also in the choice.
const odNeedCount = (entries, state, id) => odShown(entries, state.needs.includes(id) ? state : { ...state, needs: [...state.needs, id] }).length;
// Each single choice that gives a result when the visitor removes it. The largest result comes first.
const odRemovals = (entries, state) => [
  ...state.needs.map(id => ({ name: `“${odLabelOf(OD_NEEDS, id)}”`, next: { ...state, needs: state.needs.filter(other => other !== id) } })),
  ...state.filters.map(key => ({ name: `“${OD_FILTERS.find(item => item[0] === key)[2]}”`, next: { ...state, filters: state.filters.filter(other => other !== key) } })),
  ...(state.q ? [{ name: 'the search text', next: { ...state, q: '' } }] : []),
].map(item => ({ ...item, count: odShown(entries, item.next).length })).filter(item => item.count).sort((a, b) => b.count - a.count);
// From small to large. A core without a confirmed size comes last.
const odOrder = (a, b) => {
  const [x, y] = [odBytes(a), odBytes(b)];
  if (x !== null && y !== null && x !== y) return x - y;
  if ((x === null) !== (y === null)) return x === null ? 1 : -1;
  // Without a size, a broken core comes before a core without an end.
  if (x === null && odEndless(a) !== odEndless(b)) return odEndless(a) ? 1 : -1;
  return a.name.localeCompare(b.name, 'en', { numeric: true });
};
const odGroups = entries => OD_TRAYS.map(([id, title]) => ({ id, title, entries: entries.filter(entry => entry.kind === id).sort(odOrder) }))
  .filter(group => group.entries.length);
// The open dataset: the one that the visitor picked. A wide screen always has one open.
const odOpen = (groups, asked, wide) => {
  const ids = groups.flatMap(group => group.entries.map(entry => entry.id));
  if (ids.includes(asked)) return asked;
  if (!wide) return null;
  return ids.includes(OPEN_DATA_START) ? OPEN_DATA_START : ids[0] || null;
};

// The address keeps the choice: #need=grid,wells&use=commercial&open=sleipner-2019
const OD_EMPTY = { needs: [], filters: [], q: '', open: null };
const odRead = hash => {
  const asks = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  const wanted = (asks.get('need') || '').split(',');
  return {
    needs: OD_NEEDS.map(([id]) => id).filter(id => wanted.includes(id)),
    filters: OD_FILTERS.filter(([key, value]) => asks.get(key) === value).map(([key]) => key),
    q: (asks.get('q') || '').slice(0, 60),
    open: /^[a-z0-9-]+$/.test(asks.get('open') || '') ? asks.get('open') : null,
  };
};
const odWrite = state => {
  const parts = [];
  if (state.needs.length) parts.push(`need=${state.needs.join(',')}`);
  OD_FILTERS.forEach(([key, value]) => { if (state.filters.includes(key)) parts.push(`${key}=${value}`); });
  if (state.q) parts.push(`q=${encodeURIComponent(state.q)}`);
  if (state.open) parts.push(`open=${state.open}`);
  return parts.length ? `#${parts.join('&')}` : '';
};
// A hash such as #main-content is a place on the page, not a choice.
const odOurs = hash => hash.length < 2 || hash.includes('=');

// The same dataset always gets the same pieces and breaks.
const odSeed = text => Array.from(text).reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) >>> 0, 7);
// A break between two pieces: four inset values in pixels, from the top to the bottom.
const OD_BREAKS = [[0, 1, 1, 3], [3, 2, 1, 0], [0, 2, 1, 2], [2, 0, 1, 3], [1, 0, 2, 1]];
// The outline of one piece. The two sides of a break fit together.
const odClip = (before, after, size, broken) => {
  const left = before ? before.map(value => (3 - value) * size) : [0, 0, 0, 0];
  const right = after ? after.map(value => value * size) : [0, 0, 0, 0];
  const x = value => (value ? `calc(100% - ${value}px)` : '100%');
  const end = broken
    ? [[9, 0], [2, 20], [11, 37], [0, 56], [7, 73], [3, 86], [10, 100]].map(([value, y]) => `${x(value * size)} ${y}%`)
    : right.map((value, i) => `${x(value)} ${[0, 34, 66, 100][i]}%`);
  return `polygon(${left[0]}px 0, ${end.join(', ')}, ${left[3]}px 100%, ${left[2]}px 66%, ${left[1]}px 34%)`;
};
// ---- end pure helpers

const OD_WIDE = '(min-width: 1024px)';
const odMedia = query => !!(window.matchMedia && window.matchMedia(query).matches);
const odStill = () => (typeof siteReducedMotion === 'function' && siteReducedMotion()) || odMedia('(prefers-reduced-motion: reduce)');

// The places of the trays and the rows before a change, for the slide after it.
const odPlaces = root => {
  const places = new Map();
  const base = root.getBoundingClientRect();
  root.querySelectorAll('[data-tray], [data-row]').forEach(node => {
    const box = node.getBoundingClientRect();
    places.set(node.dataset.tray ? `tray:${node.dataset.tray}` : node.dataset.row,
      { node, left: box.left - base.left, top: box.top - base.top, width: box.width, tray: node.closest('[data-tray]').dataset.tray });
  });
  return places;
};
// Cores that leave slide out of their tray. The other cores move to close the gap.
const odSlide = (root, ghosts, before) => {
  const now = odPlaces(root);
  const move = (node, frames, duration, fill = 'none') => node.animate(frames, { duration, fill, easing: 'cubic-bezier(.25,.8,.3,1)' });
  now.forEach((place, key) => {
    const old = before.get(key);
    const tray = key.startsWith('tray:');
    if (!old) {
      if (!tray) move(place.node, [{ transform: 'translateX(-36px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 260);
      return;
    }
    let dy = old.top - place.top;
    // A row moves with its tray. Only the movement inside the tray is its own.
    const [was, is] = [before.get(`tray:${place.tray}`), now.get(`tray:${place.tray}`)];
    if (!tray && was && is) dy -= was.top - is.top;
    if (Math.abs(dy) > 1) move(place.node, [{ transform: `translateY(${dy}px)` }, { transform: 'none' }], 270);
  });
  ghosts.textContent = '';
  before.forEach((old, key) => {
    if (now.has(key) || key.startsWith('tray:')) return;
    const ghost = old.node.cloneNode(true);
    ghost.removeAttribute('data-row');
    ghost.inert = true;
    const label = ghost.querySelector('.odx-label');
    if (label) label.remove();
    ghost.style.cssText = `position:absolute;left:${old.left}px;top:${old.top}px;width:${old.width}px`;
    ghosts.appendChild(ghost);
    move(ghost, [{ transform: 'none', opacity: 1 }, { transform: 'translateX(-70px)', opacity: 0 }], 210, 'forwards').onfinish = () => ghost.remove();
  });
};

// One core. The large core of a label uses the full width.
const OdCore = ({ entry, large, delay }) => {
  const shape = odShape(entry);
  const kinds = odKinds(entry).length ? odKinds(entry) : ['none'];
  const seed = odSeed(entry.id);
  const breaks = kinds.map((kind, i) => OD_BREAKS[(seed + i * 3) % OD_BREAKS.length]);
  const width = !large ? shape.length : shape.end === 'broken' ? 0.88 : 1;
  return (
    <span className={`odx-core is-${shape.end}`} style={{ width: `${width * 100}%`, '--n': kinds.length, '--d': delay }} aria-hidden="true">
      {kinds.map((kind, i) => (
        <span key={kind} className={`odx-rock odx-rock--${kind}`}
          style={{ flexGrow: 10 + (((seed >>> (i * 3)) % 5) - 2) * 0.8, '--x': `${-((seed + i * 137) % 312)}px`,
            clipPath: odClip(i && breaks[i - 1], i < kinds.length - 1 && breaks[i], large ? 1.7 : 1, shape.end === 'broken' && i === kinds.length - 1) }} />
      ))}
      {shape.end === 'broken' && <span className={`odx-chips odx-rock odx-rock--${kinds[kinds.length - 1]}`} />}
    </span>
  );
};

const OdPlug = ({ kind }) => <span className={`odx-plug odx-rock--${kind}`} aria-hidden="true" />;

const OdLink = ({ href, className, children }) => <a className={className} href={href} target="_blank" rel="noreferrer">{children}</a>;

// The one mark for a field that no source confirms. A comma comes before it when it follows a text.
const OdDoubt = ({ when, after, words = 'not confirmed' }) => (when ? <>{after ? ', ' : ''}<span className="odx-doubt">{words}</span></> : null);

// The label of one dataset, as on a core box. Below a row, the row already shows the name and the core.
const OdLabel = ({ entry, inline }) => {
  const { licence, access } = entry;
  const [data, paper, terms] = [entry.links.data, entry.links.paper, licence.url].map(odSafe);
  const size = odSizeLine(entry);
  const way = OD_ACCESS[access.type];
  const doubt = field => odDoubt(entry, field);
  const name = licence.name || (doubt('licence') ? '' : 'No licence named');
  return (
    <section className={inline ? 'odx-label is-inline' : 'odx-label'} aria-labelledby="odx-label-name">
      <h2 id="odx-label-name">{entry.name}</h2>
      <p className="odx-label__from">{entry.place ? `${entry.place}. ` : ''}Published by {entry.publisher}. <OdDoubt when={doubt('place') || doubt('publisher')} /></p>
      {!inline && <div className="odx-label__bed"><OdCore entry={entry} large /></div>}
      <p className="odx-label__good">{entry.good} <OdDoubt when={doubt('good')} /></p>
      {entry.watch && <p className="odx-label__watch"><strong>Watch out</strong> {entry.watch} <OdDoubt when={doubt('watch')} /></p>}
      <ul className="odx-label__has">
        {odKinds(entry).map(kind => (
          <li key={kind}><OdPlug kind={kind} /><span><b>{odLabelOf(OD_NEEDS, kind)}</b> {odTail(entry.has[kind])}<OdDoubt when={doubt(kind)} after={entry.has[kind]} /></span></li>
        ))}
      </ul>
      <dl className="odx-label__list">
        <div>
          <dt>Download</dt>
          <dd>{size}<OdDoubt when={!size || doubt('size')} after={size} words={size ? 'not confirmed' : 'size not confirmed'} />. <span className="odx-label__checked">Checked {odDate(entry.checked)}.</span></dd>
        </div>
        <div>
          <dt>Licence</dt>
          <dd>{name}<OdDoubt when={doubt('licence')} after={name} /></dd>
          <dd className="odx-label__facts">{odFacts(licence).map(([label, words]) => <span key={label}>{label}: <b>{words}</b>. </span>)}</dd>
          {licence.note && <dd className="odx-label__note">{licence.note}</dd>}
        </div>
        <div>
          <dt>Access</dt>
          <dd>{way}<OdDoubt when={!way || doubt('access')} after={way} />. {access.note}</dd>
        </div>
      </dl>
      <p className="odx-label__links">
        {data && <OdLink className="odx-open" href={data}>Open the data page</OdLink>}
        {paper && <OdLink href={paper}>Paper</OdLink>}
        {terms && <OdLink href={terms}>Licence text</OdLink>}
        <OdDoubt when={doubt('links')} words="link not confirmed" />
      </p>
    </section>
  );
};

const OdTray = ({ group, open, wide, onPick, order, tally }) => (
  <section className="odx-tray" data-tray={group.id} aria-labelledby={`odx-tray-${group.id}`}>
    <div className="odx-tray__edge">
      <h2 id={`odx-tray-${group.id}`}>{group.title}</h2>
      {tally}
      <div className="odx-scale" aria-hidden="true">
        {OD_MARKS.map((mark, i) => <span key={mark} style={{ left: `${odAt(i) * 100}%` }}>{mark}</span>)}
      </div>
    </div>
    <ul>
      {group.entries.map((entry, i) => {
        const chosen = entry.id === open;
        const size = odSizeShort(entry);
        return (
          <li key={entry.id} data-row={entry.id} className={chosen ? 'odx-slot is-chosen' : 'odx-slot'}>
            <button type="button" className="odx-row" aria-label={odSpoken(entry)} aria-current={wide && chosen ? 'true' : undefined}
              aria-expanded={wide ? undefined : chosen} onClick={event => onPick(entry.id, event)}>
              <span className="odx-row__name">{entry.name}</span>
              <span className="odx-row__bed"><OdCore entry={entry} delay={`${Math.min(order + i, 14) * 16}ms`} /></span>
              <span className={size === entry.size.text ? 'odx-row__size' : 'odx-row__size is-words'}>{size}</span>
            </button>
            {!wide && chosen && <OdLabel entry={entry} inline />}
          </li>
        );
      })}
    </ul>
  </section>
);

const OpenDataPage = () => {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [state, setState] = useState(() => odRead(window.location.hash));
  const [wide, setWide] = useState(() => odMedia(OD_WIDE));
  const [past, setPast] = useState(false);
  const [arriving, setArriving] = useState(true);
  const [, setWidth] = useState(0);
  const bar = useRef(null);
  const shelves = useRef(null);
  const ghosts = useRef(null);
  const needs = useRef(null);
  const before = useRef(null);
  const keep = useRef(null);
  const apply = useRef(null);
  const entries = data && data.entries;

  useEffect(() => {
    let live = true;
    fetch(OD_DATA).then(response => (response.ok ? response.json() : Promise.reject(new Error(response.status))))
      .then(json => { if (live) setData(json); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    const query = window.matchMedia(OD_WIDE);
    const change = () => setWide(query.matches);
    query.addEventListener('change', change);
    const read = () => { if (odOurs(window.location.hash)) apply.current(odRead(window.location.hash)); };
    const size = () => setWidth(window.innerWidth);
    window.addEventListener('hashchange', read);
    window.addEventListener('resize', size);
    return () => { query.removeEventListener('change', change); window.removeEventListener('hashchange', read); window.removeEventListener('resize', size); };
  }, []);

  useEffect(() => {
    // A link can name a dataset that the data does not have. The address then drops the name.
    const unknown = entries && !entries.some(entry => entry.id === state.open);
    const hash = odWrite(unknown ? { ...state, open: null } : state);
    if (hash === window.location.hash || !odOurs(window.location.hash)) return;
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search + hash);
  }, [state, entries]);

  // The cores slide into the trays one time, when the data arrives.
  useEffect(() => {
    if (!data) return undefined;
    // On a phone, a shared link opens at its row.
    const row = !odMedia(OD_WIDE) && state.open && shelves.current.querySelector(`[data-row="${state.open}"]`);
    if (row) row.scrollIntoView({ block: 'start', behavior: 'instant' });
    const timer = setTimeout(() => setArriving(false), 760);
    return () => clearTimeout(timer);
  }, [data]);

  // A small bar keeps the needs in reach after the visitor scrolls past them on a small screen.
  useEffect(() => {
    if (typeof IntersectionObserver !== 'function') return undefined;
    const watch = new IntersectionObserver(([item]) => setPast(!item.isIntersecting && item.boundingClientRect.top < 120), { rootMargin: '-56px 0px 0px 0px' });
    watch.observe(needs.current);
    return () => watch.disconnect();
  }, []);

  // On a phone, the bar shows the names of the chosen needs only when the row has room for them.
  React.useLayoutEffect(() => {
    const row = bar.current;
    if (!row) return;
    row.classList.remove('is-tight');
    if (row.scrollWidth > row.clientWidth) row.classList.add('is-tight');
  });

  React.useLayoutEffect(() => {
    if (before.current) {
      const places = before.current;
      before.current = null;
      odSlide(shelves.current, ghosts.current, places);
    }
    if (keep.current) {
      const { id, top } = keep.current;
      keep.current = null;
      const row = shelves.current.querySelector(`[data-row="${id}"]`);
      // The row that the visitor touched stays below the finger.
      if (row) window.scrollBy({ top: row.getBoundingClientRect().top - top, behavior: 'instant' });
    }
  });

  const change = next => {
    if (odWrite({ ...next, open: null }) !== odWrite({ ...state, open: null }) && !odStill()) before.current = odPlaces(shelves.current);
    setState(next);
  };
  apply.current = change;
  const flip = (field, id) => change({ ...state, [field]: state[field].includes(id) ? state[field].filter(other => other !== id) : [...state[field], id] });
  const clear = () => change({ ...OD_EMPTY, open: state.open });

  const shown = entries ? odShown(entries, state) : [];
  const groups = odGroups(shown);
  const open = odOpen(groups, state.open, wide);
  const chosen = wide && shown.find(entry => entry.id === open);
  const removal = entries && !shown.length ? odRemovals(entries, state)[0] : null;
  const choice = state.needs.length || state.filters.length || state.q;
  const pick = (id, event) => {
    if (!wide) keep.current = { id, top: event.currentTarget.parentNode.getBoundingClientRect().top };
    setState({ ...state, open: !wide && state.open === id ? null : id });
  };
  const count = entries ? `${shown.length} of ${odCountText(entries.length)}` : '';
  // On a phone, the number and "Clear" stand on the top tray. The styles hide this part on larger screens.
  const tally = (
    <span className="odx-tray__tally">
      <span aria-hidden="true">{count}</span>
      {!!choice && <button type="button" onClick={clear}>Clear</button>}
    </span>
  );
  let order = 0;

  const needButton = ([id, label], small) => {
    const on = state.needs.includes(id);
    const count = entries ? odNeedCount(entries, state, id) : null;
    return (
      <button key={id} type="button" className="odx-need" aria-pressed={on} disabled={!on && count === 0}
        aria-label={count === null ? label : `${label}, ${odCountText(count)}`} onClick={() => flip('needs', id)}>
        <span className="odx-need__socket"><OdPlug kind={id} /></span>
        {/* A phone has no room for the long name. The button keeps the full name for screen readers. */}
        <span className="odx-need__name">{id === 'injection' ? ['Injection', <span key="more" className="odx-need__more"> history</span>] : label}</span>
        {!small && <span className="odx-need__count">{count}</span>}
      </button>
    );
  };

  return (
    <div className="odx">
      <div className="odx-page">
        <div className="odx-main">
          <div className="odx-top">
            <h1>Open data for CO₂ storage models</h1>
            <p>Pick what your model needs. Each core is one public dataset, and a longer core is a larger download.</p>
            <label className="odx-search">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21" /></svg>
              <input type="search" value={state.q} maxLength="60" placeholder="Search a name or place" aria-label="Search a name or place"
                onChange={event => change({ ...state, q: event.target.value })} />
            </label>
          </div>

          <div className="odx-needs" role="group" aria-label="Your model needs" ref={needs}>
            {OD_NEEDS.map(need => needButton(need))}
          </div>
          <div className="odx-filters">
            {OD_FILTERS.map(([key, value, label]) => (
              <label key={key}><input type="checkbox" checked={state.filters.includes(key)} onChange={() => flip('filters', key)} />{label}</label>
            ))}
            <p aria-live="polite">{count}</p>
            <button type="button" disabled={!choice} onClick={clear}>Clear</button>
          </div>

          <div className={arriving && entries ? 'odx-shelves is-arriving' : 'odx-shelves'} ref={shelves}>
            {!entries && <p className="odx-none" role="status">{failed ? 'The data did not load. Load the page again.' : 'The data loads.'}</p>}
            {entries && !shown.length && (
              <div className="odx-none">
                <p>{removal ? `No dataset fits all your choices: remove ${removal.name} to see ${odCountText(removal.count)}.` : 'No dataset fits all your choices.'}</p>
                <button type="button" onClick={() => change(removal ? removal.next : OD_EMPTY)}>{removal ? `Remove ${removal.name}` : 'Clear all choices'}</button>
              </div>
            )}
            {groups.map((group, i) => {
              const start = order;
              order += group.entries.length;
              return <OdTray key={group.id} group={group} open={open} wide={wide} onPick={pick} order={start} tally={i ? null : tally} />;
            })}
            <div className="odx-ghosts" ref={ghosts} aria-hidden="true" />
          </div>

          <div className="odx-foot">
            <p>This list is a selection, not a full catalogue. The data stays with its publishers: read their licence before you use it.</p>
            <p><a href={`mailto:${SITE_LINKS.email}?subject=Open%20data%20page`}>Write to me about a missing dataset or a change</a></p>
          </div>
        </div>
        {wide && <aside className="odx-side">{chosen && <OdLabel key={chosen.id} entry={chosen} />}</aside>}
      </div>
      {!wide && past && entries && (
        <div className="odx-bar">
          <div ref={bar} className={state.needs.length < 3 ? 'has-names' : undefined} role="group" aria-label="Your model needs">{OD_NEEDS.map(need => needButton(need, true))}</div>
          <p><b>{shown.length}</b> <span>{shown.length === 1 ? 'dataset' : 'datasets'}</span></p>
        </div>
      )}
    </div>
  );
};

Object.assign(window, { OpenDataPage });
