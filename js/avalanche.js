// Avalanche forecasts from the public avalanche.org feeds.
// Format: https://github.com/NationalAvalancheCenter/Avalanche.org-Public-API-Docs
import { keep, saved } from './store.js';
const API = 'https://api.avalanche.org/v2/public';
export const CENTER_URL = 'https://avalanche.org/';
export const LEVELS = ['No rating', 'Low', 'Moderate', 'Considerable', 'High', 'Extreme'];
export const COLORS = ['#8A97A4', '#50B848', '#FFF200', '#F7941E', '#ED1C24', '#231F20'];
export const ASPECTS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
export const BANDS = ['lower', 'middle', 'upper'];
const DAY = 864e5;

function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function contains(geom, p) {
  const polys = geom?.type === 'Polygon' ? [geom.coordinates] : geom?.type === 'MultiPolygon' ? geom.coordinates : [];
  return polys.some((r) => inRing(p, r[0]) && !r.slice(1).some((hole) => inRing(p, hole)));
}

/** The forecast zone under a point, or the area's main zone when the point is in none. */
export function pickZone(fc, point, fallbackId) {
  const f = fc?.features ?? [];
  return f.find((z) => contains(z.geometry, point)) ?? f.find((z) => +z.id === fallbackId);
}

// Dates without a time zone are UTC: the forecast feed gives the same moments with +00:00.
const date = (s) => {
  if (!s) return null;
  const d = new Date(/(Z|[+-]\d\d:?\d\d)$/.test(s) ? s : s + 'Z');
  return isNaN(d) ? null : d;
};
const level = (n) => (Number.isInteger(n) && n >= 1 && n <= 5 ? n : 0);
const safeLink = (s) => (/^https?:\/\//.test(s ?? '') ? s : CENTER_URL);

export function readZone(f, now = Date.now()) {
  const p = f.properties, n = level(p.danger_level), issued = date(p.start_date), expires = date(p.end_date);
  // A rating is current only when the feed proves it: a rating with no expiry is not trusted.
  const current = n > 0 && !!expires && +expires > now && !(issued && +issued > now + DAY);
  return { id: +f.id, name: p.name, center: p.center_id, centerName: p.center ?? '', level: n, label: LEVELS[n], color: COLORS[n],
    advice: p.travel_advice || '', link: safeLink(p.link), issued, expires, current, warning: !!p.warning?.product };
}

/** The zone whose outline holds a point on a line. The area's main zone stands in only when the feed gives it no
 *  outline: a rating must not be claimed for ground outside the zone it was written for. */
export function zoneOn(fc, point, fallbackId) {
  const f = pickZone(fc, point, fallbackId);
  return f && (!f.geometry || contains(f.geometry, point)) ? f : undefined;
}

/** Plain text from the feed's HTML. Always shown with textContent, never as HTML. */
export function plain(html) {
  if (!html) return '';
  const spaced = html.replace(/<\/(p|li|div|h\d)>|<br\s*\/?>/gi, ' $&');
  const s = typeof DOMParser === 'undefined' ? spaced.replace(/<[^>]*>/g, '') : new DOMParser().parseFromString(spaced, 'text/html').body.textContent;
  return s.replace(/\s+/g, ' ').trim();
}

/** Newest published forecast or summary for a zone. */
export function pickProduct(list, zoneId) {
  return (list ?? []).filter((p) => p.status === 'published' && ['forecast', 'summary'].includes(p.product_type) && p.forecast_zone?.some((z) => +z.id === zoneId))
    .sort((a, b) => +date(b.published_time) - +date(a.published_time))[0];
}

/** The danger level a text-only summary states, or 0. It must say so outright ("danger is moderate", "LOW avalanche
 *  danger"); the highest one counts. Nothing is guessed from wording such as "easy to trigger", and sentences about
 *  schedules, other days or what-ifs are skipped. */
export function levelInText(text) {
  const W = '(low|moderate|considerable|high|extreme)', skip = /\b(mean|means|period|periods|publish|published|scale|ratings? begin|if|could|may|might|yesterday|tomorrow|tonight|later|was|were|had|last|until|not|no longer|drop|rise|increase|decrease)\b|n[’']t\b/i;
  const says = [new RegExp(`\\b(?:danger|hazard)(?: rating| level)?(?: (?:is|remains|stays|today is))?:? (?:(?:at|rated|still|now|generally|overall) )*${W}\\b`, 'gi'), new RegExp(`\\b${W} (?:avalanche )?(?:danger|hazard)\\b`, 'gi')];
  let top = 0;
  for (const s of text.split(/(?<=[.!?])\s+|\s\|\s/)) if (!skip.test(s)) for (const re of says) for (const m of s.matchAll(re)) top = Math.max(top, LEVELS.findIndex((l) => l.toLowerCase() === m[1].toLowerCase()));
  return top;
}
/** A zone whose center gave no rating but whose current summary states a level in words. */
export function withText(zone, product, now = Date.now()) {
  const n = product?.textLevel;
  if (zone.current || !n || !product.expires || +product.expires <= now) return zone;
  return { ...zone, level: n, label: LEVELS[n], color: COLORS[n], current: true, fromText: true, expires: product.expires };
}

export function readProduct(p) {
  const day = (d) => { const r = p.danger?.find((x) => x.valid_day === d); return r ? BANDS.map((b) => level(r[b])) : null; };
  return {
    type: p.product_type, author: p.author ?? '', issued: date(p.published_time), expires: date(p.expires_time),
    today: day('current'), tomorrow: day('tomorrow'),
    textLevel: p.product_type === 'summary' ? levelInText(`${plain(p.bottom_line)} | ${plain(p.hazard_discussion)}`) : 0,
    bottomLine: plain(p.bottom_line), discussion: plain(p.hazard_discussion),
    problems: (p.forecast_avalanche_problems ?? []).sort((a, b) => a.rank - b.rank).map((q) => ({
      name: q.name, likelihood: q.likelihood ?? '', size: (q.size ?? []).map(Number), text: plain(q.discussion),
      at: new Set((q.location ?? []).map((s) => s.toLowerCase()))
    }))
  };
}

/** Ratings [lower, middle, upper] that the center issued for a moment, or null when it issued none. */
export function ratingsAt(product, time) {
  if (!product?.issued || !product.expires || time < +product.issued) return null;
  if (time < +product.expires) return product.today;
  return time < +product.expires + DAY ? product.tomorrow : null;
}
/** One level for a zone at a moment: the highest band the center rated for it, else its overall rating while that is
 *  current, else 0. Once a forecast has expired its outlook no longer counts: the area shows as expired too. Hours
 *  already past today count as now. */
export function levelAt(zone, product, time, now = Date.now()) {
  const t = Math.max(time, now), live = product?.expires && now < +product.expires, top = Math.max(0, ...((live && ratingsAt(product, t)) || []));
  return top || (zone.current && t < +zone.expires ? zone.level : 0);
}
export const bandOf = (feet, [low, high]) => (feet >= high ? 2 : feet >= low ? 1 : 0);
export const hits = (problem, aspect, band) => problem.at.has(`${ASPECTS[aspect]} ${BANDS[band]}`);

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`avalanche.org answered ${res.status}`);
  return res.json();
}

