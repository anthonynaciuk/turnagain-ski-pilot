import * as maplibregl from '../vendor/maplibre-gl.mjs';
import contour from '../vendor/maplibre-contour.mjs';
import { LONGEST, margin } from './route.js';
import * as T from './terrain.js';
import * as Wx from './weather.js';
import * as Av from './avalanche.js';
import * as Land from './landcover.js';
import * as Plan from './plan.js';
import * as Sheets from './sheets.js';
import './safety.js';
import { $, el } from './dom.js';
import * as Store from './store.js';
import { ALL_VIEW, AREA, ASSUMED_BANDS, BANDS_FT, DETAIL, MAP_BOUNDS, REGIONAL, REGIONS, REVELSTOKE, TOWNS, cellsIn, detailed, inArea, middle, plainAt, regionAt } from './regions.js';
import * as Diy from './diy.js';
import * as Predict from './predict.js';
import { openShare } from './share.js';
import * as Saved from './saved.js';
import * as Offline from './offline.js';
import { offerIntro } from './intro.js';
import { WIND, addSymbols, buildStyle, fillLegend, tint } from './style.js';

/** The places to jump to: the forecast areas, plus the personal DIY areas unless those are switched off. */
const PLACES = Diy.isOn() ? [...REGIONS, ...Diy.DIY] : REGIONS;
const empty = { type: 'FeatureCollection', features: [] };
const feature = (properties, type, coordinates) => ({ type: 'Feature', properties, geometry: { type, coordinates } });
/** The passes with their sky at the picked hour, and a few towns to steer by. */
const areasWith = (sky = []) => ({ type: 'FeatureCollection', features: [
  ...PLACES.map((r, i) => feature({ id: r.id, name: r.diy ? `DIY ${r.name}` : r.name, diy: r.diy ? 1 : 0, sky: sky[i] ?? '' }, 'Point', middle(r))),
  ...Object.entries(TOWNS).map(([town, at]) => feature({ town }, 'Point', at))] });
/** Every area at once: what the app opens on (no weather layer), and where Clouds and "All areas" go. */
const everywhere = Diy.isOn() ? [[-151.0, 59.6], ALL_VIEW[1]] : ALL_VIEW, around = { top: 100, bottom: 40, left: 58, right: Diy.isOn() ? 98 : 58 };

maplibregl.addProtocol('slope', T.slopeProtocol);
const wxCanvas = el('canvas', { width: 256, height: 256 });
contour.workerUrl = T.fixedWorker(contour.workerUrl);
const wetCanvas = el('canvas', { width: 2, height: 2 }), skyCanvas = el('canvas', { width: 256, height: 256 }), skyCorners = Wx.skyGrid(MAP_BOUNDS, []).corners;
const dem = new contour.DemSource({ url: T.TILE_URL, encoding: 'terrarium', maxzoom: 14, worker: true, cacheSize: 120, timeoutMs: 30000 });
dem.setupMaplibre(maplibregl);
const LINES = {
  multiplier: 3.28084, // feet; [thin, bold] by zoom
  thresholds: { 9: [500, 1000], 11: [200, 1000], 12: [100, 500], 13: [50, 250], 14: [40, 200], 15: [20, 100] }
}, contourUrl = dem.contourProtocolUrl(LINES);

// Revelstoke's own elevation tiles, drawn by a second set of the same layers
const demBC = new contour.DemSource({ url: T.TILE_URL, encoding: 'terrarium', maxzoom: T.BASE_Z, worker: true, cacheSize: 80, timeoutMs: 30000, id: 'dem-bc' });
demBC.setupMaplibre(maplibregl);
const bc = { bounds: REVELSTOKE.bounds, demUrl: demBC.sharedDemProtocolUrl, contourUrl: demBC.contourProtocolUrl(LINES) };
const map = new maplibregl.Map({
  container: 'map', bounds: everywhere, fitBoundsOptions: { padding: around }, maxBounds: MAP_BOUNDS, minZoom: 5.3, maxZoom: 17,
  dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: false,
  style: buildStyle({ wetCanvas, bounds: MAP_BOUNDS.flat(), demUrl: dem.sharedDemProtocolUrl, contourUrl, wxCanvas, wxCorners: skyCorners, skyCanvas, skyCorners, areas: areasWith(), empty, diy: Diy.isOn() ? Diy.circles() : empty, diyCanvas: Diy.fillCanvas, diyCorners: Diy.fillCorners, bc })
});
map.touchZoomRotate.disableRotation();
map.keyboard.disableRotation();
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-left');
map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
map.once('idle', () => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));
map.on('error', (e) => console.warn('Map:', e.error?.message ?? e));
fillLegend($('legend'));
map.once('style.load', () => addSymbols(map));
const styled = new Promise((ok) => map.once('style.load', ok)), loaded = new Promise((ok) => map.once('load', ok)); // 'load' waits for the terrain; the danger areas do not
let areasUp; const areasShown = Promise.race([new Promise((ok) => { areasUp = ok; }), new Promise((ok) => setTimeout(ok, 3000))]); // weather loads after them
$('s-close').onclick = () => $('sheet').close();
$('sheet').addEventListener('click', (e) => { if (e.target === $('sheet')) $('sheet').close(); });

let sky = null, grid = null, danger = null, route = null, kind = null; // no weather layer until one is tapped
const center = () => { const c = map.getCenter(); return [c.lng, c.lat]; };
const regional = () => !plain && map.getZoom() < REGIONAL;
let plain = null; // the map-only region on screen, if any
/** Changes between the Alaska map and a map-only region. The controls for danger and weather go away there. */
function enter(r) {
  if (plain === r) return;
  plain = r;
  if (pins.length) $('clear').onclick();
  if (r) kind = null;
  document.body.classList.toggle('plain', !!r);
  map.setMaxBounds(r ? [r.bounds.slice(0, 2), r.bounds.slice(2)] : MAP_BOUNDS);
  showWeather();
}
const skyHour = () => Math.max(0, sky.times.findLastIndex((t) => t <= picked()));
/** Weather at the middle of the map: the finer grid inside the test area, the coarse one everywhere else. */
const atCenter = () => {
  const at = center();
  if (grid && sky) { const w = Wx.spotAt(sky, skyHour(), grid, +$('hour').value, ...at); return w && { at, ...w }; }
  return grid && inArea(...at) ? { at, ...Wx.weatherAt(grid, +$('hour').value, ...at) } : null;
};
const picked = () => (plain ? null : grid?.times[+$('hour').value]) ?? Date.now();

