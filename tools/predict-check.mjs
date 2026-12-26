// How well the 24 and 48 hour predictions for the centers' zones would have matched the rating each center then gave.
// They start from a center's rating and add the weather that followed. Past model forecasts are not used: station
// readings stand in for a perfect weather forecast, so the real thing can only do worse.   node tools/predict-check.mjs
import { estimate, gained, HOUR } from '../js/diy-rules.js';
const B = 'https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data', AV = 'https://api.avalanche.org/v2/public/products', DAY = 24 * HOUR;
const total = (water) => { let sum = 0; return gained(water).map((v) => (v === null ? null : (sum += v))); };
const day = (t) => new Date(t).toISOString().slice(0, 10);
const json = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.json(); };
for (const [name, center, zone, id] of [['Turnagain Pass (Tincan)', 'CNFAIC', 2815, '1328:AK:SNTLT'], ['Hatcher Pass (Independence Mine)', 'HPAC', 2152, '1091:AK:SNTL']]) {
  const rows = { 24: [], 48: [] };
  for (const [first, last] of [['2025-11-20', '2026-04-20'], ['2026-11-20', '2026-12-25']]) {
    const [data] = await json(`${B}?stationTriplets=${id}&elements=SNWD,TOBS,WSPDX,WTEQ,PREC&duration=HOURLY&beginDate=${first}&endDate=${last}`), s = Object.fromEntries(data.data.map((d) => [d.stationElement.elementCode, new Map(d.values.map((v) => [Date.parse(`${v.date.replace(' ', 'T')}:00-09:00`), v.value]))]));
    const times = []; for (let t = Date.parse(`${first}T00:00-09:00`); t <= Date.parse(`${last}T23:00-09:00`); t += HOUR) times.push(t);
    const at = (k) => times.map((t) => s[k]?.get(t) ?? null), all = { depth: at('SNWD'), water: [total(at('WTEQ')), total(at('PREC'))], wind: at('WSPDX'), temp: at('TOBS') };
    const run = (a, b, seed) => { const cut = (x) => x.slice(a, b), temp = cut(all.temp); return estimate({ times: cut(times), seed, seen: b - a, station: { depth: cut(all.depth), water: all.water.map(cut), wind: cut(all.wind), temp }, model: { snow: [], wind: [], temp } }); };
    const rated = new Map(); // the day's first rating
    for (const p of await json(`${AV}?avalanche_center_id=${center}&date_start=${first}&date_end=${last}`)) if (p.product_type === 'forecast' && p.status === 'published' && p.danger_rating > 0 && p.forecast_zone.some((z) => z.id === zone)) rated.set(day(Date.parse(p.published_time) - 9 * HOUR), p.danger_rating);
    for (const [d, level] of rated) {
      const start = Date.parse(`${d}T07:00-09:00`), a = times.indexOf(start), from = a + 24; // the rating holds until it expires the next morning; only weather after that counts
      for (const lead of [24, 48]) {
        const t = start + lead * HOUR + 8 * HOUR, real = rated.get(day(t - 9 * HOUR)), b = times.indexOf(t); // 3 pm that day
        if (a < 0 || b < 0 || !real) continue;
        const h = run(from, b + 1, level).at(-1), alone = run(Math.max(0, b - 8 * 24), b + 1).at(-1);
        if (h?.t === t && alone?.t === t) rows[lead].push([real, h.level, level, alone.level]);
      }
    }
  }
  for (const [lead, r] of Object.entries(rows)) {
    const show = (k) => { const pc = (f) => `${Math.round((100 * r.filter(f).length) / r.length)}%`.padStart(4); return `same ${pc((x) => x[k] === x[0])}, within one ${pc((x) => Math.abs(x[k] - x[0]) <= 1)}, lower ${pc((x) => x[k] < x[0])}, two lower ${pc((x) => x[k] < x[0] - 1)}, higher ${pc((x) => x[k] > x[0])}`; };
    console.log(`${name}, ${lead} h ahead, ${r.length} days\n  prediction         ${show(1)}\n  no change at all   ${show(2)}\n  weather rules only ${show(3)}`);
    const rose = r.filter((x) => x[0] > x[2]);
    console.log(`  of ${rose.length} days when the center raised it, the prediction also rose on ${rose.filter((x) => x[1] > x[2]).length}; raised wrongly on ${r.filter((x) => x[1] > x[2] && x[0] <= x[2]).length}`);
  }
}
