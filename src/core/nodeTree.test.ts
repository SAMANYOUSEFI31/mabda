import test from 'node:test';
import assert from 'node:assert/strict';
import { canCreateUnder, canDelete, canMove, canRename, reorderSiblings, subtreeIds, ancestorIds, flatten, parentChain, defaultNodeId, resolveNodeId, treeOrder, defaultTransferTarget, sectionNumbers, needsNumbers } from './nodeTree';
import { DEFAULT_TREE_NODES } from './specs';
import type { TreeNode } from '../types';

const nodes: TreeNode[] = [...DEFAULT_TREE_NODES, { id: 'u1', label: 'کمپین', parentId: 'content', description: '', order: 0 }, { id: 'u2', label: 'اینستاگرام', parentId: 'u1', description: '', order: 0 }];

test('subtree and ancestors', () => {
  assert.deepEqual(subtreeIds(nodes, 'content').sort(), ['content', 'u1', 'u2']);
  assert.deepEqual(ancestorIds(nodes, 'u2'), ['u2', 'u1', 'content', 'brand', 'business']);
  assert.equal(flatten(nodes)[0].node.id, 'business');
});

test('no node is locked: the nodes of the default start rename and move like any other; a node with a child needs a place for it; the last root stays', () => {
  assert.equal(canRename(nodes, 'brand', 'برند من').ok, true);
  assert.equal(canMove(nodes, 'brand', 'product').ok, true);
  const d = canDelete(nodes, 'brand', [], []);
  assert.ok(!d.ok && 'needsTransfer' in d, 'its child must go somewhere');
  assert.equal(canDelete(nodes, 'brand', [], [], 'product').ok, true);
  const last = canDelete(nodes, 'business', [], [], 'brand');
  assert.ok(!last.ok && /آخرین بخش اصلی/.test(last.reason), 'the only root is not deleted');
  const two = [...nodes, { id: 'r2', label: 'دوم', description: '', order: 9 }];
  assert.equal(canDelete(two, 'r2', [], []).ok, true, 'with another root, a root can go');
});

test('defaultNodeId / resolveNodeId / treeOrder / defaultTransferTarget: everything is computed from the tree, no id is known', () => {
  assert.equal(defaultNodeId(nodes), 'business');
  const renamed = nodes.map((n) => (n.id === 'business' ? { ...n, id: 'x1', label: 'خدمات' } : n.parentId === 'business' ? { ...n, parentId: 'x1' } : n));
  assert.equal(defaultNodeId(renamed), 'x1', 'the first root of the tree, whatever it is called');
  assert.equal(defaultNodeId([]), '');
  assert.equal(resolveNodeId(renamed, 'business'), 'x1', 'a hint that is gone falls back to the default place');
  assert.equal(resolveNodeId(renamed, 'offer'), 'offer');
  assert.equal(resolveNodeId(renamed, undefined), 'x1');
  assert.deepEqual(treeOrder(nodes).slice(0, 2), ['business', 'brand']);
  assert.equal(defaultTransferTarget(nodes, 'offer'), 'product');
  assert.equal(defaultTransferTarget(nodes, 'business'), undefined, 'the only root has nowhere to send its content');
  assert.equal(defaultTransferTarget([...nodes, { id: 'r2', label: 'دوم', description: '', order: 9 }], 'business'), 'r2', 'a root sends its content to another root');
});

test('user nodes: create under any node, move but never into own subtree', () => {
  assert.equal(canCreateUnder(nodes, 'offer', 'تازه').ok, true);
  assert.equal(canCreateUnder(nodes, 'offer', '  ').ok, false);
  assert.equal(canMove(nodes, 'u1', 'offer').ok, true);
  assert.equal(canMove(nodes, 'u1', 'u2').ok, false);
  assert.equal(canMove(nodes, 'u1', 'u1').ok, false);
});

test('delete: only empty, or with transfer to a valid target', () => {
  assert.equal(canDelete(nodes, 'u2', [], []).ok, true);
  const withObj = canDelete(nodes, 'u2', [{ nodeId: 'u2' }], []);
  assert.equal(withObj.ok, false);
  assert.equal('needsTransfer' in withObj && withObj.needsTransfer, true);
  assert.equal(canDelete(nodes, 'u2', [{ nodeId: 'u2' }], [], 'brand').ok, true);
  assert.equal(canDelete(nodes, 'u1', [], [], 'u2').ok, false, 'target inside the deleted subtree');
  assert.equal(canDelete(nodes, 'u1', [], [], 'nope').ok, false);
  assert.equal(canDelete(nodes, 'u1', [], []).ok, false, 'has a child');
});

