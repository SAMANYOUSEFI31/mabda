import test from 'node:test';
import assert from 'node:assert/strict';
import { contextTypeOf, isContextKind, parseByHeadings, unwrapFence } from './answerParser';
import { buildContextPack, PACK_MARKER_RE } from './contextPack';
import { DEFAULT_TREE_NODES, WORKSTREAM_SPECS } from './specs';
import type { ContextObject } from '../types';

const o = (id: string, p: Partial<ContextObject> = {}): ContextObject => ({
  id, workspaceId: 'w', type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: `عنوان ${id}`, content: `متن ${id}`, nodeId: 'business', version: 2, createdAt: '', updatedAt: '', ...p,
});

test('answer parser: recognises the pack headings, keeps sub-headings inside the block, builds titles', () => {
  const text = [
    'سلام، این پاسخ من است.',
    '## Decision: تمرکز روی فریلنسرها',
    'مخاطب اصلی فریلنسرهای طراح هستند.',
    '## Fact',
    '**بودجه** پنجاه میلیون است.',
    '## Constraint — بدون تخفیف',
    'هیچ تخفیفی نمی‌دهیم.',
    '## Asset: جملهٔ موقعیت‌یابی',
    '### بخش اول',
    'متن کامل',
    '## یک سرتیتر ناشناخته',
    'این هم داخل Asset می‌ماند.',
    '## Question: بودجهٔ تبلیغات چقدر است؟',
    'لازم است بدانم.',
  ].join('\n');
  const b = parseByHeadings(text)!;
  assert.deepEqual(b.map((x) => x.kind), ['paragraph', 'decision', 'fact', 'constraint', 'asset', 'question']);
  assert.equal(b[1].title, 'تمرکز روی فریلنسرها');
  assert.equal(b[2].title, 'بودجه پنجاه میلیون است.', 'no heading text → title from the first line');
  assert.equal(b[3].title, 'بدون تخفیف');
  assert.match(b[4].markdown, /### بخش اول[\s\S]*یک سرتیتر ناشناخته[\s\S]*داخل Asset/, 'unknown ## headings stay inside the block');
  assert.ok(b.every((x) => x.method === 'headings'));
  assert.equal(b[0].markdown, 'سلام، این پاسخ من است.');
});

test('answer parser: the pack marker is dropped from the preamble (and a marker-only preamble makes no block)', () => {
  const b = parseByHeadings('<!-- mabda-pack:pack_abc123 -->\n## Fact: الف\nمتن')!;
  assert.deepEqual(b.map((x) => x.kind), ['fact']);
  const c = parseByHeadings('<!-- mabda-pack:pack_abc123 -->\nسلام\n## Fact: الف\nمتن')!;
  assert.equal(c[0].markdown, 'سلام');
});

test('answer parser: Persian headings, fenced answers, headings inside code fences are ignored, no heading → null', () => {
  const fa = parseByHeadings('## تصمیم: الف\nمتن\n## سؤال: ب\nچرا؟')!;
  assert.deepEqual(fa.map((x) => x.kind), ['decision', 'question']);
  const fenced = '```markdown\n## Fact: الف\nمتن\n```';
  assert.equal(unwrapFence(fenced), '## Fact: الف\nمتن');
  assert.equal(parseByHeadings(fenced)![0].kind, 'fact');
  const inCode = parseByHeadings('## Asset: x\n```\n## Decision: not a block\n```\nپایان')!;
  assert.equal(inCode.length, 1);
  assert.match(inCode[0].markdown, /not a block/);
  assert.equal(parseByHeadings('فقط متن ساده بدون سرتیتر'), null);
  assert.equal(parseByHeadings('# Decision: یک‌هشتگی\nمتن'), null, 'only level-2 headings count');
  assert.equal(isContextKind('asset'), false);
  assert.equal(contextTypeOf('constraint'), 'Constraint');
});

test('context pack: Confirmed as fact, Proposed labelled unconfirmed, Archived/Superseded absent, lineage refs match the text', () => {
  const spec = WORKSTREAM_SPECS[0];
  const objs = [
    o('a', { title: 'مخاطب اصلی' }),
    o('p', { status: 'Proposed', title: 'پیشنهاد ستون', nodeId: 'content' }),
    o('x', { status: 'Archived', title: 'بایگانی' }),
    o('s', { status: 'Superseded', title: 'جایگزین‌شده' }),
    o('k', { type: 'Constraint', title: 'بدون تخفیف', content: 'تخفیف نداریم', nodeId: 'offer' }),
  ];
  const pack = buildContextPack({ packId: 'pack_1', workspaceName: 'استودیو', nodes: DEFAULT_TREE_NODES, objects: objs, spec, deliverable: spec.deliverables[0] });
  const md = pack.markdown;
  assert.match(md, PACK_MARKER_RE);
  assert.match(md, /## واقعیت‌های تأییدشده \(Confirmed\)[\s\S]*مخاطب اصلی/);
  assert.match(md, /## پیشنهادی — تأییدنشده \(واقعیت نیست\)[\s\S]*پیشنهاد ستون/);
  assert.ok(!md.includes('بایگانی') && !md.includes('جایگزین‌شده'));
  assert.match(md, /خط قرمزها[\s\S]*بدون تخفیف: تخفیف نداریم/, 'Confirmed Constraints become guardrails automatically');
  assert.match(md, /معیارهای پذیرش[\s\S]*عدم وجود ادعاهای عمومی/);
  assert.match(md, /## جاهای خالی \(Gap\)/);
  assert.match(md, /## Asset: عنوان خروجی/);
  assert.deepEqual(pack.refs.map((r) => r.id).sort(), ['a', 'k', 'p']);
  assert.deepEqual(pack.refs.find((r) => r.id === 'a'), { id: 'a', version: 2, nodeId: 'business', place: 'business' });
  assert.ok(md.includes('a@v2'));
  assert.equal(pack.counts.confirmed, 2);
  assert.equal(pack.counts.proposed, 1);
  assert.equal(pack.chars, md.length);
  assert.ok(pack.tokens > 100 && pack.tokens < pack.chars);
});

test('context pack without a spec: the whole tree (or one branch chain) and no task section', () => {
  const objs = [o('a'), o('b', { nodeId: 'offer', title: 'آفر' })];
  const all = buildContextPack({ packId: 'p', workspaceName: 'x', nodes: DEFAULT_TREE_NODES, objects: objs });
  assert.deepEqual(all.refs.map((r) => r.id).sort(), ['a', 'b']);
  assert.ok(!all.markdown.includes('## کار'));
  const branch = buildContextPack({ packId: 'p', workspaceName: 'x', nodes: DEFAULT_TREE_NODES, objects: objs, targetNodeId: 'brand' });
  assert.deepEqual(branch.refs.map((r) => r.id), ['a'], 'brand ‹ business chain only');
});

test('an assumption is never a fact: even Confirmed it sits in its own section with the explicit rule; rejected options are listed so the AI does not propose them again', () => {
  const nodes = [{ id: 'business', label: 'کسب‌وکار', description: '' }];
  const base = { workspaceId: 'w', provenance: 'User Input' as const, nodeId: 'business', version: 1, createdAt: '2026-01-01T00:00:00Z', updatedAt: '' };
  const objects = [
    { ...base, id: 'f1', type: 'Fact' as const, status: 'Confirmed' as const, title: 'واقعیت قطعی', content: 'سی نفر مشتری داریم' },
    { ...base, id: 'a1', type: 'Fact' as const, status: 'Confirmed' as const, title: 'فرض پیام‌رسان', content: 'مشتری‌ها پیام‌رسان را بیشتر می‌خوانند', assumption: true, reviewBy: '2026-09-01' },
    { ...base, id: 'a2', type: 'Fact' as const, status: 'Proposed' as const, title: 'فرض تمدید', content: 'بیشتر مشتری‌ها تمدید می‌کنند', assumption: true },
    { ...base, id: 'd1', type: 'Decision' as const, status: 'Confirmed' as const, title: 'قیمت اشتراک', content: 'ماهانه', record: { options: [{ title: 'اشتراک سالانه', rejectedReason: 'نقدینگی مشتری کم است' }, { title: 'ماهانه' }] } },
  ];
  const pack = buildContextPack({ packId: 'p1', workspaceName: 'فضا', nodes, objects, now: new Date('2026-06-01T00:00:00Z') });
  const md = pack.markdown;
  const confirmedBlock = md.slice(md.indexOf('## واقعیت‌های تأییدشده'), md.indexOf('## فرض‌های فعال'));
  assert.ok(confirmedBlock.includes('واقعیت قطعی') && !confirmedBlock.includes('فرض پیام‌رسان') && !confirmedBlock.includes('فرض تمدید'), 'assumptions are not in the confirmed block');
  assert.match(md, /## فرض‌های فعال، تأییدنشده \(واقعیت نیست\)\nاین‌ها فرض‌اند، نه واقعیت[\s\S]*فرض پیام‌رسان[\s\S]*فرض تمدید/);
  assert.match(md, /## گزینه‌های بررسی‌شده و ردشده\n[\s\S]*«اشتراک سالانه» \(در تصمیم «قیمت اشتراک»\): نقدینگی مشتری کم است/);
  assert.ok(!md.includes('«ماهانه» (در تصمیم'), 'only options with a rejection reason are listed');
  assert.deepEqual([pack.counts.confirmed, pack.counts.assumptions, pack.counts.rejected], [2, 2, 1]);
});

test('CORE-08: a red line in the pack text is also in its trace, even when a facet filter leaves it out of the knowledge', () => {
  const redLine = o('rl', { type: 'Constraint', title: 'بدون تخفیف', content: 'تخفیف نداریم', nodeId: 'business' });
  const fact = o('f', { type: 'Fact', facets: ['sales'], nodeId: 'business' });
  const pack = buildContextPack({ packId: 'p', workspaceName: 'w', nodes: DEFAULT_TREE_NODES, objects: [redLine, fact], facets: ['sales'] });
  assert.ok(pack.markdown.includes('بدون تخفیف'), 'the red line is in the text');
  // before: refs held only the facet-filtered knowledge, so editing the red line never marked the output stale
  assert.deepEqual(pack.refs.map((r) => r.id).sort(), ['f', 'rl']);
});

test('«قدیمی» is the one definition: a stale truth leaves «واقعیت‌های تأییدشده» and comes only with the «قدیمی‌ها» switch, marked', () => {
  const objs = [o('a', { nodeId: 'business' }), o('b', { nodeId: 'business' }), o('m', { nodeId: 'business', status: 'Needs Review' })];
  const reviews = new Set(['b']);
  const without = buildContextPack({ packId: 'p', workspaceName: 'x', nodes: DEFAULT_TREE_NODES, objects: objs, reviews, statuses: ['Proposed'] });
  assert.ok(without.markdown.includes('`a@v2`') && without.markdown.includes('`m@v2`'), 'a truth, and a mark that was accepted');
  assert.ok(!without.markdown.includes('`b@v2`'), 'the stale one is not sent as fact');
  const withStale = buildContextPack({ packId: 'p', workspaceName: 'x', nodes: DEFAULT_TREE_NODES, objects: objs, reviews, statuses: ['Proposed', 'Needs Review'] });
  const confirmedPart = withStale.markdown.slice(withStale.markdown.indexOf('## واقعیت‌های تأییدشده'), withStale.markdown.indexOf('## پیشنهادی'));
  assert.ok(!confirmedPart.includes('`b@v2`') && withStale.markdown.includes('`b@v2`'), 'it comes in the unconfirmed part');
  assert.equal(withStale.explain.items.find((i) => i.id === 'b')?.note, 'قدیمی');
});
