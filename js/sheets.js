// The information sheets: avalanche forecast, line check, trip timeline, point forecast.
import * as Av from './avalanche.js';
import * as Wx from './weather.js';
import * as Plan from './plan.js';
import { BANDS_FT } from './regions.js';
import * as Diy from './diy.js';
import * as Predict from './predict.js';
import { el, link, openSheet, svg } from './dom.js';

const { FT, MILE, HOUR } = Plan;
let zone = Wx.TZ; // the timeline of a Revelstoke line runs on its own clock
const at = (t, o) => new Date(t).toLocaleString('en-US', { timeZone: zone, ...o });
export const dayTime = (t) => (t ? at(t, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'unknown');
const clock = (t) => at(t, { hour: 'numeric', minute: '2-digit' });
export const span = (ms) => { const m = Math.round(ms / 3e5) * 5; return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim(); };
const ft = (n) => (Math.round(n / 10) * 10).toLocaleString();
const mi = (m) => (m / MILE < 0.1 ? `${ft(m * FT)} ft` : `${(m / MILE).toFixed(1)} mi`);
const inches = (n) => (n < 0.1 ? '0 in' : n < 1 ? `${n.toFixed(1)} in` : `${Math.round(n)} in`);
const bandNames = ([low, high]) => [`Below ${low.toLocaleString()} ft`, `${low.toLocaleString()} to ${high.toLocaleString()} ft`, `Above ${high.toLocaleString()} ft`];

const chip = (n) => {
  const i = el('i', n ? Av.LEVELS[n] : 'No rating');
  if (n) Object.assign(i.style, { background: Av.COLORS[n], borderColor: n === 5 ? '#fff' : 'transparent', color: n === 2 || n === 3 || n === 1 ? '#0b1016' : '#fff' });
  return i;
};

/** Eight aspects by three elevations; the center is the highest ground. `paint(aspect, band)` gives each cell's attributes. */
function drawRose(size, label, paint, north = true) {
  const v = north ? 46 : 37.5, g = svg('svg', { viewBox: `${-v} ${-v} ${2 * v} ${2 * v}`, width: size, height: size, role: 'img', 'aria-label': label });
  const p = (r, a) => `${(r * Math.sin(a)).toFixed(1)} ${(-r * Math.cos(a)).toFixed(1)}`;
  for (let a = 0; a < 8; a++) for (let b = 0; b < 3; b++) {
    const r0 = (2 - b) * 12, r1 = r0 + 12, a0 = ((a - 0.5) * Math.PI) / 4, a1 = a0 + Math.PI / 4;
    g.append(svg('path', { d: `M${p(r0, a0)}L${p(r1, a0)}A${r1} ${r1} 0 0 1 ${p(r1, a1)}L${p(r0, a1)}A${r0} ${r0} 0 0 0 ${p(r0, a0)}Z`,
      stroke: '#9aa7b4', 'stroke-width': 0.7, ...paint(a, b) }));
  }
  if (north) g.append(svg('text', { x: 0, y: -38.5, 'text-anchor': 'middle', 'font-size': 8, fill: '#e6ebf0' }, 'N'));
  return g;
}
/** One part of a problem's rose: that elevation's danger color where the problem is, as on the main rose; dark elsewhere. */
export function problemPaint(problem, today, a, b) {
  if (!Av.hits(problem, a, b)) return { fill: '#1a222c' };
  const n = today?.[b] ?? 0; // gray: the center gave no rating for that elevation
  return { fill: Av.COLORS[n] ?? Av.COLORS[0], ...(n === 5 && { stroke: '#fff', 'stroke-width': 1.4 }) };
}
const rose = (problem, today) => drawRose(92, `Where: ${[...problem.at].map((x) => { const n = today?.[Av.BANDS.indexOf(x.split(' ')[1])]; return n ? `${x} (${Av.LEVELS[n]})` : x; }).join(', ') || 'not given'}`, (a, b) => problemPaint(problem, today, a, b));

/** Today's danger as a rose. Ring color is the rating for that elevation; the aspects where the forecast names an
 *  avalanche problem are at full strength. Without the full forecast every cell shows the zone's overall rating. */
export function dangerRose({ zone, product, sample, time = 0 }, size, north = false) {
  const outlook = !sample && product?.expires && Date.now() < +product.expires && time >= +product.expires && Av.ratingsAt(product, time)?.some(Boolean) ? product.tomorrow : null, rated = zone?.current && (time <= Math.max(Date.now(), +zone.expires) || !!outlook), full = rated && !sample && product?.expires && +product.expires > Date.now() && product.today?.some(Boolean) ? product : null;
  const named = (a, b) => !full?.problems.length || full.problems.some((q) => Av.hits(q, a, b));
  return drawRose(size, rated ? `Avalanche danger rose, ${zone.label} overall` : 'No current rating', (a, b) => {
    if (!rated) return { fill: '#1a222c', 'stroke-width': north ? 0.7 : 1.6 };
    const n = outlook ? outlook[b] : full ? full.today[b] : zone.level;
    return { fill: n ? Av.COLORS[n] : '#1a222c', 'fill-opacity': named(a, b) ? 1 : 0.65, stroke: n === 5 ? '#fff' : '#0b1016', 'stroke-width': north ? 0.9 : 1.4 };
  }, north);
}

const oldCopy = (t, what = 'forecast') => el('div.box.warn', el('strong', `Saved copy from ${dayTime(t)}`), `The ${what} service could not be reached. A newer forecast may be out.`);
const observations = (region) => region && el('p', link(region.obs, 'Recent observations'), el('span.mute', ' on the center’s own site. They are not in the public feed.'));

export function dangerSheet({ zone, sample, savedAt, product, failed, loading, region, pred, time = 0, now = Date.now() }) {
  if (sample) return openSheet(zone.name, el('div.box.bad', el('strong', 'Made-up sample'), 'avalanche.org could not be reached. Do not use this rating.'), link(region?.obs ?? Av.CENTER_URL, 'Open the avalanche center'));
  const bands = BANDS_FT[zone.id], names = bands ? bandNames(bands) : ['Below treeline', 'Treeline', 'Alpine'];
  const body = [];
  const old = savedAt ?? product?.savedAt;
  if (old) body.push(oldCopy(old));
  if (failed) body.push(el('div.box.warn', 'The full forecast could not be loaded. Use the link below.'));
  else if (loading) body.push(el('p.mute', 'Loading the forecast…'));
  else if (!product) body.push(el('div.box.warn', el('strong', 'No forecast in the last 7 days'), 'No rating does not mean low danger.'));
  else {
    const live = !!product.expires && now < +product.expires;
    if (!live) body.push(el('div.box.bad', el('strong', 'Expired'), `This expired ${dayTime(product.expires)}. Do not use it as today’s danger.`));
    body.push(el('p.mute', `${product.type === 'summary' ? 'Conditions summary' : 'Forecast'} issued ${dayTime(product.issued)}${product.author ? ` by ${product.author}` : ''}. ${live ? `Good until ${dayTime(product.expires)}.` : ''}`));
    if (live && zone.current && product.today?.some(Boolean)) body.push(el('div.prob', dangerRose({ zone, product }, 92, true), el('p.mute', 'Center is the highest ground. Color is the danger at that elevation. Strong color marks the aspects where the forecast names a problem. Faded is not safe: the rating covers every aspect.')));
    if (product.today?.some(Boolean)) body.push(el('h3', 'Danger by elevation'), el('div.bands',
      el('div.mute', el('span', ''), el('span', live ? 'Now' : 'Then'), el('span', product.tomorrow ? 'Next day' : '')),
      [2, 1, 0].map((b) => el('div', el('span', names[b]), chip(product.today[b]), product.tomorrow ? chip(product.tomorrow[b]) : ''))));
    else if (zone.fromText) body.push(el('div.box.warn', el('strong', `${zone.label}, read from the text`), 'The center gave no rating by elevation. The app found this level in the written summary below. Read it yourself before you rely on it.'));
    else body.push(el('div.box.warn', el('strong', 'No danger rating issued'), 'The center published a written summary and it does not name a danger level. No rating does not mean low danger.'));
    if (product.bottomLine) body.push(el('h3', 'Bottom line'), el('p', product.bottomLine));
    if (product.problems.length) body.push(el('h3', 'Avalanche problems'), el('p.mute', `Colored parts show where each problem is, in the danger color for that elevation${product.today?.some(Boolean) ? '' : ' (gray: no rating given)'}. Dark parts are not named for it, which does not mean safe. Center is the highest ground.`));
    for (const p of product.problems) body.push(el('div.box', el('div.prob', rose(p, product.today), el('div', el('strong', p.name),
      el('div.mute', [p.likelihood && `Likelihood: ${p.likelihood}`, p.size.length && `Size: D${[...new Set(p.size)].join(' to D')}`].filter(Boolean).join(' · ')))),
      p.text && el('details', el('summary', 'Forecaster’s notes'), el('p', p.text))));
    if (product.discussion) body.push(el('details', el('summary', 'More discussion'), el('p', product.discussion)));
  }
  if (pred) body.splice(old ? 1 : 0, 0, ...(pred.at(time) ? predicted(pred, time) : [])), body.push(...aheadRows(zone, product, pred, now));
  body.push(el('p', link(zone.link, `Read the full forecast (${zone.centerName || 'avalanche center'})`)), observations(region));
  openSheet(zone.name, body);
}

// ---- personal DIY areas ----
const LAYERS_NOTE = 'It knows nothing about buried weak layers (surface hoar, facets), which cause many of the worst avalanches.';
const CHECKED = 'Checked against 257 past days at Turnagain and Hatcher, using stations alone, the rules read lower than the avalanche center on about 4 days in 10, two levels lower on about 1 in 85, and higher on about 1 in 8.';
const notForecast = (where = 'No avalanche center covers this ground.') => el('div.box.diy', el('strong', 'Personal DIY estimate, not a forecast'), `${where} This is one person’s rule of thumb from new snow, wind and warmth. ${LAYERS_NOTE}`);
const diyWord = (n) => (n === 1 ? 'Low for new snow and wind only' : Av.LEVELS[n]);
const diyChip = (n) => { const c = chip(n); c.textContent = diyWord(n); return c; };
/** One level for every elevation; south and southwest can be higher in spring sun. */
export function diyRose(h, size, north = false) {
  return drawRose(size, h ? `DIY estimate rose, ${diyWord(h.level)}` : 'No DIY rating', (a) => (h ? { fill: Av.COLORS[a === 4 || a === 5 ? h.sunny : h.level], 'fill-opacity': 0.8, stroke: '#d9a6ff', 'stroke-width': north ? 1 : 1.6 } : { fill: '#1a222c', stroke: '#d9a6ff', 'stroke-width': north ? 1 : 1.6 }), north);
}
/** Where it snowed and where it rained in the last 24 hours. */
export function lineText({ now, low, high, snow }, area) {
  const ft = (x) => (Math.max(0, Math.round(x / 100)) * 100).toLocaleString();
  if (snow === null) return now === null ? null : now < 50 ? 'No rain or snow in these 24 hours. It is cold enough to snow down to sea level.' : `No rain or snow in these 24 hours. The snow line is at about ${ft(now)} ft.`;
  if (snow === 0) return 'Too warm: rain to the top of this circle.';
  const some = snow < 0.95 ? ' For part of the time it rained to the top.' : '';
  if (high < 50) return 'Snow down to sea level.';
  return `Snow above ${high - low >= 400 ? `a line that moved between ${low < 50 ? 'sea level' : `${ft(low)} ft`} and about ${ft(high)} ft` : `about ${ft(Math.max(50, (low + high) / 2))} ft`}, rain below.${some}${high > area.mid ? ' That line is above most of the ground here: less snow fell lower down.' : ''}`;
}
const lineNote = (h, area) => h.line && lineText(h.line, area) && el('p.snowline', el('strong', 'Snow line: '), lineText(h.line, area));
const diyRows = (h, area, est) => {
  const from = est.windFrom?.(h.t);
  const cell = (x, f) => (x === null || x === undefined ? '–' : f(x)), deg = (x) => `${Math.round(x)}°F`, mph = (x) => `${Math.round(x)} mph`;
  const row = (name, v, f, note) => el('tr', el('td', name, note && el('div.mute', note)), el('td', cell(v.station, f)), el('td', cell(v.model, f)), el('td', el('strong', cell(v.used, f))));
  return el('table', el('thead', el('tr', ['Last 24 hours', 'Station', 'Model', 'Used'].map((t) => el('th', t)))), el('tbody',
    row('New snow', h.snow, inches, area.parts ? `station: ${area.parts[0].name} gauge, above the snow line` : area.snow === 'gauge' ? 'station gauge, above the snow line' : 'above the snow line'), row('Wind', h.wind, mph, from ? `station gust: ${from}; model ridge wind` : area.wind ? 'station gust, model ridge wind' : 'station has no wind sensor'), row('Warmest', h.temp, deg, `moved to ${area.ridge.toLocaleString()} ft`)));
};
const sunNote = (h) => h.sunny > h.level && el('p', el('strong', `South and southwest: ${diyWord(h.sunny)}. `), 'Up one level for sun on a day forecast above freezing.');
const late = (t) => t >= Wx.dangerEnds(Date.now());
const missing = (est, t) => el('div.box.warn', el('strong', 'No DIY rating'), `${late(t) ? 'DIY danger stops two days after today, because the weather forecast gets too uncertain.' : est?.why ?? (est?.partial ? `${est.partial} Nothing covers this time.` : 'Nothing covers this time.')} That does not mean low danger.`);

// ---- DIY predictions in the centers' zones ----
const TESTED = 'Tested on 227 past days at Turnagain and Hatcher Pass with the weather that really followed, which is better than any forecast: it matched the center’s rating 70% of the time a day ahead. Two days ahead it matched 45%, and read lower on almost half the days.';
/** The prediction for one moment, with what it is made of. */
function predicted(pred, time) {
  const h = pred.at(time), cell = (v, f) => (v === null ? '–' : f(v));
  return [el('div.box.diy', el('strong', `DIY prediction, not a forecast: ${diyWord(h.level)}`), `For ${dayTime(time)}. No avalanche center has rated this time. ${LAYERS_NOTE}`), sunNote(h),
    el('p.mute', pred.seed ? `Starts from the center’s ${Av.LEVELS[pred.seed.level]}, which ${pred.seed.end > Date.now() ? 'ends' : 'ended'} ${dayTime(pred.seed.end)}, then adds forecast snow, wind and warmth. Read the new official forecast once it is out.` : 'The center has given no rating in the last week, so this comes from modeled snow, wind and warmth alone.'),
    el('div.bands', [['New snow', h.snow.used, inches], ['Ridge wind', h.wind.used, (x) => `${Math.round(x)} mph`], [`Warmest, at ${pred.place.ridge.toLocaleString()} ft`, h.temp.used, (x) => `${Math.round(x)}°F`]].map(([name, v, f]) => el('div', el('span', name), el('strong', cell(v, f))))),
    el('p.mute', `Forecast for up to 24 hours before that time, at one point in the middle of the zone. ${TESTED}`)];
}
/** Danger 24 and 48 hours from now: the center's own where it has one, else the DIY prediction. */
function aheadRows(zone, product, pred, now) {
  const rows = [24, 48].map((h) => { const t = now + h * HOUR - 6e4, n = Av.levelAt(zone, product, t, now), d = n ? null : pred.at(t); return el('div', el('span', `+${h} h · ${at(t, { weekday: 'short', hour: 'numeric' })}`), n ? chip(n) : d ? diyChip(d.sunny) : el('span.mute', 'No rating'), el('span.mute', n ? 'Official outlook' : d ? 'DIY prediction' : '')); });
  return [el('h3', 'Looking ahead'), el('div.bands', { id: 'ahead-rows' }, rows)];
}

export function diySheet({ diy: area, est, time, retry }) {
  const h = est?.at(time), body = [notForecast(area.official ? `This station is inside the official ${area.official} zone: use the official forecast there. This estimate is only for the part of the circle that no avalanche center covers.` : est ? undefined : '')];
  if (!est) body.push(el('p.mute', 'Loading the station…'));
  else if (!h) body.push(missing(est, time));
  else if (est.partial) body.push(el('div.box.warn', el('strong', 'Only half the data'), est.partial));
  if (est && !late(time) && (!h || est.partial) && retry) body.push(el('button.main.wide', { type: 'button', id: 'diy-again', onclick: retry }, 'Try again'));
  if (!est || !h) { /* nothing to rate */ }
  else {
    body.push(el('p.mute', `For ${dayTime(time)}. ${est.read && time > est.read + HOUR ? 'After the last station reading, so partly or fully weather forecast. ' : ''}Move the slider to change it.`),
      el('div.prob', diyRose(h, 92, true), el('div.bands', el('div', el('span', 'Estimate'), diyChip(h.level)))), sunNote(h),
      h.level > h.raw && el('p.mute', `The last 24 hours alone would give ${Av.LEVELS[h.raw]}. The rest is left over from earlier days: bigger storms take longer to fade.`),
      lineNote(h, area), diyRows(h, area, est));
    const g = est.gust(time), start = Wx.alaskaMidnight(Date.now()) + 12 * HOUR, days = Array.from({ length: 3 }, (_, i) => start + i * 24 * HOUR).map((t) => [t, est.at(t)]).filter((d) => d[1]);
    if (g !== null) body.push(el('p.mute', `Model gusts reach ${Math.round(g)} mph.`));
    const past = [3, 2, 1].map((i) => { const t = start - i * 24 * HOUR, d = est.at(t); return [t, d && !(d.level === 1 && d.snow.model === null) ? d : null]; }); // a station alone never gives Low
    body.push(el('h3', 'At noon each day'), el('div.bands', days.map(([t, d]) => el('div', el('span', at(t, { weekday: 'short', month: 'short', day: 'numeric' })), diyChip(d.level)))));
    body.push(el('h3', 'Past three days, recalculated'), el('div.bands', { id: 'diy-past' }, past.map(([t, d]) => el('div', el('span', at(t, { weekday: 'short', month: 'short', day: 'numeric' }), d && d.snow.station === null && d.wind.station === null && el('span.mute', ' model only')), d ? diyChip(d.level) : el('span.mute', 'No data')))),
      el('p.mute', 'At noon, worked out now from station readings and the weather model with today’s rules. Not what the app showed then, and not an official forecast.'));
  }
  if (est?.silent?.length && est.read) body.push(el('p.mute', `Not read this time: ${est.silent.join(', ')}. The other stations are used.`));
  if (est?.now && est.read) body.push(el('p.mute', `${area.parts ? `${area.parts.length - est.silent.length} stations combined` : `Station at ${area.feet.toLocaleString()} ft`}, read ${dayTime(est.read)}: ${[est.now.depth !== null && `${Math.round(est.now.depth)} in snow depth`, est.now.temp !== null && `${Math.round(est.now.temp)}°F`, area.wind && est.now.wind !== null && `wind ${Math.round(est.now.wind)}, gust ${Math.round(est.now.gust ?? est.now.wind)} mph`].filter(Boolean).join(', ')}.`));
  body.push(el('p.mute', CHECKED), area.parts && el('p.mute', 'No working mountaintop wind station stands within 5 miles, so ridge wind comes from the weather model.'), el('p', ...Diy.spots(area).flatMap((q, i) => [i ? ' · ' : '', link(q.link ?? area.link, area.parts ? q.name : `Station page (${area.feed})`)])));
  openSheet(`DIY · ${area.name}`, body);
}

export function diyAbout() {
  const flip = (v) => () => { Diy.turn(v); location.reload(); };
  openSheet('DIY danger', notForecast('It fills in only where or when no avalanche center has a rating.'), el('p', `${Diy.DIY.length} circles of ${Diy.MILES} miles around weather stations: ${Diy.DIY.map((a) => a.name).join(', ')}. Where a circle overlaps an official zone, the official forecast is used.`), el('p.mute', CHECKED),
    el('p', 'Predictions stop two days after today, Alaska time: tap +24 h or +48 h on the map. In the avalanche centers’ zones they start from the latest official rating and add forecast snow, wind and warmth. Dashed outlines and the word DIY mark them. An official rating always wins.'), el('p.mute', TESTED), el('p', 'For people who already make their own avalanche calls in the field.'),
    el('button.main.wide', { type: 'button', id: 'diy-flip', onclick: flip(!Diy.isOn()) }, Diy.isOn() ? 'Turn DIY off, on this phone' : 'Turn DIY on'));
}
function diyDanger({ area, est }, k, { samples, spacing }, time, pass) {
  const on = (s) => s.diy === k, enter = time + pass[samples.findIndex(on)], h = est?.at(enter), head = el('p.zone', el('strong', `DIY · ${area.name}`), el('span.mute', ` · ${mi(Plan.lengthWhere(samples, spacing, on))}, from ${clock(enter)}`));
  return h ? [head, el('div.box.diy', el('strong', `${diyWord(h.level)} · personal estimate, not a forecast`), LAYERS_NOTE), est.partial && el('div.box.warn', est.partial), sunNote(h), lineNote(h, area), diyRows(h, area, est)] : [head, missing(est, enter)];
}

function profile(route, marks) {
  const s = route.samples, W = 340, H = 70, e = s.map((p) => p.elev * FT), lo = Math.min(...e), hi = Math.max(...e, lo + 1);
  const x = (i) => (i / (s.length - 1)) * W, y = (v) => 62 - ((v - lo) / (hi - lo)) * 50;
  const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', role: 'img', 'aria-label': `Elevation profile, ${ft(lo)} to ${ft(hi)} feet` });
  for (const { parts, color } of marks) for (const p of parts) g.append(svg('rect', { x: x(p.from), y: 0, width: Math.max(2, x(p.to) - x(p.from)), height: H, fill: color, 'fill-opacity': 0.35 }));
  g.append(svg('polyline', { points: e.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' '), fill: 'none', stroke: '#ff453a', 'stroke-width': 1.8 }),
    svg('text', { x: 2, y: 10, 'font-size': 10, fill: '#9aa7b4' }, `${ft(hi)} ft`), svg('text', { x: 2, y: 69, 'font-size': 10, fill: '#9aa7b4' }, `${ft(lo)} ft`));
  return g;
}

