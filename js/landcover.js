// What lies on the ground: tree cover, trails, roads and creeks, cut out for the router.
import { lonToX, latToY, xToLon, yToLat, BASE_Z } from './terrain.js';
import { TRAIL, ROAD } from './route.js';
import { contains } from './avalanche.js';

const CODE = { trail: TRAIL, road: ROAD, highway: ROAD };
const SIZE = 2048; // zoom-13 elevation pixels along one side of a cell

/** Keeps the `limit` most recently used answers and forgets failures. */
function keep(limit, make) {
  const m = new Map();
  return ([x, y]) => {
    const k = `${x}-${y}`, p = m.get(k) ?? make(k).catch((e) => { m.delete(k); throw e; });
    m.delete(k); m.set(k, p);
    if (m.size > limit) m.delete(m.keys().next().value);
    return p;
  };
}
const get = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url} ${r.status}`); return r; };
/** Trails, roads, water, ice and names in one cell: {roads, water, places}, each a list of features. */
export const groundOf = keep(24, async (k) => (await get(`data/ground/${k}.json`)).json());
/** Highways, coast, big lakes and glaciers of the whole test area, for when you are zoomed out. */
export const overview = async () => (await get('data/ground/overview.json')).json();
/** Tree cover in one cell: one pixel per zoom-13 elevation pixel, brightness = share under trees 3 m or taller. */
const treeImage = keep(9, async (k) => createImageBitmap(await (await get(`data/trees/${k}.webp`)).blob(), { colorSpaceConversion: 'none' }));

/** Tree cover 0..255 for a window of global zoom-13 pixels. Zero outside the test area. */
export async function treesFor(cells, x0, y0, w, h, gaps) {
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  for (const c of cells) try { ctx.drawImage(await treeImage(c), c[0] * SIZE - x0, c[1] * SIZE - y0); } catch (e) { if (!gaps) throw e; gaps.n = (gaps.n ?? 0) + 1; }
  const px = ctx.getImageData(0, 0, w, h).data, out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = px[i * 4];
  return out;
}

/** Half-size dark green tint for the map, from the same data the router uses. */
export async function forestLayer(cell) {
  const c = document.createElement('canvas'), [x, y] = cell, n = SIZE / 2;
  c.width = c.height = n;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(await treeImage(cell), 0, 0, n, n);
  const img = ctx.getImageData(0, 0, n, n), d = img.data;
  for (let i = 0; i < d.length; i += 4) { d[i + 3] = d[i] * 0.42; d[i] = 38; d[i + 1] = 84; d[i + 2] = 56; }
  ctx.putImageData(img, 0, 0);
  const W = xToLon(x * SIZE, BASE_Z), E = xToLon((x + 1) * SIZE, BASE_Z), N = yToLat(y * SIZE, BASE_Z), S = yToLat((y + 1) * SIZE, BASE_Z);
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
