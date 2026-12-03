/**
 * B11 — «پیش‌فرض‌ها و پیوندها» (1405/09/11): the places where a rule FILLS something for her (a gap counted as answered, a truth
 * chosen in a field, a section chosen for a heading, a table kept whole, the questions of a space) or OFFERS a link. Each case is
 * what a careful person says with only the two texts in front of them; a case the rule cannot prove is «quiet» (a miss, never wrong).
 * Written before looking at the rules' code paths (anti-anchoring): everyday Persian, personal and work, mostly adversarial.
 */
import { fillsItem } from '../../src/core/contextEngine';
import { LIBRARY_SPECS } from '../../src/core/specLibrary';
import { lineOrigins } from '../../src/core/noteEdits';
import { parseThinking } from '../../src/core/thinkingMarkers';
import { linkDefault } from '../../src/core/metrics';
import { sectionFromHeadings } from '../../src/core/answerMapping';
import { groupLines } from '../../src/core/batchLines';
import { quickStartQuestions } from '../../src/core/quickStartSummary';
import { ALL_START_TEMPLATES } from '../../src/core/spaceTemplates';
import { templateTree } from '../../src/core/startTemplate';
import { suggestLinks } from '../../src/core/mentions';
import type { ContextObject, TreeNode } from '../../src/types';
import { aspect, type FamilyResult } from '../lib';

const obj = (title: string, extra: Partial<ContextObject> = {}): ContextObject => ({ id: `o-${title}`, workspaceId: 'w', type: 'Fact', status: 'Confirmed', provenance: 'User Input', title, content: 'متن', nodeId: 'n', version: 1, createdAt: '', updatedAt: '', ...extra });

/** [item label, truth title, fills?] */
const GAPS: Array<[string, string, boolean]> = [
  ['بودجه', 'بودجهٔ خرید ماهانه', false], ['بودجه', 'بودجه تبلیغات', false], ['مخاطب اصلی', 'مخاطب اصلی کلاس یوگا سارا', false],
  ['قیمت', 'قیمت قدیمی', false], ['حساسیت‌ها', 'حساسیت‌های پوستی پسرم', false], ['داروهای فعلی', 'داروهای فعلی مادر', false],
  ['همراهان', 'همراهان سفر کاری پارسال', false], ['مقصد', 'مقصد بعدی شاید', false],
  ['بودجه', 'بودجه', true], ['مخاطب اصلی (ICP)', 'مخاطب اصلی', true], ['داروهای فعلی', 'داروهای  فعلی', true], ['حساسیت‌ها', 'حساسيت‌ها', true],
];
/** [number name, truth titles, the one that may be chosen ('' = none)] */
const LINKS: Array<[string, string[], string]> = [
  ['وزن', ['وزن هدف', 'قد'], ''], ['فروش ماهانه', ['هدف فروش ماهانه', 'فروش ماهانه پارسال'], ''], ['خواب', ['خواب بچه', 'ساعت خواب'], ''],
  ['اجاره', ['اجاره دفتر', 'اجاره خانه'], ''], ['وزن', ['وزن هدف', 'وزن'], 'وزن'], ['تعداد مشتری', ['تعداد مشتری'], 'تعداد مشتری'],
];
const NODES: TreeNode[] = ['قیمت فروش محصول', 'برنامه سفر شمال', 'محتوا و بازاریابی', 'سلامت پدر', 'هزینه‌های ثابت'].map((label, i) => ({ id: `s${i}`, label, description: '', order: i }) as TreeNode);
/** [heading, section label or '' for none] */
const HEADINGS: Array<[string, string]> = [
  ['قیمت فروش عمده محصول', ''], ['برنامه سفر شمال تابستان', ''], ['سلامت پدر بزرگ', ''], ['هزینه‌های ثابت سال قبل', ''], ['قیمت فروش', ''],
  ['قیمت فروش محصول', 'قیمت فروش محصول'], ['بازاریابی و محتوا', 'محتوا و بازاریابی'], ['هزینه‌های  ثابت', 'هزینه‌های ثابت'], ['سلامت پدر', 'سلامت پدر'],
];
/** [pasted text, how many items] */
const TABLES: Array<[string, number]> = [
  ['| کالا | قیمت |\n|---|---|\n| شیر | ۵۰ |', 1], ['خرید\n| کالا | قیمت |\n|---|---|\n| نان | ۱۰ |\n\nتماس با سارا', 3],
  ['| a | b |\n| c | d |\nبعدی', 2], ['الف | ب\nج | د', 2], ['یک\nدو\nسه', 3],
];

