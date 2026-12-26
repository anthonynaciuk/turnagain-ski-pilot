import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../js/saved.js';
import * as Wx from '../js/weather.js';
import { AREA } from '../js/regions.js';

const HOUR = 36e5, now = Date.parse('2026-12-26T18:30:00Z'); // 9:30 am in Alaska
const geo = Wx.areaGrid(AREA);
/** The same weather everywhere, from `f(hour from today's midnight)`. */
const grid = (f = () => ({})) => {
  const json = Wx.sampleGrid(geo, now), base = { cloud: 20, snow: 0, temp: 20, wind: 8, gust: 15, dir: 90, rain: 0 };
  for (const p of json) p.hourly.time.forEach((_, h) => { const v = { ...base, ...f(h - geo.past) }; for (const [k, name] of Object.entries(geo.vars)) p.hourly[name][h] = v[k]; });
  return Wx.parseGrid(json, geo);
};
const line = { id: '1', name: 'Tincan', top: [-149.1424, 60.782], metres: 400, points: [[-149.1988, 60.7957], [-149.1424, 60.782]] };
const zone = (level, { product = {}, warning = false } = {}) => ({ zone: { name: 'Turnagain', level, current: true, issued: new Date(now - HOUR), expires: new Date(now + 21 * HOUR), warning },
  product: { issued: new Date(now - HOUR), expires: new Date(now + 21 * HOUR), today: [level, level, level], tomorrow: [level, level, level], ...product } });
const run = (g, z = {}, limits = {}, t = now) => S.checkLine(line, { grid: g, zones: [zone(2)], ...z }, { ...S.LIMITS, ...limits }, t);
const states = (days) => days.map((d) => d.state).join();

test('starting limits are the ones asked for', () => assert.deepEqual(S.LIMITS, { snow: 8, wind: 30, clear: true, temp: 32, danger: 2 }));
test('good weather: conditions for today and tomorrow, weather only after that', () => {
  const d = run(grid());
  assert.equal(states(d), 'yes,yes,weather,weather,weather,weather');
  assert.ok(d.slice(2).every((x) => x.ratings.length === 0));
});
test('each limit holds a day back, and exactly at the limit passes', () => {
  assert.equal(run(grid(() => ({ gust: 30 })))[2].state, 'weather');
  assert.match(run(grid(() => ({ gust: 31 })))[2].why.join(), /gusts to 31/);
  assert.equal(run(grid(() => ({ snow: 8 / 24 })))[2].state, 'weather');
  assert.match(run(grid(() => ({ snow: 9 / 24 })))[2].why.join(), /9 in new snow/);
  assert.match(run(grid(() => ({ cloud: 50 })))[2].why.join(), /50% cloud/);
  assert.equal(run(grid(() => ({ cloud: 90 })), {}, { clear: false })[2].state, 'weather');
  assert.equal(run(grid(() => ({ temp: 32 + 0.1 })))[2].state, 'no');
  assert.equal(run(grid(() => ({ temp: 50 })), {}, { temp: null })[2].state, 'weather');
});
test('wind and snow count from the 24 hours before the day', () => {
  const gusty = run(grid((h) => ({ gust: h >= 60 && h < 62 ? 45 : 10 }))); // noon on day 2
  assert.deepEqual(gusty.map((d) => d.state), ['yes', 'yes', 'no', 'no', 'weather', 'weather']);
  const snowy = run(grid((h) => ({ snow: h >= 40 && h < 52 ? 1 : 0 }))); // 12 in, ending 4 am on day 2
  assert.equal(snowy[2].state, 'no'); assert.equal(snowy[4].state, 'weather');
});
test('danger over the limit or a warning holds the day back, whatever the weather', () => {
  assert.equal(states(run(grid(), { zones: [zone(3)] })).slice(0, 6), 'no,no,');
  assert.equal(run(grid(), { zones: [zone(3)] }, { danger: 3 })[0].state, 'yes');
  assert.match(run(grid(), { zones: [zone(2, { warning: true })] })[0].why.join(), /warning/);
  assert.equal(run(grid(), { zones: [zone(1), zone(4)] })[0].state, 'no', 'the worst zone on the line counts');
});
test('no rating never reads as "conditions": missing, expired, partly covered', () => {
  assert.equal(run(grid(), { zones: [] })[0].state, 'weather');
  assert.equal(run(grid(), { bare: true })[0].state, 'weather');
  const old = zone(1); old.zone.current = false; old.zone.expires = old.product.expires = new Date(now - HOUR);
  assert.equal(run(grid(), { zones: [old] })[0].state, 'weather');
  assert.equal(run(grid(), { zones: [zone(2, { product: { tomorrow: null } })] })[1].state, 'weather');
});
test('a DIY estimate can hold a day back but never carries it', () => {
  const own = (n) => ({ zones: [], diy: [{ area: { name: 'Portage' }, est: { at: () => ({ level: 1, sunny: n }) } }] });
  assert.equal(run(grid(), own(1))[0].state, 'weather');
  const high = run(grid(), own(3))[0];
  assert.equal(high.state, 'no'); assert.match(high.why.join(), /DIY estimate Considerable/);
});
test('today drops out after dark, and days past the forecast are left out', () => {
  assert.equal(run(grid(), {}, {}, Date.parse('2026-12-27T05:00:00Z'))[0].day, 1); // 8 pm
  const g = grid(); g.times.length = 24 * 4;
  assert.equal(run(g).at(-1).day, 2);
});
test('headline: nearest day first, and it says when there is no official rating', () => {
  const r = (name, days) => ({ item: { name }, days }), d = (day, state) => ({ day, state, time: now + day * 24 * HOUR });
  assert.equal(S.headline([r('A', [d(0, 'no'), d(3, 'weather')]), r('B', [d(0, 'no'), d(1, 'yes')])]), 'B: conditions look supportive tomorrow. 1 more');
  assert.match(S.headline([r('A', [d(2, 'weather')])]), /^A: weather looks supportive Monday, no official rating/);
  assert.match(S.headline([r('A', [d(0, 'no')])]), /no day ahead is within your limits/);
  assert.match(S.headline([r('A', [])]), /could not be checked/);
});
test('the word "safe" is never used', async () => {
  const { readFileSync } = await import('node:fs');
  assert.doesNotMatch(readFileSync(new URL('../js/saved.js', import.meta.url), 'utf8'), /\bsafe(ly)?\b/i);
});
