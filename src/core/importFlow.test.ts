import test from 'node:test';
import assert from 'node:assert/strict';
import { cutAt, isBlockActionable, noteText, outputLands, rawImportTitle, splitLines } from './importFlow';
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

test('isBlockActionable: an output and a new item are saved by the button, a duplicate is not', () => {
  const asset = blk({ id: 'a', kind: 'asset' });
  const fact = blk({ id: 'f', kind: 'fact' });
  const dup = blk({ id: 'd', kind: 'fact' });
  const maps = new Map<string, BlockMapping>([['f', mapOf('f')], ['d', mapOf('d', { action: 'duplicate', targetId: 'x' })]]);
  const choices = { f: { action: 'new' as const }, d: { action: 'duplicate' as const } };

  assert.equal(isBlockActionable(asset, undefined, undefined, OPTS), true);
  assert.equal(isBlockActionable(fact, maps.get('f'), choices.f, OPTS), true);
  assert.equal(isBlockActionable(dup, maps.get('d'), choices.d, OPTS), false);
});

test('the review claims only what happened: a tie to items that exist (§۹۸)', () => {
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
  const n = blk({ kind: 'note', title: 'سلام علی', markdown: text });
  assert.equal(noteText(n), text);
  assert.equal(noteText({ title: 'حمل', markdown: 'با پیک' }), 'حمل\n\nبا پیک');
  const thoughts = [{ id: 't', text, status: 'open', nodeId: 'a', kind: null }] as never;
  const m = mapAnswer([n], { objects: [], nodes: [], pack: null, thoughts, fromThoughts: ['t'] }).get(n.id)!;
  assert.deepEqual([m.action, m.parentIds, m.thoughtId], ['new', undefined, undefined]);
  assert.equal(isBlockActionable(n, m, { action: 'new' }, { ...OPTS, hasSaveNote: true }), true);
  assert.equal(isBlockActionable(n, m, { action: 'new' }, OPTS), false);
});
