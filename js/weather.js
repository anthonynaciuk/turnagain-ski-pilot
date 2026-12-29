// Weather from Open-Meteo: an hourly grid over the test area for the map layers and the line check, a coarse
// cloud grid for everything around it, and a several-model forecast for one point.
import { latToY, yToLat } from './terrain.js';
import { cached, saved as copyOf } from './store.js';

export const TZ = 'America/Anchorage';
const API = 'https://api.open-meteo.com/v1/forecast', PAST = 24, LAPSE = 0.0117; // °F per metre
const UNITS = { timezone: TZ, timeformat: 'unixtime', temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', precipitation_unit: 'inch' };
const VARS = { cloud: 'cloud_cover', snow: 'snowfall', temp: 'temperature_2m', wind: 'wind_speed_10m', gust: 'wind_gusts_10m', dir: 'wind_direction_10m', rain: 'precipitation' };

/** Grid geometry for a box: rows evenly spaced in Mercator so the picture lines up with the map. */
export function gridFor([w, s, e, n], cols = 5, rows = 5) {
  const W = w - 0.1, E = e + 0.1, S = s - 0.05, N = n + 0.05, y0 = latToY(N, 0), y1 = latToY(S, 0), points = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) points.push([W + ((E - W) * c) / (cols - 1), yToLat(y0 + ((y1 - y0) * r) / (rows - 1), 0)]);
  return { cols, rows, past: PAST, vars: VARS, W, E, y0, y1, points, corners: [[W, N], [E, N], [E, S], [W, S]] };
}

/** The test area, a point about every 9 miles. */
export const areaGrid = (bounds) => gridFor(bounds, 19, 17);
/** One coarse grid for the whole map, plus an exact point at each pass, to compare them at a glance. */
export function skyGrid([[w, s], [e, n]], places) {
  const geo = gridFor([w, s, e, n], 11, 10);
  geo.points.push(...places);
  return geo;
}
/** The one yes-or-no rule for a clear sky: the line check and, later, go alerts use it. */
export const isClear = (cloud) => cloud < 50;
/** Precipitation is inches of water in the hour. */
// The tag has a middle step, 30 to 70% cloud. isClear stays the yes-or-no rule at 50%.
export const skyWord = (cloud, rain = 0) => (rain >= 0.02 ? 'Stormy' : cloud < 30 ? 'Clear' : cloud <= 70 ? 'Sun/Cloud' : 'Cloudy');

export function gridUrl(geo) {
  return `${API}?${new URLSearchParams({
    latitude: geo.points.map((p) => p[1].toFixed(2)).join(','), longitude: geo.points.map((p) => p[0].toFixed(2)).join(','),
    hourly: Object.values(geo.vars).join(','), past_days: String(geo.past / 24), forecast_days: '6', ...UNITS
  })}`;
}

/** {geo, times:[ms], first, v:{cloud,snow,snow24,snowNext,temp,wind,gust,dir}[hour][point], elev[point]}. `first` is today's midnight. */
export function parseGrid(json, geo) {
  const list = Array.isArray(json) ? json : [json];
  if (list.length !== geo.points.length) throw new Error('Unexpected number of weather points');
  const times = list[0].hourly.time.map((t) => t * 1000);
  if (times.length < geo.past + 24) throw new Error('Weather answer too short');
  const v = {};
  for (const [k, name] of Object.entries(geo.vars)) {
    if (!list[0].hourly[name]) throw new Error(`Weather answer has no ${name}`);
    v[k] = times.map((_, h) => list.map((p) => p.hourly[name][h] ?? null));
  }
  let n = times.length;
  while (n && Object.values(v).some((a) => a[n - 1].some((x) => x === null))) n--; // the last hours can be missing
  if (n <= geo.past) throw new Error('No weather values');
  for (const k in v) v[k].length = n;
  // Each hour's snowfall fell in the hour before it. snow24 looks back (line check); snowNext looks ahead (map layer).
  if (v.snow) v.snowNext = v.snow.map((_, h) => geo.points.map((_, p) => { let s = 0; for (let i = h + 1; i <= Math.min(n - 1, h + 24); i++) s += v.snow[i][p] ?? 0; return s; }));
  if (v.snow) v.snow24 = v.snow.map((_, h) => geo.points.map((_, p) => { let s = 0; for (let i = Math.max(0, h - 23); i <= h; i++) s += v.snow[i][p] ?? 0; return s; }));
  return { geo, times: times.slice(0, n), first: geo.past, v, elev: list.map((p) => p.elevation ?? 0) };
}

