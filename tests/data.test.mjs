import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { FIXED } from '../js/dem-fixes.js';
import { tileUrl } from '../js/terrain.js';
import { contains } from '../js/avalanche.js';
import { onGlacier } from '../js/landcover.js';
import { BC, CELLS, REVELSTOKE, cellsIn, detailed, plainAt } from '../js/regions.js';
const root = new URL('../', import.meta.url), json = (f) => JSON.parse(readFileSync(new URL(f, root)));

test('every corrected elevation tile exists, and other tiles still come from AWS', () => {
  let own = 0; // the Revelstoke region has every tile from zoom 8 to 13
  for (let z = 8; z <= 13; z++) {
    const k = 2 ** (z - 10);
    for (let x = Math.floor(BC.x0 * k); x < (BC.x1 + 1) * k; x++) for (let y = Math.floor(BC.y0 * k); y < (BC.y1 + 1) * k; y++) { own++; assert.ok(tileUrl(z, x, y).startsWith('file:') && existsSync(new URL(tileUrl(z, x, y))), `${z}/${x}/${y}`); }
  }
  assert.match(tileUrl(13, BC.x0 * 8 - 1, BC.y0 * 8), /amazonaws/); assert.match(tileUrl(14, BC.x0 * 16, BC.y0 * 16), /amazonaws/);
  assert.equal(readdirSync(new URL('data/dem', root)).length, FIXED.size + own);
  for (const k of FIXED) assert.ok(existsSync(new URL(tileUrl(...k.split('/')))), k);
  assert.match(tileUrl(13, 700, 2345), /^https:\/\/s3\.amazonaws\.com\/.*\/13\/700\/2345\.png$/);
});
test('every cell has its ground data and trees', () => {
  let n = 0;
  for (const c of CELLS) {
    const [x, y] = c.split(',');
    const g = json(`data/ground/${x}-${y}.json`);
    n += g.roads.length;
    assert.ok(Array.isArray(g.water) && Array.isArray(g.places) && existsSync(new URL(`data/trees/${x}-${y}.webp`, root)), `${x}-${y}`);
  }
  assert.ok(n > 5000);
  assert.ok(json('data/ground/overview.json').features.length > 100);
});
test('Worthington Glacier is glacier; the lot beside it is not', () => {
  const w = { features: cellsIn([-145.77, 61.16, -145.71, 61.18]).flatMap(([x, y]) => json(`data/ground/${x}-${y}.json`).water) };
  assert.equal(onGlacier(w, -145.7638, 61.17), true);
  assert.equal(onGlacier(w, -145.7138, 61.1665), false);
});
test('the Revelstoke region holds the whole 30-mile circle, and is apart from Alaska', () => {
  for (let a = 0; a < 360; a += 5) { const t = (a * Math.PI) / 180, x = -118.1957 + (30 / 69.13) * Math.sin(t) / Math.cos((51 * Math.PI) / 180), y = 50.9981 + (30 / 69.13) * Math.cos(t); assert.ok(plainAt(x, y) && detailed(x, y), `${a}`); }
  assert.equal(plainAt(-149.16, 60.78), null);
  const { features } = json('data/parks-bc.json'), inPark = (p) => features.filter((f) => contains(f.geometry, p)).map((f) => f.properties.name).join();
  assert.equal(inPark([-117.52, 51.30]), 'Glacier National Park'); assert.equal(inPark([-118.04, 51.09]), 'Mount Revelstoke National Park'); assert.equal(inPark([-118.1957, 50.9981]), '');
  const names = cellsIn(REVELSTOKE.bounds).flatMap(([x, y]) => json(`data/ground/${x}-${y}.json`).places).map((f) => f.properties.name);
  for (const n of ['Revelstoke', 'Mount Begbie', 'Rogers Pass']) assert.ok(names.includes(n), n);
});
