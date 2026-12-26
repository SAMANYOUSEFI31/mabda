/**
 * Does a text NAME something: a section («سفر شمال») or an item of hers («قرص آهن»)? The whole name, its words next to each other and
 * in the same order, each a whole word of the text. Shared words are no evidence: «ساعت»، «ماه»، «شروع» are in every text, and on
 * texts the rule was not written on 19 of 63 sections offered from shared words were wrong (decisions §۱۱۰). No threshold, no word list.
 *   - the character fold of every matcher (persianFold); a half-space and a space are the same («راه‌پله / راه پله»)
 *   - a name never starts or ends inside a compound («قیمت» is not named by «قیمت‌گذاری»), but an ending written after a half-space is
 *     the same word («مشتری‌ها»، «خانه‌ام»): a closed set of grammar, not of subjects
 *   - punctuation ends a name: «شهر، کتاب» does not say «شهر کتاب»
 * Pure.
 */
import { persianFold } from './persianFold';

/** plural, indefinite and possessive endings, folded: what may follow a word after a half-space and leave it the same word */
const ENDING = new Set(['ها', 'های', 'هایی', 'هایم', 'هایت', 'هایش', 'هایمان', 'هایتان', 'هایشان', 'ی', 'ای', 'ام', 'ات', 'اش', 'مان', 'تان', 'شان', 'مون', 'تون', 'شون', 'اند']);

interface Part { t: string; /** opens a word */ first: boolean; /** closes a word, or only endings follow it in that word */ last: boolean }

function parts(text: string): Part[] {
  const out: Part[] = [];
  for (const chunk of text.split(/[^\p{L}\p{N}\p{M}\u200c\u200e\u200f\u0640\s]+/u)) {
    for (const word of chunk.split(/[^\S\u200c]+/)) {
      const p = word.split('\u200c').map((x) => persianFold(x).trim()).filter(Boolean);
      let end = p.length;
      while (end > 1 && ENDING.has(p[end - 1])) end--;
      p.slice(0, end).forEach((t, i) => { if (!(t === 'ی' && i === 0)) out.push({ t, first: i === 0, last: i === end - 1 }); });
    }
    out.push({ t: '', first: true, last: true }); // a break: no name crosses punctuation
  }
  return out;
}

/** a text prepared once for many names */
export type NamedText = { has(name: string): boolean };
export function namedText(text: string): NamedText {
  const hay = parts(text);
  return {
    has(name) {
      const want = parts(name).filter((p) => p.t).map((p) => p.t);
      if (!want.length) return false;
      return hay.some((p, i) => p.first && want.every((w, k) => hay[i + k]?.t === w) && hay[i + want.length - 1].last);
    },
  };
}

/** how many words a name has (the longer of two names says more about where a text belongs) */
export const nameLength = (name: string): number => parts(name).filter((p) => p.t).length;