/** Terrain flags for a route. They depend on the ground only, not on the forecast. */
export function terrainFlags(route) {
  const part = (key) => Plan.stretches(route.samples, route.spacing, (s) => s[key]), sum = (a) => a.reduce((t, p) => t + p.length, 0), out = [];
  const add = (key, title, text, cls = 'warn') => { const parts = part(key); if (parts.length) out.push({ key, parts, title: `${title} · ${mi(sum(parts))}`, text, cls }); };
  add('face', 'Steep face you chose', `Your middle point sends the line up open ground of 45° or more, up to ${Math.round(route.stats.maxFace)}°. The app never picks such ground by itself. A fall or a slide here could kill you. The map can miss cliffs, cornices and ice. Look at the face yourself before you commit.`, 'bad');
  add('above', 'Avalanche slopes above you', 'Slopes of 30° or more stand above this part of the line and could reach it, even where the ground under you is flat. Screened from elevation only, out to about a mile.', 'bad');
  add('drop', 'Steep drop below', 'You cross a slope of 30° or more that runs into ground of 50° or more. A slide or fall could carry you over it.');
  add('ridge', 'Narrow ridge', 'The ground falls away at 35° or more on both sides. Watch for cornices.');
  for (const name of route.parks ?? []) out.push(name.startsWith('Glacier')
    ? { key: 'park', parts: [], title: `Enters ${name}`, text: 'Its backcountry needs a winter permit from November 15, and some areas close for avalanche control with artillery. The app does not show which. Check Parks Canada first.', cls: 'bad' }
    : { key: 'park', parts: [], title: `Enters ${name}`, text: 'You need a park pass. Check Parks Canada for closures and permits first.', cls: 'warn' });
  add('glacier', 'Glacier', 'The line crosses mapped glacier. Expect crevasses that the map does not show. Glacier travel needs its own training, gear and partners.');
  return out;
}

