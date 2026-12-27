/**
 * A sentence that names things («… دیگر به «کارگاه»، «جلسه‌ها» و ۳ مورد دیگر نمی‌رسد»). The engine never cuts the list: it hands
 * the names whole, and the screen says a few with «و N مورد دیگر» as the way to the rest (components/shared/Names, §۷۸: a count
 * with no way to its items made her guess). `saidText` is the same sentence with every name, for tests and plain text. Pure.
 *
 * Names she wrote, listed (decisions §۱۱۱): the edge of each name must be visible, because a name may hold a «و» of its own («برند و
 * پیام»). In a sentence the guillemets are the edge; in a quiet list the comma is, so «و» never joins bare names. These two
 * functions are the only places a list of names is joined (said.test.ts reads the source for others).
 */
export type SaidPart = string | { names: string[] };
export type Said = SaidPart[];

/** in a sentence: «الف»، «ب» و «ج» (`last`: «یا» for a choice) */
export function joinNames(names: string[], last: 'و' | 'یا' = 'و'): string {
  return joinMarked(names.map((n) => `«${n}»`), last);
}

/** the same, for names whose edges are already marked because each says what it is: تصمیم باز «الف» و سؤال «ب» */
export function joinMarked(q: string[], last: 'و' | 'یا' = 'و'): string {
  return q.length <= 1 ? q.join('') : `${q.slice(0, -1).join('، ')} ${last} ${q[q.length - 1]}`;
}

/** in a quiet list (the facts beside an item, «برچسب: …»): الف، ب، ج. Where a name holds a separator itself, all of them take guillemets */
export function listNames(names: string[]): string {
  return (names.some((n) => /[،,؛]/.test(n)) ? names.map((n) => `«${n}»`) : names).join('، ');
}

export const saidText = (s: Said): string => s.map((p) => (typeof p === 'string' ? p : joinNames(p.names))).join('');
