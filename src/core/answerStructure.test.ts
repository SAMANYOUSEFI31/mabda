import test from 'node:test';
import assert from 'node:assert/strict';
import { hasMarkdown, headingName, looksStructured, parseByStructure, splitBlock, splitKind } from './answerStructure.ts';
import { headingCounts, mapAnswer, sectionFromHeadings } from './answerMapping.ts';
import type { TreeNode } from '../types';

const CHAT = `حتماً! این هم جمع‌بندی:

## بازاریابی
### تقویم لینکدین
هفته‌ای دو پست.

### ایمیل
خبرنامهٔ ماهانه.

## آفر و قیمت
تخفیف فقط با این دو شرط مجاز است:
- خرید سالانه
- معرفی دوست

| بسته | قیمت |
|---|---|
| پایه | ۱ میلیون |
| ویژه | ۲ میلیون |

امیدوارم کمک کند! سؤال دیگری داری؟`;

test('ساختار پاسخ: هر تیتر یک مورد با مسیر تیترهای بالایش؛ هیچ جمله‌ای دور ریخته نمی‌شود', () => {
  const b = parseByStructure(CHAT)!;
  assert.deepEqual(b.map((x) => x.title), ['حتماً! این هم جمع‌بندی:', 'تقویم لینکدین', 'ایمیل', 'آفر و قیمت']);
  assert.deepEqual(b[1].path, ['بازاریابی']);
  assert.deepEqual(b[3].path, []);
  // the lead-in governs its list, and the table stays whole with it; the closing line is kept too (she sets it aside)
  assert.match(b[3].markdown, /^تخفیف فقط با این دو شرط مجاز است:\n- خرید سالانه\n- معرفی دوست\n\n\| بسته/);
  assert.match(b[3].markdown, /\| ویژه \| ۲ میلیون \|\n\nامیدوارم کمک کند! سؤال دیگری داری؟$/);
  assert.equal(b[3].kind, 'idea', 'a closing «سؤال دیگری داری؟» under a table does not make the section a question');
  assert.equal(parseByStructure('بند اول.\n\nقیمت را کی عوض کنیم؟')![1].kind, 'question');
  assert.equal(b[1].kind, 'idea');
  assert.ok(b.every((x) => x.method === 'structure' && x.kindGuessed));
  // nothing lost: every non-empty line of the answer is in some item (headings as titles)
  const all = b.map((x) => `${x.title}\n${x.markdown}`).join('\n');
  for (const l of CHAT.split('\n').filter((l) => l.trim() && !l.startsWith('#'))) assert.ok(all.includes(l.trim()), l);
});

test('بدون تیتر: هر بند یک مورد؛ پیش‌درآمدِ «:» به بند بعدش می‌چسبد؛ یک بند تنها = بی‌ساختار', () => {
  const b = parseByStructure('بند اول دربارهٔ مشتری.\n\nسه گزینه داریم:\n\n1. اول\n2. دوم\n\nبند آخر.')!;
  assert.equal(b.length, 3);
  assert.equal(b[1].markdown, 'سه گزینه داریم:\n\n1. اول\n2. دوم');
  assert.equal(parseByStructure('فقط یک بند ساده.\nبا دو خط.'), null);
});

test('خط پررنگ تنها تیتر کوچک است؛ «**مهم:** متن» درون بند متن می‌ماند؛ کد بریده نمی‌شود', () => {
  const b = parseByStructure('**گزینهٔ اول**\nارزان‌تر است.\n\n**گزینهٔ دوم:**\nسریع‌تر.\n\n**مهم:** هر دو تست شوند.\n\n```\n# not a heading\n\nstill code\n```')!;
  assert.deepEqual(b.map((x) => x.title), ['گزینهٔ اول', 'گزینهٔ دوم']);
  assert.match(b[1].markdown, /\*\*مهم:\*\* هر دو تست شوند\.\n\n```\n# not a heading\n\nstill code\n```$/);
});

test('تیتر: شماره، ایموجی و دونقطه جزو نام نیست', () => {
  assert.equal(headingName('۲. بازاریابی 🚀:'), 'بازاریابی');
  assert.equal(headingName('**قیمت**'), 'قیمت');
});

test('شکستن به انتخاب خودش: جدول ← هر سطر «ستون: مقدار»؛ فهرست ← هر مورد با زیرخط‌هایش', () => {
  const [, , , offer] = parseByStructure(CHAT)!;
  assert.equal(splitKind(offer.markdown), 'rows');
  const parts = splitBlock(offer)!;
  assert.equal(parts.length, 3);
  assert.match(parts[0].markdown, /تخفیف فقط با این دو شرط مجاز است:\n- خرید سالانه/, 'the text around the table stays together');
  assert.deepEqual(parts.slice(1).map((p) => [p.title, p.markdown]), [['پایه', '- **بسته:** پایه\n- **قیمت:** ۱ میلیون'], ['ویژه', '- **بسته:** ویژه\n- **قیمت:** ۲ میلیون']]);
  assert.deepEqual(parts[1].path, ['آفر و قیمت']);
  assert.ok(parts[1].atom && splitBlock(parts[1]) === null && splitKind(parts[1].markdown, parts[1].atom) === null, 'a row is not split again into its columns');
  const list = splitBlock({ id: 'x', kind: 'idea', title: 't', markdown: '- **الف:** یک\n  ادامه\n- **ب** — دو', method: 'structure', path: [] })!;
  assert.deepEqual(list.map((p) => [p.title, p.markdown]), [['الف', '**الف:** یک\nادامه'], ['ب', '**ب** — دو']]);
  assert.equal(splitKind('فقط متن'), null);
});