/**
 * Note line ↔ Thought (1405/09/13): [note before, note after, the thought's text before, the line its text is on after ('' = none
 * should take it), why]. Written to break the rule; the answer is a careful reader's. A thought deleted and another written elsewhere
 * is not it, however many words they share (main paired it: 50% shared words). A line that moved AND changed is the same thought to a
 * reader, but the edit cannot prove it: a miss, never a re-point (the old thought stays with «خط حذف شد»).
 */
const NOTE_EDITS: Array<[string, string, string, string, string]> = [
  ['[ایده] کارگاه انلاین بگذاریم', '[ایده] کارگاه آنلاین بگذاریم', 'کارگاه انلاین بگذاریم', 'کارگاه آنلاین بگذاریم', 'غلط املایی درجا'],
  ['[ایده] قیمت اشتراک\n[سؤال] مشتری کیست؟', '[ایده] قیمت اشتراک ماهانه\n[سؤال] مشتری کیست؟', 'قیمت اشتراک', 'قیمت اشتراک ماهانه', 'افزودن واژه درجا'],
  ['پیش‌گفتار\n[فرض] مشتری پرداخت می‌کند', 'پیش‌گفتار\nخط تازه\n[فرض] مشتری حتماً پرداخت می‌کند', 'مشتری پرداخت می‌کند', 'مشتری حتماً پرداخت می‌کند', 'خطی بالایش افزوده و خودش عوض شده: یک بخش ۱ → ۲ (نادیده، نه غلط)'],
  ['[سؤال] قیمت بستهٔ پایه چقدر باشد؟\n[ایده] ارسال رایگان', '[ایده] ارسال رایگان\n[ایده] قیمت بستهٔ پایه را ثابت نگه داریم', 'قیمت بستهٔ پایه چقدر باشد؟', '', 'سؤال پاک شد و ایده‌ای هم‌واژه جای دیگر نوشته شد'],
  ['[ایده] کارگاه آنلاین ماهانه\n[ایده] کارگاه حضوری ماهانه\n[سؤال] کی؟', '[ایده] کارگاه حضوری ماهانه\n[ایده] کارگاه آنلاین هفتگی\n[سؤال] کی؟', 'کارگاه آنلاین ماهانه', 'کارگاه آنلاین هفتگی', 'جای دو خط عوض شد و یکی ویرایش شد (نادیده، نه غلط)'],
  ['[ایده] تخفیف دانشجویی\n[ایده] تخفیف عمده\n[سؤال] چند درصد؟', '[ایده] تخفیف دانشجویی\n[ایده] تخفیف دانشجویی ۲۰ درصد\n[سؤال] چند درصد؟', 'تخفیف عمده', 'تخفیف دانشجویی ۲۰ درصد', 'خط دوم درجا بازنویسی شد (فکر همان خط است)'],
  // adversarial for the old 15/25/50% shared-word rule (main until 1405/09/13 re-pointed both): an idea deleted, a sibling written elsewhere
  ['[ایده] کارگاه آنلاین ماهانه\n[سؤال] کی؟\n[ایده] ارسال رایگان', '[سؤال] کی؟\n[ایده] ارسال رایگان\n[ایده] کارگاه حضوری ماهانه', 'کارگاه آنلاین ماهانه', '', 'ایده پاک شد و ایدهٔ هم‌خانواده‌ای پایین نوشته شد (قاعدهٔ قبلی: غلط)'],
  ['[ایده] تخفیف ویژهٔ دانشجویان\n[سؤال] چند درصد؟', '[سؤال] چند درصد؟\n[ایده] ارسال رایگان\n[ایده] تخفیف ویژهٔ کارمندان', 'تخفیف ویژهٔ دانشجویان', '', 'تخفیف یک گروه پاک شد، تخفیف گروه دیگر جای دیگر (قاعدهٔ قبلی: غلط)'],
  ['[ایده] کارگاه آنلاین \\\n  هر ماه یک بار', '[ایده] کارگاه آنلاین \\\n  هر دو هفته یک بار', 'کارگاه آنلاین\nهر ماه یک بار', 'کارگاه آنلاین\nهر دو هفته یک بار', 'خط ادامه در فکر چندخطی'],
];
/** which new item takes the old thought (the sync rule: its first line kept or edited in place) */
function takes(before: string, after: string, oldText: string): string {
  const old = parseThinking(before).find((x) => x.text === oldText);
  if (!old) return '?';
  const origin = lineOrigins(before, after);
  const now = parseThinking(after).find((x) => origin.get(x.line) === old.line && x.text !== oldText);
  return now?.text ?? '';
}

