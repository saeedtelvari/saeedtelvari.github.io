// StorageMapPage.jsx — the world map of CO2 storage sites (storage-map.html).
// All site data comes from assets/co2-storage-sites.json. Edit that file to update the map; no build is necessary.
// Every top-level name starts with smap or Smap, because the page shares the global scope with bundle.js.

const { useState, useEffect, useMemo, useRef, useCallback } = React;

const SMAP_DATA = './assets/co2-storage-sites.json';
const SMAP_LAND = './assets/land-110m.json?v=1';
// The mountains and the sea floor: a picture of the full world, in the same projection as the map. A phone gets the small one.
const SMAP_RELIEF = './assets/storage-relief.webp?v=2';
const SMAP_RELIEF_SMALL = './assets/storage-relief-small.webp?v=1';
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
  ['europe', 'Europe', [-12, 35, 32, 66]],
  ['north-sea', 'North Sea', [-7, 50.8, 13, 61.5]],
  ['north-america', 'North America', [-128, 25, -70, 60]],
  ['asia', 'Asia', [70, -8, 146, 48]],
  ['oceania', 'Oceania', [111, -45, 179, -6]],
];
// The names of the seas at the world view: [name, longitude, latitude].
const SMAP_SEAS = [['North Atlantic', -42, 27], ['Pacific Ocean', -136, -8], ['Indian Ocean', 77, -26], ['South Atlantic', -20, -33]];

// ---- pure helpers (tests/storage-map.test.js evaluates this block)
const SMAP_RAD = Math.PI / 180;
const smapClamp = (value, low, high) => Math.max(low, Math.min(high, value));

// Miller projection, in degree units. y increases to the south, as on the screen.
const smapY = lat => -1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * lat * SMAP_RAD)) / SMAP_RAD;

// The edges of the map, in the same units. The world view shows Alaska at the left and New Zealand at the right.
const SMAP_WEST = -170;
const SMAP_EAST = 183;
const SMAP_TOP = -119;
const SMAP_BOTTOM = 71;

// The smallest scale shows all sites, and the largest scale separates two wells of one project. Both are in pixels for each unit.
const smapBaseScale = (w, h) => Math.min(w / (SMAP_EAST - SMAP_WEST), h / 166);
const SMAP_MAX_SCALE = 190;

// Keep the view inside the world. A world that is smaller than the map stays in the middle.
const smapHold = (value, low, high, half) => (high - low <= half * 2 ? (low + high) / 2 : smapClamp(value, low + half, high - half));
const smapLimit = (view, w, h) => {
  const s = smapClamp(view.s, smapBaseScale(w, h), SMAP_MAX_SCALE);
  return { s, x: smapHold(view.x, SMAP_WEST, SMAP_EAST, w / 2 / s), y: smapHold(view.y, SMAP_TOP, SMAP_BOTTOM, h / 2 / s) };
};

const smapViewFor = (box, w, h) => {
  if (!box) return smapLimit({ s: 0, x: 6.5, y: -25 }, w, h);
  const [west, south, east, north] = box;
  const top = smapY(north);
  const bottom = smapY(south);
  return smapLimit({ s: Math.min(w / (east - west), h / (bottom - top)), x: (west + east) / 2, y: (top + bottom) / 2 }, w, h);
};

