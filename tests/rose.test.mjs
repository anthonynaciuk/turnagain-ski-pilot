import test from 'node:test';
import assert from 'node:assert/strict';
import { COLORS } from '../js/avalanche.js';
import { problemPaint } from '../js/sheets.js';

test('problem rose: each named part has its elevation’s danger color, the rest stays dark', () => {
  const slab = { at: new Set(['north upper', 'north middle', 'east lower']) }, fill = (today, a, b) => problemPaint(slab, today, a, b).fill;
  assert.equal(fill([1, 1, 2], 0, 2), COLORS[2]); // Hatcher Pass, 25 December: Moderate up high, Low below
  assert.equal(fill([1, 1, 2], 0, 1), COLORS[1]);
  assert.equal(fill([1, 1, 2], 2, 0), COLORS[1]);
  assert.equal(fill([1, 1, 2], 4, 2), '#1a222c');
  assert.equal(fill([0, 0, 0], 0, 2), COLORS[0]); assert.equal(fill(null, 0, 2), COLORS[0]);
  assert.equal(problemPaint(slab, [5, 5, 5], 0, 2).stroke, '#fff');
});
