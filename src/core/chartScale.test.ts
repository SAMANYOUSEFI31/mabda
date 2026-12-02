import test from 'node:test';
import assert from 'node:assert/strict';
import { chartDomain, niceTicks, nearestIndex } from './chartScale.ts';

test('the domain leaves room around the data, and a chart of non-negative numbers never dips below zero', () => {
  const d = chartDomain([40, 60]);
  assert.ok(d.lo < 40 && d.hi > 60);
  assert.equal(chartDomain([2, 60]).lo, 0);
  assert.ok(chartDomain([-5, 5]).lo < -5);
});

test('a flat series still has a domain to draw in', () => {
  const d = chartDomain([7, 7]);
  assert.ok(d.hi > d.lo);
  assert.ok(d.lo <= 7 && d.hi >= 7);
});

test('ticks are round numbers inside the domain', () => {
  assert.deepEqual(niceTicks(0, 100, 4), [0, 25, 50, 75, 100]);
  const t = niceTicks(37, 83, 3);
  assert.ok(t.length >= 2 && t.every((v) => v >= 37 && v <= 83));
  assert.ok(t.every((v) => Number.isInteger(v) || Number.isInteger(v * 10)));
  assert.deepEqual(niceTicks(1, 1), []);
  assert.deepEqual(niceTicks(0.1, 0.4, 3), [0.1, 0.2, 0.3, 0.4]);
});

test('the nearest point to a pointer', () => {
  assert.equal(nearestIndex([10, 50, 90], 60), 1);
  assert.equal(nearestIndex([10, 50, 90], 1000), 2);
  assert.equal(nearestIndex([], 5), -1);
});
