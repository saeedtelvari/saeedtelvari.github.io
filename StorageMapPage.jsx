// StorageMapPage.jsx — the world map of CO2 storage sites (storage-map.html).
// All site data comes from assets/co2-storage-sites.json. Edit that file to update the map; no build is necessary.
// Every top-level name starts with smap or Smap, because the page shares the global scope with bundle.js.

const { useState, useEffect, useMemo, useRef, useCallback } = React;

const smapRelief = () => window.matchMedia('(max-width: 640px)').matches
  ? './assets/storage-relief-small.webp?v=1' : './assets/storage-relief.webp?v=1';
const SMAP_DATA = './assets/co2-storage-sites.json';
const SMAP_LAND = './assets/land-110m.json?v=1';
const SMAP_EUROPE = './assets/land-europe.json?v=2';

const SMAP_STATUS = [
  ['operating', 'Operating'],
  ['construction', 'Under construction'],
  ['planned', 'Planned'],
  ['ended', 'Ended'],
];
const SMAP_TYPES = [
  ['saline', 'Saline aquifer'],
  ['field', 'Former oil or gas field'],
  ['rock', 'Reactive rock'],
];
// [west, south, east, north] in degrees.
const SMAP_REGIONS = [
  ['world', 'World', null],
  ['north-sea', 'North Sea', [-7, 50.8, 13, 61.5]],
  ['north-america', 'North America', [-128, 25, -76, 58]],
  ['asia', 'Asia', [94, -6, 146, 46]],
  ['australia', 'Australia', [108, -43, 156, -8]],
];

// ---- pure helpers (tests/storage-map.test.js evaluates this block)
const SMAP_RAD = Math.PI / 180;
const smapClamp = (value, low, high) => Math.max(low, Math.min(high, value));

// Miller projection, in degree units. y increases to the south, as on the screen.
const smapY = lat => -1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * lat * SMAP_RAD)) / SMAP_RAD;
const SMAP_TOP = -119;
const SMAP_BOTTOM = 71;

const SMAP_WEST = -180;
const SMAP_EAST = 180;

// The initial map includes the full set of sites even on a narrow screen.
const smapBaseScale = (w, h) => Math.min(w / 334, h / 164);
const SMAP_MAX_ZOOM = 125;

// Keep the view inside the world. A world that is smaller than the map stays in the middle.
const smapHold = (value, low, high, half) => (high - low <= half * 2 ? (low + high) / 2 : smapClamp(value, low + half, high - half));
const smapLimit = (view, w, h) => {
  const base = smapBaseScale(w, h);
  const s = smapClamp(view.s, base, base * SMAP_MAX_ZOOM);
  return { s, x: smapHold(view.x, SMAP_WEST, SMAP_EAST, w / 2 / s), y: smapHold(view.y, SMAP_TOP, SMAP_BOTTOM, h / 2 / s) };
};

const smapViewFor = (box, w, h) => {
  if (!box) return smapLimit({ s: 0, x: 4, y: smapY(30) }, w, h);
  const [west, south, east, north] = box;
  const top = smapY(north);
  const bottom = smapY(south);
  const s = Math.min(w / (east - west), h / (bottom - top));
  return smapLimit({ s, x: (west + east) / 2, y: (top + bottom) / 2 }, w, h);
};

// Zoom by a factor. The point (px, py) of the map stays below the pointer.
const smapZoomAt = (view, factor, px, py, w, h) => {
  const base = smapBaseScale(w, h);
  const s = smapClamp(view.s * factor, base, base * SMAP_MAX_ZOOM);
  const dx = px - w / 2;
  const dy = py - h / 2;
  return smapLimit({ s, x: view.x + dx / view.s - dx / s, y: view.y + dy / view.s - dy / s }, w, h);
};

const smapProject = (site, view, w, h) => [(site.lon - view.x) * view.s + w / 2, (smapY(site.lat) - view.y) * view.s + h / 2];

// The site nearest to a pointer, or null when none is inside the radius.
const smapNearest = (points, px, py, radius) => {
  let best = null;
  let bestDistance = radius;
  points.forEach(point => {
    const distance = Math.hypot(point.px - px, point.py - py);
    if (distance <= bestDistance) { best = point; bestDistance = distance; }
  });
  return best;
};

// Greedy label placement, keeping the selected names ahead of secondary labels.
// Widths include the nearby-site count. Never paint a name over another target.
const smapLabels = (points, firstId, w, h, obstacles = []) => {
  const placed = [...obstacles];
  const hits = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  const labels = [];
  const ordered = points.slice().sort((a, b) => (b.site.id === firstId) - (a.site.id === firstId));
  for (const point of ordered) {
    const { site, px, py, important } = point;
    if (point.hide || px < 0 || py < 0 || px > w || py > h) continue;
    const width = point.width || site.name.length * 7 + 8;
    const height = important ? 32 : 20;
    const dx = width / 2 + (important ? 23 : 14);
    const dy = height / 2 + (important ? 23 : 14);
    const offsets = [[dx, 0], [-dx, 0], [0, -dy], [0, dy]];
    if (important) {
      for (const lift of [dy, dy * 1.5, dy * 2, dy * 2.5]) {
        offsets.push([dx, lift], [-dx, lift], [dx, -lift], [-dx, -lift], [0, lift], [0, -lift]);
      }
    }
    for (const [ox, oy] of offsets) {
      const x = smapClamp(px + ox, width / 2 + 4, w - width / 2 - 4);
      const y = py + oy;
      const box = [x - width / 2 - 2, y - height / 2 - 2, x + width / 2 + 2, y + height / 2 + 2];
      if (box[1] < 2 || box[3] > h - 2 || placed.some(rect => hits(box, rect))) continue;
      if (points.some(p => hits(box, [p.px - 12, p.py - 12, p.px + 12, p.py + 12]))) continue;
      // A leader must not appear to connect the label to a different marker.
      const u = x - px, v = y - py;
      if (important && points.some(p => {
        if (p === point) return false;
        const t = smapClamp(((p.px - px) * u + (p.py - py) * v) / (u * u + v * v), 0, 1);
        return Math.hypot(p.px - px - t * u, p.py - py - t * v) < 15;
      })) continue;
      placed.push(box);
      labels.push({ id: site.id, x, y, width });
      break;
    }
  }
  return labels;
};

