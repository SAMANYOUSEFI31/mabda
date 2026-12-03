/**
 * B4 — a pasted answer of another tool: cut into items without losing a word, and each item's default (duplicate, update, section).
 * A default that ACTS («تکراری» = nothing is saved; «به‌روزرسانی» = a draft over a truth) must be certain; a section suggestion must
 * be one the text gives evidence for.
 */
import { aspect, type FamilyResult } from '../lib';
import { parseByStructure } from '../../src/core/answerStructure';
import { mapBlock } from '../../src/core/answerMapping';
import { sharedTopic } from '../../src/core/mentions';
import type { ParsedBlock } from '../../src/core/answerParser';
import type { ContextObject, Thought, TreeNode } from '../../src/types';
import { DUPLICATES } from './b2-add';
import { proposalContext } from '../../src/core/proposalContext';

const ANSWERS: string[] = [
  '## خلاصه\nفروش آنلاین رشد کرده.\n\n## پیشنهادها\n- قیمت پایه ثابت بماند\n- ارسال رایگان بالای ۵ میلیون\n\n## ریسک‌ها\n| ریسک | احتمال |\n|---|---|\n| تحریم | زیاد |',
  '**گزینهٔ اول**\nفروش حضوری در تهران\n\n**گزینهٔ دوم**\nفروش آنلاین در کل کشور\n\nجمع‌بندی: گزینهٔ دوم ارزان‌تر است.',
  '# برنامه\n## هفتهٔ اول\n```\nnpm run build\n# not a heading\n```\n## هفتهٔ دوم\n۱. تست\n۲. انتشار',
  'مقدمهٔ کوتاه بدون تیتر.\n\n### نکتهٔ یک\nمتن یک\n\n### نکتهٔ دو\nمتن دو\n> نقل‌قول مهم',
];

