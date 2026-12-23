import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as A from '../js/avalanche.js';
import * as Wx from '../js/weather.js';

const zone = (props, geometry) => ({ type: 'Feature', properties: { name: 'Turnagain Pass', danger_level: 3, start_date: '2026-12-22T16:00:00', end_date: '2026-12-23T16:00:00', ...props }, geometry });
const now = Date.UTC(2026, 11, 22, 20);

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
test('zone chosen by location before name', () => {
  const box = (w, s, e, n) => ({ type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
  const fc = { features: [zone({ name: 'Not Turnagain' }, box(-148, 60, -147, 61)), zone({ name: 'Zone B' }, box(-149.5, 60.6, -149, 61))] };
  assert.equal(A.pickZone(fc).properties.name, 'Zone B');
  assert.equal(A.pickZone({ features: [zone()] }).properties.name, 'Turnagain Pass');
  assert.equal(A.pickZone({ features: [] }), undefined);
});
test('the bundled sample can never read as a current forecast', () => {
  const s = JSON.parse(readFileSync(new URL('../data/sample-avalanche.json', import.meta.url)));
  assert.equal(A.readZone(A.pickZone(s)).current, false);
});
test('sample clouds: 144 hours starting at Alaska midnight, 0 to 100', () => {
  const c = Wx.parseClouds(Wx.sampleClouds(now));
  assert.equal(c.times.length, 144);
  assert.equal(new Date(c.times[0]).toISOString(), '2026-12-22T09:00:00.000Z');
  assert.ok(c.values.flat().every((v) => v >= 0 && v <= 100));
});
test('missing trailing hours are trimmed, short answers refused', () => {
  const j = Wx.sampleClouds(now);
  j[4].hourly.cloud_cover[143] = null;
  assert.equal(Wx.parseClouds(j).times.length, 143);
  assert.throws(() => Wx.parseClouds(j.slice(1)));
});
test('request asks for 25 points and 6 days with no key', () => {
  const q = new URL(Wx.cloudUrl()).searchParams;
  assert.equal(q.get('latitude').split(',').length, 25);
  assert.equal(q.get('forecast_days'), '6');
  assert.equal(q.has('apikey'), false);
});
