/**
 * A sentence that names things («… دیگر به «کارگاه»، «جلسه‌ها» و ۳ مورد دیگر نمی‌رسد»). The engine never cuts the list: it hands
 * the names whole, and the screen says a few with «و N مورد دیگر» as the way to the rest (components/shared/Names, §۷۸: a count
 * with no way to its items made her guess). `saidText` is the same sentence with every name, for tests and plain text. Pure.
 */
export type SaidPart = string | { names: string[] };
export type Said = SaidPart[];

/** «الف»، «ب» و «ج»: the one way a list of names is joined, on screen (Names) and in plain text */
export function joinNames(names: string[], quote = true): string {
  const q = names.map((n) => (quote ? `«${n}»` : n));
  return q.length <= 1 ? q.join('') : `${q.slice(0, -1).join('، ')} و ${q[q.length - 1]}`;
}

export const saidText = (s: Said): string => s.map((p) => (typeof p === 'string' ? p : joinNames(p.names))).join('');
