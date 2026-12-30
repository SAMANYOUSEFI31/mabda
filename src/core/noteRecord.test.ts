import test from 'node:test';
import assert from 'node:assert/strict';
import { firstWords, holdsQuestion, keepsThoughtsOnly, livingKind, onlyLine, ownNotes, writtenAsThought } from './noteRecord.ts';
import { parseThinking } from './thinkingMarkers.ts';
import { composeThought } from './thoughts.ts';
import { composeThoughtBatch } from './thoughtBatch.ts';
import { PENDING_NOTE } from './pendingNote.ts';

const stored = (id: string, content: string) => parseThinking(content).map((i) => ({ sourceNoteId: id, sourceLineKey: i.hash, kind: i.kind }));
const row = (content: string, asThought?: boolean, id = 'n') => ({ id, content, ...(asThought === undefined ? {} : { asThought }) });

test('everything «افزودن ← فکر» saves is a thought, with every kind and with none, on one line or several', () => {
  for (const kind of [null, 'idea', 'question', 'assumption', 'open_decision'] as const) {
    for (const text of ['خرید از دو تأمین‌کننده', 'خط اول\nخط دوم\n\nخط چهارم', 'چرا مشتری برگشت؟']) {
      const c = composeThought(text, kind);
      assert.equal(writtenAsThought(c), true, `${kind}: ${c}`);
      assert.deepEqual(ownNotes([row(c, true)], stored('n', c)), []);
      assert.deepEqual(ownNotes([row(c)], stored('n', c)), [], 'also a row from before the field');
    }
  }
  const batch = composeThoughtBatch([{ text: 'یک', kind: null, nodeId: 'a' }, { text: 'دو', kind: 'idea', nodeId: 'a' }] as never);
  for (const n of batch) assert.equal(writtenAsThought(n.content), true);
});

test('what she wrote as a note stays a note, whatever is marked in it later', () => {
  for (const c of ['جلسه با علی، ۳ آبان', 'چرا مشتری برگشت؟', 'یک خط\n- [ایده] تخفیف پلکانی', '[ایده] الف\n- یک نکته']) assert.equal(writtenAsThought(c), false, c);
  const marked = '[ایده] جلسه با علی';
  assert.equal(ownNotes([row(marked, false)], stored('n', marked)).length, 1);
});

test('the options of an open decision belong to it, also when it was called one after it was written', () => {
  const c = '[تصمیم باز] کدام تأمین‌کننده؟\n- الف\n- ب';
  assert.equal(keepsThoughtsOnly(row(c, true), stored('n', c)), true);
  const later = '[فکر] کدام تأمین‌کننده\n- الف';
  assert.equal(keepsThoughtsOnly(row(later, true), stored('n', later)), false);
  assert.equal(keepsThoughtsOnly(row(later, true), stored('n', later).map((t) => ({ ...t, kind: 'open_decision' as const }))), true);
});

test('a kept id names the form the record has now', () => {
  assert.equal(livingKind('n1', [{ id: 'n1', content: '[فکر] الف', asThought: true }], [{ id: 'n1', status: 'open', kind: null, sourceNoteId: 'n1' }]), 'thought');
  assert.equal(livingKind('n1', [{ id: 'n1', content: 'الف', asThought: false }], [{ id: 'n1', status: 'resolved', kind: null, sourceNoteId: 'n1' }]), 'note');
});

test('nothing is hidden that is not shown elsewhere: no stored thought, or one that let go of its line → the row is listed', () => {
  const c = '[ایده] الف\n[ایده] ب';
  assert.equal(keepsThoughtsOnly(row(c, true), []), false);
  assert.equal(keepsThoughtsOnly(row(c, true), stored('n', c).slice(1)), false);
  assert.equal(keepsThoughtsOnly(row(c, true), stored('n', c).map((t) => ({ ...t, sourceState: 'line_deleted' as const }))), false);
  assert.equal(keepsThoughtsOnly(row(`${c}\nمتن خودم`, true), stored('n', c)), false, 'words of hers beside them');
  assert.equal(keepsThoughtsOnly(row(c, undefined, `${PENDING_NOTE}1`), []), true, 'on its way to the server: no flash as a note');
});

test('thoughts kept together do not go to «مبنا» as one while a question among them is open; a note with words of its own may (§۱۷۲)', () => {
  const two = '[ایده] بستهٔ نمونه بگذاریم\n[سؤال] چند گرم باشد؟';
  const open = stored('n', two);
  assert.equal(holdsQuestion(row(two), open), true);
  assert.equal(holdsQuestion(row(two), open.map((t) => ({ ...t, status: 'resolved' }))), false);
  assert.equal(holdsQuestion(row(two, false), open), false, 'she wrote it as a note');
  assert.equal(holdsQuestion(row('[ایده] الف\n[ایده] ب'), stored('n', '[ایده] الف\n[ایده] ب')), false);
});

test('§۱۴۶ a note of one line is that line: one «⋯»; a second line, or a line that is a thought already, gives the lines their own', () => {
  assert.equal(onlyLine('شمارهٔ دفتر ۱۲ است', false), 'شمارهٔ دفتر ۱۲ است');
  assert.equal(onlyLine('\nفقط همین\n\n', false), 'فقط همین', 'empty lines are not lines');
  assert.equal(onlyLine('یک\nدو', false), null);
  assert.equal(onlyLine('[ایده] یک فکر', true), null, 'its mark is taken off from the line');
  assert.equal(onlyLine('  ', false), null);
});

test('§۱۷۴ a note is known by its first line and what follows, without its marks and on one line', () => {
  assert.deepEqual(firstWords('\n## جلسهٔ هفتگی\n- سفارش‌ها **دیر** رسید.\n[ایده] بستهٔ کوچک\nپیک'), { first: 'جلسهٔ هفتگی', rest: 'سفارش‌ها دیر رسید. بستهٔ کوچک؛ پیک' });
  assert.deepEqual(firstWords('یک خط'), { first: 'یک خط', rest: '' });
  assert.deepEqual(firstWords(''), { first: '', rest: '' });
});
