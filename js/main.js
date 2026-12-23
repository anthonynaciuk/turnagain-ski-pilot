import * as maplibregl from '../vendor/maplibre-gl.mjs';
import * as T from './terrain.js';
import * as Wx from './weather.js';
import contour from '../vendor/maplibre-contour.mjs';
import * as Land from './landcover.js';
import { loadDanger } from './avalanche.js';
import { addSymbols, buildStyle, fillLegend } from './style.js';

const $ = (id) => document.getElementById(id);
const BOUNDS = [[-149.48, 60.62], [-148.92, 60.95]];
const VIEW = [[-149.27, 60.725], [-149.06, 60.83]];
const empty = { type: 'FeatureCollection', features: [] };

maplibregl.addProtocol('slope', T.slopeProtocol);
const clouds = document.createElement('canvas');
clouds.width = 96; clouds.height = 120;

const dem = new contour.DemSource({ url: T.TILE_URL, encoding: 'terrarium', maxzoom: 14, worker: true, cacheSize: 120 });
dem.setupMaplibre(maplibregl);
const contourUrl = dem.contourProtocolUrl({
  multiplier: 3.28084, // feet; [thin, bold] by zoom
  thresholds: { 9: [500, 1000], 11: [200, 1000], 12: [100, 500], 13: [50, 250], 14: [40, 200], 15: [20, 100] }
});

const map = new maplibregl.Map({
  container: 'map', bounds: VIEW, maxBounds: BOUNDS, minZoom: 10.5, maxZoom: 17,
  dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: false,
  style: buildStyle({ bounds: BOUNDS.flat(), demUrl: dem.sharedDemProtocolUrl, contourUrl, cloudCanvas: clouds, empty })
});
map.touchZoomRotate.disableRotation();
map.keyboard.disableRotation();
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-left');
map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
map.once('idle', () => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));
map.on('error', (e) => console.warn('Map:', e.error?.message ?? e));

fillLegend($('legend'));
map.once('style.load', () => addSymbols(map));

// ---- layer toggles ----
const toggle = (btn, layer, also) => $(btn).addEventListener('click', () => {
  const on = $(btn).getAttribute('aria-pressed') !== 'true';
  $(btn).setAttribute('aria-pressed', on);
  map.setLayoutProperty(layer, 'visibility', on ? 'visible' : 'none');
  $(also).hidden = !on;
});

// ---- avalanche danger ----
const day = (d) => d?.toLocaleString('en-US', { timeZone: Wx.TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
loadDanger().then((d) => {
  const pill = $('danger'), [dot, text] = pill.children;
  let status = `${d.label} danger`;
  if (d.sample) status = `SAMPLE, not a forecast: ${d.label}`;
  else if (!d.level) status = 'No avalanche rating published';
  else if (!d.current) status = `Forecast not current. Last rating: ${d.label}`;
  if (d.warning && !d.sample) status += ' · Avalanche warning';
  text.textContent = status;
  pill.classList.toggle('not-current', !d.current);
  if (d.current) Object.assign(dot.style, { background: d.color, borderColor: d.level === 5 ? '#fff' : d.color });
  $('s-title').textContent = d.name;
  $('s-status').textContent = d.sample ? 'avalanche.org could not be reached. This is made-up sample data. Do not use it.' : status;
  $('s-advice').textContent = d.advice;
  $('s-dates').textContent = d.sample ? '' : `Issued ${day(d.issued) ?? 'unknown'}. Expires ${day(d.expires) ?? 'unknown'}.`;
  $('s-link').href = d.link;
  pill.onclick = () => $('sheet').showModal();
}).catch((e) => {
  console.warn(e);
  $('danger').lastElementChild.textContent = 'Avalanche danger unavailable. Check cnfaic.org';
});
$('s-close').onclick = () => $('sheet').close();

// ---- clouds ----
const loaded = new Promise((ok) => map.once('load', ok));
Promise.all([Wx.loadClouds(), loaded]).then(([c]) => {
  const last = c.times.length - 1, slider = $('hour');
  slider.max = last;
  slider.disabled = false;
  const now = c.times.findLastIndex((t) => t <= Date.now());
  slider.value = Math.max(0, now);
  c.times.forEach((t, i) => {
    if (i % 24 || last - i < 12) return; // the feed starts at Alaska midnight
    const s = document.createElement('span');
    s.textContent = i ? new Date(t + 12 * 36e5).toLocaleDateString('en-US', { timeZone: Wx.TZ, weekday: 'short', day: 'numeric' }) : 'Today';
    s.style.left = `${(100 * i) / last}%`;
    $('days').append(s);
  });
  const text = () => {
    const i = +slider.value, m = map.getCenter();
    $('when').textContent = new Date(c.times[i]).toLocaleString('en-US', { timeZone: Wx.TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric' });
    $('cloud-now').textContent = `${c.sample ? 'SAMPLE · ' : ''}${Math.round(Wx.cloudAt(c.values[i], m.lng, m.lat))}% cloud at map center`;
  };
  const show = () => {
    text();
    Wx.drawClouds(clouds, c.values[+slider.value]);
    const src = map.getSource('clouds');
    src.play(); src.pause(); // uploads the canvas once, without redrawing every frame
    map.triggerRepaint();
  };
  slider.addEventListener('input', show);
  map.on('moveend', text);
  show();
}).catch((e) => { console.warn(e); $('when').textContent = 'Clouds unavailable'; });

// ---- forest ----
Promise.all([Land.forestLayer(), loaded]).then(([f]) => {
  map.addSource('forest', { type: 'canvas', animate: false, ...f });
  map.addLayer({ id: 'forest', type: 'raster', source: 'forest', paint: { 'raster-fade-duration': 0 } }, 'water');
}).catch((e) => console.warn('Forest:', e));

// ---- up-track ----
const json = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(`${url} ${r.status}`); return r.json(); });
let ground;
const groundLines = () => (ground ??= Promise.all([json('data/roads.geojson'), json('data/water.geojson')]).catch((e) => { ground = null; throw e; }));
const worker = new Worker(new URL('./route-worker.js', import.meta.url), { type: 'module' });
const pins = [];
let job = 0;

const say = (title, text = '', warn = '') => {
  $('r-title').textContent = title;
  $('r-text').textContent = text;
  $('r-warn').textContent = warn;
  $('r-warn').hidden = !warn;
};
const setRoute = (coords) => map.getSource('route').setData(coords ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } } : empty);
const inWorker = (msg, transfer) => new Promise((ok, bad) => {
  const done = () => { worker.removeEventListener('message', got); worker.removeEventListener('error', fail); };
  const got = ({ data }) => { if (data.id === msg.id) { done(); data.error ? bad(new Error(data.error)) : ok(data.result); } };
  const fail = (e) => { done(); bad(new Error(e.message || 'Worker failed')); };
  worker.addEventListener('message', got);
  worker.addEventListener('error', fail);
  worker.postMessage(msg, transfer);
});

