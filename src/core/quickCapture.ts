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
 * the words of a text in their order, as one spelling: the fold already makes «ي/ی»، «ك/ک»، digits, diacritics and a half-space the
 * same; here a plural suffix written apart, with a half-space or joined («کتاب‌ها / کتاب ها / کتابها») is glued back to its word, so
 * the three spellings of one word are one word. Nothing else is touched: no word is dropped and none is cut, so «پنجشنبه» and
 * «پنجشنبه‌ها» (this Thursday, every Thursday), a negation, «یا» against «و», or another number are never «the same words».
 */
const SUFFIX = new Set(['ها', 'های', 'هایی', 'هایش', 'هایمان']);
/** «دوشنبه‌هاست» is «دوشنبه‌ها است» written short (the copula after «ها»): one more spelling of the same words */
const seq = (text: string): string[] => normalizeForDuplicate(text).replace(/[^\p{L}\p{N} ]/gu, ' ').split(' ').filter(Boolean)
  .flatMap((w) => (w === 'هاست' ? ['ها', 'است'] : [w]))
  .reduce<string[]>((out, w) => { if (SUFFIX.has(w) && out.length) out[out.length - 1] += w; else out.push(w); return out; }, []);
const eqArr = (a: string[], b: string[]) => a.length === b.length && a.every((w, i) => w === b[i]);

/**
 * Do two texts SAY the same thing? Only when they are the same words in the same order, once the writing is folded to one spelling.
 * That is a fact about the TEXT, true in any language, so the hint that rests on it («همین را پیش‌تر نوشته‌ای») is never wrong.
 * Until 2026-12-01 a sentence with one phrase moved («از فردا ساعت ۷ / ساعت ۷ از فردا») counted too: a model of Persian word order
 * with a list of prepositions. That list could not tell a phrase from a possessive: «کتاب علی را به سارا داد» (he gave Ali's book
 * to Sara) and «کتاب را علی به سارا داد» (Ali gave the book to Sara) are one move apart and say different things (bench B2). Which
 * reorderings keep a meaning is a question of meaning, which rules cannot answer without exceptions; a moved phrase is now simply
 * not called the same (a missed hint, never a wrong one).
 */
export function sameStatement(a: string, b: string): boolean {
  const x = seq(a), y = seq(b);
  return x.length > 0 && eqArr(x, y);
}

/** the meaningful words (prepositions and «را/که/این» out): how many there are, for the three-word floor of a hint */
const meaningful = (text: string) => [...titleTokens(normalizeForDuplicate(text))].filter((w) => !SUFFIX.has(w) && w !== 'است').length;

/**
 * «همین واژه‌ها را پیش‌تر نوشته‌ای» بدون هیچ مدل: همان جمله (`sameStatement`: همان واژه‌ها به همان ترتیب) و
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
