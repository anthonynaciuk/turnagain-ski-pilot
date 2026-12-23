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
export const problemStretches = (samples, spacing, product, bands) => (product?.problems ?? []).map((p) => ({
  problem: p, parts: stretches(samples, spacing, (s) => s.slope >= 30 && hits(p, s.aspect, bandOf(s.elev * FT, bands)))
})).filter((x) => x.parts.length);
