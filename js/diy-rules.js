// Personal danger estimate for ground no avalanche center covers. The owner's own rules, from new snow, wind and
// warmth only. It knows nothing about buried weak layers. No DOM, no fetching.
export const HOUR = 36e5, DAY = 24 * HOUR, WARMUP = 7; // days replayed before now, so that it does not start blind
const WIND = [25, 35, 50], SNOW = [1, 6, 10, 16]; // mph, the strongest gust a station saw; inches in 24 hours
const TABLE = [ // rows: wind under 25, 25, 35, 50+. columns: snow under 1 (none), 1, 6, 10, 16+. The owner's, 25 December 2026
  [1, 2, 2, 3, 4],
  [2, 2, 3, 3, 4],
  [3, 3, 3, 4, 4],
  [3, 3, 4, 4, 4]
];
const step = (v, cuts) => cuts.filter((c) => v >= c).length, up = (n, by = 1) => Math.min(5, n + by);
export const celsius = (f) => (f - 32) / 1.8;

/** Level from the last 24 hours: strongest sustained wind, new snow and highest temperature (°F). */
export function levelFrom(wind, snow, tempF) {
  const n = TABLE[step(wind, WIND)][step(snow, SNOW)], c = celsius(tempF);
  if (c >= 3) return up(n);
  return c >= 0 && wind >= 35 && snow >= 6 ? up(n) : n;
}

const KEEP = 0.845; // of the score, each day after
/** Hour by hour, the higher of the grid now and what is left of earlier days (the owner's rule, 25 December 2026).
 *  Considerable and up keep 84.5% of their score a day, halves rounding up: 16 in fades to Low on day 6, 12 in on day 5.
 *  Moderate holds through one quiet day and is Low on the second. Three or more days of new snow in a row hold it longer:
 *  one day for each day after the first. Any hour the grid reads Moderate or more starts the count again.
 *  The grid already looks back 24 hours, so day 1 starts in the first hour it reads lower. */
export function replay(raw, snow = []) {
  const last = new Map(); let run = 0, hold = -1;
  return raw.map((n, h) => {
    run = snow[h] >= SNOW[0] ? run + 1 : 0;
    if (n >= 3) last.set(n, h);
    if (n === 2) hold = Math.max(hold, h + 24 * Math.max(1, Math.floor(run / 24) - 1));
    const left = [...last].map(([v, at]) => Math.floor(v * KEEP ** Math.ceil((h - at) / 24) + 0.5));
    return Math.max(n, h <= hold ? 2 : 1, ...left);
  });
}

export const SNOWS_AT = 33.8, LAPSE = 0.0117 / 3.28084; // °F: it still snows at +1 °C. °F cooler per foot of height
/** The height (feet) above which it snows, from temperatures at one or more heights: [{feet, temp}]. One sensor, or sensors
 *  all at about one height, use the usual cooling with height; a spread of heights sets its own rate, within reason.
 *  A sensor more than 12 °F off the others is left out. `rate` is °F per foot. */
export function snowLine(points) {
  let p = points.filter((q) => q.temp !== null && q.temp !== undefined);
  if (!p.length) return null;
  const sea = (q) => q.temp + q.feet * LAPSE, mid = median(p.map(sea));
  p = p.filter((q) => Math.abs(sea(q) - mid) <= 12);
  const mean = (k) => p.reduce((s, q) => s + q[k], 0) / p.length, z = mean('feet'), t = mean('temp'), feet = p.map((q) => q.feet);
  let rate = LAPSE;
  if (Math.max(...feet) - Math.min(...feet) >= 1000) rate = Math.min(0.0055, Math.max(0.002, -p.reduce((s, q) => s + (q.feet - z) * (q.temp - t), 0) / p.reduce((s, q) => s + (q.feet - z) ** 2, 0)));
  return { feet: z + (t - SNOWS_AT) / rate, rate };
}

