// land-europe.js — makes assets/land-europe.json, the finer coast of Europe for storage-map.html.
//   node tools/land-europe.js path/to/land-50m.json
// The input is land-50m.json of the npm package world-atlas 2.0.2 (Natural Earth 1:50m, public domain).
// The output has one flat list for each ring: x and y in 1/100 degree, with a difference from the point before.
const fs = require('fs');
const path = require('path');

const BOX = [-26, 34, 46, 72]; // west, south, east, north

const decode = topology => {
  const { scale, translate } = topology.transform;
  const arcs = topology.arcs.map(arc => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => { x += dx; y += dy; return [x * scale[0] + translate[0], y * scale[1] + translate[1]]; });
  });
  const rings = [];
  const addRing = indexes => rings.push(indexes.flatMap((index, k) => {
    const points = index < 0 ? arcs[~index].slice().reverse() : arcs[index];
    return k ? points.slice(1) : points;
  }));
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

const clip = ring => {
  // Follow the short way across the date line before clipping. Otherwise
  // two Eurasian edges run through Iceland and fill a strip of the Atlantic.
  let shift = 0;
  let out = ring.map(([lon, lat], i) => {
    if (i) {
      const delta = lon - ring[i - 1][0];
      if (delta < -180) shift += 360;
      if (delta > 180) shift -= 360;
    }
    return [lon + shift, lat];
  });
  // Keep the copy of the polygon nearest the Greenwich meridian.
  const xs = out.map(point => point[0]);
  const offset = 360 * Math.round((Math.min(...xs) + Math.max(...xs)) / 720);
  if (offset) out = out.map(([x, y]) => [x - offset, y]);
  [[0, BOX[0], true], [0, BOX[2], false], [1, BOX[1], true], [1, BOX[3], false]].forEach(([axis, limit, above]) => { if (out.length) out = cut(out, axis, limit, above); });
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

const rings = decode(JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))).map(clip).filter(ring => ring.length > 3 && area(ring) > 0.004).map(pack).filter(ring => ring.length > 6);
const file = path.resolve(__dirname, '../assets/land-europe.json');
fs.writeFileSync(file, JSON.stringify({ source: 'Natural Earth 1:50m land, public domain', box: BOX, rings }) + '\n');
console.log(`${rings.length} rings, ${rings.reduce((sum, ring) => sum + ring.length / 2, 0)} points, ${(fs.statSync(file).size / 1024).toFixed(1)} KB`);
