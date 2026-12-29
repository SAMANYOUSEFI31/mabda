import test from 'node:test';
import assert from 'node:assert/strict';
import { ADD_KINDS, opensAsNote, defaultAddKind, carryAddText, setPendingDocText, pendingDocText, clearPendingDocText } from './addRequest';

test('«افزودن»: the kinds in order, and the global entry opens on «فکر» on every page', () => {
  assert.deepEqual(ADD_KINDS.map((k) => k.label), ['فکر', 'مبنا', 'فایل', 'وارد کردن']);
  for (const page of ['context', 'thinking', 'home', 'files', 'workstreams']) assert.equal(defaultAddKind(page), 'thought');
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

test('§۱۴۴: the «یادداشت» tick opens as she asked, then as the words in the box were, then as the view she is in', () => {
  assert.equal(opensAsNote({ notesInView: false }), false, 'a thought by default: its mistake is seen');
  assert.equal(opensAsNote({ notesInView: true }), true, 'on the notes, «افزودن» adds a note');
  assert.equal(opensAsNote({ draft: false, notesInView: true }), false, 'an idea still in the box never turns into a note by itself');
  assert.equal(opensAsNote({ draft: true, notesInView: false }), true, 'nor minutes into an open thought');
  assert.equal(opensAsNote({ asked: 'thought', draft: true, notesInView: true }), false);
  assert.equal(opensAsNote({ asked: 'note', notesInView: false }), true);
});

test('pendingDocText hands a long document from «وارد کردن متن» to «سند به یادداشت‌ها» and clears cleanly', () => {
  setPendingDocText('متن سند بلند');
  assert.equal(pendingDocText(), 'متن سند بلند');
  clearPendingDocText();
  assert.equal(pendingDocText(), '');
});
