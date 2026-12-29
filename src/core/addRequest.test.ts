import test from 'node:test';
import assert from 'node:assert/strict';
import { ADD_KINDS, opensAsNote, defaultAddKind, carryAddText, setPendingDocText, pendingDocText, clearPendingDocText } from './addRequest';

test('§۱۷۸ «افزودن»: the kinds in the order of their places, and the global entry opens on the kind of the list in front of her', () => {
  assert.deepEqual(ADD_KINDS.map((k) => k.label), ['یادداشت', 'فکر', 'مبنا', 'خروجی', 'فایل', 'وارد کردن']);
  assert.deepEqual(['notes', 'thinking', 'context', 'assets'].map(defaultAddKind), ['note', 'thought', 'truth', 'output'], 'a destination');
  assert.deepEqual(['notes', 'thoughts', 'basis', 'outputs'].map(defaultAddKind), ['note', 'thought', 'truth', 'output'], 'a list of a section');
  for (const page of ['home', 'summary', 'workstreams', undefined]) assert.equal(defaultAddKind(page), 'thought');
});

test('carryAddText: the words survive حقیقت ← فایل ← فکر and are not handed twice', () => {
  assert.equal(carryAddText('truth', 'file', 'بودجه ۲۰ میلیون'), '');
  assert.equal(carryAddText('file', 'thought', undefined), 'بودجه ۲۰ میلیون');
  assert.equal(carryAddText('thought', 'truth', 'تازه'), 'تازه');
  assert.equal(carryAddText('file', 'truth', undefined), '');
});

test('carryAddText: words typed as a thought travel to «وارد کردن» (a pasted answer is text too)', () => {
  assert.equal(carryAddText('thought', 'answer', '## تصمیم: …'), '## تصمیم: …');
  assert.equal(carryAddText('answer', 'truth', 'بقیه'), 'بقیه');
});

test('§۱۴۴, §۱۷۸: the text box opens as she asked, then as the words in the box were, then as the view she is in', () => {
  assert.equal(opensAsNote({ page: 'home' }), false, 'a thought by default: its mistake is seen');
  assert.equal(opensAsNote({ page: 'notes' }), true, 'on the notes, «افزودن» adds a note');
  assert.equal(opensAsNote({ draft: false, page: 'notes' }), false, 'an idea still in the box never turns into a note by itself');
  assert.equal(opensAsNote({ draft: true, page: 'home' }), true, 'nor minutes into an open thought');
  assert.equal(opensAsNote({ asked: 'thought', draft: true, page: 'notes' }), false);
  assert.equal(opensAsNote({ asked: 'note', page: 'home' }), true);
});

test('pendingDocText hands a long document from «وارد کردن متن» to «سند به یادداشت‌ها» and clears cleanly', () => {
  setPendingDocText('متن سند بلند');
  assert.equal(pendingDocText(), 'متن سند بلند');
  clearPendingDocText();
  assert.equal(pendingDocText(), '');
});