/** The line's forecast zones in the order you reach them, each with the ratings and problems for when you get there. */
export function lineZones(route, time) {
  const { samples, spacing } = route, pass = Plan.passing(samples, spacing, Plan.climbTime(route.stats, settings().pace));
  return route.zones.map((z, k) => {
    const on = (s) => s.zone === k, enter = time + pass[samples.findIndex(on)], leave = time + pass[samples.findLastIndex(on)], ratings = Av.ratingsAt(z.product, enter);
    return { ...z, on, enter, leave, ratings, problems: ratings ? Plan.problemStretches(samples, spacing, z.product, z.bands, on) : [] };
  });
}

function zoneDanger({ zone, bands, assumed, product, failed, sample, savedAt, on, enter, leave, ratings, problems }, { samples, spacing }, many) {
  const out = [], old = savedAt ?? product?.savedAt;
  if (old) out.push(oldCopy(old));
  if (many) out.push(el('p.zone', el('strong', zone.name), el('span.mute', ` · ${mi(Plan.lengthWhere(samples, spacing, on))}, from ${clock(enter)}`)));
  if (ratings?.some(Boolean)) {
    const here = (b) => (s) => on(s) && Av.bandOf(s.elev * FT, bands) === b, used = [2, 1, 0].filter((b) => samples.some(here(b)));
    out.push(el('div.bands', used.map((b) => el('div', el('span', bandNames(bands)[b]), chip(ratings[b]), el('span.mute', mi(Plan.lengthWhere(samples, spacing, here(b))))))));
    if (enter >= +product.expires) out.push(el('p.mute', 'This is the center’s outlook for the next day. Read the new forecast before you go.'));
    else if (leave >= +product.expires) out.push(el('div.box.warn', `This forecast expires at ${clock(+product.expires)}, while you are still on this part of the line.`));
    if (assumed) out.push(el('p.mute', 'Elevation cutoffs are assumed to match Turnagain Pass. Check them in the full forecast.'));
  } else if (zone.fromText && enter < +zone.expires) out.push(el('div.box.warn', el('strong', `${zone.label}, read from the text`), 'The center gave no rating by elevation. This comes from its written summary, so read that first.'));
  else out.push(el('div.box.warn', el('strong', failed ? 'Forecast could not be loaded' : 'No rating for this time'), sample ? 'avalanche.org could not be reached.' : `${zone.name} has no danger rating here that covers it. That does not mean low danger.`));
  if (ratings) {
    for (const { problem, parts } of problems) out.push(el('div.box.warn', el('strong', `Crosses ${problem.name} · ${mi(parts.reduce((a, p) => a + p.length, 0))}`),
      parts.slice(0, 3).map((p) => el('span', `${p.aspects.join(', ')}-facing, ${Math.round(p.slope[0])}° to ${Math.round(p.slope[1])}°, ${ft(p.elev[0])} to ${ft(p.elev[1])} ft`)), parts.length > 3 && el('span.mute', `and ${parts.length - 3} more`)));
    if (!problems.length) out.push(el('p', 'The line itself is not on 30° or steeper ground that this forecast names. Slopes above it may be. This is not a safety rating.'));
  }
  return out;
}

