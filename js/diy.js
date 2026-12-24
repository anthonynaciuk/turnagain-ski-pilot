// DIY areas: a personal danger estimate within 15 miles of six weather stations that no avalanche center covers.
// Off until switched on, on this phone only. Station readings come from the NRCS snow survey, the model from Open-Meteo.
import { contains } from './avalanche.js';
import { latToY, yToLat } from './terrain.js';
import { DAY, HOUR, WARMUP, estimate } from './diy-rules.js';

export const MILES = 15;
/** `ridge` (feet) is about the 85th percentile of ground height in the circle. `wind`: does the station measure it? */
export const DIY = [
  { id: 'diy-moraine', name: 'Moraine', station: '1035:AK:SNTL', at: [-148.99917, 61.37727], feet: 2010, ridge: 4800, wind: true },
  { id: 'diy-snowbird', name: 'Snowbird Glacier', station: '1334:AK:SNTLT', at: [-149.21818, 61.8531], feet: 4990, ridge: 4900, wind: true },
  { id: 'diy-esther', name: 'Esther Island', station: '1071:AK:SNTL', at: [-148.0857, 60.798], feet: 50, ridge: 2000, wind: true },
  { id: 'diy-cooper', name: 'Cooper Lake', station: '959:AK:SNTL', at: [-149.6936, 60.39027], feet: 1150, ridge: 3600, wind: false },
  { id: 'diy-exit', name: 'Exit Glacier', station: '1092:AK:SNTL', at: [-149.6228, 60.18957], feet: 360, ridge: 4000, wind: true },
  { id: 'diy-nuka', name: 'Nuka Glacier', station: '1037:AK:SNTL', at: [-150.71163, 59.69804], feet: 1230, ridge: 4000, wind: true }
].map((a) => { const [x, y] = a.at; return { ...a, diy: true, link: `https://wcc.sc.egov.usda.gov/nwcc/site?sitenum=${a.station.split(':')[0]}`, view: [[x - 0.13, y - 0.055], [x + 0.13, y + 0.055]], bounds: [x - 0.12, y - 0.06, x + 0.12, y + 0.06] }; });

const KEY = 'diy-v1';
let on = (() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } })();
export const isOn = () => on;
export function turn(v) { on = v; try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* this visit only */ } }

const miles = ([x, y], lon, lat) => Math.hypot((x - lon) * Math.cos((y * Math.PI) / 180), y - lat) * 69.05;
/** The DIY area a point is in (the nearest station within 15 miles), or undefined. Always undefined when switched off. */
export const diyAt = (lon, lat) => (on ? DIY.filter((a) => miles(a.at, lon, lat) <= MILES).sort((a, b) => miles(a.at, lon, lat) - miles(b.at, lon, lat))[0] : undefined);
const GRAY = '#8A97A4', PALE = '#dfe6ec';
/** Rings and station dots. `colorOf(id)` gives {color, line}; without it everything is gray. */
export const circles = (colorOf = () => ({ color: GRAY, line: PALE })) => ({ type: 'FeatureCollection', features: DIY.flatMap((a) => {
  const [x, y] = a.at, r = MILES / 69.05, ring = Array.from({ length: 73 }, (_, i) => { const t = (i * Math.PI) / 36; return [x + (r * Math.sin(t)) / Math.cos((y * Math.PI) / 180), y + r * Math.cos(t)]; });
  return [{ type: 'Feature', properties: { ring: 1, id: a.id, ...colorOf(a.id) }, geometry: { type: 'LineString', coordinates: ring } }, { type: 'Feature', properties: { id: a.id, ...colorOf(a.id), label: `${a.name} station\n${a.feet.toLocaleString()}′` }, geometry: { type: 'Point', coordinates: a.at } }];
}) });

const ymd = (t) => new Date(t).toISOString().slice(0, 10);
export const stationUrl = (now) => `https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data?${new URLSearchParams({ stationTriplets: DIY.map((a) => a.station).join(','),
  elements: 'SNWD,WTEQ,PREC,TOBS,WSPDV,WSPDX', duration: 'HOURLY', beginDate: ymd(now - (WARMUP + 2) * DAY), endDate: ymd(now + DAY) })}`;
export const modelUrl = () => `https://api.open-meteo.com/v1/forecast?${new URLSearchParams({ latitude: DIY.map((a) => a.at[1].toFixed(3)).join(','), longitude: DIY.map((a) => a.at[0].toFixed(3)).join(','),
  elevation: DIY.map((a) => Math.round(a.ridge / 3.28084)).join(','), hourly: 'temperature_2m,precipitation,snowfall,wind_speed_10m,wind_gusts_10m,wind_speed_850hPa', past_days: String(WARMUP + 1), forecast_days: '6',
  timezone: 'America/Anchorage', timeformat: 'unixtime', temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', precipitation_unit: 'inch' })}`;

async function cached(key, url, minutes) {
  try { const c = JSON.parse(localStorage.getItem(key)); if (Date.now() - c.at < minutes * 6e4) return c.json; } catch { /* nothing usable saved */ }
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  const json = await res.json();
  try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), json })); } catch { /* storage off or full */ }
  return json;
}

