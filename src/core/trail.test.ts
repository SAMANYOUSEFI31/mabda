import test from 'node:test';
import assert from 'node:assert/strict';
import { TRAIL_KEPT, pushStep, readTrail, trailHits } from './trail';
import type { TrailStep } from './trail';
import { buildSearchIndex } from './globalSearch';
import type { ContextObject, Thought, TreeNode } from '../types';

const nodes = [{ id: 'r', label: 'فروش', description: '', order: 0 }, { id: 's', parentId: 'r', label: 'بنر', description: '', order: 0 }] as unknown as TreeNode[];
const o = (id: string) => ({ id, nodeId: 'r', type: 'Fact', status: 'Confirmed', title: `مورد ${id}`, content: 'x', provenance: 'User Input', version: 1 }) as unknown as ContextObject;
const t = (id: string, status: string) => ({ id, nodeId: 'r', text: `فکر ${id}`, status }) as unknown as Thought;

test('newest first, the same thing once, and a section once, as she last had it', () => {
  let trail: TrailStep[] = [];
  trail = pushStep(trail, { kind: 'section', section: { nodeId: 'r', view: 'summary', own: false } });
  trail = pushStep(trail, { kind: 'object', id: 'a' });
  trail = pushStep(trail, { kind: 'section', section: { nodeId: 'r', view: 'thoughts', own: false } });
  trail = pushStep(trail, { kind: 'object', id: 'a' });
  assert.deepEqual(trail, [{ kind: 'object', id: 'a' }, { kind: 'section', section: { nodeId: 'r', view: 'thoughts', own: false } }]);
  for (let i = 0; i < 50; i++) trail = pushStep(trail, { kind: 'note', id: `n${i}` });
  assert.equal(trail.length, TRAIL_KEPT);
});

test('the way back is the same list and reach, by today\'s names; what is gone does not come back', () => {
  const trail: TrailStep[] = [{ kind: 'object', id: 'gone' }, { kind: 'section', section: { nodeId: 'other-space', view: 'basis', own: true } }, { kind: 'section', section: { nodeId: 'r', view: 'thoughts', own: false } }, { kind: 'object', id: 'a' }];
  const hits = trailHits(buildSearchIndex({ nodes, objects: [o('a')] }), nodes, trail, 5);
  assert.deepEqual(hits.map((h) => [h.kind, h.title]), [['node', 'فکرهای فروش و زیربخش‌ها'], ['object', 'مورد a']]);
  assert.deepEqual(hits[0].section, { nodeId: 'r', view: 'thoughts', own: false });
});

test('what is settled takes no place from what is not', () => {
  const index = buildSearchIndex({ nodes, objects: [], thoughts: [t('open', 'open'), t('shut', 'resolved')] });
  const hits = trailHits(index, nodes, [{ kind: 'thought', id: 'shut' }, { kind: 'thought', id: 'open' }], 1, (kind, id) => kind === 'thought' && id === 'shut');
  assert.deepEqual(hits.map((h) => h.id), ['open']);
});

test('what the device kept is read back whole or not at all: no unknown kind, view or shape', () => {
  assert.deepEqual(readTrail(null), []);
  assert.deepEqual(readTrail('{'), []);
  assert.deepEqual(readTrail('{"kind":"object"}'), []);
  assert.deepEqual(readTrail(JSON.stringify([null, { kind: 'object', id: 'a' }, { kind: 'x', id: 'b' }, { kind: 'section', section: { nodeId: 'r', view: 'chat' } }, { kind: 'section', section: { nodeId: 'r', view: 'basis' }, title: 'متن' }])),
    [{ kind: 'object', id: 'a' }, { kind: 'section', section: { nodeId: 'r', view: 'basis', own: false } }]);
});

test('a kept note or thought id opens the form the record has now', () => {
  const thought = { id: 'n1', nodeId: 'r', text: 'شاید از دو جا', status: 'open' } as unknown as Thought;
  const asThought = trailHits(buildSearchIndex({ nodes, objects: [], notes: [{ id: 'n1', nodeId: 'r', content: '[فکر] شاید از دو جا', asThought: true }], thoughts: [thought] }), nodes, [{ kind: 'note', id: 'n1' }], 5);
  assert.deepEqual(asThought.map((h) => [h.kind, h.id]), [['thought', 'n1']]);
  const note = trailHits(buildSearchIndex({ nodes, objects: [], notes: [{ id: 'n1', nodeId: 'r', content: 'شاید از دو جا', asThought: false }], thoughts: [{ ...thought, status: 'resolved' }] }), nodes, [{ kind: 'thought', id: 'n1' }], 5);
  assert.deepEqual(note.map((h) => [h.kind, h.id]), [['note', 'n1']]);
});

test('a session and its thought are one step of the way back, and it opens as she left it (§۱۸۰)', () => {
  const trail = pushStep([{ kind: 'thought', id: 'a' }], { kind: 'session', id: 'a' });
  assert.deepEqual(trail, [{ kind: 'session', id: 'a' }]);
  assert.deepEqual(readTrail(JSON.stringify(trail)), trail);
  const [hit] = trailHits(buildSearchIndex({ nodes, objects: [], thoughts: [t('a', 'open')] }), nodes, trail, 5);
  assert.deepEqual([hit.kind, hit.id, hit.session, hit.subtitle], ['thought', 'a', true, 'نشست']);
});
