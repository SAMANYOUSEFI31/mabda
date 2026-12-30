import test from 'node:test';
import assert from 'node:assert/strict';
import { arrange, canBeSeveral, cutAgain, cutText, firstCut, isEmptyDraft, leftRows, lostOnTheWay, mergeRows, NEW_SECTION, piecesOf, rowKindOf, settleRow, tooOldToAsk, wordsMoved, wordsOf } from './addDraft.ts';
import type { AddDraft } from './addDraft.ts';
import { ACT_LIFE_MS } from './requestOutcome.ts';

const MINUTES = 'قیمت دورهٔ پایه دویست هزار تومان می‌ماند.\n\nتا بهمن کانال تلگرام نداریم.\n\nکی پیگیر تمدیدهاست؟';
const ids = () => { let n = 0; return () => `row_${String(++n).padStart(8, '0')}`; };
const draft = (text: string, over: Partial<AddDraft> = {}): AddDraft => ({ id: 'draft_1', kind: 'thought', text, nodeId: 'n1', at: '2026-01-01T00:00:00.000Z', ...over });

test('one sentence is never offered the cut; several lines, or a long text, are', () => {
  assert.equal(canBeSeveral('یک جمله.'), false);
  assert.equal(canBeSeveral('یک\n\n'), false);
  assert.equal(canBeSeveral(MINUTES), true);
  assert.equal(canBeSeveral('ک'.repeat(900)), true);
});

test('the first cut follows the shape of the text itself, and says nothing about its meaning', () => {
  assert.equal(firstCut(MINUTES), 'paragraph');
  assert.equal(firstCut('الف\nب'), 'line');
  assert.equal(firstCut('## یک\n\nمتن اول\n\n## دو\n\nمتن دوم'), 'shape');
});

test('no word is lost by a cut, in its own order; a heading goes with what it names, a table and code are never cut', () => {
  const text = '# جلسه\n\nبند اول\nخط دوم\n\n| الف | ب |\n| --- | --- |\n| ۱ | ۲ |\n\n```\nx\n\ny\n```';
  for (const mode of ['paragraph', 'line'] as const) {
    const all = piecesOf(text, mode).join('\n').replace(/\s+/g, '');
    assert.equal(all, text.replace(/\s+/g, ''), mode);
  }
  assert.deepEqual(piecesOf(text, 'paragraph').length, 3);
  assert.ok(piecesOf(text, 'line').some((p) => p.includes('| ۱ | ۲ |') && p.includes('---')));
});

test('the rows are of the kind she is adding; only a label she typed, or «؟», says another', () => {
  assert.deepEqual(cutText(MINUTES, 'paragraph', 'thought').map((b) => b.kind), ['thought', 'thought', 'question']);
  assert.deepEqual(cutText(MINUTES, 'paragraph', 'note').map((b) => b.kind), ['note', 'note', 'note']);
  assert.deepEqual(cutText('تصمیم: آفر می‌ماند\nفرض: مشتری برمی‌گردد', 'line', 'note').map((b) => [b.kind, b.markdown]), [['decision', 'آفر می‌ماند'], ['assumption', 'مشتری برمی‌گردد']]);
  assert.equal(rowKindOf({ kind: 'output', answer: true }), 'thought');
  assert.equal(rowKindOf({ kind: 'output', answer: true, kindPicked: true }), 'asset');
  assert.equal(rowKindOf({ kind: 'truth', truthType: 'Decision' }), 'decision');
});

test('§۱۸۷ a stored row leaves the words, so cutting again has nothing of it to cut', () => {
  const id = ids();
  let d = cutAgain(draft(MINUTES), 'paragraph', id);
  const [a, b, c] = d.review!.rows;
  d = settleRow(d, a.id, { done: 'یادداشت شد', outcome: 'note' });
  d = settleRow(d, b.id, { why: 'نشد' });
  assert.ok(!d.text.includes('دویست هزار') && d.text.includes('تلگرام') && d.text.includes('تمدیدها'));
  assert.equal(wordsMoved(d), false, 'storing is not her editing the text');
  assert.deepEqual(leftRows(d).map((r) => r.id), [b.id, c.id]);
  assert.equal(d.review!.rows[1].id, b.id, 'a refused row is sent again under its own key');
  const again = cutAgain(d, 'line', id);
  assert.equal(again.review!.rows.filter((r) => r.markdown.includes('دویست هزار')).length, 1);
  assert.equal(again.review!.rows[0].done, 'یادداشت شد');
  assert.equal(settleRow(again, a.id, { why: 'x' }), again, 'stored is for good');
});

