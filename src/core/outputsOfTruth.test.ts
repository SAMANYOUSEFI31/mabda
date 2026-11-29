import test from 'node:test';
import assert from 'node:assert/strict';
import { outputsByObject } from './outputsOfTruth';
import type { ContextObject, GeneratedDeliverable, TreeNode } from '../types';

const nodes: TreeNode[] = [{ id: 'r', label: 'r', description: '' }];
const obj = (id: string, p: Partial<ContextObject> = {}): ContextObject => ({ id, workspaceId: 'w', type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: id, content: id, nodeId: 'r', version: 1, createdAt: '', updatedAt: '', ...p });
const asset = (id: string, used: Array<[string, number]>, p: Partial<GeneratedDeliverable> = {}): GeneratedDeliverable => ({ id, title: id, usedContext: used.map(([i, version]) => ({ id: i, version, nodeId: 'r', place: 'r' })), ...p } as unknown as GeneratedDeliverable);

test('counts the live outputs that used an object, and how many of them are out of date with it', () => {
  const objects = [obj('a', { version: 2 }), obj('b')];
  const m = outputsByObject([asset('x', [['a', 2], ['b', 1]]), asset('y', [['a', 1]])], objects, nodes);
  assert.deepEqual(m.get('b'), { count: 1, stale: 0 });
  assert.deepEqual(m.get('a'), { count: 2, stale: 1 }, 'x used version 2 (current), y used version 1');
});

test('an archived output is out of the list, so it is not counted; an object nothing used has no row', () => {
  const m = outputsByObject([asset('x', [['a', 1]], { archivedAt: '2026-01-01' })], [obj('a'), obj('z')], nodes);
  assert.equal(m.size, 0);
});

test('a used object that was removed makes the output stale for it', () => {
  const m = outputsByObject([asset('x', [['gone', 1]])], [obj('a')], nodes);
  assert.deepEqual(m.get('gone'), { count: 1, stale: 1 });
});

import { thoughtSeedFromOutput } from './outputsOfTruth';

test('a thought about an output: the changed truths are its «about» (all used ones when it is up to date), in the first one\'s section', () => {
  const objects = [obj('a', { nodeId: 'n1' }), obj('b', { nodeId: 'n2' }), obj('c')];
  const d = asset('x', [['a', 1], ['b', 1], ['c', 1]], { title: 'پیشنهاد' });
  assert.deepEqual(thoughtSeedFromOutput(d, objects, ['b']).initialAbout.map((x) => x.id), ['b']);
  assert.equal(thoughtSeedFromOutput(d, objects, ['b']).nodeId, 'n2');
  const calm = thoughtSeedFromOutput(d, objects);
  assert.deepEqual(calm.initialAbout.map((x) => x.id), ['a', 'b', 'c']);
  assert.match(calm.initialText, /«پیشنهاد»/);
  assert.deepEqual(thoughtSeedFromOutput(asset('y', [['gone', 1]], { title: 't' }), objects).initialAbout, [], 'a removed truth cannot be linked');
});