const finite = (x) => (typeof x === 'number' && isFinite(x) ? x : null);
/** One area's estimate from the two raw answers. Without fresh snow readings or a model there is no rating at all. */
export function build(area, stations, model, now = Date.now()) {
  const row = Array.isArray(stations) && stations.find((s) => s.stationTriplet === area.station), m = Array.isArray(model) ? model[DIY.indexOf(area)]?.hourly : null;
  const none = (why) => ({ area, why, at: () => null });
  if (!row) return none('The weather station could not be read.');
  if (!m?.time?.length || !m.wind_speed_850hPa) return none('The weather model could not be read.');
  // station clocks run on Alaska standard time all year
  const get = (code) => new Map((row.data ?? []).filter((d) => d.stationElement?.elementCode === code).flatMap((d) => d.values.map((v) => [Date.parse(`${v.date.replace(' ', 'T')}:00-09:00`), finite(v.value)])));
  const times = m.time.map((t) => t * 1000), raw = Object.fromEntries(['SNWD', 'WTEQ', 'PREC', 'TOBS', 'WSPDV', 'WSPDX'].map((c) => { const v = get(c); return [c, times.map((t) => v.get(t) ?? null)]; }));
  const seen = raw.SNWD.findLastIndex((v, i) => v !== null && times[i] <= now + HOUR), fresh = raw.SNWD.slice(Math.max(0, seen - 23), seen + 1).filter((v) => v !== null).length;
  if (seen < 0 || now - times[seen] > 6 * HOUR || fresh < 12) return none(seen < 0 ? 'The station has sent no snow readings this week.' : 'The station’s snow readings are too old or have gaps.');
  const lapse = (0.0117 * (area.ridge - area.feet)) / 3.28084, col = (k) => times.map((_, i) => finite(m[k]?.[i])), cold = col('temperature_2m'), rain = col('precipitation'), fall = col('snowfall'), ten = col('wind_speed_10m'), high = col('wind_speed_850hPa');
  const hours = estimate({ times, seen,
    station: { depth: raw.SNWD, water: [raw.WTEQ, raw.PREC], wind: raw.WSPDX, temp: raw.TOBS.map((t) => (t === null ? null : t - lapse)) },
    model: { temp: cold, snow: times.map((_, i) => Math.max(fall[i] ?? 0, cold[i] !== null && cold[i] <= 33 ? (rain[i] ?? 0) * 10 : 0)), wind: times.map((_, i) => (high[i] === null ? ten[i] : Math.max(high[i], ten[i] ?? 0))) } });
  if (!hours.length) return none('The weather model has gaps.');
  const last = (k) => raw[k].slice(0, seen + 1).findLast((v) => v !== null) ?? null;
  return { area, hours, read: times[seen], now: { depth: last('SNWD'), temp: last('TOBS'), wind: last('WSPDV'), gust: last('WSPDX') }, gust: (t) => { const i = times.findLastIndex((x) => x <= t); return i < 0 ? null : Math.max(...col('wind_gusts_10m').slice(Math.max(0, i - 23), i + 1).map((x) => x ?? 0)); },
    at: (t) => (t < times[0] || t > times.at(-1) + HOUR ? null : hours.findLast((h) => h.t <= t) ?? null) };
}

let job = null, made = 0;
/** Every area's estimate, by id. Reads both feeds again after half an hour. */
export function loadDiy() {
  if (!job || Date.now() - made > 18e5) {
    made = Date.now();
    job = Promise.allSettled([cached('diy-nrcs', stationUrl(made), 30), cached('diy-model', modelUrl(), 60)]).then(([s, m]) => {
      for (const r of [s, m]) if (r.reason) console.warn('DIY areas:', r.reason);
      if (s.reason || m.reason) made = 0; // try again next time
      return new Map(DIY.map((a) => [a.id, build(a, s.value, m.value)]));
    });
  }
  return job;
}

// The light fill is a small picture: each pixel belongs to its nearest station, and official zones are left out.
const PX = 640, R = (MILES + 0.5) / 69.05, xs = DIY.map((a) => a.at[0]), ys = DIY.map((a) => a.at[1]);
const box = [Math.min(...xs) - R * 2.1, Math.min(...ys) - R, Math.max(...xs) + R * 2.1, Math.max(...ys) + R], top = latToY(box[3], 0), low = latToY(box[1], 0);
export const fillCorners = [[box[0], box[3]], [box[2], box[3]], [box[2], box[1]], [box[0], box[1]]];
export const fillCanvas = typeof document === 'undefined' ? null : Object.assign(document.createElement('canvas'), { width: PX, height: PX });
/** Which station each pixel belongs to: its place in the list plus one, 0 for none. */
export function owners(zones, n = PX) {
  const out = new Uint8Array(n * n);
  for (let y = 0, i = 0; y < n; y++) {
    const lat = yToLat(top + ((y + 0.5) / n) * (low - top), 0);
    for (let x = 0; x < n; x++, i++) {
      const lon = box[0] + ((x + 0.5) / n) * (box[2] - box[0]), a = diyAt(lon, lat);
      if (a && !zones.some((z) => contains(z.geometry, [lon, lat]))) out[i] = DIY.indexOf(a) + 1;
    }
  }
  return out;
}
export function drawFill(own, colorOf) {
  const ctx = fillCanvas.getContext('2d'), img = ctx.createImageData(PX, PX), c = DIY.map((a) => [1, 3, 5].map((k) => parseInt(colorOf(a.id).color.slice(k, k + 2), 16)));
  for (let i = 0; i < own.length; i++) if (own[i]) img.data.set([...c[own[i] - 1], 255], i * 4);
  ctx.putImageData(img, 0, 0);
}
