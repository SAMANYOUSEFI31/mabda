import test from 'node:test';
import assert from 'node:assert/strict';
import { isBlockActionable, isImportComplete, mergeBlockInto, mergeImportBlocks, normalizeParsedBlocks, rawImportTitle } from './importFlow';
import type { ParsedBlock } from './answerParser';
import type { BlockMapping } from './answerMapping';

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
