// land-parts.js — makes assets/land-<part>.json, the finer coast for storage-map.html. The page loads a part when the user zooms in there.
//   node tools/land-parts.js path/to/land-50m.json
// The input is land-50m.json of the npm package world-atlas 2.0.2 (Natural Earth 1:50m, public domain).
// The output has one flat list for each ring: x and y in 1/100 degree, with a difference from the point before.
// lakes has pairs of ring numbers: a ring that is inside a land, and that land.
const fs = require('fs');
const path = require('path');

// The parts are the same as SMAP_PARTS in StorageMapPage.jsx.
const page = fs.readFileSync(path.resolve(__dirname, '../StorageMapPage.jsx'), 'utf8');
const PARTS = new Function(`${page.match(/const SMAP_PARTS = \[[\s\S]*?\n\];/)[0]}\nreturn SMAP_PARTS;`)();

const decode = topology => {
  const { scale, translate } = topology.transform;
  const arcs = topology.arcs.map(arc => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => { x += dx; y += dy; return [x * scale[0] + translate[0], y * scale[1] + translate[1]]; });
  });
  const rings = [];
  // A ring that crosses the date line runs on without a jump. A jump gives false lines across the map.
  const unwrap = ring => {
    let turn = 0;
    return ring.map(([lon, lat], k) => {
      const jump = k ? lon - ring[k - 1][0] : 0;
      if (Math.abs(jump) > 180) turn -= Math.sign(jump) * 360;
      return [lon + turn, lat];
    });
  };
  const addRing = indexes => rings.push(unwrap(indexes.flatMap((index, k) => {
    const points = index < 0 ? arcs[~index].slice().reverse() : arcs[index];
    return k ? points.slice(1) : points;
  })));
  const visit = geometry => {
    if (geometry.type === 'GeometryCollection') geometry.geometries.forEach(visit);
    else if (geometry.type === 'Polygon') geometry.arcs.forEach(addRing);
    else if (geometry.type === 'MultiPolygon') geometry.arcs.forEach(polygon => polygon.forEach(addRing));
  };
  Object.values(topology.objects).forEach(visit);
  return rings;
};

// Cut a ring at one side of the box (Sutherland-Hodgman).
const cut = (ring, axis, limit, keepAbove) => {
  const inside = point => (keepAbove ? point[axis] >= limit : point[axis] <= limit);
  const out = [];
  ring.forEach((point, k) => {
    const before = ring[(k + ring.length - 1) % ring.length];
    if (inside(point) !== inside(before)) {
      const t = (limit - before[axis]) / (point[axis] - before[axis]);
      const cross = [before[0] + (point[0] - before[0]) * t, before[1] + (point[1] - before[1]) * t];
      cross[axis] = limit;
      out.push(cross);
    }
    if (inside(point)) out.push(point);
  });
  return out;
};

const clip = (ring, [west, south, east, north]) => {
  let out = ring;
  [[0, west, true], [0, east, false], [1, south, true], [1, north, false]].forEach(([axis, limit, above]) => { if (out.length) out = cut(out, axis, limit, above); });
  return out;
};

const area = ring => Math.abs(ring.reduce((sum, [x, y], k) => {
  const [u, v] = ring[(k + 1) % ring.length];
  return sum + x * v - u * y;
}, 0) / 2);

const pack = ring => {
  const out = [];
  let px = 0;
  let py = 0;
  ring.forEach(([lon, lat], k) => {
    const x = Math.round(lon * 100);
    const y = Math.round(lat * 100);
    // Points closer than 0.03 degree do not show on the map.
    if (k && Math.abs(x - px) < 3 && Math.abs(y - py) < 3) return;
    out.push(x - px, y - py);
    px = x;
    py = y;
  });
  return out;
};

const unpack = ring => {
  const out = [];
  for (let k = 0, x = 0, y = 0; k < ring.length; k += 2) out.push([(x += ring[k]), (y += ring[k + 1])]);
  return out;
};
const isIn = ([x, y], ring) => ring.reduce((inside, [u, v], k) => {
  const [a, b] = ring[(k || ring.length) - 1];
  return (v > y) !== (b > y) && x < u + (y - v) * (a - u) / (b - v) ? !inside : inside;
}, false);
// Most points must be inside, because a lake can touch the side of the part. The largest land comes first, so an island in a lake is in the same path.
const findLakes = rings => {
  const lists = rings.map(unpack);
  const order = lists.map((_, k) => k).sort((a, b) => area(lists[b]) - area(lists[a]));
  const lands = [];
  const lakes = [];
  order.forEach(k => {
    const land = lands.find(other => lists[k].filter(point => isIn(point, lists[other])).length * 2 > lists[k].length);
    if (land === undefined) lands.push(k); else lakes.push([k, land]);
  });
  return lakes;
};

const world = decode(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')));
PARTS.forEach(([name, box]) => {
  const rings = world
    // A ring can start on the other side of the date line, so each ring is also tried one turn to the left and to the right.
    .flatMap(ring => [-360, 0, 360].map(turn => clip(ring.map(([lon, lat]) => [lon + turn, lat]), box)))
    .filter(ring => ring.length > 3 && area(ring) > 0.004).map(pack).filter(ring => ring.length > 6);
  const file = path.resolve(__dirname, `../assets/land-${name}.json`);
  fs.writeFileSync(file, JSON.stringify({ source: 'Natural Earth 1:50m land, public domain', box, lakes: findLakes(rings), rings }) + '\n');
  console.log(`${name}: ${rings.length} rings, ${rings.reduce((sum, ring) => sum + ring.length / 2, 0)} points, ${(fs.statSync(file).size / 1024).toFixed(1)} KB`);
});