/** Midnight in Alaska, or in another time zone, on the day that contains `t`, in ms. */
export function alaskaMidnight(t, TZ_ = TZ) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ_, hourCycle: 'h23', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    .formatToParts(t).map((x) => [x.type, +x.value]));
  return Math.floor(t / 1000) * 1000 - (p.hour * 3600 + p.minute * 60 + p.second) * 1000;
}

/** When danger predictions stop: the end of the day two days after today, in Alaska. */
export const dangerEnds = (now) => alaskaMidnight(alaskaMidnight(now) + 74 * 36e5); // 74: past midnight also when clocks change

/** Invented weather in the API's own shape, so the fallback exercises the same parser. */
export function sampleGrid(geo, now = Date.now()) {
  const t0 = alaskaMidnight(now) / 1000 - geo.past * 3600, { cols } = geo;
  return geo.points.map((_, i) => {
    const c = i % cols, r = Math.floor(i / cols), o = { time: [] };
    for (const k of Object.values(VARS)) o[k] = [];
    for (let h = 0; h < 144 + geo.past; h++) {
      const wave = Math.sin(h / 13 - c * 0.7 + r * 0.3), cloud = Math.max(0, Math.min(100, 50 + 45 * wave + 18 * Math.sin(h / 4.1 + r * 1.3 + c)));
      o.time.push(t0 + h * 3600);
      o.cloud_cover.push(Math.round(cloud));
      o.snowfall.push(cloud > 75 ? +((cloud - 75) / 60).toFixed(2) : 0);
      o.precipitation.push(cloud > 85 ? 0.04 : 0);
      o.temperature_2m.push(+(22 + 6 * Math.sin((h - 9) / 3.8)).toFixed(1));
      o.wind_speed_10m.push(+(12 + 9 * wave).toFixed(1));
      o.wind_gusts_10m.push(+(20 + 15 * wave).toFixed(1));
      o.wind_direction_10m.push((90 + c * 5 + h) % 360);
    }
    return { elevation: 400, hourly: o };
  });
}

/** Each point counts as a call against the free limit, so an answer is reused for an hour, or three if the feed fails. */
const saved = async (key, url, parse) => parse(await cached(key, url, 60, 180));

export const loadGrid = (bounds) => load('wx5', areaGrid(bounds));
export const loadSky = (bounds, places) => load(`sky-v4-${places.length}`, skyGrid(bounds, places));
const OLD = 4 * 864e5; // the longest a saved forecast is shown, always with its date
/** Starts the slider at today's midnight, also when the forecast was read on an earlier day. Null when too little of it is left. */
export function fromToday(grid, now = Date.now()) {
  const first = grid.times.findIndex((t) => t >= alaskaMidnight(now));
  return first < 0 || grid.times.at(-1) <= now ? null : { ...grid, first };
}
async function load(key, geo) {
  try {
    const g = fromToday(parseGrid(await cached(key, gridUrl(geo), 60), geo));
    if (!g) throw new Error('Old forecast');
    return { ...g, sample: false };
  } catch (e) {
    const old = await copyOf(key);
    if (old && Date.now() - old.at < OLD) try { const g = fromToday(parseGrid(old.json, geo)); if (g) { console.warn('Weather: using the saved copy.', e); return { ...g, sample: false, savedAt: old.at }; } } catch { /* damaged */ }
    console.warn('Weather: using sample data.', e);
    return { ...parseGrid(sampleGrid(geo), geo), sample: true };
  }
}

/** Smooth interpolation of one hour's grid at u,v in 0..1. */
function interpolate(v, u, w, { cols: COLS, rows: ROWS }) {
  const x = Math.max(0, Math.min(1, u)) * (COLS - 1), y = Math.max(0, Math.min(1, w)) * (ROWS - 1);
  const c = Math.min(COLS - 2, Math.floor(x)), r = Math.min(ROWS - 2, Math.floor(y));
  const s = (t) => t * t * (3 - 2 * t), a = s(x - c), b = s(y - r), i = r * COLS + c;
  return (v[i] * (1 - a) + v[i + 1] * a) * (1 - b) + (v[i + COLS] * (1 - a) + v[i + COLS + 1] * a) * b;
}
const place = ({ W, E, y0, y1 }, lon, lat) => [(lon - W) / (E - W), (latToY(lat, 0) - y0) / (y1 - y0)];

