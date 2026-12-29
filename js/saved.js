// Saved lines and peaks. Each time the app opens, every one is checked against the user's own limits for the days ahead.
// The rules are pure functions; the list, the limits and the sheet are below them.
import * as Av from './avalanche.js';
import * as Wx from './weather.js';
import * as Plan from './plan.js';
import * as Diy from './diy.js';
import * as Predict from './predict.js';
import { inArea, plainAt, regionAt } from './regions.js';
import { el, openSheet } from './dom.js';
const when = (t) => new Date(t).toLocaleString('en-US', { timeZone: Wx.TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export const LIMITS = { snow: 8, wind: 30, clear: true, temp: 32, danger: 2 };
const HOUR = Plan.HOUR, DAY = 24 * HOUR, over = (x, max) => x > max + 0.05; // no failing on rounding

/** The daylight hours of the day that contains `noon`, kept between 6 am and 9 pm. */
export function daylight(noon, [lon, lat]) {
  const s = Plan.sun(noon, lon, lat);
  return [Math.max(s.dawn, noon - 6 * HOUR), Math.min(s.dusk, noon + 9 * HOUR)];
}

/** Weather over one day at a line: worst new snow, strongest gust from 24 hours before first light to dark, and at the
 *  high point the average cloud and warmest hour. Null where the forecast does not cover all of it. */
export function dayWeather(grid, item, [from, to]) {
  const { times } = grid, i0 = times.findIndex((t) => t >= from), i1 = times.findLastIndex((t) => t <= to), back = times.findIndex((t) => t >= from - DAY);
  if (i0 < 0 || i1 < i0 || times[0] > from - DAY + HOUR || times.at(-1) < to - HOUR) return null;
  let snow = 0, gust = 0, cloud = 0, temp = -Infinity;
  const [lon, lat] = item.top;
  for (let h = back; h <= i1; h++) for (const p of item.points) {
    const w = Wx.weatherAt(grid, h, ...p);
    gust = Math.max(gust, w.gust, w.wind);
    if (h >= i0) snow = Math.max(snow, w.snow24);
  }
  for (let h = i0; h <= i1; h++) { const w = Wx.weatherAt(grid, h, lon, lat, item.metres); cloud += w.cloud / (i1 - i0 + 1); temp = Math.max(temp, w.temp); }
  return { snow, gust, cloud, temp };
}

/** Compares one day with the limits. `ratings`: [{level, name, diy}] for that day, level 0 = none issued.
 *  state: 'yes' weather and danger both within the limits, 'weather' weather only, 'no' something is over, 'unknown'. */
export function judge(w, ratings, limits, warning = false) {
  if (!w) return { state: 'unknown', why: ['the forecast does not cover this day'] };
  const why = [], n = (x) => Math.round(x);
  if (over(w.snow, limits.snow)) why.push(`${n(w.snow)} in new snow in 24 h`);
  if (over(w.gust, limits.wind)) why.push(`gusts to ${n(w.gust)} mph`);
  if (limits.clear && !Wx.isClear(w.cloud)) why.push(`${n(w.cloud)}% cloud`);
  if (limits.temp !== null && w.temp >= limits.temp) why.push(`up to ${n(w.temp)}°F at the high point`);
  if (warning) why.push('avalanche warning');
  for (const r of ratings) if (r.level > limits.danger) why.push(`${r.ahead ? 'DIY prediction' : r.diy ? 'DIY estimate' : 'official danger'} ${Av.LEVELS[r.level]}`);
  if (why.length) return { state: 'no', why };
  // Only an official rating on every part of the line counts. A DIY estimate can hold a day back, never carry it.
  // A prediction for the hours after a rating ends does not take that rating away.
  const official = ratings.filter((r) => !r.ahead);
  return { state: official.length && official.every((r) => r.level && !r.diy) ? 'yes' : 'weather', why };
}

/** Which official zones and DIY areas a line touches. `bare` when part of it is in neither. */
export function covers(item, fc) {
  const zones = new Set(), diy = new Set(); let bare = false;
  for (const p of item.points) {
    const f = Av.zoneOn(fc, p, regionAt(...p)?.zone), own = f ? null : Diy.diyAt(...p);
    if (f) zones.add(f); else if (own) diy.add(own); else bare = true;
  }
  return { zones: [...zones], diy: [...diy], bare };
}

/** Every day ahead for one saved line: [{time, today, tomorrow, weather, ratings, state, why}]. */
export function checkLine(item, { grid, zones = [], diy = [], bare = false }, limits, now = Date.now()) {
  const noon = Wx.alaskaMidnight(now) + 12 * HOUR, out = [];
  for (let d = 0; d < 6; d++) {
    const time = Wx.alaskaMidnight(noon + d * DAY) + 12 * HOUR; let [from, to] = daylight(time, item.top); // again from midnight: clocks change twice a year
    if (!d) { if (now > to - HOUR) continue; from = Math.max(from, Math.floor(now / HOUR) * HOUR); }
    const w = dayWeather(grid, item, [from, to]), at = Math.max(time, now), near = d < 2;
    if (!w && d > 1) continue; // past the end of the forecast
    // A center rates today and tomorrow only. The highest rating of the day's first and middle hours counts.
    // The DIY part reaches two days after today, so it can hold back the day after tomorrow too.
    const own = (est) => Math.max(0, ...[from, at, to].map((t) => est?.at(t)?.sunny ?? 0)), guess = d < 3 ? [...zones.filter((z) => z.pred), ...(near ? [] : diy)].map(({ zone, area, pred, est }) => ({ name: (zone ?? area).name, diy: true, level: own(pred ?? est) })).filter((r) => r.level).map((r) => ({ ...r, ahead: true })) : [];
    const ratings = [...(near ? [...zones.map(({ zone, product }) => ({ name: zone.name, level: Math.max(Av.levelAt(zone, product, from, now), Av.levelAt(zone, product, at, now)) })),
      ...diy.map(({ area, est }) => ({ name: area.name, diy: true, level: own(est) })), ...(bare ? [{ name: '', level: 0 }] : [])] : []), ...guess];
    out.push({ time, day: d, weather: w, ratings, ...judge(w, ratings, limits, near && zones.some(({ zone }) => zone.warning && zone.current && from < +zone.expires)) });
  }
  return out;
}

const dayName = (d) => (d.day === 0 ? 'today' : d.day === 1 ? 'tomorrow' : new Date(d.time).toLocaleDateString('en-US', { timeZone: Wx.TZ, weekday: 'long' }));
/** One line for the panel: the nearest day that fits, over all saved lines. */
export function headline(all) {
  const n = all.length, results = all.filter((r) => !r.plain);
  if (n && !results.length) return `Saved lines (${n})`;
  const old = results.some((r) => r.old) ? ' (saved data, may be out of date)' : '', good = results.flatMap(({ item, days }) => days.filter((d) => d.state === 'yes' || d.state === 'weather').slice(0, 1).map((d) => ({ item, d }))).sort((a, b) => a.d.day - b.d.day);
  if (!results.some((r) => r.days.length)) return `Saved lines (${n}): could not be checked`;
  if (!good.length) return `Saved lines (${n}): no day ahead is within your limits${old}`;
  const { item, d } = good[0], more = good.length - 1;
  return `${item.name}: ${d.state === 'yes' ? 'conditions look' : 'weather looks'} supportive ${dayName(d)}${d.state === 'yes' ? '' : ', no official rating for it'}${more ? `. ${more} more` : ''}${old}`;
}

// ---- kept on this phone ----
const KEY = 'saved-lines-v1', SET = 'saved-limits-v1', MOST = 30;
const read = (k, none) => { try { return JSON.parse(localStorage.getItem(k)) ?? none; } catch { return none; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
export const list = () => read(KEY, []);
export const limits = () => ({ ...LIMITS, ...read(SET, {}) });
/** Adds one, or says why it could not. */
export function add(item) {
  const all = list();
  if (all.length >= MOST) return `You can save ${MOST}. Remove one first.`;
  return write(KEY, [...all, { ...item, id: `${Date.now()}` }]) ? '' : 'This browser would not save it. Private tabs often refuse.';
}
const change = (id, f) => write(KEY, list().flatMap((x) => (x.id === id ? f(x) : [x])));

/** Checks every saved line with what the app has loaded. `load` = {near, far} weather promises. */
export async function checkAll(load, items = list()) {
  if (!items.length) return [];
  const plain = (item) => plainAt(...item.top) && { item, days: [], plain: true, problem: 'Map and routes only here: no weather or avalanche check for this line.' };
  if (items.every(plain)) return items.map(plain);
  const [near, far, z] = await Promise.all([load.near, load.far, Av.loadZones()]), set = limits();
  return Promise.all(items.map(async (item) => {
    if (plain(item)) return plain(item);
    const grid = item.points.every((p) => inArea(...p)) ? near : far;
    if (grid.sample) return { item, days: [], problem: 'The weather service could not be reached, so this was not checked.' };
    const c = z.sample ? { zones: [], diy: [], bare: true } : covers(item, z.fc);
    const zones = await Promise.all(c.zones.map(async (f) => {
      const zone = Av.readZone(f); let product = null;
      try { product = await Av.loadProduct(zone.center, zone.id); } catch (e) { console.warn('Saved lines:', e); }
      const whole = Av.withText(zone, product);
      return { zone: whole, product, pred: await Predict.forZone(whole, product) };
    }));
    const diy = await Promise.all((Diy.isOn() ? c.diy : []).map(async (area) => ({ area, est: await Diy.loadArea(area.id) })));
    const old = Math.min(...[grid.savedAt, z.savedAt, ...zones.map((q) => q.product?.savedAt)].filter(Boolean));
    return { item, old: old < Infinity ? old : null, days: checkLine(item, { grid, zones, diy, bare: c.bare || (!Diy.isOn() && c.diy.length > 0) }, set), problem: z.sample ? 'The avalanche forecast service could not be reached, so this is weather only.' : '' };
  }));
}

const WORD = { yes: 'Conditions look supportive', weather: 'Weather looks supportive', no: 'Outside your limits', unknown: 'Not known' };
function dayRow(d) {
  const w = d.weather, rated = d.ratings.filter((r) => r.level);
  const danger = d.day > 1 ? ['Weather only: no official danger rating this far ahead.', ...rated.map((r) => `DIY prediction (${r.name}), not a forecast: ${Av.LEVELS[r.level]}.`)].join(' ')
    : [...rated.map((r) => `${r.ahead ? `DIY prediction (${r.name}), later that day, not a forecast` : r.diy ? `DIY estimate (${r.name}), not a forecast` : `Official danger, ${r.name}`}: ${Av.LEVELS[r.level]}.`), d.ratings.some((r) => !r.level || (r.diy && !r.ahead)) || !d.ratings.length ? 'No official rating for all of it. That does not mean low danger.' : ''].filter(Boolean).join(' ');
  return el(`div.box.day-${d.state}`, el('div.row', el('strong', new Date(d.time).toLocaleDateString('en-US', { timeZone: Wx.TZ, weekday: 'short', month: 'short', day: 'numeric' }) + (d.day < 2 ? ` · ${dayName(d)}` : '')), el('strong', WORD[d.state])),
    d.why.length > 0 && el('div', `${d.why.join(', ')}.`.replace(/^./, (c) => c.toUpperCase())),
    w && el('div.mute', `New snow ${w.snow < 1 ? w.snow.toFixed(1) : Math.round(w.snow)} in · gusts ${Math.round(w.gust)} mph · ${Math.round(w.cloud)}% cloud · high ${Math.round(w.temp)}°F`), el('div.mute', danger));
}

/** The list. `on` = {open(item), changed()}; `results` is null while the check is running. */
export function savedSheet(results, on) {
  const items = list(), set = limits(), body = [];
  if (!items.length) body.push(el('p', 'Nothing saved yet. Draw a line, or tap one point on a peak, then tap Save.'));
  else body.push(el('div.box.warn', el('strong', 'Within your limits is not a go-ahead'), 'It checks only the limits below. It does not know the snowpack or buried weak layers. Read the full avalanche forecast before you go.'));
  for (const item of items) {
    const r = results?.find((x) => x.item.id === item.id);
    const name = el('input', { value: item.name, maxLength: 60, onchange: () => { change(item.id, (x) => [{ ...x, ...(name.value.trim() ? { name: name.value.trim(), named: true } : {}) }]); on.changed(); } });
    name.setAttribute('aria-label', 'Name');
    const drop = el('button', { type: 'button', onclick: () => { if (drop.dataset.sure) { change(item.id, () => []); on.changed(); } else { drop.dataset.sure = '1'; drop.textContent = 'Tap again to remove'; } } }, 'Remove');
    body.push(el('section.saved', name, r ? [r.problem && el('div.box.warn', r.problem), r.old && el('div.box.warn', el('strong', `Checked with data saved ${when(r.old)}`), 'No connection to at least one forecast service. A newer forecast may differ.'), ...r.days.map(dayRow)] : el('p.mute', 'Checking…'),
      el(item.ends ? 'div.pair.three' : 'div.pair', el('button', { type: 'button', onclick: () => on.open(item) }, 'Show on map'), item.ends && el('button', { type: 'button', onclick: () => on.share(item) }, 'Share'), drop)));
  }
  const pick = (key, label, options) => {
    const s = el('select', { onchange: () => { write(SET, { ...limits(), [key]: JSON.parse(s.value) }); on.changed(); } }, options.map(([v, t]) => el('option', { value: JSON.stringify(v) }, t)));
    s.value = JSON.stringify(set[key]); s.dataset.limit = key;
    return el('label.set', label, s);
  };
  body.push(el('h3', 'Your limits'), pick('snow', 'New snow in 24 hours', [2, 4, 6, 8, 10, 12, 18].map((n) => [n, `${n} in or less`])), pick('wind', 'Gusts, that day and 24 h before', [15, 20, 25, 30, 35, 40].map((n) => [n, `${n} mph or less`])),
    pick('clear', 'Clear sky (under 50% cloud)', [[true, 'Yes'], [false, 'Doesn’t matter']]), pick('temp', 'Below, at the high point', [[25, '25°F'], [28, '28°F'], [32, '32°F, freezing'], [36, '36°F'], [null, 'Any temperature']]),
    pick('danger', 'Highest danger rating', [1, 2, 3].map((n) => [n, Av.LEVELS[n]])),
    el('p.mute', 'Checked each time you open the app, for daylight hours, up to six days ahead. A web page cannot alert you while it is closed. Official danger ratings exist only for today and tomorrow. Model weather reads low on ridges. Saved on this phone only.'));
  openSheet('Saved lines', body);
}
