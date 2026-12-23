// What lies on the ground: tree cover, trails, roads and creeks, cut out for the router.
import { lonToX, latToY, xToLon, yToLat, BASE_Z } from './terrain.js';
import { TRAIL, ROAD } from './route.js';
import { contains } from './avalanche.js';

// data/<area>/canopy.png: one pixel per zoom-13 elevation pixel, brightness = share under trees 3 m or taller.
const CODE = { trail: TRAIL, road: ROAD, highway: ROAD };

const images = new Map();
function canopyImage({ id }) {
  if (!images.has(id)) images.set(id, fetch(`data/${id}/canopy.png`).then((r) => {
    if (!r.ok) throw new Error('Tree cover missing');
    return r.blob();
  }).then((b) => createImageBitmap(b, { colorSpaceConversion: 'none' })).catch((e) => { images.delete(id); throw e; }));
  return images.get(id);
}

/** Tree cover 0..255 for a window of global zoom-13 pixels. Zero outside the detailed areas. */
export async function treesFor(regions, x0, y0, w, h) {
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  for (const r of regions) ctx.drawImage(await canopyImage(r), r.canopy.x - x0, r.canopy.y - y0);
  const px = ctx.getImageData(0, 0, w, h).data, out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = px[i * 4];
  return out;
}

/** Half-size dark green tint for the map, from the same data the router uses. */
export async function forestLayer(region) {
  const { x, y, w, h } = region.canopy;
  const c = document.createElement('canvas');
  c.width = w >> 1; c.height = h >> 1;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(await canopyImage(region), 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height), d = img.data;
  for (let i = 0; i < d.length; i += 4) { d[i + 3] = d[i] * 0.42; d[i] = 38; d[i + 1] = 84; d[i + 2] = 56; }
  ctx.putImageData(img, 0, 0);
  const W = xToLon(x, BASE_Z), E = xToLon(x + w, BASE_Z), N = yToLat(y, BASE_Z), S = yToLat(y + h, BASE_Z);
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

/** Is a point on a mapped glacier? */
export const onGlacier = (geojson, lon, lat) => geojson.features.some((f) => f.properties.kind === 'glacier' && contains(f.geometry, [lon, lat]));
