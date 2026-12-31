import test from 'node:test';
import assert from 'node:assert/strict';
import { approvalPlacement } from '../components/knowledge/ProposalApproval';
import type { ContextObject, TreeNode } from '../types';

const nodes = [{ id: 'sales', label: 'فروش', description: '' }, { id: 'ops', label: 'عملیات', description: '' }] as TreeNode[];
const proposal = (over: Partial<ContextObject> = {}): ContextObject => ({
  id: 'p', workspaceId: 'w', type: 'Fact', status: 'Proposed', provenance: 'User Input', title: 'قیمت', content: 'قیمت ثابت است',
  nodeId: 'sales', reach: 'position', effectNodeIds: ['ops'], version: 1, createdAt: '', updatedAt: '', ...over,
});

test('a complete proposal is ready to confirm; a missing section or effect is not filled in', () => {
  assert.deepEqual(approvalPlacement(proposal(), nodes), { nodeId: 'sales', reach: 'position', effectNodeIds: ['ops'] });
  assert.equal(approvalPlacement(proposal({ nodeId: '' }), nodes), undefined);
  assert.equal(approvalPlacement(proposal({ effectNodeIds: [] }), nodes), undefined);
  assert.deepEqual(approvalPlacement(proposal({ nodeId: '' }), nodes, { section: 'sales', scope: '' }), { nodeId: 'sales', reach: 'position', effectNodeIds: ['ops'] });
  assert.deepEqual(approvalPlacement(proposal({ effectNodeIds: [] }), nodes, { section: '', scope: 'ops' }), { nodeId: 'sales', reach: 'position', effectNodeIds: ['ops'] });
});