/** Everything at one place and hour. With `metres`, temperature is moved to that height. */
export function weatherAt(grid, h, lon, lat, metres) {
  const [u, w] = place(grid.geo, lon, lat), at = (a) => interpolate(a, u, w, grid.geo), v = grid.v, rad = Math.PI / 180;
  const x = at(v.dir[h].map((d) => Math.sin(d * rad))), y = at(v.dir[h].map((d) => Math.cos(d * rad)));
  const sea = at(v.temp[h].map((t, i) => t + LAPSE * grid.elev[i]));
  return { cloud: at(v.cloud[h]), snow24: at(v.snow24[h]), snowNext: at(v.snowNext[h]), wind: at(v.wind[h]), gust: at(v.gust[h]),
    dir: (Math.atan2(x, y) / rad + 360) % 360, temp: metres === undefined ? at(v.temp[h]) : sea - LAPSE * metres };
}
export const compass = (deg) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];

const ramp = (stops, x) => { // [[value, r, g, b, alpha], ...]
  if (x <= stops[0][0]) return stops[0].slice(1);
  for (let i = 1; i < stops.length; i++) if (x < stops[i][0]) {
    const [a, b] = [stops[i - 1], stops[i]], t = (x - a[0]) / (b[0] - a[0]);
    return a.slice(1).map((p, k) => p + (b[k + 1] - p) * t);
  }
  return stops.at(-1).slice(1);
};
/** Snowfall colors, the owner's order: [from inches, name, r, g, b, alpha]. 6, 10 and 16 in are also the steps in the DIY rules. */
export const SNOW_BANDS = [[0, 'none', 74, 144, 255, 0], [0.1, 'faint blue', 74, 144, 255, 70], [1, 'blue', 45, 120, 255, 205], [3, 'green', 40, 185, 85, 215], [6, 'yellow', 255, 226, 40, 220], [10, 'orange', 255, 140, 20, 230], [16, 'red', 232, 36, 40, 235], [24, 'violet', 176, 70, 255, 245]];
export const LAYERS = {
  snow: { field: 'snowNext', stops: SNOW_BANDS.flatMap(([from, , ...rgb], i, all) => { const next = all[i + 1]?.[0]; return next ? [[from, ...rgb], [from + (next - from) * 0.88, ...rgb]] : [[from, ...rgb]]; }) }, // flat colors with a short blend
  wind: { field: 'gust', stops: [[10, 90, 220, 210, 0], [20, 90, 220, 210, 85], [35, 60, 200, 230, 145], [50, 130, 140, 255, 190], [70, 230, 130, 255, 215]] }
};
/** Marks on the snow legend, inches: each stands where its color starts. */
export const SNOW_MARKS = [0, 1, 3, 6, 10, 16, 24];
const over = ([r, g, b, a], ground) => `rgb(${[r, g, b].map((c, j) => Math.round((c * a) / 255 + ground[j] * (1 - a / 255))).join(' ')})`;
/** The map's color for an amount of snow, over dark ground. */
export const snowColor = (inches, ground = [58, 61, 64]) => over(ramp(LAYERS.snow.stops, inches), ground);
/** CSS gradient with the map layer's own colors, one equal stretch for each mark. */
export function snowGradient() {
  const n = SNOW_MARKS.length, out = [];
  for (let k = 0; k <= n * 10; k++) { const i = Math.min(n - 1, Math.floor(k / 10)), to = SNOW_MARKS[i + 1] ?? 32; out.push(`${snowColor(SNOW_MARKS[i] + (k / 10 - i) * (to - SNOW_MARKS[i]))} ${((10 * k) / n).toFixed(1)}%`); }
  return `linear-gradient(90deg, ${out.join(', ')})`;
}
const F = 96, G = F + 1;
/** How much the finer grid counts at a place: 1 inside the test area, easing to 0 at its edge. */
const fineShare = (a, b) => smooth(clamp(Math.min(a, 1 - a, b, 1 - b) * 10));
/** Weather at one place exactly as the layers draw it, or null off the map. */
export function spotAt(sky, h, fine, hf, lon, lat) {
  const [u, w] = place(sky.geo, lon, lat);
  if (u < 0 || u > 1 || w < 0 || w > 1) return null;
  const k = fineShare(...place(fine.geo, lon, lat)), far = weatherAt(sky, h, lon, lat), near = weatherAt(fine, hf, lon, lat), out = k < 0.5 ? { ...far } : { ...near };
  for (const f of ['cloud', 'snowNext', 'wind', 'gust']) out[f] = mix(far[f], near[f], k);
  return out;
}
/** One value over the whole map on a G x G lattice: the coarse grid, with the finer one taking over in the test area. */
function blended(far, near, sky, fine) {
  const out = new Float32Array(G * G), g = sky.geo, f = fine.geo;
  for (let y = 0, i = 0; y < G; y++) for (let x = 0; x < G; x++, i++) {
    const u = x / F, w = y / F, a = (g.W + u * (g.E - g.W) - f.W) / (f.E - f.W), b = (g.y0 + w * (g.y1 - g.y0) - f.y0) / (f.y1 - f.y0), k = fineShare(a, b);
    out[i] = (k < 1 ? (1 - k) * interpolate(far, u, w, g) : 0) + (k ? k * interpolate(near, a, b, f) : 0);
  }
  return out;
}
const sample = (v, x, y) => { const c = Math.min(F - 1, x | 0), r = Math.min(F - 1, y | 0), a = x - c, b = y - r, k = r * G + c; return (v[k] * (1 - a) + v[k + 1] * a) * (1 - b) + (v[k + G] * (1 - a) + v[k + G + 1] * a) * b; };
export function drawLayer(canvas, kind, sky, h, fine, hf) {
  const ctx = canvas.getContext('2d'), n = canvas.width, img = ctx.createImageData(n, n), { field, stops } = LAYERS[kind], v = blended(sky.v[field][h], fine.v[field][hf], sky, fine);
  for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i += 4) img.data.set(ramp(stops, sample(v, (x / (n - 1)) * F, (y / (n - 1)) * F)), i);
  ctx.putImageData(img, 0, 0);
}
const smooth = (t) => t * t * (3 - 2 * t), clamp = (t) => Math.max(0, Math.min(1, t)), mix = (a, b, t) => a + (b - a) * t;
/** Cloud cover in percent to gray and opacity: a faint haze first, then soft steps up to nearly solid white. */
const COVER = [[8, 200, 203, 205, 0], [22, 200, 203, 205, 34], [34, 198, 201, 203, 48], [46, 190, 194, 197, 98], [56, 194, 198, 201, 112], [68, 208, 211, 214, 168], [78, 214, 217, 220, 182], [90, 238, 240, 243, 230], [100, 248, 250, 252, 244]];
export const cloudColor = (cover) => ramp(COVER, cover);
export function drawSky(canvas, sky, h, fine, hf) {
  const ctx = canvas.getContext('2d'), n = canvas.width, img = ctx.createImageData(n, n), cover = blended(sky.v.cloud[h], fine.v.cloud[hf], sky, fine);
  for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i += 4) img.data.set(cloudColor(sample(cover, (x / n) * F, (y / n) * F)), i);
  ctx.putImageData(img, 0, 0);
}
/** Snow and rain at each point, millimetres of water in the three hours around `h`. The feed makes 7 cm of snow from 10 mm. */
export function wetness({ v }, h) {
  const hours = [h - 1, h, h + 1].map((i) => Math.max(0, Math.min(v.snow.length - 1, i))), sum = (a, p) => hours.reduce((s, i) => s + (a[i][p] ?? 0), 0);
  const snow = v.snow[h].map((_, p) => (sum(v.snow, p) * 25.4) / 7);
  return { snow, rain: v.rain[h].map((_, p) => Math.max(0, sum(v.rain, p) * 25.4 - snow[p])) };
}
const PITCH = 5, SNOW = [[0.25, 58, 128, 255, 0], [0.6, 58, 128, 255, 210], [1.6, 48, 128, 250, 255], [2.2, 14, 168, 184, 255], [5.5, 10, 160, 165, 255], [8, 24, 150, 88, 255], [12, 14, 128, 66, 255]];
/** The mark for an amount of snow, in screen pixels on a 5 px grid: a dot that grows, joins into thin lines, then closes up. */
export function snowMark(mm) {
  if (mm < 0.3) return null;
  const line = smooth(clamp((mm - 1.6) / 0.9)), full = smooth(clamp((mm - 2.5) / 3.5));
  return { w: mix(mix(1.5, 2.3, clamp(mm / 1.6)), PITCH, line), h: mix(mix(1.5, 2.3, clamp(mm / 1.6)) - 0.5 * line, PITCH * 0.9, full), color: ramp(SNOW, mm) };
}
/** Snow as dots to lines, rain as slanted gray strokes that never fill in. `view` is the ground the canvas covers:
 *  {x, y} its corner in world pixels at this zoom, {w, h} its size, `world` the world's width. Returns false when it is dry. */
