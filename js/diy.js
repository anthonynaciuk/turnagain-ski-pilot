// DIY areas: a personal danger estimate in nine 3-mile circles around weather stations, on ground no avalanche center covers.
// On for everyone until switched off, which stays with that phone. Station readings come from the NRCS snow survey,
// USGS and the National Weather Service, the model from Open-Meteo.
import { contains } from './avalanche.js';
import { latToY, yToLat } from './terrain.js';
import { cached } from './store.js';
import { combine, fromNws, fromUsgs } from './diy-feeds.js';
import { SWITCH } from './switches.js';
import { DAY, HOUR, SNOWS_AT, WARMUP, estimate, gained, snowLine, steady } from './diy-rules.js';

export const MILES = 3;
/** `ridge` (feet) is about the 85th percentile of ground height in the circle. `wind`: does the station measure it?
 *  `snow`: 'gauge' has no depth sensor but weighs rain and snow; otherwise it has snow depth.
 *  `mid` and `top`: the middle and the highest ground in the circle. Water counts as new snow in hours when the snow line is below `top`.
 *  `parts`: several stations read as one, the snow gauge first. */
export const DIY = [
  { id: 'diy-moraine', name: 'Moraine', station: '1035:AK:SNTL', at: [-148.99917, 61.37727], feet: 2010, ridge: 4300, mid: 2900, top: 5400, wind: true },
  { id: 'diy-snowbird', name: 'Snowbird Glacier', station: '1334:AK:SNTLT', at: [-149.21818, 61.8531], feet: 4990, ridge: 5000, mid: 4300, top: 5800, wind: true },
  { id: 'diy-esther', name: 'Esther Island', station: '1071:AK:SNTL', at: [-148.0857, 60.798], feet: 50, ridge: 1200, mid: 400, top: 2000, wind: true },
  { id: 'diy-cooper', name: 'Cooper Lake', station: '959:AK:SNTL', at: [-149.6936, 60.39027], feet: 1150, ridge: 2400, mid: 1300, top: 4600, wind: false },
  { id: 'diy-exit', name: 'Exit Glacier', station: '1092:AK:SNTL', at: [-149.6228, 60.18957], feet: 360, ridge: 3200, mid: 1400, top: 4600, wind: true },
  { id: 'diy-nuka', name: 'Nuka Glacier', station: '1037:AK:SNTL', at: [-150.71163, 59.69804], feet: 1230, ridge: 3600, mid: 2200, top: 4700, wind: true },
  { id: 'diy-wolverine', name: 'Wolverine Glacier', feed: 'USGS', station: 'USGS-15236895', at: [-148.9371, 60.38691], feet: 3247, ridge: 4300, mid: 2800, top: 5000, wind: true, snow: 'gauge' },
  { id: 'diy-grandview', name: 'Grandview', station: '956:AK:SNTL', at: [-149.06313, 60.60832], feet: 1070, ridge: 3700, mid: 2200, top: 4800, wind: false },
  // the point is the middle of its three stations; `heat` adds thermometers 10 to 15 miles off, higher up, for the snow line only
  // one area from three stations by the lake and the tunnel: no alpine wind station works within 5 miles (Tincan is 10, Sunburst 12)
  { id: 'diy-portage', name: 'Portage and Whittier', feed: 'NWS', station: 'PATO', feet: 95, ridge: 2500, mid: 1200, top: 3900, wind: true, snow: 'gauge', parts: [
    { name: 'Portage Lake', station: 'PATO', at: [-148.8333, 60.7833], feet: 95 },
    { name: 'Tunnel, Portage side', station: 'WRTA2', at: [-148.8127, 60.79], feet: 115 },
    { name: 'Tunnel, Whittier side', station: 'WHLA2', at: [-148.7261, 60.7761], feet: 56 }
  ], heat: [{ name: 'Grandview', station: '956:AK:SNTL', feet: 1070 }, { name: 'Mt. Alyeska', station: '1103:AK:SNTL', feet: 1500 }, { name: 'Turnagain Pass', station: '954:AK:SNTL', feet: 1860 }, { name: 'Tincan', station: '1328:AK:SNTLT', feet: 3370 }] }
].map((a) => { const at = a.at ?? [0, 1].map((i) => a.parts.reduce((t, q) => t + q.at[i], 0) / a.parts.length), [x, y] = at; return { at, feed: 'NRCS', ...a, diy: true, parts: a.parts?.map((q) => ({ ...q, link: `https://www.weather.gov/wrh/timeseries?site=${q.station}` })), link: a.feed === 'USGS' ? `https://waterdata.usgs.gov/monitoring-location/${a.station}/` : a.feed === 'NWS' ? `https://www.weather.gov/wrh/timeseries?site=${a.station}` : `https://wcc.sc.egov.usda.gov/nwcc/site?sitenum=${a.station.split(':')[0]}`, view: [[x - 0.13, y - 0.055], [x + 0.13, y + 0.055]], bounds: [x - 0.12, y - 0.06, x + 0.12, y + 0.06] }; });