const plainBox = () => el('div.box.warn', el('strong', 'No avalanche or weather information here'), 'The app covers only the map and routes in this region. Slope angle is not a danger rating. Read the avalanche and weather forecasts before you go: ', link('https://avalanche.ca/', 'Avalanche Canada'));
const parkLinks = () => [el('h3', 'Closures and permits'), el('p', link('https://parks.canada.ca/pn-np/bc/glacier/visit/hiver-winter/ski', 'Glacier National Park winter permits')), el('p', link('https://parks.canada.ca/pn-np/bc/revelstoke/bulletins', 'Mount Revelstoke National Park bulletins'))];
/** What the Revelstoke region has and lacks. */
export function plainSheet() {
  openSheet('Revelstoke: map and routes only', plainBox(), el('h3', 'How good the ground data is'),
    el('p', 'Slope angles are coarser here than in Alaska. They come from satellite heights with a point about every 100 ft, so short steep pitches can be missed. Only the ground around town and the ski resort has lidar.'),
    el('p', 'Checked against that lidar, the map colored about 9 of 10 open slopes that are truly 30° or steeper, but only about 3 of 4 in thick forest.'),
    el('p.mute', 'Green dashed lines are national park boundaries. Private land, ski resort rules, heli and cat skiing areas and other closures are not marked.'), parkLinks());
}

