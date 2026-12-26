// DIY predictions for the avalanche centers' zones: only for hours ahead that a center has not rated, up to 48 hours.
// They start from the center's latest rating and run the owner's rules (js/diy-rules.js) on forecast snow, wind and warmth.
import * as Av from './avalanche.js';
import { cached } from './store.js';
import { isOn } from './diy.js';
import { DAY, HOUR, WARMUP, estimate, snowLine } from './diy-rules.js';
import { SWITCH } from './switches.js';

export const AHEAD = 48 * HOUR;
/** One model point per zone: the middle of its outline. `ridge` is the 85th percentile of ground height, `top` nearly the
 *  highest (feet), measured inside each outline on 26 December 2026. */
export const ZONES = [
  { id: 2815, at: [-149.084, 60.808], ridge: 3300, top: 5450 }, { id: 2816, at: [-149.442, 60.555], ridge: 3950, top: 5250 },
  { id: 2817, at: [-149.494, 60.264], ridge: 3250, top: 4950 }, { id: 2818, at: [-149.525, 61.137], ridge: 3800, top: 5150 },
  { id: 2152, at: [-149.247, 61.769], ridge: 4150, top: 5200 }, { id: 1609, at: [-146.126, 61.078], ridge: 3750, top: 5950 },
  { id: 1610, at: [-145.692, 61.121], ridge: 4450, top: 6600 }, { id: 1611, at: [-145.429, 61.217], ridge: 5050, top: 6700 }
];
export const allowed = () => isOn('any') && SWITCH.forward;
export const modelUrl = () => `https://api.open-meteo.com/v1/forecast?${new URLSearchParams({ latitude: ZONES.map((z) => z.at[1]).join(','), longitude: ZONES.map((z) => z.at[0]).join(','),
  elevation: ZONES.map((z) => Math.round(z.ridge / 3.28084)).join(','), hourly: 'temperature_2m,precipitation,snowfall,wind_speed_10m,wind_speed_850hPa', past_days: String(WARMUP + 1), forecast_days: '4',
  timezone: 'America/Anchorage', timeformat: 'unixtime', temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', precipitation_unit: 'inch' })}`;

/** The latest official rating and when it ends: {level, end}, or null. The highest elevation band counts. An outlook for
 *  the next day counts while its forecast is current, as everywhere in the app. */
export function seedOf(zone, product, now = Date.now()) {
  const top = (a) => Math.max(0, ...(a ?? [])), end = product?.expires ? +product.expires : 0; let seed = null;
  if (now < end && top(product.tomorrow)) seed = { level: top(product.tomorrow), end: end + DAY };
  else if (end && top(product.today)) seed = { level: top(product.today), end };
  else if (zone.level && zone.expires) seed = { level: zone.level, end: +zone.expires };
  return seed && now - seed.end < WARMUP * DAY ? seed : null; // the model answer reaches no further back
}

const finite = (x) => (typeof x === 'number' && isFinite(x) ? x : null);
/** The hours for one zone from its model answer. */
export function hoursFor(place, hourly, seed) {
  const all = hourly.time.map((t) => t * 1000), from = seed ? all.findIndex((t) => t > seed.end) : 0;
  if (from < 0) return [];
  const times = all.slice(from), col = (k) => times.map((_, i) => finite(hourly[k]?.[i + from])), temp = col('temperature_2m'), rain = col('precipitation'), fall = col('snowfall'), ten = col('wind_speed_10m'), high = col('wind_speed_850hPa'), none = times.map(() => null);
  const snows = (i) => temp[i] !== null && snowLine([{ feet: place.ridge, temp: temp[i] }]).feet <= place.top;
  return estimate({ times, seed: seed?.level, seen: -1, station: { depth: none, wind: none, temp: none },
    model: { temp, snow: times.map((_, i) => Math.max(fall[i] ?? 0, snows(i) ? (rain[i] ?? 0) * 10 : 0)), wind: times.map((_, i) => (high[i] === null ? ten[i] : Math.max(high[i], ten[i] ?? 0))) } });
}

let job = null, made = 0;
/** The model for all zones: a list, or null when it could not be read or predictions are off. */
export function load() {
  if (!allowed()) return Promise.resolve(null);
  if (!job || Date.now() - made > 18e5) {
    made = Date.now();
    job = cached('zone-model', modelUrl(), 60, 360).then((j) => (Array.isArray(j) && j.length === ZONES.length ? j : null)).catch((e) => { console.warn('Predictions:', e); made -= 17e5; return null; });
  }
  return job;
}
/** A zone's prediction: {seed, at(t)}. `at` gives null for now and the past, beyond 48 hours, and wherever the center has a rating. */
export function build(zone, product, model, now = () => Date.now()) {
  const k = ZONES.findIndex((z) => z.id === zone.id), hourly = model?.[k]?.hourly;
  if (!hourly?.time?.length || !hourly.temperature_2m) return null;
  const seed = seedOf(zone, product, now()), hours = hoursFor(ZONES[k], hourly, seed);
  return { seed, place: ZONES[k], at: (t) => (t <= now() || t > now() + AHEAD || Av.levelAt(zone, product, t, now()) ? null : hours.findLast((h) => h.t <= t && t - h.t < 2 * HOUR) ?? null) };
}
export const forZone = async (zone, product) => (allowed() ? build(zone, product, await load()) : null);
