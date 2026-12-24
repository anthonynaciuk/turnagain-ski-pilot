// DIY areas: a personal danger estimate within 4 miles of six weather stations that no avalanche center covers.
// Off until switched on, on this phone only. Station readings come from the NRCS snow survey, the model from Open-Meteo.
import { contains } from './avalanche.js';
import { latToY, yToLat } from './terrain.js';
import { cached } from './store.js';
import { DAY, HOUR, WARMUP, estimate } from './diy-rules.js';

export const MILES = 4;
/** `ridge` (feet) is about the 85th percentile of ground height in the circle. `wind`: does the station measure it? */
export const DIY = [
  { id: 'diy-moraine', name: 'Moraine', station: '1035:AK:SNTL', at: [-148.99917, 61.37727], feet: 2010, ridge: 4700, wind: true },
  { id: 'diy-snowbird', name: 'Snowbird Glacier', station: '1334:AK:SNTLT', at: [-149.21818, 61.8531], feet: 4990, ridge: 5000, wind: true },
  { id: 'diy-esther', name: 'Esther Island', station: '1071:AK:SNTL', at: [-148.0857, 60.798], feet: 50, ridge: 1200, wind: true },
  { id: 'diy-cooper', name: 'Cooper Lake', station: '959:AK:SNTL', at: [-149.6936, 60.39027], feet: 1150, ridge: 3200, wind: false },
  { id: 'diy-exit', name: 'Exit Glacier', station: '1092:AK:SNTL', at: [-149.6228, 60.18957], feet: 360, ridge: 3500, wind: true },
  { id: 'diy-nuka', name: 'Nuka Glacier', station: '1037:AK:SNTL', at: [-150.71163, 59.69804], feet: 1230, ridge: 3800, wind: true }
].map((a) => { const [x, y] = a.at; return { ...a, diy: true, link: `https://wcc.sc.egov.usda.gov/nwcc/site?sitenum=${a.station.split(':')[0]}`, view: [[x - 0.13, y - 0.055], [x + 0.13, y + 0.055]], bounds: [x - 0.12, y - 0.06, x + 0.12, y + 0.06] }; });

const KEY = 'diy-v1';
let on = (() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } })();
export const isOn = () => on;
export function turn(v) { on = v; try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* this visit only */ } }

const miles = ([x, y], lon, lat) => Math.hypot((x - lon) * Math.cos((y * Math.PI) / 180), y - lat) * 69.05;
/** The DIY area a point is in (the nearest station within reach), or undefined. Always undefined when switched off. */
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

const finite = (x) => (typeof x === 'number' && isFinite(x) ? x : null);
/** One area's estimate from the two raw answers. With only one source it rates from that one and says so in `partial`;
 *  with neither there is no rating. `trouble` says why a source could not be loaded. */
