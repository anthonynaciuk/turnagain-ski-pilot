// Offline areas: the terrain, trees, trails and names of one square, plus the app itself, kept on this phone.
import { BASE_Z, lonToX, latToY, xToLon, yToLat, tileUrl } from './terrain.js';
import { MAP_BOUNDS, cellsIn, plainAt } from './regions.js';

const KEY = 'offline-v1', SHELL = 'shell-v1', MAPS = 'maps-v1', Z = 11; // an area is 3 x 3 tiles of zoom 11, so that slope shading has whole tiles
/** Every file the app needs to start. tests/offline.test.mjs checks this list against the folders. */
export const APP = ['./', 'css/app.css', 'data/ground/overview.json', 'data/sample-avalanche.json', 'data/parks-bc.json',
  ...['maplibre-contour.mjs', 'maplibre-gl-worker.mjs', 'maplibre-gl.css', 'maplibre-gl.mjs'].map((f) => `vendor/${f}`),
  ...['avalanche', 'dem-fixes', 'diy', 'diy-feeds', 'diy-rules', 'dom', 'intro', 'landcover', 'main', 'offline', 'plan', 'predict', 'regions', 'route', 'route-worker', 'safety', 'saved', 'share', 'sheets', 'store', 'style', 'terrain', 'weather'].map((f) => `js/${f}.js`)];

const tileAt = ([lon, lat], z) => [Math.floor(lonToX(lon, z) / 256), Math.floor(latToY(lat, z) / 256)];
const edges = ([x, y], n, z) => [xToLon(x * 256, z), yToLat((y + n) * 256, z), xToLon((x + n) * 256, z), yToLat(y * 256, z)];
/** The square to save around a point: {tile, box: [west, south, east, north]}. */
export function areaAround(at) {
  const [x, y] = tileAt(at, Z), tile = [x - 1, y - 1];
  return { tile, box: edges(tile, 3, Z) };
}
/** Addresses of everything one area needs. One extra ring of tiles at zoom 12 and 13 finishes contours and slopes at the edge. */
export function filesFor({ tile: [X, Y], box: [w, s, e, n] }) {
  const out = [], add = (z, x0, y0, x1, y1) => { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push(tileUrl(z, x, y)); };
  const [[W, S], [E, N]] = MAP_BOUNDS;
  if (!plainAt((w + e) / 2, (s + n) / 2)) for (const z of [6, 7]) add(z, ...tileAt([W, N], z), ...tileAt([E, S], z)); // the whole map, zoomed out
  for (let z = 8; z <= BASE_Z; z++) {
    const k = 2 ** (z - Z), ring = z > Z ? 1 : 0;
    add(z, Math.floor(X * k) - ring, Math.floor(Y * k) - ring, Math.ceil((X + 3) * k) - 1 + ring, Math.ceil((Y + 3) * k) - 1 + ring);
  }
  for (const c of cellsIn([w - 0.1, s - 0.05, e + 0.1, n + 0.05])) out.push(`data/ground/${c.join('-')}.json`, `data/trees/${c.join('-')}.webp`);
  return out.map((u) => new URL(u, new URL('../', import.meta.url)).href);
}

export const list = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? []; } catch { return []; } };
const keepList = (all) => localStorage.setItem(KEY, JSON.stringify(all));
export const covers = ([lon, lat]) => list().some(({ done, box: [w, s, e, n] }) => done && lon > w && lon < e && lat > s && lat < n);
export const possible = () => 'serviceWorker' in navigator && 'caches' in globalThis && isSecureContext;

/** Fetches all of the app first, then swaps it in, so that the saved copy is never half old and half new. */
async function saveApp() {
  const got = await Promise.all(APP.map(async (f) => {
    const url = new URL(f, new URL('../', import.meta.url)).href, r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`${f} answered ${r.status}`);
    return [url, new Response(await r.blob(), { headers: { 'content-type': r.headers.get('content-type') ?? '' } })];
  }));
  const c = await caches.open(SHELL);
  await Promise.all(got.map(([u, r]) => c.put(u, r)));
}
const install = () => navigator.serviceWorker.register(new URL('../sw.js', import.meta.url), { updateViaCache: 'none' });

let busy = false;
export const saving = () => busy;
/** Saves or finishes one area. `tell(share)` reports progress. Throws when it could not finish; what came in is kept for the next try. */
export async function save(area, tell = () => {}) {
  if (busy) throw new Error('Already saving');
  busy = true;
  try {
    await install();
    await navigator.storage?.persist?.().catch(() => false); // asks the phone not to clear it when space runs low
    const id = area.tile.join('-'), record = { ...area, id, at: Date.now(), bytes: 0, done: false };
    keepList([...list().filter((a) => a.id !== id), record]);
    await saveApp();
    const files = [...new Set(filesFor(area))], cache = await caches.open(MAPS); let n = 0, next = 0, bytes = 0, failed = null;
    const one = async (url) => {
      const have = await cache.match(url);
      if (have) return (await have.blob()).size;
      for (let go = 0; ; go++) try {
        const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
        if (!r.ok) throw new Error(`${url} answered ${r.status}`);
        const b = await r.blob();
        await cache.put(url, new Response(b, { headers: { 'content-type': b.type } }));
        return b.size;
      } catch (e) { if (go === 2 || e.name === 'QuotaExceededError') throw e; await new Promise((ok) => setTimeout(ok, 800 * (go + 1))); }
    };
    await Promise.all(Array.from({ length: 8 }, async () => { while (next < files.length && !failed) { const url = files[next++]; try { const size = await one(url); bytes += size; tell(++n / files.length); } catch (e) { failed ??= e; } } }));
    if (failed) throw failed;
    if (!list().some((a) => a.id === id)) { await prune(); return null; } // removed meanwhile
    const whole = { ...record, bytes, done: true };
    keepList([...list().filter((a) => a.id !== id), whole]);
    return whole;
  } finally { busy = false; }
}
/** Clears what no saved area needs. With none left, the app goes back to working only online. */
async function prune() {
  const all = list();
  if (!all.length) {
    await Promise.all([caches.delete(MAPS), caches.delete(SHELL)]);
    await (await navigator.serviceWorker.getRegistration(new URL('../', import.meta.url).href))?.unregister();
    return;
  }
  const need = new Set(all.flatMap(filesFor)), c = await caches.open(MAPS);
  for (const r of await c.keys()) if (!need.has(r.url)) await c.delete(r);
}
export async function remove(id) { keepList(list().filter((a) => a.id !== id)); if (!busy) await prune(); }

/** On an opening with signal, brings the saved copy of the app up to date. */
export async function refresh() {
  if (!possible() || !list().length || busy || !navigator.onLine) return;
  await install();
  await saveApp();
}
