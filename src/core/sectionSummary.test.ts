import test from 'node:test';
import assert from 'node:assert/strict';
import type { ContextObject, GeneratedDeliverable, Note, TreeNode } from '../types';
import { sectionSummary } from './sectionSummary';

const T = '2026-01-01T00:00:00Z';
const nodes = [{ id: 'biz', label: 'کسب‌وکار' }, { id: 's', label: 'فروش', parentId: 'biz' }, { id: 's1', label: 'تهران', parentId: 's' }, { id: 'm', label: 'بازار', parentId: 'biz' }] as TreeNode[];
const item = (id: string, nodeId: string, more: Partial<ContextObject> = {}) => ({ id, nodeId, workspaceId: 'w', type: 'Decision', status: 'Confirmed', title: id, content: id, version: 1, createdAt: T, updatedAt: T, provenance: 'User Input', ...more }) as ContextObject;
const d = {
  nodes, relationships: [], files: [],
  objects: [item('up', 'biz'), item('mine', 's'), item('below', 's1'), item('side', 'm'), item('red', 'm', { type: 'Constraint' }), item('maybe', 's', { status: 'Proposed' })],
  thoughts: [], notes: [{ id: 'n', nodeId: 's1', content: 'x', createdAt: T, updatedAt: T }] as unknown as Note[],
  outputs: [{ id: 'free', title: 'free', content: 'x', nodeIds: ['s'], usedContext: [], createdAt: T }, { id: 'other', title: 'other', content: 'x', nodeIds: ['m'], usedContext: [], createdAt: T }] as unknown as GeneratedDeliverable[],
};
const ids = (l: Array<{ id: string }>) => l.map((x) => x.id).sort();

test('what is registered here and what only applies here are two lists, and no item is in both', () => {
  const s = sectionSummary(d, { nodeId: 's', own: false }, T);
  assert.deepEqual(ids(s.here), ['below', 'mine']); // a proposal is not settled: it waits, it is not in force
  assert.deepEqual(s.elsewhere.map((x) => [x.item.object.id, x.fromLabel]), [['red', 'بازار'], ['up', 'کسب‌وکار']]);
});

test('«فقط X» leaves the sub-sections out of every list', () => {
  const s = sectionSummary(d, { nodeId: 's', own: true }, T);
  assert.deepEqual(ids(s.here), ['mine']);
  assert.deepEqual(ids(s.notes), []);
  assert.deepEqual(ids(sectionSummary(d, { nodeId: 's', own: false }, T).notes), ['n']);
});

test('an output with no basis is in the section it was put in', () => {
  assert.deepEqual(ids(sectionSummary(d, { nodeId: 's', own: false }, T).outputs), ['free']);
});
