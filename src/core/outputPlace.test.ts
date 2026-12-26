import assert from 'node:assert/strict';
import test from 'node:test';
import type { ContextObject, GeneratedDeliverable, TreeNode } from '../types';
import { ALL, NO_SECTION, WHOLE, chosenPlace, filterCounts, inFilter, outputFilters, outputPlace } from './outputPlace';

const n = (id: string, label: string, order: number, parentId?: string): TreeNode => ({ id, label, description: '', order, ...(parentId ? { parentId } : {}) });
const nodes = [n('home', 'خانه', 0), n('guests', 'مهمانی', 1, 'home'), n('trip', 'سفر', 2)];
const o = (id: string, nodeId: string, p: Partial<ContextObject> = {}): ContextObject => ({ id, nodeId, workspaceId: 'w', type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: id, content: id, version: 1, createdAt: '', updatedAt: '', ...p });
const objects = [o('menu', 'guests'), o('hotel', 'trip'), o('budget', 'trip', { type: 'Constraint', reach: 'global' }), o('quiet', 'guests', { type: 'Constraint', reach: 'position' })];
const d = (used: string[], p: Partial<GeneratedDeliverable> = {}) => ({ usedContext: used.map((id) => ({ id, version: 1 })), ...p });
const place = (x: ReturnType<typeof d>) => outputPlace(x, objects, nodes);

test('an output belongs to the sections she picked in its request; a request for everything is the whole space', () => {
  assert.deepEqual(place(d(['menu', 'hotel'], { madeFrom: { nodeIds: ['trip'], facets: ['نوروز'] } })), { kind: 'sections', nodeIds: ['trip'], facets: ['نوروز'] });
  assert.deepEqual(place(d(['menu'], { madeFrom: { nodeIds: [] } })), { kind: 'whole', nodeIds: [], facets: [] });
});

test('with no request it is where the items it was built from live; what holds everywhere says nothing about it', () => {
  assert.deepEqual(place(d(['hotel', 'menu'])).nodeIds, ['guests', 'trip'], 'the tree\'s order, not the order of use');
  assert.deepEqual(place(d(['menu', 'budget'])).nodeIds, ['guests'], 'a red line of the whole space is in every request');
  assert.deepEqual(place(d(['quiet'])).nodeIds, ['guests'], 'a red line of one section belongs to it');
  assert.equal(place(d(['budget'])).kind, 'none');
  assert.equal(place(d([])).kind, 'none', 'never «کل فضا»: nobody said so');
});

test('a section that is gone is not shown, and a request whose sections are all gone is not taken for the whole space', () => {
  assert.deepEqual(place(d(['menu'], { madeFrom: { nodeIds: ['deleted', 'trip'] } })).nodeIds, ['trip']);
  assert.deepEqual(place(d(['menu'], { madeFrom: { nodeIds: ['deleted'] } })), { kind: 'sections', nodeIds: ['guests'], facets: [] });
});

test('what she says herself wins, also when it is «no section»; an untouched field keeps following the records', () => {
  const x = d(['menu'], { madeFrom: { nodeIds: ['guests'], facets: ['نوروز'] } });
  assert.deepEqual(place({ ...x, nodeIds: ['trip'] }), { kind: 'sections', nodeIds: ['trip'], facets: ['نوروز'] });
  assert.equal(place({ ...x, nodeIds: [] }).kind, 'none');
  assert.deepEqual(place({ ...x, facets: [] }).facets, []);
  assert.deepEqual(chosenPlace(x, { nodeIds: ['guests'], facets: ['نوروز', 'هدیه'] }, objects, nodes), { nodeIds: undefined, facets: ['نوروز', 'هدیه'] });
  assert.deepEqual(chosenPlace({ ...x, nodeIds: ['trip'] }, { nodeIds: ['guests'], facets: ['نوروز'] }, objects, nodes), { nodeIds: undefined, facets: undefined }, 'back to the records = nothing stored');
});

test('the filter offers only what separates something, counts what it will show, and a section takes in its sub-sections', () => {
  const p = [d(['menu'], { facets: ['نوروز'] }), d(['hotel'], { facets: ['نوروز', 'سفر'] }), d([], { madeFrom: { nodeIds: [] } }), d([]), d([], { nodeIds: ['home'] })].map(place);
  const f = outputFilters(p, nodes);
  assert.deepEqual(f.sections.map((x) => [x.label.replace(/^[\u2003– ]+/, ''), x.count]), [['خانه', 2], ['مهمانی', 1], ['سفر', 1], ['کل فضا', 1], ['بی‌بخش', 1]]);
  assert.deepEqual(Object.fromEntries(f.labels.map((x) => [x.value, x.count])), { نوروز: 2, سفر: 1 });
  for (const s of f.sections) assert.equal(p.filter((x) => inFilter(x, s.value, ALL, nodes)).length, s.count, 'the number is what the choice shows');
  assert.equal(p.filter((x) => inFilter(x, WHOLE, 'نوروز', nodes)).length, 0, 'the two filters narrow together');
  assert.equal(p.filter((x) => inFilter(x, NO_SECTION, ALL, nodes)).length, 1);
  const c = filterCounts(f, p, ALL, 'سفر', nodes);
  assert.deepEqual([c.allSections, c.allLabels, c.sections.map((x) => x.count)], [1, 5, [0, 0, 1, 0, 0]], 'beside a label, a section says how many of THAT label it holds');
  assert.deepEqual(outputFilters([p[0]], nodes), { sections: [], labels: [] }, 'one output: nothing to sort');
  assert.deepEqual(outputFilters([p[2], p[2]], nodes).sections, [], 'all in one group: no control');
  assert.deepEqual(outputFilters([p[0], p[1]], nodes).sections.map((x) => x.count), [1, 1], 'a lone ancestor of one section is not a second name for it');
  assert.ok(outputFilters([p[0], p[1]], nodes).sections.every((x) => !x.label.includes('–')), 'and nothing is drawn as the child of a parent that is not listed');
});