export function build(area, stations, model, now = Date.now(), trouble = {}) {
  const row = Array.isArray(stations) && stations.find((s) => s.stationTriplet === area.station), m = Array.isArray(model) ? model[DIY.indexOf(area)]?.hourly : null, hasModel = !!(m?.time?.length && m.temperature_2m);
  // station clocks run on Alaska standard time all year
  const get = (code) => new Map(((row && row.data) || []).filter((d) => d.stationElement?.elementCode === code).flatMap((d) => d.values.map((v) => [Date.parse(`${v.date.replace(' ', 'T')}:00-09:00`), finite(v.value)])));
  const hour = Math.floor(now / HOUR) * HOUR, times = hasModel ? m.time.map((t) => t * 1000) : Array.from({ length: (WARMUP + 1) * 24 }, (_, i) => hour - ((WARMUP + 1) * 24 - 1 - i) * HOUR);
  const raw = Object.fromEntries(['SNWD', 'WTEQ', 'PREC', 'TOBS', 'WSPDV', 'WSPDX'].map((c) => { const v = get(c); return [c, times.map((t) => v.get(t) ?? null)]; }));
  const last = raw.SNWD.findLastIndex((v, i) => v !== null && times[i] <= now + HOUR), fresh = raw.SNWD.slice(Math.max(0, last - 23), last + 1).filter((v) => v !== null).length;
  const noStation = !row ? `The weather station could not be read${trouble.station ? ` (${trouble.station})` : ''}.` : last < 0 ? 'The station has sent no snow readings this week.' : now - times[last] > 6 * HOUR || fresh < 12 ? 'The station’s snow readings are too old or have gaps.' : '';
  const noModel = hasModel ? '' : `The weather model could not be read${trouble.model ? ` (${trouble.model})` : ''}.`;
  const none = (why) => ({ area, why, at: () => null });
  if (noStation && noModel) return none(`${noStation} ${noModel}`);
  const seen = noStation ? -1 : last, lapse = (0.0117 * (area.ridge - area.feet)) / 3.28084, col = (k) => times.map((_, i) => finite(m?.[k]?.[i])), use = (a) => (noStation ? a.map(() => null) : a);
  const cold = col('temperature_2m'), rain = col('precipitation'), fall = col('snowfall'), ten = col('wind_speed_10m'), high = col('wind_speed_850hPa');
  let hours = estimate({ times, seen,
    station: { depth: use(raw.SNWD), water: [use(raw.WTEQ), use(raw.PREC)], wind: use(raw.WSPDX), temp: use(raw.TOBS.map((t) => (t === null ? null : t - lapse))) },
    model: { temp: cold, snow: times.map((_, i) => Math.max(fall[i] ?? 0, cold[i] !== null && cold[i] <= 33 ? (rain[i] ?? 0) * 10 : 0)), wind: times.map((_, i) => (high[i] === null ? ten[i] : Math.max(high[i], ten[i] ?? 0))) } });
  if (noModel) {
    if (!area.wind) return none(`${noModel} This station has no wind sensor, so it cannot give a rating alone.`);
    for (const h of hours) h.snow.model = null;
    hours = hours.filter((h) => h.t <= times[last] + 6 * HOUR);
    // sheltered sensors read low: a station alone is not enough to call it Low
    if (hours.length && hours.at(-1).level === 1) return none(`${noModel} The station alone reads low, which is not enough for a rating.`);
  }
  if (!hours.length) return none(noModel || 'The weather model has gaps.');
  const newest = (k) => raw[k].slice(0, seen + 1).findLast((v) => v !== null) ?? null, end = hours.at(-1).t + HOUR;
  return { area, hours, partial: noStation ? `${noStation} This rating is from the weather model alone.` : noModel ? `${noModel} This rating is from the station alone, for now only.` : '',
    read: noStation ? null : times[seen], now: noStation ? null : { depth: newest('SNWD'), temp: newest('TOBS'), wind: newest('WSPDV'), gust: newest('WSPDX') },
    gust: (t) => { const i = times.findLastIndex((x) => x <= t), g = col('wind_gusts_10m').slice(Math.max(0, i - 23), i + 1).filter((x) => x !== null); return i < 0 || !g.length ? null : Math.max(...g); },
    at: (t) => (t < times[0] || t > end ? null : hours.findLast((h) => h.t <= t) ?? null) };
}

const reason = (e) => (e?.status === 429 ? 'the free service’s limit is used up for now' : e?.status ? `it answered ${e.status}` : e?.name === 'TimeoutError' ? 'it took too long' : 'no connection');
let job = null, made = 0, failed = 0;
/** Every area's estimate, by id. Reads both feeds again after half an hour, after a minute if one failed, or on `again`. */
export function loadDiy(again = false) {
  if (!job || again || Date.now() - made > (failed ? 65e3 : 18e5)) {
    made = Date.now();
    job = Promise.allSettled([cached('diy-nrcs', stationUrl(made), 30, 360), cached('diy-model', modelUrl(), 60, 360)]).then(([s, m]) => {
      for (const r of [s, m]) if (r.reason) console.warn('DIY areas:', r.reason);
      failed = s.reason || m.reason ? failed + 1 : 0;
      return new Map(DIY.map((a) => [a.id, build(a, s.value, m.value, Date.now(), { station: s.reason && reason(s.reason), model: m.reason && reason(m.reason) })]));
    });
  }
  return job;
}
export const troubled = () => failed;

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
