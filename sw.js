// Runs only on phones that saved an offline area (js/offline.js installs it). It hands out the app's own files and the
// saved terrain when there is no signal. Forecast feeds never pass through here: the app keeps and dates those itself.
const SHELL = 'shell-v1', MAPS = 'maps-v1', WAIT = 6000;
const fromCache = new Set(); // pages that opened from the saved copy: the rest of the app then comes from it too
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const soon = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('slow')), ms))]);
const find = async (name, url) => (await caches.has(name)) ? (await caches.open(name)).match(url, { ignoreSearch: true }) : undefined;

/** The newest files whenever they can be had, the saved ones otherwise. */
async function app(e, url) {
  const page = e.request.mode === 'navigate', copy = await find(SHELL, page ? new URL('./', self.registration.scope).href : url.href);
  if (!copy) return fetch(e.request);
  if (!page && fromCache.has(e.clientId)) return copy;
  try {
    const r = await soon(fetch(e.request), WAIT);
    if (r.ok || r.status === 304 || r.type === 'opaqueredirect') return r;
  } catch { /* no signal, or too slow */ }
  if (page) fromCache.add(e.resultingClientId);
  return copy;
}

/** z, x, y of a terrain tile, from the public set or from the corrected tiles in this app. */
const tileOf = ({ pathname: p }) => (/\/terrarium\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(p) ?? /\/data\/dem\/(\d+)-(\d+)-(\d+)\.webp$/.exec(p))?.slice(1).map(Number);
const PUBLIC = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';
async function map(request, url) {
  const copy = await find(MAPS, url.href);
  if (copy) return copy;
  const [z, x, y] = tileOf(url) ?? [];
  try { return await (z === 14 ? soon(fetch(request), WAIT) : fetch(request)); } catch (err) {
    if (z !== 14) throw err;
    const [a, b] = [x >> 1, y >> 1], up = (await find(MAPS, new URL(`data/dem/13-${a}-${b}.webp`, self.registration.scope).href)) ?? (await find(MAPS, `${PUBLIC}13/${a}/${b}.png`));
    if (!up) throw err;
    return closer(up, x & 1, y & 1);
  }
}
/** Zoom 14 is not saved, to keep areas small. One quarter of the zoom 13 tile, with the heights blended between its pixels. */
async function closer(up, right, low) {
  const N = 256, bmp = await createImageBitmap(await up.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), c = new OffscreenCanvas(N, N), ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, N, N).data, out = ctx.createImageData(N, N), at = (i, j) => { const k = (j * N + i) * 4; return d[k] * 256 + d[k + 1] + d[k + 2] / 256; };
  const spot = (i, half) => { const v = Math.max(0, Math.min(N - 1, half * 128 + (i + 0.5) / 2 - 0.5)), a = Math.min(N - 2, Math.floor(v)); return [a, v - a]; };
  for (let j = 0, k = 0; j < N; j++) { const [y, t] = spot(j, low); for (let i = 0; i < N; i++, k += 4) {
    const [x, s] = spot(i, right), h = (at(x, y) * (1 - s) + at(x + 1, y) * s) * (1 - t) + (at(x, y + 1) * (1 - s) + at(x + 1, y + 1) * s) * t;
    out.data[k] = h >> 8; out.data[k + 1] = h & 255; out.data[k + 2] = (h % 1) * 256; out.data[k + 3] = 255;
  } }
  ctx.putImageData(out, 0, 0);
  return new Response(await c.convertToBlob({ type: 'image/png' }), { headers: { 'content-type': 'image/png' } });
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url), scope = self.registration.scope;
  if (url.href.startsWith(PUBLIC) || (url.href.startsWith(scope) && /\/data\/(dem|trees|ground)\/\d/.test(url.pathname))) e.respondWith(map(e.request, url));
  else if (url.href.startsWith(scope)) e.respondWith(app(e, url));
});
