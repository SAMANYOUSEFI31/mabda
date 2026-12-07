import test from 'node:test';
import assert from 'node:assert/strict';
import { basisRefs } from './outputBasis';

const objs = [{ id: 'a', version: 5, nodeId: 'n1' }, { id: 'b', version: 2, nodeId: 'n1' }, { id: 'c', version: 9, nodeId: 'n2' }];
const place = (n: string) => `p:${n}`;

test('basis edit: a truth already linked keeps its recorded version, a new one gets today\'s, a removed one is dropped', () => {
  const prev = [{ id: 'a', version: 1, nodeId: 'n1', place: 'old' }, { id: 'b', version: 2, nodeId: 'n1', place: 'p:n1' }];
  const next = basisRefs(prev, ['a', 'c'], objs, place);
  assert.deepEqual(next, [{ id: 'a', version: 1, nodeId: 'n1', place: 'old' }, { id: 'c', version: 9, nodeId: 'n2', place: 'p:n2' }]);
});
test('basis edit: first link records today\'s versions; duplicates and unknown ids are ignored', () => {
  assert.deepEqual(basisRefs(undefined, ['b', 'b', 'zzz'], objs, place), [{ id: 'b', version: 2, nodeId: 'n1', place: 'p:n1' }]);
});