export function lineSheet({ route, time }) {
  const { samples, spacing, stats, grids, plain } = route, up = Plan.climbTime(stats, settings().pace), pass = Plan.passing(samples, spacing, up), body = [];
  const flags = terrainFlags(route), zones = lineZones(route, time), bare = Plan.lengthWhere(samples, spacing, (s) => !(s.zone >= 0) && !(s.diy >= 0)), own = route.diy ?? [], many = zones.length > 1 || (zones.length && (bare > 0 || own.length > 0));
  if (!plain) body.push(el('p.mute', `If you start climbing ${dayTime(time)}. Move the slider on the map to change it.`));
  body.push(profile(route, [{ parts: flags.find((f) => f.key === 'above')?.parts ?? [], color: '#ffd166' }, { parts: zones.flatMap((z) => z.problems.flatMap((p) => p.parts)), color: '#f7941e' }]));

  if (!plain) body.push(el('h3', 'Danger on this line'));
  else body.push(plainBox());
  for (const z of zones) { body.push(...zoneDanger(z, route, many)); if (z.pred?.at(z.enter)) body.push(...predicted(z.pred, z.enter)); }
  own.forEach((d, k) => body.push(...diyDanger(d, k, route, time, pass)));
  if (bare && !plain) body.push(el('div.box.warn', el('strong', `No forecast zone · ${zones.length || own.length ? mi(bare) : 'the whole line'}`), 'No avalanche center covers this ground. That does not mean low danger.'));

  body.push(el('h3', 'Terrain flags'));
  for (const f of flags) body.push(el(`div.box.${f.cls}`, el('strong', f.title), el('span', f.text)));
  body.push(el('p.mute', flags.length ? `Yellow on the map marks slopes above you.${route.stats.onFace ? ' Pink marks the steep face you chose.' : ''}${plain ? '' : ' Orange marks forecast problems.'}` : 'None found. That is not a safety rating.'));

  if (plain) return openSheet('Line check', [...body, ...parkLinks()]);

  body.push(el('h3', 'Weather on the line'));
  /** Weather at a sample when you pass it: null past the end of the forecast, undefined when none loaded. */
  const wx = (i) => {
    const s = samples[i], g = s.far ? grids.far : grids.near, t = time + pass[i];
    if (!g) return undefined;
    const h = g.times.findLastIndex((x) => x <= t);
    return h < 0 || t > g.times.at(-1) + HOUR ? null : { ...Wx.weatherAt(g, h, s.lon, s.lat, s.elev), i, t };
  };
  const marks = Plan.markers(samples, spacing), top = samples.reduce((b, s, i) => (s.elev > samples[b].elev ? i : b), 0);
  if (!grids.near && !grids.far) body.push(el('p.mute', 'No weather loaded for this area.'));
  else {
    if (grids.near?.sample || grids.far?.sample) body.push(el('div.box.bad', el('strong', 'Made-up sample weather'), 'Open-Meteo could not be reached.'));
    const oldest = Math.min(...[grids.near, grids.far].map((g) => g?.savedAt ?? Infinity));
    if (oldest < Infinity) body.push(oldCopy(oldest, 'weather'));
    const rows = marks.map(({ name, i }) => {
      const w = wx(i);
      if (!w) return el('tr', el('td', name), el('td', { colSpan: 4 }, w === null ? 'Beyond the forecast' : 'Not loaded'));
      return el('tr', el('td', name, el('div.mute', `${ft(samples[i].elev * FT)} ft, ${clock(w.t)}`)), el('td', `${Math.round(w.temp)}°F`), el('td', `${Wx.compass(w.dir)} ${Math.round(w.wind)}`, el('div.mute', `gust ${Math.round(w.gust)}`)), el('td', inches(w.snow24)), el('td', `${Math.round(w.cloud)}%`));
    });
    const peak = wx(top);
    if (peak) body.push(el(`div.box${Wx.isClear(peak.cloud) ? '' : '.warn'}`, el('div.row', el('strong', 'Clear sky at the high point?'), el('strong', Wx.isClear(peak.cloud) ? 'Yes' : 'No')), el('span.mute', `${Math.round(peak.cloud)}% cloud at ${clock(peak.t)}. Under 50% counts as clear.`)));
    // the worst anywhere on the line, checked about every half mile
    const every = Math.max(1, Math.round(800 / spacing)), all = samples.map((_, i) => i).filter((i) => i % every === 0 || i === samples.length - 1).map(wx), known = all.filter(Boolean);
    if (known.length) {
      const most = (k) => known.reduce((b, w) => (w[k] > b[k] ? w : b)), where = (w) => `at mile ${((w.i * spacing) / Plan.MILE).toFixed(1)}, ${clock(w.t)}`, g = most('gust'), c = most('cloud');
      body.push(el('p', `Strongest gust ${Math.round(g.gust)} mph ${where(g)}. Most cloud ${Math.round(c.cloud)}% ${where(c)}.${known.length < all.length ? ' Part of the line has no weather.' : ''}`));
    }
    body.push(el('table', el('thead', el('tr', ['', 'Temp', 'Wind mph', 'Snow, past 24 h', 'Cloud'].map((h) => el('th', h)))), el('tbody', rows)),
      el('p.mute', 'Model weather for the wider area. Ridges are usually windier than this.'));
  }
  openSheet('Line check', body);
}

