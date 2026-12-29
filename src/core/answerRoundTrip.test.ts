import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAiRequest } from './aiRequest';
import { extractMeta, extractRejected, mapAnswer, nodeByPath } from './answerMapping';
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

test('an answer to a request copied while it still said «source=» is read the same (§۱۶۴)', () => {
  // the lines as that request carried them, and a tool that repeats the document's own line in its answer
  const old = '<document id="f_1@v3" type="Fact" node="کسب‌وکار ‹ قیمت" source="پیشنهاد ابزار (تأییدشده)">';
  const answer = (line: string) => `<!-- mabda-pack:rq_1 -->\n\n## واقعیت: قیمت\nمرجع: f_1@v3\nبخش: کسب‌وکار / قیمت\nماهی ۶۰ هزار تومان\n\n## تصمیم: از مهر\nقیمت تازه از مهر است.\n\n## سؤال: مالیات با قیمت است؟\n\n## نقل‌قول‌ها\n${line}\nماهی ۵۰ هزار تومان\n</document>\n`;
  const read = (text: string) => {
    const blocks = parseByHeadings(text)!;
    const m = mapAnswer(blocks, { objects: [fact], nodes });
    return blocks.map((b) => ({ kind: b.kind, title: b.title, action: m.get(b.id)?.action, target: m.get(b.id)?.targetId, node: m.get(b.id)?.nodeId }));
  };
  assert.equal(answer(old).match(PACK_MARKER_RE)?.[1], 'rq_1');
  assert.doesNotMatch(request, /source=/, 'a request copied today no longer says it');
  const got = read(answer(old));
  assert.deepEqual(got, read(answer(old.replace(/ source="[^"]*"/, ''))));
  assert.deepEqual(got.slice(0, 3).map((x) => [x.kind, x.action]), [['fact', 'update'], ['decision', 'new'], ['question', 'new']]);
  assert.equal(got[0].target, 'f_1');
});
