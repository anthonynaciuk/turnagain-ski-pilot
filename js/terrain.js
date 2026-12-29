// Elevation tiles -> heights -> slope angle -> slope-shading tiles. All in the browser.
// Source: AWS Terrain Tiles, "terrarium" encoding. Slope is always computed from
// zoom 13 (about 9 m per pixel at Turnagain). Lower zooms take the MAXIMUM of the
// z13 pixels they cover, so zooming out never hides a steep slope by averaging it.

import { FIXED } from './dem-fixes.js';
import { BC } from './regions.js';

export const TILE = 256;
export const BASE_Z = 13;
export const TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
/** The AWS set has false cliffs in places, mostly north of Hatcher Pass. Those tiles come from this site instead. */
const inBC = (z, x, y) => { const k = 2 ** (z - 10); return z >= 8 && z <= BASE_Z && x >= Math.floor(BC.x0 * k) && x < (BC.x1 + 1) * k && y >= Math.floor(BC.y0 * k) && y < (BC.y1 + 1) * k; };
/** The Revelstoke region has a full set of its own. Just outside it the public tiles take over. */
export const tileUrl = (z, x, y) => (FIXED.has(`${z}/${x}/${y}`) || inBC(z, x, y) ? new URL(`../data/dem/${z}-${x}-${y}.webp`, import.meta.url).href
  : TILE_URL.replace('{z}', z).replace('{x}', x).replace('{y}', y));
const EARTH = 40075016.686;

export const SLOPE_CLASSES = [
  { min: 27, color: [242, 230, 0], label: '27' },
  { min: 30, color: [255, 192, 0], label: '30' },
  { min: 32, color: [255, 122, 0], label: '32' },
  { min: 35, color: [232, 37, 27], label: '35' },
  { min: 40, color: [181, 23, 158], label: '40' },
  { min: 45, color: [123, 44, 240], label: '45' },
  { min: 50, color: [61, 61, 245], label: '50+' }
];

export const lonToX = (lon, z) => ((lon + 180) / 360) * 2 ** z * TILE;
export const latToY = (lat, z) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z * TILE;
};
export const xToLon = (x, z) => (x / (2 ** z * TILE)) * 360 - 180;
export const yToLat = (y, z) =>
  (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / (2 ** z * TILE)))) * 180) / Math.PI;
/** Ground metres per pixel at a global pixel row. */
export const metresPerPixel = (y, z) =>
  (EARTH * Math.cos((yToLat(y, z) * Math.PI) / 180)) / (2 ** z * TILE);

export function decodeTerrarium(rgba, out = new Float32Array(rgba.length / 4)) {
  for (let i = 0, j = 0; j < out.length; i += 4, j++) {
    out[j] = rgba[i] * 256 + rgba[i + 1] + rgba[i + 2] / 256 - 32768;
  }
  return out;
}

/** Horn's method. `h` is (w+2)x(hgt+2) with a one-pixel border; returns degrees, w x hgt. */
export function slopeFromHeights(h, w, hgt, cellAtRow) {
  const W = w + 2;
  const out = new Float32Array(w * hgt);
  for (let r = 0; r < hgt; r++) {
    const k = 1 / (8 * cellAtRow(r));
    for (let c = 0; c < w; c++) {
      const i = (r + 1) * W + c + 1;
      const dx = h[i - W + 1] + 2 * h[i + 1] + h[i + W + 1] - h[i - W - 1] - 2 * h[i - 1] - h[i + W - 1];
      const dy = h[i + W - 1] + 2 * h[i + W] + h[i + W + 1] - h[i - W - 1] - 2 * h[i - W] - h[i - W + 1];
      out[r * w + c] = (Math.atan(Math.hypot(dx * k, dy * k)) * 180) / Math.PI;
    }
  }
  return out;
}

export function colorizeSlope(slope, rgba = new Uint8ClampedArray(slope.length * 4)) {
  for (let i = 0; i < slope.length; i++) {
    for (let k = SLOPE_CLASSES.length - 1; k >= 0; k--) {
      if (slope[i] >= SLOPE_CLASSES[k].min) {
        const c = SLOPE_CLASSES[k].color;
        rgba[i * 4] = c[0]; rgba[i * 4 + 1] = c[1]; rgba[i * 4 + 2] = c[2]; rgba[i * 4 + 3] = 255;
        break;
      }
    }
  }
  return rgba;
}