// ---- offline areas ----
export function offlineSheet({ areas, note, danger, weather, possible, far, busy, on }) {
  if (!possible) return openSheet('Offline maps', el('div.box.warn', 'This browser cannot keep maps. Private tabs and some built-in browsers block it.'));
  const status = el('p', { id: 'off-status', role: 'status' }, busy ? 'Saving… Keep the app open.' : note), big = (b) => `${Math.round(b / 1e6)} MB`;
  const start = (area) => { for (const b of document.querySelectorAll('.off-go')) b.disabled = true; on.save(area, status); };
  const body = [el('p', 'Save the ground around the middle of the map before you lose signal: a square about 18 miles across, 30 to 40 MB. Use Wi-Fi if you can. Then the map, slope angles and route finder work there without a connection.'),
    el('button.main.wide.off-go', { type: 'button', id: 'off-save', disabled: far || busy, onclick: () => start() }, far ? 'Zoom in to an area first' : 'Save the area on the map'), status];
  if (areas.length) body.push(el('h3', 'On this phone'));
  for (const a of areas) {
    const drop = el('button', { type: 'button', onclick: () => { if (drop.dataset.sure) on.remove(a); else { drop.dataset.sure = '1'; drop.textContent = 'Tap again to remove'; } } }, 'Remove');
    body.push(el('section.saved.area', el('strong', a.name), el('span.mute', a.done ? `Map saved ${dayTime(a.at)} · ${big(a.bytes)}` : busy ? 'Saving now' : 'Not finished: it will not work without signal yet'),
      el('div.pair', a.done || busy ? el('button', { type: 'button', onclick: () => on.show(a) }, 'Show on map') : el('button.off-go', { type: 'button', onclick: () => start(a) }, 'Finish'), drop)));
  }
  if (areas.length) body.push(el('h3', 'Forecasts on this phone'), el('p', `Avalanche danger read ${dayTime(danger)}. Weather read ${dayTime(weather)}.`), el('p.mute', 'These update each time you open the app with signal, so open it just before you go. Without signal the app marks them with the time they were saved, and an expired danger rating turns gray.'));
  body.push(el('p.mute', 'A phone low on space can clear saved maps, and an iPhone may clear them after about a week without a visit. Check here before a trip. Close up, saved contours are a little smoother than online.'));
  openSheet('Offline maps', body);
}

