import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../js/terrain.js';
import * as R from '../js/route.js';

// Build bordered heights from a function of ground metres.
const field = (w, h, cell, f) => {
  const a = new Float32Array((w + 2) * (h + 2));
  for (let r = 0; r < h + 2; r++) for (let c = 0; c < w + 2; c++) a[r * (w + 2) + c] = f((c - 1) * cell, (r - 1) * cell);
  return a;
};

test('terrarium decoding', () => {
  assert.equal(T.decodeTerrarium(new Uint8ClampedArray([131, 232, 128, 255]))[0], 1000.5);
});
test('slope of a known plane is exact in any direction', () => {
  for (const deg of [0, 27, 38, 50]) for (const az of [0, 0.7, 2]) {
    const t = Math.tan((deg * Math.PI) / 180);
    const s = T.slopeFromHeights(field(8, 8, 9, (x, y) => t * (x * Math.cos(az) + y * Math.sin(az))), 8, 8, () => 9);
    for (const v of s) assert.ok(Math.abs(v - deg) < 0.05, `${v} vs ${deg}`);
  }
});
test('mercator round trip and ground resolution at 60.8N', () => {
  assert.ok(Math.abs(T.xToLon(T.lonToX(-149.2, 13), 13) + 149.2) < 1e-9);
  assert.ok(Math.abs(T.yToLat(T.latToY(60.8, 13), 13) - 60.8) < 1e-9);
  assert.ok(Math.abs(T.metresPerPixel(T.latToY(60.8, 13), 13) - 9.32) < 0.02);
});
test('colours step at class limits, transparent below 27', () => {
  const c = T.colorizeSlope(new Float32Array([26.9, 27, 36, 60]));
  assert.equal(c[3], 0);
  assert.deepEqual([...c.slice(4, 7)], [242, 230, 0]);
  assert.deepEqual([...c.slice(8, 11)], [232, 37, 27]);
  assert.deepEqual([...c.slice(12, 15)], [61, 61, 245]);
});
test('zooming out keeps the steepest pixel', () => {
  const kids = [0, 1, 2, 3].map(() => new Float32Array(65536));
  kids[3][65535] = 48;
  const p = T.poolChildren(kids);
  assert.equal(p[65535], 48);
  assert.equal(p.reduce((a, b) => a + b), 48);
});
test('slope cost rises with angle and blocks 45+', () => {
  for (let d = 1; d < 45; d++) assert.ok(R.slopeCost(d) >= R.slopeCost(d - 1));
  assert.equal(R.slopeCost(45), Infinity);
});
test('route on flat ground is about straight', () => {
  const r = R.solve({ heights: field(100, 100, 9, () => 100), w: 100, h: 100, cell: 9, step: 1, start: [5, 50], end: [95, 50] });
  assert.ok(Math.abs(r.stats.distance - 810) < 2);
  assert.equal(r.stats.gain, 0);
});
// A 40 degree wall across the middle with one gentle ramp at the far side.
const wall = (x, y) => {
  const steep = Math.max(0, Math.min(180, (y - 400) * Math.tan((40 * Math.PI) / 180)));
  const ramp = Math.max(0, Math.min(180, (y - 100) * Math.tan((12 * Math.PI) / 180)));
  const k = Math.max(0, Math.min(1, (x - 1100) / 300));
  return 100 + steep * (1 - k) + ramp * k;
};
test('route detours to the low-angle ramp instead of climbing a 40 degree wall', () => {
  for (const step of [1, 2]) {
    const r = R.solve({ heights: field(200, 120, 9, wall), w: 200, h: 120, cell: 9, step, start: [40, 5], end: [40, 110] });
    assert.ok(r.stats.maxSlope < 30, `step ${step}: ${r.stats.maxSlope}`);
    assert.ok(Math.abs(r.stats.gain - 180) < 8, `gain ${r.stats.gain}`);
  }
});
test('no route when a 60 degree wall blocks everything', () => {
  const f = (x, y) => 100 + Math.max(0, Math.min(300, (y - 400) * Math.tan(Math.PI / 3)));
  assert.equal(R.solve({ heights: field(80, 120, 9, f), w: 80, h: 120, cell: 9, step: 1, start: [40, 5], end: [40, 110] }), null);
});
const flat = { heights: field(100, 100, 9, () => 100), w: 100, h: 100, cell: 9, step: 1, start: [5, 50], end: [95, 50] };
test('a trail is worth a detour', () => {
  const r = R.solve({ ...flat, heights: flat.heights.slice(), ways: [{ code: R.TRAIL, pts: [[5, 50], [20, 35], [80, 35], [95, 50]] }] });
  assert.ok(r.stats.onWay > 0.9 * r.stats.distance);
});
test('thick trees are avoided when there is a way round', () => {
  const trees = new Uint8Array(1e4);
  for (let y = 30; y < 100; y++) trees.fill(255, y * 100 + 40, y * 100 + 60);
  assert.ok(R.solve({ ...flat, heights: flat.heights.slice(), trees }).stats.inTrees < 10); // metres; may brush the edge
});
test('goes round a hill instead of over it', () => {
  const hill = field(100, 100, 9, (x, y) => 100 + 120 * Math.exp(-((x - 450) ** 2 + (y - 430) ** 2) / 30000));
  assert.ok(R.solve({ ...flat, heights: hill }).stats.gain < 25);
});
test('the line goes through a middle point', () => {
  const r = R.solve({ ...flat, heights: flat.heights.slice(), vias: [[50, 20]] });
  assert.ok(r.path.some(([x, y]) => Math.hypot(x - 50, y - 20) < 1.5));
  assert.ok(r.stats.distance > 900 && r.stats.distance < 1000);
  assert.ok(!r.path.some((p, i) => i && p[0] === r.path[i - 1][0] && p[1] === r.path[i - 1][1]), 'no doubled point');
});
test('the line goes through three middle points in the order given', () => {
  const want = [[70, 20], [30, 80], [50, 50]], r = R.solve({ ...flat, heights: flat.heights.slice(), vias: want });
  const at = want.map(([a, b]) => r.path.findIndex(([x, y]) => Math.hypot(x - a, y - b) < 1.5));
  assert.ok(at[0] > 0 && at[0] < at[1] && at[1] < at[2], at.join());
  assert.ok(!r.path.some((p, i) => i && p[0] === r.path[i - 1][0] && p[1] === r.path[i - 1][1]), 'no doubled point');
});
// A 40 degree face, 200 m high, with one groove or rib 60 m either side of x = 900 and the points 400 m to the side.
const face = (k) => (x, y) => 100 + Math.max(0, Math.min(200, (y - 400) * Math.tan((40 * Math.PI) / 180))) + k * Math.max(0, 1 - Math.abs(x - 900) / 60) * Math.max(0, Math.min(1, (y - 380) / 60, (740 - y) / 60));
test('a chute is chosen over the open face beside it', () => {
  const r = R.solve({ heights: field(200, 120, 9, face(-30)), w: 200, h: 120, cell: 9, step: 1, start: [70, 20], end: [70, 100] });
  const mid = r.path.filter(([, y]) => y * 9 > 480 && y * 9 < 580);
  assert.ok(mid.length && mid.every(([x]) => Math.abs(x * 9 - 900) < 45), JSON.stringify(mid));
});
test('shape: chute above 0, rib below 0, open face 0', () => {
  for (const [k, ok] of [[-30, (v) => v > 7], [30, (v) => v < -7], [0, (v) => Math.abs(v) < 1]]) {
    const g = R.buildGrid(field(200, 120, 9, face(k)), 200, 120, 9, 1);
    assert.ok(ok(g.shape[58 * 200 + 99]), `${k}: ${g.shape[58 * 200 + 99]}`);
  }
});
test('a crest is judged by its gentler side', () => {
  const ridge = (a, b) => R.buildGrid(field(60, 60, 9, (x) => 500 - (x < 270 ? (270 - x) * Math.tan((a * Math.PI) / 180) : (x - 270) * Math.tan((b * Math.PI) / 180))), 60, 60, 9, 1);
  const top = (g) => Math.max(...[28, 29, 30, 31].map((c) => R.crestAngle(g, 30 * 60 + c)));
  assert.ok(top(ridge(50, 48)) > 38); assert.ok(top(ridge(50, 25)) < 26);
});
// A face right across the map, with the points above and below it.
const band = (deg) => { const top = 150 * Math.tan((deg * Math.PI) / 180); return { heights: field(100, 100, 9, (x, y) => 100 + Math.max(0, Math.min(top, (y - 400) * Math.tan((deg * Math.PI) / 180)))), w: 100, h: 100, cell: 9, step: 1, start: [50, 10], end: [50, 90] }; };
test('a steep face is crossed only with a middle point on it, up to 55 degrees', () => {
  assert.equal(R.solve(band(50)), null);
  assert.equal(R.solve({ ...band(50), vias: [[50, 20]] }), null, 'a point beside the face does not open it');
  const r = R.solve({ ...band(50), vias: [[50, 52]] });
  assert.ok(r.stats.maxFace > 48 && r.stats.maxFace < 51 && r.stats.onFace > 100, JSON.stringify(r.stats)); assert.ok(r.samples.some((s) => s.face));
  const f = R.solve({ ...band(60), vias: [[50, 52]] }); assert.ok(f.tooSteep > 58 && f.tooSteep < 61, JSON.stringify(f));
});
test('the face ends where the ground turns away or lies back', () => {
  const g = R.buildGrid(field(100, 100, 9, (x, y) => 300 - 1.2 * Math.max(Math.abs(x - 450), Math.abs(y - 450))), 100, 100, 9, 1), f = R.faceAt(g, [50, 75]); // a pyramid
  assert.ok(f[80 * 100 + 50] && f[65 * 100 + 50]); assert.ok(!f[50 * 100 + 75] && !f[25 * 100 + 50]); assert.equal(R.faceAt(R.buildGrid(flat.heights.slice(), 100, 100, 9, 1), [50, 50]), null);
});
test('burned lines have no gaps', () => {
  const b = R.burnLines([{ code: 1, pts: [[0.5, 0.5], [9.5, 6.5]] }], 10, 8);
  for (let x = 0; x < 10; x++) assert.ok([0, 1, 2, 3, 4, 5, 6, 7].some((y) => b[y * 10 + x]));
});