export function drawWet(canvas, sky, h, fine, hf, { x: x0, y: y0, w, h: tall, world }, sharp) {
  const a = wetness(sky, h), b = wetness(fine, hf), snow = blended(a.snow, b.snow, sky, fine), rain = blended(a.rain, b.rain, sky, fine), g = sky.geo;
  canvas.width = Math.round(w * sharp); canvas.height = Math.round(tall * sharp);
  const ctx = canvas.getContext('2d'), colors = new Map();
  ctx.scale(sharp, sharp);
  // place on the forecast's lattice, or null outside it
  const at = (v, x, y) => { const u = ((x / world) * 360 - 180 - g.W) / (g.E - g.W), t = ((y / world) * 256 - g.y0) / (g.y1 - g.y0); return u < 0 || u > 1 || t < 0 || t > 1 ? 0 : sample(v, u * F, t * F); };
  const start = (o, step) => Math.ceil(o / step) * step;
  for (let y = start(y0, PITCH); y < y0 + tall; y += PITCH) for (let x = start(x0, PITCH); x < x0 + w; x += PITCH) {
    const m = snowMark(at(snow, x, y));
    if (!m) continue;
    const [r, gr, bl, al] = m.color, key = `rgb(${[r, gr, bl].map((c) => Math.round(c / 6) * 6).join(' ')} / ${(Math.round(al / 25.5) / 10).toFixed(1)})`;
    if (!colors.has(key)) colors.set(key, new Path2D());
    colors.get(key)[m.w < 3 ? 'roundRect' : 'rect'](x - x0 - m.w / 2, y - y0 - m.h / 2, m.w, m.h, m.w / 2);
  }
  for (const [color, path] of colors) { ctx.fillStyle = color; ctx.fill(path); }
  const strokes = new Path2D(), R = 9; let wet = colors.size > 0;
  for (let y = start(y0, R), k = Math.round(y / R); y < y0 + tall; y += R, k++) for (let x = start(x0, R) + (k % 2) * (R / 2); x < x0 + w; x += R) {
    const mm = at(rain, x, y);
    if (mm < 0.3) continue;
    const s = 1.4 + 1.8 * clamp(mm / 6); wet = true;
    strokes.moveTo(x - x0 + s * 0.5, y - y0 - s); strokes.lineTo(x - x0 - s * 0.5, y - y0 + s);
  }
  ctx.strokeStyle = 'rgb(52 60 72 / 0.85)'; ctx.lineWidth = 1.1; ctx.lineCap = 'round'; ctx.stroke(strokes);
  return wet;
}
/** Clear, Cloudy or Stormy at each of the exact points that follow the grid. */
export const skyAt = (sky, h) => sky.geo.points.slice(sky.geo.cols * sky.geo.rows).map((_, i) => {
  const p = sky.geo.cols * sky.geo.rows + i;
  return skyWord(sky.v.cloud[h][p], sky.v.rain[h][p]);
});
const windRank = (i, { cols, rows }) => { const c = Math.abs((i % cols) - (cols - 1) / 2), r = Math.abs(Math.floor(i / cols) - (rows - 1) / 2), every = (n) => c % n === 0 && r % n === 0; return every(8) ? 0 : every(4) ? 1 : every(2) ? 2 : 3; };
const arrow = (rank, dir, gust, coordinates) => ({ type: 'Feature', properties: { rank, to: (dir + 180) % 360, gust: String(Math.round(gust)) }, geometry: { type: 'Point', coordinates } });
/** Arrows pointing the way the wind blows. `rank` thins them: 0 shows at every zoom, 3 only close in. The coarse
 *  points fill in around the test area. Rank 4 is the one at the middle of the map. */