const KEY = 'diy-v1';
let on = (() => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } })();
/** Is the DIY part on? The circles need the owner's switch and this phone's; 'any' asks about this phone's alone. */
export const isOn = (what) => on && (what === 'any' || SWITCH.zones);
export function turn(v) { on = v; try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* this visit only */ } }

const miles = ([x, y], lon, lat) => Math.hypot((x - lon) * Math.cos((y * Math.PI) / 180), y - lat) * 69.05;
/** The DIY area a point is in (the nearest station within reach), or undefined. Always undefined when switched off. */
export const diyAt = (lon, lat) => (isOn() ? DIY.filter((a) => miles(a.at, lon, lat) <= MILES).sort((a, b) => miles(a.at, lon, lat) - miles(b.at, lon, lat))[0] : undefined);
const GRAY = '#8A97A4', PALE = '#dfe6ec';
/** The station or stations of an area. */
export const spots = (a) => a.parts ?? [a];
/** Rings and station dots. `colorOf(id)` gives {color, line}; without it everything is gray. */
export const circles = (colorOf = () => ({ color: GRAY, line: PALE })) => ({ type: 'FeatureCollection', features: DIY.flatMap((a) => {
  const [x, y] = a.at, r = MILES / 69.05, ring = Array.from({ length: 73 }, (_, i) => { const t = (i * Math.PI) / 36; return [x + (r * Math.sin(t)) / Math.cos((y * Math.PI) / 180), y + r * Math.cos(t)]; });
  return [{ type: 'Feature', properties: { ring: 1, id: a.id, ...colorOf(a.id) }, geometry: { type: 'LineString', coordinates: ring } }, ...spots(a).map((q) => ({ type: 'Feature', properties: { id: a.id, ...colorOf(a.id), label: `${q.name}${a.parts ? '' : ' station'}\n${q.feet.toLocaleString()}′` }, geometry: { type: 'Point', coordinates: q.at } }))];
}) });

const ymd = (t) => new Date(t).toISOString().slice(0, 10);
const SNOTEL = [...new Set(DIY.flatMap((a) => [...(a.feed === 'NRCS' ? [a.station] : []), ...(a.heat ?? []).map((q) => q.station)]))];
export const stationUrl = (now, ids = SNOTEL) => `https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data?${new URLSearchParams({ stationTriplets: ids.join(','),
  elements: 'SNWD,WTEQ,PREC,TOBS,WSPDV,WSPDX', duration: 'HOURLY', beginDate: ymd(now - (WARMUP + 2) * DAY), endDate: ymd(now + DAY) })}`;
