/**
 * One line of a note as it READS (decisions §۱۳۲): the stored text is never touched, and a note stays one line = one row, so every line
 * keeps its own «⋯». Only what stands at the start of a line is read: a heading, a list item. Pairs of `**` are strong words.
 */
import { formatNumber, toLatinDigits } from '../ui/format';

export type NoteLineShape =
  | { kind: 'text'; text: string }
  | { kind: 'heading'; level: number; text: string }
  /** `marker` is what stands before the words («•», «۲.» or «2.»), `depth` how far it is indented (0–2) */
  | { kind: 'item'; marker: string; depth: number; dir: 'rtl' | 'ltr'; text: string };

const RTL_LETTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
/** the direction a line is laid out in: its first letter's, as `unicode-bidi: plaintext` aligns it; no letters = the page's (rtl) */
export const lineDir = (text: string): 'rtl' | 'ltr' => {
  const first = /\p{L}/u.exec(text)?.[0];
  return !first || RTL_LETTER.test(first) ? 'rtl' : 'ltr';
};

const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const ITEM = /^([ \t]*)(?:([-*+•])|([0-9۰-۹٠-٩]{1,9})[.)])[ \t]+(.*)$/;

export function noteLineShape(line: string): NoteLineShape {
  const h = HEADING.exec(line);
  if (h?.[2]) return { kind: 'heading', level: h[1].length, text: h[2] };
  const m = ITEM.exec(line);
  // a mark with no words after it is only what she typed so far: shown as it is
  if (!m || !m[4].trim()) return { kind: 'text', text: line };
  const indent = m[1].replace(/\t/g, '  ').length;
  const dir = lineDir(m[4]);
  // a number is written in the script of its own line
  const number = m[3] && Number(toLatinDigits(m[3]));
  return {
    kind: 'item',
    marker: m[2] ? '•' : `${dir === 'rtl' ? formatNumber(number as number) : String(number)}.`,
    dir,
    depth: Math.min(2, Math.floor(indent / 2)),
    text: m[4],
  };
}

/** the line cut into plain and strong runs; an unpaired `**` stays as written */
export function strongRuns(text: string): Array<{ text: string; strong: boolean }> {
  return text.split(/(\*\*(?=\S)[^*\n]+?(?<=\S)\*\*)/).filter(Boolean)
    .map((part) => (/^\*\*[^*]+\*\*$/.test(part) ? { text: part.slice(2, -2), strong: true } : { text: part, strong: false }));
}