/** 2x2 max-pool of four child slope tiles (order: NW, NE, SW, SE). */
export function poolChildren(kids) {
  const out = new Float32Array(TILE * TILE), H = TILE / 2;
  kids.forEach((s, k) => {
    const ox = (k & 1) * H, oy = (k >> 1) * H;
    for (let r = 0; r < H; r++) for (let c = 0; c < H; c++) {
      const i = r * 2 * TILE + c * 2;
      out[(r + oy) * TILE + c + ox] = Math.max(s[i], s[i + 1], s[i + TILE], s[i + TILE + 1]);
    }
  });
  return out;
}

// ---- browser-only below: fetching, caching, drawing ----

/** Promise cache that forgets failures and drops the least recently used entry. */
function lru(limit, make) {
  const m = new Map();
  return (key, ...args) => {
    let p = m.get(key);
    if (p) m.delete(key);
    else {
      p = make(...args);
      p.catch(() => m.delete(key));
    }
    m.set(key, p);
    if (m.size > limit) m.delete(m.keys().next().value);
    return p;
  };
}

const heightCache = lru(200, async (x, y) => {
  const res = await fetch(tileUrl(BASE_Z, x, y));
  if (!res.ok) throw new Error(`Elevation tile ${res.status}`);
  const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const ctx = new OffscreenCanvas(TILE, TILE).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const out = decodeTerrarium(ctx.getImageData(0, 0, TILE, TILE).data);
  for (let i = 0; i < out.length; i++) if (out[i] < 0) out[i] = 0; // some tiles hold the seafloor: it is no slope to ski
  return out;
});
const heights = (x, y) => heightCache(`${x}/${y}`, x, y);

/** Heights for a rectangle of global z13 pixels. With `gaps`, ground that cannot be loaded reads as sea level, which the
 *  router never crosses: for a line inside a saved area, whose search reaches past its edge. */
export async function heightWindow(x0, y0, w, h, gaps) {
  const out = new Float32Array(w * h);
  const jobs = [];
  for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y0 + h - 1) / TILE); ty++) {
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + w - 1) / TILE); tx++) {
      jobs.push(heights(tx, ty).then((t) => {
        const L = Math.max(x0, tx * TILE), Rr = Math.min(x0 + w, (tx + 1) * TILE);
        const T = Math.max(y0, ty * TILE), B = Math.min(y0 + h, (ty + 1) * TILE);
        for (let y = T; y < B; y++) {
          const s = (y - ty * TILE) * TILE - tx * TILE;
          out.set(t.subarray(s + L, s + Rr), (y - y0) * w + L - x0);
        }
      }).catch((e) => { if (!gaps) throw e; gaps.n = (gaps.n ?? 0) + 1; }));
    }
  }
  await Promise.all(jobs);
  return out;
}

const slopeCache = lru(60, async (z, x, y) => {
  if (z < BASE_Z) {
    return poolChildren(await Promise.all([0, 1, 2, 3].map((k) => slopeTile(z + 1, x * 2 + (k & 1), y * 2 + (k >> 1)))));
  }
  const h = await heightWindow(x * TILE - 1, y * TILE - 1, TILE + 2, TILE + 2);
  return slopeFromHeights(h, TILE, TILE, (r) => metresPerPixel(y * TILE + r + 0.5, BASE_Z));
});
const slopeTile = (z, x, y) => slopeCache(`${z}/${x}/${y}`, z, x, y);

/** Script for the relief and contour worker: the library's own, with corrected tiles swapped in as it fetches. */
export function fixedWorker(original) {
  const swap = Object.fromEntries([...FIXED].map((k) => [TILE_URL.replace('{z}/{x}/{y}', k), tileUrl(...k.split('/'))]));
  return URL.createObjectURL(new Blob([`const swap=${JSON.stringify(swap)},BC=${JSON.stringify(BC)},BASE_Z=${BASE_Z},inBC=${inBC},own=(u)=>{const m=/terrarium\\/(\\d+)\\/(\\d+)\\/(\\d+)\\.png$/.exec(u)?.slice(1).map(Number);return m&&inBC(...m)?${JSON.stringify(new URL('../data/dem/', import.meta.url).href)}+m.join('-')+'.webp':u;},get=self.fetch;self.fetch=(u,o)=>get(swap[u]??own(u),o);importScripts(${JSON.stringify(original)});`], { type: 'text/javascript' }));
}

/** MapLibre protocol handler for slope://z/x/y */
export async function slopeProtocol({ url }) {
  const [z, x, y] = url.split('://')[1].split('/').map(Number);
  const rgba = colorizeSlope(await slopeTile(z, x, y));
  return { data: await createImageBitmap(new ImageData(rgba, TILE, TILE)) };
}