test('§۱۸۷ a lost answer: the row is locked, its words are out of the box, and only a refusal brings them back', () => {
  const id = ids();
  let d = cutAgain(draft(MINUTES), 'paragraph', id);
  const [a, b] = d.review!.rows;
  d = settleRow(d, a.id, { unknownSince: 5 });
  assert.ok(!d.text.includes('دویست هزار'));
  assert.ok(cutAgain(d, 'line', id).review!.rows.some((r) => r.id === a.id && r.unknownSince === 5), 'a new cut leaves it alone');
  assert.deepEqual(mergeRows(d.review!.rows, b.id, a.id), d.review!.rows, 'nothing is joined to it');
  assert.equal(settleRow(d, a.id, { unknownSince: 9 }).review!.rows[0].unknownSince, 5, 'its age counts from the first time');
  assert.ok(settleRow(d, a.id, { why: 'نشد' }).text.includes('دویست هزار'));
  assert.equal(tooOldToAsk({ ...a, unknownSince: 0 }, ACT_LIFE_MS), true);
  assert.equal(tooOldToAsk({ ...a, unknownSince: 1 }, ACT_LIFE_MS), false);
});

test('§۱۸۷ a page that died while a row was on its way comes back with that row in doubt, not open', () => {
  const d = cutAgain(draft(MINUTES), 'paragraph', ids()), a = d.review!.rows[0].id;
  const sent: AddDraft = { ...d, review: { ...d.review!, rows: d.review!.rows.map((r) => (r.id === a ? { ...r, unknownSince: 7, sending: true } : r)) } };
  const back = lostOnTheWay(sent);
  assert.equal(back.review!.rows[0].unknownSince, 7);
  assert.equal(back.review!.rows[0].sending, undefined);
  assert.ok(!back.text.includes('دویست هزار'));
  // refused while the page is there: her text is as it was, letter by letter
  assert.equal(settleRow(sent, a, { why: 'نشد' }).text, MINUTES);
});

test('words she wrote after the cut are hers: a stored row takes out only its own whole lines', () => {
  let d = cutAgain(draft(MINUTES), 'paragraph', ids());
  d = { ...d, text: `${MINUTES}\n\nبند تازه` };
  assert.equal(wordsMoved(d), true);
  d = settleRow(d, d.review!.rows[0].id, { done: 'x', outcome: 'note' });
  assert.ok(d.text.endsWith('بند تازه') && !d.text.includes('دویست هزار') && d.text.includes('تلگرام'));
  // the same words inside another sentence are not cut out of it
  let e = cutAgain(draft('الف\nب'), 'line', ids());
  e = settleRow({ ...e, text: 'این الف و آن ب' }, e.review!.rows[0].id, { done: 'x', outcome: 'note' });
  assert.equal(e.text, 'این الف و آن ب');
});

test('joining keeps the order and every word, in the kind and place she said', () => {
  const d = cutAgain(draft(MINUTES), 'paragraph', ids()), [a, b] = d.review!.rows;
  const rows = mergeRows(d.review!.rows, b.id, a.id, { kind: 'note', choice: { kind: 'note', action: 'new', nodeId: 'n2' } });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].id, a.id);
  assert.ok(rows[0].markdown.indexOf('دویست هزار') < rows[0].markdown.indexOf('تلگرام'));
  assert.deepEqual([rows[0].kind, rows[0].choice?.nodeId], ['note', 'n2']);
  // the later one as the one she joins to: still the order of the text
  const up = mergeRows(d.review!.rows, a.id, b.id);
  assert.equal(up[0].id, b.id);
  assert.ok(up[0].markdown.startsWith(a.markdown));
});

test('a draft is empty only with no words and no row left; arranging is remembered', () => {
  const d = cutAgain(draft(MINUTES), 'paragraph', ids());
  assert.equal(isEmptyDraft({ ...d, text: '' }), false);
  assert.equal(isEmptyDraft(draft(' ')), true);
  assert.equal(d.review!.touched, undefined);
  assert.equal(arrange(d, (r) => r).review!.touched, true);
  assert.equal(wordsOf(d.review!.rows[0]), 'قیمت دورهٔ پایه دویست هزار تومان می‌ماند.');
  assert.equal(NEW_SECTION.length > 0, true);
});