// ---- trails, water, names and trees, loaded cell by cell as you move ----
const fill = (id, lists) => map.getSource(id).setData({ type: 'FeatureCollection', features: lists.flat() });
Land.overview().then(async (fc) => { await loaded; map.getSource('over').setData(fc); }).catch((e) => console.warn('Base map:', e));
const KEEP = 12, onMap = new Map(); // cells drawn now, least recently used first
async function showGround() {
  if (map.getZoom() < DETAIL - 0.2) return;
  const b = map.getBounds(), view = cellsIn([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
  let changed = false;
  await Promise.all(view.map(async (c) => {
    const id = c.join('-'), seen = onMap.get(id);
    onMap.delete(id);
    onMap.set(id, seen ?? null);
    if (seen !== undefined) return;
    showForest(c).catch((e) => console.warn('Forest:', e));
    try { onMap.set(id, await Land.groundOf(c)); changed = true; } catch (e) { onMap.delete(id); console.warn('Base map:', e); }
  }));
  for (const id of onMap.keys()) {
    if (onMap.size <= Math.max(KEEP, view.length)) break;
    onMap.delete(id);
    if (map.getSource(`forest-${id}`)) { map.removeLayer(`forest-${id}`); map.removeSource(`forest-${id}`); }
  }
  if (changed) for (const k of ['roads', 'water', 'places']) fill(k, [...onMap.values()].filter(Boolean).map((g) => g[k]));
}
async function showForest(c) {
  const f = await Land.forestLayer(c), id = `forest-${c.join('-')}`;
  if (!onMap.has(c.join('-')) || map.getSource(id)) return;
  map.addSource(id, { type: 'canvas', animate: false, ...f });
  map.addLayer({ id, type: 'raster', source: id, minzoom: DETAIL - 0.5, paint: { 'raster-fade-duration': 0 } }, 'water');
}

// ---- avalanche forecast for the zone under the map center ----
let zoneJob = 0, sheetFor = null;
$('sheet').addEventListener('close', () => { sheetFor = null; });
async function loadDanger() {
  const { fc, sample, savedAt } = await Av.loadZones(), region = regionAt(...center())?.zone;
  // An official zone always wins. Without the live outlines the app cannot tell, so there is no DIY rating either.
  const own = !sample && !Av.zoneOn(fc, center(), region) ? Diy.diyAt(...center()) : undefined;
  const f = own ? null : Av.pickZone(fc, center(), region), id = f ? +f.id : null;
  if (danger && !own && !danger.diy && danger.zone?.id === id) return showDanger();
  const job = ++zoneJob;
  if (own) {
    if (danger?.diy !== own) danger = { zone: null, diy: own };
    showDanger();
    showFlags();
    const est = (await Diy.loadArea(own.id));
    if (job === zoneJob) { danger.est = est; showDanger(); if ($('sheet').open && sheetFor === danger) Sheets.diySheet({ ...danger, time: picked(), retry: () => showOwn(own, true) }); }
    return;
  }
  danger = f ? { zone: Av.readZone(f), sample, savedAt, region: REGIONS.find((r) => r.center === f.properties.center_id) } : { zone: null };
  showDanger();
  showFlags();
  if (!f || sample) return;
  const mine = danger;
  mine.loading = true;
  try { mine.product = await Av.loadProduct(mine.zone.center, id); mine.zone = Av.withText(mine.zone, mine.product); } catch (e) { console.warn(e); mine.failed = true; }
  mine.pred = await Predict.forZone(mine.zone, mine.product);
  mine.loading = false;
  if (job === zoneJob) { showDanger(); showFlags(); }
  if ($('sheet').open && sheetFor === mine) Sheets.dangerSheet({ ...mine, time: picked() }); // opened before the forecast arrived
}
const savedText = (t) => new Date(t).toLocaleString('en-US', { timeZone: Wx.TZ, weekday: 'short', ...(Date.now() - t > 72e6 && { month: 'short', day: 'numeric' }), hour: 'numeric', minute: '2-digit' }); // with the date once it is not today’s
function showDanger() {
  const { zone: z, sample, product } = danger, pill = $('danger'), [icon, text] = pill.children;
  const { loading } = danger;
  let status = 'No forecast here', full = 'No avalanche forecast here';
  const mine = danger.diy && danger.est?.at(picked());
  if (danger.diy) {
    status = !danger.est ? 'DIY: loading…' : mine ? `DIY: ${Av.LEVELS[mine.level]}${mine.level === 1 ? ' (new snow, wind)' : ''}` : 'DIY: no rating';
    full = `${danger.diy.name}, personal DIY estimate, not a forecast. ${status}`;
  }
  const t = picked(), guess = danger.pred?.at(t), later = z && !sample && t > Date.now() + Plan.HOUR ? Av.levelAt(z, product, t) : 0;
  if (guess) { status = `DIY prediction: ${Av.LEVELS[guess.level]}`; full = `${z.name}, personal DIY prediction, not a forecast. ${Av.LEVELS[guess.level]}`; }
  else if (z && !sample && t > Date.now() + Plan.HOUR && !later) { status = 'No rating for this time'; full = `${z.name}: no danger rating for this time`; }
  else if (z) {
    status = z.label; full = `${z.label} avalanche danger`;
    if (sample) full = status = `SAMPLE, not a forecast: ${z.label}`;
    else if (!z.current) full = status = product?.expires && +product.expires < Date.now() ? 'Forecast expired' : loading ? 'Loading…' : product?.type === 'summary' ? 'Summary, no rating' : 'No danger rating';
    if (later && product?.expires && t >= +product.expires) { status = `${Av.LEVELS[later]} · outlook`; full = `${Av.LEVELS[later]}, the center’s outlook for the next day`; }
    if (z.fromText) { status += ' (from text)'; full += ', read from the written summary'; }
    if (z.warning && !sample) { status += ' · Avalanche warning'; full += ', avalanche warning'; }
  }
  const old = danger.savedAt ?? product?.savedAt;
  if (z && old) { status += ` · saved ${savedText(old)}`; full += `, saved ${savedText(old)}, no connection to the forecast service`; }
  text.textContent = status;
  pill.setAttribute('aria-label', full);
  pill.classList.toggle('diy', !!danger.diy || !!guess);
  pill.classList.toggle('not-current', !danger.diy && (!!guess || !z?.current || !!sample || !!z.fromText));
  icon.replaceChildren(danger.diy || guess ? Sheets.diyRose(danger.diy ? mine : guess, 34) : Sheets.dangerRose({ ...danger, time: t }, 34));
  pill.disabled = !z && !danger.diy;
  pill.hidden = regional(); // zoomed out there is no one zone to rate
}
$('danger').onclick = () => { if (danger?.diy) showOwn(danger.diy); else if (danger?.zone) { sheetFor = danger; Sheets.dangerSheet({ ...danger, time: picked() }); } };

// ---- weather layers and the time slider ----
/** Hours of snow the layer adds up from the slider's time: 24, or fewer where the forecast ends. */
const ahead = () => Math.min(24, grid.times.length - 1 - +$('hour').value);
const along = (f) => `calc(11px + ${f} * (100% - 22px))`; // where the slider's handle sits at a share of its range
Wx.SNOW_MARKS.forEach((m, i, a) => { const b = el('b', i === a.length - 1 ? `${m}+` : `${m}`); b.style.left = `${Math.max(2.5, (100 * i) / a.length)}%`; $('snow-legend').lastElementChild.append(b); });
$('snow-legend').lastElementChild.style.background = Wx.snowGradient();
function showAhead() {
  const on = kind === 'snow', s = $('hour'), n = ahead(), range = s.max - s.min, from = (s.value - s.min) / range;
  $('snow-legend').hidden = !on;
  $('ahead').hidden = !on || !n;
  if (!on) return;
  $('ahead').style.left = along(from);
  $('ahead').style.width = `calc(${n / range} * (100% - 22px))`;
  $('snow-legend').firstElementChild.textContent = n === 24 ? 'Snow in the next 24 hours, inches' : n ? `Snow in the next ${n} hours, inches (the forecast ends there)` : 'The forecast ends here';
}
function readout() {
  const g = grid, i = +$('hour').value;
  if (!g) return;
  $('when').textContent = new Date(g.times[i]).toLocaleString('en-US', { timeZone: Wx.TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric' }) + (g.savedAt ? ` · forecast saved ${savedText(g.savedAt)}` : '');
  const w = atCenter(), text = w && { cloud: `${Wx.skyWord(w.cloud)} · ${Math.round(w.cloud)}% cloud`, snow: `${w.snowNext < 1 ? w.snowNext.toFixed(1) : Math.round(w.snowNext)} in snow, next ${ahead()} h`, wind: `${Wx.compass(w.dir)} ${Math.round(w.wind)}, gusts ${Math.round(w.gust)} mph` }[kind ?? 'cloud'];
  $('wx-now').textContent = regional() ? (sky?.sample || g.sample ? 'SAMPLE weather, not real' : 'Forecast here ›') : w ? `${g.sample || sky?.sample ? 'SAMPLE · ' : ''}${text} ›` : 'Forecast here ›';
}
/** The + in the middle of the map, with the value of the layer that is on, at that spot and the slider's time. */
const plus = el('div', { id: 'plus', hidden: true }, el('b', '+'), el('span', { role: 'status' }));
$('map').append(plus);
function showPlus() {
  plus.hidden = !kind || (kind === 'cloud' && !regional());
  if (plus.hidden) return;
  const w = grid && atCenter(), n = grid && ahead(), label = plus.lastElementChild, snow = w?.snowNext;
  label.textContent = !grid ? 'Loading…' : !w ? (sky ? 'No forecast here' : 'Loading…') : `${grid.sample || sky?.sample ? 'SAMPLE · ' : ''}${{ cloud: `${Math.round(w.cloud)}% cloud`,
    snow: n ? `${snow < 0.1 ? 'No snow' : `${snow < 3 ? snow.toFixed(1) : Math.round(snow)} in snow`}, next ${n} h` : 'The forecast ends here', wind: `${Wx.compass(w.dir)} ${Math.round(w.wind)} mph, gusts ${Math.round(w.gust)}` }[kind]}`;
}
function showWeather() {
  showPlus();
  showSlope();
  if (!grid) return;
  readout();
  showAhead();
  if (regional() && !pins.length) sayRegional();
  showSky();
  const patch = !!sky && (kind === 'snow' || kind === 'wind');
  map.setLayoutProperty('weather', 'visibility', patch ? 'visible' : 'none');
  for (const [id] of WIND) map.setLayoutProperty(id, 'visibility', kind === 'wind' ? 'visible' : 'none');
  if (patch) {
    Wx.drawLayer(wxCanvas, kind, sky, skyHour(), grid, +$('hour').value);
    const src = map.getSource('weather');
    src.play(); src.pause(); // uploads the canvas once, without redrawing every frame
  }
  showWind();
  map.triggerRepaint();
}
const showWind = () => { if (grid && kind === 'wind') map.getSource('wind').setData(Wx.windArrows(grid, +$('hour').value, sky, sky && skyHour(), atCenter())); };
let slopeOn = true;
/** Slope shading steps aside while Snow is on, and comes back after it. */
function showSlope() {
  const on = slopeOn && kind !== 'snow';
  $('t-slope').setAttribute('aria-pressed', on);
  for (const id of ['slope', 'slope-bc']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
}
/** Clouds are for choosing an area, so they show only when zoomed out. */
function showSky() {
  const far = regional(), on = kind === 'cloud' && far;
  $('legend').hidden = far || $('t-slope').getAttribute('aria-pressed') !== 'true';
  $('sky-legend').hidden = !on;
  for (const o of document.querySelectorAll('[data-wx]')) o.setAttribute('aria-pressed', o.dataset.wx === kind && (kind !== 'cloud' || far));
  if (!sky) return;
  const h = skyHour();
  map.setLayoutProperty('sky', 'visibility', kind === 'cloud' ? 'visible' : 'none');
  map.getSource('areas').setData(areasWith(on ? Wx.skyAt(sky, h) : []));
  tint(map, on, kind === 'snow');
  if (!on) { map.setLayoutProperty('wet', 'visibility', 'none'); return; }
  Wx.drawSky(skyCanvas, sky, h, grid, +$('hour').value);
  const src = map.getSource('sky');
  src.play(); src.pause();
  showWet(h);
}
/** Snow dots and rain strokes keep their size on the screen, so they are drawn for the view and a margin around it, again after each move. */
function showWet(h) {
  const world = 512 * 2 ** map.getZoom(), box = $('map').getBoundingClientRect(), pad = 0.15, c = map.getCenter(), w = box.width * (1 + 2 * pad), tall = box.height * (1 + 2 * pad);
  const x = ((c.lng + 180) / 360) * world - w / 2, y = (T.latToY(c.lat, 0) / 256) * world - tall / 2, lon = (px) => (px / world) * 360 - 180, lat = (py) => T.yToLat((py / world) * 256, 0);
  const wet = Wx.drawWet(wetCanvas, sky, h, grid, +$('hour').value, { x, y, w, h: tall, world }, Math.min(2, devicePixelRatio || 1)), src = map.getSource('wet');
  map.setLayoutProperty('wet', 'visibility', wet ? 'visible' : 'none');
  if (!wet) return;
  src.setCoordinates([[lon(x), lat(y)], [lon(x + w), lat(y)], [lon(x + w), lat(y + tall)], [lon(x), lat(y + tall)]]);
  src.play(); src.pause();
}
if (Diy.isOn()) Diy.loadDiy(); // first in line: it is small, and the big grids can use up the free limit
Predict.load();
const wideWeather = areasShown.then(() => Wx.loadSky(MAP_BOUNDS, [...REGIONS, ...Diy.DIY].map(middle))) /* always all of them, so that the DIY switch costs no new weather */;
wideWeather.then(async (s) => { await loaded; sky = s; showWeather(); });
const goRegional = () => { enter(null); map.fitBounds(everywhere, { duration: 0, padding: around }); };
const weather = areasShown.then(() => Wx.loadGrid(AREA));
async function startWeather() {
  const g = await weather;
  await loaded;
  const slider = $('hour'), last = g.times.length - 1;
  grid = g;
  slider.min = g.first;
  slider.max = last;
  slider.value = Math.max(g.first, g.times.findLastIndex((t) => t <= Date.now()));
  slider.disabled = false;
  $('days').replaceChildren();
  for (let i = g.first; last - i >= 12; i += 24) { // the feed starts at Alaska midnight
    const s = el('span', i > g.first ? new Date(g.times[i] + 12 * 36e5).toLocaleDateString('en-US', { timeZone: Wx.TZ, weekday: 'short', day: 'numeric' }) : 'Today');
    s.onclick = () => { slider.value = i > g.first ? Math.min(last, i + 12) : Math.max(g.first, g.times.findLastIndex((t) => t <= Date.now())); moved(); }; // noon that day
    s.style.left = along((i - g.first) / (last - g.first));
    $('days').append(s);
  }
  showVia();
  moved();
}
/** Everything that follows the slider: clouds, snow, wind and danger, official and DIY. */
function moved() {
  showWeather(); showFlags(); paintZones(); paintOwn(); if (danger) showDanger();
  for (const b of $('jump').children) b.setAttribute('aria-pressed', +$('hour').value === hourAhead(+b.dataset.h));
}
const hourAhead = (h) => Math.max(grid.first, grid.times.findLastIndex((t) => t <= Date.now() + h * Plan.HOUR));
$('hour').addEventListener('input', moved);
for (const b of $('jump').children) b.onclick = () => { $('hour').value = hourAhead(+b.dataset.h); moved(); };
$('b-diy').onclick = () => Sheets.diyAbout();
$('b-plain').onclick = () => Sheets.plainSheet();
for (const b of document.querySelectorAll('[data-wx]')) b.onclick = () => {
  if (b.dataset.wx === 'cloud' && !regional()) { kind = 'cloud'; goRegional(); }
  else kind = kind === b.dataset.wx ? null : b.dataset.wx;
  showWeather();
};
$('t-slope').onclick = () => {
  if (kind === 'snow') { kind = null; slopeOn = true; } // one or the other: they share yellow, orange and red
  else slopeOn = !slopeOn;
  showWeather();
  showSky();
};
$('wx-now').onclick = async () => {
  const [lon, lat] = center();
  let metres = 0;
  try { metres = (await T.heightWindow(Math.floor(T.lonToX(lon, 13)), Math.floor(T.latToY(lat, 13)), 1, 1))[0]; }
  catch { $('wx-now').textContent = 'No connection'; return; }
  Sheets.pointSheet({ lon, lat, metres });
};

// ---- moving between areas ----
const pick = $('region');
pick.append(el('option', { value: 'all' }, 'All areas'), ...[...REGIONS, REVELSTOKE].map((r) => el('option', { value: r.id }, r.name)), ...PLACES.filter((r) => r.diy).map((r) => el('option', { value: r.id }, `DIY · ${r.name}`)), el('option', { value: '', disabled: true, hidden: true }, 'Go to area'));
const goTo = (r) => { enter(r.plain ? r : null); map.fitBounds(r.view, { duration: 0 }); };
pick.onchange = () => { const r = [...PLACES, REVELSTOKE].find((x) => x.id === pick.value); if (r) { goTo(r); if (r.official) showOwn(r); /* its own card, since the map shows the official danger there */ } else if (pick.value === 'all') goRegional(); };
const sayRegional = () => say('Where to ski?', `${{ cloud: 'Whiter is thicker cloud. Dots are snow, blue light to green heavy. Gray strokes are rain.', snow: 'Blue, green, yellow, orange, red, violet: least to most snow. Danger shows as outlines.', wind: 'Teal to purple is stronger gusts.' }[kind] ?? 'Outlines show avalanche danger.'} Tap the map to zoom in there.`);
function arrive() {
  const far = regional(), at = center(), off = (q) => { const [x, y] = middle(q); return Math.hypot((x - at[0]) * 0.49, y - at[1]); };
  const r = (!far && [regionAt(...at), Diy.diyAt(...at)].filter(Boolean).sort((a, b) => off(a) - off(b))[0]) || null;
  showGround();
  if (plain) {
    pick.value = plain.id;
    if (!pins.length) say('Tap the map to set your start', START_TEXT);
    return showSky();
  }
  showZones();
  pick.value = far ? 'all' : r?.id ?? '';
  if (!pins.length) far ? sayRegional() : say('Tap the map to set your start', START_TEXT);
  readout();
  if (grid) showSky();
  showWind();
  loadDanger().catch((e) => { console.warn(e); $('danger').lastElementChild.textContent = 'Danger unavailable'; });
}

// ---- official forecast zones, colored by danger, while zoomed out ----
let outlines = null, asked = false, savedAt = null, checking = true;
const CENTERS = new Set(REGIONS.map((r) => r.center));
$('zone-legend').append(el('b', 'Danger'), el('div', Av.COLORS.slice(1).map((c, i) => { const e = el('i'); e.style.background = c; if (i === 4) e.style.outline = '1px solid #fff'; return e; })), (() => { const e = el('i'); e.style.background = Av.COLORS[0]; return e; })(), 'none', Diy.isOn() && el('span', { id: 'zone-own' }, '- - DIY'), el('span', { id: 'zone-when', hidden: true }));
function paintZones() {
  const on = regional() && !!outlines;
  $('zone-legend').hidden = !on && !(regional() && Diy.isOn());
  $('zone-when').hidden = !on || !savedAt;
  if (savedAt) $('zone-when').textContent = `Saved ${savedText(savedAt)}, ${checking ? 'updating…' : 'could not update'}`;
  if (!on || !map.getSource('zones')) return;
  map.getSource('zones').setData({ type: 'FeatureCollection', features: outlines.map(({ f, zone, product, pred }) => {
    const guess = pred?.at(picked()), n = guess ? guess.sunny : Av.levelAt(zone, product, picked());
    return { type: 'Feature', properties: { id: zone.id, level: n, ...(guess && { own: 1 }), color: Av.COLORS[n], line: n === 5 ? '#fff' : n ? Av.COLORS[n] : '#dfe6ec' }, geometry: f.geometry };
  }) });
  areasUp();
}
const outlined = (fc) => { const all = fc.features.filter((f) => f.geometry && CENTERS.has(f.properties.center_id)).map((f) => ({ f, zone: Av.readZone(f) })); return all.length ? all : null; };
/** Before the live answer: the last visit's outlines and ratings, marked with their time. Expired ratings are gray. */
Av.savedZones().then(async (old) => {
  await styled;
  if (!old || !checking) return;
  outlines = outlined(old.json); savedAt = old.at;
  paintZones();
  ground(old.json);
}).catch((e) => console.warn('Saved zones:', e));
/** Outlines and overall ratings come in one file. The full forecasts add the next-day outlook and levels given in words. */
async function loadOutlines() {
  const { fc, sample, savedAt: old } = await Av.loadZones();
  checking = false;
  if (old) asked = false;
  if (sample) { asked = false; return; } // never color the map from made-up ratings; try again on the next move
  outlines = outlined(fc); savedAt = old ?? null;
  if (!outlines) return;
  await styled;
  paintZones();
  await Promise.all(outlines.map(async (o) => {
    try { o.product = await Av.loadProduct(o.zone.center, o.zone.id); o.zone = Av.withText(o.zone, o.product); } catch (e) { console.warn('Forecast zone:', e); }
    o.pred = await Predict.forZone(o.zone, o.product);
  }));
  paintZones();
}
// The DIY areas in the same colors: the highest level on any aspect at the slider's time, gray without a rating.
let own = null, ownFrom = '', painted = '', again = 0;
const fresh = new Map(); // the estimates so far
/** Which ground is DIY and which is official. Until the real outlines are known (`own`), there is no DIY rating anywhere. */
function ground(fc) {
  const zones = fc.features.filter((f) => f.geometry && (f.properties.state ?? 'AK') === 'AK'), key = JSON.stringify(zones.map((f) => [f.id, f.geometry]));
  markOfficial(fc);
  if (key !== ownFrom) { ownFrom = key; own = Diy.owners(zones); painted = ''; }
  paintOwn();
}
async function loadOwn() {
  const all = Diy.loadDiy(), parts = Diy.DIY.map((a) => Diy.loadArea(a.id).then((est) => { fresh.set(a.id, est); paintOwn(); })); // colored one by one, as each comes in
  const { fc, sample } = await Av.loadZones();
  await styled;
  if (!sample) ground(fc);
  await Promise.all([all, ...parts]);
  clearTimeout(again);
  if (Diy.troubled() && Diy.troubled() < 4) again = setTimeout(() => loadOwn().then(() => { if (danger?.diy) { danger.est = own ? fresh.get(danger.diy.id) : undefined; showDanger(); } }), 7e4); // the limit is per minute
}
/** Notes which stations stand inside an official zone, so that their cards can say so. */
const markOfficial = (fc) => { for (const a of Diy.DIY) a.official = fc.features.find((f) => f.geometry && Av.contains(f.geometry, a.at))?.properties.name; };
/** Opens a DIY area's card: at once, then again when its data is in. */
async function showOwn(area, again = false) {
  const token = sheetFor = { diy: area }, show = (est) => { if (sheetFor === token) Sheets.diySheet({ diy: area, est, time: picked(), retry: () => showOwn(area, true) }); };
  Sheets.diySheet({ diy: area, est: null, time: picked() });
  try {
    const { fc, sample } = await Av.loadZones();
    if (!sample) markOfficial(fc);
    if (sample) return show({ area, why: 'The map of official forecast zones could not be read, so the app cannot tell whether an official forecast covers this ground.', at: () => null });
    const est = await Diy.loadArea(area.id, again);
    show(est);
    if (danger?.diy === area) { danger.est = est; showDanger(); }
    loadOwn();
  } catch (e) { console.warn('DIY areas:', e); show({ area, why: 'Something went wrong while loading.', at: () => null }); }
}
/** The station a tap is on or right beside, if any. */
function stationAt(point, reach) {
  if (!Diy.isOn()) return undefined;
  const far = (a) => Math.min(...Diy.spots(a).map((q) => { const p = map.project(q.at); return Math.hypot(p.x - point.x, p.y - point.y); }));
  return Diy.DIY.filter((a) => far(a) <= reach).sort((a, b) => far(a) - far(b))[0];
}
function paintOwn() {
  if (!Diy.isOn() || !own || !map.getSource('diy')) return;
  const level = new Map(Diy.DIY.map((a) => { const h = fresh.get(a.id)?.at(picked()); return [a.id, h ? h.sunny : 0]; })), key = [...level.values()].join();
  if (key === painted) return;
  painted = key;
  const colorOf = (id) => { const n = level.get(id); return { level: n, color: Av.COLORS[n], line: n === 5 ? '#fff' : n ? Av.COLORS[n] : '#dfe6ec' }; };
  map.getSource('diy').setData(Diy.circles(colorOf));
  Diy.drawFill(own, colorOf);
  map.setLayoutProperty('diy-fill', 'visibility', 'visible');
  const src = map.getSource('diy-fill');
  src.play(); src.pause();
}
function showZones() {
  if (Diy.isOn()) loadOwn().catch((e) => console.warn('DIY areas:', e));
  if (regional() && !asked) { asked = true; loadOutlines().catch((e) => { asked = false; console.warn('Forecast zones:', e); }); }
  paintZones();
}

// ---- up-track ----
const worker = new Worker(new URL('./route-worker.js', import.meta.url), { type: 'module' });
const pins = [];
let job = 0, adding = false; // whether the next tap sets a middle point
const MIDDLES = 3, vias = []; // optional middle points, in the order the line takes them

let said = [], open = false; // the card's last words, and whether the person opened the full card
/** `short` is the warning in a few words, or '' for none. Giving it means a finished line: the card then folds to its key numbers. */
const say = (title, text = '', warn = '', short = null) => {
  said = [title, text, warn, short];
  $('r-title').textContent = title;
  $('r-text').textContent = text;
  $('r-warn').textContent = warn;
  $('r-short').textContent = `${short ?? ''} ›`;
  fold();
};
/** With a line drawn the map gets the room: the card keeps the numbers, the warning, the actions and the slider. More shows the rest. */
function fold() {
  const [, , warn, short] = said, done = short !== null, brief = done && !open;
  $('panel').classList.toggle('slim', pins.length === 2);
  $('panel').classList.toggle('open', open);
  $('r-text').hidden = brief;
  $('r-warn').hidden = !warn || brief;
  $('r-short').hidden = !short || !brief;
  $('more').hidden = !done;
  $('more').textContent = open ? 'Less' : 'More';
  $('more').setAttribute('aria-expanded', open);
}
$('more').onclick = $('r-short').onclick = () => { open = !open; fold(); };
{ // pull the card up or down, as an alternative to More
  let y0 = null;
  $('panel').addEventListener('touchstart', (e) => { y0 = $('more').hidden || e.target.closest('#wx') ? null : e.touches[0].clientY; }, { passive: true });
  $('panel').addEventListener('touchend', (e) => { const dy = y0 === null ? 0 : e.changedTouches[0].clientY - y0; if (Math.abs(dy) > 30 && open !== dy < 0) { open = dy < 0; fold(); } }, { passive: true });
}
/** Moves the map only if part of a new line is off the screen or under the controls. */
function showWhole(coords) {
  map.resize(); // the card has just changed size
  const m = $('map').getBoundingClientRect(), top = document.querySelector('header').getBoundingClientRect().bottom - m.top + 16, low = m.height - 58, pts = coords.map((c) => map.project(c));
  if (pts.every((p) => p.x > 18 && p.x < m.width - 18 && p.y > top && p.y < low)) return;
  const lons = coords.map((c) => c[0]), lats = coords.map((c) => c[1]);
  map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: { top: top + 6, bottom: 66, left: 30, right: 30 }, maxZoom: map.getZoom(), duration: 250 });
}
const setRoute = (coords) => map.getSource('route').setData(coords ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } } : empty);
const inWorker = (msg, transfer) => new Promise((ok, bad) => {
  const done = () => { worker.removeEventListener('message', got); worker.removeEventListener('error', fail); };
  const got = ({ data }) => { if (data.id === msg.id) { done(); data.error ? bad(new Error(data.error)) : ok(data.result); } };
  const fail = (e) => { done(); bad(new Error(e.message || 'Worker failed')); };
  worker.addEventListener('message', got);
  worker.addEventListener('error', fail);
  worker.postMessage(msg, transfer);
});

const START_TEXT = 'Then tap your end point. The track prefers trails, roads and low-angle ground.';
$('r-text').textContent = START_TEXT;

/** Ties every part of a line to its own forecast zone and weather, wherever the map is looking. A sample's `zone` is
 *  its place in `zones`, or -1 where no center forecasts. */
async function attach(r) {
  r.zones = [];
  r.diy = [];
  r.plain = plain;
  if (plain) {
    r.grids = {};
    for (const s of r.samples) { s.zone = s.diy = -1; s.bare = !detailed(s.lon, s.lat); }
    const { features } = await (await fetch('data/parks-bc.json')).json();
    r.parks = features.filter((f) => r.samples.some((s) => Av.contains(f.geometry, [s.lon, s.lat]))).map((f) => f.properties.name);
    return;
  }
  const jobs = [Av.loadZones().then(async ({ fc, sample, savedAt }) => {
    const seen = new Map();
    for (const s of r.samples) {
      const f = Av.zoneOn(fc, [s.lon, s.lat], regionAt(s.lon, s.lat)?.zone);
      if (f && !seen.has(f)) { seen.set(f, r.zones.length); const id = +f.id; r.zones.push({ zone: Av.readZone(f), bands: BANDS_FT[id] ?? BANDS_FT[2815], assumed: ASSUMED_BANDS.has(id) || !BANDS_FT[id], sample, savedAt }); }
      s.zone = f ? seen.get(f) : -1;
      const own = f || sample ? undefined : Diy.diyAt(s.lon, s.lat);
      if (own && !r.diy.some((d) => d.area === own)) r.diy.push({ area: own });
      s.diy = own ? r.diy.findIndex((d) => d.area === own) : -1;
    }
    if (r.diy.length) { const all = await Diy.loadDiy(); for (const d of r.diy) d.est = all.get(d.area.id); }
    if (!sample) await Promise.all(r.zones.map(async (z) => {
      try { z.product = await Av.loadProduct(z.zone.center, z.zone.id); z.zone = Av.withText(z.zone, z.product); } catch (e) { z.failed = true; console.warn(e); }
      z.pred = await Predict.forZone(z.zone, z.product);
    }));
  })];
  for (const s of r.samples) { s.far = !inArea(s.lon, s.lat); s.bare = !detailed(s.lon, s.lat); }
  r.grids = {};
  if (r.samples.some((s) => !s.far)) jobs.push(weather.then((g) => { r.grids.near = g; }));
  if (r.samples.some((s) => s.far)) jobs.push(wideWeather.then((g) => { r.grids.far = g; }));
  for (const x of await Promise.allSettled(jobs)) if (x.reason) console.warn('Line data:', x.reason);
}
function showFlags() {
  $('r-more').hidden = !route;
  if (!map.getSource('flags')) return;
  const features = [];
  if (route) {
    const s = route.samples, line = (kind, p) => { const c = s.slice(p.from, p.to + 1).map((q) => [q.lon, q.lat]); if (c.length > 1) features.push({ type: 'Feature', properties: { kind }, geometry: { type: 'LineString', coordinates: c } }); };
    const flags = Sheets.terrainFlags(route);
    flags.find((f) => f.key === 'above')?.parts.forEach((p) => line('above', p));
    flags.find((f) => f.key === 'face')?.parts.forEach((p) => line('face', p));
    Sheets.lineZones(route, picked()).forEach((z) => z.problems.forEach((x) => x.parts.forEach((p) => line('problem', p))));
    $('b-check').textContent = `Check${flags.length ? ` (${flags.length})` : ''}`;
    $('b-check').setAttribute('aria-label', `Line check, ${flags.length} flag${flags.length === 1 ? '' : 's'}`);
  }
  map.getSource('flags').setData({ type: 'FeatureCollection', features });
}
$('b-check').onclick = () => route && Sheets.lineSheet({ route, time: picked() });
$('b-time').onclick = () => route && Sheets.timelineSheet({ route, time: picked() });

/** Middle points: the line goes through them in order. The button adds one with the next tap; tapping a point offers to take it away. */
function showVia() {
  $('jump').hidden = !!plain || !grid || pins.length === 1 || adding; // out of the way while a point is being picked
  $('save').hidden = pins.length !== 1 && !(pins.length === 2 && route);
  $('b-share').hidden = !(pins.length === 2 && route);
  $('save').textContent = pins.length === 1 ? 'Save this place' : 'Save';
  $('via').hidden = pins.length < 2;
  const full = vias.length >= MIDDLES;
  $('via').disabled = full;
  $('via').textContent = full ? `Points ${MIDDLES}/${MIDDLES}` : adding ? 'Cancel' : vias.length ? `Add (${vias.length}/${MIDDLES})` : 'Add point';
  $('via').setAttribute('aria-label', full ? 'All middle points used. Tap one on the map to remove it' : adding ? 'Cancel' : `Add middle point, ${vias.length} of ${MIDDLES} used`);
  fold();
}
let told = []; // what the card said before "tap the map"
$('via').onclick = () => {
  pop?.remove();
  if ((adding = !adding)) { told = said; say('Tap where the line should pass', `${vias.length ? `The track goes through it after point ${vias.length}.` : 'The track will go through that point.'} Later, drag a point to move it or tap it to remove it.`); }
  else say(...told);
  showVia();
};

// ---- saved lines ----
let checked = null; // the last check of every saved line
const checkSaved = async () => {
  const items = Saved.list();
  $('saved-note').hidden = !items.length || pins.length > 0;
  $('saved-note').textContent = `Checking ${items.length} saved…`;
  $('saved-note').classList.remove('good');
  if (!items.length) { checked = []; return; }
  try { checked = await Saved.checkAll({ near: weather, far: wideWeather }, items); } catch (e) { console.warn('Saved lines:', e); checked = items.map((item) => ({ item, days: [], problem: 'Something went wrong while checking.' })); }
  $('saved-note').textContent = `${Saved.headline(checked)} ›`;
  $('saved-note').classList.toggle('good', checked.some((r) => r.days.some((d) => d.state === 'yes')));
};
const savedSheet = () => {
  const token = sheetFor = { saved: true }, on = { open: showSaved, share: async (item) => { await showSaved(item); toShare = item; }, changed: async () => { checked = null; await checkSaved(); if (sheetFor === token) draw(); } };
  const draw = () => { const y = $('sheet').scrollTop; Saved.savedSheet(checked, on); $('sheet').scrollTop = y; };
  draw();
  if (!checked) checkSaved().then(() => { if (sheetFor === token) draw(); });
};
$('b-saved').onclick = $('saved-note').onclick = savedSheet;
/** A name from the map: the nearest mapped peak or pass within half a mile, or the area. */
async function nameFor([lon, lat]) {
  const near = (p) => Math.hypot((p[0] - lon) * 111320 * Math.cos((lat * Math.PI) / 180), (p[1] - lat) * 111400);
  try {
    const all = (await Promise.all(cellsIn([lon - 0.01, lat - 0.01, lon + 0.01, lat + 0.01]).map(Land.groundOf))).flatMap((g) => g.places.features ?? g.places);
    const [best] = all.filter((f) => f.geometry.type === 'Point' && f.properties.name && ['peak', 'pass'].includes(f.properties.kind)).sort((a, b) => near(a.geometry.coordinates) - near(b.geometry.coordinates));
    if (best && near(best.geometry.coordinates) < 800) return best.properties.name.replace(/\s+/g, ' ');
  } catch (e) { console.warn('Name:', e); }
  return `Line near ${regionAt(lon, lat)?.name ?? Diy.diyAt(lon, lat)?.name ?? plainAt(lon, lat)?.name ?? `${lat.toFixed(2)}, ${lon.toFixed(2)}`}`;
}
$('save').onclick = async () => {
  const lngLat = (p) => { const { lng, lat } = p.getLngLat(); return [+lng.toFixed(5), +lat.toFixed(5)]; }, mine = route, ends = pins.map(lngLat);
  $('save').disabled = true;
  try {
    let item;
    if (ends.length === 1) {
      const [lon, lat] = ends[0], metres = (await T.heightWindow(Math.floor(T.lonToX(lon, 13)), Math.floor(T.latToY(lat, 13)), 1, 1))[0];
      item = { kind: 'place', top: ends[0], metres: Math.round(metres), points: ends };
    } else {
      const s = mine.samples, top = s.reduce((b, p) => (p.elev > b.elev ? p : b)), every = Math.max(1, Math.ceil(s.length / 12)), at = (p) => [+p.lon.toFixed(4), +p.lat.toFixed(4)];
      item = { kind: 'line', ends, vias: vias.map(lngLat), top: at(top), metres: Math.round(top.elev), points: [...s.filter((_, i) => i % every === 0).map(at), at(s.at(-1)), at(top)] };
    }
    const problem = Saved.add({ ...item, name: await nameFor(item.kind === 'line' ? ends[1] : ends[0]) });
    if (problem) return say('Not saved', problem);
    checked = null;
    savedSheet();
  } catch (e) { console.warn(e); say('Not saved', 'Check your connection and try again.'); }
  finally { $('save').disabled = false; }
};
/** Puts a saved line back on the map and works it out again, or the place as a start point. */
async function showSaved(item) {
  $('sheet').close();
  await loaded;
  enter(plainAt(...item.top));
  $('clear').onclick();
  const mid = item.vias ?? (item.via ? [item.via] : []); // lines saved before 26 December 2026 hold one point as `via`
  const all = item.ends ? [...item.ends, ...mid] : [item.top], lo = [0, 1].map((k) => Math.min(...all.map((p) => p[k]))), hi = [0, 1].map((k) => Math.max(...all.map((p) => p[k])));
  map.fitBounds([lo, hi], { duration: 0, maxZoom: 13.5, padding: { top: 130, bottom: 40, left: 50, right: 50 } });
  if (!item.ends) return placePin(item.top);
  mid.forEach(placeVia);
  item.ends.forEach(placePin);
}

// ---- share card ----
let toShare = null; // a saved line to share once it is drawn
/** Only a name the person typed goes on the card. The app's own guess is a place name, which they may not want to post. */
const share = (item) => openShare(maplibregl, () => map.getStyle(), { coords: route.samples.map((p) => [p.lon, p.lat]), stats: route.stats, name: item?.named ? item.name : '' });
$('b-share').onclick = () => route && share();

// ---- offline areas ----
const showKept = () => { if (map.getSource('kept')) map.getSource('kept').setData(navigator.onLine ? empty : { type: 'FeatureCollection', features: Offline.list().filter((a) => a.done).map(({ box: [w, s, e, n] }) => feature({}, 'LineString', [[w, s], [e, s], [e, n], [w, n], [w, s]])) }); };
loaded.then(showKept);
for (const k of ['online', 'offline']) addEventListener(k, showKept);
/** Reads the full forecast of every official zone in the square, so that it is on the phone too. Resolves to the number that failed. */
async function readForecasts([w, s, e, n]) {
  if (plainAt((w + e) / 2, (s + n) / 2)) return 0;
  const { fc, sample } = await Av.loadZones(), at = [w, (w + e) / 2, e].flatMap((x) => [s, (s + n) / 2, n].map((y) => [x, y]));
  if (sample) return 1;
  const zones = new Set(at.map((p) => Av.zoneOn(fc, p, regionAt(...p)?.zone)).filter(Boolean)), got = await Promise.allSettled([...zones].map((f) => Av.loadProduct(f.properties.center_id, +f.id)));
  return got.filter((g) => g.reason || g.value?.savedAt).length;
}
async function offlineSheet(note = '') {
  const token = sheetFor = { offline: true }, areas = Offline.list(), [zones, wx] = await Promise.all([Store.saved('zones'), Store.saved('wx5')]);
  if (sheetFor !== token) return;
  Sheets.offlineSheet({ areas, note, danger: zones?.at, weather: wx?.at, possible: Offline.possible(), far: regional(), busy: Offline.saving(), on: {
    save: (area, status) => {
      const [lon, lat] = center(), want = area ?? { ...Offline.areaAround([lon, lat]), name: regionAt(lon, lat)?.name ?? Diy.diyAt(lon, lat)?.name ?? plain?.name ?? `Around ${lat.toFixed(2)}, ${lon.toFixed(2)}` };
      const tell = (f) => { const t = `Saving… ${Math.floor(f * 100)}%`; status.textContent = `${t} Keep the app open.`; $('b-offline').textContent = f < 1 ? t : 'Offline'; };
      tell(0);
      Offline.save(want, tell).then(async () => { const bad = await readForecasts(want.box).catch(() => 1); return bad ? 'Saved. The avalanche forecast could not be read just now: open the app again with signal before you go.' : ''; }, (e) => { console.warn('Offline:', e); return e.name === 'QuotaExceededError' ? 'This phone has no room left for it. Remove an area or free some space.' : 'It did not finish. What came in is kept: tap Finish when the signal is better.'; })
        .then((t) => { $('b-offline').textContent = 'Offline'; if (sheetFor === token) offlineSheet(t); });
    },
    show: ({ box: [w, s, e, n] }) => { $('sheet').close(); enter(plainAt((w + e) / 2, (s + n) / 2)); map.fitBounds([[w, s], [e, n]], { duration: 0, padding: 10 }); if (regional()) map.setZoom(REGIONAL + 0.1); },
    remove: async (a) => { await Offline.remove(a.id); offlineSheet(); }
  } });
}
$('b-offline').onclick = () => offlineSheet();
loaded.then(() => setTimeout(() => Offline.refresh().catch((e) => console.warn('Offline copy of the app:', e)), 8000)); // after the map and the feeds

async function computeRoute({ fit = false } = {}) {
  const id = ++job, z = T.BASE_Z;
  adding = false;
  showVia();
  setRoute(null);
  route = null;
  showVia();
  showFlags();
  const stops = [pins[0], ...vias, pins[1]], all = stops.map((p) => { const { lng, lat } = p.getLngLat(); return [T.lonToX(lng, z), T.latToY(lat, z)]; });
  const a = all[0], b = all.at(-1), cell = T.metresPerPixel((a[1] + b[1]) / 2, z);
  const apart = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) * cell, legs = all.slice(1).map((p, i) => apart(all[i], p)), span = legs.reduce((x, y) => x + y);
  if (Math.min(...legs) < 60) return say('Points are too close', 'Drag one of them further away.');
  if (span > LONGEST * Plan.MILE) return say('Points are too far apart', `The limit is ${LONGEST} miles in ${vias.length ? 'straight lines from point to point' : 'a straight line'}. These are ${(span / Plan.MILE).toFixed(1)} miles${vias.length ? '' : ' apart'}.`);
  say('Finding a track…', span > 12000 ? 'Long lines load more terrain and take longer.' : '');
  $('via').hidden = true; // back when the answer is in
  $('busy').textContent = 'Reading terrain…';
  $('busy').hidden = false;
  try {
    const lo = [0, 1].map((k) => Math.min(...all.map((p) => p[k]))), hi = [0, 1].map((k) => Math.max(...all.map((p) => p[k])));
    const pad = margin(lo, hi, cell), x0 = Math.floor(lo[0] - pad), y0 = Math.floor(lo[1] - pad);
    const w = Math.ceil(hi[0] + pad) - x0, h = Math.ceil(hi[1] + pad) - y0;
    const W = T.xToLon(x0, z), E = T.xToLon(x0 + w, z), N = T.yToLat(y0, z), S = T.yToLat(y0 + h, z);
    const near = cellsIn([W, S, E, N]);
    const gaps = stops.every((p) => { const { lng, lat } = p.getLngLat(); return Offline.covers([lng, lat]); }) ? {} : undefined;
    const [heights, trees, ...parts] = await Promise.all([T.heightWindow(x0 - 1, y0 - 1, w + 2, h + 2, gaps), Land.treesFor(near, x0, y0, w, h, gaps),
      ...near.map((c) => Land.groundOf(c).catch((e) => { if (!gaps) throw e; gaps.n = (gaps.n ?? 0) + 1; return { roads: [], water: [], places: [] }; }))]);
    const roads = { features: parts.flatMap((p) => p.roads) }, water = { features: parts.flatMap((p) => p.water) };
    if (id !== job) return;
    const r = await inWorker({ id, heights, w, h, cell, step: w * h > 700000 ? 2 : 1, start: [a[0] - x0, a[1] - y0], vias: all.slice(1, -1).map((v) => [v[0] - x0, v[1] - y0]), end: [b[0] - x0, b[1] - y0],
      trees, ways: Land.linesFor(roads, x0, y0, w, h, Land.wayCode), creeks: Land.linesFor(water, x0, y0, w, h, Land.creekCode) }, [heights.buffer, trees.buffer]);
    if (id !== job) return;
    if (r?.tooSteep) return say('No track found', `The face you chose reaches about ${Math.ceil(r.tooSteep)}° on the way, over the app’s 55° limit for a face. Drag the middle point to a gentler part of it, or to another way up.`);
    if (!r) return say('No track found', `Every way there crosses ground too steep to route: 45°, or 52° in a narrow chute. Drag a point and try again.${vias.length ? '' : ' If you mean to climb a steep face, put a middle point on it: the app then allows up to 55° there.'}`);
    setRoute(r.path.map(([x, y]) => [T.xToLon(x + x0, z), T.yToLat(y + y0, z)]));
    for (const p of r.samples) { p.lon = T.xToLon(p.x + x0, z); p.lat = T.yToLat(p.y + y0, z); p.glacier = Land.onGlacier(water, p.lon, p.lat); }
    await attach(r);
    if (id !== job) return;
    route = r;
    showVia();
    showFlags();
    const permit = r.parks?.some((n) => n.startsWith('Glacier'));
    const over = r.samples.filter((p) => p.above).length * r.spacing, out = r.samples.filter((p) => p.bare).length;
    const s = r.stats, mi = (m) => (m / 1609.344).toFixed(1), ft = (m) => Math.round((m * 3.28084) / 10) * 10, min = Math.round((s.hours * 60) / 5) * 5;
    say(`${mi(s.distance)} mi · ${ft(s.gain).toLocaleString()} ft up · ~${Math.floor(min / 60)} h ${min % 60} min`,
      `${out === r.samples.length ? 'No trail or tree data this far out.' : `${mi(s.onWay)} mi on road or trail, ${mi(s.inTrees)} mi in thick trees.${out ? ' Part of the line has no trail or tree data.' : ''}`} Steepest ground ${Math.round(s.maxOffWay)}°${s.maxSlope > s.maxOffWay + 1 ? `, ${Math.round(s.maxSlope)}° on the mapped trail` : ''}.${gaps?.n ? ' No signal: only the saved area was searched.' : ''}`,
      [s.onFace && `You chose a steep face: ${ft(s.onFace) || 'under 10'} ft of it is 45° or steeper, up to ${Math.round(s.maxFace)}°. A fall or slide here could kill you. It is a boot pack, not a skin track`, permit && 'Glacier National Park needs a winter permit, and parts of it close', over >= 60 && `Avalanche slopes stand above ${mi(over)} mi of this line`, s.maxSlope >= 30 && `${ft(s.over30).toLocaleString()} ft of track is on 30° or steeper`, s.over35 >= 60 && `${ft(s.over35).toLocaleString()} ft of it is 35° or steeper: expect a boot pack in avalanche terrain`].filter(Boolean).join('. '),
      [s.onFace && `Steep face you chose: up to ${Math.round(s.maxFace)}°`, over >= 60 && `Avalanche slopes above ${mi(over)} mi of line`, s.over35 >= 60 ? `${ft(s.over35).toLocaleString()} ft at 35°+, boot pack` : s.maxSlope >= 30 && `${ft(s.over30).toLocaleString()} ft at 30°+`, permit && 'park permit and closures', (out > 0 || gaps?.n) && 'some map data missing'].filter(Boolean).join(' · ').replace(/^./, (c) => c.toUpperCase()));
    if (fit) showWhole(r.samples.map((p) => [p.lon, p.lat]));
  } catch (e) {
    console.warn(e);
    if (id === job) say('Could not compute a track', 'Check your connection, then drag a point to retry.');
  } finally { if (id === job) { $('busy').hidden = true; showVia(); if (toShare && route) share(toShare); toShare = null; } }
}

