import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resumeWork } from './resumeWork';
import type { NoteThinkingItem } from './thinkingMarkers';

const thought = (id: string, over: Partial<NoteThinkingItem> = {}): NoteThinkingItem => ({ id, kind: 'idea', text: `فکر ${id}`, nodeId: 'n', status: 'open', ...over } as NoteThinkingItem);
const session = (at: string, draft = 'نوشته') => ({ sources: [], draft, at });

test('the latest work stands first, words still in «افزودن» and sessions together (§۱۸۳)', () => {
  const work = resumeWork([{ id: 'd1', kind: 'note', text: 'یادداشت مانده', at: '2026-12-02T10:00:00Z' }], [thought('a', { session: session('2026-12-01T10:00:00Z') }), thought('b', { session: session('2026-12-03T10:00:00Z') })]);
  assert.deepEqual(work.map((w) => w.key), ['session:b', 'draft:d1', 'session:a']);
});

test('words with no time are the ones in this very tab: nothing is later', () => {
  assert.deepEqual(resumeWork([{ kind: 'thought', text: ' حالا ' }], [thought('a', { session: session('2030-01-01T00:00:00Z') })]).map((w) => [w.key, w.title]), [['draft:thought', 'حالا'], ['session:a', 'فکر a']]);
});

test('a thought only looked at, an empty session and a closed thought are not work left undone', () => {
  assert.deepEqual(resumeWork([], [thought('a'), thought('b', { session: session('2026-12-01T00:00:00Z', '  ') }), thought('c', { status: 'resolved', session: session('2026-12-01T00:00:00Z') })]), []);
});