// ---- trip timeline ----
const KEY = 'trip-v1', DEFAULTS = { pace: 'usual', drive: 60, buffer: 30 };
export function settings() { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return DEFAULTS; } }

export function timelineSheet({ route, time, now = Date.now() }) {
  const { plain } = route;
  let ahead = 0; // days from today, picked here where there is no slider
  const draw = () => {
    zone = plain?.tz ?? Wx.TZ;
    const noonOf = (d) => Wx.alaskaMidnight(Wx.alaskaMidnight(time, zone) + (d * 24 + 12) * HOUR, zone) + 12 * HOUR; // again from midnight: clocks change twice a year
    const set = settings(), s = route.samples[0], noon = noonOf(ahead), light = Plan.sun(noon, s.lon, s.lat);
    const t = Plan.timeline(route.stats, light, set.pace, set), row = (cls, when, name, note) => el(`div${cls}`, el('b', clock(when)), el('div', name, el('span', note)));
    const pick = (key, name, options) => {
      const sel = el('select', { onchange: () => { try { localStorage.setItem(KEY, JSON.stringify({ ...settings(), [key]: key === 'pace' ? sel.value : +sel.value })); } catch { /* not saved */ } draw(); } }, options.map(([v, label]) => el('option', { value: v }, label)));
      sel.value = set[key];
      return el('label.set', name, sel);
    };
    const mins = [0, 15, 30, 45, 60, 75, 90, 105, 120, 150, 180, 240, 300, 360];
    openSheet('Trip timeline', el('p.mute', `${at(noon, { weekday: 'long', month: 'long', day: 'numeric' })}, counted back from dark.${plain ? '' : ' Move the slider on the map to change the day.'}`),
      plain && (() => { const sel = el('select', { id: 't-day', onchange: () => { ahead = +sel.value; draw(); } }, Array.from({ length: 7 }, (_, d) => el('option', { value: d }, at(noonOf(d), { weekday: 'short', month: 'short', day: 'numeric' })))); sel.value = ahead; return el('label.set', 'Day', sel); })(),
      t.darkStart && el('div.box.warn', el('strong', 'Not enough daylight'), `To finish on time you would start climbing before first light (${clock(light.dawn)}).`),
      !t.darkStart && now > t.home && now < light.dusk && el('div.box.warn', el('strong', 'Too late for today'), 'The leave-home time has passed.'),
      el('div.stops',
        row('.key', t.home, 'Leave home by', `${span(set.drive * Plan.MIN)} drive. Check the road first.`),
        row('', t.trailhead, 'At the trailhead by', '15 min to gear up and check beacons.'),
        row('', t.start, 'Start climbing by', `${span(t.up)} up, no long breaks.`),
        row('.turn', t.turn, 'Turn around by', 'Turn here wherever you are, summit or not.'),
        row('', t.out, 'Back at the car by', `15 min at the top, about ${span(t.down - 15 * Plan.MIN)} down.`),
        row('', t.dusk, 'Dark', `${span(set.buffer * Plan.MIN)} buffer before the end of civil twilight.`)),
      el('p.mute', `First light ${clock(light.dawn)} · Sunrise ${clock(light.sunrise)} · Sunset ${clock(light.sunset)}. Mountains hide the sun earlier.`),
      plain ? link('https://www.drivebc.ca/', 'DriveBC road conditions') : link('https://511.alaska.gov/', 'Alaska 511 road conditions'), el('h3', 'Your numbers'),
      pick('pace', 'Pace', [['easy', 'Easy'], ['usual', 'Usual'], ['fast', 'Fast']]), pick('drive', 'Drive from home', mins.map((m) => [m, span(m * Plan.MIN)])),
      pick('buffer', 'Buffer before dark', [0, 15, 30, 45, 60, 90].map((m) => [m, `${m} min`])),
      el('p.mute', `Assumes you go home the way you came. Times use the Munter method.${plain ? ' Pacific time.' : ''}`));
    zone = Wx.TZ;
  };
  draw();
}

