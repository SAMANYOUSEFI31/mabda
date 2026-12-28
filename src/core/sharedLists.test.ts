import test from 'node:test';
import assert from 'node:assert/strict';
import { withTogether } from './sharedLists';

type D = Parameters<typeof withTogether>[0];
type R = Parameters<typeof withTogether>[1];

test('what several acts did goes into the page at once: whole lists replace, rows go in by id, the last made on top', () => {
  const kept = [{ id: 'n1' }];
  const d = { objects: [{ id: 'a', title: 'قدیم' }, { id: 'b' }], notes: kept, thoughts: [{ id: 't' }], stale: [] } as unknown as D;
  const out = withTogether(d, { thoughts: [], acts: [{ object: { id: 'a', title: 'تازه' } }, { object: { id: 'c' } }, { object: { id: 'd' } }, {}] } as unknown as R);
  assert.deepEqual(out.objects, [{ id: 'd' }, { id: 'c' }, { id: 'a', title: 'تازه' }, { id: 'b' }]);
  assert.deepEqual(out.thoughts, []);
  assert.equal(out.notes, kept, 'a list nobody touched stays the same list');
});
