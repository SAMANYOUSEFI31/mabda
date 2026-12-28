import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import JSZip from 'jszip';
import { migrate } from '../db/migrations.ts';
import { Repo } from '../db/repo.ts';
import { FileService, periodOf } from './service.ts';
import type { Extractor } from './service.ts';
import { extractText, FileExtractError } from './extract.ts';
import type { ExtractResult } from '../ai/service.ts';
import { estimateTokens } from '../../src/core/tokens.ts';
import { LIMITS } from '../../src/core/limits.ts';
import { openDatabase } from '../db/database.ts';

const U = 'local';
const S = { userId: U, workspaceId: 'w1' };
const mk = () => {
  const db = openDatabase(':memory:');
  const repo = new Repo(db);
  repo.saveWorkspace(U, { id: 'w1', name: 'w', slug: 'w', description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' });
  return repo;
};
const usage = () => ({ stages: [{ stage: 'extract' as const, tier: 'cheap' as const, provider: 'gemini', modelId: 'm', effort: 'low' as const, inputTokens: 1000, cachedTokens: 0, outputTokens: 100, thinkingTokens: 0, costUsd: 0.001, durationMs: 5 }], totals: { inputTokens: 1000, cachedTokens: 0, outputTokens: 100, thinkingTokens: 0, costUsd: 0.001 } });
const ok: Extractor = async (): Promise<ExtractResult> => ({ summary: 'خلاصهٔ فایل', objects: [{ type: 'Fact', title: 'مخاطب', content: 'فریلنسرها', nodeId: 'brand' }], usage: usage(), truncated: false });
const NOW = new Date('2026-10-15T10:00:00Z');
const txt = (words: number, word = 'کلمه') => Buffer.from(`${word} `.repeat(words), 'utf8');

test('extraction: txt / md / docx / pdf; unsupported, empty and oversize are rejected with Persian messages', async () => {
  assert.equal(await extractText(Buffer.from('﻿سلام دنیا\r\n\r\nبند دوم'), 'a.txt'), 'سلام دنیا\n\nبند دوم');
  assert.match(await extractText(Buffer.from('# تیتر\nمتن'), 'a.md'), /تیتر/);

  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>قیمت بسته حرفه‌ای</w:t></w:r></w:p></w:body></w:document>');
  zip.file('word/_rels/document.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/big.png"/></Relationships>');
  zip.file('word/media/big.png', Buffer.alloc(2 * 1024 * 1024, 7));
  assert.match(await extractText(await zip.generateAsync({ type: 'nodebuffer' }), 'a.docx'), /قیمت بسته/);

  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 44>>stream\nBT /F1 18 Tf 20 100 Td (Hello Mabda) Tj ET\nendstream\nendobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R/Size 6>>\n%%EOF');
  assert.match(await extractText(pdf, 'a.pdf'), /Hello Mabda/);

  await assert.rejects(extractText(Buffer.from('x'), 'a.exe'), FileExtractError);
  await assert.rejects(extractText(Buffer.from('   \n '), 'a.txt'), /متنی/);
  await assert.rejects(extractText(Buffer.from('not a pdf'), 'a.pdf'), FileExtractError);
});

test('upload computes tokens + the quota preview; processing makes chunks, summary, Proposed «Imported» objects and counts the quota', async () => {
  const repo = mk();
  const svc = new FileService(repo, ok, () => NOW);
  const { file, charge } = await svc.upload(S, { name: 'brief.txt', mime: 'text/plain', buffer: txt(20000), nodeId: 'brand' });
  assert.equal(file.status, 'uploaded');
  assert.equal(file.tokens, estimateTokens(txt(20000).toString('utf8').trim()));
  assert.equal(charge.withinQuota, true);
  assert.equal(svc.quota(S).used, 0);

  const r = await svc.process(S, file.id, 'user-12345678');
  assert.equal(r.file.status, 'ready');
  assert.ok(r.file.chunkCount > 1);
  assert.equal(r.file.summary, 'خلاصهٔ فایل');
  assert.deepEqual(r.created.map((o) => [o.status, o.provenance, o.nodeId]), [['Proposed', 'Imported', 'brand']]);
  assert.equal(svc.quota(S).used, file.tokens);
  assert.equal(repo.listLedger(S)[0].mode, 'file_processing');
  assert.equal(repo.listLedger(S)[0].inputTokens, 1000, 'ledger carries the provider usage, not the estimate');
  await assert.rejects(svc.process(S, file.id, 'user-12345678'), /قبلاً پردازش/);
});

test('over the monthly quota: processing waits (no credits, no purchase); the quota resets next month', async () => {
  const repo = mk();
  let now = NOW;
  const svc = new FileService(repo, ok, () => now);
  repo.addFileUsage(S, periodOf(NOW), LIMITS.fileTokensPerMonth - 10_000);
  const big = await svc.upload(S, { name: 'big.txt', mime: 'text/plain', buffer: txt(33000, 'سلام') }); // ≈ 30k tokens: 10k inside, ~20k over
  assert.equal(big.charge.withinQuota, false);
  assert.equal(big.policy, 'blocked');
  assert.equal('credits' in big.charge, false);
  await assert.rejects(svc.process(S, big.file.id, 'user-12345678'), /سهمیهٔ ماهانهٔ پردازش فایل/);
  assert.equal(repo.getFile(S, big.file.id)!.status, 'uploaded', 'nothing was spent and the file can be processed next month');

  now = new Date('2026-11-02T10:00:00Z');
  assert.equal(svc.quota(S).used, 0, 'new month, new quota');
  assert.equal((await svc.process(S, big.file.id, 'user-12345678')).file.status, 'ready');
});

test('a failed extraction charges nothing, counts nothing and can be retried', async () => {
  const repo = mk();
  let fail = true;
  const svc = new FileService(repo, async (...a) => { if (fail) throw new Error('quota'); return ok(...a); }, () => NOW);
  const { file } = await svc.upload(S, { name: 'x.txt', mime: 'text/plain', buffer: txt(1000) });
  await assert.rejects(svc.process(S, file.id, 'user-12345678'), /quota/);
  assert.equal(repo.getFile(S, file.id)!.status, 'failed');
  assert.equal(svc.quota(S).used, 0);
  assert.equal(repo.listObjects(S).length, 0);
  fail = false;
  assert.equal((await svc.process(S, file.id, 'user-12345678')).file.status, 'ready');
});

test('retrieval: only relevant chunks of READY files, inside the budget', async () => {
  const repo = mk();
  const svc = new FileService(repo, ok, () => NOW);
  const para = (t: string) => `${t} `.repeat(300);
  const doc = [para('قیمت اشتراک ماهانه بسته حرفه‌ای تخفیف'), para('تاریخچه شرکت تیم مؤسس سال تأسیس'), para('مخاطب فریلنسر طراح مشاور')].join('\n\n');
  const a = await svc.upload(S, { name: 'pricing.txt', mime: 'text/plain', buffer: Buffer.from(doc) });
  const pending = await svc.upload(S, { name: 'pending.txt', mime: 'text/plain', buffer: Buffer.from(para('قیمت اشتراک')) });
  await svc.process(S, a.file.id, 'user-12345678');
  const ex = svc.excerpts(S, 'قیمت اشتراک');
  assert.ok(ex.length >= 1);
  assert.ok(ex.every((e) => e.fileId === a.file.id), 'the unprocessed file is never used');
  assert.ok(ex[0].text.includes('قیمت'));
  assert.ok(!ex.some((e) => e.text.includes('تاریخچه شرکت') && !e.text.includes('قیمت')), 'unrelated chunks stay out');
  assert.equal(svc.excerpts(S, 'xyzzy نامرتبط').length, 0);
  assert.equal(svc.excerpts(S, '').length, 0);
  const tight = svc.excerpts(S, 'قیمت اشتراک', 100);
  assert.deepEqual(tight, [], 'budget smaller than any chunk → nothing partial is injected');
  void pending;
});


test('the result of processing is not stored: the file says so and can be processed again, never «در حال پردازش» for good (§۱۳۵)', async () => {
  const repo = mk();
  const svc = new FileService(repo, ok, () => NOW);
  const { file } = await svc.upload(S, { name: 'a.txt', mime: 'text/plain', buffer: Buffer.from('متن فایل') });
  const add = repo.addLedger.bind(repo);
  repo.addLedger = (() => { throw new Error('cut on purpose'); }) as never;
  await assert.rejects(svc.process(S, file.id, 'u'), /cut on purpose/);
  assert.equal(repo.getFile(S, file.id)!.status, 'failed'); assert.equal(repo.listObjects(S).filter((o) => o.source?.kind === 'file').length, 0);
  repo.addLedger = add;
  assert.equal((await svc.process(S, file.id, 'u')).file.status, 'ready');
});
