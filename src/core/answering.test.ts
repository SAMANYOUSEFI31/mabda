import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ContextObject } from '../types';
import { answerOf, askAnswer, isAnswer, needsAnswer, questionOf } from './answering';

test('only a question and an open decision ask for an answer; a thought with no kind is never read for «؟» (§۱۷۲)', () => {
  assert.deepEqual([null, undefined, 'idea', 'assumption', 'question', 'open_decision'].map((k) => needsAnswer(k as never)), [false, false, false, false, true, true]);
});

test('the question again, with other signs or spaces, is not its answer', () => {
  const q = 'قیمت اشتراک چقدر باشد؟';
  for (const t of ['', '  ', '؟', q, '**قیمت  اشتراک چقدر باشد**', 'قيمت اشتراك چقدر باشد']) assert.equal(isAnswer(q, t), false, t);
  for (const t of ['بله', '۴۵۰ هزار تومان', 'قیمت اشتراک ۴۵۰ هزار تومان باشد']) assert.equal(isAnswer(q, t), true, t);
});

const item = (id: string, over: Partial<ContextObject> = {}): ContextObject => ({ id, workspaceId: 'w', type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: id, content: id, nodeId: 'n', version: 1, createdAt: '', updatedAt: '', source: { kind: 'user', thoughtId: 't', quote: 'کی؟', asked: true, at: '' }, ...over });

test('a closed question says the answer that holds today, and nothing where there is none', () => {
  const t = { resolvedObjectId: 'a' };
  const says = (...objects: ContextObject[]) => { const a = answerOf(t, objects, new Set(['late']), '2026-12-29T08:00:00Z'); return a && [a.item.id, a.how]; };
  assert.deepEqual(says(item('a', { content: 'متن امروز' })), ['a', 'holds']);
  assert.deepEqual(says(item('a', { status: 'Superseded', supersededById: 'b' }), item('b', { source: undefined })), ['b', 'holds']);
  assert.deepEqual([says(item('a', { status: 'Proposed' })), says(item('a', { status: 'Archived' })), says(item('a', { validUntil: '2026-12-01' }))], [['a', 'waits'], ['a', 'archived'], ['a', 'expired']]);
  assert.deepEqual([says(item('a', { status: 'Superseded', supersededById: 'late' }), item('late')), says(item('a'), item('late'))], [['late', 'stale'], ['a', 'holds']], 'an answer that needs a look says so');
  assert.equal(says(item('a', { status: 'Superseded', supersededById: 'b' })), undefined, 'what replaced it was erased');
  assert.equal(says(item('a', { status: 'Superseded', supersededById: 'a' })), undefined, 'a circle ends');
  assert.equal(answerOf({}, [item('a')]), undefined, 'erased: the thought points at nothing');
  // it went there before §۱۷۲, by its own words: it is never said to be answered
  const old = item('a', { source: { kind: 'user', thoughtId: 't', quote: 'کی؟', at: '' } });
  assert.deepEqual([answerOf(t, [old]), questionOf(old), questionOf(item('a'))], [undefined, undefined, 'کی؟']);
});

test('a refusal says what to do: an older page has to be loaded again, a repeated question needs other words', () => {
  assert.match(askAnswer('question', ''), /صفحه را تازه کن.*فکرت سر جایش است/);
  assert.doesNotMatch(askAnswer('question', 'کی؟'), /تازه کن/);
});
