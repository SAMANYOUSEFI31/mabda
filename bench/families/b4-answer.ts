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
  const place = aspect('بخش پیشنهادی');
  const p1 = mapBlock(blk('fact', 'هزینهٔ تبلیغات', 'ماهی ۵ میلیون', ['بازاریابی']), { objects: [], nodes });
  place.add('heading = section', p1.nodeId === 'n1' ? 'right' : p1.nodeId ? 'false' : 'miss');
  const p2 = mapBlock(blk('fact', 'هزینه‌ها', 'بودجه و قیمت کمی بالا رفته', []), { objects: [], nodes });
  // only the DESCRIPTION of «مالی» shares words: a name that is not in the text is not evidence, so no section is claimed
  place.add('description alone is not evidence', p2.nodeId === '' || p2.nodeId === 'n3' ? (p2.nodeId === '' ? 'right' : 'false') : 'false', p2.nodeId);
  const p3 = mapBlock(blk('fact', 'فروش آنلاین', 'فروش آنلاین ۲۰ درصد رشد کرد', []), { objects: [], nodes });
  place.add('name in text', p3.nodeId === 'n2' ? 'right' : p3.nodeId ? 'false' : 'miss');
  const p4 = mapBlock(blk('fact', 'ساعت کاری دفتر شیراز', 'از ۹ تا ۵', []), { objects: [ob('ساعت کاری دفتر تهران', 'از ۹ تا ۵', 'n2')], nodes });
  place.add('look-alike is not «update»', p4.action === 'new' ? 'right' : 'false', p4.action);
  const rel = aspect('مرتبط‌ها و «جایگزین می‌کند» کنار پیشنهاد');
  const po = (id: string, title: string, status = 'Confirmed', type = 'Decision') => ({ ...ob(title, title), id, status, type } as unknown as ContextObject);
  const REL: Array<[string, string, 'replaces' | 'related' | 'none']> = [
    ['اجارهٔ ماهانه', 'اجاره ماهانه', 'replaces'],
    ['برنامه‌ریزی فصل ۲', 'برنامه ریزی فصل 2', 'replaces'],
    ['تأمین‌کنندهٔ اصلی', 'تامین کننده اصلی', 'replaces'],
    ['قیمت بستهٔ پایه', 'قیمت بستهٔ پایهٔ ماهانه', 'related'],
    ['تصمیم در مورد ارسال برای مشتری', 'تصمیم در مورد قیمت برای فروشنده', 'none'],
    ['ساعت کاری دفتر تهران', 'لحن برند در اینستاگرام', 'none'],
  ];
  for (const [mine, theirs, want] of REL) {
    const r = proposalContext(po('p', mine, 'Proposed'), [po('x', theirs)]);
    const got = r.replaces ? 'replaces' : r.related.length ? 'related' : 'none';
    rel.add(`${mine} ~ ${theirs}`, got === want ? 'right' : got === 'none' ? 'miss' : 'false', got);
  }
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
  ];
  for (const [title, body, o, want] of UPD) {
    const got = mapBlock(blk('fact', title, body), { objects: [o], nodes: lifeNodes }).action === 'update';
    upd.add(`${title}: ${body} ← ${o.content}`, got === want ? 'right' : got ? 'false' : 'miss');
  }
  const sect = aspect('بخش پیشنهادی از دانش هم‌واژه (خصمانه)');
  const pool = [at('a', 'شیر خشک بچه', 'هر ماه ۴ قوطی', 'h'), at('b', 'قیمت شیر', 'هر لیتر ۴۰ هزار تومان در فروشگاه', 'f'), at('c', 'دکتر', 'دکتر قلب سه‌شنبه', 's'), at('d', 'جلسه', 'جلسه با مدیر شنبه', 'w')];
  const SECT: Array<[string, string, string]> = [
    ['شیر', 'شیر کم‌چرب بخرم', ''],
    ['قیمت جدید', 'قیمت شیر شد ۵۰ هزار تومان', 'f'],
    ['ماه', 'این ماه خیلی خسته‌ام', ''],
    ['جلسه', 'جلسهٔ اولیا و مربیان مدرسهٔ سارا', ''],
    ['خرید', 'هر لیتر شیر در فروشگاه گران شده', 'f'],
  ];
  for (const [title, body, want] of SECT) {
    const got = mapBlock(blk('fact', title, body), { objects: pool, nodes: lifeNodes }).nodeId ?? '';
    sect.add(`${title}: ${body}`, got === want ? 'right' : got === '' ? 'miss' : 'false', got);
  }
  const dep = aspect('«وابسته است؟» از هم‌واژگی عنوان (خصمانه)');
  const DEP: Array<[string, string, boolean]> = [
    ['قیمت بستهٔ هدیه', 'قیمت', true], ['ورزش صبح', 'ورزش', true], ['ساعت کاری پنجشنبه', 'ساعت کاری', true], ['سفر شمال', 'سفر', true],
    ['قیمت اشتراک ماهانه', 'قیمت اشتراک سالانه', false], ['زمان ارسال تهران', 'زمان ارسال شهرستان', false], ['جلسهٔ هفتگی تیم', 'جلسه هفتگی با مشتری', false],
    ['قیمت فروش عمده', 'قیمت فروش تک', false], ['کلاس زبان سارا', 'کلاس زبان علی', false], ['هدف پس‌انداز امسال', 'هدف پس‌انداز پارسال', false],
    ['خرید ماشین', 'خرید خانه', false], ['تخفیف دانشجویی', 'تخفیف نداریم', true], ['مخاطب کمپین پاییز', 'مخاطب اصلی', true],
  ];
  for (const [a, b, want] of DEP) { const got = !!sharedTopic(a, b); dep.add(`${a} ~ ${b}`, got === want ? 'right' : got ? 'false' : 'miss'); }
  return { code: 'B4', name: 'پاسخ ابزار دیگر: بُرش و نگاشت', aspects: [lossless, dupT, dupK, place, rel, upd, sect, dep] };
}