const median = (a) => { const s = a.filter((x) => x !== null && x !== undefined).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
/** Snow-depth readings (inches or null) with single-hour spikes removed. */
export const steady = (depth) => depth.map((_, i) => (depth[i] === null ? null : median(depth.slice(Math.max(0, i - 2), i + 3))));
/** Water added each hour (inches): only what rises above the highest reading of the 24 hours before. Pillows and gauges swing
 *  up and down by a few tenths, and adding up every small rise turned that into inches of snow on calm days. */
export const gained = (water) => steady(water).map((v, i, a) => {
  if (v === null) return null;
  const before = a.slice(Math.max(0, i - 24), i).filter((x) => x !== null);
  return before.length ? Math.max(0, v - Math.max(...before)) : 0;
});
/** Largest rise in depth inside a window. Settling is ignored, so this can still read under the true snowfall. */
export function rise(depth) {
  let low = Infinity, most = 0;
  for (const d of depth) if (d !== null) { low = Math.min(low, d); most = Math.max(most, d - low); }
  return most;
}
const most = (a) => a.reduce((m, x) => (x === null || x === undefined ? m : m === null || x > m ? x : m), null);
const higher = (a, b) => (a === null ? b : b === null ? a : Math.max(a, b));

/** South and southwest go up one level from March 1 to October 1 on days forecast to reach freezing. */
export function solar(time, dayHighF) {
  const [m, d] = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Anchorage', month: 'numeric', day: 'numeric' }).format(time).split('/').map(Number);
  return m >= 3 && (m < 10 || (m === 10 && d === 1)) && dayHighF !== null && celsius(dayHighF) >= 0;
}

/**
 * times: hourly ms. station: {depth, water:[lists], wind, temp} and model: {snow, wind, temp} on those hours, null where missing.
 * `gauge`: a station without a depth sensor, whose water readings count alone.
 * One step up on one sensor alone (an inch of depth, or a tenth of water) is wobble, not snow: it takes two steps, or both.
 * Station snow is the larger of the rise in depth and ten times the rise in water (snow pillow or gauge), because new
 * snow settles. Station wind should be gusts: sheltered sensors read far below the ridge (see tools/diy-check.mjs). Temperatures
 * are already moved to ridge height. `seen` is the index of the last hour the station could have reported.
 * Each hour uses the higher of station and model; hours after `seen` are forecast only.
 * `seed`: an official level that held until just before `times` starts. It then fades like any other day's.
 */
export function estimate({ times, station, model, seen, seed = 0 }) {
  const depth = steady(station.depth), water = (station.water ?? []).map(steady), hours = times.map((t, h) => {
    const a = Math.max(0, h - 23), past = Math.min(h, seen), sum = (from, to) => { let s = 0; for (let i = from; i <= to; i++) s += model.snow[i] ?? 0; return s; };
    const fell = past > a ? depth.slice(Math.max(0, a - 1), past + 1) : [], has = fell.some((d) => d !== null) || (!!station.gauge && past > a && water.some((w) => w.slice(a, past + 1).some((d) => d !== null)));
    const wet = has ? Math.max(0, ...water.map((w) => rise(w.slice(Math.max(0, a - 1), past + 1)))) * 10 : 0;
    const snow = { station: has ? Math.max(rise(fell), wet) : null, model: sum(a, h) };
    if (has && !station.gauge && rise(fell) < 1.5 && wet < 1.5 && !(rise(fell) >= 0.9 && wet >= 0.9)) snow.station = 0;
    snow.used = Math.round((Math.max(snow.station ?? 0, sum(a, past)) + sum(Math.max(a, past + 1), h)) * 100) / 100;
    const pick = (k) => { const s = h - 23 > seen ? null : most(station[k].slice(a, past + 1)), m = most(model[k].slice(a, h + 1)); return { station: s, model: m, used: higher(s, m) }; };
    const wind = pick('wind'), temp = pick('temp');
    return { t, snow, wind, temp, raw: wind.used === null || temp.used === null ? null : levelFrom(wind.used, snow.used, temp.used) };
  });
  const ok = hours.filter((x) => x.raw !== null), levels = seed ? replay([seed, ...ok.map((x) => x.raw)], [0, ...ok.map((x) => x.snow.used)]).slice(1) : replay(ok.map((x) => x.raw), ok.map((x) => x.snow.used));
  ok.forEach((x, i) => { x.level = levels[i]; });
  const day = (t) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Anchorage', dateStyle: 'short' }).format(t), highs = new Map();
  times.forEach((t, h) => highs.set(day(t), higher(highs.get(day(t)) ?? null, model.temp[h] ?? null)));
  for (const x of ok) x.sunny = solar(x.t, highs.get(day(x.t))) ? up(x.level) : x.level;
  return ok;
}
