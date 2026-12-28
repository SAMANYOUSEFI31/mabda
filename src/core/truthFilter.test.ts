import test from 'node:test';
import assert from 'node:assert/strict';
import type { ContextObject, TreeNode } from '../types';
import { LABELS_PER_ITEM } from './labels';
import { bySection, filterOn, inSection, inTruthFilter, relabel, sharedLabels, truthFilterChoices } from './truthFilter';
import { stateOf } from './contextStatus';

const node = (id: string, parentId?: string): TreeNode => ({ id, label: id, description: '', order: 0, ...(parentId ? { parentId } : {}) } as TreeNode);
const nodes = [node('root'), node('a', 'root'), node('a1', 'a'), node('b', 'root')];
const obj = (id: string, nodeId: string, x: Partial<ContextObject> = {}) => ({ id, nodeId, type: 'Fact', status: 'Confirmed', title: id, content: id, ...x } as ContextObject);
const order = { types: ['Fact', 'Observation', 'Decision', 'Principle', 'Constraint'], states: ['Confirmed', 'Proposed', 'Needs Review', 'Superseded', 'Archived'] } as const;

test('kind, state and label narrow together; no choice is everything', () => {
  const o = obj('x', 'a', { type: 'Decision', facets: ['زمستان'] });
  assert.ok(inTruthFilter(o, {}));
  assert.ok(inTruthFilter(o, { type: 'Decision', label: 'زمستان', state: 'Confirmed' }));
  assert.ok(!inTruthFilter(o, { type: 'Fact', label: 'زمستان' }));
  assert.ok(!inTruthFilter(o, { label: 'بهار' }));
  assert.equal(filterOn({ type: 'Decision', label: 'زمستان' }), 2);
});

test('«قدیمی» is the one rule, both ways: a truth it marks is, one accepted since is not', () => {
  assert.equal(stateOf(obj('x', 'a'), new Set(['x'])), 'Needs Review');
  assert.equal(stateOf(obj('x', 'a', { status: 'Confirmed', reviewMark: true }), new Set()), 'Confirmed');
  assert.equal(stateOf(obj('x', 'a', { status: 'Proposed' }), new Set(['x'])), 'Proposed');
});

test('a section holds its sub-sections and what is also in it', () => {
  const at = inSection(nodes, 'a');
  assert.ok(at(obj('1', 'a1')));
  assert.ok(at(obj('2', 'b', { alsoIn: ['a1'] })), 'also in a sub-section');
  assert.ok(!at(obj('3', 'b')));
  assert.ok(inSection(nodes, null)(obj('3', 'b')));
  assert.ok(inSection(nodes, 'gone')(obj('3', 'b')), 'a section that is gone limits nothing');
});

test('only what separates is offered, with the number it leaves beside the other filters', () => {
  const objects = [obj('1', 'a', { facets: ['زمستان'] }), obj('2', 'b', { type: 'Decision', facets: ['زمستان'] }), obj('3', 'b', { type: 'Decision' })];
  const c = truthFilterChoices(objects, { label: 'زمستان' }, undefined, order);
  assert.deepEqual(c.types, [{ value: 'Fact', count: 1 }, { value: 'Decision', count: 1 }]);
  assert.deepEqual(c.states, [], 'all of one state: nothing to choose');
  assert.deepEqual(c.labels, [{ value: 'زمستان', count: 2 }]);
  // the last item with it is gone, and the choice stays in the list, so it can be taken off
  assert.deepEqual(truthFilterChoices([objects[2]], { label: 'زمستان' }, undefined, order).labels, [{ value: 'زمستان', count: 0 }]);
});

test('a narrowed list: the tree\'s order, each item once, under a section that is in sight', () => {
  const items = [obj('1', 'b', { alsoIn: ['a1'] }), obj('2', 'a')];
  assert.deepEqual(bySection(nodes, items).map((g) => [g.node.id, g.items.map((o) => o.id)]), [['a', ['2']], ['b', ['1']]]);
  assert.deepEqual(bySection(nodes, items, 'a').map((g) => [g.node.id, g.items.map((o) => o.id)]), [['a', ['2']], ['a1', ['1']]]);
});

test('labelling several: added to each, taken off each, a label only some have is left alone', () => {
  const items = [{ id: '1', facets: ['الف', 'ب'] }, { id: '2', facets: ['الف'] }];
  assert.deepEqual(sharedLabels(items), ['الف']);
  assert.deepEqual(relabel(items, ['زمستان']), { changes: [{ id: '1', facets: ['ب', 'زمستان'] }, { id: '2', facets: ['زمستان'] }], full: 0 });
  assert.deepEqual(relabel(items, ['الف']), { changes: [], full: 0 });
  const many = Array.from({ length: LABELS_PER_ITEM }, (_, i) => `ب${i}`);
  assert.deepEqual(relabel([{ id: '1', facets: many }], [...many.slice(0), 'تازه']), { changes: [], full: 1 }, 'no room: said, not dropped in silence');
});
