/**
 * «ثبت سریع»: قاعده‌های قطعی و خالصِ پشت پنجرهٔ ثبت سریع. هیچ AI و هیچ مسیر ذخیرهٔ موازی نیست؛ ذخیره از همان
 * مسیر «فکر تازه» (handleSaveThought / handleSaveThoughts ← یادداشت ← فکر) می‌گذرد.
 *
 * - `normalizeForDuplicate`: نرمال‌سازی ساده برای مقایسهٔ «دقیقاً یکسان» (یی/کاف عربی، نیم‌فاصله، اعراب، رقم، فاصله‌ها، نشانهٔ نوع).
 * - `findExactDuplicate`: آیا همین متن پیش‌تر ثبت شده؟ فقط یکسانیِ کامل پس از نرمال‌سازی؛ شباهت معنایی اینجا نیست
 *   (آن را فقط نقطهٔ اتصال `duplicate` در suggestionSlots می‌دهد و تا لایهٔ هوش خاموش است هیچ اثری ندارد).
 * - `defaultSectionFor`: بخش پیش‌فرض ثبت سریع = بخشی که کاربر همین الان در آن است؛ وگرنه «تازه‌ها» (بدون جا).
 */
import type { ContextObject, Thought, TreeNode } from '../types';
import { normalizeFa, titleTokens } from './contextEngine';

const DIGITS: Record<string, string> = { '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9', '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9' };

/** نشانهٔ نوع ([ایده] …) و `\` پایان خط (اتصال خط‌های یک فکر) از متن مقایسه کنار می‌روند */
export function normalizeForDuplicate(text: string): string {
  return normalizeFa(
    text
      .replace(/\r/g, '')
      .replace(/^\s*\[[^\]]{1,20}\]\s*/, '')
      .replace(/\\[ \t]*(\n|$)/g, ' ')
      .replace(/[ـ‏‎]/g, '') // کشیده و نشانه‌های جهت
      .replace(/[۰-۹٠-٩]/g, (d) => DIGITS[d] ?? d),
  );
}

export interface ExactDuplicate { kind: 'thought' | 'object'; id: string; text: string }

/** فکرهای باز و دانش‌های فعال؛ حل‌شده/بایگانی‌شده «تکراری» حساب نمی‌شوند. متن خیلی کوتاه هرگز تکراری حساب نمی‌شود. */
export function findExactDuplicate(text: string, thoughts: Thought[], objects: ContextObject[]): ExactDuplicate | null {
  const key = normalizeForDuplicate(text);
  if (key.replace(/\s/g, '').length < 2) return null;
  for (const t of thoughts) {
    if (t.status !== 'open') continue;
    if (normalizeForDuplicate(t.text) === key) return { kind: 'thought', id: t.id, text: t.text };
  }
  for (const o of objects) {
    if (o.status === 'Archived' || o.status === 'Superseded') continue;
    if (normalizeForDuplicate(o.content) === key || normalizeForDuplicate(o.title) === key) return { kind: 'object', id: o.id, text: o.title };
  }
  return null;
}

/**
 * the words of a text in their order, with the bits of Persian grammar that do not change what is said left out: the plural «ها /
 * های» and the copula «است» written apart or with a half-space («دوشنبه‌هاست» = «دوشنبه ها است»; the fold turns a half-space into a
 * space). Nothing is cut off a word (a suffix rule would make «تنها» «تن» and «درست» «در»); «نیست»، «یا»، numbers and every other
 * word stay, so a negation, «یا» against «و», or another number is never «the same words».
 */
const GRAMMAR = new Set(['است', 'ها', 'های', 'هاست', 'هایی', 'هایش', 'هایمان']);
const seq = (text: string): string[] => normalizeForDuplicate(text).replace(/[^\p{L}\p{N} ]/gu, ' ').split(' ').filter((w) => w && !GRAMMAR.has(w));
/** the words that move with their phrase in Persian: a preposition opens a phrase («از شنبه»، «برای سارا»), «را» closes the object */
const PREP = new Set(['از', 'به', 'با', 'در', 'برای', 'تا', 'بر', 'بی', 'جز', 'مثل', 'روی', 'زیر', 'کنار', 'درباره', 'دربارهٔ', 'توی', 'سر']);
const JOIN = new Set(['و', 'یا']);
const eqArr = (a: string[], b: string[]) => a.length === b.length && a.every((w, i) => w === b[i]);