/** The other feeds take one station a call. Neither web address changes with the time, so a saved answer can be reused. */
export const oneUrl = (a) => (a.feed === 'USGS' ? `https://api.waterdata.usgs.gov/ogcapi/v0/collections/continuous/items?f=json&monitoring_location_id=${a.station}&time=P8D&limit=10000&skipGeometry=true&properties=time,value,parameter_code` : `https://api.weather.gov/stations/${a.station}/observations?limit=500`);
const unpack = (a) => (j) => (a.feed === 'USGS' ? fromUsgs(a.station, j) : fromNws(a.station, j, a.snow === 'gauge'));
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
  const key = area.snow === 'gauge' && area.feed === 'USGS' ? 'PREC' : area.snow ? 'TOBS' : 'SNWD', what = area.snow ? 'readings' : 'snow readings';
  const last = raw[key].findLastIndex((v, i) => v !== null && times[i] <= now + HOUR), fresh = raw[key].slice(Math.max(0, last - 23), last + 1).filter((v) => v !== null).length;
  const noStation = !row ? `The weather station could not be read${trouble.station ? ` (${trouble.station})` : ''}.` : last < 0 ? `The station has sent no ${what} this week.` : now - times[last] > 6 * HOUR || fresh < 12 ? `The station’s ${what} are too old or have gaps.` : '';
  const noModel = hasModel ? '' : `The weather model could not be read${trouble.model ? ` (${trouble.model})` : ''}.`;
  const none = (why) => ({ area, why, at: () => null });
  if (noStation && noModel) return none(`${noStation} ${noModel}`);
  const seen = noStation ? -1 : last, lapse = (0.0117 * (area.ridge - area.feet)) / 3.28084, col = (k) => times.map((_, i) => finite(m?.[k]?.[i])), use = (a) => (noStation ? a.map(() => null) : a);
  const cold = col('temperature_2m'), rain = col('precipitation'), fall = col('snowfall'), ten = col('wind_speed_10m'), high = col('wind_speed_850hPa');
  // the snow line, hour by hour: from the thermometers, or from the model where none reported
  const clock = (t) => new Date(t - 9 * HOUR).toISOString().slice(0, 16).replace('T', ' ');
  const far = (area.heat ?? []).map((q) => ({ feet: q.feet, temps: new Map((stations || []).find((r) => r.stationTriplet === q.station)?.data.find((d) => d.stationElement.elementCode === 'TOBS')?.values.map((v) => [v.date, finite(v.value)]) ?? []) }));
  const lines = times.map((t, i) => {
    const near = row?.heat ? row.heat.map((q) => ({ feet: q.feet, temp: q.temps.get(clock(t)) ?? null })) : [{ feet: area.feet, temp: raw.TOBS[i] }], here = near.some((q) => q.temp !== null) && !noStation;
    return (here && snowLine([...near, ...far.map((q) => ({ feet: q.feet, temp: q.temps.get(clock(t)) ?? null }))])) || snowLine([{ feet: area.ridge, temp: cold[i] }]);
  });
  const snows = (i) => !lines[i] || lines[i].feet <= area.top, wet = times.map((_, i) => (i > seen ? rain[i] ?? 0 : 0));
  for (const k of ['WTEQ', 'PREC']) { // count only the rise in hours when it snowed somewhere in the circle
    let sum = 0;
    raw[k] = gained(raw[k]).map((v, i) => { if (v === null) return null; if (i <= seen) wet[i] = Math.max(wet[i], v); if (snows(i)) sum += v; return sum; });
  }
  const deep = steady(raw.SNWD); // deeper snow counts as snowfall here too, for stations whose gauge missed it
  for (let i = 0; i <= seen; i++) { if (i && deep[i] !== null && deep[i - 1] !== null && deep[i] - deep[i - 1] >= 1) wet[i] = Math.max(wet[i], (deep[i] - deep[i - 1]) / 10); wet[i] ||= rain[i] ?? 0; }
  let hours = estimate({ times, seen,
    station: { gauge: area.snow === 'gauge', depth: use(raw.SNWD), water: [use(raw.WTEQ), use(raw.PREC)], wind: use(raw.WSPDX), temp: use(raw.TOBS.map((t, i) => (t === null ? null : row.heat && lines[i] ? SNOWS_AT - (area.ridge - lines[i].feet) * lines[i].rate : t - lapse))) },
    model: { temp: cold, snow: times.map((_, i) => Math.max(fall[i] ?? 0, snows(i) ? (rain[i] ?? 0) * 10 : 0)), wind: times.map((_, i) => (high[i] === null ? ten[i] : Math.max(high[i], ten[i] ?? 0))) } });
  for (const h of hours) { // the snow line over the same 24 hours, weighted by how much fell
    const i = times.indexOf(h.t), fell = []; let all = 0, snow = 0;
    for (let k = Math.max(0, i - 23); k <= i; k++) if (wet[k] > 0 && lines[k]) { fell.push([lines[k].feet, wet[k]]); all += wet[k]; if (snows(k)) snow += wet[k]; }
    fell.sort((a, b) => a[0] - b[0]);
    const mark = (share) => { let s = 0; for (const [f, w] of fell) { s += w; if (s >= all * share) return f; } return null; };
    h.line = { now: lines[i]?.feet ?? null, low: mark(0.1), high: mark(0.9), snow: all ? snow / all : null };
  }
  if (noModel) {
    if (!area.wind) return none(`${noModel} This station has no wind sensor, so it cannot give a rating alone.`);
    if (area.snow === 'gauge' && !raw.PREC.slice(Math.max(0, last - 23), last + 1).some((v) => v !== null)) return none(`${noModel} The snow gauge could not be read either, so the wind alone cannot give a rating.`);
    for (const h of hours) h.snow.model = null;
    hours = hours.filter((h) => h.t <= times[last] + 6 * HOUR);
    // sheltered sensors read low: a station alone is not enough to call it Low
    if (hours.length && hours.at(-1).level === 1) return none(`${noModel} The station alone reads low, which is not enough for a rating.`);
  }
  if (!hours.length) return none(noModel || 'The weather model has gaps.');
  const newest = (k) => raw[k].slice(0, seen + 1).findLast((v) => v !== null) ?? null, end = hours.at(-1).t + HOUR;
  return { area, hours, partial: noStation ? `${noStation} This rating is from the weather model alone.` : noModel ? `${noModel} This rating is from the station alone, for now only.` : '',
    silent: row?.silent ?? [],
    windFrom: (t) => { // which station gave the strongest gust in the 24 hours up to t
      const i = Math.min(times.findLastIndex((x) => x <= t), seen), from = Math.max(0, times.findLastIndex((x) => x <= t) - 23); let k = -1;
      for (let h = from; h <= i; h++) if (raw.WSPDX[h] !== null && (k < 0 || raw.WSPDX[h] > raw.WSPDX[k])) k = h;
      return k < 0 ? null : row.source?.get(clock(times[k])) ?? null;
    },
    read: noStation ? null : Math.min(times[seen], now), now: noStation ? null : { depth: newest('SNWD'), temp: newest('TOBS'), wind: newest('WSPDV'), gust: newest('WSPDX') },
    gust: (t) => { const i = times.findLastIndex((x) => x <= t), g = col('wind_gusts_10m').slice(Math.max(0, i - 23), i + 1).filter((x) => x !== null); return i < 0 || !g.length ? null : Math.max(...g); },
    at: (t) => (t < times[0] || t > end ? null : hours.findLast((h) => h.t <= t) ?? null) };
}

