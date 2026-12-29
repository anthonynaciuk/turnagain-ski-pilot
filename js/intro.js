// First-use walkthrough: a spotlight and an arrow on the real app. Some steps are read, others move on only once
// the person has tapped the thing being shown. Runs once, after the safety notes. "Help" plays it again.
import { $, el } from './dom.js';
import { isOn } from './diy.js';
import { REGIONS, middle } from './regions.js';

const KEY = 'intro-v1', FROM = [-149.1988, 60.7957], TO = [-149.1424, 60.7820]; // Tincan lot, top of Tincan
const READ = 1500, STUCK = 15000; // ms: least time on a read step; when a tap step that cannot finish offers a way on
const seen = () => { try { return !!localStorage.getItem(KEY); } catch { return true; } };

export function offerIntro(app) {
  $('b-intro').onclick = () => start(app, true);
  if (seen()) return;
  if (!$('safety').open) return start(app, false);
  const go = () => { if (!$('safety').open) { $('safety').removeEventListener('close', go); start(app, false); } };
  $('safety').addEventListener('close', go);
}

function start({ map, regional, hasRoute, home }, again) {
  if ($('coach')) return;
  const on = (id) => $(id).getAttribute('aria-pressed') === 'true', pins = () => document.querySelectorAll('.pin').length;
  const box = (...ids) => () => {
    const r = ids.map((id) => $(id)).filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect());
    return r.length ? { l: Math.min(...r.map((x) => x.left)), t: Math.min(...r.map((x) => x.top)), r: Math.max(...r.map((x) => x.right)), b: Math.max(...r.map((x) => x.bottom)) } : null;
  };
  const spot = (at, size = 34) => () => { const p = map.project(at), m = $('map').getBoundingClientRect(); return { l: m.left + p.x - size, r: m.left + p.x + size, t: m.top + p.y - size, b: m.top + p.y + size, round: true }; };
  const view = (box, padding) => map.fitBounds(box, { duration: 0, padding });
  const clear = () => { if (!$('clear').hidden) $('clear').click(); };
  const sheet = () => { let read = false; $('sheet').addEventListener('close', () => { read = true; }, { once: true }); return () => read; }; // opened and closed again
  let hour, closed;
  const steps = [
    { title: 'Plan your first line', text: 'This takes about a minute. You’ll check the sky, read the avalanche forecast and draw a line up Tincan. Follow the arrows.',
      enter: () => { clear(); home(); view(REGIONS[0].view, 0); if (!on('t-slope')) $('t-slope').click(); } },
    { title: 'Start with the sky', tap: 'Tap Clouds', text: 'It zooms out to show every area together.',
      at: () => { const r = document.querySelector('[data-wx=cloud]').getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; }, done: regional },
    { title: 'Read the clouds', text: 'Brown is clear ground. Haze to white is thin to thick cloud. Blue dots are light snow, teal then green is heavier. Gray strokes are rain. Each area is tagged Clear, Sun/Cloud, Cloudy or Stormy. Outlines show avalanche danger, gray where there’s no rating.' + (isOn() ? ' Dots with dashed rings are DIY: one person’s estimate, not a forecast.' : ''), at: box('sky-legend'), low: true },
    { title: 'Look ahead six days', tap: 'Tap a day, or drag the slider', text: 'Clouds, snow, wind and the avalanche rating all follow this time.',
      enter: () => { hour = $('hour').value; }, at: box('days', 'hour'), done: () => $('hour').value !== hour },
    { title: 'Pick where to ski', tap: 'Tap Turnagain Pass', text: 'Tapping anywhere on this map zooms in there.', at: spot(middle(REGIONS[0]), 44), done: () => !regional() },
    { title: 'Know the slope angle', text: 'Yellow starts at 27°, red at 35°, blue is 50° and up. Most avalanches start on slopes of 30° to 45°. No color doesn’t mean safe: slopes above can still reach you.', at: box('legend'), low: true },
    { title: 'Read the avalanche forecast', tap: 'Tap the danger rose', text: 'The center is the highest ground and color is the danger there. Read the forecast, then close it with ✕.', enter: () => { closed = sheet(); }, at: box('danger'), off: () => $('danger').disabled, done: () => closed() },
    { title: 'Set your start', tap: 'Tap inside the circle', text: 'This is the Tincan parking lot.',
      enter: () => { clear(); view([FROM, TO], { top: 190, bottom: 200, left: 70, right: 70 }); }, at: spot(FROM), done: () => pins() > 0 },
    { title: 'Set your end point', tap: 'Tap inside the circle', text: 'This is the top of Tincan. The track takes a few seconds to appear.', at: spot(TO), done: () => pins() > 1 && (hasRoute() || /^(No track|Could not|Points are)/.test($('r-title').textContent)) },
    { title: 'Read the result', text: 'The red line prefers trails and low-angle ground. It’s a suggestion: it knows nothing about today’s snow. Warnings show here in red. Tap More for details.', at: box('r-title', 'r-short', 'r-warn') },
    { title: 'Check the line', tap: 'Tap Check', text: 'It lists danger, terrain flags and weather for this line. Read it, then close it with ✕.', enter: () => { closed = sheet(); }, at: box('b-check'), done: () => closed() },
    { title: 'You’re ready', text: 'Clear this line and draw your own. “Help” at the bottom plays this again.', next: 'Start planning' }
  ];

  const hole = el('div', { id: 'coach-hole' }), arrow = el('div', { id: 'coach-arrow' }), card = el('div', { id: 'coach-card', tabIndex: -1 });
  const root = el('div', { id: 'coach' }, hole, arrow, card);
  card.setAttribute('role', 'dialog'); card.setAttribute('aria-labelledby', 'coach-title');
  arrow.innerHTML = '<svg viewBox="0 0 24 40" width="24" height="40" aria-hidden="true"><path d="M12 38V5M3 14l9-10 9 10" fill="none" stroke="#0b1016" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 38V5M3 14l9-10 9 10" fill="none" stroke="#8fd3ff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  let i = -1, since = 0, rect = null;

  function place() {
    const s = steps[i], W = innerWidth, H = innerHeight, h = card.offsetHeight, w = card.offsetWidth;
    root.hidden = $('sheet').open;
    rect = s.at?.() ?? null;
    hole.classList.toggle('none', !rect);
    hole.classList.toggle('dim', !s.low); // `low` steps are about the map itself: keep it bright and the card out of its way
    arrow.hidden = !rect;
    if (!rect) { hole.style.cssText = ''; card.style.left = `${(W - w) / 2}px`; card.style.top = `${(H - h) / 2}px`; return; }
    const pad = rect.round ? 0 : 5, below = H - rect.b > rect.t, x = Math.max(24, Math.min(W - 24, (rect.l + rect.r) / 2));
    Object.assign(hole.style, { left: `${rect.l - pad}px`, top: `${rect.t - pad}px`, width: `${rect.r - rect.l + 2 * pad}px`, height: `${rect.b - rect.t + 2 * pad}px`, borderRadius: rect.round ? '50%' : '18px' });
    Object.assign(arrow.style, { left: `${x - 12}px`, top: `${below ? rect.b + 10 : rect.t - 50}px` });
    arrow.classList.toggle('down', !below);
    card.style.left = `${Math.max(12, Math.min(W - w - 12, x - w / 2))}px`;
    card.style.top = `${s.low ? H - h - 12 : Math.max(12, Math.min(H - h - 12, below ? rect.b + 60 : rect.t - 60 - h))}px`;
  }
  function show(n) {
    i = n; since = Date.now();
    const s = steps[i], next = el('button.main', { type: 'button', id: 'coach-next', onclick: () => (i + 1 < steps.length ? show(i + 1) : end()) }, s.next ?? (s.tap ? 'Continue' : 'Next'));
    s.enter?.();
    next.hidden = !!s.tap;
    next.disabled = !s.tap;
    card.replaceChildren(el('div.row', el('span.mute', `${i + 1} of ${steps.length}`), again && el('button.quit', { type: 'button', onclick: end }, 'Close')),
      el('h2', { id: 'coach-title' }, s.title), s.tap ? el('p.tap', s.tap) : '', el('p', s.text), next);
    place();
    card.focus({ preventScroll: true });
  }
  function tick() {
    const s = steps[i], next = $('coach-next'), age = Date.now() - since;
    if (s.tap && s.done()) return show(i + 1);
    if (s.tap) next.hidden = !(age > STUCK || (age > 3000 && (!rect || s.off?.())));
    else if (next.disabled && age > READ) next.disabled = false;
    place();
  }
  // Only the card and the lit spot respond; everything else waits.
  const guard = (e) => {
    if ($('sheet').open || $('safety').open || card.contains(e.target)) return;
    if (e.type === 'keydown') { if (e.key === 'Tab' || (steps[i].tap && lit(document.activeElement))) return; }
    else {
      const p = e.touches?.[0] ?? e;
      if (steps[i].tap && rect && p.clientX >= rect.l && p.clientX <= rect.r && p.clientY >= rect.t && p.clientY <= rect.b) return;
      if (e.type === 'click' && e.detail === 0 && steps[i].tap && lit(e.target)) return; // pressed with the keyboard
    }
    e.preventDefault(); e.stopImmediatePropagation();
  };
  const lit = (e) => { const r = e?.getBoundingClientRect?.(); return !!r && !!rect && e !== document.body && r.left >= rect.l - 1 && r.right <= rect.r + 1 && r.top >= rect.t - 1 && r.bottom <= rect.b + 1; };
  const TYPES = ['pointerdown', 'mousedown', 'touchstart', 'click', 'dblclick', 'wheel', 'keydown'], options = { capture: true, passive: false };
  function end() {
    clearInterval(timer);
    TYPES.forEach((t) => removeEventListener(t, guard, options));
    map.off('move', place); removeEventListener('resize', place);
    root.remove();
    clear();
    try { localStorage.setItem(KEY, '1'); } catch { /* shown again next time */ }
  }
  document.body.append(root);
  TYPES.forEach((t) => addEventListener(t, guard, options));
  map.on('move', place); addEventListener('resize', place);
  const timer = setInterval(tick, 200);
  show(0);
}
