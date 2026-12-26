import test from 'node:test';
import assert from 'node:assert/strict';
import { cutAt, cutBy, openingBlocks, outputLands, splitLines, isBlockActionable, isImportComplete, mergeBlockInto, mergeImportBlocks, normalizeParsedBlocks, noteText, rawImportTitle, wholeAsNote } from './importFlow';
import type { ParsedBlock } from './answerParser';
import type { BlockMapping } from './answerMapping';
import { mapAnswer } from './answerMapping';

const blk = (over: Partial<ParsedBlock> = {}): ParsedBlock => ({
  id: 'b1', kind: 'fact', title: 'عنوان', markdown: 'متن نمونه', method: 'headings', ...over,
});
const mapOf = (blockId: string, over: Partial<BlockMapping> = {}): BlockMapping => ({
  blockId, action: 'new', nodeId: 'n1', basis: 'explicit', reason: '', body: 'متن', ...over,
});
const OPTS = { hasSaveThought: true, hasUpdateDraft: true };

test('rawImportTitle reads the first real line without markers or markdown prefixes', () => {
  assert.equal(rawImportTitle('<!-- mabda-pack:pk_1 -->\n## **قیمت پایه**\n۱۰ میلیون'), 'قیمت پایه');
  assert.equal(rawImportTitle('   '), 'متن چسبانده‌شده');
});

test('normalizeParsedBlocks: an untyped paragraph is a thought with no kind, never a guessed «ایده» (§۸۴)', () => {
  const [a, b] = normalizeParsedBlocks([blk({ id: 'p0', kind: 'paragraph' }), blk({ id: 'b1', kind: 'decision' })]);
  assert.equal(a.kind, 'thought');
  assert.ok(!a.kindGuessed);
  assert.equal(b.kind, 'decision');
});

test('mergeImportBlocks preserves a shared kind (e.g. asset or fact) instead of forcing a kind', () => {
  const assets = mergeImportBlocks([blk({ id: 'a1', kind: 'asset', title: 'خروجی اول' }), blk({ id: 'a2', kind: 'asset' })], 'بخش یک\n\nبخش دو', 'headings');
  assert.equal(assets.kind, 'asset');
  assert.equal(assets.title, 'خروجی اول');

  const mixed = mergeImportBlocks([blk({ id: 'f1', kind: 'fact' }), blk({ id: 'q1', kind: 'question' })], '<!-- mabda-pack:p1 -->\nمتن کامل', 'structure');
  assert.equal(mixed.kind, 'thought'); // mixed kinds: a thought with no kind, not a claim
  assert.equal(mixed.kindGuessed, true);
  assert.equal(mixed.markdown, 'متن کامل');
});

test('isBlockActionable includes assets and isImportComplete settles once actionable blocks are done', () => {
  const asset = blk({ id: 'a', kind: 'asset' });
  const fact = blk({ id: 'f', kind: 'fact' });
  const dup = blk({ id: 'd', kind: 'fact' });
  const maps = new Map<string, BlockMapping>([['f', mapOf('f')], ['d', mapOf('d', { action: 'duplicate', targetId: 'x' })]]);
  const choices = { f: { action: 'new' as const }, d: { action: 'duplicate' as const } };

  assert.equal(isBlockActionable(asset, undefined, undefined, OPTS), true);
  assert.equal(isBlockActionable(fact, maps.get('f'), choices.f, OPTS), true);
  assert.equal(isBlockActionable(dup, maps.get('d'), choices.d, OPTS), false);
  assert.equal(isImportComplete([asset, fact, dup], maps, choices, OPTS), false);

  const doneBlocks = [{ ...asset, done: 'ذخیره شد' }, { ...fact, done: 'رفت' }, dup];
  assert.equal(isImportComplete(doneBlocks, maps, choices, OPTS), true);

  const awaitingPick = { f: { action: 'update' as const, pick: true } };
  assert.equal(isImportComplete([fact], maps, awaitingPick, OPTS), false);
});