test('reorderSiblings puts the node at the index', () => {
  const ns: TreeNode[] = [
    { id: 'a', label: 'a', description: '', order: 0, parentId: 'p' }, { id: 'b', label: 'b', description: '', order: 1, parentId: 'p' }, { id: 'c', label: 'c', description: '', order: 2, parentId: 'p' },
  ];
  assert.deepEqual(reorderSiblings(ns, 'p', 'c', 0).map((x) => x.id), ['c', 'a', 'b']);
  assert.deepEqual(reorderSiblings(ns, 'p', 'a', 99).map((x) => x.id), ['b', 'c', 'a']);
});

import { primaryDepth, primarySections, sectionPath } from './nodeTree';

test('primary sections: one root with children is a wrapper; several roots are the main sections themselves', () => {
  const work = [{ id: 'b', label: 'کسب‌وکار', description: '' }, { id: 'p', label: 'محصول', description: '', parentId: 'b', order: 1 }, { id: 'm', label: 'برند', description: '', parentId: 'b', order: 0 }, { id: 's', label: 'اشتراک', description: '', parentId: 'p' }];
  assert.equal(primaryDepth(work), 1);
  assert.deepEqual(primarySections(work).map((n) => n.id), ['m', 'p']);
  assert.deepEqual(sectionPath(work, 's'), ['محصول', 'اشتراک']);
  assert.deepEqual(sectionPath(work, 'b'), ['کسب‌وکار'], 'the wrapper itself still has a name');
  const life = [{ id: 'h', label: 'سلامت', description: '' }, { id: 'w', label: 'کار', description: '' }, { id: 'x', label: 'ورزش', description: '', parentId: 'h' }];
  assert.equal(primaryDepth(life), 0);
  assert.deepEqual(primarySections(life).map((n) => n.id).sort(), ['h', 'w']);
  assert.deepEqual(sectionPath(life, 'x'), ['سلامت', 'ورزش']);
  const lone = [{ id: 'only', label: 'تنها', description: '' }];
  assert.equal(primaryDepth(lone), 0, 'a single root without children is the main section');
});

test('parentChain / flatten: a loop, a dangling parent or a repeated id in the data never hangs (the picker walks parents)', () => {
  const n = (id: string, parentId?: string): TreeNode => ({ id, label: id, parentId, order: 0 } as TreeNode);
  const nodes = [n('r'), n('a', 'r'), n('x', 'y'), n('y', 'x'), n('self', 'self'), n('lost', 'gone')];
  const byId = new Map(nodes.map((t) => [t.id, t]));
  assert.deepEqual(parentChain(byId, byId.get('a')!).map((t) => t.id), ['r']);
  assert.deepEqual(parentChain(byId, byId.get('x')!).map((t) => t.id), ['y']); // x → y → x: stops at the node it has seen
  assert.deepEqual(parentChain(byId, byId.get('self')!), []);
  assert.deepEqual(parentChain(byId, byId.get('lost')!), []);
  // flatten starts at the roots: nodes in a loop are simply not reachable, and a repeated id is listed once
  assert.deepEqual(flatten(nodes).map((t) => t.node.id), ['r', 'a']);
  assert.deepEqual(flatten([n('r'), n('a', 'r'), n('a', 'r')]).map((t) => t.node.id), ['r', 'a']);
});

test('sectionNumbers: a section is numbered under its parent, sisters in order (§۱۳۰)', () => {
  const n = (id: string, parentId: string | undefined, order: number) => ({ id, label: id, description: '', order, ...(parentId ? { parentId } : {}) });
  const m = sectionNumbers([n('r', undefined, 0), n('b', 'r', 1), n('a', 'r', 0), n('c', 'b', 0)], String);
  assert.deepEqual([...m], [['r', '1.'], ['a', '1.1.'], ['b', '1.2.'], ['c', '1.2.1.']]);
});

test('needsNumbers: only a document with a section inside a main section is numbered (§۱۳۰)', () => {
  assert.equal(needsNumbers(nodes, ['business', 'brand']), false, 'the wrapper and a main section: one level');
  assert.equal(needsNumbers(nodes, ['content']), true, '«محتوا» is inside a main section');
});
