import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextSpaceColor, spaceColorOf, withSpaceColors, SPACE_COLORS } from './spaceColor.ts';

test('a space colour is one of the six, nothing else', () => {
  assert.equal(spaceColorOf(3), 3);
  for (const bad of [0, 7, 2.5, '2', null, undefined, NaN]) assert.equal(spaceColorOf(bad), undefined);
});

test('a new space takes the least-used colour, the lowest on a tie', () => {
  assert.equal(nextSpaceColor([]), 1);
  assert.equal(nextSpaceColor([1]), 2);
  assert.equal(nextSpaceColor([2]), 1);
  assert.equal(nextSpaceColor([1, 2, 3, 4, 5, 6]), 1);
  assert.equal(nextSpaceColor([1, 2, 3, 4, 5, 6, 1]), 2);
  assert.equal(nextSpaceColor([9, 'x', 1]), 2, 'unknown values are not colours');
});

test('the first six spaces never share a colour; a kept colour stays', () => {
  const six = withSpaceColors(SPACE_COLORS.map(() => ({})));
  assert.equal(new Set(six.map((s) => s.color)).size, 6);
  const kept = withSpaceColors([{ color: 4 }, {}, { color: 99 }]);
  assert.deepEqual(kept.map((s) => s.color), [4, 1, 2]);
});