export function windArrows(fine, hf, sky, h, middle) {
  const { W, E, y0, y1 } = fine.geo, out = fine.geo.points.map((p, i) => arrow(windRank(i, fine.geo), fine.v.dir[hf][i], fine.v.gust[hf][i], p));
  if (sky) sky.geo.points.slice(0, sky.geo.cols * sky.geo.rows).forEach((p, i) => {
    const y = latToY(p[1], 0), gap = 1.1, gy = (gap / 360) * 256;
    if (p[0] > W - gap && p[0] < E + gap && y > y0 - gy && y < y1 + gy) return;
    out.push(arrow((i % sky.geo.cols) % 2 || Math.floor(i / sky.geo.cols) % 2 ? 1 : 0, sky.v.dir[h][i], sky.v.gust[h][i], p));
  });
  if (middle) out.push(arrow(4, middle.dir, middle.gust, middle.at));
  return { type: 'FeatureCollection', features: out };
}

// ---- several models at one point ----
export const MODELS = { ecmwf_ifs: 'ECMWF', gfs_seamless: 'GFS', icon_seamless: 'ICON', gem_seamless: 'GEM', ncep_rrfs_north_america: 'RRFS' };
export function pointUrl(lon, lat, metres, models = Object.keys(MODELS)) {
  return `${API}?${new URLSearchParams({ latitude: lat.toFixed(3), longitude: lon.toFixed(3), elevation: String(Math.round(metres)),
    hourly: 'temperature_2m,snowfall,wind_gusts_10m,cloud_cover', models: models.join(','), forecast_days: '6', ...UNITS })}`;
}

