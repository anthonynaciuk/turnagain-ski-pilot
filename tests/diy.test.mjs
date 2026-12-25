import test from 'node:test';
import assert from 'node:assert/strict';
import { estimate, gained, levelFrom, replay, rise, snowLine, solar, steady, HOUR } from '../js/diy-rules.js';
import { DIY, build, diyAt, owners, turn } from '../js/diy.js';
import { combine, fromNws, fromUsgs } from '../js/diy-feeds.js';
import { lineText } from '../js/sheets.js';
import { cellsIn, detailed } from '../js/regions.js';

test('the owner’s table: wind by new snow', () => {
  const cold = (w) => [0.9, 1, 6, 10, 16].map((s) => levelFrom(w, s, 20));
  assert.deepEqual(cold(24), [1, 2, 2, 3, 4]);
  assert.deepEqual(cold(25), [2, 2, 3, 3, 4]);
  assert.deepEqual(cold(35), [3, 3, 3, 4, 4]);
  assert.deepEqual(cold(50), [3, 3, 4, 4, 4]);
});
test('warmth: nothing below freezing, wind and snow together from 0 °C, everything from 3 °C', () => {
  assert.equal(levelFrom(36, 7, 31.9), 3);
  assert.equal(levelFrom(36, 7, 32), 4);
  assert.equal(levelFrom(36, 5, 33), 3); // needs both
  assert.equal(levelFrom(10, 0, 37.5), 2);
  assert.equal(levelFrom(10, 20, 38), 5);
});
// The owner's eight test storms: [inches, mph] on the storm day, then days 1 to 6. L M C H.
const STORMS = [
  ['16 in, 50 mph', [[16, 50]], 'HCCMMML'],
  ['16 in, calm', [[16, 10]], 'HCCMMML'],
  ['12 in, calm', [[12, 10]], 'CCMMMLL'],
  ['3 in, 40 mph', [[3, 40]], 'CCMMMLL'],
  ['no snow, 55 mph', [[0, 55]], 'CCMMMLL'],
  ['3 in, calm', [[3, 10]], 'MMLLLLL'],
  ['3 in a day for three days, calm', [[3, 10], [3, 10], [3, 10]], 'MMMMMLL'],
  ['16 in and 50 mph, then 40 mph on day 3', [[16, 50], [0, 10], [0, 10], [0, 40]], 'HCCCCMM']
];
for (const [k, [name, days, want]] of STORMS.entries()) test(`storm ${k + 1}: ${name}`, () => {
  for (const hoursOfSnow of [1, 12, 24]) { // all at once, over half a day, over the whole day
    const times = Array.from({ length: 9 * 24 }, (_, i) => i * HOUR), on = (i) => days[Math.floor(i / 24) - 2] ?? [0, 10], none = times.map(() => null);
    const out = estimate({ times, seen: -1, station: { depth: none, wind: none, temp: none }, model: { snow: times.map((_, i) => (i % 24 < hoursOfSnow ? on(i)[0] / hoursOfSnow : 0)), wind: times.map((_, i) => on(i)[1]), temp: times.map(() => 15) } });
    assert.equal(Array.from({ length: 7 }, (_, d) => ' LMCHE'[out[(d + 3) * 24 - 1].level]).join(''), want, `${hoursOfSnow} h of snow a day`);
  }
});
test('water readings that swing up and down add no snow; a storm still counts, once', () => {
  const sum = (a) => gained(a).reduce((s, x) => s + (x ?? 0), 0), swing = Array.from({ length: 96 }, (_, i) => 10 + (i % 12 < 6 ? 0 : 0.2));
  assert.ok(sum(swing) < 0.21, 'one small step, not one every day');
  assert.ok(Math.abs(sum([...swing, ...Array.from({ length: 24 }, (_, i) => 10.2 + i / 20)]) - 1.35) < 0.15);
  assert.equal(sum([10, 10, 10, 14, 10, 10, 10]), 0);
});
test('one step on one sensor is wobble: it takes two steps, or both sensors', () => {
  const times = Array.from({ length: 48 }, (_, i) => i * HOUR), flat = (v) => times.map(() => v), late = (a, b) => times.map((_, i) => (i < 36 ? a : b));
  const used = (d, w) => estimate({ times, seen: 47, station: { depth: late(30, 30 + d), water: [late(0, w)], wind: flat(10), temp: flat(20) }, model: { snow: flat(0), wind: flat(10), temp: flat(20) } }).at(-1).snow.used;
  assert.deepEqual([used(1, 0), used(0, 0.1), used(1, 0.1), used(2, 0)], [0, 0, 1, 2]);
});
test('snow depth: spikes are dropped and settling does not hide new snow', () => {
  assert.deepEqual(steady([10, 10, 60, 10, 10]), [10, 10, 10, 10, 10]);
  assert.equal(rise([20, 18, 24, 22, null, 23]), 6);
});
test('spring sun: only from March 1 to October 1, only on days that reach freezing', () => {
  const at = (s) => Date.parse(`${s}T20:00:00Z`);
  assert.deepEqual(['2027-02-28', '2027-03-01', '2027-10-01', '2027-10-02'].map((d) => solar(at(d), 33)), [false, true, true, false]);
  assert.equal(solar(at('2027-04-01'), 31), false);
});
const now = Date.parse('2026-12-24T18:00:00Z'), t0 = Date.parse('2026-12-16T09:00:00Z'), n = 24 * 14, a = DIY[0];
const model = (o = {}) => DIY.map(() => ({ hourly: { time: Array.from({ length: n }, (_, i) => (t0 + i * HOUR) / 1000), ...Object.fromEntries(Object.entries({ temperature_2m: 15, precipitation: 0, snowfall: 0, wind_speed_10m: 5, wind_gusts_10m: 12, wind_speed_850hPa: 10, ...o }).map(([k, v]) => [k, Array(n).fill(v)])) } }));
const readings = (until, f = () => 30) => { const values = []; for (let t = t0; t <= until; t += HOUR) values.push({ date: new Date(t - 9 * HOUR).toISOString().slice(0, 16).replace('T', ' '), value: f(t) }); return [{ stationTriplet: a.station, data: [{ stationElement: { elementCode: 'SNWD' }, values }] }]; };
test('one source missing: rate from the other and say so; both missing: no rating', () => {
  const both = build(a, readings(now), model(), now), stale = build(a, readings(now - 7 * HOUR), model(), now);
  assert.equal(both.at(now).level, 1); assert.equal(both.partial, '');
  assert.equal(stale.at(now).level, 1); assert.match(stale.partial, /too old.*model alone/); assert.equal(stale.at(now).snow.station, null);
  assert.match(build(a, readings(now, () => null), model(), now).partial, /no snow readings/);
  assert.match(build(a, undefined, model(), now, { station: 'no connection' }).partial, /could not be read \(no connection\)/);
  const none = build(a, undefined, { error: true }, now, { model: 'limit' });
  assert.equal(none.at(now), null); assert.match(none.why, /station could not be read.*model could not be read \(limit\)/);
});
const full = (o) => { const r = readings(now, o.snow), add = (code, v) => r[0].data.push({ stationElement: { elementCode: code }, values: r[0].data[0].values.map((x) => ({ date: x.date, value: v })) }); add('WSPDX', o.wind); add('TOBS', 20); return r; };
test('station alone: never Low, only for now, and not without a wind sensor', () => {
  const snowy = build(a, full({ snow: (t) => 30 + (t > now - 12 * HOUR ? 11 : 0), wind: 20 }), undefined, now);
  assert.equal(snowy.at(now).level, 3); assert.match(snowy.partial, /station alone/); assert.equal(snowy.at(now).snow.model, null); assert.equal(snowy.at(now + 24 * HOUR), null);
  const quiet = build(a, full({ snow: () => 30, wind: 5 }), undefined, now);
  assert.equal(quiet.at(now), null); assert.match(quiet.why, /not enough for a rating/);
  const c = DIY.find((d) => !d.wind), r = full({ snow: () => 30, wind: 5 }); r[0].stationTriplet = c.station;
  assert.match(build(c, r, undefined, now).why, /no wind sensor/);
});
test('the higher of station and model counts, and both are kept', () => {
  const h = build(a, readings(now, (t) => 30 + (t > now - 12 * HOUR ? 11 : 0)), model({ wind_speed_850hPa: 40 }), now).at(now);
  assert.equal(h.snow.station, 11); assert.equal(h.snow.model, 0); assert.equal(h.wind.station, null); assert.equal(h.wind.used, 40);
  assert.equal(h.level, 4);
});
test('snow already on the ground is not counted twice in the forecast hours', () => {
  const e = build(a, readings(now, (t) => 30 + (t > now - 6 * HOUR ? 8 : 0)), model(), now);
  assert.equal(e.at(now + 6 * HOUR).snow.used, 8);
  assert.equal(e.at(now + 40 * HOUR).snow.used, 0);
});
test('circles: on unless switched off, nearest station wins, and every circle has full ground data', () => {
  assert.equal(diyAt(...a.at), a, 'on unless switched off');
  turn(false);
  assert.equal(diyAt(...a.at), undefined);
  turn(true);
  for (const d of DIY) assert.equal(diyAt(...d.at), d);
  assert.equal(diyAt(-149.19, 60.73), undefined);
  for (const d of DIY) assert.deepEqual([2.9, 3.1].map((r) => diyAt(d.at[0], d.at[1] - r / 69.05)?.id === d.id), [true, false], `${d.name}: 3 miles`);
  for (const { at: [x, y] } of DIY) for (let t = 0; t < 360; t += 5) for (const r of [1.5, 2.95]) {
    const d = r / 69.05, k = (t * Math.PI) / 180; assert.ok(detailed(x + (d * Math.sin(k)) / Math.cos((y * Math.PI) / 180), y + d * Math.cos(k)), `${x} ${y} ${t}`);
  }
  // the fill: every station has pixels, and an official zone laid over one takes them away
  const [x, y] = DIY[0].at, over = { geometry: { type: 'Polygon', coordinates: [[[x - 1, y - 0.4], [x + 1, y - 0.4], [x + 1, y + 0.4], [x - 1, y + 0.4], [x - 1, y - 0.4]]] } };
  assert.equal(new Set(owners([], 320)).size, DIY.length + 1);
  assert.ok(!owners([over], 120).includes(1));
  turn(false);
  assert.equal(cellsIn([-152, 59, -144, 63]).length, 166);
});
const wx = (hhmm, o) => ({ properties: { timestamp: `2026-12-24T${hhmm}:00+00:00`, ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { value: v, qualityControl: 'V' }])) } });
const list = (r, c) => Object.fromEntries(r.data.find((d) => d.stationElement.elementCode === c).values.map((v) => [v.date.slice(11), v.value]));
test('weather service feed: hourly rain is the most reported in the hour, and units are converted', () => {
  const r = fromNws('PATO', { features: [wx('17:11', { temperature: 0, windSpeed: 16.09344, windGust: null, precipitationLastHour: 1 }), wx('16:53', { temperature: 1, windGust: 48.28, precipitationLastHour: 2.54 }), wx('16:20', { precipitationLastHour: 1.27 }), wx('17:53', { precipitationLastHour: 5.08 }), wx('18:53', {})] }, true);
  assert.deepEqual(list(r, 'PREC'), { '08:00': 0.1, '09:00': 0.3, '10:00': 0.3 });
  assert.equal(list(r, 'TOBS')['09:00'], 32); assert.equal(list(r, 'WSPDX')['08:00'], 30); assert.equal(list(r, 'WSPDX')['09:00'], 10);
});
test('USGS feed: strongest gust of the hour; a wandering or emptied gauge adds nothing', () => {
  const f = (time, parameter_code, value) => ({ properties: { time: `2026-12-24T${time}:00+00:00`, parameter_code, value } });
  const r = fromUsgs('u', { features: [f('17:15', '61728', '30'), f('17:45', '61728', '22'), f('17:00', '72192', '50'), f('18:00', '72192', '49.95'), f('19:00', '72192', '50.1'), f('20:00', '72192', '3'), f('21:00', '72192', '3.2')] });
  assert.equal(list(r, 'WSPDX')['09:00'], 30);
  assert.deepEqual(list(r, 'PREC'), { '08:00': 0, '09:00': 0, '10:00': 0.1, '11:00': 0.1, '12:00': 0.3 });
});
const gauge = (area, tempF) => { const r = readings(now, (t) => Math.max(0, t - (now - 10 * HOUR)) / HOUR / 10); r[0].stationTriplet = area.station; const v = r[0].data[0]; v.stationElement.elementCode = 'PREC'; for (const [c, x] of [['TOBS', tempF], ['WSPDX', 28]]) r[0].data.push({ stationElement: { elementCode: c }, values: v.values.map((y) => ({ date: y.date, value: x })) }); return r; };
test('gauge stations: water counts as snow only when the snow line is below the highest ground', () => {
  const p = DIY.find((d) => d.id === 'diy-portage'), at = (t) => build(p, gauge(p, t), model(), now).at(now);
  assert.ok(Math.abs(at(34).snow.station - 10) <= 1); assert.equal(at(34).level, 3); // 34 °F by the lake is 24 °F up high
  assert.equal(at(50).snow.station, 0);
});
test('combined area: snow from the lake gauge, wind from whichever station blew hardest, each one named', () => {
  const p = DIY.find((d) => d.parts), names = p.parts.map((q) => q.name), nws = (o) => fromNws('x', { features: Array.from({ length: 40 }, (_, i) => ({ properties: { timestamp: new Date(now - i * HOUR).toISOString(), ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { value: v }])) } })) }, 'precipitationLastHour' in o);
  const lake = nws({ temperature: 1, windGust: 30, precipitationLastHour: 1.27 }), west = nws({ temperature: 5, windGust: 70 }), east = nws({ temperature: 5, windGust: 20 });
  const at = (rows, m = model()) => build(p, [combine(p, rows)], m, now), all = at([lake, west, east]), h = all.at(now);
  assert.ok(Math.abs(h.snow.station - 12) <= 1.5, h.snow.station); assert.ok(Math.abs(h.wind.station - 43.5) < 0.1); assert.equal(all.windFrom(now), names[1]);
  assert.ok(h.temp.station < 32, 'temperature from the lake'); assert.deepEqual(all.silent, []);
  const two = at([lake, null, east]); assert.equal(two.windFrom(now), names[0]); assert.deepEqual(two.silent, [names[1]]);
  const windOnly = at([null, west, east]); assert.equal(windOnly.at(now).snow.station, null); assert.equal(windOnly.at(now).snow.used, 0);
  assert.match(at([null, west, east], null).why, /snow gauge could not be read/);
  assert.equal(combine(p, [null, null, null]), null);
});
test('snow line: one sensor uses the usual cooling, several set their own, and an odd one is left out', () => {
  assert.ok(Math.abs(snowLine([{ feet: 50, temp: 33.8 }]).feet - 50) < 1);
  assert.ok(Math.abs(snowLine([{ feet: 0, temp: 37.4 }]).feet - 1010) < 15);
  const four = [{ feet: 100, temp: 36 }, { feet: 60, temp: 36 }, { feet: 1500, temp: 31 }, { feet: 3400, temp: 24 }];
  const line = snowLine(four).feet; assert.ok(line > 600 && line < 900, line);
  assert.ok(Math.abs(snowLine([...four, { feet: 1900, temp: 60 }]).feet - line) < 1);
  assert.equal(snowLine([{ feet: 5, temp: null }]), null);
});
test('card wording for the snow line', () => {
  const a = { mid: 1600 }, say = (low, high, snow = 1, now = 0) => lineText({ low, high, snow, now }, a);
  assert.equal(say(580, 640), 'Snow above about 600 ft, rain below.'); assert.match(say(300, 900), /between 300 ft and about 900 ft/); assert.equal(say(-900, -20), 'Snow down to sea level.');
  assert.match(say(2000, 2100), /above most of the ground/); assert.match(say(5000, 5000, 0), /rain to the top/); assert.match(say(null, null, null, 700), /No rain or snow.*700 ft/);
});
test('the combined point is the middle of its stations', () => {
  const p = DIY.find((d) => d.parts); assert.ok(Math.abs(p.at[0] + 148.7907) < 1e-3 && Math.abs(p.at[1] - 60.7831) < 1e-3);
});
test('snow that only the depth sensor saw still counts as snowfall for the snow line', () => {
  const h = build(a, readings(now, (t) => 30 + (t > now - 12 * HOUR ? 4 : 0)), model(), now).at(now);
  assert.equal(h.line.snow, 1); assert.doesNotMatch(lineText(h.line, a), /No rain or snow/);
});