const words = (s: string) => s.replace(/[#*|`>\-:۱۲.]+/g, ' ').split(/\s+/).filter((w) => w.length > 1);

const nodes: TreeNode[] = [
  { id: 'n1', label: 'بازاریابی', description: 'تبلیغات و کانال‌ها' },
  { id: 'n2', label: 'فروش', description: '' },
  { id: 'n3', label: 'مالی', description: 'قیمت و بودجه و هزینه‌ها' },
];
const blk = (kind: ParsedBlock['kind'], title: string, markdown: string, path: string[] = []): ParsedBlock => ({ id: 'b', kind, title, markdown, method: 'structure', path });
const th = (text: string): Thought => ({ id: 't1', workspaceId: 'w', nodeId: '', kind: 'idea', text, status: 'open', createdAt: '', updatedAt: '' } as Thought);
const ob = (title: string, content: string, nodeId = 'n2'): ContextObject => ({ id: 'o1', workspaceId: 'w', nodeId, type: 'Fact', title, content, status: 'Confirmed', provenance: 'user', version: 1, createdAt: '', updatedAt: '' } as unknown as ContextObject);

export function runB4(): FamilyResult {
  const lossless = aspect('بُرش بی‌اتلاف');
  for (const a of ANSWERS) {
    const blocks = parseByStructure(a) ?? [];
    const kept = new Set(words(blocks.map((b) => `${b.title} ${b.markdown} ${(b.path ?? []).join(' ')}`).join(' ')));
    const lost = words(a).filter((w) => !kept.has(w));
    lossless.add(a.slice(0, 30), blocks.length > 1 && !lost.length ? 'right' : 'false', lost.join(' '));
  }
  const dupT = aspect('«همین فکر را داری» در پاسخ');
  const dupK = aspect('«تکراری» برای دانش در پاسخ');
  for (const [a, b, gold] of DUPLICATES) {
    const t = mapBlock(blk('idea', b, b), { objects: [], nodes, thoughts: [th(a)] });
    const saidT = t.action === 'duplicate';
    dupT.add(`${a} | ${b}`, saidT === gold ? 'right' : saidT ? 'false' : 'miss');
    const k = mapBlock(blk('fact', b, b), { objects: [ob(a, a)], nodes, thoughts: [] });
    const saidK = k.action === 'duplicate';
    dupK.add(`${a} | ${b}`, saidK === gold ? 'right' : saidK ? 'false' : 'miss');
  }
  // a section FILLED for her must have explicit evidence; words only offer one (hintNodeId, one tap). Gates 3–5, 2026-12-02
  const place = aspect('بخش پیشنهادی');
  const p1 = mapBlock(blk('fact', 'هزینهٔ تبلیغات', 'ماهی ۵ میلیون', ['بازاریابی']), { objects: [], nodes });
  place.add('heading = section (filled)', p1.nodeId === 'n1' ? 'right' : p1.nodeId ? 'false' : 'miss');
  const p2 = mapBlock(blk('fact', 'هزینه‌ها', 'بودجه و قیمت کمی بالا رفته', []), { objects: [], nodes });
  // only the DESCRIPTION of «مالی» shares words: a name that is not in the text is not evidence, so nothing is filled or offered
  place.add('description alone is not evidence', !p2.nodeId && !p2.hintNodeId ? 'right' : 'false', p2.nodeId || p2.hintNodeId);
  const p3 = mapBlock(blk('fact', 'فروش آنلاین', 'فروش آنلاین ۲۰ درصد رشد کرد', []), { objects: [], nodes });
  place.add('name in text = offered, not filled', p3.nodeId ? 'false' : p3.hintNodeId === 'n2' ? 'right' : 'miss', p3.nodeId || p3.hintNodeId);
  // found on the sample space (2026-12-02): glue («ها») and one word of a two-word name are not the section's name
  const glueNodes: TreeNode[] = [{ id: 'g1', label: 'خاستگاه‌ها', description: 'کشورها و مزرعه‌ها' }, { id: 'g2', label: 'کارگاه برشته‌کاری', description: '' }];
  const g1 = mapBlock(blk('idea', 'قهوهٔ دمی', 'قیمت قهوهٔ دمی بالا رفته و مشتری‌ها می‌پرسند'), { objects: [], nodes: glueNodes });
  place.add('«ها» is not a name', !g1.nodeId && !g1.hintNodeId ? 'right' : 'false', g1.nodeId || g1.hintNodeId);
  const g2 = mapBlock(blk('idea', 'ایدهٔ تازه', 'یک کارگاه آموزش دم‌آوری برگزار کنیم'), { objects: [], nodes: glueNodes });
  place.add('one word of a two-word name', !g2.nodeId && !g2.hintNodeId ? 'right' : 'false', g2.nodeId || g2.hintNodeId);
  const g3 = mapBlock(blk('idea', 'برشته', 'زمان کارگاه برشته‌کاری را عوض کنیم'), { objects: [], nodes: glueNodes });
  place.add('the whole name = offered', g3.nodeId ? 'false' : g3.hintNodeId === 'g2' ? 'right' : 'miss', g3.nodeId || g3.hintNodeId);
  const p4 = mapBlock(blk('fact', 'ساعت کاری دفتر شیراز', 'از ۹ تا ۵', []), { objects: [ob('ساعت کاری دفتر تهران', 'از ۹ تا ۵', 'n2')], nodes });
  place.add('look-alike is not «update»', p4.action === 'new' ? 'right' : 'false', p4.action);
  const rel = aspect('مرتبط‌ها و «جایگزین می‌کند» کنار پیشنهاد');
  const po = (id: string, title: string, status = 'Confirmed', type = 'Decision') => ({ ...ob(title, title), id, status, type } as unknown as ContextObject);
  // same title is NOT yet the same thing (the B4 «به‌روزرسانی» audit below): it is only said («sameTitle»), never the default replace
  const REL: Array<[string, string, 'replaces' | 'sameTitle' | 'related' | 'none']> = [
    ['اجارهٔ ماهانه', 'اجاره ماهانه', 'sameTitle'],
    ['برنامه‌ریزی فصل ۲', 'برنامه ریزی فصل 2', 'sameTitle'],
    ['تأمین‌کنندهٔ اصلی', 'تامین کننده اصلی', 'sameTitle'],
    // shared title words are no longer «related» (1405/09/12): only the same slot is (the structure), so «none» is right here
    ['قیمت بستهٔ پایه', 'قیمت بستهٔ پایهٔ ماهانه', 'none'],
    ['تصمیم در مورد ارسال برای مشتری', 'تصمیم در مورد قیمت برای فروشنده', 'none'],
    ['ساعت کاری دفتر تهران', 'لحن برند در اینستاگرام', 'none'],
  ];
  for (const [mine, theirs, want] of REL) {
    const r = proposalContext(po('p', mine, 'Proposed'), [po('x', theirs)]);
    const got = r.replaces ? 'replaces' : r.sameTitle ? 'sameTitle' : r.related.length ? 'related' : 'none';
    rel.add(`${mine} ~ ${theirs}`, got === want ? 'right' : got === 'none' ? 'miss' : 'false', got);
  }
  // written to break the rule before running it (2026-12-02): «جایگزینی» as the default must be provable — a slot, or one claim with
  // another amount. A title that names a kind of thing («تخفیف»، «جلسه»، «قیمت») is two things
  const rep = aspect('«جایگزینی» پیش‌فرض در صندوق پیشنهادها (خصمانه)');
  const pf = (id: string, title: string, content: string, extra: Partial<ContextObject> = {}) => ({ ...ob(title, content, 'n2'), id, ...extra } as ContextObject);
  const REP: Array<[ContextObject, ContextObject, boolean]> = [
    [pf('p', 'اجارهٔ دفتر', 'ماهی ۲۲ میلیون', { status: 'Proposed' } as Partial<ContextObject>), pf('x', 'اجاره دفتر', 'ماهی ۱۸ میلیون'), true],
    [pf('p', 'قیمت اشتراک', 'ماهی ۴۵۰ هزار تومان', { status: 'Proposed' } as Partial<ContextObject>), pf('x', 'قیمت اشتراک', 'ماهی ۴۲۰ هزار تومان'), true],
    [pf('p', 'مخاطب اصلی', 'مدیران کسب‌وکارهای کوچک', { status: 'Proposed', slotKey: 'audience' } as Partial<ContextObject>), pf('x', 'مخاطب', 'فریلنسرها', { slotKey: 'audience' }), true],
    [pf('p', 'تخفیف', '۲۰٪ برای خرید عمده', { status: 'Proposed' } as Partial<ContextObject>), pf('x', 'تخفیف', '۱۰٪ برای دانشجوها'), false],
    [pf('p', 'جلسه', 'جلسه با مشتری الف شنبه', { status: 'Proposed' } as Partial<ContextObject>), pf('x', 'جلسه', 'جلسه با تیم دوشنبه'), false],
    [pf('p', 'قیمت', 'تیشرت ۳۰۰ هزار تومان', { status: 'Proposed' } as Partial<ContextObject>), pf('x', 'قیمت', 'کفش ۱ میلیون تومان'), false],
    [pf('p', 'نکته', 'قبل از جلسه آب بخور', { status: 'Proposed' } as Partial<ContextObject>), pf('x', 'نکته', 'شب‌ها زود بخواب'), false],
    [pf('p', 'ساعت کاری', 'شنبه تا چهارشنبه ۹ تا ۵', { status: 'Proposed' } as Partial<ContextObject>), pf('x', 'ساعت کاری', 'پنجشنبه ۹ تا ۱'), false],
    [pf('p', 'هزینهٔ ماهانه', 'قبض‌ها ۲ میلیون تومان', { status: 'Proposed' } as Partial<ContextObject>), pf('x', 'هزینه ماهانه', 'اجاره ۱۵ میلیون تومان'), false],
    [pf('p', 'هدف', 'کاهش وزن تا ۷۰ کیلو', { status: 'Proposed' } as Partial<ContextObject>), pf('x', 'هدف', 'پس‌انداز ۵۰ میلیون'), false],
    // round 3 (1405/09/12): the claim key kept role words and order — «من/ما»، «از/به» are not glue (Gemini audit)
    [pf('p', 'سهم', 'سهم ما ۱۰۰ میلیون تومان', { status: 'Proposed' } as Partial<ContextObject>), pf('x', 'سهم', 'سهم من ۲۰ میلیون تومان'), false],
    [pf('p', 'هزینهٔ ارسال', 'از تهران ۵۰ هزار تومان', { status: 'Proposed' } as Partial<ContextObject>), pf('x', 'هزینه ارسال', 'به تهران ۸۰ هزار تومان'), false],
    [pf('p', 'بدهی', 'سارا به علی ۸ میلیون تومان بدهکار است', { status: 'Proposed' } as Partial<ContextObject>), pf('x', 'بدهی', 'علی به سارا ۵ میلیون تومان بدهکار است'), false],
    [pf('p', 'سهم من', 'سهم من ۲۵ میلیون تومان است', { status: 'Proposed' } as Partial<ContextObject>), pf('x', 'سهم من', '۲۰ میلیون تومان'), true],
  ];
  for (const [p, x, want] of REP) {
    const got = !!proposalContext(p, [x]).replaces;
    rep.add(`${p.title}: ${p.content} ← ${x.content}`, got === want ? 'right' : got ? 'false' : 'miss');
  }
  // round 4 (1405/09/13, seen in the browser): a slot with two answers — it replaced the first one found («کلاس صبح»)
  const slot2 = proposalContext(pf('p', 'ساعت کلاس‌ها', 'عصرها، ۶ تا ۸', { status: 'Proposed', slotKey: 's' } as Partial<ContextObject>), [pf('a', 'کلاس صبح', 'جمعه‌ها ۹ تا ۱۱', { slotKey: 's' }), pf('b', 'ساعت کلاس‌ها', 'عصرها، ۵ تا ۷', { slotKey: 's' })]).replaces;
  rep.add('ساعت کلاس‌ها: عصرها، ۶ تا ۸ ← دو پاسخ در یک جای خالی', slot2 ? 'false' : 'right');
  const slot2claim = proposalContext(pf('p', 'اجاره دفتر', 'ماهی ۲۲ میلیون تومان', { status: 'Proposed', slotKey: 's' } as Partial<ContextObject>), [pf('a', 'اجاره انبار', 'ماهی ۵ میلیون تومان', { slotKey: 's' }), pf('b', 'اجاره دفتر', 'ماهی ۱۸ میلیون تومان', { slotKey: 's' })]).replaces;
  rep.add('اجاره دفتر: ماهی ۲۲ ← دو پاسخ، یکی همان ادعا', slot2claim?.id === 'b' ? 'right' : slot2claim ? 'false' : 'miss');
  // meaning audit 1405/09/11 (written to break the rules, before narrowing them): a default that ACTS must be provable
  const upd = aspect('«به‌روزرسانی» پیش‌فرض با عنوان یکسان (خصمانه)');
  const lifeNodes: TreeNode[] = [{ id: 'f', label: 'فروشگاه', description: '' }, { id: 'h', label: 'خانواده', description: '' }, { id: 's', label: 'سلامت', description: '' }, { id: 'w', label: 'کار', description: '' }];
  const at = (id: string, title: string, content: string, nodeId: string, extra: Partial<ContextObject> = {}) => ({ ...ob(title, content, nodeId), id, ...extra } as ContextObject);
  const UPD: Array<[string, string, ContextObject, boolean]> = [
    ['تخفیف', '۲۰٪ برای خرید عمده', at('o', 'تخفیف', '۱۰٪ برای دانشجوها', 'f'), false],
    ['قیمت', 'تیشرت ۳۰۰ هزار تومان', at('o', 'قیمت', 'کفش ۱ میلیون تومان', 'f'), false],
    ['جلسه', 'جلسه با مشتری الف شنبه', at('o', 'جلسه', 'جلسه با تیم دوشنبه', 'w'), false],
    ['نکته', 'قبل از جلسه آب بخور', at('o', 'نکته', 'شب‌ها زود بخواب', 's'), false],
    ['قیمت اشتراک', 'ماهی ۴۵۰ هزار تومان', at('o', 'قیمت اشتراک', 'ماهی ۴۲۰ هزار تومان', 'f'), true],
    ['اجارهٔ دفتر', 'ماهی ۲۲ میلیون', at('o', 'اجاره دفتر', 'ماهی ۱۸ میلیون', 'w'), true],
    ['مخاطب اصلی', 'مدیران کسب‌وکارهای کوچک', at('o', 'مخاطب اصلی', 'فریلنسرها', 'w', { slotKey: 'audience' }), true],
    ['هزینهٔ ماهانه', 'قبض‌ها ۲ میلیون تومان', at('o', 'هزینه ماهانه', 'اجاره ۱۵ میلیون تومان', 'h'), false],
    ['سهم', 'سهم ما ۱۰۰ میلیون تومان', at('o', 'سهم', 'سهم من ۲۰ میلیون تومان', 'h'), false],
    ['هزینهٔ ارسال', 'از تهران ۵۰ هزار تومان', at('o', 'هزینه ارسال', 'به تهران ۸۰ هزار تومان', 'f'), false],
    ['ظرفیت سالن', 'حداقل ۳۰ نفر', at('o', 'ظرفیت سالن', 'حداقل ۲۰ نفر', 'w'), false],
  ];
  for (const [title, body, o, want] of UPD) {
    const got = mapBlock(blk('fact', title, body), { objects: [o], nodes: lifeNodes }).action === 'update';
    upd.add(`${title}: ${body} ← ${o.content}`, got === want ? 'right' : got ? 'false' : 'miss');
  }
  // shared words never FILL a section (a wrong one is filed by «انجام هر N» and found weeks later); they only offer one. «false» = filled
  // at all, or offered where the words are about another thing; «miss» = a right offer not made
  const sect = aspect('بخش پیشنهادی از دانش هم‌واژه (خصمانه)');
  const pool = [at('a', 'شیر خشک بچه', 'هر ماه ۴ قوطی', 'h'), at('b', 'قیمت شیر', 'هر لیتر ۴۰ هزار تومان در فروشگاه', 'f'), at('c', 'دکتر', 'دکتر قلب سه‌شنبه', 's'), at('d', 'جلسه', 'جلسه با مدیر شنبه', 'w')];
  const SECT: Array<[ParsedBlock['kind'], string, string, string]> = [
    ['fact', 'شیر', 'شیر کم‌چرب بخرم', ''],
    ['fact', 'قیمت جدید', 'قیمت شیر شد ۵۰ هزار تومان', 'f'],
    ['fact', 'ماه', 'این ماه خیلی خسته‌ام', ''],
    ['fact', 'جلسه', 'جلسهٔ اولیا و مربیان مدرسهٔ سارا', ''],
    ['fact', 'خرید', 'هر لیتر شیر در فروشگاه گران شده', 'f'],
    // thoughts: the same rule as knowledge (they used a 0.15 word overlap that one shared word could pass)
    ['idea', 'شیر', 'شاید شیر کم‌چرب بخرم', ''],
    ['question', 'دکتر', 'دکتر دندان را کی بروم؟', ''],
    ['idea', 'جلسه', 'جلسهٔ کلاس زبان را جابه‌جا کنم', ''],
    ['question', 'قیمت شیر', 'قیمت شیر در فروشگاه بالا رفته؛ جای دیگری بخرم؟', 'f'],
    ['idea', 'دکتر قلب', 'نوبت دکتر قلب را جلو بیندازم', 's'],
  ];
  for (const [kind, title, body, want] of SECT) {
    const m = mapBlock(blk(kind, title, body), { objects: pool, nodes: lifeNodes, thoughts: [] });
    const got = m.hintNodeId ?? '';
    sect.add(`${title}: ${body}`, m.nodeId ? 'false' : got === want ? 'right' : got === '' ? 'miss' : 'false', m.nodeId ? `filled ${m.nodeId}` : got);
  }
  const dep = aspect('«وابسته است؟» از هم‌واژگی عنوان (خصمانه)');
  const DEP: Array<[string, string, boolean]> = [
    ['قیمت بستهٔ هدیه', 'قیمت', true], ['ورزش صبح', 'ورزش', true], ['ساعت کاری پنجشنبه', 'ساعت کاری', true], ['سفر شمال', 'سفر', true],
    ['قیمت اشتراک ماهانه', 'قیمت اشتراک سالانه', false], ['زمان ارسال تهران', 'زمان ارسال شهرستان', false], ['جلسهٔ هفتگی تیم', 'جلسه هفتگی با مشتری', false],
    ['قیمت فروش عمده', 'قیمت فروش تک', false], ['کلاس زبان سارا', 'کلاس زبان علی', false], ['هدف پس‌انداز امسال', 'هدف پس‌انداز پارسال', false],
    ['خرید ماشین', 'خرید خانه', false], ['تخفیف دانشجویی', 'تخفیف نداریم', true], ['مخاطب کمپین پاییز', 'مخاطب اصلی', true],
  ];
  for (const [a, b, want] of DEP) { const got = !!sharedTopic(a, b); dep.add(`${a} ~ ${b}`, got === want ? 'right' : got ? 'false' : 'miss'); }
  return { code: 'B4', name: 'پاسخ ابزار دیگر: بُرش و نگاشت', aspects: [lossless, dupT, dupK, place, rel, rep, upd, sect, dep] };
}
