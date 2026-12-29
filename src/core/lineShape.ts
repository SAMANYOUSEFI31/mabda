/**
 * What one line of a text is: a fence, a row of a table, a heading, an item. Each of these shapes was written again in up to seven
 * files, so a correction reached some readers and not the others. Only shapes that were the same, letter for letter, are here: a
 * reader that means something else (a line that is already trimmed, a note's own markers) keeps its own and says why beside it.
 * Cells of a table row: `tableRow.ts`.
 */

/** m[1] = the mark, m[2] = the name after it. Words between three marks in one line («```کد```») are not a block */
const FENCE_LINE = /^\s*(`{3,}(?!.*`)|~{3,})\s*(.*?)\s*$/;
/** where a line stands: it opens a block of code, is inside one, closes it, or null = ordinary text */
export type FencePart = 'open' | 'in' | 'close' | null;

/**
 * Reads a text line by line and says where its code is, by the rule Markdown itself has: a block ends only at the mark that opened it
 * (as long or longer, nothing after it), so «~~~» inside «```» is a line of code. Turning a switch at every mark took the first such line
 * for the end, and what followed was read the wrong way round. A block never closed runs to the end, as it is drawn on the page.
 */
export function fenceReader(): (line: string) => FencePart {
  let mark: string | null = null;
  return (line) => {
    const m = FENCE_LINE.exec(line);
    if (mark === null) { if (!m) return null; mark = m[1]; return 'open'; }
    if (!m || m[2] || m[1][0] !== mark[0] || m[1].length < mark.length) return 'in';
    mark = null;
    return 'close';
  };
}

/** the same for a whole text that is being CUT into items: there a mark that is never closed (its end was lost in copying) is an ordinary
 *  line, or every item after it would be lost in one block */
export function closedFences(lines: readonly string[]): FencePart[] {
  const marks = lines.map((l) => FENCE_LINE.exec(l));
  // per line and mark, the longest end still to come: a block opened here is closed only if one is long enough
  const ends: Array<Record<string, number>> = [];
  let below: Record<string, number> = {};
  for (let i = lines.length - 1; i >= 0; i--) {
    ends[i] = below;
    const m = marks[i];
    if (m && !m[2] && m[1].length > (below[m[1][0]] ?? 0)) below = { ...below, [m[1][0]]: m[1].length };
  }
  const read = fenceReader();
  let inside = false;
  return lines.map((line, i) => {
    const m = marks[i];
    if (!inside && m && m[1].length > (ends[i][m[1][0]] ?? 0)) return null;
    const part = read(line);
    inside = part === 'open' || part === 'in';
    return part;
  });
}

/** a text that is one block of code from its first line to its last, without the block (some chat tools copy an answer that way) */
export function unwrapFence(text: string): string {
  const m = text.trim().match(/^(`{3,}|~{3,})[a-zA-Z]*[ \t]*\r?\n([\s\S]*?)\r?\n\1$/);
  return m ? m[2] : text;
}

/** «| … | … |» */
export const TABLE_LINE = /^\s*\|.*\|\s*$/;

/** «## عنوان ##»: m[1] = its marks, m[2] = its words */
export const HEADING_LINE = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;

/** an item of a list as people type and paste it: «- », «• », «– », «۱. », «1) », with a half-space or a direction mark before it */
export const TYPED_ITEM = /^[\s\u200c\u200f\u200e]*(?:[-*•–—]|[\d۰-۹٠-٩]+[.)])\s+/;

/** one option under an open decision: «- …» or «گزینه ۲: …» */
export const OPTION_LINE = /^[\s\u200c\u200f]*(?:[-*•–—]|گزینه\s*[\d۰-۹٠-٩]*\s*[:：])\s*/;