/** Applies the owner's switches to an estimate: no times ahead, or no times gone by (earlier hours then read as now). */
export function limit(est, { forward, backward } = SWITCH, now = () => Date.now()) {
  if (forward && backward) return est;
  return { ...est, why: est.why ?? (forward ? undefined : 'Predictions are switched off, so there is only a rating for now.'),
    at: (t) => (!forward && t > now() + HOUR ? null : est.at(!backward ? Math.max(t, now()) : t)) };
}

const reason = (e) => (e?.status === 429 ? 'the free service’s limit is used up for now' : e?.status ? `it answered ${e.status}` : e?.name === 'TimeoutError' ? 'it took too long' : 'no connection');
let job = null, each = new Map(), made = 0, failed = 0;
/** Every area's estimate, by id. Reads both feeds again after half an hour, after a minute if one failed, or on `again`. */
export function loadDiy(again = false) {
  if (!job || again || Date.now() - made > (failed ? 65e3 : 18e5)) {
    made = Date.now();
    const alone = DIY.filter((a) => a.feed !== 'NRCS'), one = (a) => cached(`diy-${a.station}`, oneUrl(a), 30, 360, unpack(a));
    const several = (a) => Promise.allSettled(a.parts.map((q, i) => one({ ...q, feed: a.feed, snow: i ? '' : a.snow }))).then((got) => {
      for (const r of got) if (r.reason) console.warn('DIY areas:', r.reason);
      if (got.every((r) => r.reason)) throw got[0].reason;
      return combine(a, got.map((r) => r.value ?? null));
    });
    // one call a station, all at once: the service took 27 s for ten together and under 2 s this way (25 December 2026)
    const settle = (p) => p.then((value) => ({ value }), (e) => { console.warn('DIY areas:', e); return { reason: e }; }), rows = ({ value }) => (value ? [value].flat() : []);
    const model = settle(cached('diy-model', modelUrl(), 60, 360)), snotel = new Map(SNOTEL.map((id) => [id, settle(cached(`diy-nrcs-${id.split(':')[0]}`, stationUrl(made, [id]), 30, 360))]));
    let bad = false;
    // each area is worked out as soon as its own station and the model are in
    each = new Map(DIY.map((a) => [a.id, Promise.all([model, a.feed === 'NRCS' ? snotel.get(a.station) : settle(a.parts ? several(a) : one(a)), ...(a.heat ?? []).map((q) => snotel.get(q.station))]).then(([m, s, ...heat]) => {
      if ([m, s, ...heat].some((r) => r.reason || r.value?.silent?.length)) bad = true;
      return limit(build(a, s.value && [s, ...heat].flatMap(rows), m.value, Date.now(), { station: s.reason && reason(s.reason), model: m.reason && reason(m.reason) }));
    })]));
    job = Promise.all([...each].map(async ([id, p]) => [id, await p])).then((all) => { failed = bad ? failed + 1 : 0; return new Map(all); });
  }
  return job;
}
/** One area's estimate, without waiting for the others. */
export const loadArea = (id, again = false) => { loadDiy(again); return each.get(id); };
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
