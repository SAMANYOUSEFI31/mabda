import test from 'node:test';
import assert from 'node:assert/strict';
import { upkeepOf } from './upkeep';
import { spaceCounter } from './thinkingSpace';
import type { ContextObject, Measurement, Metric, TreeNode } from '../types';

const now = new Date('2026-06-01T10:00:00Z');
const o = (id: string, p: Partial<ContextObject> = {}): ContextObject => ({ id, workspaceId: 'w', type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: id, content: 'x', nodeId: 'a', version: 1, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', ...p });
const m = (id: string, p: Partial<Metric> = {}) => ({ id, workspaceId: 'w', name: id, unit: '', direction: 'up', createdAt: '2026-01-01T00:00:00Z', ...p }) as Metric;
const node = (id: string, parentId?: string) => ({ id, label: id, parentId }) as unknown as TreeNode;

test('§۱۱۴: what a date or a loose number asks is one list, each with the section it lives in', () => {
  const objects = [o('code', { validUntil: '2026-05-01' }), o('later', { validUntil: '2027-01-01' }), o('sample', { validUntil: '2026-05-01', sample: true }), o('weight', { nodeId: 'b' }), o('sales')];
  const list = upkeepOf({
    objects, dueDecisions: [o('rent', { type: 'Decision' })], now,
    metrics: [m('m1', { objectId: 'weight', cadence: 'week' }), m('m2', { objectId: 'sales' }), m('loose')],
    measurements: [{ id: 'x', workspaceId: 'w', metricId: 'm2', value: 3, at: '2026-05-30', source: 'mcp', status: 'Proposed', createdAt: '2026-05-30T00:00:00Z' } as Measurement],
  });
  assert.deepEqual(list.map((u) => [u.kind, u.id, u.nodeId]), [['expired', 'code', 'a'], ['outcomes', 'rent', 'a'], ['suggested', 'sales', 'a'], ['numbers', 'weight', 'b'], ['unlinked', 'loose', undefined]]);
  // every «منتظر تو (N)» counts them: the whole space all five, a section its own, a parent its sub-sections' too
  const count = spaceCounter({ objects: [], notes: [], thoughts: [], nodes: [node('a'), node('b', 'a')], upkeep: list });
  assert.equal(count().waiting, 5);
  assert.equal(count('a').waiting, 4);
  assert.equal(count('a', true).waiting, 3);
  assert.equal(count('b').waiting, 1);
});