/**
 * Do two texts SAY the same thing (not merely use the same words)? The same words in the same order — or the same sentence with ONE
 * whole phrase moved, the way Persian moves a phrase without changing what it says: a phrase that opens with a preposition («از
 * فردا»، «برای سارا»، «در تلگرام») or an object closed by «را» («گزارش را»). Swapping who does what to whom keeps every word and
 * changes the claim («سارا مدیر علی است / علی مدیر سارا است»، «از تهران به شیراز / از شیراز به تهران»، «تخفیف ۱۰ درصد بالای ۵
 * میلیون / ۵ درصد بالای ۱۰ میلیون»); a set of words called those «the same» (bench B2). A phrase is never cut through «و / یا».
 */
export function sameStatement(a: string, b: string): boolean {
  const x = seq(a), y = seq(b);
  if (!x.length || x.length !== y.length) return false;
  if (eqArr(x, y)) return true;
  // the multiset must match before any move is tried
  if ([...x].sort().join(' ') !== [...y].sort().join(' ')) return false;
  for (let i = 0; i < x.length; i++) for (let j = i + 1; j <= x.length; j++) {
    const block = x.slice(i, j);
    const phrase = PREP.has(block[0]) || block[block.length - 1] === 'را';
    if (!phrase || JOIN.has(block[block.length - 1]) || JOIN.has(x[j] ?? '') || JOIN.has(x[i - 1] ?? '')) continue;
    const rest = [...x.slice(0, i), ...x.slice(j)];
    for (let k = 0; k <= rest.length; k++) {
      if (k === i) continue;
      if (eqArr([...rest.slice(0, k), ...block, ...rest.slice(k)], y)) return true;
    }
  }
  return false;
}

/** the meaningful words (prepositions and «را/که/این» out): how many there are, for the three-word floor of a hint */
const meaningful = (text: string) => [...titleTokens(normalizeForDuplicate(text))].filter((w) => !GRAMMAR.has(w)).length;

/**
 * «همین واژه‌ها را پیش‌تر نوشته‌ای» بدون هیچ مدل: همان جمله (`sameStatement`: همان واژه‌ها به همان ترتیب، یا با یک عبارتِ جابه‌جاشده) و
 * دست‌کم سه واژهٔ معنادار. «شباهت» (سه‌چهارم واژه‌ها مشترک) کنار رفت: «۲۰ میلیون / ۳۰ میلیون»، «دفتر تهران / دفتر شیراز»،
 * «ناراضی‌اند / ناراضی نیستند» را تکراری می‌خواند (heuristicFixtures.ts)؛ یک «شاید» که اغلب غلط است، اعتماد را می‌برد.
 * فقط یک اشاره است؛ چیزی را نمی‌بندد.
 */
export function findNearDuplicate(text: string, thoughts: Thought[], objects: ContextObject[]): ExactDuplicate | null {
  if (meaningful(text) < 3 || findExactDuplicate(text, thoughts, objects)) return null;
  for (const t of thoughts) if (t.status === 'open' && sameStatement(text, t.text)) return { kind: 'thought', id: t.id, text: t.text };
  for (const o of objects) {
    if (o.status === 'Archived' || o.status === 'Superseded') continue;
    if (sameStatement(text, o.content) || sameStatement(text, o.title)) return { kind: 'object', id: o.id, text: o.title };
  }
  return null;
}

/** بخش فعلی اگر هنوز در درخت هست؛ وگرنه '' یعنی «تازه‌ها» (جا بعداً مشخص می‌شود) */
export function defaultSectionFor(currentNodeId: string | null | undefined, nodes: TreeNode[]): string {
  return currentNodeId && nodes.some((n) => n.id === currentNodeId) ? currentNodeId : '';
}

/** رویدادی که هر جای برنامه (مثلاً پالت فرمان) برای باز کردن ثبت سریع می‌فرستد */
export const QUICK_CAPTURE_EVENT = 'mabda:quick-capture';
export function requestQuickCapture(text?: string): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(QUICK_CAPTURE_EVENT, { detail: { text } }));
}
