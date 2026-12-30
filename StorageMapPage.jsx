// StorageMapPage.jsx — the world map of CO2 storage sites (storage-map.html).
// All site data comes from assets/co2-storage-sites.json. Edit that file to update the map; no build is necessary.
// Every top-level name starts with smap or Smap, because the page shares the global scope with bundle.js.

const { useState, useEffect, useMemo, useRef, useCallback } = React;

const SMAP_DATA = './assets/co2-storage-sites.json';
const SMAP_LAND = './assets/land-110m.json?v=1';
// The shading of the mountains: a grey picture of the full world, in the same projection as the map. 50% grey changes nothing.
const SMAP_RELIEF = './assets/storage-relief.webp?v=1';
// The finer coast comes in parts: [name, [west, south, east, north]]. tools/land-parts.js makes the files.
const SMAP_PARTS = [
  ['europe', [-26, 34, 46, 72]],
  ['north-america', [-170, 14, -52, 72]],
  ['south-america', [-92, -56, -33, 14]],
  ['africa', [-26, -36, 62, 34]],
  ['asia-north', [46, 34, 156, 60]],
  ['asia-south', [62, -12, 156, 34]],
  ['oceania', [105, -48, 180, -12]],
];

const SMAP_STATUS = [
  ['operating', 'In operation'],
  ['construction', 'In construction'],
  ['planned', 'Planned'],
  ['ended', 'Ended'],
  ['cancelled', 'Plan stopped'],
];
const SMAP_TYPES = [
  ['saline', 'Saline aquifer'],
  ['field', 'Old gas or oil field'],
  ['rock', 'Reactive rock'],
  ['coal', 'Coal seam'],
  ['oil', 'Oil production'],
];
// The map hides these groups at the start. A stopped plan has no CO2, and an oil project puts CO2 into the rock for a different reason.
const SMAP_HIDDEN = ['cancelled', 'oil'];
// The site that the page shows when the address does not name a site.
const SMAP_FIRST = 'sleipner';
// How far a planned site is.
const SMAP_STAGES = [
  ['permit', 'storage permit granted'],
  ['application', 'storage permit requested'],
  ['licence', 'exploration licence'],
  ['announced', 'announced'],
];
// [west, south, east, north] in degrees.
const SMAP_REGIONS = [
  ['world', 'World', null],
  ['europe', 'Europe', [-12, 36, 32, 64]],
  ['north-sea', 'North Sea', [-7, 50.8, 13, 61.5]],
  ['north-america', 'North America', [-128, 25, -70, 60]],
  ['asia', 'Asia', [70, -8, 146, 48]],
  ['oceania', 'Oceania', [111, -45, 179, -6]],
];

// ---- pure helpers (tests/storage-map.test.js evaluates this block)
const SMAP_RAD = Math.PI / 180;
const smapClamp = (value, low, high) => Math.max(low, Math.min(high, value));

// Miller projection, in degree units. y increases to the south, as on the screen.
const smapY = lat => -1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * lat * SMAP_RAD)) / SMAP_RAD;
const SMAP_TOP = smapY(80);
const SMAP_BOTTOM = smapY(-56);

// The sea has the colour of the page, so the world does not have to fill the map.
const SMAP_WEST = -170;
const SMAP_EAST = 182;

// The text panel covers the Pacific at the left. No site is to the west of this line, so the panel covers no site at the world view.
const SMAP_SITES_WEST = -157;

// The smallest scale, in pixels for each unit. A phone shows a part of the world, or the marks would be too close.
// pad is the width at the left that the text panel covers.
const smapBaseScale = (w, h, pad = 0) => Math.max(Math.min(pad ? (w - pad) / (SMAP_EAST - SMAP_SITES_WEST) : w / 335, h / 158), 1.7);
const SMAP_MAX_ZOOM = 60;

// Keep the view inside the world. A world that is smaller than the map stays in the middle.
const smapHold = (value, low, high, half) => (high - low <= half * 2 ? (low + high) / 2 : smapClamp(value, low + half, high - half));
const smapLimit = (view, w, h, pad = 0) => {
  const base = smapBaseScale(w, h, pad);
  const s = smapClamp(view.s, base, base * SMAP_MAX_ZOOM);
  const west = Math.min(SMAP_WEST, SMAP_SITES_WEST - pad / s);
  return { s, x: smapHold(view.x, west, SMAP_EAST, w / 2 / s), y: smapHold(view.y, SMAP_TOP, SMAP_BOTTOM, h / 2 / s) };
};

const smapViewFor = (box, w, h, pad = 0) => {
  if (!box) return smapLimit({ s: 0, x: 4, y: smapY(30) }, w, h, pad);
  const [west, south, east, north] = box;
  const top = smapY(north);
  const bottom = smapY(south);
  const s = Math.min((w - pad) / (east - west), h / (bottom - top));
  return smapLimit({ s, x: (west + east) / 2 - pad / 2 / s, y: (top + bottom) / 2 }, w, h, pad);
};

