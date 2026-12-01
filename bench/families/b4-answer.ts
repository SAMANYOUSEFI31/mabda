/**
 * B4 — a pasted answer of another tool: cut into items without losing a word, and each item's default (duplicate, update, section).
 * A default that ACTS («تکراری» = nothing is saved; «به‌روزرسانی» = a draft over a truth) must be certain; a section suggestion must
 * be one the text gives evidence for.
 */
import { aspect, type FamilyResult } from '../lib';
import { parseByStructure } from '../../src/core/answerStructure';
import { mapBlock } from '../../src/core/answerMapping';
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
  return { code: 'B4', name: 'پاسخ ابزار دیگر: بُرش و نگاشت', aspects: [lossless, dupT, dupK, place, rel] };
}