/** Days with each model's snow, top gust and temperature range, plus how well the models agree. */
export function parsePoint(json, models = Object.keys(MODELS)) {
  const { time } = json.hourly, days = [];
  for (let d = 0; (d + 1) * 24 <= time.length; d++) {
    const rows = [];
    for (const m of models) {
      const get = (name) => (json.hourly[`${name}_${m}`] ?? []).slice(d * 24, d * 24 + 24).filter((x) => x !== null && x !== undefined);
      const snow = get('snowfall'), gust = get('wind_gusts_10m'), temp = get('temperature_2m');
      if (snow.length < 22 || temp.length < 22) continue; // this model does not reach this day
      rows.push({ model: MODELS[m], snow: snow.reduce((a, b) => a + b, 0), gust: gust.length ? Math.max(...gust) : null, low: Math.min(...temp), high: Math.max(...temp) });
    }
    if (rows.length) days.push({ time: time[d * 24] * 1000, rows, ...agreement(rows) });
  }
  if (!days.length) throw new Error('No model data for this point');
  return days;
}
const mid = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length >> 1; return s.length % 2 ? s[n] : (s[n - 1] + s[n]) / 2; };
export function agreement(rows) {
  const snow = rows.map((r) => r.snow), gust = rows.map((r) => r.gust).filter((g) => g !== null);
  const range = (a) => (a.length ? [Math.min(...a), Math.max(...a)] : null), s = range(snow), g = range(gust);
  const spread = s[1] - s[0], windSpread = g ? g[1] - g[0] : 0, m = mid(snow);
  const agree = rows.length < 2 ? 'One model' : spread >= Math.max(6, m) || windSpread >= 35 ? 'Split' : spread <= Math.max(2, m * 0.5) && windSpread <= 15 ? 'Agree' : 'Mixed';
  return { agree, snow: s, midSnow: m, gust: g, low: Math.min(...rows.map((r) => r.low)), high: Math.max(...rows.map((r) => r.high)) };
}
export async function loadPoint(lon, lat, metres) {
  const key = `pt-${lon.toFixed(2)}-${lat.toFixed(2)}`, all = Object.keys(MODELS);
  try { return await saved(key, pointUrl(lon, lat, metres), (j) => parsePoint(j)); }
  catch (e) { // RRFS is the newest model: if the request fails with it, try the other four
    if (!/ 400$/.test(e.message)) throw e;
    const four = all.slice(0, 4);
    return saved(key, pointUrl(lon, lat, metres, four), (j) => parsePoint(j, four));
  }
}