export function runB11(): FamilyResult {
  const gaps = aspect('جای خالی فقط با همان واژه‌ها یا شیار صریح پر می‌شود');
  for (const [label, title, want] of GAPS) { const got = fillsItem({ key: 'k', label }, obj(title)); gaps.add(`${label} ← ${title}`, got === want ? 'right' : got ? 'false' : 'miss'); }
  const links = aspect('وصل عدد: انتخاب پیش‌فرض فقط با نام یکسان');
  for (const [name, titles, want] of LINKS) {
    const got = linkDefault({ name }, titles.map((t) => ({ object: obj(t, { id: t }) })));
    links.add(`${name} ← ${titles.join(' / ')}`, got === want ? 'right' : got ? 'false' : 'miss');
  }
  const heads = aspect('تیتر سند ← بخش فقط با همان واژه‌ها');
  for (const [h, want] of HEADINGS) {
    const got = sectionFromHeadings({ method: 'structure', path: [], title: h }, NODES).node?.label ?? '';
    heads.add(`${h} ← ${want || '—'}`, got === want ? 'right' : got ? 'false' : 'miss');
  }
  const tables = aspect('جدول چسبانده یک مورد می‌ماند');
  for (const [t, n] of TABLES) tables.add(t.split('\n')[0], groupLines(t).length === n ? 'right' : 'false');
  const questions = aspect('سؤال‌های شروع فقط در بخش‌هایی که فضا دارد');
  for (const t of ALL_START_TEMPLATES) {
    const tree = templateTree(t);
    const ids = new Set(tree.map((x) => x.id));
    for (const p of ['personal', 'work', 'project', 'other'] as const) questions.add(`${t.id}/${p}`, quickStartQuestions(p, tree, tree[0].id).every((q) => ids.has(q.nodeId)) ? 'right' : 'false');
  }
  const rel = aspect('«وابسته به» فقط با نام بردن («@»)');
  const pool = ['قیمت اشتراک ماهانه', 'قیمت اشتراک سالانه', 'کلاس زبان سارا', 'زمان ارسال تهران'].map((t) => obj(t, { id: t, type: 'Decision' }));
  for (const title of ['قیمت اشتراک دانشجویی', 'کلاس زبان علی', 'زمان ارسال شهرستان', 'تخفیف قیمت اشتراک ماهانه']) rel.add(title, suggestLinks({ text: '', title, objects: pool, relationships: [] }).length === 0 ? 'right' : 'false');
  // the templates' own gaps (1405/09/13): a truth named with the kind of thing alone («بودجه»، «قیمت») never fills a named gap
  // («بودجهٔ سفر»، «قیمت آفر»); the gap's own name does. On main 11 of these labels were one word, and the kind-noun filled them
  const named = aspect('جای خالی قالب‌ها: نام نوع، جای خالی نام‌دار را پر نمی‌کند');
  const seenKeys = new Set<string>();
  for (const sp of LIBRARY_SPECS) for (const r of [...sp.requiredContext, ...sp.suggestedContext]) {
    if (seenKeys.has(r.key)) continue; seenKeys.add(r.key);
    const head = r.label.split(/\s+/)[0].replace(/ٔ$/, '');
    if (head !== r.label) named.add(`${r.label} ← ${head}`, fillsItem(r, obj(head)) ? 'false' : 'right');
    named.add(`${r.label} ← ${r.label}`, fillsItem(r, obj(r.label)) ? 'right' : 'miss');
  }
  const edits = aspect('خط ویرایش‌شدهٔ یادداشت ← همان فکر فقط وقتی همان‌جا ویرایش شده');
  for (const [b, a, oldText, want, why] of NOTE_EDITS) {
    const got = takes(b, a, oldText);
    edits.add(why, got === want ? 'right' : got ? 'false' : 'miss');
  }
  return { code: 'B11', name: 'پیش‌فرض‌ها و پیوندها', aspects: [gaps, links, heads, tables, questions, rel, named, edits] };
}