// TopoJSON to one SVG path in map units.
const smapLandPath = topology => {
  const { scale, translate } = topology.transform;
  const arcs = topology.arcs.map(arc => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => { x += dx; y += dy; return [x * scale[0] + translate[0], y * scale[1] + translate[1]]; });
  });
  const parts = [];
  const addRing = indexes => {
    const ring = [];
    indexes.forEach(index => {
      const points = index < 0 ? arcs[~index].slice().reverse() : arcs[index];
      points.forEach((point, k) => { if (k > 0 || ring.length === 0) ring.push(point); });
    });
    // Antarctica is below the map.
    if (ring.every(point => point[1] < -58)) return;
    // A ring that crosses the date line runs on without a jump. Then it is drawn on both sides of the map.
    let turn = 0;
    const flat = ring.map(([lon, lat], k) => {
      if (k > 0) {
        const jump = lon - ring[k - 1][0];
        if (jump > 180) turn -= 360;
        else if (jump < -180) turn += 360;
      }
      return [lon + turn, smapY(smapClamp(lat, -84, 84))];
    });
    const west = Math.min(...flat.map(point => point[0]));
    const east = Math.max(...flat.map(point => point[0]));
    [0, west < -180.01 ? 360 : 0, east > 180.01 ? -360 : 0].filter((shift, k) => k === 0 || shift).forEach(shift => {
      parts.push('M' + flat.map(([x, y]) => (x + shift).toFixed(2) + ' ' + y.toFixed(2)).join('L') + 'Z');
    });
  };
  const visit = geometry => {
    if (geometry.type === 'GeometryCollection') geometry.geometries.forEach(visit);
    else if (geometry.type === 'Polygon') geometry.arcs.forEach(addRing);
    else if (geometry.type === 'MultiPolygon') geometry.arcs.forEach(polygon => polygon.forEach(addRing));
  };
  Object.values(topology.objects).forEach(visit);
  return parts.join('');
};

// The finer coast of Europe (assets/land-europe.json) to a path, with the box that it covers.
const smapDetail = file => {
  const [west, south, east, north] = file.box;
  const path = file.rings.map(ring => {
    let x = 0;
    let y = 0;
    const points = [];
    for (let k = 0; k < ring.length; k += 2) {
      x += ring[k];
      y += ring[k + 1];
      points.push((x / 100).toFixed(2) + ' ' + smapY(y / 100).toFixed(3));
    }
    return 'M' + points.join('L') + 'Z';
  }).join('');
  return { x: west, y: smapY(north), w: east - west, h: smapY(south) - smapY(north), path };
};

// ---- the depth column
const SMAP_DEPTH_MAX = 5000;
const SMAP_SURFACE = 36;
const smapDepthY = (depth, h) => SMAP_SURFACE + depth / SMAP_DEPTH_MAX * (h - SMAP_SURFACE);

// One bar for each site with a depth. Bars that would touch go to the next lane.
const smapWells = (sites, x, room, h) => {
  const lanes = [];
  const wells = sites.filter(site => site.depth).sort((a, b) => a.depth[0] - b.depth[0] || a.depth[1] - b.depth[1]).map(site => {
    const y0 = smapDepthY(site.depth[0], h) - 3;
    const y1 = Math.max(smapDepthY(site.depth[1], h) + 3, y0 + 7);
    let lane = lanes.findIndex(end => end + 3 < y0);
    if (lane < 0) lane = lanes.length;
    lanes[lane] = y1;
    return { site, lane, y0, y1 };
  });
  const step = Math.min(17, room / Math.max(1, lanes.length - 1));
  return wells.map(({ lane, ...well }) => ({ ...well, wx: x + lane * step }));
};

// A straight bore stops at the reported top of the interval.
const smapWellPath = (from, to) => `M${to.wx} ${from ? from.py : SMAP_SURFACE}V${to.y0.toFixed(1)}`;

const smapAmount = tonnes => tonnes >= 1e6
  ? `${(tonnes / 1e6).toFixed(tonnes >= 1e7 ? 0 : 1).replace(/\.0$/, '')} million tonnes`
  : `${Number(tonnes.toPrecision(3)).toLocaleString('en-GB')} tonnes`;

const SMAP_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// '2026-09' becomes 'Sep 2026'. '2026' stays '2026'.
const smapDate = text => {
  const [year, month] = String(text).split('-');
  return month ? `${SMAP_MONTHS[Number(month) - 1]} ${year}` : year;
};

const smapDepth = ([top, bottom]) => {
  const number = value => value.toLocaleString('en-GB');
  return top === bottom ? `about ${number(top)} m` : `${number(top)} to ${number(bottom)} m`;
};

const smapYears = site => {
  if (site.since && site.until) return site.since === site.until ? String(site.since) : `${site.since} to ${site.until}`;
  if (site.since) return `since ${site.since}`;
  return site.until ? `until ${site.until}` : '';
};

// Fold accents and punctuation so e.g. "snohvit", "hellisheidi" and "k12b" work.
const smapFold = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/ø/g, 'o').replace(/ð/g, 'd').replace(/₂/g, '2').replace(/[^a-z0-9]/g, '');

const smapMatches = (site, query) => {
  const field = smapFold([site.name, site.country, site.id, site.type, site.status, site.pilot ? 'pilot' : ''].join(' '));
  return query.trim().split(/\s+/).every(word => field.includes(smapFold(word)));
};

// Merge nearby symbols in screen space. Recheck each new centre, including exact
// coincidences at maximum zoom. No site coordinates are moved or discarded.
const smapGroups = (points, distance) => {
  const groups = [];
  for (const point of points) {
    const group = { px: point.px, py: point.py, members: [point], rank: point.rank || 0 };
    let near;
    while ((near = smapNearest(groups, group.px, group.py, distance))) {
      groups.splice(groups.indexOf(near), 1);
      const n = near.members.length / (group.members.length + near.members.length);
      // A group containing a selected site stays pinned to its real location.
      const weight = group.rank || near.rank ? Number(near.rank > group.rank) : n;
      group.px += (near.px - group.px) * weight;
      group.py += (near.py - group.py) * weight;
      group.rank = Math.max(group.rank, near.rank);
      group.members.push(...near.members);
    }
    groups.push(group);
  }
  return groups;
};

const smapBounds = sites => {
  const lons = sites.map(site => site.lon), lats = sites.map(site => site.lat);
  const west = Math.min(...lons), east = Math.max(...lons);
  const south = Math.min(...lats), north = Math.max(...lats);
  const dx = Math.max(0.8, (east - west) * .24);
  const dy = Math.max(0.6, (north - south) * .26);
  return [west - dx, south - dy, east + dx, north + dy];
};

const smapFiltered = (sites, filters) => sites.filter(site =>
  (!filters.status.length || filters.status.includes(site.status)) &&
  (!filters.type.length || filters.type.includes(site.type)) &&
  (!filters.depth || site.depth) && (!filters.pilot || site.pilot));

const smapEmpty = { status: [], type: [], depth: false, pilot: false };
const smapToggle = (filters, key, value, total) => {
  const values = filters[key];
  const next = values.includes(value) ? values.filter(v => v !== value) : values.concat(value);
  return { ...filters, [key]: next.length === total ? [] : next };
};
// ---- end pure helpers


const smapLabelOf = (list, id) => (list.find(([key]) => key === id) || ['', ''])[1];
const smapReduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const smapDay = text => Number(text.slice(-2)) + ' ' + smapDate(text);
const smapStatus = site => [smapLabelOf(SMAP_STATUS, site.status), site.status === 'planned' ? '' : smapYears(site)].filter(Boolean).join(' · ');
const smapShortDepth = site => !site.depth ? 'Unknown depth' : smapDepth(site.depth).replace(' to ', '–').replace('about ', '≈');
const smapAlphabetical = (a, b) => a.name.localeCompare(b.name, 'en');

