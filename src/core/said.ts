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

/**
 * Her words, shortened: always between two words and always with «…», so a name read aloud or in a list never ends in half a word and
 * never looks whole when it is not. A single word longer than the room is cut where the room ends.
 */
export function clipWords(text: string, max: number): string {
  const one = text.replace(/\s+/g, ' ').trim();
  if (one.length <= max) return one;
  const room = one.slice(0, max - 1);
  const end = one[max - 1] === ' ' ? room.length : room.lastIndexOf(' ');
  return `${(end > 0 ? room.slice(0, end) : room).replace(/[\s،,؛:]+$/, '')}…`;
}

export const saidText = (s: Said): string => s.map((p) => (typeof p === 'string' ? p : joinNames(p.names))).join('');

/** cut to `n` letters, the mark included, wherever the cut falls: for a title kept as data; what a person reads is cut by `clipWords` */
export const clip = (s: string, n = 80): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
