import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextSpaceColor, spaceColorOf, withSpaceColors, SPACE_COLOR_ORDER } from './spaceColor.ts';

test('a space colour is one of the six, nothing else', () => {
  assert.equal(spaceColorOf(3), 3);
  for (const bad of [0, 7, 2.5, '2', null, undefined, NaN]) assert.equal(spaceColorOf(bad), undefined);
});

test('a new space takes the least-used colour, the earliest in the order on a tie', () => {
  assert.deepEqual(SPACE_COLOR_ORDER, [1, 5, 4, 2, 3]);
  assert.equal(nextSpaceColor([]), 1);
  assert.equal(nextSpaceColor([1]), 5);
  assert.equal(nextSpaceColor([5]), 1);
  assert.equal(nextSpaceColor([1, 5, 4, 2, 3]), 1);
  assert.equal(nextSpaceColor([1, 2, 3, 4, 5, 1]), 5);
  assert.equal(nextSpaceColor([9, 'x', 1]), 5, 'unknown values are not colours');
});

test('«خاکی» (almost grey) is never given unasked, even when it is the least used', () => {
  assert.notEqual(nextSpaceColor([1, 2, 3, 4, 5]), 6);
  assert.ok(!SPACE_COLOR_ORDER.includes(6));
});

test('the first five spaces never share a colour; a kept colour stays', () => {
  const five = withSpaceColors(SPACE_COLOR_ORDER.map(() => ({})));
  assert.equal(new Set(five.map((s) => s.color)).size, 5);
  const kept = withSpaceColors([{ color: 4 }, {}, { color: 99 }]);
  assert.deepEqual(kept.map((s) => s.color), [4, 1, 5]);
});
