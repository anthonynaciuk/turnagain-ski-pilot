import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../js/plan.js';
import * as R from '../js/route.js';
import { readProduct } from '../js/avalanche.js';
const near = (a, iso, min = 4) => assert.ok(Math.abs(a - Date.parse(iso)) < min * 6e4, `${new Date(a).toISOString()} vs ${iso}`);

test('sun at the equator on the equinox and at Turnagain in December and June', () => {
  const e = P.sun(Date.UTC(2026, 2, 20, 12), 0, 0);
  near(e.sunrise, '2026-03-20T06:04:00Z'); near(e.sunset, '2026-03-20T18:11:00Z');
  const d = P.sun(Date.UTC(2026, 11, 22, 21), -149.2, 60.8); // about 5.5 h of sun around 1:55 PM
  const hours = (d.sunset - d.sunrise) / 36e5;
  assert.ok(hours > 5.4 && hours < 5.8, String(hours));
  near((d.sunrise + d.sunset) / 2, '2026-12-22T21:55:00Z');
  assert.ok(d.dawn < d.sunrise && d.dusk > d.sunset);
  const j = P.sun(Date.UTC(2026, 5, 21, 20), -149.2, 60.8);
  assert.ok((j.sunset - j.sunrise) / 36e5 > 18.5);
});
test('timeline counts back from dark and adds up', () => {
  const s = { distance: 4000, gain: 800, loss: 0 }, light = { dawn: 0, dusk: 20 * 36e5 };
  const t = P.timeline(s, light, 'usual', { drive: 60, buffer: 30 });
  assert.equal(t.up, 3 * 36e5); // 4 km + 8 hundreds of metres = 12 units at 4 an hour
  assert.equal(t.out, 19.5 * 36e5);
  assert.equal(t.start - t.home, 75 * 6e4);
  assert.equal(t.turn - t.start, t.up);
  assert.equal(t.darkStart, false);
  assert.equal(P.timeline(s, { dawn: 16 * 36e5, dusk: 20 * 36e5 }, 'usual').darkStart, true);
});
test('stretches bridge short gaps and report facing and height', () => {
  const f = [1, 1, 0, 1, 0, 0, 0, 0, 0, 1].map((v, i) => ({ v, elev: 100 * i, slope: 30 + i, aspect: i ? 0 : 7 }));
  const s = P.stretches(f, 20, (x) => x.v, 60);
  assert.deepEqual(s.map((x) => [x.from, x.to]), [[0, 3], [9, 9]]);
  assert.deepEqual(s[0].aspects, ['north', 'northwest']);
});
test('only 30° ground on a named aspect and band counts as a problem crossing', () => {
  const p = readProduct({ forecast_avalanche_problems: [{ rank: 1, name: 'Wind Slab', location: ['north upper'] }] });
  const at = (slope, aspect, feet) => ({ slope, aspect, elev: feet / P.FT });
  const count = (s) => P.problemStretches([s], 20, p, [1000, 2500]).length;
  assert.equal(count(at(35, 0, 3000)), 1);
  assert.equal(count(at(25, 0, 3000)), 0);
  assert.equal(count(at(35, 4, 3000)), 0);
  assert.equal(count(at(35, 0, 2000)), 0);
});

// ---- terrain flags on made-up ground, 10 m cells ----
const grid = (f, w = 200, h = 60) => {
  const H = new Float32Array((w + 2) * (h + 2));
  for (let r = 0; r < h + 2; r++) for (let c = 0; c < w + 2; c++) H[r * (w + 2) + c] = f((c - 0.5) * 10, (r - 0.5) * 10);
  return R.buildGrid(H, w, h, 10, 1);
};
const face = (deg) => (x) => 500 + Math.max(0, Math.min(400, (x - 600) * Math.tan((deg * Math.PI) / 180)));
test('flat valley floor under a 38° face is flagged; under a 20° hill or far away it is not', () => {
  assert.equal(R.slopesAbove(grid(face(38)), 45, 30), true);
  assert.equal(R.slopesAbove(grid(face(20)), 45, 30), false);
  assert.equal(R.slopesAbove(grid(face(38)), 14, 30), true);  // 455 m from the foot, 22° up to the top
  assert.equal(R.slopesAbove(grid(face(38)), 1, 30), false);  // 585 m from the foot, just under 20°
  assert.equal(R.slopesAbove(grid((x) => 500 + Math.max(0, Math.min(120, (x - 900) * 0.8))), 30, 30), false); // 120 m face, 600 m away
});
test('a ridge in between shields the valley', () => {
  const f = (x) => (x > 300 && x < 400 ? 560 : face(38)(x));
  assert.equal(R.slopesAbove(grid(f), 10, 30), false);
});
test('below the line: a slope that ends in a cliff', () => {
  const f = (x) => (x > 1000 ? 700 + (x - 1000) * 0.7 : x > 900 ? 500 + (x - 900) * 2 : 500);
  assert.equal(R.dropBelow(grid(f), 105, 30), true);
  assert.equal(R.dropBelow(grid((x) => x * 0.7), 105, 30), false);
});
test('narrow ridge, and not a broad one', () => {
  assert.equal(R.narrowRidge(grid((x) => 900 - Math.abs(x - 1005)), 100, 30), true);
  assert.equal(R.narrowRidge(grid((x) => 900 - Math.max(0, Math.abs(x - 1005) - 60)), 100, 30), false);
});
test('aspect is the way the slope faces', () => {
  const a = (f) => R.describe([[50, 30], [60, 30]], grid(f)).samples[2].aspect;
  assert.deepEqual([a((x, y) => y * 0.5), a((x) => -x * 0.5), a((x, y) => -y * 0.5), a((x) => x * 0.5)], [0, 2, 4, 6]);
});

test('long lines: search margin, passing times and weather points', () => {
  const at = (dx, dy) => [[0, 0], [dx, dy], 10];
  assert.equal(R.margin(...at(50, 0)), 150);
  for (const [x, y] of [[1200, 0], [0, 1200], [848, 848]]) assert.ok(Math.abs(R.margin(...at(x, y)) - Math.hypot(x, y) * 0.35) < 1e-9); // unchanged up to the old limit
  assert.ok(Math.abs(R.margin(...at(2400, 0)) - 840) < 1e-9);
  const p = R.margin(...at(1700, 1700)); assert.ok(p >= 500 && p < 660 && (1700 + 2 * p) ** 2 < 9.01e6);
  const flat = (n, e = () => 0) => Array.from({ length: n }, (_, i) => ({ elev: e(i) }));
  assert.deepEqual(P.passing(flat(5), 100, 400).map(Math.round), [0, 100, 200, 300, 400]);
  const up = P.passing(flat(5, (i) => Math.min(i, 2) * 100), 100, 1000); // the climb takes most of the time
  assert.ok(up[2] > 800 && up[4] === 1000);
  const names = (n, e) => P.markers(flat(n, e), 20).map((m) => m.name);
  assert.deepEqual(names(201, (i) => i), ['Start', 'Halfway', 'High point']);
  const long = names(1610, (i) => 1000 - Math.abs(i - 700)); // 20 miles, high point part way
  assert.equal(long[0], 'Start'); assert.equal(long.at(-1), 'End'); assert.ok(long.includes('High point') && long.length >= 6 && long.length <= 8);
});