async function computeRoute() {
  const id = ++job, z = T.BASE_Z;
  setRoute(null);
  const [a, b] = pins.map((p) => { const { lng, lat } = p.getLngLat(); return [T.lonToX(lng, z), T.latToY(lat, z)]; });
  const cell = T.metresPerPixel((a[1] + b[1]) / 2, z);
  const span = Math.hypot(a[0] - b[0], a[1] - b[1]) * cell;
  if (span < 60) return say('Points are too close', 'Drag one of them further away.');
  if (span > 12000) return say('Points are too far apart', 'The pilot handles up to 7.5 miles in a straight line.');
  say('Finding a track…');
  $('busy').textContent = 'Reading terrain…';
  $('busy').hidden = false;
  try {
    const pad = Math.max(1500, span * 0.35) / cell;
    const x0 = Math.floor(Math.min(a[0], b[0]) - pad), y0 = Math.floor(Math.min(a[1], b[1]) - pad);
    const w = Math.ceil(Math.max(a[0], b[0]) + pad) - x0, h = Math.ceil(Math.max(a[1], b[1]) + pad) - y0;
    const [heights, trees, [roads, water]] = await Promise.all([T.heightWindow(x0 - 1, y0 - 1, w + 2, h + 2), Land.treesFor(x0, y0, w, h), groundLines()]);
    if (id !== job) return;
    const r = await inWorker({ id, heights, w, h, cell, step: w * h > 700000 ? 2 : 1, start: [a[0] - x0, a[1] - y0], end: [b[0] - x0, b[1] - y0],
      trees, ways: Land.linesFor(roads, x0, y0, w, h, Land.wayCode), creeks: Land.linesFor(water, x0, y0, w, h, Land.creekCode) }, [heights.buffer, trees.buffer]);
    if (id !== job) return;
    if (!r) return say('No track found', 'Every way there crosses 45° or steeper ground. Drag a point and try again.');
    setRoute(r.path.map(([x, y]) => [T.xToLon(x + x0, z), T.yToLat(y + y0, z)]));
    const s = r.stats, mi = (m) => (m / 1609.344).toFixed(1), ft = (m) => Math.round((m * 3.28084) / 10) * 10, min = Math.round((s.hours * 60) / 5) * 5;
    say(`${mi(s.distance)} mi · ${ft(s.gain).toLocaleString()} ft up · about ${Math.floor(min / 60)} h ${min % 60} min`,
      `${mi(s.onWay)} mi on road or trail, ${mi(s.inTrees)} mi in thick trees. Steepest ground ${Math.round(s.maxOffWay)}°${s.maxSlope > s.maxOffWay + 1 ? `, ${Math.round(s.maxSlope)}° on the mapped trail` : ''}.`,
      s.maxSlope >= 30 ? `Crosses avalanche terrain: ${ft(s.over30).toLocaleString()} ft of track on slopes of 30° or more${s.over35 >= 3 ? `, ${ft(s.over35).toLocaleString()} ft on 35° or more` : ''}.` : '');
  } catch (e) {
    console.warn(e);
    if (id === job) say('Could not compute a track', 'Check your connection, then drag a point to retry.');
  } finally { if (id === job) $('busy').hidden = true; }
}

loaded.then(() => {
  toggle('t-slope', 'slope', 'legend');
  toggle('t-cloud', 'clouds', 'wx');
  map.on('click', (e) => {
    if (pins.length === 2) return;
    const el = document.createElement('div');
    el.className = pins.length ? 'pin end' : 'pin';
    const pin = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(e.lngLat).addTo(map);
    pin.on('dragend', () => { if (pins.length === 2) computeRoute(); });
    pins.push(pin);
    $('clear').hidden = false;
    if (pins.length === 2) computeRoute();
    else say('Now tap your end point', 'You can drag either point later.');
  });
  $('clear').onclick = () => {
    job++;
    pins.splice(0).forEach((p) => p.remove());
    setRoute(null);
    $('busy').hidden = true;
    $('clear').hidden = true;
    say('Tap the map to set your start', 'Then tap your end point. The track prefers trails, roads and low-angle ground.');
  };
});

if (new URLSearchParams(location.search).has('test')) window.__map = map; // for tests/browser.mjs
