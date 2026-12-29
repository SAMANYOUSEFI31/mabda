/**
 * What one line of a text is: a fence, a row of a table, a heading, an item. Each of these shapes was written again in up to seven
 * files, so a correction reached some readers and not the others. Only shapes that were the same, letter for letter, are here: a
 * reader that means something else (a line that is already trimmed, a note's own markers) keeps its own and says why beside it.
 * Cells of a table row: `tableRow.ts`.
 */

/** «```» or «~~~»: a block of code opens or closes; m[1] = which of the two */
export const FENCE_LINE = /^\s*(```|~~~)/;

/** «| … | … |» */
export const TABLE_LINE = /^\s*\|.*\|\s*$/;

/** «## عنوان ##»: m[1] = its marks, m[2] = its words */
export const HEADING_LINE = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;

/** an item of a list as people type and paste it: «- », «• », «– », «۱. », «1) », with a half-space or a direction mark before it */
export const TYPED_ITEM = /^[\s\u200c\u200f\u200e]*(?:[-*•–—]|[\d۰-۹٠-٩]+[.)])\s+/;

/** one option under an open decision: «- …» or «گزینه ۲: …» */
export const OPTION_LINE = /^[\s\u200c\u200f]*(?:[-*•–—]|گزینه\s*[\d۰-۹٠-٩]*\s*[:：])\s*/;
