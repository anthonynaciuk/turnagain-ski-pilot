import test from 'node:test';
import assert from 'node:assert/strict';
import { address, fitName, numbers } from '../js/share.js';
import { cardStyle } from '../js/style.js';

const width = (t, size) => t.length * size * 0.55;
test('the card shows the address without the file name', () => {
  assert.equal(address({ host: 'example.org', pathname: '/ski/index.html' }), 'example.org/ski');
  assert.equal(address({ host: 'example.org', pathname: '/' }), 'example.org');
});
test('numbers read in miles, feet and hours', () => assert.deepEqual(numbers({ distance: 4345, gain: 847, hours: 3.24 }).map((n) => n[0]), ['2.7', '2,780', '3:15']));
test('a name takes at most two lines and never runs off the card', () => {
  assert.deepEqual(fitName('Tincan', width, 900), { size: 84, lines: ['Tincan'] });
  for (const n of ['A long evening tour with the whole crew in December', 'x'.repeat(60), 'Ridge '.repeat(10)]) {
    const { size, lines } = fitName(n, width, 900);
    assert.ok(lines.length <= 2 && lines.every((l) => width(l, size) <= 900), n);
  }
});
test('the card map leaves out danger, weather and names unless asked', () => {
  const layer = (id, type, source) => ({ id, type, source, layout: {}, paint: {} }), empty = { type: 'geojson' };
  const base = { version: 8, sources: { dem: { type: 'raster-dem' }, weather: { type: 'canvas' }, zones: empty, diy: empty, places: empty, water: empty, roads: empty, route: empty },
    layers: [layer('bg', 'background'), layer('relief', 'hillshade', 'dem'), layer('water', 'fill', 'water'), layer('weather', 'raster', 'weather'), layer('zone-fill', 'fill', 'zones'), layer('diy-dot', 'circle', 'diy'), layer('route', 'line', 'route'), layer('peak-name', 'symbol', 'places'), layer('symbols', 'symbol', 'places')] };
  const more = { ground: [{ roads: [], water: [], places: [] }], trees: [{ canvas: {} }], coords: [[0, 0], [1, 1]] }, ids = (names) => cardStyle(base, { ...more, names }).layers.map((l) => l.id).join();
  assert.equal(ids(false), 'bg,relief,forest-0,water,route');
  assert.equal(ids(true), 'bg,relief,forest-0,water,route,peak-name');
});
