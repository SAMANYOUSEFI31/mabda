import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAiRequest } from './aiRequest';
import { extractMeta, extractRejected, nodeByPath } from './answerMapping';
import { parseByHeadings } from './answerParser';
import { PACK_MARKER_RE, RESPONSE_FORMAT } from './contextPack';
import { sessionSummaryPrompt } from './answerFormat';
import type { ContextObject, TreeNode } from '../types';

/** decisions §۹۳: the template a person reads is in her language, and an answer written by it comes back whole */
const nodes: TreeNode[] = [{ id: 'biz', label: 'کسب‌وکار', description: '', order: 0 }, { id: 'price', label: 'قیمت', parentId: 'biz', description: '', order: 0 }];
const fact: ContextObject = { id: 'f_1', workspaceId: 'w', type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'قیمت', content: 'ماهی ۵۰ هزار تومان', nodeId: 'price', version: 3, createdAt: '', updatedAt: '' };
const request = buildAiRequest({ kind: 'decision', request: 'قیمت تازه؟', workspaceName: 'نمونه', nodes, objects: [fact], packId: 'rq_1', now: new Date('2026-06-01') }).markdown;
const template = (text: string) => text.slice(text.lastIndexOf('```\n', text.lastIndexOf('```') - 1) + 4, text.lastIndexOf('```'));

test('every heading of every template reads back as its own kind, once', () => {
  for (const [name, text] of [['request', request], ['pack', RESPONSE_FORMAT], ['summary', sessionSummaryPrompt(nodes)]] as const) {
    const kinds = parseByHeadings(template(text))!.map((b) => b.kind).sort();
    assert.deepEqual(kinds, ['asset', 'assumption', 'constraint', 'decision', 'fact', 'idea', 'observation', 'open_decision', 'principle', 'question'], name);
    assert.doesNotMatch(template(text), /^## [A-Za-z]/m, `${name}: no English heading for a Persian reader`);
  }
});

test('an answer written by the template keeps its link to the request, the item it updates, its section and the rejected options', () => {
  const answer = `${request.split('\n')[0]}\n## خروجی: پیشنهاد قیمت\nمتن\n### اصل: سادگی\nادامهٔ خروجی\n\n## تصمیم: قیمت ماهانه ۶۰ هزار تومان\nمرجع: f_1@v3\nبخش: کسب‌وکار / قیمت\nاز مهر.\nردشده: ۸۰ هزار — گران است\n\n## سؤال: مشتری قدیمی چه؟\nنمی‌دانم`;
  assert.equal(answer.match(PACK_MARKER_RE)?.[1], 'rq_1');
  const blocks = parseByHeadings(answer)!;
  assert.deepEqual(blocks.map((b) => b.kind), ['asset', 'decision', 'question']);
  assert.match(blocks[0].markdown, /### اصل: سادگی\nادامهٔ خروجی/, 'a heading inside the output stays in the output');
  const meta = extractMeta(blocks[1].markdown);
  assert.equal(meta.ref, 'f_1@v3');
  assert.equal(nodeByPath(nodes, meta.place!)?.id, 'price');
  assert.deepEqual(extractRejected(meta.body), { body: 'از مهر.', rejected: [{ title: '۸۰ هزار', reason: 'گران است' }] });
});

test('an answer to a request copied before this still comes back (English headings and marks)', () => {
  const b = parseByHeadings('## Decision: قیمت\nRef: f_1@v3\nSection: قیمت\nمتن\n## Open decision: ب\nx\n## Asset: ج\ny')!;
  assert.deepEqual(b.map((x) => x.kind), ['decision', 'open_decision', 'asset']);
  assert.equal(extractMeta(b[0].markdown).ref, 'f_1@v3');
});
