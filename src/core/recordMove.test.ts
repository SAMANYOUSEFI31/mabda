import test from 'node:test';
import assert from 'node:assert/strict';
import { effectStaySaid, movedKeepEffect } from './recordMove.ts';
import type { TreeNode } from '../types/index.ts';

const nodes: TreeNode[] = [
  { id: 'ops', label: 'عملیات', description: '', order: 0 },
  { id: 'sales', label: 'فروش', description: '', order: 1 },
];

test('moving storage names the new place and the effect that stayed', () => {
  const item = { nodeId: 'sales', type: 'Fact' as const, reach: 'position' as const, effectNodeIds: ['ops'] };
  assert.equal(effectStaySaid(item, nodes), 'عملیات و زیربخش‌های آن');
  assert.equal(movedKeepEffect('«فروش»', effectStaySaid(item, nodes)), 'محل نگهداری به «فروش» منتقل شد؛ دامنهٔ اثر همچنان عملیات و زیربخش‌های آن است.');
});

test('a global effect is said as the whole space, not as the new storage place', () => {
  const item = { nodeId: 'sales', type: 'Constraint' as const, reach: 'global' as const, effectNodeIds: [] };
  assert.equal(effectStaySaid(item, nodes), 'کل فضا');
});