const useSmapSize = ref => {
  const [size, setSize] = useState([0, 0]);
  React.useLayoutEffect(() => {
    const node = ref.current;
    const update = () => setSize([node.clientWidth, node.clientHeight]);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return size;
};

const SMAP_ICONS = {
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6',
  filters: 'M3 7h3m6 0h9M3 17h10m6 0h2M12 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM19 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  tour: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM10 8l6 4-6 4Z',
  left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7',
  plus: 'M4 12h16M12 4v16', minus: 'M4 12h16', close: 'M5 5l14 14M5 19 19 5',
  compare: 'M4 5h6v14H4ZM14 5h6v14h-6ZM12 2v20',
  link: 'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 11v6M12 7v.6',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2q-9 10 0 20 9-10 0-20Z',
  pin: 'M19 10q0 4-7 12-7-8-7-12a7 7 0 0 1 14 0ZM14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
  source: 'M13 4h7v7M20 4 9 15M10 5H4v15h15v-6',
  layers: 'm2 7 10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5',
};
const SmapIcon = ({ name, size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
  stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={SMAP_ICONS[name]} /></svg>;

const SmapDot = ({ status }) => <i aria-hidden="true" className={`smap-dot smap-${status}`} />;

const SmapDialog = ({ title, children, close }) => {
  const dialog = useRef(null);
  React.useLayoutEffect(() => {
    const element = dialog.current;
    element.showModal();
    element.querySelector('input[type=search]')?.focus();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} className="smap-dialog" aria-labelledby="smap-dialog-title" onCancel={close}
    onClick={e => { if (e.target === dialog.current) close(); }}>
    <div className="smap-inner">
      <div className="smap-row"><h2 id="smap-dialog-title">{title}</h2>
        <button aria-label="Close" onClick={close}><SmapIcon name="close" size={21} /></button>
      </div>
      {children}
    </div>
  </dialog>;
};

const SmapFilters = ({ filters, all, apply }) => {
  const [draft, change] = useState(filters);
  const count = smapFiltered(all, draft).length;
  return <>
    <small>Leave a group unchecked to include all its options.</small>
    {[['status', 'Status', SMAP_STATUS], ['type', 'Storage setting', SMAP_TYPES]].map(([key, label, options]) =>
      <fieldset key={key}><legend>{label}</legend>
        {options.map(([id, name]) => <label key={id}>
          <input type="checkbox" checked={draft[key].includes(id)} onChange={() => change(smapToggle(draft, key, id, options.length))} />
          {key === 'status' && <SmapDot status={id} />}{name}
        </label>)}
      </fieldset>)}
    <fieldset><legend>Include only</legend>
      {[['depth', 'Sites with a reported depth'], ['pilot', 'Pilots']].map(([key, label]) => <label key={key}>
        <input type="checkbox" checked={draft[key]} onChange={() => change({ ...draft, [key]: !draft[key] })} />{label}
      </label>)}
    </fieldset>
    <div className="smap-row"><button onClick={() => change(smapEmpty)}>Clear filters</button>
      <button className="smap-primary" disabled={!count} onClick={() => apply(draft)}>{count ? `Show ${count} ${count === 1 ? 'site' : 'sites'}` : 'No matches'}</button></div>
  </>;
};

const SmapIndex = ({ sites, choose, fit, reset, compare }) => {
  const [query, find] = useState('');
  const [sort, setSort] = useState('name');
  const rows = sites.filter(site => smapMatches(site, query)).sort((a, b) =>
    (sort === 'depth' ? (a.depth?.[0] ?? Infinity) - (b.depth?.[0] ?? Infinity)
      : sort === 'country' ? a.country.localeCompare(b.country) : 0) || smapAlphabetical(a, b));
  const list = useRef(null);
  const onKey = event => {
    const index = Array.from(list.current.children).indexOf(event.target);
    if (event.key === 'Enter' && event.target.type === 'search' && rows.length && !event.nativeEvent.isComposing) {
      event.preventDefault();
      choose(rows[0]);
    }
    if (['ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      const next = index + (event.key === 'ArrowUp' ? -1 : 1);
      if (next < 0) event.currentTarget.querySelector('input').focus();
      else list.current.children[next]?.focus();
    }
  };
  return <div className="smap-index" onKeyDown={onKey}>
    {compare && <p>Choose a second site to compare with <strong>{compare.name}</strong>.</p>}
    <label className="smap-query"><SmapIcon name="search" /><input type="search" value={query} aria-label="Search by site or country" placeholder="Search by site or country"
      onChange={e => { find(e.target.value); list.current.scrollTop = 0; }} /></label>
    <div className="smap-row smap-sort">
      <span role="status">{rows.length} {rows.length === 1 ? 'site' : 'sites'}</span>
      {reset && <button onClick={reset}>Clear filters</button>}
      {fit ? <button onClick={fit}>Zoom to group <SmapIcon name="plus" size={15} /></button>
        : <label>Sort by <select value={sort} onChange={e => { setSort(e.target.value); list.current.scrollTop = 0; }}>
          <option value="name">Name</option><option value="country">Country</option><option value="depth">Depth</option>
        </select></label>}
    </div>
    {!rows.length && <p>No matching sites. Try another name or country.</p>}
    <div ref={list} className="smap-results">{rows.map(site =>
      <button key={site.id} onClick={() => choose(site)}>
        <SmapDot status={site.status} /><span><strong>{site.name}</strong><small>{site.country}{site.place === 'area' && ' · Approx. location'} · {smapLabelOf(SMAP_STATUS, site.status)}</small></span>
        <span>{smapShortDepth(site)}</span>
      </button>)}</div>
  </div>;
};


// The world relief is already in Miller coordinates. Fetch vector coasts only
// as a fallback or when the requested scale exceeds the relief resolution.
const SmapLand = React.memo(({ zoomed, europe }) => {
  const [land, setLand] = useState('');
  const [detail, setDetail] = useState(null);
  const [failed, fail] = useState(false);
  const needLand = zoomed || failed;
  useEffect(() => {
    if (needLand && !land) smapRead(SMAP_LAND).then(smapLandPath).then(setLand).catch(console.error);
  }, [needLand]);
  useEffect(() => {
    if (zoomed && europe && !detail) smapRead(SMAP_EUROPE).then(smapDetail).then(setDetail).catch(console.error);
  }, [zoomed && europe]);
  return <>
    {!failed && <image className="smap-relief" href={smapRelief()} x="-180" y="-120" width="360" height="240" onError={() => fail(true)} />}
    <defs><linearGradient id="smap-poles" x2="0" y2="1">
      <stop stopColor="var(--sea)" /><stop offset=".05" stopColor="var(--sea)" stopOpacity="0" />
      <stop offset=".75" stopColor="var(--sea)" stopOpacity="0" /><stop offset=".82" stopColor="var(--sea)" />
    </linearGradient></defs>
    <rect x="-180" y="-120" width="360" height="240" fill="url(#smap-poles)" />
    {needLand && land && <g opacity={failed ? 1 : .89}>
      <rect x="-180" y="-120" width="360" height="240" fill="var(--sea)" />
      <path className="smap-land" d={land} />
      {europe && detail && <><rect fill="var(--sea)" x={detail.x} y={detail.y} width={detail.w} height={detail.h} />
        <path className="smap-land" fillRule="evenodd" d={detail.path} /></>}
    </g>}
  </>;
});

const SmapGrid = ({ view, w, h }) => {
  const step = [1, 2, 5, 10, 15, 30, 60].find(d => d * view.s >= 68) || 60;
  const lines = [];
  for (let d = -180; d <= 180; d += step) {
    const x = (d - view.x) * view.s + w / 2;
    if (x > 0 && x < w) lines.push(<path key={'x' + d} d={`M${x} 0v${h}`} />);
    if (Math.abs(d) > 80) continue;
    const y = (smapY(d) - view.y) * view.s + h / 2;
    if (y > 0 && y < h) lines.push(<path key={'y' + d} d={`M0 ${y}h${w}`} />);
  }
  return <g className="smap-grid">{lines}</g>;
};

const SmapSymbol = ({ group, label, onOpen, focusable, onKey }) => {
  const { site, members, px, py, important, letter } = group;
  const count = members.length;
  const cluster = count > 1;
  const labelName = letter === 'A+B' ? 'Shared marker' : site.name + (site.place === 'area' ? ' ≈' : '');
  const hint = cluster ? `${labelName} +${count - 1}, ${count} nearby sites` : `${labelName}, ${site.country}, ${smapStatus(site)}`;
  return <button className={`smap-mark${important ? ' smap-active' : ''}${important === 2 ? ' smap-second' : ''}`}
    style={{ left: px, top: py }} aria-label={hint + (site.place === 'area' ? ', approximate location' : '')} tabIndex={focusable ? 0 : -1}
    onKeyDown={onKey} onClick={() => onOpen(group)}>
    {cluster && !important ? <span className="smap-count">{count}</span> :
      important ? <span className={letter ? 'smap-target smap-letter' : 'smap-target'}>{letter}{!label && cluster && <b>{count}</b>}</span> : <SmapDot status={site.status} />}
    {label && <span className="smap-name" style={{ left: label.x - px + 16, top: label.y - py + 16, maxWidth: label.width }}>
      <span>{labelName}</span>{cluster && <b>+{count - 1}</b>}
    </span>}
    <span className="smap-preview" aria-hidden="true" style={{ left: group.previewX, top: group.previewY, transform: group.previewY < 0 ? 'translate(-50%,-100%)' : 'translateX(-50%)' }}>
      {cluster ? <><strong>{count} nearby sites</strong>{members.slice(0, 3).map(p => p.site.name).join(', ')}{count > 3 && '…'}</>
        : <><strong>{labelName}</strong>{site.country} · {smapShortDepth(site)}</>}
    </span>
  </button>;
};

// Pan, pinch and zoom share one view. Use a fresh origin whenever a finger
// joins or leaves, so releasing the second finger never produces a tap.
const SmapMap = ({ sites, active, other, choose, showGroup, request, region, changeRegion }) => {
  const canvas = useRef(null);
  const [w, h] = useSmapSize(canvas);
  const [camera, setCamera] = useState(null);
  const frame = useRef(0);
  const pointers = useRef(new Map());
  const origin = useRef(null);
  const moved = useRef(false);
  const current = useRef(null);
  const [focusId, focus] = useState('');
  const base = smapBaseScale(w, h);
  const view = w && h ? camera ? smapLimit(camera, w, h) : smapViewFor(null, w, h) : null;
  current.current = view;

  const move = next => { current.current = next; setCamera(next); };
  const flyTo = useCallback(target => {
    cancelAnimationFrame(frame.current);
    const from = current.current;
    if (!from || smapReduced()) { move(target); return; }
    const start = performance.now();
    const step = now => {
      const t = smapClamp((now - start) / 340, 0, 1);
      const ease = 1 - (1 - t) ** 3;
      const s = from.s * Math.pow(target.s / from.s, ease);
      const k = Math.abs(target.s - from.s) < .00001 ? ease : (1 / from.s - 1 / s) / (1 / from.s - 1 / target.s);
      move({ s, x: from.x + (target.x - from.x) * k, y: from.y + (target.y - from.y) * k });
      if (t < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }, []);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const fit = box => {
    const target = smapViewFor(box, w, h);
    // Leave room for the region switcher and touch targets on regional maps.
    return box ? smapLimit({ ...target, s: target.s * .8, y: target.y - 16 / target.s }, w, h) : target;
  };
  const go = id => {
    autoFrame.current = null;
    changeRegion(id);
    flyTo(fit(SMAP_REGIONS.find(r => r[0] === id)[2]));
  };
  const lastSize = useRef(null);
  const autoFrame = useRef(null);
  React.useLayoutEffect(() => {
    if (!view) return;
    cancelAnimationFrame(frame.current);
    const old = lastSize.current;
    if (region) move(fit(SMAP_REGIONS.find(r => r[0] === region)[2]));
    else if (autoFrame.current?.box) move(fit(autoFrame.current.box));
    else if (autoFrame.current && active && old) {
      // A taller site note must not interrupt a flight and strand the pin off screen.
      const [x, y] = smapProject(active, view, w, h);
      if (x < 20 || y < 60 || x > w - 20 || y > h - 20) move(smapLimit({ ...view, x: active.lon, y: smapY(active.lat) }, w, h));
    }
    else if (old) move(smapLimit({ ...camera, s: camera.s * base / old }, w, h));
    lastSize.current = base;
  }, [w, h]);
  React.useLayoutEffect(() => {
    if (!view || !request) return;
    autoFrame.current = request;
    const box = request.box;
    if (box) { changeRegion(''); flyTo(fit(box)); return; }
    if (!active) return;
    const [x, y] = smapProject(active, view, w, h);
    if (x < 25 || y < 70 || x > w - 25 || y > h - 25) {
      changeRegion('');
      flyTo(smapLimit({ s: Math.max(view.s, base * 3), x: active.lon, y: smapY(active.lat) }, w, h));
    }
  }, [request, !!view]);

  const zoom = (factor, px = w / 2, py = h / 2, fly = true) => {
    autoFrame.current = null;
    const next = smapZoomAt(current.current, factor, px, py, w, h);
    changeRegion('');
    if (fly) flyTo(next);
    else { cancelAnimationFrame(frame.current); move(next); }
  };
  const wheel = useRef(null);
  wheel.current = event => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const box = canvas.current.getBoundingClientRect();
    zoom(Math.exp(-smapClamp(event.deltaY, -60, 60) * .01), event.clientX - box.left, event.clientY - box.top, false);
  };
  useEffect(() => {
    const node = canvas.current;
    const listen = event => wheel.current(event);
    node.addEventListener('wheel', listen, { passive: false });
    return () => node.removeEventListener('wheel', listen);
  }, []);

  const gesture = () => {
    const [a, b = a] = pointers.current.values();
    const rect = canvas.current.getBoundingClientRect();
    return { x: (a.clientX + b.clientX) / 2 - rect.left, y: (a.clientY + b.clientY) / 2 - rect.top,
      d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), view: current.current };
  };
  const down = e => {
    if (e.button !== 0) return;
    cancelAnimationFrame(frame.current);
    pointers.current.set(e.pointerId, e);
    moved.current = pointers.current.size > 1;
    origin.current = gesture();
    e.target.setPointerCapture(e.pointerId);
  };
  const drag = e => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, e);
    const start = origin.current;
    const { x, y, d } = gesture();
    if (!moved.current && Math.hypot(x - start.x, y - start.y) < 5) return;
    if (!canvas.current.hasPointerCapture(e.pointerId)) canvas.current.setPointerCapture(e.pointerId);
    moved.current = true;
    autoFrame.current = null;
    changeRegion('');
    const v = start.d ? smapZoomAt(start.view, d / start.d, start.x, start.y, w, h) : start.view;
    move(smapLimit({ s: v.s, x: v.x - (x - start.x) / v.s, y: v.y - (y - start.y) / v.s }, w, h));
  };
  const up = e => {
    if (!pointers.current.delete(e.pointerId)) return;
    if (pointers.current.size) origin.current = gesture();
  };


  const ratio = view ? view.s / base : 1;
  const points = view ? sites.map(site => {
    const [px, py] = smapProject(site, view, w, h);
    return { site, px, py, rank: site === active ? 2 : site === other ? 1 : 0 };
  }).filter(p => p.px >= 10 && p.px <= w - 10 && p.py >= 10 && p.py <= h - 10) : [];
  const groups = smapGroups(points, 32).map(group => {
    const primary = group.members.find(p => p.site === active);
    const second = group.members.find(p => p.site === other);
    const chosen = primary || second;
    const important = primary ? 1 : second ? 2 : 0;
    const site = (chosen || group.members[0]).site;
    const count = group.members.length;
    const width = Math.min(w - 20, Math.ceil(site.name.length * 7.6) + (important ? (count > 1 ? 54 : 26) : 12) + (site.place === 'area' ? 15 : 0));
    const letter = primary && second ? 'A+B' : other && important ? (primary ? 'A' : 'B') : '';
    const hide = !important && (count > 1 || (ratio < 1.8 && (w < 640 || (!site.depth && site.place === 'area'))));
    const previewX = smapClamp(group.px, 111, w - 111) - group.px + 16;
    const previewY = group.py < 155 ? 50 : -12;
    return { ...group, ...chosen, site, important, width, letter, hide, previewX, previewY };
  }).sort((a, b) => Number(!!b.important) - Number(!!a.important) || a.py - b.py);
  const small = window.matchMedia('(max-width: 960px)').matches;
  const controls = [[0, 0, w < 760 ? 168 : 444, small ? 52 : 66], [w - (small ? 96 : 155), 0, w, small ? 54 : 66]];
  const labels = smapLabels(groups, active?.id, w, h, controls);
  const focusIndex = Math.max(0, groups.findIndex(g => g.site.id === focusId));
  const keyDown = e => {
    if (!view) return;
    const arrows = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    const direction = arrows[e.key];
    if (e.key === '+' || e.key === '=') zoom(1.8);
    else if (e.key === '-') zoom(1 / 1.8);
    else if (e.key === 'Home') go('world');
    else if (direction) {
      autoFrame.current = null;
      changeRegion('');
      flyTo(smapLimit({ ...view, x: view.x + direction[0] * w * .2 / view.s, y: view.y + direction[1] * h * .2 / view.s }, w, h));
    } else return;
    e.preventDefault();
  };
  const cycle = (event, index) => {
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const next = (index + (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1) + groups.length) % groups.length;
    focus(groups[next].site.id);
    canvas.current.querySelectorAll('.smap-mark')[next].focus({ preventScroll: true });
  };
  const open = group => group.members.length === 1 ? choose(group.site) : showGroup(group.members.map(p => p.site));
  const oceans = [['North Atlantic', -41, 26], ['Pacific Ocean', -135, -9], ['Indian Ocean', 71, -25], ['South Atlantic', -22, -32]];
  return <div className="smap-map">
    <div className="smap-canvas" ref={canvas} tabIndex={0} role="region" aria-label="Storage map. Arrow keys pan, plus and minus zoom, Home resets. Tab to the sites, then use arrow keys and Enter."
      onKeyDown={keyDown} onPointerDown={down} onPointerMove={drag} onPointerUp={up} onPointerCancel={up}
      onLostPointerCapture={e => { if (e.target === canvas.current) up(e); }} onClickCapture={e => { if (moved.current && e.detail) e.stopPropagation(); }}
      onDoubleClick={e => { if (e.target.closest('button')) return; const box = canvas.current.getBoundingClientRect(); zoom(2, e.clientX - box.left, e.clientY - box.top); }}>
      {view && <svg width={w} height={h} aria-hidden="true">
        <g transform={`translate(${w / 2} ${h / 2}) scale(${view.s}) translate(${-view.x} ${-view.y})`}>
          <SmapLand zoomed={view.s > 7} europe={view.x - w / (2 * view.s) > -26 && view.x + w / (2 * view.s) < 46 &&
            view.y - h / (2 * view.s) > smapY(72) && view.y + h / (2 * view.s) < smapY(34)} />
        </g>
        <SmapGrid view={view} w={w} h={h} />
        {w > 610 && ratio < 2 && oceans.map(([name, lon, lat]) => {
          const [x, y] = smapProject({ lat, lon }, view, w, h);
          if (x < 56 || x > w - 56 || y < 75 || y > h - 22 ||
            groups.some(p => Math.abs(x - p.px) < 75 && Math.abs(y - p.py) < 26) ||
            labels.some(l => Math.abs(x - l.x) < 62 + l.width / 2 && Math.abs(y - l.y) < 25)) return null;
          return <text key={name} className="smap-ocean" x={x} y={y} textAnchor="middle">{name}</text>;
        })}
        {labels.map(label => {
          const group = groups.find(g => g.site.id === label.id);
          return group.important ? <line key={label.id} x1={group.px} y1={group.py} x2={label.x} y2={label.y} stroke="white" strokeWidth="1.5" /> : null;
        })}
      </svg>}
      {groups.map((group, i) => <SmapSymbol key={group.site.id} group={group} label={labels.find(l => l.id === group.site.id)}
        focusable={focusIndex === i} onKey={e => cycle(e, i)} onOpen={open} />)}
    </div>
    <div className="smap-regions" role="group" aria-label="Map region">
      {w >= 760 ? SMAP_REGIONS.map(([id, title]) => <button key={id} aria-pressed={region === id} onClick={() => go(id)}>
        {id === 'world' && <SmapIcon name="globe" size={16} />}{title}</button>)
        : <label><SmapIcon name="globe" size={17} /><select aria-label="Map region" value={region} onChange={e => go(e.target.value)}>
          <option value="" disabled>Go to region</option>
          {SMAP_REGIONS.map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></label>}
    </div>
    <div className="smap-zoom">
      <button aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoom(1.8)} disabled={ratio >= SMAP_MAX_ZOOM}><SmapIcon name="plus" /></button>
      <button aria-label="Zoom out" title="Zoom out (−)" onClick={() => zoom(1 / 1.8)} disabled={ratio <= 1}><SmapIcon name="minus" /></button>
      <button aria-label="Reset world view" title="World view (Home)" onClick={() => go('world')}><SmapIcon name="globe" /></button>
    </div>
    <span className="smap-hint">Numbers group nearby sites<span> · Drag to pan · Ctrl + scroll to zoom</span></span>
  </div>;
};


// Cross-section illustration. The scale and interval endpoints carry data.
// Bed shapes, lithology symbols and the wellhead are schematic throughout.
const SMAP_BEDS = [
  [0, '#dabab0', 'shale'], [.055, '#f4d099', 'sand'], [.14, '#b77e5c', 'shale'],
  [.18, '#f4c686', 'sand'], [.29, '#db9c65', 'sand'], [.33, '#88abac', 'lime'],
  [.47, '#507c88', 'shale'], [.52, '#e4b98e', 'sand'], [.61, '#b07660', 'shale'],
  [.68, '#a5c3c0', 'lime'], [.78, '#65909c', 'shale'], [.86, '#39596b', 'base'],
];
const SmapBeds = React.memo(({ w, h }) => <g>
  <defs>
    <pattern id="smap-sand" width="12" height="9" patternUnits="userSpaceOnUse">
      <circle cx="3" cy="3" r=".85" /><circle cx="9" cy="7" r=".7" /><circle cx="11" cy="1" r=".4" />
    </pattern>
    <pattern id="smap-shale" width="24" height="8" patternUnits="userSpaceOnUse"><path d="M1 2h15M10 6h13M3 6h4" /></pattern>
    <pattern id="smap-lime" width="27" height="15" patternUnits="userSpaceOnUse"><path d="M0 .5h27M0 8h27M6 .5V8M19 8v7" /></pattern>
    <pattern id="smap-base" width="20" height="18" patternUnits="userSpaceOnUse"><path d="M3 5h5M5.5 2.5v5M12 14h5M14.5 11.5v5" /></pattern>
    <linearGradient id="smap-light" x2="0" y2="1"><stop stopColor="#fff6dd" stopOpacity=".4" /><stop offset="1" stopColor="#1b3540" stopOpacity=".16" /></linearGradient>
  </defs>
  {SMAP_BEDS.map(([fraction, tone, pattern], i) => {
    const y = SMAP_SURFACE + fraction * (h - SMAP_SURFACE);
    const bend = Math.min(h / 6, 50) * Math.min(1, fraction * 3);
    const contour = `M0 ${y} C${w * .29} ${y + bend} ${w * .52} ${y - bend * 1.45} ${w} ${y - bend * .06}`;
    const d = contour + `V${h}H0Z`;
    return <g key={i}>
      <path fill={tone} d={d} /><path opacity=".38" fill={`url(#smap-${pattern})`} d={d} />
      <path d={contour} fill="none" stroke="#263b40" strokeOpacity=".42" />
      {!!i && <path d={contour} transform="translate(0 2)" fill="none" stroke="#fff" strokeOpacity=".45" />}
    </g>;
  })}
  <rect y={SMAP_SURFACE} width={w} height={h - SMAP_SURFACE} fill="url(#smap-light)" />
</g>);

const SmapWell = ({ site, x, h, second, pair }) => {
  const colour = second ? '#006a7b' : '#c63f16';
  const y0 = site.depth && smapDepthY(site.depth[0], h);
  const y1 = site.depth && smapDepthY(site.depth[1], h);
  const spread = pair ? 32 : 45;
  return <g transform={`translate(${x},0)`}>
    {site.depth && <g>
      <path d="M-15 35h30M-8 35l6-23h4l6 23M-6 29l10-8h-8l10 8Zm-10 6V25h6v10M10 35v-6h8v6M-4 12h8M0 11V7"
        fill="none" stroke="#183746" strokeWidth="1.7" strokeLinejoin="round" />
      <path className="smap-bore" pathLength="1" d={smapWellPath(null, { wx: 0, y0 }, 0)} stroke="white" strokeWidth="7" />
      <path className="smap-bore" pathLength="1" d={smapWellPath(null, { wx: 0, y0 }, 0)} stroke={colour} strokeWidth="3.5" />
      <g className="smap-end" stroke="white" strokeWidth="1.5" fill={colour}>
        {y1 > y0 && <rect x={-spread} width={spread * 2} y={y0} height={Math.max(2, y1 - y0)} fillOpacity=".88" rx="1" />}
        <circle cy={y0} r="5" />
      </g>
    </g>}
    {pair && <g transform={`translate(0,${14})`}>
      <circle cx={site.depth ? 23 : 0} r="11" fill={colour} />
      <text textAnchor="middle" x={site.depth ? 23 : 0} y="4" fill="white">{second ? 'B' : 'A'}</text>
      {!site.depth && <text x="18" y="4" fill="#294b56">?</text>}
    </g>}
  </g>;
};

const SmapSection = ({ site, other, index }) => {
  const ref = useRef(null);
  const [w, height] = useSmapSize(ref);
  const h = height - 12;
  const known = site.depth || other?.depth;
  const midpoint = site.depth ? smapDepthY((site.depth[0] + site.depth[1]) / 2, h) : 0;
  const x = 53 + (w - 53) * .33;
  return <div className="smap-section">
    <div className="smap-row smap-section-heading"><strong>Storage depth</strong>
      <button onClick={index}><SmapIcon name="list" size={16} />Depth index</button>
    </div>
    <div className="smap-strata" ref={ref}>
      {w > 0 && h > 0 && <svg width={w} height={height} role="img" aria-label={[site, other].filter(Boolean).map(s =>
        s.name + ', ' + (s.depth ? smapDepth(s.depth) : 'unknown depth')).join('. ') + '. Rock layers are illustrative.'}>
        <g transform="translate(52,0)"><SmapBeds w={w - 52} h={h} /></g>
        {Array.from({ length: 26 }, (_, i) => {
          const y = smapDepthY(i * 200, h);
          return <g key={i}><path d={`M${i % 5 ? 48 : 43} ${y}H52`} stroke="#54727b" />
            {!(i % 5) && <text x="37" y={y + 4} textAnchor="end" fill="#294b56">{i / 5} km</text>}</g>;
        })}
        {known && <SmapWell key={site.id} site={site} x={other ? 52 + (w - 52) * .25 : x} h={h} pair={!!other} />}
        {other && known && <SmapWell key={other.id} site={other} x={52 + (w - 52) * .75} h={h} second pair />}
        {!other && site.depth && <line x1={x + 5} y1={midpoint} x2={w - 20} y2={midpoint} stroke="#7c311e" strokeDasharray="3 3" />}
      </svg>}
      {!other && site.depth && <strong className="smap-measure" style={{ top: midpoint }}>{smapShortDepth(site)}</strong>}
      {!known && <span className="smap-unknown">Depth unknown in the listed sources</span>}
    </div>
    <small>Illustrative rock layers · Depths in kilometres</small>
  </div>;
};

const SmapSources = ({ sites }) => <div className="smap-scroll">
  {sites.map(site => <section key={site.id}>
    <h3>{site.name}</h3>
    <p>{site.country} · {site.place === 'area' ? 'Approximate location' : 'Site location'} · Checked {smapDay(site.checked)}</p>
    <p>{site.note}</p>
    {site.storedTonnes != null && <p>Reported total · {site.storedQualifier} {site.storedTonnes.toLocaleString('en-GB')} tonnes by {smapDate(site.storedTo)}</p>}
    {[[site.source, 'Project'], [site.depthSource, 'Depth'], [site.storedSource, 'Stored CO₂']].map(([s, label]) => s &&
      <a key={label} href={s.url} target="_blank" rel="noreferrer">{label} · {s.name}{s.date && ', ' + smapDate(s.date)} <SmapIcon name="source" size={14} /></a>)}
  </section>)}
</div>;

const SmapFacts = ({ site, letter, locate, children }) => <div className="smap-facts">
  <div className="smap-row">
    <button className="smap-country" onClick={locate} title={letter ? 'Fit both sites on the map' : 'Centre the map on this site'}>
      {letter ? <b>{letter}</b> : <SmapIcon name="pin" size={16} />}
      <span>{site.country}{site.place === 'area' && <span> · Approx. location</span>}</span>
    </button>
    {children}
  </div>
  <h2>{site.name}</h2>
  <div className="smap-status"><SmapDot status={site.status} /><span>{smapStatus(site)}{site.pilot && ' · Pilot'}</span></div>
  <strong className="smap-value">{smapShortDepth(site)}</strong>
  {!letter && <p>{site.note}</p>}
  <div className="smap-setting"><SmapIcon name="layers" size={17} />{smapLabelOf(SMAP_TYPES, site.type)}</div>
  {site.storedTonnes != null && <div className="smap-stored">Stored {site.storedQualifier} {smapAmount(site.storedTonnes)} by {smapDate(site.storedTo)}</div>}
  {letter && site.storedTonnes == null && <div className="smap-stored">Stored amount unknown</div>}
</div>;

const SmapDepthIndex = ({ sites, choose }) => {
  const wells = smapWells(sites, 42, 72, 330);
  const [over, highlight] = useState(null);
  return <div className="smap-depth-index">
    <p>{wells.length} of {sites.length} selected sites have a reported depth.{wells.length > 0 && ' The shallowest intervals come first.'}</p>
    {wells.length > 0 && <div className="smap-log">
      <svg width="120" height="338" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5].map(k => <g key={k} transform={`translate(0,${smapDepthY(k * 1000, 330)})`}>
          <text y="-3" fill="#39555c">{k} km</text><path d="M32 0h88" stroke="#acbdb9" /></g>)}
        {wells.map(({ site, wx, y0, y1 }) => <rect key={site.id} x={wx - 3} y={y0} width="6" height={y1 - y0}
          rx="2" fill={site === over ? '#dd461d' : '#1d6971'} stroke="white" onMouseEnter={() => highlight(site)}
          onMouseLeave={() => highlight(null)} onClick={() => choose(site)}><title>{site.name}</title></rect>)}
      </svg>
      <div className="smap-results">{wells.map(({ site }) => <button key={site.id} onMouseEnter={() => highlight(site)} onMouseLeave={() => highlight(null)}
          onFocus={() => highlight(site)} onBlur={() => highlight(null)} data-on={over === site} onClick={() => choose(site)}>
        <strong>{site.name}</strong><span>{smapShortDepth(site)}</span>
      </button>)}</div>
    </div>}
  </div>;
};

const smapRead = async (url, options) => {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.json();
};

const SmapAtlas = ({ data }) => {
  const all = data.sites;
  const tour = (data.tour || []).filter(([id]) => all.some(site => site.id === id));
  const find = id => all.find(site => site.id === id);
  const params = new URLSearchParams(window.location.search);
  const [active, select] = useState(() => find(params.get('site')) || find('sleipner') || all[0]);
  const [other, compare] = useState(() => {
    const second = find(params.get('compare'));
    return second && second !== active ? second : null;
  });
  const [step, setStep] = useState(-1);
  const [dialog, setDialog] = useState(null);
  const [filters, setFilters] = useState(smapEmpty);
  const [region, changeRegion] = useState('world');
  const [request, frame] = useState(() => other ? { box: smapBounds([active, other]) } : null);
  const [copied, setCopied] = useState(false);
  const stage = useRef(null);
  useEffect(() => {
    if (request && stage.current.getBoundingClientRect().top < 0) {
      stage.current.scrollIntoView({ block: 'start', behavior: smapReduced() ? 'instant' : 'smooth' });
    }
  }, [request]);
  const sites = useMemo(() => smapFiltered(all, filters), [filters, all]);
  const filtered = sites.length !== all.length;
  const pair = [active, other].filter(Boolean);
  const touring = step >= 0;
  const close = () => setDialog(null);
  const show = (type, group) => setDialog({ type, group });
  const choose = site => {
    close();
    select(site);
    compare(null);
    setStep(-1);
    frame({});
  };
  const apply = next => {
    const visible = smapFiltered(all, next);
    if (!visible.length) return;
    setFilters(next);
    const box = SMAP_REGIONS.find(r => r[0] === region)?.[2];
    const local = box && visible.filter(site => site.lon >= box[0] && site.lon <= box[2] && site.lat >= box[1] && site.lat <= box[3]);
    const matches = local?.length ? local : visible;
    choose(matches.includes(active) ? active : matches[0]);
    if (!local?.length && region !== 'world') frame({ box: smapBounds(visible) });
  };
  const startTour = n => {
    const site = find(tour[n][0]);
    setFilters(smapEmpty);
    choose(site);
    setStep(n);
    frame({ box: [site.lon - 12, site.lat - 6, site.lon + 12, site.lat + 6] });
  };
  const setOther = site => {
    close();
    setStep(-1);
    compare(site);
    frame({ box: smapBounds([active, site]) });
  };
  const locate = () => frame({ box: other ? smapBounds(pair) : [active.lon - 8, active.lat - 5, active.lon + 8, active.lat + 5] });
  const neighbour = delta => {
    const ordered = sites.slice().sort(smapAlphabetical);
    choose(ordered[(ordered.indexOf(active) + delta + ordered.length) % ordered.length]);
  };

  // Links describe the chosen records, independent of viewport size or input.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (active.id === 'sleipner' && !other) url.searchParams.delete('site');
    else url.searchParams.set('site', active.id);
    if (other) url.searchParams.set('compare', other.id);
    else url.searchParams.delete('compare');
    window.history.replaceState(null, '', url);
    setCopied(false);
  }, [active, other]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2400);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(window.location.href); setCopied(true); }
    catch { show('Copy link'); }
  };
  useEffect(() => {
    const shortcut = e => {
      if (e.key !== '/' || e.ctrlKey || e.altKey || e.metaKey || dialog || document.querySelector('main[inert]')) return;
      e.preventDefault();
      show('Site index');
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [dialog]);

  return <div className="smap">
    <div className="smap-tools">
      <div className="smap-heading"><h1>CO₂ storage atlas</h1>
        <span>{all.length} sites and pilots · {smapDate(data.updated)}</span>
      </div>
      <button className="smap-search" onClick={() => show('Site index')} aria-label="Search sites or countries"><SmapIcon name="search" />
        <span>Search sites or countries</span><kbd aria-hidden="true">/</kbd></button>
      <button className="smap-filter" onClick={() => show('Filters')} data-on={filtered}>
        <SmapIcon name="filters" />Filters{filtered && ` (${sites.length})`}</button>
      <button disabled={!tour.length} className="smap-primary smap-tour" onClick={() => touring ? setStep(-1) : startTour(0)}>
        <SmapIcon name={touring ? 'close' : 'tour'} />{touring ? 'End tour' : 'Guided tour'}</button>
    </div>
    <div ref={stage} className="smap-stage">
      <div className="smap-plate">
        <SmapMap sites={sites} active={active} other={other} choose={choose} showGroup={group => show('Nearby sites', group)}
          request={request} region={region} changeRegion={changeRegion} />
        <div className="smap-key" role="group" aria-label="Filter by status">
          {SMAP_STATUS.map(([id, label]) => {
            const next = smapToggle(filters, 'status', id, SMAP_STATUS.length);
            return <button key={id} aria-pressed={filters.status.includes(id)} disabled={!smapFiltered(all, next).length}
              onClick={() => apply(next)}><SmapDot status={id} />{label === 'Under construction' ? 'Construction' : label}</button>;
          })}
          {filtered && <button className="smap-clear" onClick={() => apply(smapEmpty)}>Clear <SmapIcon name="close" size={14} /></button>}
          <button className="smap-about" aria-label="About the map" onClick={() => show('About the map')}><SmapIcon name="info" />About the map</button>
        </div>
      </div>
      <aside className={`smap-detail${other ? ' smap-pair' : ''}`} aria-label="Selected site">
        <div className="smap-summary">
          {touring && <div className="smap-guide">
            <div className="smap-row">
              <strong>Stop {step + 1} of {tour.length}</strong>
              <button onClick={() => startTour(step - 1)} disabled={!step} aria-label="Previous stop"><SmapIcon name="left" size={15} /></button>
              <button onClick={() => step + 1 < tour.length ? startTour(step + 1) : setStep(-1)}>
                {step + 1 === tour.length ? 'Finish' : 'Next stop'} <SmapIcon name="right" size={15} /></button>
            </div>
            <h3>{tour[step][1]}</h3>
          </div>}
          <div className="smap-columns" aria-live="polite" aria-atomic="true">
            <SmapFacts site={active} locate={locate} letter={other && 'A'}>
              {!touring && !other && sites.length > 1 && <div className="smap-arrows">
                <button aria-label="Previous site" title="Previous site" onClick={() => neighbour(-1)}><SmapIcon name="left" size={17} /></button>
                <button aria-label="Next site" title="Next site" onClick={() => neighbour(1)}><SmapIcon name="right" size={17} /></button>
              </div>}
            </SmapFacts>
            {other && <SmapFacts site={other} locate={locate} letter="B" />}
          </div>
          <div className="smap-actions">
            {other ? <button onClick={() => choose(active)}><SmapIcon name="close" size={16} />End comparison</button>
              : <button disabled={sites.length < 2} onClick={() => show('Compare sites')}><SmapIcon name="compare" size={16} />Compare</button>}
            <button onClick={copy} aria-live="polite"><SmapIcon name="link" size={16} />{copied ? 'Copied' : 'Copy link'}</button>
            <button onClick={() => show('Sources')}><SmapIcon name="source" size={15} />Sources</button>
          </div>
        </div>
        <SmapSection site={active} other={other} index={() => show('Depth index')} />
      </aside>
    </div>
    <div className="smap-meta">
      <button onClick={() => show('Site index')}><SmapIcon name="list" />Browse {sites.length} {sites.length === 1 ? 'site' : 'sites'}</button>
      <button onClick={() => show('About the map')}><SmapIcon name="info" />About the map</button>
    </div>
    {dialog && <SmapDialog title={dialog.type} close={close}>
      {dialog.type === 'Filters' && <SmapFilters all={all} filters={filters} apply={apply} />}
      {dialog.type === 'Site index' && <SmapIndex sites={sites} choose={choose} reset={filtered && (() => setFilters(smapEmpty))} />}
      {dialog.type === 'Depth index' && <SmapDepthIndex sites={sites} choose={choose} />}
      {dialog.type === 'Nearby sites' && <SmapIndex sites={dialog.group} choose={choose} fit={() => { close(); frame({ box: smapBounds(dialog.group) }); }} />}
      {dialog.type === 'Compare sites' && <SmapIndex sites={sites.filter(s => s !== active)} choose={setOther} compare={active} />}
      {dialog.type === 'Sources' && <SmapSources sites={pair} />}
      {dialog.type === 'Copy link' && <input aria-label="Site link" readOnly value={window.location.href} onFocus={e => e.target.select()} />}
      {dialog.type === 'About the map' && <div className="smap-scroll">
        <p>This atlas covers selected CO₂ storage sites and pilots. It excludes projects that inject CO₂ solely to produce more oil.</p>
        <h3>Reading the map</h3>
        <p>Numbers group nearby sites. Select a group to see every name. A plus sign counts neighbours of the highlighted site. The ≈ mark beside a name means the location is approximate.</p>
        <p>Drag or pinch to explore. With the map focused, use the arrows to pan, + and − to zoom and Home to reset. Tab to a marker, then use arrows to browse and Enter to open. Press / to search.</p>
        <h3>Below the surface</h3>
        <p>A saline aquifer is rock with salt water in its pores. Other sites use former oil or gas reservoirs, or rock that reacts with CO₂ to form minerals.</p>
        <p>The diagram puts reported depths on one scale. A band shows an interval and a dot shows its top or a single depth. Layers and wells are schematic. Reported depths may use different reference levels.</p>
        <h3>Data and credits</h3>
        <p>Updated {smapDay(data.updated)}. Each record lists its public sources and check date. Unknown values stay blank or are marked unknown. Stored amounts refer to different dates.</p>
        <a href={SMAP_DATA} download>Download the site records (JSON)</a>
        <a href="https://www.naturalearthdata.com/downloads/50m-raster-data/50m-gray-earth/" target="_blank" rel="noreferrer">Relief and coasts · Natural Earth · Miller projection</a>
      </div>}
    </SmapDialog>}
  </div>;
};

const StorageMapPage = () => {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    smapRead(SMAP_DATA, { cache: 'no-cache' }).then(setData).catch(() => setFailed(true));
  }, []);
  if (!data) return <div className="smap smap-loading" role="status">{failed ?
    <p>Site records unavailable. <button onClick={() => location.reload()}>Try again</button></p> : 'Loading the atlas…'}</div>;
  return <SmapAtlas data={data} />;
};