// Zoom by a factor. The point (px, py) of the map stays below the pointer.
const smapZoomAt = (view, factor, px, py, w, h) => {
  const s = smapClamp(view.s * factor, smapBaseScale(w, h), SMAP_MAX_SCALE);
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

// The radius of a mark, in pixels. The circle of a group grows with the number of its sites.
const smapRadius = count => (count > 1 ? Math.min(20, 13 + Math.log2(count)) : 8.5);
const SMAP_TARGET = 17;

// Marks that would touch become one group with a count. The distances use only the scale, so a drag does not change the groups.
// The chosen sites (one, or two for a comparison) stay alone. Each item has a site; a group also has its members.
const smapGroups = (points, chosenIds) => {
  const items = [];
  const isChosen = site => [].concat(chosenIds).includes(site.id);
  const touch = (one, two) => {
    const reach = smapRadius(one.members.length) + smapRadius(two.members.length) + 3;
    return Math.abs(one.px - two.px) < reach && Math.abs(one.py - two.py) < reach && Math.hypot(one.px - two.px, one.py - two.py) < reach;
  };
  points.forEach(point => {
    const item = { alone: isChosen(point.site), members: [point.site], px: point.px, py: point.py };
    const near = !item.alone && items.find(other => !other.alone && touch(other, item));
    if (!near) { items.push(item); return; }
    near.members.push(point.site);
    near.px += (point.px - near.px) / near.members.length;
    near.py += (point.py - near.py) / near.members.length;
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
          if (a === b || two.alone || !touch(one, two)) continue;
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
    const reach = item => SMAP_TARGET + smapRadius(item.members.length);
    for (let round = 0; round < 3; round++) {
      const close = items.filter(item => item.members.length > 1 && Math.hypot(item.px - chosen.px, item.py - chosen.py) < reach(item));
      if (!close.length) break;
      close.forEach(item => {
        const far = Math.hypot(item.px - chosen.px, item.py - chosen.py);
        const [dx, dy] = far > 0.5 ? [(item.px - chosen.px) / far, (item.py - chosen.py) / far] : [0, 1];
        item.px = chosen.px + dx * (reach(item) + 0.1);
        item.py = chosen.py + dy * (reach(item) + 0.1);
      });
      join();
    }
  });
  return items.map(({ members, px, py }) => members.length === 1
    ? { site: members[0], px, py }
    : { site: { id: 'group-' + members[0].id, name: '' }, members, px, py });
};

// The view that shows all members of a group. It returns null when a zoom cannot separate them.
const smapGroupView = (members, view, w, h) => {
  const xs = members.map(site => site.lon);
  const ys = members.map(site => smapY(site.lat));
  const dx = Math.max(...xs) - Math.min(...xs);
  const dy = Math.max(...ys) - Math.min(...ys);
  if (Math.hypot(dx, dy) * SMAP_MAX_SCALE < 21) return null;
  const fit = Math.min(w / Math.max(dx, 1e-6), h / Math.max(dy, 1e-6)) * 0.6;
  const s = Math.min(Math.max(fit, view.s * 1.8), SMAP_MAX_SCALE);
  return smapLimit({ s, x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2 }, w, h);
};

// The view that shows two sites of a comparison.
const smapPairView = (sites, w, h) => {
  const lons = sites.map(site => site.lon);
  const lats = sites.map(site => site.lat);
  const edge = Math.max(3, (Math.max(...lons) - Math.min(...lons)) * 0.16);
  return smapViewFor([Math.min(...lons) - edge, Math.max(-56, Math.min(...lats) - edge), Math.max(...lons) + edge, Math.min(80, Math.max(...lats) + edge)], w, h);
};

// The sites that the filters let through. only has the two switches 'depth' and 'pilot'.
const smapShown = (sites, off, only = {}) => sites.filter(site => !off.has(site.status) && !off.has(site.type) && (!only.depth || site.depth) && (!only.pilot || site.pilot));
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

const smapHits = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const smapMarkBox = ({ px, py, members }) => {
  const r = smapRadius(members ? members.length : 1) + 2;
  return [px - r, py - r, px + r, py + r];
};

// How much of a mark a plate covers, from 0 to 1. At 1 the number of a group is not visible.
const smapCovered = (box, item) => {
  const mark = smapMarkBox(item);
  const x = Math.min(box[2], mark[2]) - Math.max(box[0], mark[0]);
  const y = Math.min(box[3], mark[3]) - Math.max(box[1], mark[1]);
  return x > 0 && y > 0 ? Math.min(1, x * y / (mark[2] - mark[0]) / (mark[3] - mark[1]) / 0.3) : 0;
};

// The name plates of the chosen sites. A line joins the plate to its mark. A plate takes the place where it covers the least.
// blocks are the boxes [left, top, right, bottom] of the buttons on the map.
const smapPlates = (items, chosenIds, w, h, blocks = []) => {
  const placed = blocks.slice();
  return chosenIds.map(id => items.find(item => item.site.id === id)).filter(item => item && item.px >= 0 && item.py >= 0 && item.px <= w && item.py <= h).map(item => {
    const { site, px, py } = item;
    const width = site.name.length * 7.4 + 22;
    const others = items.filter(other => other !== item);
    const tries = [0, -34, 34, -60, 60, -90, 90].flatMap(oy => (oy ? [1, -1, 0.6, -0.6, 0, 1.5, -1.5] : [1, -1, 1.5, -1.5]).map(side => [side * (width / 2 + 25), oy])).map(([ox, oy]) => {
      const x = smapClamp(px + ox, width / 2 + 6, Math.max(width / 2 + 6, w - width / 2 - 6));
      const y = smapClamp(py + oy, 20, h - 20);
      const box = [x - width / 2 - 2, y - 17, x + width / 2 + 2, y + 17];
      // The line must not go through another mark, because then the name seems to belong to that mark.
      const [u, v] = [x - px, y - py];
      const crosses = other => {
        const t = smapClamp(((other.px - px) * u + (other.py - py) * v) / (u * u + v * v || 1), 0, 1);
        return Math.hypot(other.px - px - t * u, other.py - py - t * v) < smapRadius(other.members ? other.members.length : 1) + 2;
      };
      const covered = others.reduce((sum, other) => sum + smapCovered(box, other) * (other.members ? 3 : 2) + (crosses(other) ? 2 : 0), 0);
      const own = Math.abs(x - px) < width / 2 + 12 && Math.abs(y - py) < 28 ? 12 : 0;
      return { x, y, box, bad: covered + own + 9 * placed.filter(other => smapHits(box, other)).length };
    });
    const best = tries.reduce((one, two) => (two.bad < one.bad ? two : one));
    placed.push(best.box);
    return { id: site.id, name: site.name, px, py, x: best.x, y: best.y, box: best.box };
  });
};

// Names that fit. A name does not cover another name, a mark or a button. The site firstId comes first.
const smapLabels = (points, firstId, w, h, marks = points, blocks = []) => {
  const placed = blocks.slice();
  const ordered = points.slice().sort((a, b) => (b.site.id === firstId) - (a.site.id === firstId));
  const labels = [];
  ordered.forEach(({ site, px, py }) => {
    if (px < 0 || py < 0 || px > w || py > h) return;
    const width = site.name.length * 7 + 4;
    const free = [['start', 13, 0], ['end', -13, 0], ['middle', 0, -20], ['middle', 0, 20]].map(([anchor, ox, oy]) => {
      const x = px + ox;
      const left = anchor === 'start' ? x : anchor === 'end' ? x - width : x - width / 2;
      return { anchor, x, y: py + oy + 4.5, box: [left, py + oy - 9, left + width, py + oy + 9] };
    }).find(({ box }) => box[0] >= 3 && box[2] <= w - 3 && box[1] >= 3 && box[3] <= h - 3 && !placed.some(other => smapHits(box, other))
      && !marks.some(other => other.site !== site && smapHits(box, smapMarkBox(other))));
    if (!free) return;
    placed.push(free.box);
    labels.push({ id: site.id, name: site.name, ...free });
  });
  return labels;
};

// The lines of longitude and latitude: the smallest step that keeps two lines 70 pixels apart.
const smapGrid = (view, w, h) => {
  const step = [1, 2, 5, 10, 15, 30].find(degrees => degrees * view.s >= 70) || 60;
  const lines = [];
  for (let degrees = -180; degrees <= 180; degrees += step) {
    const x = (degrees - view.x) * view.s + w / 2;
    if (x > 0 && x < w) lines.push(`M${x.toFixed(1)} 0V${h}`);
    if (Math.abs(degrees) > 80) continue;
    const y = (smapY(degrees) - view.y) * view.s + h / 2;
    if (y > 0 && y < h) lines.push(`M0 ${y.toFixed(1)}H${w}`);
  }
  return lines.join('');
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

// One part of the finer coast (assets/land-*.json) with the box that it covers: path is the land, and coast is its edge.
// A cut at the side of the box is not a coast, so it gets no line.
const smapDetail = file => {
  const [west, south, east, north] = file.box;
  const onCut = ([x, y], [u, v]) => (x === u && (x === west * 100 || x === east * 100)) || (y === v && (y === south * 100 || y === north * 100));
  const at = ([x, y]) => (x / 100).toFixed(2) + ' ' + smapY(y / 100).toFixed(3);
  const path = [];
  const coast = [];
  file.rings.forEach(ring => {
    const points = [];
    for (let k = 0, x = 0, y = 0; k < ring.length; k += 2) points.push([(x += ring[k]), (y += ring[k + 1])]);
    path.push('M' + points.map(at).join('L') + 'Z');
    points.forEach((point, k) => {
      const before = points[(k || points.length) - 1];
      if (onCut(before, point)) return;
      const start = !k || onCut(points[(k > 1 ? k : k + points.length) - 2], before);
      coast.push(start ? `M${at(before)}L${at(point)}` : `L${at(point)}`);
    });
  });
  return { x: west, y: smapY(north), w: east - west, h: smapY(south) - smapY(north), path: path.join(''), coast: coast.join('') };
};

// ---- the rock section
const SMAP_DEPTH_MAX = 6000;
const SMAP_SURFACE = 36;
const smapDepthY = (depth, h) => SMAP_SURFACE + Math.min(depth, SMAP_DEPTH_MAX) / SMAP_DEPTH_MAX * (h - SMAP_SURFACE);

// One dot for each site with a depth, at the middle of its storage rock. Dots at the same depth stand in a row.
const SMAP_DOT = 7;
const smapDots = (sites, x, room, h) => {
  const rows = new Map();
  const last = Math.floor((h - SMAP_SURFACE - 4) / SMAP_DOT);
  const order = site => SMAP_STATUS.findIndex(([status]) => status === site.status) + (site.type === 'oil' ? 10 : 0);
  sites.filter(site => site.depth).sort((a, b) => order(a) - order(b)).forEach(site => {
    const row = smapClamp(Math.round((smapDepthY((site.depth[0] + site.depth[1]) / 2, h) - SMAP_SURFACE) / SMAP_DOT), 1, last);
    if (!rows.has(row)) rows.set(row, []);
    rows.get(row).push({ site, py: SMAP_SURFACE + row * SMAP_DOT });
  });
  const most = Math.max(1, ...[...rows.values()].map(row => row.length));
  const step = Math.min(SMAP_DOT, room / Math.max(1, most - 1));
  return [...rows.values()].flatMap(row => row.map((dot, k) => ({ ...dot, px: x + k * step })));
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
  const start = site.expected ? `start planned for ${site.expected}` : '';
  return [smapLabelOf(SMAP_STATUS, site.status) + (site.pilot && !tested ? ' (pilot)' : ''), more, (tested ? 'pilot ' : '') + smapYears(site), start].filter(Boolean).join(', ');
};
// The sites of a group in words: '14 in operation, 3 in construction, 52 planned'.
const smapMix = sites => SMAP_STATUS.map(([id, label]) => [sites.filter(site => site.status === id).length, label.toLowerCase()])
  .filter(([count]) => count).map(([count, label]) => `${count} ${label}`).join(', ');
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
// The sources of a site, with what each one gives. A page that gives two facts comes one time.
const smapSources = site => [['Project', site.source], ['Status', site.statusSource], ['Depth', site.depthSource], ['Rate and room', site.sizeSource], ['Stored CO₂', site.storedSource]]
  .filter(([, source]) => source)
  .reduce((list, [label, source]) => {
    const same = list.find(item => item.source.url === source.url);
    if (same) same.labels.push(label); else list.push({ labels: [label], source });
    return list;
  }, []);
// The charts below the map. They use the storage sites only, not the oil projects, so stores has no site of the type oil.
// How far each site is, from the first plan to the end. Each site is in one row.
const smapStageRows = stores => {
  const row = (status, label, stage) => {
    const sites = stores.filter(site => site.status === status && (!stage || site.stage === stage));
    return { status, label, sites, count: sites.length };
  };
  return [
    row('planned', 'Announced', 'announced'), row('planned', 'Exploration licence', 'licence'), row('planned', 'Permit requested', 'application'), row('planned', 'Permit granted', 'permit'),
    row('construction', 'In construction'), row('operating', 'In operation'), row('ended', 'Ended'), row('cancelled', 'Plan stopped'),
  ];
};
// The sites that started in each year, and the sites in construction at their planned year.
// unknown: the sites that started without a known year. undated: the sites in construction without a planned year.
const smapStartYears = (stores, now) => {
  const started = stores.filter(site => ['operating', 'ended'].includes(site.status));
  const building = stores.filter(site => site.status === 'construction');
  const known = [...started.filter(site => site.since), ...building.filter(site => site.expected)]
    .map(site => ({ site, year: Number(String(site.status === 'construction' ? site.expected : site.since).slice(0, 4)) }));
  const first = known.reduce((least, { year }) => Math.min(least, year), now);
  const last = known.reduce((most, { year }) => Math.max(most, year), now);
  const years = Array.from({ length: last - first + 1 }, (_, k) => {
    const of = status => known.filter(({ site, year }) => year === first + k && site.status === status).map(({ site }) => site);
    return { year: first + k, operating: of('operating'), ended: of('ended'), construction: of('construction') };
  });
  const ahead = building.filter(site => site.expected).length;
  return { years, last, ahead, undated: building.length - ahead, known: known.length - ahead, unknown: started.length - known.length + ahead };
};
// The sites with the largest stored amounts, and the share of the first five in all published amounts.
const smapStoredRows = (stores, most) => {
  const list = stores.filter(site => site.storedTonnes).sort((a, b) => b.storedTonnes - a.storedTonnes);
  const sum = sites => sites.reduce((total, site) => total + site.storedTonnes, 0);
  return { rows: list.slice(0, most), known: list.length, share: Math.round(100 * sum(list.slice(0, 5)) / sum(list)) };
};
// The countries with the most open sites and plans. An ended site or a stopped plan does not count.
const smapCountryRows = (stores, most) => {
  const open = stores.filter(site => ['operating', 'construction', 'planned'].includes(site.status));
  const rows = [...new Set(open.map(site => site.country))].map(country => ({ country, sites: open.filter(site => site.country === country) }));
  return { total: open.length, rows: rows.sort((a, b) => b.sites.length - a.sites.length || a.country.localeCompare(b.country)).slice(0, most) };
};
// The sites of one country, by step and by rock, and the sites with the most room. A step without a site has no row, but 'In operation' always has one.
const smapHome = (stores, country, most) => {
  const list = stores.filter(site => site.country === country);
  const rows = smapStageRows(list).filter(row => row.count || row.status === 'operating');
  const room = list.filter(site => site.capacityMt && !['ended', 'cancelled'].includes(site.status)).sort((a, b) => b.capacityMt - a.capacityMt);
  const sum = sites => sites.reduce((total, site) => total + site.capacityMt, 0);
  return { list, rows, room: room.slice(0, most), known: room.length, fields: Math.round(100 * sum(room.filter(site => site.type === 'field')) / sum(room)) };
};
// The places of n dots with the diameter d in one round group, from the centre to the edge (the pattern of a sunflower).
const smapPack = (n, d) => {
  const list = Array.from({ length: n }, (_, k) => {
    const r = d * 0.64 * Math.sqrt(k + 0.4);
    return [r * Math.cos(k * 2.39996), r * Math.sin(k * 2.39996)];
  });
  const middle = [0, 1].map(axis => list.reduce((sum, point) => sum + point[axis], 0) / n);
  return list.map(([x, y]) => [x - middle[0], y - middle[1]]);
};
const smapPackRadius = (n, d) => d * (0.64 * Math.sqrt(n) + 0.5);

// ---- end pure helpers

const smapReduced = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const useSmapSize = ref => {
  const [size, setSize] = useState([0, 0]);
  React.useLayoutEffect(() => {
    const node = ref.current;
    const measure = () => setSize(before => (before[0] === node.clientWidth && before[1] === node.clientHeight ? before : [node.clientWidth, node.clientHeight]));
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return size;
};

const SMAP_ICONS = {
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6',
  filters: 'M3 7h3m6 0h9M3 17h10m6 0h2M12 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM19 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  tour: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM10 8l6 4-6 4Z',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  plus: 'M4 12h16M12 4v16',
  minus: 'M4 12h16',
  close: 'M5 5l14 14M5 19 19 5',
  compare: 'M4 5h6v14H4ZM14 5h6v14h-6ZM12 2v20',
  link: 'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  bars: 'M4 5v14M4 7h8M4 12h15M4 17h5',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 11v6M12 7v.6',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2q-9 10 0 20 9-10 0-20Z',
  pin: 'M19 10q0 4-7 12-7-8-7-12a7 7 0 0 1 14 0ZM14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
  source: 'M13 4h7v7M20 4 9 15M10 5H4v15h15v-6',
};
const SmapIcon = ({ name, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={SMAP_ICONS[name]} /></svg>
);

// The shape of a mark shows the status. An oil project is a drop, so that nobody mixes it with a storage site.
const SMAP_SHAPES = {
  operating: 'M0 -5.8A5.8 5.8 0 1 1 0 5.8A5.8 5.8 0 1 1 0 -5.8Z',
  construction: 'M0 -7L7 0L0 7L-7 0Z',
  planned: 'M0 -5A5 5 0 1 1 0 5A5 5 0 1 1 0 -5Z',
  ended: 'M-5 -5H5V5H-5Z',
  cancelled: 'M-4 -4L4 4M4 -4L-4 4',
  oil: 'M0 -8.4C2.7 -4.6 5.6 -1.6 5.6 1.9A5.6 5.6 0 1 1 -5.6 1.9C-5.6 -1.6 -2.7 -4.6 0 -8.4Z',
};
const smapShapeOf = site => SMAP_SHAPES[site.type === 'oil' && site.status !== 'cancelled' ? 'oil' : site.status];
// ring: the white edge that separates a mark from the dark sea and from the land.
const SmapMark = ({ site, x = 0, y = 0, ring = false, hot = false }) => {
  const d = smapShapeOf(site);
  return (
    <g className={`smap-mark is-${site.status}${site.type === 'oil' ? ' is-oil' : ''}${hot ? ' is-hot' : ''}`} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
      {ring && <path className="smap-mark__shade" d={d} />}
      {ring && <path className="smap-mark__ring" d={d} />}
      <path className="smap-mark__face" d={d} />
    </g>
  );
};
const SmapKeyMark = ({ status = 'operating', type = 'saline' }) => (
  <svg width="18" height="18" viewBox="-9 -9 18 18" aria-hidden="true"><SmapMark site={{ status, type }} /></svg>
);

// A group: the count, in a ring with the share of each status.
const SmapGroup = ({ members, x, y, hot }) => {
  const r = smapRadius(members.length);
  let start = 0;
  return (
    <g className={`smap-group${hot ? ' is-hot' : ''}`} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
      <circle className="smap-group__shade" r={r + 2} />
      <circle className="smap-group__face" r={r} />
      {SMAP_STATUS.map(([status]) => {
        const share = members.filter(site => site.status === status).length / members.length;
        const from = start;
        start += share;
        return share > 0 && <circle key={status} className={`smap-group__arc is-${status}`} r={r - 1.2} pathLength="1" strokeDasharray={`${share} 1`} strokeDashoffset={-from} transform="rotate(-90)" />;
      })}
      <text y="4.6" textAnchor="middle">{members.length}</text>
    </g>
  );
};

// The chosen site. In a comparison it has a letter.
const SmapTarget = ({ x, y, letter = '' }) => (
  <g className={`smap-target${letter === 'B' ? ' is-second' : ''}`} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
    <circle className="smap-target__halo" r="19" />
    <circle className="smap-target__halo" r="14" />
    <circle className="smap-target__face" r={letter ? 10.5 : 8} />
    {letter && <text y="4.5" textAnchor="middle">{letter}</text>}
  </g>
);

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
      <SmapIcon name="search" />
      <input type="search" placeholder="Find a site or country" aria-label="Find a site or country" autoComplete="off" value={text}
        role="combobox" aria-expanded={show} aria-controls="smap-found" aria-activedescendant={show && found.length ? `smap-found-${at}` : undefined}
        onChange={event => { setText(event.target.value); setAt(0); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={onKeyDown} />
      {!text && <kbd aria-hidden="true">/</kbd>}
      {show && (
        <ul id="smap-found" role="listbox" aria-label="Sites">
          {found.map((site, index) => (
            <li key={site.id} id={`smap-found-${index}`} role="option" aria-selected={index === at}
              onPointerDown={event => event.preventDefault()} onPointerMove={() => setAt(index)} onClick={() => pick(site)}>
              <SmapKeyMark status={site.status} type={site.type} /><span>{site.name}</span><small>{site.country}</small>
            </li>
          ))}
          {!found.length && <li className="is-empty">No site has this name.</li>}
        </ul>
      )}
    </div>
  );
};

// The filters open below their button. Each change shows on the map at once.
const SmapFilters = ({ all, shown, off, only, onToggle, onOnly, onReset, onClose }) => {
  const ref = useRef(null);
  useEffect(() => {
    const onPress = event => { if (!ref.current.contains(event.target) && !event.target.closest('.smap-filter')) onClose(); };
    const onKey = event => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('pointerdown', onPress);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onPress); document.removeEventListener('keydown', onKey); };
  }, []);
  return (
    <div ref={ref} className="smap-filters" role="group" aria-label="Filters">
      {[['Status', SMAP_STATUS, 'status'], ['Rock', SMAP_TYPES, 'type']].map(([title, list, field]) => (
        <fieldset key={title}>
          <legend>{title}</legend>
          {list.map(([id, label]) => (
            <label key={id}>
              <input type="checkbox" checked={!off.has(id)} onChange={() => onToggle(id)} />
              {field === 'status' && <SmapKeyMark status={id} />}{label}<small>{smapCount(all, off, field, id)}</small>
            </label>
          ))}
        </fieldset>
      ))}
      <fieldset className="is-wide">
        <legend>Show only</legend>
        {[['depth', 'Sites with a published depth'], ['pilot', 'Pilots']].map(([id, label]) => (
          <label key={id}><input type="checkbox" checked={!!only[id]} onChange={() => onOnly(id)} />{label}</label>
        ))}
      </fieldset>
      <div className="smap-row is-wide"><span role="status">{shown} on the map</span><button type="button" onClick={onReset}>Reset</button></div>
    </div>
  );
};

const SmapDialog = ({ title, onClose, children }) => {
  const ref = useRef(null);
  React.useLayoutEffect(() => {
    const node = ref.current;
    node.showModal();
    const field = node.querySelector('input[type=search]');
    if (field) field.focus();
    return () => node.close();
  }, []);
  return (
    <dialog ref={ref} className="smap-dialog" aria-labelledby="smap-dialog-title" onCancel={onClose} onClick={event => { if (event.target === ref.current) onClose(); }}>
      <div className="smap-dialog__inner">
        <div className="smap-row"><h2 id="smap-dialog-title">{title}</h2><button type="button" aria-label="Close" onClick={onClose}><SmapIcon name="close" size={20} /></button></div>
        {children}
      </div>
    </dialog>
  );
};

// A list to select one site from: the second site of a comparison, or the sites at one place.
const SmapPick = ({ sites, search, onPick }) => {
  const [text, setText] = useState('');
  const rows = useMemo(() => (text.trim() ? smapFind(sites, text, 60) : sites.slice().sort((a, b) => a.name.localeCompare(b.name))), [sites, text]);
  const onKeyDown = event => {
    if (event.key === 'Enter' && rows.length) { event.preventDefault(); onPick(rows[0].id); }
  };
  return (
    <React.Fragment>
      {search && <div className="smap-search"><SmapIcon name="search" /><input type="search" placeholder="Find a site or country" aria-label="Find a site or country" autoComplete="off" value={text} onChange={event => setText(event.target.value)} onKeyDown={onKeyDown} /></div>}
      <ul className="smap-pick">
        {rows.map(site => (
          <li key={site.id}><button type="button" onClick={() => onPick(site.id)}><SmapKeyMark status={site.status} type={site.type} /><span><strong>{site.name}</strong><small>{site.country}. {smapState(site)}.</small></span></button></li>
        ))}
        {!rows.length && <li className="is-empty">No site has this name.</li>}
      </ul>
    </React.Fragment>
  );
};

// The ground of the map. The picture has the mountains and the sea floor. Near a place its pixels are too large, so the drawn land covers it.
const SmapGround = React.memo(({ land, parts, names, copies, cover, edge }) => (
  <React.Fragment>
    <defs>
      <linearGradient id="smap-poles" x2="0" y2="1">
        <stop stopColor="var(--atlas-sea)" /><stop offset=".06" stopColor="var(--atlas-sea)" stopOpacity="0" />
        <stop offset=".75" stopColor="var(--atlas-sea)" stopOpacity="0" /><stop offset=".82" stopColor="var(--atlas-sea)" />
      </linearGradient>
    </defs>
    {copies.split(',').map(x => <image key={x} href={window.innerWidth > 640 ? SMAP_RELIEF : SMAP_RELIEF_SMALL} x={x} y="-120" width="360" height="240" preserveAspectRatio="none" />)}
    <rect x="-540" y="-121" width="1080" height="242" fill="url(#smap-poles)" />
    {cover > 0 && (
      <g opacity={cover}>
        <rect className="smap-sea" x="-540" y="-180" width="1080" height="360" />
        <path className="smap-land" d={land} />
        {names.split(',').map(name => parts[name] && (
          <React.Fragment key={name}>
            {/* The sea of a part is one pixel (edge) smaller on each side, so that no light line shows where two parts touch. */}
            <rect className="smap-sea" x={parts[name].x + edge} y={parts[name].y + edge} width={parts[name].w - 2 * edge} height={parts[name].h - 2 * edge} />
            <path className="smap-land" fillRule="evenodd" d={parts[name].path} />
            <path className="smap-coast" d={parts[name].coast} />
          </React.Fragment>
        ))}
      </g>
    )}
  </React.Fragment>
));

const SmapTip = ({ item, w }) => {
  const { site, members, px, py } = item;
  const below = py < 130;
  const reach = smapRadius(members ? members.length : 1) + 8;
  return (
    <div className="smap-tip" style={{ left: smapClamp(px, 125, Math.max(125, w - 125)), top: below ? py + reach : py - reach, transform: `translate(-50%, ${below ? '0' : '-100%'})` }}>
      <strong>{members ? `${members.length} sites and plans` : site.name}</strong>
      {members ? `${smapMix(members)}.` : `${site.country}. ${smapState(site)}.`}
    </div>
  );
};

const SmapMap = ({ sites, all, land, parts, onNeedPart, selected, other, goTo, onSelect, onPlace }) => {
  const boxRef = useRef(null);
  const [w, h] = useSmapSize(boxRef);
  const [view, setView] = useState(null);
  const [region, setRegion] = useState('world');
  const [hover, setHover] = useState(null);
  const frame = useRef(0);
  const pointers = useRef(new Map());
  const gesture = useRef(null);
  const current = useRef(null);
  const shown = !w || !h ? null : view ? smapLimit(view, w, h) : smapViewFor(null, w, h);
  current.current = shown;
  const zoomed = shown ? shown.s / smapBaseScale(w, h) : 1;
  // The picture has 4.6 pixels for each unit. Near a place only a weak light of the mountains stays.
  const cover = shown ? smapClamp((shown.s - 4.6) / 2.6, 0, 1) * (0.8 + smapClamp((shown.s - 12) / 200, 0, 0.12)) : 0;
  const coast = shown && shown.s > 3.8 && zoomed > 1.2 ? smapPartsIn(shown, w, h) : [];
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

  const zoom = (factor, px = w / 2, py = h / 2) => {
    setRegion(null);
    flyTo(smapZoomAt(current.current, factor, px, py, w, h));
  };
  const goRegion = id => {
    setRegion(id);
    flyTo(smapViewFor(SMAP_REGIONS.find(([key]) => key === id)[2], w, h));
  };

  // The wheel sets a target scale. The map follows it, and the point below the pointer stays in its place.
  const wheel = useRef(null);
  const turning = useRef(null);
  wheel.current = event => {
    const box = boxRef.current.getBoundingClientRect();
    const now = current.current;
    if (!now) return;
    const pinch = event.ctrlKey || event.metaKey;
    const base = smapBaseScale(w, h);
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
    const s = smapClamp(from * Math.exp(-smapClamp(pixels, -160, 160) * (pinch ? 0.01 : 0.0026)), base, SMAP_MAX_SCALE);
    setRegion(null);
    setHover(null);
    chase.current = { s, px: event.clientX - box.left, py: event.clientY - box.top, at: performance.now() };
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
      put(smapZoomAt(view, Math.exp(left * part), goal.px, goal.py, w, h));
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
    setRegion(null);
    flyTo(smapLimit({ s: Math.max(current.current.s, least), x: site.lon, y: smapY(site.lat) }, w, h));
  };
  // A site from the rock section can be outside the picture. Then the map moves to it.
  useEffect(() => {
    if (!selected || other || !current.current || (goTo && goTo.id === selected.id)) return;
    const [px, py] = smapProject(selected, current.current, w, h);
    if (px < 24 || py < 64 || px > w - 24 || py > h - 24) flyToSite(selected, 0);
  }, [selected && selected.id]);
  // The search, the list, the tour and the button of the card go near to the site. A link with a site does it when the map has its size.
  useEffect(() => {
    if (goTo && goTo.box && current.current) { setRegion(null); flyTo(smapViewFor(goTo.box, w, h)); return; }
    const site = goTo && all.find(item => item.id === goTo.id);
    if (site && !other && current.current) flyToSite(site, 18);
  }, [goTo, w > 0]);
  useEffect(() => {
    if (!selected || !other || !current.current) return;
    setRegion(null);
    flyTo(smapPairView([selected, other], w, h));
  }, [other && other.id, w > 0]);

  const selectedId = selected ? selected.id : null;
  const chosenIds = [selectedId, other && other.id].filter(Boolean);
  // The groups change only with the scale. A drag moves them.
  const scale = shown ? shown.s : 0;
  const groups = useMemo(() => smapGroups(!scale ? [] : sites.map(site => ({ site, px: site.lon * scale, py: smapY(site.lat) * scale })), chosenIds), [sites, scale, chosenIds.join()]);
  const items = !shown ? [] : groups.map(item => ({ ...item, px: item.px - shown.x * scale + w / 2, py: item.py - shown.y * scale + h / 2 }))
    .filter(({ px, py }) => px > -24 && py > -24 && px < w + 24 && py < h + 24);

  const place = event => {
    const box = boxRef.current.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };
  const nearAt = ([px, py], mouse) => smapNearest(items, px, py, mouse ? 19 : 27);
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
    if (!before.moved && Math.hypot(now.cx - before.cx, now.cy - before.cy) < 5) return;
    if (!before.moved) boxRef.current.setPointerCapture(event.pointerId);
    let next = current.current;
    if (before.d && now.d) next = smapZoomAt(next, now.d / before.d, before.cx, before.cy, w, h);
    next = smapLimit({ s: next.s, x: next.x - (now.cx - before.cx) / next.s, y: next.y - (now.cy - before.cy) / next.s }, w, h);
    const time = performance.now();
    const dt = Math.max(1, time - before.at);
    const mix = Math.min(1, dt / 50);
    gesture.current = { ...now, moved: true, at: time,
      vx: before.vx + ((now.cx - before.cx) / dt - before.vx) * mix, vy: before.vy + ((now.cy - before.cy) / dt - before.vy) * mix };
    setHover(null);
    setRegion(null);
    put(next);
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
      put(smapLimit({ s: view.s, x: view.x - speedX * dt / view.s, y: view.y - speedY * dt / view.s }, w, h));
      const slow = Math.exp(-dt / 180);
      speedX *= slow;
      speedY *= slow;
      if (Math.hypot(speedX, speedY) > 0.02) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };
  // A group opens with a zoom. When the sites are at the same place, a list opens.
  const openGroup = members => {
    setHover(null);
    const target = smapGroupView(members, current.current, w, h);
    if (target) { setRegion(null); flyTo(target); } else onPlace(members);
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
    if (near.site.id === selectedId) { flyToSite(near.site, Math.min(SMAP_MAX_SCALE, Math.max(18, current.current.s * 1.8))); return; }
    onSelect(near.site.id);
  };
  const onKeyDown = event => {
    if (event.target !== boxRef.current || event.ctrlKey || event.metaKey || event.altKey) return;
    const view = current.current;
    const stride = 120 / view.s;
    const move = { ArrowLeft: [-stride, 0], ArrowRight: [stride, 0], ArrowUp: [0, -stride], ArrowDown: [0, stride] }[event.key];
    if (move) { setRegion(null); flyTo(smapLimit({ s: view.s, x: view.x + move[0], y: view.y + move[1] }, w, h)); }
    else if (event.key === '+' || event.key === '=') zoom(1.8);
    else if (event.key === '-') zoom(1 / 1.8);
    else if (event.key === '0' || event.key === 'Home') goRegion('world');
    else return;
    event.preventDefault();
  };
  const onLeave = event => {
    setHover(null);
    // A press that did not become a drag ends here. A drag has the pointer capture, so it does not leave.
    if (gesture.current && !gesture.current.moved) { pointers.current.delete(event.pointerId); gesture.current = null; }
  };

  const wide = w >= 700;
  // The boxes of the buttons on the map.
  const blocks = [[0, 0, wide ? 520 : 170, 60], [w - (wide ? 160 : 110), 0, w, 60]];
  const plates = shown ? smapPlates(items, chosenIds, w, h, blocks) : [];
  const singles = items.filter(item => !item.members && !chosenIds.includes(item.site.id));
  const labels = shown ? smapLabels(w < 500 && zoomed < 2 ? [] : singles, hover, w, h, items, blocks.concat(plates.map(plate => plate.box))) : [];
  const over = hover && items.find(item => item.site.id === hover);
  const copies = shown ? [-540, -180, 180].filter(x => x < shown.x + w / 2 / scale && x + 360 > shown.x - w / 2 / scale).join() : '';

  return (
    <div className="smap-map">
      <div ref={boxRef} className={`smap-canvas${hover ? ' is-over' : ''}${zoomed > 1.05 ? ' is-near' : ''}`} tabIndex={0} role="group"
        aria-label="Map. Use the arrow keys to move, plus and minus to zoom, and 0 for the world." onKeyDown={onKeyDown} onPointerDown={onDown} onPointerMove={onMove}
        onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={onLeave}
        onDoubleClick={event => { const at = place(event); if (!nearAt(at, true)) zoom(2.2, ...at); }}>
        {shown && (
          <svg width={w} height={h} role="img" aria-label="World map of the storage sites. The list below the map has the same sites.">
            <g transform={`translate(${w / 2} ${h / 2}) scale(${scale}) translate(${-shown.x} ${-shown.y})`}>
              <SmapGround land={land} parts={parts} names={coast.join()} copies={copies} cover={cover} edge={1 / scale} />
            </g>
            <path className="smap-grid" d={smapGrid(shown, w, h)} />
            {wide && zoomed < 1.6 && SMAP_SEAS.map(([name, lon, lat]) => {
              const [x, y] = smapProject({ lon, lat }, shown, w, h);
              const box = [x - 62, y - 14, x + 62, y + 8];
              const taken = items.some(item => smapHits(box, smapMarkBox(item))) || plates.concat(labels).some(name => smapHits(box, name.box));
              return !taken && x > 66 && x < w - 66 && <text key={name} className="smap-sea-name" x={x} y={y} textAnchor="middle">{name}</text>;
            })}
            {plates.map(plate => <path key={plate.id} className="smap-leader" d={`M${plate.px} ${plate.py}L${plate.x} ${plate.y}`} />)}
            {items.map(({ site, members, px, py }) => (members
              ? <SmapGroup key={site.id} members={members} x={px} y={py} hot={site.id === hover} />
              : !chosenIds.includes(site.id) && <SmapMark key={site.id} site={site} x={px} y={py} ring hot={site.id === hover} />))}
            {items.filter(item => chosenIds.includes(item.site.id)).map(({ site, px, py }) => <SmapTarget key={site.id} x={px} y={py} letter={other ? (site.id === selectedId ? 'A' : 'B') : ''} />)}
            {labels.map(label => <text key={label.id} className="smap-name" x={label.x} y={label.y} textAnchor={label.anchor}>{label.name}</text>)}
          </svg>
        )}
        {plates.map(plate => <span key={plate.id} className="smap-plate" style={{ left: plate.x, top: plate.y }}>{plate.name}</span>)}
        {over && !chosenIds.includes(hover) && <SmapTip item={over} w={w} />}
      </div>
      <div className="smap-regions" role="group" aria-label="Map region">
        {wide || !w ? SMAP_REGIONS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={region === id} onClick={() => goRegion(id)}>{id === 'world' && <SmapIcon name="globe" size={16} />}{label}</button>
        )) : (
          <label><SmapIcon name="globe" size={17} />
            <select aria-label="Map region" value={region || ''} onChange={event => goRegion(event.target.value)}>
              <option value="" disabled>Region</option>
              {SMAP_REGIONS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="smap-zoom" role="group" aria-label="Zoom">
        <button type="button" aria-label="Zoom in" onClick={() => zoom(1.8)} disabled={scale > SMAP_MAX_SCALE * 0.99}><SmapIcon name="plus" /></button>
        <button type="button" aria-label="Zoom out" onClick={() => zoom(1 / 1.8)} disabled={zoomed < 1.01}><SmapIcon name="minus" /></button>
        <button type="button" aria-label="World view" onClick={() => goRegion('world')} disabled={zoomed < 1.01}><SmapIcon name="globe" /></button>
      </div>
      {wide && zoomed < 1.05 && <p className="smap-hint">A number is a group of sites. Select it to zoom in.</p>}
    </div>
  );
};

// The rock section. The scale and the depths are data. The shapes of the layers, the rock symbols and the well are only a drawing.
// The symbols are the ones that geologists use on a log: dots for sandstone, dashes for shale, bricks for limestone.
const SMAP_BEDS = [
  [0, '#dabab0', 'shale'], [.055, '#f4d099', 'sand'], [.14, '#b77e5c', 'shale'],
  [.18, '#f4c686', 'sand'], [.29, '#db9c65', 'sand'], [.33, '#88abac', 'lime'],
  [.47, '#507c88', 'shale'], [.52, '#e4b98e', 'sand'], [.61, '#b07660', 'shale'],
  [.68, '#a5c3c0', 'lime'], [.78, '#65909c', 'shale'], [.86, '#39596b', 'base'],
];
const SmapBeds = React.memo(({ w, h }) => (
  <g>
    <defs>
      <pattern id="smap-sand" width="12" height="9" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r=".85" /><circle cx="9" cy="7" r=".7" /><circle cx="11" cy="1" r=".4" /></pattern>
      <pattern id="smap-shale" width="24" height="8" patternUnits="userSpaceOnUse"><path d="M1 2h15M10 6h13M3 6h4" /></pattern>
      <pattern id="smap-lime" width="27" height="15" patternUnits="userSpaceOnUse"><path d="M0 .5h27M0 8h27M6 .5V8M19 8v7" /></pattern>
      <pattern id="smap-base" width="20" height="18" patternUnits="userSpaceOnUse"><path d="M3 5h5M5.5 2.5v5M12 14h5M14.5 11.5v5" /></pattern>
      <linearGradient id="smap-light" x2="0" y2="1"><stop stopColor="#fff6dd" stopOpacity=".4" /><stop offset="1" stopColor="#1b3540" stopOpacity=".16" /></linearGradient>
      <clipPath id="smap-rock"><rect y={SMAP_SURFACE} width={w} height={h - SMAP_SURFACE} rx="3" /></clipPath>
    </defs>
    <g clipPath="url(#smap-rock)">
      {SMAP_BEDS.map(([part, tone, sign], k) => {
        const y = SMAP_SURFACE + part * (h - SMAP_SURFACE);
        const bend = Math.min(h / 6, 50) * Math.min(1, part * 3);
        const line = `M0 ${y}C${w * 0.29} ${y + bend} ${w * 0.52} ${y - bend * 1.45} ${w} ${y - bend * 0.06}`;
        return (
          <g key={part}>
            <path fill={tone} d={`${line}V${h}H0Z`} />
            <path className="smap-bed" fill={`url(#smap-${sign})`} d={`${line}V${h}H0Z`} />
            {k > 0 && <path d={line} fill="none" stroke="#263b40" strokeOpacity=".42" />}
            {k > 0 && <path d={line} transform="translate(0 2)" fill="none" stroke="#fff" strokeOpacity=".45" />}
          </g>
        );
      })}
      <rect y={SMAP_SURFACE} width={w} height={h - SMAP_SURFACE} fill="url(#smap-light)" />
    </g>
  </g>
));

const SmapWell = ({ site, x, h, letter }) => {
  const [y0, y1] = site.depth ? site.depth.map(depth => smapDepthY(depth, h)) : [];
  const half = letter ? 24 : 32;
  return (
    <g className={`smap-well${letter === 'B' ? ' is-second' : ''}`} style={{ transform: `translate(${x}px, 0)` }}>
      {site.depth && (
        <React.Fragment>
          <path className="smap-rig" d="M-15 35h30M-8 35l6-23h4l6 23M-6 29l10-8h-8l10 8Zm-10 6V25h6v10M10 35v-6h8v6M-4 12h8M0 11V7" />
          <path className="smap-bore is-edge" pathLength="1" d={`M0 ${SMAP_SURFACE}V${y0.toFixed(1)}`} />
          <path className="smap-bore" pathLength="1" d={`M0 ${SMAP_SURFACE}V${y0.toFixed(1)}`} />
          <g className="smap-store">
            {/* A thin rock gets some pixels more, because its white edge would cover it. */}
            {y1 > y0 && <rect x={-half} y={y0} width={half * 2} height={Math.max(5.5, y1 - y0)} rx="1.5" />}
            <circle cy={y0} r="5" />
          </g>
        </React.Fragment>
      )}
      {letter && <g className="smap-letter" transform={`translate(${site.depth ? 26 : 0} 16)`}><circle r="10.5" /><text y="4.5" textAnchor="middle">{letter}</text></g>}
    </g>
  );
};

const SMAP_AXIS = 44;
const SmapSection = ({ sites, site, other, onSelect }) => {
  const ref = useRef(null);
  const [w, full] = useSmapSize(ref);
  // many: a dot for each site with a depth. The wells move to the right, so that the dots have room.
  const [many, setMany] = useState(false);
  const [hover, setHover] = useState(null);
  const h = full - 8;
  const room = w - SMAP_AXIS;
  const [x, x2] = (other ? (many ? [0.64, 0.87] : [0.3, 0.74]) : [many ? 0.82 : 0.34]).map(part => SMAP_AXIS + room * part);
  const dots = useMemo(() => (many && w > 0 && h > 80 ? smapDots(sites, SMAP_AXIS + 12, other ? x - SMAP_AXIS - 44 : room - 146, h) : []), [sites, many, x, h]);
  const near = event => {
    const box = ref.current.getBoundingClientRect();
    return smapNearest(dots, event.clientX - box.left, event.clientY - box.top, event.pointerType === 'mouse' ? 8 : 18);
  };
  const known = [site, other].filter(item => item && item.depth);
  // The depth in numbers stands beside the storage rock. With the dots it stands below or above the rock.
  const [y0, y1] = known.length ? known[0].depth.map(depth => smapDepthY(depth, h)) : [0, 0];
  const numbers = !many ? (y0 + y1) / 2 : y1 + 40 < h ? y1 + 23 : y0 - 23;
  const words = [site, other].filter(Boolean).map(item => `${item.name}: ${item.depth ? smapDepth(item.depth) : 'our sources show no depth'}`).join('. ');
  return (
    <div className="smap-section">
      <div className="smap-row">
        <h3>Storage depth</h3>
        <button type="button" aria-pressed={many} onClick={() => { setMany(!many); setHover(null); }}><SmapIcon name="bars" size={16} />All depths</button>
      </div>
      <div ref={ref} className={`smap-rocks${hover ? ' is-over' : ''}`} onPointerMove={event => { const dot = event.pointerType === 'mouse' && near(event); setHover(dot || null); }} onPointerLeave={() => setHover(null)}
        onClick={event => { const dot = near(event.nativeEvent); if (dot) onSelect(dot.site.id); }}>
        {w > 0 && h > 80 && (
          <svg width={w} height={full} role="img" aria-label={`${words}. The rock layers are a drawing.`}>
            <g transform={`translate(${SMAP_AXIS} 0)`}><SmapBeds w={room} h={h} /></g>
            {Array.from({ length: SMAP_DEPTH_MAX / 200 + 1 }, (_, k) => (
              <path key={k} className="smap-tick" d={`M${SMAP_AXIS - (k % 5 ? 4 : 8)} ${smapDepthY(k * 200, h).toFixed(1)}H${SMAP_AXIS}`} />
            ))}
            {Array.from({ length: SMAP_DEPTH_MAX / 1000 + 1 }, (_, k) => <text key={k} className="smap-km" x={SMAP_AXIS - 12} y={smapDepthY(k * 1000, h) + 4} textAnchor="end">{k} km</text>)}
            <g className={`smap-dots${other ? ' is-quiet' : ''}`}>
              {dots.map(dot => <circle key={dot.site.id} className={`is-${dot.site.status}${dot.site.type === 'oil' ? ' is-oil' : ''}${dot.site === site ? ' is-chosen' : ''}`} cx={dot.px} cy={dot.py} r={dot.site === site ? 4.2 : 2.9} />)}
            </g>
            {!other && !many && known.length > 0 && <path className="smap-measure__line" d={`M${x + 6} ${numbers}H${w - 20}`} />}
            {site && <SmapWell key={site.id} site={site} x={x} h={h} letter={other ? 'A' : ''} />}
            {other && <SmapWell key={other.id} site={other} x={x2} h={h} letter="B" />}
          </svg>
        )}
        {!other && known.length > 0 && <strong className="smap-measure" style={{ top: numbers }}>{smapKeep(smapDepth(site.depth))}</strong>}
        {site && !known.length && <span className="smap-measure is-empty">Our sources show no depth.</span>}
        {hover && <div className="smap-tip" style={{ left: smapClamp(hover.px, 90, w - 90), top: hover.py - 9, transform: 'translate(-50%, -100%)' }}><strong>{hover.site.name}</strong>{hover.site.country}, {smapKeep(smapDepth(hover.site.depth))}</div>}
      </div>
      <p className="smap-section__note">{many && 'Each dot is a site with a published depth. '}The rock layers are a drawing.</p>
    </div>
  );
};

// The digit of CO₂ in the serif letters of the headings.
const SmapWords = ({ text }) => text.split('₂').flatMap((part, k) => (k ? [<sub key={k}>2</sub>, part] : [part]));

const SmapCard = ({ site, onZoom, onStep }) => {
  if (!site) return <p>Select a site on the map.</p>;
  return (
    <React.Fragment>
      <div className="smap-row">
        <button type="button" className="smap-country" title="Zoom in to this site" onClick={onZoom}><SmapIcon name="pin" size={16} /><span>{site.country}</span></button>
        {onStep && (
          <div className="smap-arrows">
            <button type="button" aria-label="Site before" title="Site before" onClick={() => onStep(-1)}><SmapIcon name="left" size={17} /></button>
            <button type="button" aria-label="Next site" title="Next site" onClick={() => onStep(1)}><SmapIcon name="right" size={17} /></button>
          </div>
        )}
      </div>
      <h2 className={site.name.length > 20 ? 'is-long' : site.name.length > 12 ? 'is-middle' : ''}><SmapWords text={site.name} /></h2>
      <p className="smap-state"><SmapKeyMark status={site.status} type={site.type} /><span>{smapState(site)}</span></p>
      <p>{site.note}</p>
      <dl>{smapFacts(site).filter(([label, text]) => text && label !== 'Depth').map(([label, text]) => <div key={label}><dt>{label}</dt><dd>{text}</dd></div>)}</dl>
    </React.Fragment>
  );
};

// Two sites beside each other, with the same rows. A name opens the card of that site.
const SmapPair = ({ pair, onSelect }) => {
  const rows = [['Place', ...pair.map(site => site.country)], ['Status', ...pair.map(smapState)]]
    .concat(smapFacts(pair[0]).map(([label, first], k) => [label, first, smapFacts(pair[1])[k][1]]))
    .filter(([label, first, second]) => first || second || label === 'Depth');
  return (
    <table className="smap-pair">
      <thead><tr><td />{pair.map((site, k) => <th key={site.id} scope="col"><i aria-hidden="true">{'AB'[k]}</i><button type="button" onClick={() => onSelect(site.id)}><SmapWords text={site.name} /></button></th>)}</tr></thead>
      <tbody>{rows.map(([label, ...texts]) => <tr key={label}><th scope="row">{label}</th>{texts.map((text, k) => <td key={k}>{text ? smapKeep(text) : 'Not in our sources'}</td>)}</tr>)}</tbody>
    </table>
  );
};

const SmapSource = ({ source }) => (
  <a href={source.url} target="_blank" rel="noreferrer">{source.name}{source.date ? `, ${smapDate(source.date)}` : ''}</a>
);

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

// The charts below the map look like a sea chart: a group of dots is an island with depth lines around it.
const SmapChart = ({ title, note, children }) => (
  <figure className="smap-chart">
    <figcaption><h3>{title}</h3><p>{note}</p></figcaption>
    {children}
  </figure>
);
const SmapLegend = ({ list, rings = [] }) => <p className="smap-legend" aria-hidden="true">{list.map(id => <span key={id}><i className={`is-${id}${rings.includes(id) ? ' is-ring' : ''}`} />{smapLabelOf(SMAP_STATUS, id) || smapLabelOf(SMAP_TYPES, id)}</span>)}</p>;

// Each dot is one site. A full dot is a site that started. A ring is a site that did not start.
const SmapDot = ({ site, at: [x, y], d, color }) => {
  const full = ['operating', 'ended'].includes(site.status);
  const line = d > 11 ? 2 : 1.4;
  return <circle data-site={site.id} className={`smap-dot is-${color ? site[color] : site.status}${full ? '' : ' is-ring'}`} cx={x.toFixed(1)} cy={y.toFixed(1)} r={(full ? d / 2 : (d - line) / 2).toFixed(1)} strokeWidth={full ? 0 : line} />;
};
// The depth lines: round lines of different widths below the dots join to one shape. steps: how far each one goes, in dots.
const SMAP_DEPTHS = [2.3, 1.45, 0.7];
const SmapShoal = ({ points, d, steps = SMAP_DEPTHS }) => {
  const path = points.map(([x, y]) => `M${x.toFixed(1)} ${y.toFixed(1)}h0`).join('');
  return <g className="smap-shoal">{steps.map((step, k) => <React.Fragment key={step}><path className="is-line" d={path} strokeWidth={d + 2 * step * d + 2} /><path className={`is-depth-${k}`} d={path} strokeWidth={d + 2 * step * d} /></React.Fragment>)}</g>;
};
// A row of islands with a number and a name below each one.
const SmapIslands = ({ list, d, color }) => (
  <ul className="smap-islands">
    {list.map(({ label, sites }) => {
      const half = smapPackRadius(Math.max(1, sites.length), d) + 1.5 * d;
      const points = smapPack(sites.length, d);
      return (
        <li key={label}>
          <svg aria-hidden="true" width={half * 2} height={half * 2} viewBox={`${-half} ${-half} ${half * 2} ${half * 2}`}>
            {sites.length ? <SmapShoal points={points} d={d} steps={[1.4, 0.6]} /> : <circle className="smap-empty" r={d * 0.9} />}
            {sites.map((site, k) => <SmapDot key={site.id} site={site} at={points[k]} d={d} color={color} />)}
          </svg>
          <b>{sites.length}</b><span>{label}</span>
        </li>
      );
    })}
  </ul>
);

// The sites by the year of the start. Some known sites have their name above the dots.
const SMAP_NAMED = ['sleipner', 'snohvit', 'gorgon', 'northern-lights', 'endurance'];
const SmapTimeline = ({ years, now, w }) => {
  const step = w / years.length;
  const d = Math.min(step * 0.74, 17);
  const up = d * 1.14;
  const top = Math.max(...years.map(item => item.operating.length + item.ended.length + item.construction.length));
  const reach = (step - d) / 2 + 0.35 * d;
  const base = top * up + (w < 700 ? 34 : 60 + reach);
  const x = year => (year - years[0].year + 0.5) * step;
  const place = years.flatMap(({ year, operating, ended, construction }) => [...ended, ...operating, ...construction]
    .sort((a, b) => SMAP_NAMED.includes(a.id) - SMAP_NAMED.includes(b.id)).map((site, k) => ({ site, at: [x(year), base - d * 0.8 - k * up] })));
  const line = x(now) + step / 2;
  // A name keeps away from the line of the plans and from a higher column on its right side.
  const named = ({ site, at: [px, py] }) => {
    const higher = place.some(item => item.at[0] > px && item.at[0] < px + step * 1.5 && item.at[1] < py - 1);
    const near = line > px && line - px < 60;
    return { site, px, py, end: higher || near, tx: near ? line - 7 : higher ? px + 6 : px };
  };
  return (
    <svg className="smap-years" aria-hidden="true" width={w} height={base + 32}>
      <clipPath id="smap-ground"><rect x="-60" y="-60" width={w + 120} height={base + 60} /></clipPath>
      <g clipPath="url(#smap-ground)"><SmapShoal points={place.map(item => item.at)} d={d} steps={[reach / d]} /></g>
      <path className="smap-axis" d={`M0 ${base}H${w}`} />
      <path className="smap-axis is-now" d={`M${line} ${base}V0`} />
      <text x={line + 8} y="12">Planned</text>
      {place.map(({ site, at }) => <SmapDot key={site.id} site={site} at={at} d={d} />)}
      {w >= 1000 && place.filter(({ site }) => SMAP_NAMED.includes(site.id)).map(named).map(({ site, px, py, end, tx }) => (
        <g key={site.id}><path className="smap-axis" d={`M${px} ${py - d * 0.7}V${py - d / 2 - reach - 5}`} /><text className="is-name" x={tx} y={py - d / 2 - reach - 12} textAnchor={end ? 'end' : 'middle'}>{site.name}</text></g>
      ))}
      {years.filter(({ year }) => year % 5 === 0).map(({ year }) => <text key={year} x={x(year)} y={base + 22} textAnchor="middle">{year}</text>)}
    </svg>
  );
};

// The route from a plan to a store. The islands on the line are the steps, in their order. The two islands off the line are the ways out.
const SmapRoute = ({ stages, w }) => {
  const path = stages.filter(row => !['ended', 'cancelled'].includes(row.status));
  const [ended, stopped] = ['ended', 'cancelled'].map(status => stages.find(row => row.status === status));
  const wide = w >= 900;
  const d = wide ? Math.min(11.5, w / 104) : w >= 600 ? 9.5 : 8;
  const radius = row => smapPackRadius(row.count, d);
  const items = [];
  let height;
  if (wide) {
    const gap = (w - path.reduce((sum, row) => sum + 2 * radius(row), 0) - 5 * d) / (path.length - 1);
    const middle = radius(path[0]) + 3.6 * d;
    let x = 2.5 * d;
    path.forEach((row, k) => {
      const r = radius(row);
      items.push({ row, r, x: x + r, y: middle + [0, 1.3, -0.7, 1.9, -0.9, 0.7][k] * d });
      x += 2 * r + gap;
    });
    const low = items[1].y + radius(path[1]) + radius(stopped) + 4.8 * d + 24;
    // A plan can stop at each step, so this way out starts on the line and not at one island.
    const fork = { x: (items[1].x + radius(path[1]) + items[2].x - radius(path[2])) / 2, y: (items[1].y + items[2].y) / 2 };
    items.push({ row: stopped, r: radius(stopped), x: fork.x, y: low + d, off: fork });
    items.push({ row: ended, r: radius(ended), x: items[4].x, y: low, off: items[5] });
    height = low + d + radius(stopped) + 2.6 * d;
  } else {
    let y = 2.6 * d;
    [...path, ended, stopped].forEach((row, k) => {
      const r = radius(row);
      const side = 2.5 * d + r + (w > 600 ? 90 : 0);
      if (k === path.length) y += 3.6 * d;
      items.push({ row, r, x: k % 2 ? w - side : side, y: y + r, left: k % 2 });
      y += 2 * r + 2.1 * d;
    });
    height = y + d;
  }
  const steps = items.slice(0, path.length);
  const curve = steps.map(({ x, y }, k) => {
    if (!k) return `M${x} ${y}`;
    const from = steps[k - 1];
    return wide ? `C${(from.x + x) / 2} ${from.y} ${(from.x + x) / 2} ${y} ${x} ${y}` : `C${from.x} ${(from.y + y) / 2} ${x} ${(from.y + y) / 2} ${x} ${y}`;
  }).join('');
  const dots = items.flatMap(({ row, x, y }) => smapPack(row.count, d).map(([a, b], k) => ({ site: row.sites[k], at: [x + a, y + b] })));
  return (
    <React.Fragment>
      <ol className="visually-hidden">{stages.map(row => <li key={row.label}>{row.label}: {row.count}</li>)}</ol>
      <svg className="smap-route" aria-hidden="true" width={w} height={height}>
        <SmapShoal points={dots.map(item => item.at)} d={d} />
        {items.filter(({ off }) => off).map(({ row, x, y, off }) => <path key={row.label} className="smap-way is-out" d={`M${off.x} ${off.y}L${x} ${y}`} />)}
        <path className="smap-way" d={curve} />
        {dots.map(({ site, at }) => <SmapDot key={site.id} site={site} at={at} d={d} />)}
        {items.map(({ row, r, x, y, off, left }) => {
          const beside = !wide || off;
          const tx = beside ? x + (left ? -1 : 1) * (r + 3 * d) : x;
          const ty = beside ? y : y + r + 3 * d + 22;
          return <g key={row.label} textAnchor={beside ? (left ? 'end' : 'start') : 'middle'}><text className="is-count" x={tx} y={ty}>{row.count}</text><text className="is-step" x={tx} y={ty + 23}>{row.label}</text></g>;
        })}
      </svg>
    </React.Fragment>
  );
};

// The dots of the charts show their name. A mouse click opens the site, and a finger gets a button for it.
const SmapDotArea = ({ stores, onSelect, boxRef, children }) => {
  const [tip, setTip] = useState(null);
  const show = event => {
    const dot = event.target.closest('[data-site]');
    if (!dot) { setTip(null); return; }
    const [area, at] = [boxRef.current.getBoundingClientRect(), dot.getBoundingClientRect()];
    const half = Math.min(130, area.width / 2 - 8);
    setTip({ site: stores.find(site => site.id === dot.dataset.site), x: Math.min(area.width - half - 8, Math.max(half + 8, at.left + at.width / 2 - area.left)), y: at.top - area.top - 7 });
  };
  const touch = () => window.matchMedia('(hover: none)').matches;
  const click = event => {
    const dot = event.target.closest('[data-site]');
    if (touch()) { if (!event.target.closest('.smap-dot-tip')) show(event); } else if (dot) { setTip(null); onSelect(dot.dataset.site, true); }
  };
  return (
    <section ref={boxRef} className="smap-charts" id="smap-charts" aria-labelledby="smap-charts-title" onPointerOver={event => { if (event.pointerType === 'mouse') show(event); }} onPointerLeave={event => { if (event.pointerType === 'mouse') setTip(null); }} onClick={click}>
      {children}
      {tip && (
        <div className="smap-dot-tip" style={{ left: tip.x, top: tip.y }}>
          <strong>{tip.site.name}, {tip.site.country}</strong>{smapState(tip.site)}
          {touch() && <button type="button" onClick={() => { setTip(null); onSelect(tip.site.id, true); }}>Show on the map</button>}
        </div>
      )}
    </section>
  );
};

// A chart of the United Kingdom, where the author of the site works. The colours show the rock, and the size of a circle shows the room.
const SMAP_HOME = 'United Kingdom';
const SMAP_HOME_BOX = [-7, 50, 4, 62];
const SmapHomeMap = ({ list, room, land, part, onNeedPart, onSelect }) => {
  const box = useRef(null);
  const [w] = useSmapSize(box);
  // The finer coast loads when the reader comes near to this chart.
  useEffect(() => {
    if (typeof IntersectionObserver !== 'function') { onNeedPart('europe'); return undefined; }
    const watch = new IntersectionObserver(seen => { if (seen.some(item => item.isIntersecting)) { onNeedPart('europe'); watch.disconnect(); } }, { rootMargin: '700px' });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  const names = w < 500 ? 150 : 190;
  const [north, south] = [smapY(61.95), smapY(49.7)];
  const s = Math.min((w - names) / 10.6, 660 / (south - north));
  const h = Math.round(s * (south - north));
  const left = Math.max(0, w - names - 10.6 * s) * 0.45;
  const at = site => [left + (site.lon + 7) * s, (smapY(site.lat) - north) * s];
  const size = site => Math.sqrt(site.capacityMt / 1000) * s * 0.95;
  const open = list.filter(site => !['ended', 'cancelled'].includes(site.status));
  // The names of the crowded southern North Sea stand in the open sea, from north to south. The other names stand beside their circle.
  const labels = room.map(site => ({ site, at: at(site), r: size(site) }));
  const crowd = labels.filter(({ site }) => site.lon > -1 && site.lat < 56).sort((a, b) => 2 * (b.site.lat - a.site.lat) - (b.site.lon - a.site.lon));
  const first = (smapY(57) - north) * s;
  const line = Math.min(30, ((smapY(53.6) - north) * s - first) / Math.max(1, crowd.length - 1));
  crowd.forEach((label, k) => { label.to = [left + (3.7 + 7) * s, first + k * line]; });
  labels.filter(label => !label.to).forEach(label => { label.to = label.site.lon < -1 ? [Math.max(8, label.at[0] - 80), label.at[1] + (w < 500 ? -1 : 1) * (label.r + 14)] : [label.at[0] + label.r + 5, label.at[1]]; });
  const lines = [];
  for (let lon = -20; lon < 25; lon += 2) lines.push(`M${(left + (lon + 7) * s).toFixed(1)} 0V${h}`);
  for (let lat = 50; lat < 62; lat += 2) lines.push(`M0 ${((smapY(lat) - north) * s).toFixed(1)}H${w}`);
  const coast = part ? part.path : land;
  return (
    <div ref={box} className="smap-home__map" style={{ height: h > 0 ? h : 500 }}>
      {w > 0 && (
        <React.Fragment>
          <svg aria-hidden="true" width={w} height={h}>
            <g transform={`translate(${left + 7 * s} ${-north * s}) scale(${s})`}>
              {[64, 38, 17].map((width, k) => <React.Fragment key={width}><path className="is-line" d={coast} strokeWidth={width + 2} /><path className={`is-depth-${k}`} d={coast} strokeWidth={width} /></React.Fragment>)}
            </g>
            <path className="smap-home__grid" d={lines.join('')} />
            <path className="smap-home__land" fillRule="evenodd" d={coast} transform={`translate(${left + 7 * s} ${-north * s}) scale(${s})`} />
            {crowd.map(({ site, at: [x, y], to }) => <path key={site.id} className="smap-axis" d={`M${x} ${y}L${to[0] - 26} ${to[1]}H${to[0] - 4}`} />)}
            {open.slice().sort((a, b) => (b.capacityMt || 0) - (a.capacityMt || 0)).map(site => {
              const [x, y] = at(site);
              return <circle key={site.id} data-site={site.id} className={`smap-dot is-${site.type}${site.capacityMt ? ' is-room' : ' is-ring'}`} cx={x} cy={y} r={site.capacityMt ? Math.max(5, size(site)) : 4} strokeWidth="1.6" />;
            })}
          </svg>
          {labels.map(({ site, to }) => <button key={site.id} type="button" style={{ left: to[0], top: to[1] }} onClick={() => onSelect(site.id, true)}><span>{w < 1000 ? site.name.split(': ').pop() : site.name}</span> <b>{site.capacityMt.toLocaleString('en-GB')}</b></button>)}
        </React.Fragment>
      )}
    </div>
  );
};
const SmapHome = ({ stores, w, land, part, onNeedPart, onSelect, onPlace }) => {
  const { list, rows, room, known, fields } = smapHome(stores, SMAP_HOME, 8);
  const count = status => list.filter(site => site.status === status).length;
  return (
    <section className="smap-home" aria-labelledby="smap-home-title">
      <div>
        <h2 id="smap-home-title">In the United Kingdom</h2>
        <SmapLegend list={['field', 'saline']} />
        <SmapChart title={`${count('operating') || 'No'} UK ${count('operating') === 1 ? 'site is' : 'sites are'} in operation, and ${count('construction')} are in construction`}
          note="From the public register and the news of the North Sea Transition Authority. A stopped plan can be a licence that the holder gave up.">
          <SmapIslands list={rows.map(row => ({ ...row, sites: [...row.sites].sort((a, b) => a.type.localeCompare(b.type)) }))} d={17} color="type" />
        </SmapChart>
        <div className="smap-chart">
          <h3>{fields}% of the published UK room is in old gas and oil fields</h3>
          <p>The size of a circle shows the room, with the {room.length} largest in million tonnes of CO₂. {known} open sites have an amount. Many are early estimates, and some are for two stores together. A small ring has no published amount.</p>
          <button type="button" className="smap-link" onClick={() => onPlace(SMAP_HOME_BOX)}>Show the UK on the large map</button>
        </div>
      </div>
      <SmapHomeMap list={list} room={room} land={land} part={part} onNeedPart={onNeedPart} onSelect={onSelect} />
    </section>
  );
};

// All numbers and titles come from the data file, so an update of the sites also updates the charts.
const SmapCharts = React.memo(({ stores, updated, land, part, onNeedPart, onSelect, onPlace }) => {
  const box = useRef(null);
  const sheet = useRef(null);
  const [w] = useSmapSize(sheet);
  const stages = smapStageRows(stores);
  const planned = stores.filter(site => site.status === 'planned').length;
  const permits = stages.find(row => row.label === 'Permit granted').count;
  const now = Number(updated.slice(0, 4));
  const { years, last, ahead, undated, known, unknown } = smapStartYears(stores, now);
  const late = years.reduce((sum, item) => sum + (item.year >= 2019 ? item.operating.length + item.ended.length : 0), 0);
  const stored = smapStoredRows(stores, 8);
  const countries = smapCountryRows(stores, 8);
  const lead = countries.rows[0];
  // Two charts stand side by side on a wide page.
  const half = w > 900 ? (w - 80) / 2 : w;
  const four = w > 1700;
  const wide = site => 2 * Math.sqrt(site.storedTonnes / 1e6);
  const unit = Math.min(21, Math.max(w > 900 ? 7.5 : 11, (half - 8 * 36) / stored.rows.reduce((sum, site) => sum + wide(site), 0)));
  const dot = Math.min(11, Math.max(8, ((four ? half : w) - 7 * 14) / countries.rows.reduce((sum, row) => sum + 2 * (smapPackRadius(row.sites.length, 1) + 1.5), 0)));
  return (
    <SmapDotArea stores={stores} onSelect={onSelect} boxRef={box}>
      <div ref={sheet} className="smap-charts__head">
        <h2 id="smap-charts-title">Each dot is one storage site</h2>
        <SmapLegend list={['operating', 'ended', 'construction', 'planned', 'cancelled']} rings={['construction', 'planned', 'cancelled']} />
      </div>
      {w > 0 && (
        <React.Fragment>
          <div className="smap-charts__pair">
            <SmapChart title={`${late} of ${known} sites started in 2019 or later, and ${ahead} more plan to start by ${last}`}
              note={`Sites in construction stand at their planned year. ${undated} of them have no current start year in our sources, and ${unknown} ended sites have no known year.`}>
              <ul className="visually-hidden">{years.map(({ year, operating, ended, construction }) => <li key={year}>{year}: {smapMix([...operating, ...ended, ...construction]) || 'no sites'}</li>)}</ul>
              <SmapTimeline years={years} now={now} w={half} />
            </SmapChart>
            <SmapChart title={`Five sites hold ${stored.share}% of the published stored CO₂`}
              note={`Million tonnes, for the ${stored.rows.length} largest of ${stored.known} sites with an amount. The dates of the amounts differ.`}>
              <ul className="smap-coins">{stored.rows.map(site => (
                <li key={site.id}>
                  <button type="button" data-site={site.id} onClick={() => onSelect(site.id, true)}>
                    <b className={`is-${site.status}`} style={{ width: wide(site) * unit, height: wide(site) * unit, fontSize: Math.max(14, wide(site) * unit / 6.5) }}><i>{(site.storedTonnes / 1e6).toFixed(1)}</i></b><span>{site.name}</span>
                  </button>
                </li>
              ))}</ul>
            </SmapChart>
          </div>
          <div className={four ? 'smap-charts__pair' : undefined}>
            <SmapChart title={`${permits} of ${planned} planned sites have a storage permit`}
              note="The line shows the order of the steps. Each site is at the last step that our sources show. Some stopped plans are not in public lists, so their real number is probably higher.">
              <SmapRoute stages={stages} w={four ? half : w} />
            </SmapChart>
            <SmapChart title={`${lead.country}: ${lead.sites.length} of ${countries.total} open sites and plans`}
              note="Not a ranking of progress. Countries with open permit lists have more entries, and our sources are weaker for China and Russia.">
              <SmapIslands d={dot} list={countries.rows.map(({ country, sites }) => ({ label: country, sites: ['operating', 'construction', 'planned'].flatMap(status => sites.filter(site => site.status === status)) }))} />
            </SmapChart>
          </div>
        </React.Fragment>
      )}
      <SmapHome stores={stores} w={w} land={land} part={part} onNeedPart={onNeedPart} onSelect={onSelect} onPlace={onPlace} />
      <p className="smap-charts__note">The charts do not include the projects that use CO₂ to produce more oil.</p>
    </SmapDotArea>
  );
});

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
  const [only, setOnly] = useState({});
  const [filters, setFilters] = useState(false);
  const [selectedId, setSelectedId] = useState(SMAP_FIRST);
  const [otherId, setOtherId] = useState(null);
  // The stop of the tour, or -1.
  const [stop, setStop] = useState(-1);
  // The open dialog: 'compare', 'sources', or a list of sites at one place.
  const [dialog, setDialog] = useState(null);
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
    // Without the land, the picture and the marks still show.
    read(SMAP_LAND).then(topology => setLand(smapLandPath(topology))).catch(error => console.error(error));
  }, []);
  // A part of the finer coast loads when the user zooms in there.
  const needPart = useCallback(name => {
    if (asked.current.has(name)) return;
    asked.current.add(name);
    read(`./assets/land-${name}.json?v=3`).then(file => setParts(before => ({ ...before, [name]: smapDetail(file) }))).catch(error => {
      // The next move of the map asks again.
      asked.current.delete(name);
      console.error(error);
    });
  }, []);

  const all = data ? data.sites : [];
  const tour = data ? data.tour : [];
  const sites = useMemo(() => smapShown(all, off, only), [data, off, only]);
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
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || document.querySelector('dialog[open]')) return;
      const field = topRef.current.querySelector('.smap-tools .smap-search input');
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
  const showGroupsOf = list => {
    setOnly({});
    setOff(previous => {
      const next = new Set(previous);
      list.filter(Boolean).forEach(site => { next.delete(site.status); next.delete(site.type); });
      return next;
    });
  };
  // On a phone the text is below the map, so the page goes back to the map.
  const showMap = () => {
    const node = window.innerWidth <= 960 ? topRef.current.querySelector('.smap-stage') : topRef.current;
    node.scrollIntoView({ behavior: smapReduced() ? 'auto' : 'smooth', block: 'start' });
  };
  const open = (id, jump) => {
    setSelectedId(id);
    setOtherId(null);
    setDialog(null);
    setGoTo(jump ? { id } : null);
  };
  // jump: the site comes from the search, from the list or from the card, so the map goes to it.
  const select = (id, jump) => {
    if (jump) { showGroupsOf([all.find(site => site.id === id)]); showMap(); }
    setStop(-1);
    open(id, jump);
  };
  // The charts stay the same while the map changes, so they get a function that does not change.
  const selectRef = useRef(select);
  selectRef.current = select;
  const openFromChart = useCallback((id, jump) => selectRef.current(id, jump), []);
  const showPlace = useCallback(box => {
    setStop(-1);
    setOtherId(null);
    setGoTo({ box });
    topRef.current.querySelector('.smap-stage').scrollIntoView({ behavior: smapReduced() ? 'auto' : 'smooth', block: window.innerWidth <= 960 ? 'start' : 'end' });
  }, []);
  const compare = id => { setDialog(null); setStop(-1); setOtherId(id); setGoTo(null); showMap(); };
  const goToStop = index => {
    const [id] = tour[index];
    showGroupsOf([all.find(site => site.id === id)]);
    showMap();
    open(id, true);
    setStop(index);
  };
  // The arrows of the card go through the sites on the map in the order of the list: by country, then by name.
  const goBeside = step => {
    const list = [...stores, ...oil].filter(site => sites.includes(site));
    open(list[(list.findIndex(site => site.id === selectedId) + step + list.length) % list.length].id);
  };
  const copyLink = () => {
    const link = window.location.href;
    const ask = () => window.prompt('Copy this link', link);
    if (navigator.clipboard) navigator.clipboard.writeText(link).then(() => setCopied(true), ask); else ask();
  };

  // The oil group is off at the start, so the first line does not count its countries. Not each place in the list is a country (Faroe Islands).
  const count = new Set(stores.map(site => site.country)).size;
  const touring = stop >= 0;
  return (
    <div className="smap" ref={topRef}>
      <section aria-labelledby="smap-title">
        <div className="smap-tools">
          <div className="smap-heading">
            <h1 id="smap-title"><SmapWords text="CO₂ storage atlas" /></h1>
            <p>{failed ? 'The site data did not load. Load the page again.' : data ? `${stores.length} sites, pilots and plans in ${count} countries and areas. Updated ${smapDate(data.updated)}.` : 'The site data loads.'}</p>
          </div>
          <SmapSearch sites={all} onPick={id => select(id, true)} />
          <button type="button" className="smap-filter" aria-expanded={filters} onClick={() => setFilters(!filters)}><SmapIcon name="filters" />Filters</button>
          {tour.length > 0 && (
            <button type="button" className="smap-tour" onClick={() => (touring ? setStop(-1) : goToStop(0))}><SmapIcon name={touring ? 'close' : 'tour'} />{touring ? 'End tour' : 'Guided tour'}</button>
          )}
          {filters && (
            <SmapFilters all={all} shown={sites.length} off={off} only={only} onToggle={toggle} onOnly={id => setOnly({ ...only, [id]: !only[id] })}
              onReset={() => { setOff(new Set(SMAP_HIDDEN)); setOnly({}); }} onClose={() => setFilters(false)} />
          )}
        </div>
        <div className="smap-stage">
          <SmapMap sites={sites} all={all} land={land} parts={parts} onNeedPart={needPart} selected={selected} other={other} goTo={goTo} onSelect={id => select(id)} onPlace={setDialog} />
          <div className="smap-key" role="group" aria-label="Status">
            {SMAP_STATUS.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={!off.has(id)} onClick={() => toggle(id)}><SmapKeyMark status={id} /><span>{label}</span>{data && <small>{smapCount(all, off, 'status', id)}</small>}</button>
            ))}
            <button type="button" className="smap-key__oil" aria-pressed={!off.has('oil')} onClick={() => toggle('oil')}><SmapKeyMark type="oil" /><span>Oil production</span>{data && <small>{smapCount(all, off, 'type', 'oil')}</small>}</button>
            <a href="#smap-charts"><SmapIcon name="bars" size={17} />Charts and notes</a>
          </div>
          <aside className="smap-detail" aria-label={other ? 'Comparison of two sites' : 'Selected site'}>
            <div className="smap-summary" aria-live="polite">
              {touring && (
                <div className="smap-stop">
                  <div className="smap-row">
                    <span>Stop {stop + 1} of {tour.length}</span>
                    <button type="button" aria-label="Stop before" disabled={!stop} onClick={() => goToStop(stop - 1)}><SmapIcon name="left" size={15} /></button>
                    <button type="button" onClick={() => (stop + 1 < tour.length ? goToStop(stop + 1) : setStop(-1))}>{stop + 1 < tour.length ? 'Next stop' : 'Finish'}<SmapIcon name="right" size={15} /></button>
                  </div>
                  <p>{tour[stop][1]}</p>
                </div>
              )}
              {data && (other ? <SmapPair pair={[selected, other]} onSelect={id => select(id)} />
                : <SmapCard site={selected} onZoom={() => { showMap(); setGoTo({ id: selectedId }); }} onStep={!touring && sites.length > 1 ? goBeside : null} />)}
              {selected && (
                <div className="smap-actions">
                  {other ? <button type="button" onClick={() => setOtherId(null)}><SmapIcon name="close" size={16} />End comparison</button>
                    : <button type="button" onClick={() => setDialog('compare')}><SmapIcon name="compare" size={16} />Compare</button>}
                  <button type="button" onClick={copyLink}><SmapIcon name="link" size={16} />{copied ? 'Link copied' : 'Copy link'}</button>
                  <button type="button" onClick={() => setDialog('sources')}><SmapIcon name="source" size={15} />Sources</button>
                </div>
              )}
            </div>
            <SmapSection sites={sites} site={selected} other={other} onSelect={id => select(id)} />
          </aside>
        </div>
      </section>
      {stores.length > 0 && <SmapCharts stores={stores} updated={data.updated} land={land} part={parts.europe} onNeedPart={needPart} onSelect={openFromChart} onPlace={showPlace} />}
      <section className="smap-notes" id="smap-about" aria-label="About the data">
        <h2>About the map</h2>
        <div className="smap-notes__text">
          <p>
            The map shows places where CO₂ was, is or will be put into deep rock to stay there. The rock section shows the depth of each site, where the depth is published. Its rock layers are a drawing, not the geology of one place.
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
        </div>
        {data && <SmapList title={`All ${stores.length} storage sites and plans, with their sources`} sites={stores} onSelect={select} />}
        {oil.length > 0 && <SmapList title={`All ${oil.length} oil production projects and plans, with their sources`} sites={oil} onSelect={select} />}
        {data && data.credits && <SmapCredits credits={data.credits} />}
        <p className="smap-file"><a href={SMAP_DATA} download>Download the data (JSON)</a></p>
      </section>
      {dialog === 'compare' && selected && (
        <SmapDialog title={`Compare ${selected.name} with`} onClose={() => setDialog(null)}><SmapPick search sites={sites.filter(site => site !== selected)} onPick={compare} /></SmapDialog>
      )}
      {dialog === 'sources' && selected && (
        <SmapDialog title="Sources" onClose={() => setDialog(null)}>
          {[selected, other].filter(Boolean).map(site => (
            <div key={site.id} className="smap-sources">
              <h3>{site.name}</h3>
              <dl>{smapSources(site).map(({ labels, source }) => <div key={source.url}><dt>{labels.join(', ')}</dt><dd><SmapSource source={source} /></dd></div>)}</dl>
              <p>Checked {smapDate(site.checked)}.{site.place === 'area' && ' The position is approximate.'}</p>
            </div>
          ))}
        </SmapDialog>
      )}
      {Array.isArray(dialog) && (
        <SmapDialog title={`${dialog.length} sites at this place`} onClose={() => setDialog(null)}><SmapPick sites={dialog} onPick={id => select(id)} /></SmapDialog>
      )}
    </div>
  );
};