function placePin(at) {
  const pin = new maplibregl.Marker({ element: el(pins.length ? 'div.pin.end' : 'div.pin'), draggable: true }).setLngLat(at).addTo(map);
  pin.on('dragend', () => { if (pins.length === 2) computeRoute(); });
  pins.push(pin);
  $('clear').hidden = false;
  $('saved-note').hidden = true;
  if (pins.length === 2) computeRoute({ fit: true });
  else { say('Now tap your end point', 'You can drag either point later.'); showVia(); }
}
let pop = null; // the small card that takes a middle point away
function placeVia(at) {
  const pin = new maplibregl.Marker({ element: el('div.pin.via', { role: 'button', tabindex: 0 }), draggable: true }).setLngLat(at).addTo(map), dot = pin.getElement();
  pin.on('dragstart', () => pop?.remove());
  pin.on('dragend', () => { if (pins.length === 2) computeRoute(); });
  dot.onclick = (e) => {
    e.stopPropagation(); // not a tap on the map
    pop?.remove();
    pop = new maplibregl.Popup({ closeButton: false, offset: 16 }).setLngLat(pin.getLngLat()).setDOMContent(el('button.drop', { type: 'button', onclick: () => dropVia(pin) }, `Remove point ${vias.indexOf(pin) + 1}`)).addTo(map);
  };
  dot.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); dot.onclick(e); } };
  vias.push(pin);
  numberVias();
}
const numberVias = () => vias.forEach((p, i) => { p.getElement().textContent = i + 1; p.getElement().setAttribute('aria-label', `Middle point ${i + 1}`); });
function dropVia(pin) {
  pop?.remove();
  pin.remove();
  vias.splice(vias.indexOf(pin), 1);
  numberVias();
  computeRoute();
}