// Zoom by a factor. The point (px, py) of the map stays below the pointer.
const smapZoomAt = (view, factor, px, py, w, h, pad = 0) => {
  const base = smapBaseScale(w, h, pad);
  const s = smapClamp(view.s * factor, base, base * SMAP_MAX_ZOOM);
  const dx = px - w / 2;
  const dy = py - h / 2;
  return smapLimit({ s, x: view.x + dx / view.s - dx / s, y: view.y + dy / view.s - dy / s }, w, h, pad);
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

// Marks that would touch become one group with a count. The distances use only the scale, so a drag does not change the groups.
// The chosen sites (one, or two for a comparison) stay alone. Each item has a site; a group also has its members.
const smapGroups = (points, chosenIds, radius = 15) => {
  const items = [];
  const isChosen = site => [].concat(chosenIds).includes(site.id);
  const touch = (one, two, reach) => Math.abs(one.px - two.px) < reach && Math.abs(one.py - two.py) < reach && Math.hypot(one.px - two.px, one.py - two.py) < reach;
  points.forEach(point => {
    if (!isChosen(point.site)) {
      const near = items.find(item => !item.alone && touch(item, point, radius));
      if (near) {
        near.members.push(point.site);
        const n = near.members.length;
        near.px += (point.px - near.px) / n;
        near.py += (point.py - near.py) / n;
        return;
      }
    }
    items.push({ alone: isChosen(point.site), members: [point.site], px: point.px, py: point.py });
  });
  // Two groups that touch become one group. A group also takes a mark that it covers.
  const join = () => {
    for (let again = true; again;) {
      again = false;
      for (let a = 0; a < items.length; a++) {
        const one = items[a];
        if (one.alone || one.members.length < 2) continue;
        for (let b = 0; b < items.length; b++) {
          const two = items[b];
          if (a === b || two.alone || !touch(one, two, two.members.length > 1 ? 31 : 22)) continue;
          const all = one.members.length + two.members.length;
          one.px += (two.px - one.px) * two.members.length / all;
          one.py += (two.py - one.py) * two.members.length / all;
          one.members.push(...two.members);
          items.splice(b, 1);
          if (b < a) a--;
          // The group moved, so it can touch a mark from the start of the list.
          b = -1;
          again = true;
        }
      }
    }
  };
  join();
  // A chosen mark must not cover the number of a group, so the group moves a little to the side. There it can touch another group.
  items.filter(item => item.alone).forEach(chosen => {
    for (let round = 0; round < 3; round++) {
      const close = items.filter(item => item.members.length > 1 && Math.hypot(item.px - chosen.px, item.py - chosen.py) < 25);
      if (!close.length) break;
      close.forEach(item => {
        const far = Math.hypot(item.px - chosen.px, item.py - chosen.py);
        const [dx, dy] = far > 0.5 ? [(item.px - chosen.px) / far, (item.py - chosen.py) / far] : [0, 1];
        item.px = chosen.px + dx * 25.1;
        item.py = chosen.py + dy * 25.1;
      });
      join();
    }
  });
  return items.map(({ members, px, py }) => members.length === 1
    ? { site: members[0], px, py }
    : { site: { id: 'group-' + members[0].id, name: '' }, members, px, py });
};

// The view that shows all members of a group. It returns null when a zoom cannot separate them.
const smapGroupView = (members, view, w, h, pad = 0) => {
  const xs = members.map(site => site.lon);
  const ys = members.map(site => smapY(site.lat));
  const dx = Math.max(...xs) - Math.min(...xs);
  const dy = Math.max(...ys) - Math.min(...ys);
  const most = smapBaseScale(w, h, pad) * SMAP_MAX_ZOOM;
  if (Math.hypot(dx, dy) * most < 15) return null;
  const fit = Math.min((w - pad) / Math.max(dx, 1e-6), h / Math.max(dy, 1e-6)) * 0.6;
  const s = smapClamp(Math.max(fit, view.s * 1.8), 0, most);
  return smapLimit({ s, x: (Math.max(...xs) + Math.min(...xs)) / 2 - pad / 2 / s, y: (Math.max(...ys) + Math.min(...ys)) / 2 }, w, h, pad);
};

// The view that shows two sites of a comparison.
const smapPairView = (sites, w, h, pad = 0) => {
  const lons = sites.map(site => site.lon);
  const lats = sites.map(site => site.lat);
  const edge = Math.max(3, (Math.max(...lons) - Math.min(...lons)) * 0.16);
  return smapViewFor([Math.min(...lons) - edge, Math.max(-56, Math.min(...lats) - edge), Math.max(...lons) + edge, Math.min(78, Math.max(...lats) + edge)], w, h, pad);
};

// The numbers in the key. Each number is the number of sites that the map shows for this item with the other filters.
const smapCount = (sites, off, field, id) => sites.filter(site => site[field] === id && !off.has(site[field === 'status' ? 'type' : 'status'])).length;

// Sites for the search field. A name that starts with the text comes first. 'snohvit', 'k12b' and 'co2' find Snøhvit, K12-B and CO₂.
const SMAP_LETTERS = { ø: 'o', ð: 'd', ł: 'l', đ: 'd', ı: 'i', æ: 'ae', œ: 'oe', ß: 'ss', þ: 'th', '₂': '2' };
const smapPlain = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[øðłđıæœßþ₂]/g, letter => SMAP_LETTERS[letter]).replace(/[^\p{L}\p{N}]/gu, '');
const smapFind = (sites, text, most = 7) => {
  const wanted = smapPlain(text);
  if (!wanted) return [];
  const rank = site => {
    const name = smapPlain(site.name);
    if (name.startsWith(wanted)) return 0;
    if (name.includes(wanted) || (site.aka || []).some(other => smapPlain(other).includes(wanted))) return 1;
    return smapPlain(site.country).startsWith(wanted) ? 2 : 9;
  };
  return sites.map(site => [rank(site), site]).filter(([k]) => k < 9).sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).slice(0, most).map(([, site]) => site);
};