// ---- several models at one point ----
export async function pointSheet({ lon, lat, metres }) {
  const head = el('p.mute', `${lat.toFixed(3)}, ${lon.toFixed(3)} · ${ft(metres * FT)} ft`), title = 'Forecast at map center';
  openSheet(title, head, el('p', 'Loading five weather models…'));
  let days;
  try { days = await Wx.loadPoint(lon, lat, metres); }
  catch (e) { console.warn(e); return openSheet(title, head, el('div.box.warn', el('strong', 'Forecast unavailable'), 'Open-Meteo did not answer. Try again later.')); }
  const r = ([a, b], unit) => (Math.round(a) === Math.round(b) ? `${Math.round(b)}${unit}` : `${Math.round(a)} to ${Math.round(b)}${unit}`);
  openSheet(title, head, el('p', 'Ranges run from the lowest model to the highest. A wide range means less certainty.'), days.map((d) => el('div.box',
    el('div.row', el('strong', at(d.time + 12 * HOUR, { weekday: 'long', month: 'short', day: 'numeric' })), el('span.mute', d.agree === 'One model' ? 'One model only' : `Models: ${d.agree.toLowerCase()}`)),
    el('div', `Snow ${r(d.snow, ' in')} · Gusts ${d.gust ? r(d.gust, ' mph') : 'unknown'} · ${r([d.low, d.high], '°F')}`),
    el('details', el('summary', 'Each model'), el('table', el('thead', el('tr', ['', 'Snow', 'Gust', 'Low / high'].map((h) => el('th', h)))),
      el('tbody', d.rows.map((m) => el('tr', el('td', m.model), el('td', inches(m.snow)), el('td', m.gust === null ? '–' : `${Math.round(m.gust)} mph`), el('td', `${Math.round(m.low)} / ${Math.round(m.high)}°F`)))))))),
    el('p.mute', 'Agree: snow within 2 in (or half the middle value) and gusts within 15 mph. Split: snow apart by 6 in or more, or gusts by 35 mph. RRFS is high resolution and covers about the first three days.'));
}
