// Trip planning: daylight, the backward timeline, and where a line meets today's problems. No DOM.
import { bandOf, hits, ASPECTS } from './avalanche.js';
export const FT = 3.28084, MILE = 1609.344, HOUR = 36e5, MIN = 6e4;

/** Civil dawn, sunrise, sunset, civil dusk (ms) for the solar day around local noon. NOAA equations. */
export function sun(noon, lon, lat) {
  const rad = Math.PI / 180, start = Date.UTC(new Date(noon).getUTCFullYear(), 0, 1), g = (2 * Math.PI * ((noon - start) / 864e5 - 0.5)) / 365;
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const utcDay = Math.floor((noon + lon * 4 * MIN) / 864e5) * 864e5, transit = utcDay + (720 - 4 * lon - eq) * MIN;
  const half = (zenith) => {
    const c = Math.cos(zenith * rad) / (Math.cos(lat * rad) * Math.cos(dec)) - Math.tan(lat * rad) * Math.tan(dec);
    return (Math.acos(Math.max(-1, Math.min(1, c))) / rad) * 4 * MIN; // clamps to midnight sun or polar night
  };
  const day = half(90.833), civil = half(96);
  return { dawn: transit - civil, sunrise: transit - day, sunset: transit + day, dusk: transit + civil };
}

export const PACES = { easy: 3.2, usual: 4, fast: 5 };
/** Munter time in ms: kilometres plus hundreds of metres climbed, divided by a rate. */
export const climbTime = (s, pace) => ((s.distance / 1000 + s.gain / 100) / PACES[pace]) * HOUR;
export const descentTime = (s) => ((s.distance / 1000 + s.gain / 100) / 10 + (s.loss / 100) / 4) * HOUR; // bumps lost going up are climbed going home

/** Every time counted back from dark. `minutes` = {drive, buffer, gear, top}. */
export function timeline(stats, light, pace, { drive = 60, buffer = 30, gear = 15, top = 15 } = {}) {
  const up = climbTime(stats, pace), down = descentTime(stats) + top * MIN;
  const out = light.dusk - buffer * MIN, turn = out - down, start = turn - up, trailhead = start - gear * MIN, home = trailhead - drive * MIN;
  return { home, trailhead, start, turn, out, dusk: light.dusk, up, down, darkStart: start < light.dawn };
}

/** Length of path where test(sample) holds, in metres. Samples are evenly spaced. */
export const lengthWhere = (samples, spacing, test) => samples.reduce((a, s) => a + (test(s) ? spacing : 0), 0);

/** Continuous stretches where test holds; gaps of up to `gap` metres are bridged. */
export function stretches(samples, spacing, test, gap = 60) {
  const out = [];
  let cur = null, last = -1;
  samples.forEach((s, i) => {
    if (!test(s)) return;
    if (cur && (i - last) * spacing <= gap) cur.to = i;
    else out.push((cur = { from: i, to: i }));
    last = i;
  });
  return out.map(({ from, to }) => {
    const part = samples.slice(from, to + 1).filter(test), e = part.map((s) => s.elev * FT), sl = part.map((s) => s.slope);
    return { from, to, length: Math.max(1, to - from) * spacing, elev: [Math.min(...e), Math.max(...e)], slope: [Math.min(...sl), Math.max(...sl)],
      aspects: [...new Set(part.map((s) => s.aspect))].sort((a, b) => a - b).map((a) => ASPECTS[a]) };
  });
}

/** Where the line itself is on 30°+ ground that a forecast problem names by aspect and elevation. */
export const problemStretches = (samples, spacing, product, bands, on = () => true) => (product?.problems ?? []).map((p) => ({
  problem: p, parts: stretches(samples, spacing, (s) => on(s) && s.slope >= 30 && hits(p, s.aspect, bandOf(s.elev * FT, bands)))
})).filter((x) => x.parts.length);

/** When you pass each sample, in ms after the start: the climbing time shared out by distance and height gained. */
export function passing(samples, spacing, up) {
  let sum = 0;
  const at = samples.map((s, i) => (sum += i ? spacing / 1000 + Math.max(0, s.elev - samples[i - 1].elev) / 100 : 0));
  return at.map((x) => (sum ? (x / sum) * up : 0));
}

/** Points to report weather at: start, about every 3 miles (or halfway), the high point and the end. */
export function markers(samples, spacing) {
  const last = samples.length - 1, miles = (last * spacing) / MILE, parts = Math.max(2, Math.min(6, Math.round(miles / 3)));
  const top = samples.reduce((b, s, i) => (s.elev > samples[b].elev ? i : b), 0), near = (a, b) => Math.abs(a - b) < last * 0.07;
  const out = [{ name: 'Start', i: 0 }];
  for (let k = 1; k < parts; k++) out.push({ name: parts === 2 ? 'Halfway' : `Mile ${((miles * k) / parts).toFixed(1)}`, i: Math.round((last * k) / parts) });
  const keep = out.filter((m) => !m.i || !near(m.i, top));
  if (top) keep.push({ name: 'High point', i: top });
  if (!near(top, last)) keep.push({ name: 'End', i: last });
  return keep.sort((a, b) => a.i - b.i);
}
