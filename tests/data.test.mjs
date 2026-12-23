import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { FIXED } from '../js/dem-fixes.js';
import { tileUrl } from '../js/terrain.js';
import { onGlacier } from '../js/landcover.js';
import { CELLS, cellsIn } from '../js/regions.js';
const root = new URL('../', import.meta.url), json = (f) => JSON.parse(readFileSync(new URL(f, root)));

test('every corrected elevation tile exists, and other tiles still come from AWS', () => {
  assert.equal(readdirSync(new URL('data/dem', root)).length, FIXED.size);
  for (const k of FIXED) assert.ok(existsSync(new URL(tileUrl(...k.split('/')))), k);
  assert.match(tileUrl(13, 700, 2345), /^https:\/\/s3\.amazonaws\.com\/.*\/13\/700\/2345\.png$/);
});
test('every cell has its ground data and trees', () => {
  let n = 0;
  for (let x = CELLS.x0; x <= CELLS.x1; x++) for (let y = CELLS.y0; y <= CELLS.y1; y++) {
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
