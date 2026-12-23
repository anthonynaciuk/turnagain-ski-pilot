import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { FIXED } from '../js/dem-fixes.js';
import { tileUrl } from '../js/terrain.js';
import { onGlacier } from '../js/landcover.js';
import { REGIONS } from '../js/regions.js';
const root = new URL('../', import.meta.url), json = (f) => JSON.parse(readFileSync(new URL(f, root)));

test('every corrected elevation tile exists, and other tiles still come from AWS', () => {
  assert.equal(readdirSync(new URL('data/dem', root)).length, FIXED.size);
  for (const k of FIXED) assert.ok(existsSync(new URL(tileUrl(...k.split('/')))), k);
  assert.match(tileUrl(13, 700, 2345), /^https:\/\/s3\.amazonaws\.com\/.*\/13\/700\/2345\.png$/);
});
test('each area has its trails, water, names and trees', () => {
  for (const r of REGIONS) {
    for (const k of ['roads', 'water', 'places']) assert.ok(json(`data/${r.id}/${k}.geojson`).features.length > 20, `${r.id} ${k}`);
    assert.ok(existsSync(new URL(`data/${r.id}/canopy.png`, root)));
  }
});
test('Worthington Glacier is glacier; the lot beside it is not', () => {
  const w = json('data/thompson/water.geojson');
  assert.equal(onGlacier(w, -145.7638, 61.17), true);
  assert.equal(onGlacier(w, -145.7138, 61.1665), false);
});
