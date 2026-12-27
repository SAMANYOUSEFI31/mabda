import test from 'node:test';
import assert from 'node:assert/strict';
import type { ContextChange, ContextObject } from '../types';
import { actorOfSource, basisChanges, diffFields, isBaselineChange, isContentChange, splitSupersedeReason, statusChangeKind } from './changeLog';

test('diffFields keeps only what changed (null and undefined are the same «empty»)', () => {
  assert.deepEqual(diffFields({ title: 'الف', content: 'ب', slotKey: undefined }, { title: 'الف', content: 'پ', slotKey: undefined }), { before: { content: 'ب' }, after: { content: 'پ' } });
  assert.equal(diffFields({ title: 'x' }, { title: 'x' }), undefined);
  assert.deepEqual(diffFields({ nodeId: 'a' }, { nodeId: 'b' }, ['nodeId']), { before: { nodeId: 'a' }, after: { nodeId: 'b' } });
});

test('status transitions map to the right kind', () => {
  assert.equal(statusChangeKind('Proposed', 'Confirmed'), 'proposal_accepted');
  assert.equal(statusChangeKind('Proposed', 'Archived'), 'proposal_rejected');
  assert.equal(statusChangeKind('Confirmed', 'Archived'), 'archived');
  assert.equal(statusChangeKind('Confirmed', 'Needs Review'), 'status_changed');
});

test('actor follows the source; no source = the user', () => {
  assert.deepEqual(actorOfSource(), { actor: 'user' });
  assert.deepEqual(actorOfSource({ kind: 'mcp', label: 'Claude', at: 't' }), { actor: 'mcp', label: 'Claude' });
  assert.equal(actorOfSource({ kind: 'paste', at: 't' }).actor, 'import');
  assert.equal(actorOfSource({ kind: 'coach', at: 't' }).actor, 'coach');
});

test('content change vs. status/move/review for the review baseline', () => {
  assert.equal(isContentChange({ kind: 'edited', after: { content: 'x' } }), true);
  assert.equal(isContentChange({ kind: 'edited', after: { nodeId: 'b' } }), false, 'a move says nothing new');
  assert.equal(isContentChange({ kind: 'superseded' }), true);
  assert.equal(isContentChange({ kind: 'status_changed', after: { status: 'Needs Review' } }), false);
  assert.equal(isBaselineChange({ kind: 'review_accepted' }), true);
  assert.equal(isBaselineChange({ kind: 'edited', after: { nodeId: 'b' } }), false);
});

test('splitSupersedeReason removes the glued reason (multi-line, brackets inside, none)', () => {
  assert.deepEqual(splitSupersedeReason('متن تصمیم\n\n[دلیل جایگزینی: بودجه کم شد]'), { content: 'متن تصمیم', reason: 'بودجه کم شد' });
  assert.deepEqual(splitSupersedeReason('الف\nب\n\n[دلیل جایگزینی: دلیل [مهم]\nدو خطی]\n'), { content: 'الف\nب', reason: 'دلیل [مهم]\nدو خطی' });
  assert.deepEqual(splitSupersedeReason('متن بدون دلیل'), { content: 'متن بدون دلیل' });
  assert.deepEqual(splitSupersedeReason('در وسط [دلیل جایگزینی: x] و ادامه'), { content: 'در وسط [دلیل جایگزینی: x] و ادامه' }, 'only the tail form is removed');
});

test('moving only the review date («هنوز زود است») is not a content change; changing what the record says is', () => {
  const rec = (o: Record<string, unknown>) => o;
  assert.equal(isContentChange({ kind: 'edited', before: { record: rec({ value: 5, reviewOn: '2026-01-01' }) }, after: { record: rec({ value: 5, reviewOn: '2026-02-01' }) } } as never), false);
  assert.equal(isContentChange({ kind: 'edited', before: { record: rec({ value: 5 }) }, after: { record: rec({ value: 6 }) } } as never), true);
});

test('§۱۱۴: «تغییرهای مبنا» holds what changed in the basis: a suggestion is in it from its approval on, and never if it was refused', () => {
  let n = 0;
  const c = (objectId: string, kind: ContextChange['kind'], p: Partial<ContextChange> = {}): ContextChange => { n += 1; return { id: `${objectId}-${kind}-${n}`, workspaceId: 'w', objectId, kind, actor: 'user', fromVersion: 1, toVersion: 1, at: `2026-12-01T10:00:${String(n).padStart(2, '0')}Z`, ...p }; };
  const changes = [
    c('mine', 'created', { after: { status: 'Confirmed' } }), c('mine', 'edited', { before: { content: 'a' }, after: { content: 'b' } }), c('mine', 'archived', { before: { status: 'Confirmed' }, after: { status: 'Archived' } }),
    c('yes', 'imported', { after: { status: 'Proposed' } }), c('yes', 'edited', { before: { title: 'a' }, after: { title: 'b' } }), c('yes', 'proposal_accepted', { before: { status: 'Proposed' }, after: { status: 'Confirmed' } }), c('yes', 'edited', { before: { title: 'b' }, after: { title: 'c' } }),
    c('no', 'created', { after: { status: 'Proposed' } }), c('no', 'proposal_rejected', { before: { status: 'Proposed' }, after: { status: 'Archived' } }),
    c('waits', 'created', { after: { status: 'Proposed' } }), c('waits', 'edited', { before: { title: 'a' }, after: { title: 'b' } }),
    c('look', 'status_changed', { before: { status: 'Confirmed' }, after: { status: 'Needs Review' } }), c('gone', 'purged'),
  ];
  const objects = [{ id: 'mine', status: 'Archived' }, { id: 'yes', status: 'Confirmed' }, { id: 'no', status: 'Archived' }, { id: 'waits', status: 'Proposed' }, { id: 'look', status: 'Needs Review' }] as Array<Pick<ContextObject, 'id' | 'status'>>;
  assert.deepEqual(basisChanges(changes, objects).map((x) => `${x.objectId}:${x.kind}`), ['look:status_changed', 'yes:edited', 'yes:proposal_accepted', 'mine:archived', 'mine:edited', 'mine:created']);
});
