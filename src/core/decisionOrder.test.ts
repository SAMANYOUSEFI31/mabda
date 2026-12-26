import test from 'node:test';
import assert from 'node:assert/strict';
import { orderByStructure, orderWaitingByStructure, proposalSteps } from './decisionOrder';
import { planDecisions, waitingDecisions } from './decisionGraph';
import { thinkingSpace } from './thinkingSpace';
import type { ContextObject, ContextRelationship, TreeNode } from '../types';

const node = (id: string, parentId?: string): TreeNode => ({ id, label: id, description: '', ...(parentId ? { parentId } : {}) });
const nodes = [node('root'), node('sub', 'root'), node('gift', 'sub'), node('other', 'root')];
const obj = (id: string, nodeId: string, p: Partial<ContextObject> = {}): ContextObject => ({ id, workspaceId: 'w', type: 'Decision', status: 'Proposed', provenance: 'AI Suggested', title: id, content: id, nodeId, version: 1, createdAt: '2026-01-01T00:00:00Z', updatedAt: '', ...p });
const dep = (s: string, t: string): ContextRelationship => ({ id: `${s}>${t}`, sourceId: s, targetId: t, type: 'depends_on', createdAt: '' });
const idOf = (o: ContextObject) => o.id;

test('the upper section item comes first even when the sub-section one was listed first; unrelated items keep their place', () => {
  const items = [obj('gift-price', 'gift'), obj('tone', 'other'), obj('sub-price', 'sub')];
  const r = orderByStructure(items, { idOf, objectOf: (o) => o, nodes });
  assert.deepEqual(r.items.map(idOf), ['sub-price', 'gift-price', 'tone'], 'sub-price jumps in front of gift-price; tone is not pulled along');
  assert.deepEqual(r.below.get('sub-price'), ['gift-price']);
  assert.equal(r.below.has('gift-price'), false);
});

test('no structure relation (siblings / same section) → the order is untouched and there is no reason', () => {
  const items = [obj('b', 'other'), obj('a', 'sub'), obj('c', 'sub')];
  const r = orderByStructure(items, { idOf, objectOf: (o) => o, nodes });
  assert.deepEqual(r.items.map(idOf), ['b', 'a', 'c']);
  assert.equal(r.below.size, 0);
});

test('depends_on wins: if the upper decision rests on the lower one, the lower stays first and no reason is given', () => {
  const up = obj('up', 'sub'), low = obj('low', 'gift');
  const objects = [up, low];
  const plan = planDecisions(objects, [dep('up', 'low')]); // low in layer 0, up in layer 1
  const r = orderWaitingByStructure(waitingDecisions(plan), objects, nodes);
  assert.deepEqual(r.waiting.stages.map((s) => s.map((u) => u.ids[0])), [['low'], ['up']], 'they are two steps: structure only orders inside one');
  assert.equal(r.below.has('up'), false, 'no «ارث می‌برند» line against the dependency');
});

test('a Fact is not a decision: no reordering and no reason', () => {
  const f = orderByStructure([obj('g', 'gift'), obj('f', 'root', { type: 'Fact' })], { idOf, objectOf: (o) => o, nodes });
  assert.deepEqual(f.items.map(idOf), ['g', 'f']);
  assert.equal(f.below.size, 0);
});

test('the thinking space puts the upper proposal first and says how many follow; a section filter counts only what is shown', () => {
  const objects = [
    obj('gift-price', 'gift', { source: { kind: 'chat', at: '2026-03-02T00:00:00Z' } as never }),
    obj('sub-price', 'sub', { source: { kind: 'chat', at: '2026-03-01T00:00:00Z' } as never }),
  ];
  const v = thinkingSpace({ objects, notes: [], nodes, relationships: [] });
  assert.deepEqual(v.waiting.map((w) => w.object.id), ['sub-price', 'gift-price'], 'newest-first alone would have put gift-price first');
  assert.equal(v.structure['sub-price'], 1);
  assert.deepEqual(thinkingSpace({ objects, notes: [], nodes, relationships: [] }, { nodeId: 'gift' }).structure, {});
});

test('ordering never changes any data', () => {
  const objects = [obj('g', 'gift'), obj('s', 'sub')];
  const before = JSON.stringify(objects);
  orderByStructure(objects, { idOf, objectOf: (o) => o, nodes });
  thinkingSpace({ objects, notes: [], nodes });
  assert.equal(JSON.stringify(objects), before);
});

test('the order of the suggestions says all three: one after another, together, or none at all (§۱۰۹)', () => {
  const fa = (n: number) => String(n);
  const ids = ['free', 'after', 'first', 'm1', 'm2'];
  const objects = ids.map((id) => obj(id, 'root'));
  const plan = waitingDecisions(planDecisions(objects, [dep('after', 'first'), dep('m1', 'm2'), dep('m2', 'm1')]));
  const s = proposalSteps(ids, plan, fa);
  assert.deepEqual(s.order, ['free', 'm1', 'm2', 'first', 'after'], 'what has no order comes first');
  assert.deepEqual(s.heads, { first: 'این‌ها ترتیب دارند: 1. اول', after: '2. بعد از 1' }, 'a step only where a relation gives one: «free» and the pair carry none');
  assert.deepEqual(s.together, { m1: 2 });
  assert.deepEqual(s.waitsFor, { after: ['first'] });
  // «after» also waits for something that is not a suggestion: that is said on its card, and is no step of this list
  const elsewhere = proposalSteps(['after', 'free'], plan, fa);
  assert.deepEqual([elsewhere.order, elsewhere.heads, elsewhere.waitsFor], [['free', 'after'], {}, { after: ['first'] }]);
  const chain = waitingDecisions(planDecisions(['a', 'b', 'c'].map((id) => obj(id, 'root')), [dep('c', 'b'), dep('b', 'a')]));
  assert.deepEqual(proposalSteps(['c', 'b', 'a'], chain, fa).heads, { a: 'این‌ها ترتیب دارند: 1. اول', b: '2. بعد از 1', c: '3. بعد از 2' });
  const flat = proposalSteps(['free'], waitingDecisions(planDecisions([obj('free', 'root')], [])), fa);
  assert.deepEqual([flat.order, flat.heads, flat.together, flat.waitsFor], [['free'], {}, {}, {}], 'no relation drawn: nothing is said about an order');
});
