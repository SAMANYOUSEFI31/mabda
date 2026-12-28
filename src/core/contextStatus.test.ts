import test from 'node:test';
import assert from 'node:assert/strict';
import { isActiveContext, isSettled, isStale, readStatus, stateOf, storedStatus } from './contextStatus.ts';

test('isActiveContext distinguishes live contexts from archived and superseded ones', () => {
  assert.equal(isActiveContext({ status: 'Confirmed' }), true);
  assert.equal(isActiveContext({ status: 'Proposed' }), true);
  assert.equal(isActiveContext(readStatus('Needs Review')), true);
  assert.equal(isActiveContext({ status: 'Archived' }), false);
  assert.equal(isActiveContext({ status: 'Superseded' }), false);
});

test('«قدیمی» is one question and never takes an item out of the truth (§۱۳۸)', () => {
  const marked = { id: 'm', ...readStatus('Needs Review') }, plain = { id: 'p', ...readStatus('Confirmed') }, idea = { id: 'i', ...readStatus('Proposed') };
  assert.equal(marked.status, 'Confirmed');
  // without the one rule's answer only the hand-made mark is known; with it, that answer decides
  assert.deepEqual([marked, plain, idea].map((o) => isStale(o)), [true, false, false]);
  assert.deepEqual([marked, plain, idea].map((o) => isStale(o, new Set(['p', 'i']))), [false, true, false]);
  assert.deepEqual([marked, plain, idea].map((o) => stateOf(o)), ['Needs Review', 'Confirmed', 'Proposed']);
  assert.deepEqual([marked, plain, idea].map((o) => isSettled(o)), [false, true, false]);
});

test('every stored word comes back as it was written', () => {
  for (const w of ['Confirmed', 'Proposed', 'Needs Review', 'Superseded', 'Archived'] as const) assert.equal(storedStatus(readStatus(w)), w);
  assert.equal(storedStatus({ status: 'Archived', reviewMark: true }), 'Archived', 'the mark belongs to a truth only');
});
