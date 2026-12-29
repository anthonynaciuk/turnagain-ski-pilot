// The share card: a 1080 x 1920 story image of one line, drawn on the phone. Nothing is uploaded; the phone's own share sheet sends it.
import { el, openSheet } from './dom.js';
import { SLOPE_CLASSES } from './terrain.js';
import { cardStyle, addSymbols } from './style.js';
import { cellsIn, plainAt } from './regions.js';
import * as Land from './landcover.js';

export const W = 1080, H = 1920, APP = 'Alaska Ski Touring Pilot';
const SCALE = 2, SIDE = 90, WAIT = 40000; // the map is laid out at 540 x 960 and drawn at double size
// Story apps cover about the top 250 and bottom 340 pixels. The name, line, numbers and app name stay between them.
export const TOP = 270, BOTTOM = 1580;
const ROOM = { top: 235, bottom: 355, left: 60, right: 60 }; // around the line, in the map's own pixels
const CREDITS = ['Map © OpenStreetMap contributors, Overture Maps. Elevation: AWS Terrain Tiles, USGS.', 'Trees: Meta and World Resources Institute, CC BY 4.0.'];
const CREDITS_BC = ['Map © OpenStreetMap contributors, Overture Maps. Trees: Meta and WRI, CC BY 4.0.', 'Elevation: Copernicus GLO-30 © DLR e.V., © Airbus Defence and Space GmbH,', 'EU and ESA; Natural Resources Canada, Open Government Licence - Canada.'];
const FACE = 'Roboto, Inter, system-ui, sans-serif';

