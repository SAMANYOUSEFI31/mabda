import test from 'node:test';
import assert from 'node:assert/strict';
import { orderByStructure, decisionRuns, orderWaitingByStructure } from './decisionOrder';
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

const steps = (r: ReturnType<typeof decisionRuns>) => Object.fromEntries(Object.entries(r.place).map(([id, p]) => [id, `${p.run}:${p.step}`]));

test('the order says all three: one after another, together, or none at all (§۱۰۹)', () => {
  const ids = ['free', 'after', 'first', 'm1', 'm2'];
  const objects = ids.map((id) => obj(id, 'root'));
  const plan = waitingDecisions(planDecisions(objects, [dep('after', 'first'), dep('m1', 'm2'), dep('m2', 'm1')]));
  const r = decisionRuns(ids, plan);
  assert.deepEqual(r.order, ['free', 'first', 'after', 'm1', 'm2'], 'a run stands whole where its first item stood');
  assert.deepEqual(steps(r), { first: 'first:1', after: 'first:2' }, 'a step only where a relation gives one: «free» and the pair carry none');
  assert.deepEqual([r.together, r.waitsFor], [{ m1: 2 }, { after: ['first'] }]);
  // «after» waits for something that is not listed: that is said on its card, after what can be decided now, and is no step
  const elsewhere = decisionRuns(['after', 'free'], plan);
  assert.deepEqual([elsewhere.order, elsewhere.place, elsewhere.waitsFor], [['free', 'after'], {}, { after: ['first'] }]);
  const flat = decisionRuns(['free'], waitingDecisions(planDecisions([obj('free', 'root')], [])));
  assert.deepEqual([flat.order, flat.place, flat.together, flat.waitsFor], [['free'], {}, {}, {}], 'no relation drawn: nothing is said about an order');
});

test('§۱۱۴: several orders side by side never mix: each stands whole and counts its own steps, whatever section its items are in', () => {
  // listed laced through each other: a house move (three steps, two sections) and a workshop (a pair decided together, then a price)
  const ids = ['move', 'price', 'rent', 'kiln', 'trip', 'hood', 'place', 'car'];
  const at: Record<string, string> = { price: 'other', kiln: 'sub', place: 'gift' };
  const objects = ids.map((id) => obj(id, at[id] ?? 'root'));
  const plan = waitingDecisions(planDecisions(objects, [dep('rent', 'hood'), dep('rent', 'car'), dep('move', 'rent'), dep('kiln', 'place'), dep('place', 'kiln'), dep('price', 'kiln')]));
  const r = decisionRuns(ids, plan);
  assert.deepEqual(r.order, ['hood', 'car', 'rent', 'move', 'kiln', 'place', 'price', 'trip']);
  assert.deepEqual(steps(r), { hood: 'hood:1', car: 'hood:1', rent: 'hood:2', move: 'hood:3', kiln: 'kiln:1', place: 'kiln:1', price: 'kiln:2' });
  assert.deepEqual(r.order.filter((id) => r.place[id]?.startsRun), ['hood', 'kiln']);
  assert.deepEqual(r.order.filter((id) => r.place[id]?.startsStep), ['hood', 'rent', 'move', 'kiln', 'price']);
  assert.deepEqual([r.place.hood.size, r.place.price.size, r.together], [4, 3, { kiln: 2 }]);
  // whatever the list order, an item never stands before what it waits for, and every run is one unbroken stretch
  for (let n = 0; n < 40; n++) {
    const mixed = [...ids].sort((a, b) => ((a.charCodeAt(0) * (n + 3) + a.length * 7) % 11) - ((b.charCodeAt(0) * (n + 3) + b.length * 7) % 11));
    const m = decisionRuns(mixed, plan);
    for (const [id, on] of Object.entries(m.waitsFor)) for (const d of on) assert.ok(m.order.indexOf(d) < m.order.indexOf(id), `${d} before ${id}`);
    const seen: string[] = [];
    for (const id of m.order) { const run = m.place[id]?.run ?? id; if (seen.at(-1) !== run) { assert.ok(!seen.includes(run), 'a run is not broken'); seen.push(run); } }
  }
});
