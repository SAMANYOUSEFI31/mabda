import test from 'node:test';
import assert from 'node:assert/strict';
import { headId, rerequestOf } from './rerequest';
import { scopeLost, scopeSeeds } from './packScope';
import type { ContextObject, TreeNode } from '../types';

const nodes: TreeNode[] = [
  { id: 'a', label: 'الف', description: '', order: 0 },
  { id: 'b', label: 'ب', description: '', order: 1 },
  { id: 'b1', label: 'ب۱', parentId: 'b', description: '', order: 0 },
];
const o = (id: string, nodeId: string, p: Partial<ContextObject> = {}) => ({ id, nodeId, status: 'Confirmed' as const, ...p });
const objects = [o('t1', 'a'), o('t2', 'b'), o('t3', 'b1'), o('old', 'a', { status: 'Superseded', supersededById: 'new' }), o('new', 'a')];
const ref = (id: string) => ({ id, version: 1 });

test('headId follows a replaced truth to its newest version, and survives a loop', () => {
  const byId = new Map(objects.map((x) => [x.id, x]));
  assert.equal(headId('old', byId), 'new');
  assert.equal(headId('t1', byId), 't1');
  const loop = new Map([['x', { id: 'x', supersededById: 'y' }], ['y', { id: 'y', supersededById: 'x' }]]);
  assert.ok(['x', 'y'].includes(headId('x', loop)));
});

test('with a recorded request: the recipe stays, every truth of the basis is in it (today\'s version)', () => {
  const r = rerequestOf({ usedContext: [ref('t1'), ref('old')] }, { request: { scopeNodeIds: ['b'], withChildren: true }, refs: [ref('t2'), ref('t3')] }, objects);
  assert.deepEqual(r.scopeNodeIds, ['b']);
  assert.equal(r.withChildren, true);
  assert.deepEqual(r.basisIds, ['t1', 'new']);
  assert.deepEqual(r.extraIds.sort(), ['new', 't1']);
  // she took t2 and t3 off the basis since («وصل کردن»): they stay out, as her choice
  assert.deepEqual(r.excludeIds.sort(), ['t2', 't3']);
});

test('a truth added to the sections after the request is not taken off (only what the request carried counts)', () => {
  const r = rerequestOf({ usedContext: [ref('t2')] }, { request: { scopeNodeIds: ['b'] }, refs: [ref('t2')] }, objects);
  assert.deepEqual(r.excludeIds, []);
  assert.deepEqual(r.extraIds, ['t2']);
});

test('without a recorded request: the sections the basis lives in, without sub-sections, and the basis itself', () => {
  const r = rerequestOf({ usedContext: [ref('t3'), ref('t1'), ref('t2')] }, undefined, objects);
  assert.deepEqual(r.scopeNodeIds, ['b1', 'a', 'b']);
  assert.equal(r.withChildren, false);
  assert.deepEqual(r.extraIds, ['t3', 't1', 't2']);
  assert.deepEqual(r.excludeIds, []);
});

test('no basis and no request: the whole space, as before', () => {
  const r = rerequestOf({ usedContext: [] }, undefined, objects);
  assert.deepEqual(r, { scopeNodeIds: [], extraIds: [], excludeIds: [], basisIds: [] });
});

test('a section or a basis that is gone never opens the request on the whole space (§۱۳۴)', () => {
  // the item is deleted, but the output remembers where it stood
  assert.deepEqual(rerequestOf({ usedContext: [{ id: 'erased', version: 1, nodeId: 'gone' }] }, undefined, objects).scopeNodeIds, ['gone']);
  assert.deepEqual(rerequestOf({ usedContext: [{ id: 'erased', version: 1, nodeId: 'gone' }, ref('t1')] }, undefined, objects).scopeNodeIds, ['gone', 'a']);
  // nothing says where: still a request about something that is gone, not about everything
  const blind = rerequestOf({ usedContext: [ref('erased')] }, undefined, objects).scopeNodeIds;
  assert.equal(scopeLost(scopeSeeds(nodes, blind, false)), true);
});

test('a request of only what she picked stays that on the way back (§۱۸۰)', () => {
  const r = rerequestOf({ usedContext: [ref('t1')] }, { request: { scopeNodeIds: ['a'], only: true }, refs: [ref('t1')] }, objects);
  assert.equal(r.only, true);
  assert.equal(rerequestOf({ usedContext: [ref('t1')] }, { request: { scopeNodeIds: ['a'] }, refs: [ref('t1')] }, objects).only, undefined);
});