test('mergeBlockInto merges any undone block into any other undone block and preserves distinct titles', () => {
  const list: Array<ParsedBlock & { done?: string }> = [
    blk({ id: 'b1', title: 'بخش اول', markdown: 'متن اول' }),
    { ...blk({ id: 'b2', title: 'ثبت‌شده', markdown: 'تمام' }), done: 'رفت' },
    blk({ id: 'b3', title: 'بخش سوم', markdown: 'متن سوم' }),
    blk({ id: 'b4', title: 'جدول هزینه‌ها', markdown: '| الف | ب |\n| --- | --- |\n| ۱ | ۲ |' }),
  ];
  const merged = mergeBlockInto(list, 'b4', 'b1');
  assert.equal(merged.length, 3);
  assert.equal(merged[0].id, 'b1');
  assert.match(merged[0].markdown, /متن اول\n\n### جدول هزینه‌ها\n\n\| الف \| ب \|/);
  assert.equal(mergeBlockInto(list, 'b4', 'b2').length, 4, 'cannot merge into an already-saved block');
});

test('the answer to her own request opens as ONE output, whole and in its order; its parts stay one press away (§۹۸)', () => {
  const text = '<!-- mabda-pack:pk_1 -->\nتمدید کن.\n\nچرا؟ بازار ناپایدار است.';
  const parsed = [blk({ id: 'a', kind: 'paragraph', title: 'تمدید کن.', markdown: 'تمدید کن.', method: 'structure' }), blk({ id: 'b', kind: 'question', title: 'چرا؟', markdown: 'چرا؟ بازار ناپایدار است.', method: 'structure' })];
  const o = { method: 'structure', bound: true, fromThoughts: false, text };
  const r = openingBlocks(parsed, o);
  assert.deepEqual(r.blocks.map((b) => [b.kind, b.markdown]), [['asset', 'تمدید کن.\n\nچرا؟ بازار ناپایدار است.']]);
  assert.deepEqual(r.parts?.map((b) => b.kind), ['thought', 'question']);
  // no request behind it, a request made from thoughts, or an answer in Mabda's own headings: as it was cut
  for (const over of [{ bound: false }, { fromThoughts: true }, { method: 'headings' }]) {
    const same = openingBlocks(parsed, { ...o, ...over });
    assert.deepEqual([same.blocks.map((b) => b.kind), same.parts], [['thought', 'question'], null], JSON.stringify(over));
  }
});

test('the review claims only what happened: a cut that was made, a tie to items that exist (§۹۸)', () => {
  assert.equal(cutBy('structure', { whole: true, count: 1 }), null);
  assert.equal(cutBy('structure', { whole: false, count: 1 }), null);
  assert.deepEqual([cutBy('structure', { whole: false, count: 3 }), cutBy('headings', { whole: false, count: 1 }), cutBy('raw', { whole: false, count: 1 })], ['structure', 'headings', 'raw']);
  assert.match(outputLands(2), /وصل می‌ماند/);
  assert.doesNotMatch(outputLands(0), /وصل|بسته/);
});

test('splitting by hand loses no word: each line, or at the cursor; never an output, never an empty piece', () => {
  const two = blk({ kind: 'thought', title: 'اجاره ۱۸ میلیون است', markdown: 'اجاره ۱۸ میلیون است\n\nقرارداد تا مهر است' });
  assert.deepEqual(splitLines(two)?.map((b) => [b.kind, b.title, b.markdown]), [['thought', 'اجاره ۱۸ میلیون است', 'اجاره ۱۸ میلیون است'], ['thought', 'قرارداد تا مهر است', 'قرارداد تا مهر است']]);
  assert.equal(new Set(splitLines(two)?.map((b) => b.id)).size, 2);
  assert.equal(splitLines(blk({ markdown: 'یک خط' })), null);
  assert.equal(splitLines({ ...two, kind: 'asset' }), null);
  assert.deepEqual(cutAt(blk({ title: 'یک', markdown: 'یک. دو.' }), 3)?.map((b) => [b.title, b.markdown]), [['یک', 'یک.'], ['دو.', 'دو.']]);
  assert.deepEqual([cutAt(two, 0), cutAt(two, two.markdown.length)], [null, null]);
});

test('a note of an import (§۱۱۰): the whole text at any length, never called a duplicate, and saved only when a note can be', () => {
  const text = 'سلام علی\n\n  - قیمت تا پایان ماه ثابت است\nبعدی کی می‌آید؟';
  const n = wholeAsNote(text);
  assert.deepEqual([n.kind, n.markdown, n.title], ['note', text, 'سلام علی']);
  assert.equal(noteText(n), text);
  assert.equal(noteText({ title: 'حمل', markdown: 'با پیک' }), 'حمل\n\nبا پیک');
  const thoughts = [{ id: 't', text, status: 'open', nodeId: 'a', kind: null }] as never;
  const m = mapAnswer([n], { objects: [], nodes: [], pack: null, thoughts, fromThoughts: ['t'] }).get(n.id)!;
  assert.deepEqual([m.action, m.parentIds, m.thoughtId], ['new', undefined, undefined]);
  assert.equal(isBlockActionable(n, m, { action: 'new' }, { ...OPTS, hasSaveNote: true }), true);
  assert.equal(isBlockActionable(n, m, { action: 'new' }, OPTS), false);
});
