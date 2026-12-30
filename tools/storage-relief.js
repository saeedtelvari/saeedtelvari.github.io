// Optional basemap rebuild. Site updates do not use this tool.
// Gray Earth with shaded relief and ocean bottom, v3.2.0, checked 2026-12-29.
// https://www.naturalearthdata.com/downloads/50m-raster-data/50m-gray-earth/
// node tools/storage-relief.js path/to/GRAY_50M_SR_OB.tif (requires sharp)
// The source GeoTIFF spans 360 x 180 degrees in geographic coordinates.
// Sample at cell centres and invert the map's Miller projection for each row.
const path = require('node:path');
const sharp = require('sharp');

const stops = [
  [0, [4, 26, 49]], [78, [7, 36, 57]], [86, [12, 49, 72]],
  [95, [18, 66, 86]], [120, [40, 99, 114]], [138, [66, 129, 138]],
  [153, [112, 162, 157]], [161, [150, 181, 166]], [171, [175, 197, 176]],
  [181, [218, 218, 188]], [195, [236, 222, 188]], [219, [250, 241, 218]],
  [255, [255, 255, 246]],
];
const colors = Array.from({ length: 256 }, (_, value) => {
  const i = stops.findIndex(([n]) => n >= value) || 1;
  const [a, from] = stops[i - 1];
  const [b, to] = stops[i];
  return from.map((c, j) => Math.round(c + (to[j] - c) * (value - a) / (b - a)));
});

async function project(file) {
  const width = 2160;
  const height = Math.round(width * 240 / 360);
  const grey = await sharp(file).resize(width, width / 2).greyscale().raw().toBuffer();
  const surface = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    const m = (.5 - (y + .5) / height) * 240 * Math.PI / 180;
    const lat = 2.5 * (Math.atan(Math.exp(m / 1.25)) - Math.PI / 4) * 180 / Math.PI;
    const sy = (90 - lat) * width / 360 - .5;
    const row = Math.floor(sy);
    for (let x = 0; x < width; x++) {
      const i = row * width + x;
      const value = grey[i] + (sy - row) * (grey[i + width] - grey[i]);
      surface.set(colors[Math.round(value)], (y * width + x) * 3);
    }
  }
  const data = sharp(surface, { raw: { width, height, channels: 3 } });
  for (const [name, size] of [['storage-relief', 1650], ['storage-relief-small', 960]]) {
    const target = path.resolve(__dirname, '../assets', name + '.webp');
    await data.clone().resize(size).webp({ quality: 66, effort: 6 }).toFile(target);
  }
}

project(process.argv[2]).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