checkSaved();
// A phone keeps the page asleep for hours. Coming back to it then counts as opening the app: read every feed again.
let slept = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) slept = Date.now();
  else if (slept && Date.now() - slept > 2 * Plan.HOUR && navigator.onLine && !pins.length && !$('sheet').open) location.reload();
});

startWeather().catch((e) => { console.warn(e); $('when').textContent = 'Weather unavailable'; });
styled.then(showZones); // the danger areas first, before the terrain is in
loaded.then(() => {
  arrive();
  map.on('moveend', arrive);
  map.on('move', showPlus);
  map.on('click', (e) => {
    const ending = (pins.length === 1 || adding) && map.getZoom() >= 8.5; // a long line's end may need a wider view
    if (regional() && $('coach')) return goTo(REGIONS[0]); // the walkthrough lights up Turnagain; a DIY dot beside it must not answer
    if (regional() && !ending) { // too far out to plan: go to the area instead
      const dot = stationAt(e.point, 13);
      if (dot) { goTo(dot); return showOwn(dot); }
      const [name] = map.queryRenderedFeatures(e.point, { layers: ['area-name', 'diy-name'] }), named = name && PLACES.find((q) => q.id === name.properties.id);
      if (named) { goTo(named); return named.diy && showOwn(named); }
      const zone = outlines?.some((o) => Av.contains(o.f.geometry, [e.lngLat.lng, e.lngLat.lat])), near = !zone && (Diy.diyAt(e.lngLat.lng, e.lngLat.lat) ?? stationAt(e.point, 24));
      if (near) { goTo(near); return showOwn(near); }
      const far = (q) => { const p = map.project(middle(q)); return Math.hypot(p.x - e.point.x, p.y - e.point.y); };
      const [r] = PLACES.filter((q) => { const a = map.project([q.bounds[0], q.bounds[3]]), b = map.project([q.bounds[2], q.bounds[1]]); return e.point.x > a.x - 12 && e.point.x < b.x + 12 && e.point.y > a.y - 12 && e.point.y < b.y + 12; }).sort((a, b) => far(a) - far(b));
      return r ? goTo(r) : map.jumpTo({ center: e.lngLat, zoom: 11 });
    }
    const dot = !ending && !$('coach') && stationAt(e.point, 18);
    if (dot) return showOwn(dot);
    if (adding) {
      placeVia(e.lngLat);
      return computeRoute();
    }
    if (pins.length === 2) return;
    placePin(e.lngLat);
  });
  offerIntro({ map, hasRoute: () => !!route, regional, home: () => enter(null) });
  $('clear').onclick = () => {
    job++;
    pins.splice(0).forEach((p) => p.remove());
    pop?.remove();
    vias.splice(0).forEach((p) => p.remove());
    adding = open = false;
    showVia();
    setRoute(null);
    route = null;
    showFlags();
    $('busy').hidden = true;
    $('clear').hidden = true;
    $('saved-note').hidden = !Saved.list().length;
    say('Tap the map to set your start', START_TEXT);
  };
});

if (new URLSearchParams(location.search).has('test')) window.__map = map; // for the browser tests
