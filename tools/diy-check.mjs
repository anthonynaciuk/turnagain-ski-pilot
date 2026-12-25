// How often the DIY rules agree with the avalanche centers' own ratings, from past station readings. Station data only
// (no model), so it is a rough check of the rules and not of the whole feature.   node tools/diy-check.mjs
import { estimate, gained, HOUR } from '../js/diy-rules.js';
const B = 'https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data', AV = 'https://api.avalanche.org/v2/public/products';
const total = (water) => { let sum = 0; return gained(water).map((v) => (v === null ? null : (sum += v))); }; // as the app counts it
const day = (t) => new Date(t).toISOString().slice(0, 10);
async function stations(id, from, to) {
  const j = await (await fetch(`${B}?stationTriplets=${id}&elements=SNWD,TOBS,WSPDX,WTEQ,PREC&duration=HOURLY&beginDate=${from}&endDate=${to}`)).json();
  return Object.fromEntries(j[0].data.map((d) => [d.stationElement.elementCode, new Map(d.values.map((v) => [Date.parse(`${v.date.replace(' ', 'T')}:00-09:00`), v.value]))]));
}
for (const [name, center, zone, id] of [['Turnagain Pass (Tincan)', 'CNFAIC', 2815, '1328:AK:SNTLT'], ['Hatcher Pass (Independence Mine)', 'HPAC', 2152, '1091:AK:SNTL']]) {
  const pairs = [];
  for (const [from, to] of [['2025-11-20', '2026-04-20'], ['2026-11-20', '2026-12-25']]) {
    const s = await stations(id, from, to), t0 = Date.parse(`${from}T00:00-09:00`), times = [];
    for (let t = t0; t <= Date.parse(`${to}T23:00-09:00`); t += HOUR) times.push(t);
    const at = (k) => times.map((t) => s[k]?.get(t) ?? null);
    const temp = at('TOBS'), hours = new Map(estimate({ times, station: { depth: at('SNWD'), water: [total(at('WTEQ')), total(at('PREC'))], wind: at('WSPDX'), temp }, model: { snow: [], wind: [], temp }, seen: times.length }).map((h) => [h.t, h]));
    const list = await (await fetch(`${AV}?avalanche_center_id=${center}&date_start=${from}&date_end=${to}`)).json();
    for (const p of list) if (p.product_type === 'forecast' && p.status === 'published' && p.danger_rating > 0 && p.forecast_zone.some((z) => z.id === zone)) {
      const noon = Date.parse(`${day(Date.parse(p.published_time) - 9 * HOUR)}T15:00-09:00`), h = hours.get(noon);
      if (h) pairs.push([p.danger_rating, h.level]);
    }
  }
  const share = (f) => `${Math.round((100 * pairs.filter(f).length) / pairs.length)}%`;
  console.log(`${name}: ${pairs.length} rated days; same ${share(([a, b]) => a === b)}, within one ${share(([a, b]) => Math.abs(a - b) <= 1)}, DIY lower ${share(([a, b]) => b < a)}, two or more lower ${share(([a, b]) => b < a - 1)}, higher ${share(([a, b]) => b > a)}`);
  for (let a = 1; a <= 5; a++) { const r = pairs.filter((p) => p[0] === a); if (r.length) console.log(`  center ${a}: DIY 1..5 =`, [1, 2, 3, 4, 5].map((b) => r.filter((p) => p[1] === b).length).join(' ')); }
}