let zones;
/** The Alaska outlines and ratings from the last visit, {json, at}, to show while the live ones load. A rating's own expiry still applies. */
export const savedZones = () => saved('zones');
const alaska = (fc) => ({ ...fc, features: fc.features.filter((f) => (f.properties.state ?? 'AK') === 'AK') });
/** Live zones. If the feed fails: the last visit's, with their time in `savedAt`; without those, a made-up sample. */
export function loadZones() {
  return (zones ??= getJson(`${API}/products/map-layer`).then((fc) => {
    if (!fc.features?.length) throw new Error('Empty zone list');
    keep('zones', alaska(fc));
    return { fc, sample: false };
  }).catch(async (e) => {
    console.warn('Avalanche feed:', e);
    zones = null;
    const old = await savedZones();
    if (old) return { fc: old.json, sample: false, savedAt: old.at };
    return { fc: await getJson('data/sample-avalanche.json'), sample: true };
  }));
}

const products = new Map();
/** Full forecast for a zone (danger by elevation, problems by aspect), or null if none this week. */
export function loadProduct(center, zoneId, now = Date.now()) {
  if (!products.has(zoneId)) {
    const ymd = (t) => new Date(t).toISOString().slice(0, 10);
    products.set(zoneId, getJson(`${API}/products?avalanche_center_id=${center}&date_start=${ymd(now - 7 * DAY)}&date_end=${ymd(now + DAY)}`).then(async (list) => {
      const p = pickProduct(list, zoneId), full = p ? await getJson(`${API}/product/${p.id}`) : null;
      keep(`product-${zoneId}`, full);
      return full && readProduct(full);
    }).catch(async (e) => {
      products.delete(zoneId);
      const old = await saved(`product-${zoneId}`);
      if (!old?.json) throw e;
      return { ...readProduct(old.json), savedAt: old.at }; // its own expiry still decides whether it counts
    }));
  }
  return products.get(zoneId);
}
