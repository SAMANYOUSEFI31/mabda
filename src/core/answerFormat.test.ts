import test from 'node:test';
import assert from 'node:assert/strict';
import { SPLIT_RULE, THOUGHTS_MARKER, sectionPaths, sessionSummaryPrompt, thoughtsOfMarker } from './answerFormat.ts';
import { parseByHeadings } from './answerParser.ts';
import { RESPONSE_FORMAT } from './contextPack.ts';
import { AI_RESPONSE_FORMAT } from './aiRequest.ts';
import { mapBlock } from './answerMapping.ts';
import type { TreeNode } from '../types';

const nodes = [{ id: 'biz', label: 'کسب‌وکار', order: 0 }, { id: 'offer', label: 'آفر', parentId: 'biz', order: 1 }, { id: 'brand', label: 'برند', parentId: 'biz', order: 0 }, { id: 'price', label: 'قیمت', parentId: 'offer' }, { id: 'life', label: 'زندگی', order: 1 }] as unknown as TreeNode[];
const fenced = (t: string) => t.match(/```\n([\s\S]*?)\n```/)![1];

test('مسیر بخش‌ها به ترتیب درخت و فقط نام‌ها', () => {
  assert.deepEqual(sectionPaths(nodes).paths, ['کسب‌وکار', 'کسب‌وکار / برند', 'کسب‌وکار / آفر', 'کسب‌وکار / آفر / قیمت', 'زندگی']);
  const big = sectionPaths(nodes, 3);
  assert.ok(big.cut);
  assert.ok(big.paths.every((p) => p.split(' / ').length <= 2), 'a big tree: the first two levels');
});

test('دستور جمع‌بندی: نقشهٔ بخش‌ها، قاعدهٔ جدا کردن قطعی از باز، و قالبی که مبدأ می‌خواند', () => {
  const p = sessionSummaryPrompt(nodes);
  assert.ok(p.includes('- کسب‌وکار / آفر / قیمت'));
  assert.ok(p.includes(SPLIT_RULE));
  assert.ok(p.includes('Section:'));
  const kinds = parseByHeadings(fenced(p))!.map((b) => b.kind);
  assert.deepEqual(kinds, ['decision', 'fact', 'observation', 'constraint', 'principle', 'assumption', 'open_decision', 'idea', 'question', 'asset']);
  assert.equal(p, sessionSummaryPrompt(nodes), 'deterministic');
  assert.ok(sessionSummaryPrompt([]).includes('هنوز بخشی نساخته‌ام'));
});

test('دستور بیرون کشیدن از فایل: همان نقشه و همان قالب، فقط دربارهٔ فایل، نه گفتگو', () => {
  const p = sessionSummaryPrompt(nodes, 'file');
  assert.ok(p.includes('فایلی را که همراه این پیام فرستادم'));
  assert.ok(!p.includes('گفتگو'), 'nothing about a chat that was never had');
  assert.ok(p.includes('- کسب‌وکار / آفر / قیمت') && p.includes(SPLIT_RULE) && p.includes('Section:'));
  const kinds = parseByHeadings(fenced(p))!.map((b) => b.kind);
  assert.deepEqual(kinds, ['decision', 'fact', 'observation', 'constraint', 'principle', 'assumption', 'open_decision', 'idea', 'question', 'asset']);
});

test('یک قالب برای سه دستور: درخواست، بسته و جمع‌بندی همان سرتیترها را دارند', () => {
  const set = (t: string) => new Set(parseByHeadings(fenced(t))!.map((b) => b.kind));
  assert.deepEqual(set(RESPONSE_FORMAT), set(AI_RESPONSE_FORMAT));
  assert.deepEqual(set(RESPONSE_FORMAT), set(sessionSummaryPrompt(nodes)));
});

test('پاسخ جمع‌بندی با مسیر بخش برمی‌گردد و به همان بخش می‌نشیند', () => {
  const answer = '## Assumption: مشتری سالانه می‌خرد\nSection: کسب‌وکار / آفر / قیمت\nهنوز آزموده نشده\n\n## Idea: بستهٔ هدیه\nSection: کسب‌وکار / آفر / هدیه\nبرای عید';
  const [a, b] = parseByHeadings(answer)!;
  assert.equal(mapBlock(a, { objects: [], nodes }).nodeId, 'price');
  const fresh = mapBlock(b, { objects: [], nodes });
  assert.deepEqual([fresh.action, fresh.newSection], ['new', { label: 'هدیه', parentId: 'offer' }]);
});

test('نشانهٔ فکرها خوانده می‌شود و از متن پاسخ کنار می‌رود', () => {
  const md = `${THOUGHTS_MARKER(['thought_a', 'thought_b'])}\n## Idea: x\nمتن`;
  assert.deepEqual(thoughtsOfMarker(md), ['thought_a', 'thought_b']);
  assert.deepEqual(thoughtsOfMarker('هیچ'), []);
  assert.deepEqual(parseByHeadings(md)!.map((b) => b.kind), ['idea'], 'the marker is not a paragraph');
});