const time = (hours) => { const m = Math.round((hours * 60) / 5) * 5; return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
export const numbers = ({ distance, gain, hours }) => [[(distance / 1609.344).toFixed(1), 'miles'], [(Math.round((gain * 3.28084) / 10) * 10).toLocaleString('en-US'), 'feet up'], [time(hours), 'hours, estimated']];
/** Breaks a name into at most two lines, and says the type size at which they fit. `width(text, size)` measures. */
export function fitName(name, width, room) {
  const words = name.trim().split(/\s+/);
  for (const size of [84, 72, 60, 50, 42]) {
    const lines = [''];
    for (const w of words) { const next = `${lines.at(-1)} ${w}`.trim(); if (!lines.at(-1) || width(next, size) <= room) lines[lines.length - 1] = next; else lines.push(w); }
    if (lines.length <= 2 && lines.every((l) => width(l, size) <= room)) return { size, lines };
  }
  let cut = name.trim();
  while (cut && width(`${cut}…`, 42) > room) cut = cut.slice(0, -1);
  return { size: 42, lines: [`${cut}…`] };
}

/** Draws the map part once: {canvas, ends, gaps}. Uses its own map, so the one on screen stays as it is. */
async function drawMap(maplibregl, base, coords, names, hide) {
  const lons = coords.map((c) => c[0]), lats = coords.map((c) => c[1]), bounds = [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
  const box = el('div', { ariaHidden: 'true' });
  box.style.cssText = `position:fixed;left:-3000px;top:0;width:${W / SCALE}px;height:${H / SCALE}px;pointer-events:none`;
  document.body.append(box);
  let map, gaps = 0;
  try {
    const camera = { container: box, bounds, fitBoundsOptions: { padding: ROOM, maxZoom: 13.5 }, interactive: false, attributionControl: false, pixelRatio: SCALE, fadeDuration: 0, canvasContextAttributes: { preserveDrawingBuffer: true } };
    map = new maplibregl.Map({ ...camera, style: { version: 8, sources: {}, layers: [] } });
    if (hide) map.jumpTo({ zoom: map.getZoom() - 1 }); // further out, so that the frame does not trace the line
    const b = map.getBounds(), cells = cellsIn([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
    const miss = (none) => (e) => { console.warn('Card:', e); gaps++; return none; };
    const [ground, trees] = await Promise.all([Promise.all(cells.map((c) => Land.groundOf(c).catch(miss({ roads: [], water: [], places: [] })))), Promise.all(cells.map((c) => Land.forestLayer(c).catch(miss(null))))]);
    map.on('error', miss());
    map.on('style.load', () => addSymbols(map));
    const done = new Promise((ok, no) => { setTimeout(no, WAIT, new Error('The map took too long')); map.once('style.load', () => map.once('idle', ok)); });
    map.setStyle(cardStyle(base, { ground, trees: trees.filter(Boolean), coords: hide ? [] : coords, names }), { diff: false });
    await done;
    const canvas = el('canvas', { width: W, height: H }), at = (c) => { const p = map.project(c); return [p.x * SCALE, p.y * SCALE]; };
    canvas.getContext('2d').drawImage(map.getCanvas(), 0, 0, W, H);
    return { canvas, ends: hide ? [] : [at(coords[0]), at(coords.at(-1))], gaps };
  } finally { map?.remove(); box.remove(); }
}

function compose(out, { canvas, ends }, name, stats, credits) {
  const x = out.getContext('2d');
  const shade = (y0, y1, a0, a1) => { const g = x.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, `rgba(9,12,16,${a0})`); g.addColorStop(1, `rgba(9,12,16,${a1})`); x.fillStyle = g; x.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0)); };
  const write = (t, px, y, size, { weight = 400, color = '#fff', align = 'left', halo = size / 7 } = {}) => {
    x.font = `${weight} ${size}px ${FACE}`; x.textAlign = align; x.lineJoin = 'round'; x.strokeStyle = 'rgba(11,16,22,0.9)'; x.lineWidth = halo * 2;
    x.strokeText(t, px, y); x.fillStyle = color; x.fillText(t, px, y);
  };
  x.drawImage(canvas, 0, 0);
  shade(0, 520, 0.8, 0);
  shade(1130, 1330, 0, 0.88);
  x.fillStyle = 'rgba(9,12,16,0.88)'; x.fillRect(0, 1330, W, H - 1330);
  const mark = ([px, py], square) => { x.beginPath(); if (square) x.roundRect(px - 17, py - 17, 34, 34, 6); else x.arc(px, py, 17, 0, 7); x.fillStyle = square ? '#ff1f14' : '#0d1218'; x.strokeStyle = '#0b1016'; x.lineWidth = 14; x.stroke(); x.strokeStyle = '#fff'; x.lineWidth = 6; x.stroke(); x.fill(); };
  ends.forEach((p, i) => mark(p, i === 1));
  if (name.trim()) {
    const { size, lines } = fitName(name, (t, s) => { x.font = `600 ${s}px ${FACE}`; return x.measureText(t).width; }, W - 2 * SIDE);
    lines.forEach((l, i) => write(l, SIDE, TOP + size * 0.8 + i * size * 1.12, size, { weight: 600, halo: size / 14 }));
  }
  const step = (W - 2 * SIDE) / SLOPE_CLASSES.length;
  write('Slope angle', SIDE, 1246, 24, { color: '#d5dce3' });
  SLOPE_CLASSES.forEach((c, i) => { x.fillStyle = `rgb(${c.color})`; x.fillRect(SIDE + i * step, 1262, step, 9); write(`${c.label}${i ? '' : '°'}`, SIDE + i * step, 1300, 24, { color: '#d5dce3' }); });
  numbers(stats).forEach(([big, small], i) => { const px = [SIDE, W / 2, W - SIDE][i], align = ['left', 'center', 'right'][i]; write(big, px, 1398, 84, { weight: 600, align, halo: 4 }); write(small, px, 1436, 28, { align, color: '#d5dce3', halo: 3 }); });
  x.fillStyle = 'rgba(255,255,255,0.35)'; x.fillRect(SIDE, 1462, W - 2 * SIDE, 1.5);
  // The web address stays off: it holds the owner's GitHub name.
  write(APP, SIDE, 1508, 36, { weight: 600, halo: 3 });
  write('A drawn line, not a recommendation.', SIDE, 1545, 24, { color: '#d5dce3', halo: 2 });
  credits.forEach((c, i) => write(c, SIDE, 1588 + i * 28, 20, { color: '#b4bec8', halo: 2 }));
}

/** Opens the sheet. `line` = {coords, stats, name}; `base()` gives the style of the map on screen. */
export function openShare(maplibregl, base, { coords, stats, name = '' }) {
  const canvas = el('canvas', { id: 'card', width: W, height: H }), note = el('p.mute', { role: 'status' }, 'Drawing the image…');
  const title = el('input', { type: 'text', maxLength: 60, value: name, placeholder: 'Add a name (optional)', ariaLabel: 'Name on the image' }), names = el('input', { type: 'checkbox', id: 'card-names' }), hide = el('input', { type: 'checkbox', id: 'card-hide' });
  const send = el('button.main', { type: 'button', disabled: true }, 'Share'), keep = el('button', { type: 'button', disabled: true }, 'Save image');
  const can = (f) => { try { return !!navigator.canShare?.({ files: [f] }); } catch { return false; } };
  let part = null, file = null, job = 0, turn = 0;
  const ready = (on) => { send.disabled = keep.disabled = !on; };
  async function finish() { // the file is made before the tap: phones only open the share sheet straight after one
    const id = ++turn;
    ready(false);
    if (!part) return;
    compose(canvas, part, title.value, stats, plainAt(...coords[0]) ? CREDITS_BC : CREDITS);
    const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.93));
    if (id !== turn) return;
    if (!blob) { note.textContent = 'This browser could not make the image.'; return; }
    file = new File([blob], 'ski-line.jpg', { type: 'image/jpeg' });
    send.hidden = !can(file);
    ready(true);
  }
  async function draw() {
    const id = ++job;
    part = null; ready(false); note.textContent = 'Drawing the image…'; again.hidden = true;
    try {
      const got = await drawMap(maplibregl, base(), coords, names.checked, hide.checked);
      if (id !== job) return;
      part = got;
      note.textContent = part.gaps ? 'Part of the map could not be loaded, so the image may have gaps.' : '';
      again.hidden = !part.gaps;
      await finish();
    } catch (e) { console.warn('Card:', e); if (id === job) { note.textContent = 'The image could not be drawn. Check your connection.'; again.hidden = false; } }
  }
  const again = el('button', { type: 'button', hidden: true, onclick: draw }, 'Try again');
  title.oninput = finish;
  names.onchange = hide.onchange = draw;
  send.onclick = () => navigator.share({ files: [file] }).catch((e) => { if (e.name !== 'AbortError') { console.warn(e); note.textContent = 'Sharing did not open. Tap Save image instead.'; } });
  keep.onclick = () => { const a = el('a', { href: URL.createObjectURL(file), download: file.name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
  openSheet('Share this line', canvas, title, el('label.check', hide, 'Hide the exact line'), el('label.check', names, 'Show place names on the map'), note, again, el('div.pair', keep, send),
    el('p.mute', 'The app adds no place names or coordinates unless you turn them on or type one, but people who know the area may recognize the ground.'));
  return draw();
}
