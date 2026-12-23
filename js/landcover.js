// What lies on the ground: tree cover, trails, roads and creeks, cut out for the router.
import { lonToX, latToY, xToLon, yToLat, BASE_Z } from './terrain.js';
import { TRAIL, ROAD } from './route.js';

// data/canopy.png: one pixel per zoom-13 elevation pixel, brightness = share under trees 3 m or taller.
export const CANOPY = { x: 177675, y: 597541, w: 3495, h: 4416 };
const CODE = { trail: TRAIL, road: ROAD, highway: ROAD };

let image;
const canopyImage = () => (image ??= fetch('data/canopy.png').then((r) => {
  if (!r.ok) throw new Error('Tree cover missing');
  return r.blob();
}).then((b) => createImageBitmap(b, { colorSpaceConversion: 'none' })).catch((e) => { image = null; throw e; }));

/** Tree cover 0..255 for a window of global zoom-13 pixels. */
export async function treesFor(x0, y0, w, h) {
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(await canopyImage(), CANOPY.x - x0, CANOPY.y - y0);
  const px = ctx.getImageData(0, 0, w, h).data, out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = px[i * 4];
  return out;
}

/** Half-size dark green tint for the map, from the same data the router uses. */
export async function forestLayer() {
  const c = document.createElement('canvas');
  c.width = CANOPY.w >> 1; c.height = CANOPY.h >> 1;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(await canopyImage(), 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height), d = img.data;
  for (let i = 0; i < d.length; i += 4) { d[i + 3] = d[i] * 0.42; d[i] = 38; d[i + 1] = 84; d[i + 2] = 56; }
  ctx.putImageData(img, 0, 0);
  const { x, y, w, h } = CANOPY, W = xToLon(x, BASE_Z), E = xToLon(x + w, BASE_Z), N = yToLat(y, BASE_Z), S = yToLat(y + h, BASE_Z);
  return { canvas: c, coordinates: [[W, N], [E, N], [E, S], [W, S]] };
}

/** Lines near a window, in that window's pixels. `pick` maps a feature to a code, 0 to skip. */
export function linesFor(geojson, x0, y0, w, h, pick) {
  const out = [];
  for (const f of geojson.features) {
    const code = pick(f.properties), g = f.geometry;
    if (!code || !g.type.endsWith('LineString')) continue;
    for (const line of g.type === 'LineString' ? [g.coordinates] : g.coordinates) {
      const pts = line.map(([lon, lat]) => [lonToX(lon, BASE_Z) - x0, latToY(lat, BASE_Z) - y0]);
      if (pts.some((p) => p[0] > 0 && p[1] > 0 && p[0] < w && p[1] < h)) out.push({ code, pts });
    }
  }
  return out;
}
export const wayCode = (p) => CODE[p.kind] ?? 0;
export const creekCode = (p) => +(p.kind === 'stream' || p.kind === 'river');
