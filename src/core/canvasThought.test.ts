import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScene, cardEditText } from './canvasScene';
import type { SceneInput } from './canvasScene';
import type { NoteThinkingItem } from './thinkingMarkers';
import type { Note } from '../types';

/** decisions §۹۲: on the canvas a thought is a thought, with its kind; «یادداشت» is only a note */
const note = (id: string, content: string): Note => ({ id, workspaceId: 'w', nodeId: 'n', content, createdAt: '', updatedAt: '' });
const thought = (id: string, noteId: string, kind: NoteThinkingItem['kind'], text: string, more: Partial<NoteThinkingItem> = {}): NoteThinkingItem => ({ id, key: id, kind, text, noteId, nodeId: 'n', line: 0, hash: id, status: 'open', ...more });
const input = (notes: Note[], thoughts: NoteThinkingItem[], placed: string[] = notes.map((n) => n.id)): SceneInput => ({
  nodes: [{ id: 'n', label: 'بخش', description: '', order: 0 }], objects: [], relationships: [], deliverables: [], notes, thoughts,
  canvas: { decisions: [], free: placed.map((id, i) => ({ itemRef: `note:${id}`, x: i * 300, y: 0 })) }, reviewIds: new Set(), staleAssetIds: new Set(),
});

test('a note that is one thought is drawn as that thought, whatever its kind; a plain note and a note with more in it stay notes', () => {
  const notes = [note('q', '[سؤال] نوبت آنلاین لازم است؟'), note('f', '[فکر] شاید شعبهٔ دوم'), note('plain', 'صورت‌جلسهٔ دوشنبه'), note('mix', 'مقدمه\n[ایده] کارگاه'), note('two', '[ایده] الف\n[فرض] ب')];
  const s = buildScene('free', input(notes, [thought('t1', 'q', 'question', 'نوبت آنلاین لازم است؟'), thought('t2', 'f', null, 'شاید شعبهٔ دوم'), thought('t3', 'mix', 'idea', 'کارگاه'), thought('t4', 'two', 'idea', 'الف'), thought('t5', 'two', 'assumption', 'ب')]));
  const of = (id: string) => s.items.find((i) => i.id === `note:${id}`)!;
  assert.equal(of('q').thought?.kind, 'question');
  assert.equal(of('f').thought?.id, 't2'); assert.equal(of('f').thought?.kind, null);
  for (const id of ['plain', 'mix', 'two']) assert.equal(of(id).thought, undefined, id);
  assert.equal(of('f').label, 'شاید شعبهٔ دوم', 'the marker «[فکر]» is not part of the words');
  assert.deepEqual([of('two').thoughtCount, of('mix').thoughtCount, of('plain').thoughtCount, of('q').thoughtCount], [2, 1, undefined, undefined], 'a note that holds thoughts says how many');
  assert.deepEqual([s.summary.thoughts, s.summary.notes], [2, 3]);
});

test('the card says what the thought says now, also after it was revised in «فکر» (its note keeps the first words)', () => {
  const s = buildScene('free', input([note('a', '[ایده] متن اول')], [thought('t', 'a', 'idea', 'متن بازنگری‌شده')]));
  assert.equal(s.items[0].label, 'متن بازنگری‌شده');
});

test('a thought that already went to «مبنا» or lost its line leaves a plain note', () => {
  const s = buildScene('free', input([note('a', '[ایده] الف'), note('b', '[ایده] ب')], [thought('t', 'a', 'idea', 'الف', { status: 'resolved' }), thought('u', 'b', 'idea', 'ب', { sourceState: 'line_deleted' })]));
  assert.ok(s.items.every((i) => !i.thought));
});

test('editing a card starts from ALL of its text: nothing past the extract, no line break and no marker is lost on save', () => {
  const long = `[سؤال] خط اول؟\nخط دوم\n${'متن بلند '.repeat(80)}پایان`;
  const s = buildScene('free', input([note('a', long), note('b', '[ایده] الف\\\nب')], [thought('t', 'b', 'idea', 'الف\nب')]));
  assert.equal(cardEditText(s.items[0], [note('a', long)]), long);
  assert.equal(cardEditText(s.items[1], []), 'الف\nب', 'a thought is edited in its own words, without its marker');
});

test('a thought whose note is gone is a card of its own in the tray, with its kind', () => {
  const s = buildScene('free', input([], [thought('t', '', 'assumption', 'مشتری‌ها جوان‌اند')]), { tray: true });
  assert.equal(s.items[0].thought?.kind, 'assumption');
});
