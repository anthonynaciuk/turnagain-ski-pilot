// Cloud cover from Open-Meteo: 6 days, hourly, on a coarse grid drawn as a soft veil.
import { lonToX, latToY, yToLat } from './terrain.js';

export const TZ = 'America/Anchorage';
const W = -149.65, E = -148.75, S = 60.5, N = 61.05, COLS = 5, ROWS = 5;
export const CLOUD_CORNERS = [[W, N], [E, N], [E, S], [W, S]];
const y0 = latToY(N, 0), y1 = latToY(S, 0);
// Rows are evenly spaced in Mercator so the picture lines up with the map.
const POINTS = [];
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
  POINTS.push([W + ((E - W) * c) / (COLS - 1), yToLat(y0 + ((y1 - y0) * r) / (ROWS - 1), 0)]);
}

export function cloudUrl() {
  const q = new URLSearchParams({
    latitude: POINTS.map((p) => p[1].toFixed(3)).join(','),
    longitude: POINTS.map((p) => p[0].toFixed(3)).join(','),
    hourly: 'cloud_cover', forecast_days: '6', timezone: TZ, timeformat: 'unixtime'
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

/** Turns the API's one-object-per-point answer into {times:[ms], values:[hour][point]}. */
export function parseClouds(json) {
  const list = Array.isArray(json) ? json : [json];
  if (list.length !== POINTS.length) throw new Error('Unexpected number of weather points');
  const times = list[0].hourly.time.map((t) => t * 1000);
  if (times.length < 24) throw new Error('Weather answer too short');
  const values = times.map((_, h) => list.map((p) => p.hourly.cloud_cover[h] ?? null));
  let n = times.length;
  while (n && values[n - 1].some((v) => v === null)) n--; // the last hours of day 6 can be missing
  if (!n) throw new Error('No cloud values');
  return { times: times.slice(0, n), values: values.slice(0, n) };
}

/** Start of today in Alaska, in ms. */
function alaskaMidnight(now) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    .formatToParts(now).map((x) => [x.type, +x.value]));
  return Math.floor(now / 1000) * 1000 - (p.hour * 3600 + p.minute * 60 + p.second) * 1000;
}

/** Invented clouds in the API's own shape, so the fallback exercises the same parser. */
export function sampleClouds(now = Date.now()) {
  const t0 = alaskaMidnight(now) / 1000;
  return POINTS.map((_, i) => {
    const c = i % COLS, r = Math.floor(i / COLS);
    const time = [], cloud_cover = [];
    for (let h = 0; h < 144; h++) {
      time.push(t0 + h * 3600);
      const v = 50 + 45 * Math.sin(h / 13 - c * 0.7 + r * 0.3) + 18 * Math.sin(h / 4.1 + r * 1.3 + c);
      cloud_cover.push(Math.round(Math.max(0, Math.min(100, v))));
    }
    return { hourly: { time, cloud_cover } };
  });
}

// Each point counts as a call against the free limit, so reuse an answer for an hour.
const KEEP = 'clouds-v1';
function saved() {
  try {
    const c = JSON.parse(localStorage.getItem(KEEP));
    if (Date.now() - c.at < 36e5) return parseClouds(c.json);
  } catch { /* nothing usable saved */ }
  return null;
}

export async function loadClouds() {
  const old = saved();
  if (old) return { ...old, sample: false };
  try {
    const res = await fetch(cloudUrl(), { signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw new Error(`Open-Meteo answered ${res.status}`);
    const json = await res.json(), clouds = parseClouds(json);
    try { localStorage.setItem(KEEP, JSON.stringify({ at: Date.now(), json })); } catch { /* storage off or full */ }
    return { ...clouds, sample: false };
  } catch (e) {
    console.warn('Clouds: using sample data.', e);
    return { ...parseClouds(sampleClouds()), sample: true };
  }
}

/** Smooth interpolation of one hour's grid at u,v in 0..1. */
function interpolate(v, u, w) {
  const x = Math.max(0, Math.min(1, u)) * (COLS - 1), y = Math.max(0, Math.min(1, w)) * (ROWS - 1);
  const c = Math.min(COLS - 2, Math.floor(x)), r = Math.min(ROWS - 2, Math.floor(y));
  const s = (t) => t * t * (3 - 2 * t), a = s(x - c), b = s(y - r), i = r * COLS + c;
  return (v[i] * (1 - a) + v[i + 1] * a) * (1 - b) + (v[i + COLS] * (1 - a) + v[i + COLS + 1] * a) * b;
}
export const cloudAt = (values, lon, lat) =>
  interpolate(values, (lon - W) / (E - W), (latToY(lat, 0) - y0) / (y1 - y0));

export function drawClouds(canvas, values) {
  const ctx = canvas.getContext('2d'), { width: w, height: h } = canvas;
  const img = ctx.createImageData(w, h);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const c = interpolate(values, x / (w - 1), y / (h - 1)) / 100;
    img.data[i] = 214; img.data[i + 1] = 222; img.data[i + 2] = 230;
    img.data[i + 3] = 255 * 0.28 * c;
  }
  ctx.putImageData(img, 0, 0);
}