test('نشانهٔ Markdown و «ساختار دارد»', () => {
  assert.ok(hasMarkdown('| a | b |\n|---|---|'));
  assert.ok(hasMarkdown('مقدمه\n- مورد'));
  assert.ok(!hasMarkdown('یک فکر ساده؟ با - وسطش'));
  // what the writing bar makes is shown formatted: a quote, a link, inline code (they were shown raw)
  assert.ok(hasMarkdown('> «زود بیا»'));
  assert.ok(hasMarkdown('ببین [سند](https://x.ir)'));
  assert.ok(hasMarkdown('کلید `API_KEY` است'));
  assert.ok(!hasMarkdown('قیمت > ۲۰ است و [یادداشت] دارد'));
  assert.ok(looksStructured(CHAT));
  assert.ok(!looksStructured('یک خط\nدو خط'));
});

const tree = [
  { id: 'mk', label: 'محتوا و بازاریابی', description: '' },
  { id: 'offer', label: 'آفر و قیمت', description: 'قیمت بسته‌ها و تخفیف' },
  { id: 'crm', label: 'مشتریان', description: 'پیگیری و پشتیبانی مشتری' },
] as unknown as TreeNode[];

test('درخت پاسخ با درخت او: تیتر هم‌نام بخش است؛ زیرتیتری که دو مورد دارد بخش تازه زیر آن پیشنهاد می‌شود (فقط یک سطح)', () => {
  const b = parseByStructure(CHAT.replace('## بازاریابی', '## بازاریابی و محتوا'))!;
  const counts = headingCounts(b);
  assert.equal(sectionFromHeadings(b[3], tree, counts).node?.id, 'offer', 'own heading = a section');
  const m = mapAnswer(b, { objects: [], nodes: tree });
  // «بازاریابی و محتوا» has the same words as «محتوا و بازاریابی»; «تقویم لینکدین» is one item only → into the matched section
  assert.equal(m.get(b[1].id)!.nodeId, 'mk');
  assert.equal(m.get(b[1].id)!.newSection, undefined);
  // two items under one missing heading → that heading, as a new section under the matched one
  const deep = parseByStructure('## محتوا و بازاریابی\n### تقویم لینکدین\n#### دوشنبه\nپست.\n\n#### پنجشنبه\nویدیو.')!;
  const dm = mapAnswer(deep, { objects: [], nodes: tree });
  assert.deepEqual(dm.get(deep[0].id)!.newSection, { label: 'تقویم لینکدین', parentId: 'mk' });
});

test('فضای تازه بدون دانش: نام بخش در متن فقط پیشنهاد است؛ دو بخشِ نزدیک هر دو گفته می‌شوند؛ بی‌سرنخ ← بدون بخش', () => {
  const one = mapAnswer([{ id: 'a', kind: 'idea', title: 'پیگیری', markdown: 'در بخش مشتریان: پیگیری قدیمی‌ها هر ماه', method: 'structure', path: [] }], { objects: [], nodes: tree }).get('a')!;
  assert.deepEqual([one.nodeId, one.hintNodeId, one.basis], ['', 'crm', 'similar']);
  assert.match(one.reason, /«مشتریان» در متن آمده/, 'the reason names the words of the section the text really has');
  const none = mapAnswer([{ id: 'a', kind: 'idea', title: 'هوا', markdown: 'هوا امروز خوب است', method: 'structure', path: [] }], { objects: [], nodes: tree }).get('a')!;
  assert.equal(none.nodeId, '');
  // the longer name says more about where it belongs («آفر و قیمت» over «مشتریان»)
  const longer = mapAnswer([{ id: 'a', kind: 'idea', title: 'x', markdown: 'آفر و قیمت برای مشتریان', method: 'structure', path: [] }], { objects: [], nodes: tree }).get('a')!;
  assert.deepEqual([longer.hintNodeId, longer.altNodeId], ['offer', undefined]);
  const both = mapAnswer([{ id: 'a', kind: 'idea', title: 'x', markdown: 'محتوا و بازاریابی با آفر و قیمت', method: 'structure', path: [] }], { objects: [], nodes: tree }).get('a')!;
  assert.ok(!both.nodeId && both.hintNodeId && both.altNodeId && both.hintNodeId !== both.altNodeId);
});

test('تیتر سند فقط با همان واژه‌ها به بخش می‌رسد، نه با شباهت', () => {
  const nodes = [{ id: 'p', parentId: null, label: 'قیمت فروش محصول', description: '' }, { id: 'q', parentId: null, label: 'برنامه سفر شمال', description: '' }] as unknown as Parameters<typeof sectionFromHeadings>[1];
  const at = (title: string) => sectionFromHeadings({ method: 'structure', path: [], title }, nodes).node?.id;
  assert.equal(at('قیمت فروش عمده محصول'), undefined, 'one more word is another section');
  assert.equal(at('برنامه سفر شمال تابستان'), undefined);
  assert.equal(at('قیمت فروش محصول'), 'p');
  assert.equal(at('قيمت فروش محصول'), 'p', 'ي/ی is one letter');
});
