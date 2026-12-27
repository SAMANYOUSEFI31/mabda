import test from 'node:test';
import assert from 'node:assert/strict';
import { provenanceOf, sourceSaid, sourceWord } from './provenance';
import type { ContextObject, ContextProvenance, ObjectSource } from '../types';

const at = '2026-12-27T08:00:00Z';
const obj = (source?: Partial<ObjectSource>, provenance: ContextProvenance = 'User Input') => ({ id: 'o', workspaceId: 'w', type: 'Decision', status: 'Proposed', provenance, title: 'نزدیک مترو', content: '', nodeId: 'n', version: 1, createdAt: at, updatedAt: at, ...(source ? { source: { at, ...source } } : {}) }) as ContextObject;
const from = (o: ContextObject, notes: Parameters<typeof sourceWord>[1] = []) => provenanceOf({ objectId: 'o', objects: [o], relationships: [], notes: notes!, deliverables: [] }).links[0]?.text;

test('what came from a thought says «فکر» in the short word and in the full line, with or without its row (§۱۲۳)', () => {
  const quote = 'مغازه را کجا بگیریم؟';
  const row = { id: 'r', nodeId: 'n', content: `[تصمیم باز] ${quote}` };
  for (const [o, notes] of [
    [obj({ kind: 'note', thoughtId: 't', noteId: 'r', quote }), [row]],
    [obj({ kind: 'note', thoughtId: 't', noteId: 'r', quote }), []], // the row is gone, the thought is not
    [obj({ kind: 'note', thoughtId: 't', quote }), []],
    [obj({ kind: 'user', thoughtId: 't', quote }), []], // an assumption that was right
    [obj({ kind: 'note', noteId: 'r', quote }), [row]], // from before thoughts had ids
    [obj({ kind: 'note', noteId: 'r', quote }), [{ ...row, content: quote, asThought: true }]],
  ] as Array<[ContextObject, typeof row[]]>) {
    assert.equal(sourceWord(o, notes), 'فکر');
    assert.equal(from(o, notes), `از فکری آمد: «${quote}»`);
  }
  assert.equal(sourceSaid(obj({ kind: 'note', thoughtId: 't', label: 'یادداشت' })), 'فکر', 'the stored label is not repeated against the word');
});

test('a note stays a note, a pasted text of hers is not an answer, and who wrote it is said only with no recorded source', () => {
  const note = { id: 'r', nodeId: 'n', content: 'جلسه با کارگاه' };
  assert.equal(sourceWord(obj({ kind: 'note', noteId: 'r' }), [note]), 'یادداشت');
  assert.match(from(obj({ kind: 'note', noteId: 'r' }), [note])!, /^از یک یادداشت آمد/);
  assert.equal(sourceWord(obj({ kind: 'paste' })), 'متن چسبانده‌شده');
  assert.equal(sourceWord(obj({ kind: 'paste' }, 'AI Suggested')), 'پاسخ چسبانده‌شده');
  assert.equal(sourceSaid(obj({ kind: 'file', label: 'قرارداد.pdf' })), 'فایل («قرارداد.pdf»)');
  assert.equal(sourceWord(obj()), 'نوشتهٔ خودت');
  assert.equal(sourceWord(obj({ kind: 'note', thoughtId: 't' }, 'Sample')), 'نمونهٔ مبدأ');
});

test('«خودت مستقیم نوشته‌ای» is for her own typing only: anything else without a recorded source still says where from', () => {
  assert.equal(from(obj()), undefined);
  assert.equal(from(obj(undefined, 'Onboarding')), 'از «شروع سریع» آمد');
  assert.equal(from(obj(undefined, 'Imported')), 'از بیرون وارد شد');
});