// Names that fit. A name does not cover another name or another mark. The site firstId comes first, then the chosen sites.
// panel is the box [left, top, right, bottom] of the text panel, where a name cannot be.
const smapLabels = (points, firstId, w, h, chosenIds, marks = points, panel = null) => {
  const placed = panel ? [panel] : [];
  const chosen = [].concat(chosenIds);
  const rank = ({ site }) => (site.id === firstId ? 2 : chosen.includes(site.id) ? 1 : 0);
  const ordered = points.slice().sort((a, b) => rank(b) - rank(a));
  const hits = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  const labels = [];
  ordered.forEach(({ site, px, py }) => {
    if (px < 0 || py < 0 || px > w || py > h) return;
    const own = chosen.includes(site.id);
    // In a comparison a letter comes before the name.
    const width = (site.name.length + (own && chosen.length > 1 ? 2 : 0)) * 6.6 + 6;
    // The line of a chosen site goes to the right, so a name on that side is above or below the line.
    const places = own ? [['start', 13], ['end', 0], ['end', 13], ['start', -13], ['end', -13]] : [['start', 0], ['end', 0]];
    const free = places.map(([anchor, up]) => {
      const x = anchor === 'start' ? px + 9 : px - 9;
      const left = anchor === 'start' ? x : x - width;
      return { anchor, x, y: py + 4 - up, box: [left, py - 9 - up, left + width, py + 9 - up] };
    }).find(({ box }) => box[0] >= 2 && box[2] <= w - 2 && !placed.some(other => hits(box, other))
      && !marks.some(other => {
        const r = other.members ? 13 : 6;
        return other.site !== site && hits(box, [other.px - r, other.py - r, other.px + r, other.py + r]);
      }));
    if (!free) return;
    placed.push(free.box);
    labels.push({ id: site.id, name: site.name, x: free.x, y: free.y, anchor: free.anchor });
  });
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

// The parts of the finer coast that the picture shows.
const smapPartsIn = (view, w, h) => {
  const [left, right] = [view.x - w / 2 / view.s, view.x + w / 2 / view.s];
  const [top, bottom] = [view.y - h / 2 / view.s, view.y + h / 2 / view.s];
  return SMAP_PARTS.filter(([, [west, south, east, north]]) => west < right && east > left && smapY(north) < bottom && smapY(south) > top).map(([name]) => name);
};

// One part of the finer coast (assets/land-*.json) to a path, with the box that it covers.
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
const SMAP_DEPTH_MAX = 5700;
const SMAP_SURFACE = 50;
const smapDepthY = (depth, h) => SMAP_SURFACE + depth / SMAP_DEPTH_MAX * (h - SMAP_SURFACE);

// One dot for each site with a depth, at the middle of its storage rock. Dots at the same depth stand in a row.
// y0 and y1 are the top and the bottom of the storage rock. A deeper rock ends at the bottom of the column.
const SMAP_DOT = 7;
const smapWells = (sites, x, room, h) => {
  const rows = new Map();
  const order = site => SMAP_TYPES.findIndex(([type]) => type === site.type) * 10 + SMAP_STATUS.findIndex(([status]) => status === site.status);
  sites.filter(site => site.depth).sort((a, b) => order(a) - order(b)).forEach(site => {
    const [y0, y1] = site.depth.map(depth => smapDepthY(Math.min(depth, SMAP_DEPTH_MAX - 80), h));
    const row = Math.max(1, Math.round(((y0 + y1) / 2 - SMAP_SURFACE) / SMAP_DOT));
    if (!rows.has(row)) rows.set(row, []);
    rows.get(row).push({ site, y: SMAP_SURFACE + row * SMAP_DOT, y0: y0 - 3, y1: Math.max(y1 + 3, y0 + 4) });
  });
  const most = Math.max(1, ...[...rows.values()].map(row => row.length));
  const step = Math.min(SMAP_DOT, room / Math.max(1, most - 1));
  return [...rows.values()].flatMap(row => row.map((well, k) => ({ ...well, wx: x + k * step })));
};

// The line from the mark to the surface of the column, then down to the storage depth. The second line of a comparison runs beside the first (lane 1).
const smapWellPath = (from, to, w, lane = 0) => {
  const down = `V${(to.y0).toFixed(1)}`;
  if (!from) return `M${to.wx} ${SMAP_SURFACE}${down}`;
  const turn = w - 22 - lane * 9;
  const top = 16 - lane * 9;
  const r = Math.min(10, Math.abs(from.py - top) / 2);
  const sign = from.py > top ? -1 : 1;
  return `M${(from.px + 8).toFixed(1)} ${from.py.toFixed(1)}H${turn - r}Q${turn} ${from.py.toFixed(1)} ${turn} ${(from.py + sign * r).toFixed(1)}`
    + `V${top - sign * r}Q${turn} ${top} ${turn + r} ${top}H${to.wx - 8}Q${to.wx} ${top} ${to.wx} ${top + 8}${down}`;
};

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

const smapRate = mt => (mt >= 1 ? `${Number(mt.toPrecision(3))} million tonnes` : `${Number((mt * 1e6).toPrecision(3)).toLocaleString('en-GB')} tonnes`);

const smapYears = site => {
  // A year can have a month: '2012-04' becomes 'Apr 2012'.
  const [since, until] = [site.since, site.until].map(year => (year ? smapDate(year) : ''));
  if (since && until) return since === until ? since : `${since} to ${until}`;
  // 'Ended, since 2009' has a different meaning, so a start without an end gets other words.
  if (since) return ['ended', 'cancelled'].includes(site.status) ? `started in ${since}` : `since ${since}`;
  return until ? `until ${until}` : '';
};

const smapLabelOf = (list, id) => (list.find(([key]) => key === id) || ['', ''])[1];
// 'In operation (pilot), since 2019' or 'Planned, exploration licence'.
const smapState = site => {
  const more = site.status === 'planned' && site.stage ? smapLabelOf(SMAP_STAGES, site.stage) : '';
  // A plan with an end year had a pilot before: 'Planned, permit requested, pilot 2024 to 2025'.
  const tested = site.status === 'planned' && site.until;
  return [smapLabelOf(SMAP_STATUS, site.status) + (site.pilot && !tested ? ' (pilot)' : ''), more, (tested ? 'pilot ' : '') + smapYears(site)].filter(Boolean).join(', ');
};
// A depth stays on one line with its unit.
const smapKeep = text => text.replace(/ m$/, '\u00a0m');
// The rows of the card and of the comparison: [label, text]. An empty text means that our sources do not have it.
const smapFacts = site => [
  ['Rock', site.type === 'oil' ? 'Oil field in production' : smapLabelOf(SMAP_TYPES, site.type)],
  ['Depth', site.depth ? smapDepth(site.depth) : ''],
  ['Rate', site.rateMt ? `${smapRate(site.rateMt)} a year${['operating', 'ended'].includes(site.status) ? '' : ', planned'}` : ''],
  ['Room for', site.capacityMt ? smapRate(site.capacityMt) : ''],
  ['Stored', site.storedTonnes ? `${site.storedQualifier ? site.storedQualifier + ' ' : ''}${smapAmount(site.storedTonnes)} by ${smapDate(site.storedTo)}` : ''],
];
// ---- end pure helpers

const smapReduced = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const useSmapSize = ref => {
  const [size, setSize] = useState([0, 0]);
  useEffect(() => {
    const measure = () => {
      const node = ref.current;
      if (node) setSize([node.clientWidth, node.clientHeight]);
    };
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return size;
};

// The mark: full = in operation, half = in construction, ring = planned, small and pale = ended, cross = plan stopped.
// An oil project has a diamond, so that nobody mixes it with a storage site. All other types have a circle.
const smapShape = (type, r) => (type === 'oil' ? `M0 ${-r}L${r} 0L0 ${r}L${-r} 0Z` : `M0 ${-r}A${r} ${r} 0 1 1 0 ${r}A${r} ${r} 0 1 1 0 ${-r}Z`);
const SmapMark = ({ type, status, x = 0, y = 0, selected = false }) => {
  const r = (status === 'ended' ? 3.6 : selected ? 7 : 5.2) * (type === 'oil' ? 1.2 : 1);
  return (
    <g className={`smap-mark smap-ink--${type} is-${status}${selected ? ' is-selected' : ''}`} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
      {status === 'cancelled'
        ? <path className="smap-mark__cross" d={selected ? 'M-5 -5L5 5M5 -5L-5 5' : 'M-3.4 -3.4L3.4 3.4M3.4 -3.4L-3.4 3.4'} />
        : <path className="smap-mark__dot" d={smapShape(type, r)} />}
      {status === 'construction' && <path className="smap-mark__half" d={type === 'oil' ? `M0 ${-r}L${-r} 0L0 ${r}Z` : `M0 ${-r}A${r} ${r} 0 0 0 0 ${r}Z`} />}
    </g>
  );
};

// A group: the count, in a ring with the share of each rock type.
const SmapGroup = ({ members, x, y, hot }) => {
  const r = 10 + Math.min(5, members.length * 0.35);
  let start = 0;
  return (
    <g className={`smap-group${hot ? ' is-hot' : ''}`} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
      <circle className="smap-group__ground" r={r + 1.5} />
      {SMAP_TYPES.map(([type]) => {
        const share = members.filter(site => site.type === type).length / members.length;
        const from = start;
        start += share;
        return share > 0 && <circle key={type} className={`smap-group__arc smap-ink--${type}`} r={r} pathLength="1" strokeDasharray={`${share} 1`} strokeDashoffset={-from} transform="rotate(-90)" />;
      })}
      <text y="4.5" textAnchor="middle">{members.length}</text>
    </g>
  );
};

const SmapSearch = ({ sites, onPick }) => {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const found = useMemo(() => smapFind(sites, text), [sites, text]);
  const show = open && text.trim() !== '';
  const pick = site => { setText(''); setOpen(false); onPick(site.id); };
  const onKeyDown = event => {
    if (event.key === 'Escape') { setText(''); setOpen(false); return; }
    if (!show || !found.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setAt((at + (event.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      pick(found[Math.min(at, found.length - 1)]);
    }
  };
  return (
    <div className="smap-search">
      <input type="search" placeholder="Find a site or country" aria-label="Find a site or country" autoComplete="off" value={text}
        role="combobox" aria-expanded={show} aria-controls="smap-found" aria-activedescendant={show && found.length ? `smap-found-${at}` : undefined}
        onChange={event => { setText(event.target.value); setAt(0); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={onKeyDown} />
      {show && (
        <ul id="smap-found" role="listbox" aria-label="Sites">
          {found.map((site, index) => (
            <li key={site.id} id={`smap-found-${index}`} role="option" aria-selected={index === at}
              onPointerDown={event => event.preventDefault()} onPointerMove={() => setAt(index)} onClick={() => pick(site)}>
              <svg width="14" height="14" viewBox="-7 -7 14 14" aria-hidden="true"><SmapMark type={site.type} status={site.status} /></svg>
              <span>{site.name}</span><small>{site.country}</small>
            </li>
          ))}
          {!found.length && <li className="is-empty">No site has this name.</li>}
        </ul>
      )}
    </div>
  );
};

// The key is also the filter. Each item has the number of sites that the other filters let through.
const SmapKey = ({ sites, off, onToggle }) => (
  <div className="smap-key">
    {[['Status', SMAP_STATUS, 'status'], ['Rock', SMAP_TYPES, 'type']].map(([title, list, field]) => (
      <div key={title} role="group" aria-label={title}>
        {list.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={!off.has(id)} onClick={() => onToggle(id)}>
            <svg width="14" height="14" viewBox="-7 -7 14 14" aria-hidden="true">
              <SmapMark type={title === 'Rock' ? id : 'any'} status={title === 'Rock' ? 'operating' : id} />
            </svg>
            <span>{label}</span>
            {sites.length > 0 && <small>{smapCount(sites, off, field, id)}</small>}
          </button>
        ))}
      </div>
    ))}
  </div>
);

const SmapLand = React.memo(({ path }) => <path className="smap-land" d={path} />);
// The sea of a part is one pixel (edge) smaller on each side, so that no light line shows where two parts touch.
const SmapPart = React.memo(({ part, edge }) => (
  <React.Fragment>
    <rect className="smap-sea" x={part.x + edge} y={part.y + edge} width={part.w - 2 * edge} height={part.h - 2 * edge} />
    <path className="smap-land" fillRule="evenodd" d={part.path} />
  </React.Fragment>
));

// The symbols that geologists use for rock on a log: dots for sandstone, dashes for shale, bricks for limestone.
const SmapPatterns = () => (
  <defs>
    <pattern id="smap-sand" width="14" height="12" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r=".9" /><circle cx="10" cy="9" r=".9" /></pattern>
    <pattern id="smap-shale" width="20" height="10" patternUnits="userSpaceOnUse"><path d="M2 2.5h9M12 7.5h7" /></pattern>
    <pattern id="smap-lime" width="26" height="18" patternUnits="userSpaceOnUse"><path d="M0 .5h26M0 9.5h26M6 .5v9M19 9.5v9" /></pattern>
    <pattern id="smap-marl" width="26" height="16" patternUnits="userSpaceOnUse"><path d="M0 .5h26M8 .5v7M14 11h8" /></pattern>
    <pattern id="smap-base" width="18" height="18" patternUnits="userSpaceOnUse"><path d="M3 5h5M5.5 2.5v5M12 14h5M14.5 11.5v5" /></pattern>
  </defs>
);

const SMAP_LAYERS = [[0, 'shale'], [650, 'sand'], [1350, 'marl'], [2150, 'sand'], [2750, 'lime'], [3650, 'shale'], [4800, 'base']];

// The depth column: one vertical scale for all sites. It is part of the map drawing, so a line can join the two.
const SmapColumn = React.memo(({ x, w, h, wells, wide, quiet }) => {
  const yOf = depth => smapDepthY(depth, h);
  return (
    <g>
      <rect className="smap-sea" x={x} y="0" width={w} height={h} />
      {SMAP_LAYERS.map(([depth, rock], index) => {
        const y = yOf(depth);
        const bend = index ? 5 : 0;
        const d = `M${x} ${y}C${x + w * 0.3} ${y - bend} ${x + w * 0.65} ${y + bend * 1.6} ${x + w} ${y - bend}V${h}H${x}Z`;
        return <g key={depth}><path className={`smap-rock smap-rock--${index}`} d={d} /><path className="smap-rock__sign" fill={`url(#smap-${rock})`} d={d} /></g>;
      })}
      {/* On a phone the word stands above the lines, and a comparison has no space for it. */}
      {(wide || !quiet) && <text className="smap-km" x={x + 10} y={wide ? SMAP_SURFACE - 9 : 11}>Depth</text>}
      <path className="smap-ground" d={`M${x} ${SMAP_SURFACE}H${x + w}`} />
      {[1000, 2000, 3000, 4000, 5000].map(depth => (
        <g key={depth}><path className="smap-tick" d={`M${x} ${yOf(depth)}h7`} /><text className="smap-km" x={x + 10} y={yOf(depth) + 4}>{depth / 1000}{wide ? ' km' : ''}</text></g>
      ))}
      <g className={quiet ? 'smap-stores is-quiet' : 'smap-stores'}>
        {wells.map(({ site, wx, y }) => <path key={site.id} className={`smap-store smap-ink--${site.type} is-${site.status}`} transform={`translate(${wx} ${y})`} d={smapShape(site.type, site.type === 'oil' ? 3.3 : 2.7)} />)}
      </g>
    </g>
  );
});

const SmapStage = ({ sites, all, land, parts, onNeedPart, selected, other, onSelect, goTo, onGo, tools, children }) => {
  const boxRef = useRef(null);
  const [fullW, h] = useSmapSize(boxRef);
  const wide = fullW >= 900;
  const columnW = wide ? 176 : 84;
  const w = Math.max(0, fullW - columnW);
  const [view, setView] = useState(null);
  const [region, setRegion] = useState('world');
  const [hover, setHover] = useState(null);
  const frame = useRef(0);
  const pointers = useRef(new Map());
  const gesture = useRef(null);
  const current = useRef(null);
  // The text panel covers this width at the left.
  const pad = wide ? 290 : 0;
  const shown = !fullW ? null : view ? smapLimit(view, w, h, pad) : smapViewFor(null, w, h, pad);
  current.current = shown;
  const zoomed = shown ? shown.s / smapBaseScale(w, h, pad) : 1;
  const coast = shown && zoomed > 1.6 ? smapPartsIn(shown, w, h) : [];
  useEffect(() => { coast.forEach(onNeedPart); }, [coast.join()]);

  // A step of a movement. The next frame starts from this view, also when React did not draw it yet.
  const put = next => { current.current = next; setView(next); };
  const chase = useRef(null);
  const flyTo = useCallback(target => {
    cancelAnimationFrame(frame.current);
    chase.current = null;
    const from = current.current;
    if (!from || smapReduced()) { put(target); return; }
    const start = performance.now();
    const step = now => {
      const t = smapClamp((now - start) / 480, 0, 1);
      const ease = 1 - Math.pow(1 - t, 3);
      const s = from.s * Math.pow(target.s / from.s, ease);
      // The position follows the scale, so the target does not leave the picture.
      const k = Math.abs(target.s - from.s) < 1e-6 ? ease : (1 / from.s - 1 / s) / (1 / from.s - 1 / target.s);
      put({ s, x: from.x + (target.x - from.x) * k, y: from.y + (target.y - from.y) * k });
      if (t < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }, []);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const zoom = (factor, px, py) => {
    setRegion(null);
    flyTo(smapZoomAt(current.current, factor, px, py, w, h, pad));
  };

  // The wheel sets a target scale. The map follows it, and the point below the pointer stays in its place.
  const wheel = useRef(null);
  const turning = useRef(null);
  wheel.current = event => {
    const box = boxRef.current.getBoundingClientRect();
    const px = event.clientX - box.left;
    const now = current.current;
    if (!now || px > w) return;
    const pinch = event.ctrlKey || event.metaKey;
    const base = smapBaseScale(w, h, pad);
    const running = chase.current;
    const from = running ? running.s : now.s;
    // At the world view a wheel turn to the back scrolls the page. When the page is scrolled, a turn to the front scrolls it back first.
    // One continuous turn does only one of the two, so the page does not jump at the end of a zoom.
    const time = performance.now();
    const turn = turning.current;
    const same = turn && time - turn.at < 250;
    const scrolls = !pinch && (same ? turn.scrolls : event.deltaY > 0 ? from <= base * 1.001 : window.scrollY > 2);
    turning.current = { at: time, scrolls };
    if (scrolls) return;
    event.preventDefault();
    const pixels = event.deltaY * (event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 300 : 1);
    const s = smapClamp(from * Math.exp(-smapClamp(pixels, -160, 160) * (pinch ? 0.01 : 0.0026)), base, base * SMAP_MAX_ZOOM);
    setRegion(null);
    setHover(null);
    chase.current = { s, px, py: event.clientY - box.top, at: performance.now() };
    if (running) return;
    cancelAnimationFrame(frame.current);
    const step = time => {
      const goal = chase.current;
      if (!goal) return;
      const view = current.current;
      const left = Math.log(goal.s / view.s);
      const end = Math.abs(left) < 0.003 || smapReduced();
      const part = end ? 1 : 1 - Math.exp(-smapClamp(time - goal.at, 8, 40) / 70);
      goal.at = time;
      put(smapZoomAt(view, Math.exp(left * part), goal.px, goal.py, w, h, pad));
      if (end) chase.current = null;
      else frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };
  useEffect(() => {
    const node = boxRef.current;
    const listen = event => wheel.current(event);
    node.addEventListener('wheel', listen, { passive: false });
    return () => node.removeEventListener('wheel', listen);
  }, []);

  const flyToSite = (site, least) => {
    const s = Math.max(current.current.s, smapBaseScale(w, h, pad) * least);
    setRegion(null);
    flyTo(smapLimit({ s, x: site.lon - pad / 2 / s, y: smapY(site.lat) }, w, h, pad));
  };
  // A site from the depth column can be outside the picture. Then the map moves to it.
  useEffect(() => {
    if (!selected || other || !current.current || !w || (goTo && goTo.id === selected.id)) return;
    const [px, py] = smapProject(selected, current.current, w, h);
    if ((px < pad && py > h - 530) || px < 24 || py < 24 || px > w - 40 || py > h - 24) flyToSite(selected, 1);
  }, [selected && selected.id]);
  // The search, the list, the tour and the button of the text panel go near to the site. A link with a site does it when the map has its size.
  useEffect(() => {
    const site = goTo && all.find(item => item.id === goTo.id);
    if (site && !other && current.current) flyToSite(site, 6);
  }, [goTo, w > 0]);
  useEffect(() => {
    if (!selected || !other || !current.current) return;
    setRegion(null);
    flyTo(smapPairView([selected, other], w, h, pad));
  }, [other && other.id, w > 0]);

  const points = !shown ? [] : sites.map(site => {
    const [px, py] = smapProject(site, shown, w, h);
    return { site, px, py };
  });
  const selectedId = selected ? selected.id : null;
  const chosenIds = [selectedId, other && other.id].filter(Boolean);
  // The groups change only with the scale. A drag moves them.
  const scale = shown ? shown.s : 0;
  const groups = useMemo(() => smapGroups(!scale ? [] : sites.map(site => ({ site, px: site.lon * scale, py: smapY(site.lat) * scale })), chosenIds), [sites, scale, chosenIds.join()]);
  const items = !shown ? [] : groups.map(item => ({ ...item, px: item.px - shown.x * scale + w / 2, py: item.py - shown.y * scale + h / 2 }));
  const wells = useMemo(() => fullW ? smapWells(sites, w + (wide ? 62 : 30), columnW - (wide ? 76 : 40), h) : [], [sites, fullW, h]);

  const place = event => {
    const box = boxRef.current.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };
  const nearAt = ([px, py], mouse) => px > w
    ? smapNearest(wells.map(well => ({ site: well.site, px: well.wx, py: well.y })), px, py, mouse ? 9 : 22)
    : smapNearest(items, px, py, mouse ? 16 : 26);
  const spread = () => {
    const list = [...pointers.current.values()];
    const cx = list.reduce((sum, p) => sum + p[0], 0) / list.length;
    const cy = list.reduce((sum, p) => sum + p[1], 0) / list.length;
    return { cx, cy, d: list.length > 1 ? Math.hypot(list[0][0] - list[1][0], list[0][1] - list[1][1]) : 0 };
  };
  const onDown = event => {
    if (event.button > 0) return;
    cancelAnimationFrame(frame.current);
    chase.current = null;
    pointers.current.set(event.pointerId, place(event));
    gesture.current = { ...spread(), moved: pointers.current.size > 1, vx: 0, vy: 0, at: performance.now() };
  };
  const onMove = event => {
    const at = place(event);
    if (!pointers.current.has(event.pointerId)) {
      if (event.pointerType === 'mouse') { const near = nearAt(at, true); setHover(near ? near.site.id : null); }
      return;
    }
    const before = gesture.current;
    pointers.current.set(event.pointerId, at);
    const now = spread();
    if (!before.moved && (before.cx > w || Math.hypot(now.cx - before.cx, now.cy - before.cy) < 5)) return;
    if (!before.moved) boxRef.current.setPointerCapture(event.pointerId);
    let next = current.current;
    if (before.d && now.d) next = smapZoomAt(next, now.d / before.d, before.cx, before.cy, w, h, pad);
    next = smapLimit({ s: next.s, x: next.x - (now.cx - before.cx) / next.s, y: next.y - (now.cy - before.cy) / next.s }, w, h, pad);
    current.current = next;
    const time = performance.now();
    const dt = Math.max(1, time - before.at);
    const mix = Math.min(1, dt / 50);
    gesture.current = { ...now, moved: true, at: time,
      vx: before.vx + ((now.cx - before.cx) / dt - before.vx) * mix, vy: before.vy + ((now.cy - before.cy) / dt - before.vy) * mix };
    setHover(null);
    setRegion(null);
    setView(next);
  };
  // After a drag the map glides to a stop.
  const glide = ({ vx, vy, at }) => {
    if (smapReduced() || performance.now() - at > 60 || Math.hypot(vx, vy) < 0.15) return;
    let last = performance.now();
    let speedX = smapClamp(vx, -2, 2);
    let speedY = smapClamp(vy, -2, 2);
    const step = time => {
      const dt = smapClamp(time - last, 1, 40);
      last = time;
      const view = current.current;
      put(smapLimit({ s: view.s, x: view.x - speedX * dt / view.s, y: view.y - speedY * dt / view.s }, w, h, pad));
      const slow = Math.exp(-dt / 180);
      speedX *= slow;
      speedY *= slow;
      if (Math.hypot(speedX, speedY) > 0.02) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };
  const openGroup = members => {
    const target = smapGroupView(members, current.current, w, h, pad);
    if (target && members.length > 1) { setRegion(null); flyTo(target); return; }
    // The sites are at the same place, so each click selects the next one.
    const place = sites.findIndex(site => site.id === selectedId);
    onSelect((members.find(site => sites.indexOf(site) > place) || members[0]).id);
  };
  const onUp = event => {
    if (!pointers.current.delete(event.pointerId)) return;
    const last = gesture.current;
    if (pointers.current.size) { gesture.current = { ...spread(), moved: true, vx: 0, vy: 0, at: performance.now() }; return; }
    gesture.current = null;
    if (event.type !== 'pointerup') return;
    if (last && last.moved) { glide(last); return; }
    const near = nearAt(place(event), event.pointerType === 'mouse');
    if (!near) return;
    if (near.members) { openGroup(near.members); return; }
    // The selected site can cover other sites at the same place.
    const under = near.site.id === selectedId && items.find(item => item !== near && Math.hypot(item.px - near.px, item.py - near.py) < 15);
    const others = under ? under.members || [under.site] : [];
    if (others.length && !smapGroupView([near.site, ...others], current.current, w, h, pad)) openGroup([...others]);
    else onSelect(near.site.id);
  };
  const onKeyDown = event => {
    if (event.target !== boxRef.current || event.ctrlKey || event.metaKey || event.altKey) return;
    const view = current.current;
    const stride = 120 / view.s;
    const move = { ArrowLeft: [-stride, 0], ArrowRight: [stride, 0], ArrowUp: [0, -stride], ArrowDown: [0, stride] }[event.key];
    if (move) { setRegion(null); flyTo(smapLimit({ s: view.s, x: view.x + move[0], y: view.y + move[1] }, w, h, pad)); }
    else if (event.key === '+' || event.key === '=') zoom(1.8, w / 2, h / 2);
    else if (event.key === '-') zoom(1 / 1.8, w / 2, h / 2);
    else if (event.key === '0') { setRegion('world'); flyTo(smapViewFor(null, w, h, pad)); }
    else return;
    event.preventDefault();
  };
  const onLeave = event => {
    setHover(null);
    // A press that did not become a drag ends here. A drag has the pointer capture, so it does not leave.
    if (gesture.current && !gesture.current.moved) { pointers.current.delete(event.pointerId); gesture.current = null; }
  };

  const singles = items.filter(item => !item.members);
  const named = zoomed > 2.6 ? singles : singles.filter(({ site }) => chosenIds.includes(site.id) || site.id === hover);
  const labels = shown ? smapLabels(named, hover || selectedId, w, h, chosenIds, items, pad ? [0, Math.max(44, h - 530), pad, h] : null) : [];
  const ordered = items.slice().sort((a, b) => chosenIds.includes(a.site.id) - chosenIds.includes(b.site.id));
  const over = wells.find(well => well.site.id === hover && !chosenIds.includes(hover));
  // One line for each chosen site. The marks of other sites cover it, and it covers the rock column.
  // In a comparison the two lines have fixed places in the column, so that they do not cover each other.
  const lines = [selected, other].map((site, lane) => {
    const well = site && wells.find(item => item.site.id === site.id);
    if (!well) return null;
    const from = points.find(point => point.site.id === site.id);
    const visible = from && from.px > 0 && from.px < w - 40 && from.py > 0 && from.py < h;
    const to = other ? { ...well, wx: w + (wide ? [70, 122] : [50, 71])[lane] } : well;
    return { site, lane, to, path: smapWellPath(visible ? from : null, to, w, lane) };
  }).filter(Boolean);
  const letterOf = id => (other ? (id === selectedId ? 'A ' : id === other.id ? 'B ' : '') : '');
  // The shading is for the wide views. Near a place its pixels are too large, so it goes away.
  const relief = smapClamp((7 - zoomed) / 3, 0, 1);

  return (
    <div className="smap-stage">
      <div className="smap-regions" role="group" aria-label="Map region">
        {SMAP_REGIONS.map(([id, label, box]) => (
          <button key={id} type="button" aria-pressed={region === id} onClick={() => { flyTo(smapViewFor(box, w, h, pad)); setRegion(id); }}>{label}</button>
        ))}
        <SmapSearch sites={all} onPick={onGo} />
        {tools}
      </div>
      <div ref={boxRef} className={`smap-canvas${hover ? ' is-over' : ''}${zoomed > 1.05 ? ' is-near' : ''}`} tabIndex={0} role="group"
        aria-label="Map. Use the arrow keys to move, plus and minus to zoom, and 0 for the world." onKeyDown={onKeyDown} onPointerDown={onDown} onPointerMove={onMove}
        onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={onLeave}
        onDoubleClick={event => { const [px, py] = place(event); if (px < w && !nearAt([px, py], true)) zoom(2.2, px, py); }}>
        {shown && (
          <svg width={fullW} height={h} viewBox={`0 0 ${fullW} ${h}`} role="img"
            aria-label="World map of the storage sites, with a depth scale beside it. The list below the map has the same sites.">
            <SmapPatterns />
            <g className="smap-ground-map">
              <rect className="smap-sea" width={fullW} height={h} />
              <g transform={`translate(${w / 2} ${h / 2}) scale(${shown.s}) translate(${-shown.x} ${-shown.y})`}>
                <SmapLand path={land} />
                {coast.map(name => parts[name] && <SmapPart key={name} part={parts[name]} edge={1 / shown.s} />)}
                {relief > 0 && [-540, -180].map(x => <image key={x} className="smap-relief" href={SMAP_RELIEF} x={x} y="-120" width="360" height="240" opacity={relief} />)}
              </g>
            </g>
            {lines.map(line => <path key={line.site.id} className={`smap-well smap-ink--${line.site.type}`} pathLength="1" d={line.path} />)}
            {ordered.map(({ site, members, px, py }) => (px > -20 && py > -20 && px < w + 8 && py < h + 20) && (members
              ? <SmapGroup key={site.id} members={members} x={px} y={py} hot={site.id === hover} />
              : <SmapMark key={site.id} type={site.type} status={site.status} x={px} y={py} selected={chosenIds.includes(site.id)} />))}
            {labels.map(label => (
              <text key={label.id} className={`smap-name${chosenIds.includes(label.id) ? ' is-selected' : ''}`} x={label.x} y={label.y} textAnchor={label.anchor}>{letterOf(label.id)}{label.name}</text>
            ))}
            <SmapColumn x={w} w={columnW} h={h} wells={wells} wide={wide} quiet={!!other} />
            {over && <rect className={`smap-store__on smap-ink--${over.site.type}`} x={over.wx - 5} y={over.y0} width="10" height={over.y1 - over.y0} rx="3.5" />}
            {over && <text className="smap-name" x={over.wx - 12} y={(over.y0 + over.y1) / 2 + 4} textAnchor="end">{over.site.name}</text>}
            <clipPath id="smap-column"><rect x={w} width={columnW} height={h} /></clipPath>
            {lines.map(({ site, lane, to, path }) => (
              <g key={site.id} className={`smap-ink--${site.type}`}>
                <path className="smap-well" pathLength="1" clipPath="url(#smap-column)" d={path} />
                <rect className="smap-store__on" x={to.wx - 6} y={to.y0 - 1} width="12" height={to.y1 - to.y0 + 2} rx="3.5" />
                {other && <g className="smap-letter" transform={`translate(${to.wx} ${SMAP_SURFACE})`}><circle r="9" /><text y="4.5" textAnchor="middle">{'AB'[lane]}</text></g>}
              </g>
            ))}
          </svg>
        )}
      </div>
      <div className="smap-zoom" role="group" aria-label="Zoom">
        <button type="button" aria-label="Zoom in" onClick={() => zoom(1.8, (w + pad) / 2, h / 2)} disabled={zoomed > SMAP_MAX_ZOOM * 0.99}><Icon name="plus" size={16} /></button>
        <button type="button" aria-label="Zoom out" onClick={() => zoom(1 / 1.8, (w + pad) / 2, h / 2)} disabled={zoomed < 1.01}>
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </div>
      {children}
    </div>
  );
};

const SmapSource = ({ source }) => (
  <a href={source.url} target="_blank" rel="noreferrer">{source.name}{source.date ? `, ${smapDate(source.date)}` : ''}</a>
);

// Two sites beside each other, with the same rows. A name opens the card of that site, with its sources.
const SmapPair = ({ pair, onSelect, children }) => {
  const rows = [['Place', ...pair.map(site => site.country)], ['Status', ...pair.map(smapState)]]
    .concat(smapFacts(pair[0]).map(([label, first], k) => [label, first, smapFacts(pair[1])[k][1]]))
    .filter(([label, first, second]) => first || second || label === 'Depth');
  return (
    <aside className="smap-card" aria-live="polite" aria-label="Comparison of two sites">
      <table className="smap-pair">
        <thead><tr><td />{pair.map((site, k) => <th key={site.id} scope="col"><i aria-hidden="true">{'AB'[k]}</i><button type="button" onClick={() => onSelect(site.id)}>{site.name}</button></th>)}</tr></thead>
        <tbody>{rows.map(([label, ...texts]) => <tr key={label}><th scope="row">{label}</th>{texts.map((text, k) => <td key={k}>{text ? smapKeep(text) : 'Not in our sources'}</td>)}</tr>)}</tbody>
      </table>
      <p className="smap-card__source">Select a name to see its sources.</p>
      {children}
    </aside>
  );
};

const SmapCard = ({ site, before, children }) => {
  if (!site) return <aside className="smap-card" aria-live="polite" aria-label="Selected site"><p>Select a site on the map.</p></aside>;
  const sources = [site.source, site.statusSource, site.depthSource, site.sizeSource, site.storedSource].filter(Boolean)
    .filter((source, index, list) => list.findIndex(other => other.url === source.url) === index);
  return (
    <aside className="smap-card" aria-live="polite" aria-label="Selected site">
      {before}
      <h2>{site.name}</h2>
      <p className="smap-card__where">{site.country}. {smapState(site)}.</p>
      <p>{site.note}</p>
      <dl>
        {smapFacts(site).filter(([label, text]) => text || label === 'Depth').map(([label, text]) => <div key={label}><dt>{label}</dt><dd>{text ? smapKeep(text) : 'Not in our sources'}</dd></div>)}
      </dl>
      <p className="smap-card__source">
        {sources.map((source, index) => <React.Fragment key={source.url}>{index > 0 && '; '}<SmapSource source={source} /></React.Fragment>)}.
        {' '}Checked {smapDate(site.checked)}.{site.place === 'area' && ' The position is approximate.'}
      </p>
      {children}
    </aside>
  );
};

const SmapList = ({ title, sites, onSelect }) => (
  <details className="smap-list">
    <summary>{title}</summary>
    <div className="smap-list__scroll" tabIndex={0} role="region" aria-label={title}>
      <table>
        <thead><tr><th scope="col">Site</th><th scope="col">Country or area</th><th scope="col">Status</th><th scope="col">Depth</th><th scope="col">Rate, a year</th><th scope="col">Source</th></tr></thead>
        <tbody>
          {sites.map(site => (
            <tr key={site.id}>
              <th scope="row"><button type="button" onClick={() => onSelect(site.id, true)}>{site.name}</button></th>
              <td>{site.country}</td>
              <td>{smapState(site)}</td>
              <td>{site.depth ? smapDepth(site.depth) : ''}</td>
              <td>{site.rateMt ? smapRate(site.rateMt) : ''}</td>
              <td><SmapSource source={site.source} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </details>
);

// The names that the owners of the data ask for, with their licences.
const SmapCredits = ({ credits }) => (
  <details className="smap-list">
    <summary>Data credits</summary>
    <ul className="smap-credits">
      {credits.map(({ name, text, url, licence, licenceUrl }) => (
        <li key={name}><a href={url} target="_blank" rel="noreferrer">{name}</a>{text ? `: ${text}` : ''}{licence && <React.Fragment>. {licenceUrl ? <a href={licenceUrl} target="_blank" rel="noreferrer">{licence}</a> : licence}</React.Fragment>}.</li>
      ))}
    </ul>
  </details>
);

const StorageMapPage = () => {
  const [data, setData] = useState(null);
  const [land, setLand] = useState('');
  const [parts, setParts] = useState({});
  const [failed, setFailed] = useState(false);
  const [off, setOff] = useState(() => new Set(SMAP_HIDDEN));
  const [selectedId, setSelectedId] = useState(SMAP_FIRST);
  const [otherId, setOtherId] = useState(null);
  // True while the user selects the second site of a comparison.
  const [picking, setPicking] = useState(false);
  // The stop of the tour, or -1.
  const [stop, setStop] = useState(-1);
  const [copied, setCopied] = useState(false);
  const [goTo, setGoTo] = useState(null);
  const topRef = useRef(null);
  const asked = useRef(new Set());

  const read = (url, options) => fetch(url, options).then(response => {
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    return response.json();
  });
  useEffect(() => {
    // The browser asks the server for a newer data file on each visit.
    read(SMAP_DATA, { cache: 'no-cache' }).then(file => {
      // A link can name one site (?site=quest) or two (?site=quest&compare=gorgon).
      const asks = new URLSearchParams(window.location.search);
      const [first, second] = ['site', 'compare'].map(key => file.sites.find(site => site.id === asks.get(key)));
      setData(file);
      if (first || second) {
        const one = first || file.sites.find(site => site.id === SMAP_FIRST);
        setSelectedId(one.id);
        if (second && second !== one) setOtherId(second.id);
        showGroupsOf([one, second]);
        setGoTo({ id: one.id });
      }
    }).catch(error => { console.error(error); setFailed(true); });
    // Without the land, the marks still show.
    read(SMAP_LAND).then(topology => setLand(smapLandPath(topology))).catch(error => console.error(error));
  }, []);
  // A part of the finer coast loads when the user zooms in there.
  const needPart = useCallback(name => {
    if (asked.current.has(name)) return;
    asked.current.add(name);
    read(`./assets/land-${name}.json?v=3`).then(file => setParts(before => ({ ...before, [name]: smapDetail(file) }))).catch(error => console.error(error));
  }, []);

  const all = data ? data.sites : [];
  const tour = data ? data.tour : [];
  const sites = useMemo(() => all.filter(site => !off.has(site.status) && !off.has(site.type)), [data, off]);
  const [stores, oil] = useMemo(() => {
    const byName = all.slice().sort((a, b) => a.country.localeCompare(b.country) || a.name.localeCompare(b.name));
    return [byName.filter(site => site.type !== 'oil'), byName.filter(site => site.type === 'oil')];
  }, [data]);
  const selected = sites.find(site => site.id === selectedId) || null;
  const other = selected && sites.find(site => site.id === otherId) || null;

  // The address of the page always names the sites that it shows, so the user can copy it.
  useEffect(() => {
    if (!data) return;
    const url = new URL(window.location.href);
    if (selectedId === SMAP_FIRST && !otherId) url.searchParams.delete('site'); else url.searchParams.set('site', selectedId);
    if (otherId) url.searchParams.set('compare', otherId); else url.searchParams.delete('compare');
    if (url.href !== window.location.href) window.history.replaceState(null, '', url);
    setCopied(false);
  }, [data, selectedId, otherId]);
  // The key / goes to the search field.
  useEffect(() => {
    const onKey = event => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
      const field = topRef.current.querySelector('.smap-search input');
      if (field) { event.preventDefault(); field.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const toggle = id => setOff(previous => {
    const next = new Set(previous);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  // The list and the search have all sites, so the filters must show the site that the user selects there.
  const showGroupsOf = list => setOff(previous => {
    const next = new Set(previous);
    list.filter(Boolean).forEach(site => { next.delete(site.status); next.delete(site.type); });
    return next;
  });
  // On a phone the text is below the map, so the page goes back to the map.
  const showMap = () => {
    const node = window.innerWidth < 900 ? topRef.current.querySelector('.smap-stage') : topRef.current;
    node.scrollIntoView({ behavior: smapReduced() ? 'auto' : 'smooth', block: 'start' });
  };
  const open = (id, jump) => {
    setSelectedId(id);
    setOtherId(null);
    setPicking(false);
    setGoTo(jump ? { id } : null);
  };
  // jump: the site comes from the search, from the list or from the card, so the map goes to it.
  const select = (id, jump) => {
    if (jump) { showGroupsOf([all.find(site => site.id === id)]); showMap(); }
    setStop(-1);
    if (!picking) open(id, jump);
    else if (id !== selectedId) { setPicking(false); setOtherId(id); setGoTo(null); }
  };
  const goToStop = index => {
    const [id] = tour[index];
    showGroupsOf([all.find(site => site.id === id)]);
    showMap();
    open(id, true);
    setStop(index);
  };
  const copyLink = () => {
    const link = window.location.href;
    const ask = () => window.prompt('Copy this link', link);
    if (navigator.clipboard) navigator.clipboard.writeText(link).then(() => setCopied(true), ask); else ask();
  };

  // The oil group is off at the start, so the first line does not count its countries. Not each place in the list is a country (Faroe Islands).
  const count = new Set(stores.map(site => site.country)).size;
  const copy = <button type="button" onClick={copyLink}>{copied ? 'Link copied' : 'Copy link'}</button>;
  return (
    <div className="smap" ref={topRef}>
      <section className="smap-plate" aria-labelledby="smap-title">
        <div className="smap-head">
          <div>
            <h1 id="smap-title">CO₂ storage around the world</h1>
            <p>{failed ? 'The site data did not load. Load the page again.' : data ? `Sites, pilots and plans in ${count} countries and areas, from public data. Updated ${smapDate(data.updated)}.` : 'The site data loads.'}</p>
          </div>
          <SmapKey sites={all} off={off} onToggle={toggle} />
        </div>
        <SmapStage sites={sites} all={all} goTo={goTo} onGo={id => select(id, true)} land={land} parts={parts} onNeedPart={needPart} selected={selected} other={other} onSelect={select}
          tools={tour.length > 0 && <button type="button" className="smap-tour" onClick={() => (stop >= 0 ? setStop(-1) : goToStop(0))}>{stop >= 0 ? 'End tour' : 'Guided tour'}</button>}>
          {data && (other
            ? <SmapPair pair={[selected, other]} onSelect={select}><div className="smap-card__more"><button type="button" onClick={() => setOtherId(null)}>End comparison</button>{copy}</div></SmapPair>
            : (
              <SmapCard site={selected} before={picking ? (
                <div className="smap-stop">
                  <div><span>Compare {selected ? selected.name : 'two sites'}</span><button type="button" onClick={() => setPicking(false)}>Cancel</button></div>
                  <p>Select the second site on the map or in the search.</p>
                </div>
              ) : stop >= 0 && (
                <div className="smap-stop">
                  <div><span>Stop {stop + 1} of {tour.length}</span>
                    <button type="button" disabled={!stop} onClick={() => goToStop(stop - 1)}>Back</button>
                    <button type="button" onClick={() => (stop + 1 < tour.length ? goToStop(stop + 1) : setStop(-1))}>{stop + 1 < tour.length ? 'Next' : 'Finish'}</button>
                  </div>
                  <p>{tour[stop][1]}</p>
                </div>
              )}>
                {!picking && (
                  <div className="smap-card__more">
                    <button type="button" onClick={() => { showMap(); setGoTo({ id: selectedId }); }}>Zoom in</button>
                    <button type="button" onClick={() => { showMap(); setStop(-1); setPicking(true); }}>Compare</button>
                    {copy}
                  </div>
                )}
              </SmapCard>
            ))}
        </SmapStage>
      </section>
      <section className="smap-notes" aria-label="About the data">
        <p>
          The map shows places where CO₂ was, is or will be put into deep rock to stay there. The column on the right shows the depth of each site, where the depth is published. Its rock layers are a drawing, not the geology of one place.
        </p>
        {oil.length > 0 && (
          <p>
            {oil.length} projects and plans put CO₂ into oil fields to produce more oil, and a part of the CO₂ stays in the rock. They are a separate group, and many more oil fields use CO₂.
            {' '}<button type="button" className="smap-link" onClick={() => { toggle('oil'); showMap(); }}>{off.has('oil') ? 'Show them on the map' : 'Hide them on the map'}</button>
          </p>
        )}
        <p>
          The list is not complete, and plans change. The status is from the day of the last check. Names and positions follow the public sources. They express no opinion about borders or legal status.
          Did you find an error? <a href="./index.html#contact">Write to me</a>.
        </p>
        {data && <SmapList title={`All ${stores.length} storage sites and plans, with their sources`} sites={stores} onSelect={select} />}
        {oil.length > 0 && <SmapList title={`All ${oil.length} oil production projects and plans, with their sources`} sites={oil} onSelect={select} />}
        {data && data.credits && <SmapCredits credits={data.credits} />}
        <p className="smap-file"><a href={SMAP_DATA} download>Download the data (JSON)</a></p>
      </section>
    </div>
  );
};
