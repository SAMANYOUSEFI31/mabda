import test from 'node:test';
import assert from 'node:assert/strict';
import { livingRelations, openDecisionNodes, restCandidates, thoughtTitle } from './openDecisions';
import { planDecisions, waitingDecisions } from './decisionGraph';
import { decisionRuns } from './decisionOrder';
import type { ContextObject, ContextRelationship } from '../types';
import type { NoteThinkingItem, ThinkingKind } from './thinkingMarkers';

const obj = (id: string, p: Partial<ContextObject> = {}): ContextObject => ({ id, workspaceId: 'w', type: 'Decision', status: 'Proposed', provenance: 'User Input', title: id, content: id, nodeId: 'n', version: 1, createdAt: '', updatedAt: '', ...p });
const th = (id: string, kind: ThinkingKind | null, status: 'open' | 'resolved' = 'open'): NoteThinkingItem => ({ id, kind, status, text: `متن ${id}`, nodeId: 'n', noteId: '', key: id, hash: id, line: 0 } as unknown as NoteThinkingItem);
const dep = (s: string, t: string): ContextRelationship => ({ id: `${s}>${t}`, sourceId: s, targetId: t, type: 'depends_on', createdAt: '' });
const plan = (objects: ContextObject[], thoughts: NoteThinkingItem[], rels: ContextRelationship[]) => waitingDecisions(planDecisions([...objects, ...openDecisionNodes(objects, thoughts, rels)], rels));

test('§۱۱۴: an open decision waits for a question and another open decision, in the same order as the suggestions', () => {
  const thoughts = [th('school', 'open_decision'), th('house', 'open_decision'), th('permit', 'question'), th('dog', 'open_decision')];
  const w = plan([], thoughts, [dep('house', 'school'), dep('school', 'permit')]);
  const r = decisionRuns(thoughts.map((t) => t.id!), w);
  assert.deepEqual(r.order, ['permit', 'school', 'house', 'dog']);
  assert.deepEqual([r.place.permit.step, r.place.school.step, r.place.house.step, r.place.dog], [1, 2, 3, undefined]);
});

test('§۱۱۴: a suggestion that rests on an open decision waits for it by name; closed, set aside or made an idea, nobody waits for it', () => {
  const rels = [dep('p', 't')];
  assert.deepEqual(decisionRuns(['p'], plan([obj('p')], [th('t', 'open_decision')], rels)).waitsFor, { p: ['t'] });
  for (const t of [th('t', 'open_decision', 'resolved'), th('t', 'idea')]) assert.deepEqual(decisionRuns(['p'], plan([obj('p')], [t], rels)).waitsFor, {});
  // a ring through a thought: the suggestion is not alone in it, and says with what
  assert.deepEqual(decisionRuns(['p'], plan([obj('p')], [th('t', 'open_decision')], [...rels, dep('t', 'p')])).withOthers, { p: ['t'] });
});

test('§۱۱۴: what an open decision can rest on has an answer to come: no idea, no thought without a kind, nothing closed, never itself', () => {
  const thoughts = [th('me', 'open_decision'), th('q', 'question'), th('a', 'assumption'), th('i', 'idea'), th('n', null), th('x', 'question', 'resolved')];
  assert.deepEqual(restCandidates('me', [obj('o'), obj('old', { status: 'Archived' })], thoughts).map((c) => c.id), ['q', 'a', 'o']);
});

test('a relation to a closed thought is not in the form; the others are untouched', () => {
  const rels = [dep('p', 't'), dep('p', 'o')];
  assert.deepEqual(livingRelations(rels, [th('t', 'question', 'resolved')]).map((r) => r.id), ['p>o']);
  assert.equal(livingRelations(rels, [th('t', 'question')]), rels);
});

test('a thought is named by its first line, a long one cut with a sign', () => {
  assert.equal(thoughtTitle({ text: '\n مدرسه را عوض کنیم؟\nجزئیات' }), 'مدرسه را عوض کنیم؟');
  assert.ok(thoughtTitle({ text: 'الف'.repeat(60) }).endsWith('…'));
});
