import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as A from '../js/avalanche.js';
import * as Wx from '../js/weather.js';
import { AREA, BANDS_FT, MAP_BOUNDS, REGIONS, cellsIn, inArea, middle, regionAt } from '../js/regions.js';

const file = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const zone = (props, geometry, id = 1) => ({ type: 'Feature', id, properties: { name: 'Turnagain Pass', danger_level: 3, start_date: '2026-12-22T16:00:00', end_date: '2026-12-23T16:00:00', ...props }, geometry });
const now = Date.UTC(2026, 11, 22, 20);
const geo = Wx.gridFor(REGIONS[0].bounds);

test('current, expired, undated and unrated forecasts', () => {
  assert.equal(A.readZone(zone(), now).current, true);
  assert.equal(A.readZone(zone(), now).label, 'Considerable');
  assert.equal(A.readZone(zone({ end_date: '2026-12-22T19:00:00' }), now).current, false);
  assert.equal(A.readZone(zone({ end_date: null }), now).current, false);
  assert.equal(A.readZone(zone({ danger_level: -1 }), now).label, 'No rating');
  assert.equal(A.readZone(zone({ danger_level: -1 }), now).current, false);
});
test('unsafe links are replaced', () => {
  assert.equal(A.readZone(zone({ link: 'javascript:alert(1)' }), now).link, A.CENTER_URL);
});
test('zone chosen by location, then by the area’s main zone', () => {
  const box = (w, s, e, n) => ({ type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
  const fc = { features: [zone({ name: 'A' }, box(-148, 60, -147, 61), 7), zone({ name: 'B' }, box(-149.5, 60.6, -149, 61), 8)] };
  assert.equal(A.pickZone(fc, [-149.2, 60.8]).properties.name, 'B');
  assert.equal(A.pickZone(fc, [-140, 60.8], 7).properties.name, 'A');
  assert.equal(A.pickZone(fc, [-140, 60.8]), undefined);
});
test('the bundled sample covers every area and can never read as current', () => {
  for (const r of REGIONS) assert.equal(A.readZone(A.pickZone(file('../data/sample-avalanche.json'), [0, 0], r.zone)).current, false);
});
test('real Turnagain forecast: ratings by elevation, today, tomorrow and after', () => {
  const p = A.readProduct(file('fixtures/product-187829.json'));
  assert.deepEqual(A.ratingsAt(p, now), [4, 4, 4]);
  assert.deepEqual(A.ratingsAt(p, now + 864e5), [3, 3, 3]);
  assert.equal(A.ratingsAt(p, now + 2 * 864e5), null);
  assert.equal(A.ratingsAt(p, now - 864e5), null);
  assert.deepEqual(p.problems.map((x) => x.name), ['Storm Slab', 'Glide Avalanches']);
  assert.equal(p.bottomLine, 'Shortened & test text.'.replace('&', '&amp;')); // entities are decoded by the browser's parser
});
test('problems match by aspect and elevation band', () => {
  const p = A.readProduct(file('fixtures/product-187829.json')).problems[1]; // upper elevations only
  assert.equal(A.hits(p, A.ASPECTS.indexOf('north'), 2), true);
  assert.equal(A.hits(p, A.ASPECTS.indexOf('north'), 0), false);
  assert.equal(A.bandOf(999, BANDS_FT[2815]), 0);
  assert.equal(A.bandOf(1000, BANDS_FT[2815]), 1);
  assert.equal(A.bandOf(2500, BANDS_FT[2815]), 2);
});
test('Hatcher Pass summary has no ratings; Thompson Pass forecast does', () => {
  const h = A.readProduct(file('fixtures/product-187785.json')), v = A.readProduct(file('fixtures/product-187743.json'));
  assert.equal(h.type, 'summary');
  assert.equal(A.ratingsAt(h, now), null);
  assert.deepEqual(A.ratingsAt(v, Date.UTC(2026, 11, 20, 20)), [3, 3, 3]);
  assert.equal(A.ratingsAt(v, now), null); // expired, with no outlook for the next day
});
test('map color: highest band, then the outlook, then nothing; an expired rating never counts', () => {
  const H = 36e5, z = { current: true, level: 3, expires: new Date(now + 5 * H) }, p = { issued: new Date(now - H), expires: new Date(now + 5 * H), today: [1, 2, 4], tomorrow: [1, 2, 2] };
  assert.deepEqual([-3, 0, 6, 30].map((h) => A.levelAt(z, p, now + h * H, now)), [4, 4, 2, 0]);
  assert.deepEqual([0, 6].map((h) => A.levelAt(z, null, now + h * H, now)), [3, 0]);
  assert.equal(A.levelAt({ ...z, current: false }, null, now, now), 0);
  assert.equal(A.levelAt({ ...z, current: false }, p, now + 6 * H, now + 6 * H), 0); // expired: not even its outlook
});
test('newest published forecast for the right zone', () => {
  const p = (id, t, z, o = {}) => ({ id, status: 'published', product_type: 'forecast', published_time: t, forecast_zone: [{ id: z }], ...o });
  const list = [p(1, '2026-12-20T16:00:00Z', 5), p(2, '2026-12-21T16:00:00Z', 5), p(3, '2026-12-22T16:00:00Z', 6), p(4, '2026-12-22T16:00:00Z', 5, { product_type: 'weather' }), p(5, '2026-12-22T17:00:00Z', 5, { status: 'draft' })];
  assert.equal(A.pickProduct(list, 5).id, 2);
  assert.equal(A.pickProduct(list, 9), undefined);
});
test('one area holds every place to ski and the ground between them', () => {
  for (const { bounds: [w, s, e, n] } of REGIONS) assert.ok(inArea(w, s) && inArea(e, n));
  assert.ok(inArea(-147.5, 61.3) && !inArea(-150.6, 61.2));
  assert.ok(cellsIn([-149.2, 60.78, -149.15, 60.8]).length <= 2);
});
test('areas: centers are inside, places in between are not', () => {
  assert.equal(regionAt(-149.31, 61.77).id, 'hatcher');
  assert.equal(regionAt(-149.49, 60.65).id, 'summit');
  assert.equal(regionAt(-149.38, 60.69).id, 'summit'); // Manitoba, in the overlap with Turnagain
  assert.equal(regionAt(-149.19, 60.73).id, 'turnagain');
  assert.equal(regionAt(-149.42, 60.2).id, 'seward');
  assert.equal(regionAt(-149.67, 61.09).id, 'front');
  assert.equal(regionAt(-145.73, 61.13).id, 'thompson');
  assert.equal(regionAt(-147.5, 61.3), undefined);
});
test('weather grid: six days from Alaska midnight, with a day before it for snow totals', () => {
  const g = Wx.parseGrid(Wx.sampleGrid(geo, now), geo);
  assert.equal(new Date(g.times[g.first]).toISOString(), '2026-12-22T09:00:00.000Z');
  assert.equal(g.times.length - g.first, 144);
  assert.ok(g.v.cloud.flat().every((v) => v >= 0 && v <= 100));
});
test('24 hour snow is the sum of the last 24 hours', () => {
  const j = Wx.sampleGrid(geo, now);
  j.forEach((p) => p.hourly.snowfall.fill(0.25));
  const g = Wx.parseGrid(j, geo);
  assert.equal(g.v.snow24[30][3], 6);
  assert.deepEqual([30, g.times.length - 11, g.times.length - 1].map((h) => g.v.snowNext[h][3]), [6, 2.5, 0]); // ahead, and only as far as the forecast
  j.forEach((p) => { p.hourly.snowfall.fill(0); p.hourly.snowfall[40] = 5; });
  const one = Wx.parseGrid(j, geo).v;
  assert.deepEqual([15, 16, 39, 40].map((h) => one.snowNext[h][3]), [0, 5, 5, 0]);
  assert.deepEqual([39, 40, 63, 64].map((h) => one.snow24[h][3]), [0, 5, 5, 0]);
  assert.equal(Wx.weatherAt(g, 30, -149.2, 60.8).snow24, 6);
});
test('wind arrows thin out evenly', () => {
  const geo = Wx.areaGrid(AREA), row = geo.points.map(() => 10);
  const ranks = Wx.windArrows({ geo, v: { dir: [row], gust: [row] } }, 0).features.map((f) => f.properties.rank);
  assert.deepEqual([0, 1, 2, 3].map((k) => ranks.filter((r) => r <= k).length), [9, 25, 81, 323]);
});
test('temperature falls with height; wind direction averages across north', () => {
  const j = Wx.sampleGrid(geo, now);
  j.forEach((p, i) => { p.elevation = 100; p.hourly.temperature_2m.fill(30); p.hourly.wind_direction_10m.fill(i % 2 ? 350 : 10); });
  const g = Wx.parseGrid(j, geo), w = Wx.weatherAt(g, 40, -149.2, 60.8, 1100);
  assert.ok(Math.abs(w.temp - 18.3) < 0.01);
  assert.equal(Wx.compass(w.dir), 'N');
});
test('missing last hours are trimmed; short or incomplete answers refused', () => {
  const j = Wx.sampleGrid(geo, now);
  j[4].hourly.cloud_cover[167] = null;
  assert.equal(Wx.parseGrid(j, geo).times.length, 167);
  assert.throws(() => Wx.parseGrid(j.slice(1), geo));
  delete j[0].hourly.snowfall;
  assert.throws(() => Wx.parseGrid(j, geo));
});
test('requests carry 25 points and no key', () => {
  const q = new URL(Wx.gridUrl(geo)).searchParams;
  assert.equal(q.get('latitude').split(',').length, 25);
  assert.equal(q.get('forecast_days'), '6');
  assert.equal(q.has('apikey'), false);
});
test('model agreement', () => {
  const row = (snow, gust) => ({ snow, gust, low: 10, high: 20 });
  assert.equal(Wx.agreement([row(1, 20), row(2, 25)]).agree, 'Agree');
  assert.equal(Wx.agreement([row(1, 20), row(5, 25)]).agree, 'Mixed');
  assert.equal(Wx.agreement([row(1, 20), row(9, 25)]).agree, 'Split');
  assert.equal(Wx.agreement([row(1, 20), row(1, 60)]).agree, 'Split');
  assert.equal(Wx.agreement([row(1, 20)]).agree, 'One model');
});
test('a model that stops early is left out of later days', () => {
  const time = Array.from({ length: 48 }, (_, i) => i * 3600), h = { time };
  for (const m of ['gfs_seamless', 'ncep_rrfs_north_america']) for (const v of ['temperature_2m', 'snowfall', 'wind_gusts_10m']) h[`${v}_${m}`] = time.map((_, i) => (m[0] === 'n' && i > 30 ? null : 1));
  const d = Wx.parsePoint({ hourly: h });
  assert.deepEqual(d.map((x) => x.rows.length), [2, 1]);
  assert.equal(d[0].midSnow, 24);
});
test('regional sky: one request for the grid and the six areas, one clear-or-cloudy rule', () => {
  const places = REGIONS.map(middle), geo = Wx.skyGrid(MAP_BOUNDS, places), q = new URL(Wx.gridUrl(geo)).searchParams;
  assert.equal(q.get('latitude').split(',').length, 116);
  assert.equal(q.get('past_days'), '1');
  const j = Wx.sampleGrid(geo, now);
  const set = (i, cloud, rain) => { j[i].hourly.cloud_cover.fill(cloud); j[i].hourly.precipitation.fill(rain); };
  set(110, 95, 0.05); set(111, 95, 0); set(112, 5, 0);
  const g = Wx.parseGrid(j, geo);
  assert.deepEqual(Wx.skyAt(g, 90).slice(0, 3), ['Stormy', 'Cloudy', 'Clear']);
  assert.equal(Wx.skyAt(g, 90).length, 6);
  assert.deepEqual([49, 50].map(Wx.isClear), [true, false]);
  assert.deepEqual([29, 30, 70, 71].map((c) => Wx.skyWord(c)), ['Clear', 'Sun/Cloud', 'Sun/Cloud', 'Cloudy']);
  assert.equal(Wx.skyWord(50, 0.02), 'Stormy');
});

test('snow and rain are told apart, and only snow turns from dots to lines to solid', () => {
  const v = { snow: [[0, 0.7], [0, 0.7], [0, 0.7]], rain: [[0.1, 0.1], [0.1, 0.1], [0.1, 0.1]] }, { snow, rain } = Wx.wetness({ v }, 1);
  assert.equal(snow[0], 0); assert.ok(Math.abs(rain[0] - 7.62) < 0.01);
  assert.ok(Math.abs(snow[1] - 7.62) < 0.01); assert.ok(rain[1] < 0.01, '0.7 in of snow is 0.1 in of water, not rain as well');
  const [dot, line, thick, most] = [1.5, 2.5, 5, 9].map(Wx.snowMark);
  assert.equal(Wx.snowMark(0.1), null); assert.ok(dot.w < 3 && dot.color[2] > 240, 'small and blue');
  assert.ok(line.w > 4.9 && line.h < 2.5, 'joined into thin lines'); assert.ok(thick.h > 3); assert.ok(most.h > 4.4 && most.color[1] > most.color[2], 'green');
  const see = [10, 25, 50, 75, 100].map((c) => Wx.cloudColor(c)[3]);
  assert.ok(see.every((x, i) => !i || x > see[i - 1]) && see[1] < 60 && see[4] > 235);
});
test('a level is read from a summary only when the text states it', () => {
  const L = A.levelInText;
  assert.equal(L('The avalanche danger is MODERATE today.'), 2);
  assert.equal(L('Danger is LOW below 1,000 ft. There is CONSIDERABLE avalanche danger above treeline.'), 3);
  assert.equal(L('Avalanche danger: High.'), 4);
  // wording taken from this season's real summaries, none of which states a level
  for (const s of ['Wind slab avalanches up to 2’ deep will be easy to trigger on wind-loaded slopes in and above treeline.',
    'Avalanche forecasts are published Friday through Sunday, or during periods of CONSIDERABLE or above Avalanche Hazard',
    'Remember - low danger doesn’t mean no danger', 'Winds may increase on Saturday, and avalanche danger may rise.',
    'Natural and human-triggered avalanches are likely, especially during this weather system.', 'Choose simple, low-angle terrain with no overhead hazard',
    'be aware of a much higher degree of uncertainty', 'Yesterday the danger was HIGH.', 'The danger could be high.', 'The danger is not low.']) assert.equal(L(s), 0, s);
});
test('a level read from text is marked, and never replaces a rating or outlives the summary', () => {
  const z = A.readZone(zone({ danger_level: -1 }), now), p = { type: 'summary', textLevel: 2, expires: new Date(now + 1e6) };
  assert.deepEqual([A.withText(z, p, now).label, A.withText(z, p, now).fromText], ['Moderate', true]);
  assert.equal(A.withText(z, p, now + 2e6).current, false);
  assert.equal(A.withText(A.readZone(zone(), now), p, now).label, 'Considerable');
  assert.equal(A.withText(z, { ...p, textLevel: 0 }, now), z);
});
test('a line is rated only by zones it is inside', () => {
  const box = (w, s, e, n) => ({ type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
  const fc = { features: [zone({ name: 'A' }, box(-149.5, 60.6, -149, 61), 8), zone({ name: 'B' }, null, 9)] };
  assert.equal(A.zoneOn(fc, [-149.2, 60.8], 8).properties.name, 'A');
  assert.equal(A.zoneOn(fc, [-148, 60.8], 8), undefined); // outside the outline: no borrowed rating
  assert.equal(A.zoneOn(fc, [-148, 60.8], 9).properties.name, 'B'); // no outline in the feed
});
