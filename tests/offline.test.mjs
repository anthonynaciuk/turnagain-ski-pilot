import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, existsSync, readFileSync } from 'node:fs';
import * as O from '../js/offline.js';
import * as Wx from '../js/weather.js';
import { AREA, REGIONS, middle } from '../js/regions.js';
const root = new URL('../', import.meta.url), at = [-149.16, 60.78];

test('the saved copy of the app holds every script, style and library', () => {
  const have = new Set(O.APP), dir = (d) => readdirSync(new URL(d, root)).filter((f) => !/LICENSE/.test(f)).map((f) => `${d}${f}`);
  assert.deepEqual([...dir('js/'), ...dir('css/'), ...dir('vendor/')].filter((f) => !have.has(f)), []);
  for (const f of O.APP) assert.ok(existsSync(new URL(f, root)), f);
  for (const m of readFileSync(new URL('index.html', root), 'utf8').matchAll(/(?:href|src)="((?:js|css|vendor)\/[^"]+)"/g)) assert.ok(have.has(m[1]), m[1]);
});
test('an area is a square that keeps the point well inside', () => {
  for (const p of [at, ...REGIONS.map(middle)]) {
    const { box: [w, s, e, n] } = O.areaAround(p), k = 111.2 * Math.cos((p[1] * Math.PI) / 180);
    assert.ok(Math.min((p[0] - w) * k, (e - p[0]) * k, (p[1] - s) * 111.2, (n - p[1]) * 111.2) > 9, 'over 9 km to each edge');
  }
});
test('files: zoom 13 with a ring around it, no zoom 14, ground data that exists', () => {
  const f = O.filesFor(O.areaAround(at)), z = (n) => f.filter((u) => new RegExp(`terrarium/${n}/|data/dem/${n}-`).test(u)).length;
  assert.equal(z(13), 196); assert.equal(z(12), 64); assert.equal(z(11), 9); assert.equal(z(14), 0); assert.ok(z(6) > 3 && z(7) > 10);
  assert.ok(f.length < 420, `${f.length} files`);
  for (const u of f.filter((x) => /data\/(ground|trees|dem)/.test(x))) assert.ok(existsSync(new URL(u)), u);
});
test('a saved area in the Revelstoke region uses its own tiles and none of the Alaska ones', () => {
  const f = O.filesFor(O.areaAround([-118.2, 51.0]));
  assert.ok(f.every((u) => !/terrarium\/(6|7)\//.test(u)) && f.filter((u) => /data\/dem\/13-/.test(u)).length === 196);
  for (const u of f.filter((x) => /data\//.test(x))) assert.ok(existsSync(new URL(u)), u);
});
test('a saved forecast starts at today, and is dropped once it has run out', () => {
  const now = Date.parse('2026-12-26T20:00:00Z'), geo = Wx.areaGrid(AREA), g = Wx.parseGrid(Wx.sampleGrid(geo, now), geo);
  assert.equal(Wx.fromToday(g, now).first, g.first);
  const later = Wx.fromToday(g, now + 2 * 864e5);
  assert.equal(later.first, g.first + 48); assert.equal(later.times[later.first], Wx.alaskaMidnight(now + 2 * 864e5));
  assert.equal(Wx.fromToday(g, now + 7 * 864e5), null);
});
