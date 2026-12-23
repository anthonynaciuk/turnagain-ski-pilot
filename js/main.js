import * as maplibregl from '../vendor/maplibre-gl.mjs';
import * as T from './terrain.js';
import * as Wx from './weather.js';
import { loadDanger } from './avalanche.js';

const $ = (id) => document.getElementById(id);
const BOUNDS = [[-149.48, 60.62], [-148.92, 60.95]];
const VIEW = [[-149.27, 60.725], [-149.06, 60.83]];
const HALO = { 'text-color': '#fff', 'text-halo-color': '#0b1016', 'text-halo-width': 1.8 };
const empty = { type: 'FeatureCollection', features: [] };

maplibregl.addProtocol('slope', T.slopeProtocol);
const clouds = document.createElement('canvas');
clouds.width = 96; clouds.height = 120;

const label = (id, kind, size, extra = {}) => ({
  id, type: 'symbol', source: 'places', filter: ['==', ['get', 'kind'], kind],
  layout: { 'text-field': ['get', 'label'], 'text-font': ['Roboto', 'Inter', 'sans-serif'], 'text-size': size, 'text-padding': 4, ...extra },
  paint: HALO
});

const map = new maplibregl.Map({
  container: 'map', bounds: VIEW, maxBounds: BOUNDS, minZoom: 10.5, maxZoom: 16,
  dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: false,
  style: {
    version: 8,
    sources: {
      dem: { type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 14, bounds: BOUNDS.flat(),
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        attribution: 'Elevation: <a href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</a> (USGS 3DEP and others)' },
      slope: { type: 'raster', tileSize: 256, minzoom: 11, maxzoom: T.BASE_Z, tiles: ['slope://{z}/{x}/{y}'], bounds: BOUNDS.flat() },
      clouds: { type: 'canvas', canvas: clouds, coordinates: Wx.CLOUD_CORNERS, animate: false },
      roads: { type: 'geojson', data: 'data/roads.geojson', attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, Overture Maps' },
      places: { type: 'geojson', data: 'data/places.geojson' },
      route: { type: 'geojson', data: empty }
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#2b2d30' } },
      { id: 'relief', type: 'hillshade', source: 'dem', paint: {
        'hillshade-exaggeration': 0.9, 'hillshade-illumination-direction': 315,
        'hillshade-shadow-color': '#020203', 'hillshade-highlight-color': '#8d9196', 'hillshade-accent-color': '#0c0d0f' } },
      { id: 'clouds', type: 'raster', source: 'clouds', paint: { 'raster-fade-duration': 0 } },
      { id: 'slope', type: 'raster', source: 'slope', paint: { 'raster-opacity': 0.55, 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } },
      { id: 'trail', type: 'line', source: 'roads', filter: ['==', ['get', 'kind'], 'trail'], paint: { 'line-color': '#e6ebf0', 'line-width': 1, 'line-opacity': 0.6, 'line-dasharray': [3, 3] } },
      { id: 'highway', type: 'line', source: 'roads', filter: ['==', ['get', 'kind'], 'highway'], paint: { 'line-color': '#e6ebf0', 'line-width': 1.6 } },
      { id: 'route-case', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#0b1016', 'line-width': 9 } },
      { id: 'route-edge', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#fff', 'line-width': 6.5 } },
      { id: 'route', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ff1f14', 'line-width': 4.5 } },
      { id: 'highway-name', type: 'symbol', source: 'roads', filter: ['==', ['get', 'kind'], 'highway'], layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': ['Roboto', 'Inter', 'sans-serif'], 'text-size': 11, 'symbol-spacing': 400 }, paint: HALO },
      label('pass', 'pass', 14),
      label('peaks', 'peak', 12)
    ]
  }
});
map.touchZoomRotate.disableRotation();
map.keyboard.disableRotation();
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-left');
map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
map.once('idle', () => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));
map.on('error', (e) => console.warn('Map:', e.error?.message ?? e));

for (const c of [...T.SLOPE_CLASSES].reverse()) {
  const s = document.createElement('span'), i = document.createElement('i');
  i.style.background = `rgb(${c.color})`;
  s.append(i, c.label);
  $('legend').append(s);
}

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

// ---- up-track ----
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
    const pad = Math.max(1200, span * 0.35) / cell;
    const x0 = Math.floor(Math.min(a[0], b[0]) - pad), y0 = Math.floor(Math.min(a[1], b[1]) - pad);
    const w = Math.ceil(Math.max(a[0], b[0]) + pad) - x0, h = Math.ceil(Math.max(a[1], b[1]) + pad) - y0;
    const heights = await T.heightWindow(x0 - 1, y0 - 1, w + 2, h + 2);
    if (id !== job) return;
    const r = await inWorker({ id, heights, w, h, cell, step: w * h > 700000 ? 2 : 1, start: [a[0] - x0, a[1] - y0], end: [b[0] - x0, b[1] - y0] }, [heights.buffer]);
    if (id !== job) return;
    if (!r) return say('No track found', 'Every way there crosses 45° or steeper ground. Drag a point and try again.');
    setRoute(r.path.map(([x, y]) => [T.xToLon(x + x0, z), T.yToLat(y + y0, z)]));
    const s = r.stats, ft = (m) => Math.round((m * 3.28084) / 10) * 10, min = Math.round((s.hours * 60) / 5) * 5;
    say(`${(s.distance / 1609.344).toFixed(1)} mi · ${ft(s.gain).toLocaleString()} ft up · about ${Math.floor(min / 60)} h ${min % 60} min`,
      `Steepest ground crossed ${Math.round(s.maxSlope)}°. Drag a point to adjust.`,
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
    say('Tap the map to set your start', 'Then tap your end point. The track prefers low-angle ground.');
  };
});

if (new URLSearchParams(location.search).has('test')) window.__map = map; // for tests/browser.mjs
