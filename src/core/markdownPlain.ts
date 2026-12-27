import { formatNumber } from '../ui/format';

const TABLE_RULE = /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/;
const cells = (row: string): string[] => row.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim()).filter(Boolean);

/**
 * The words of a Markdown text without its marks, for the places that show a text in one or two clamped lines (a table row, a
 * card's excerpt, «آخرین فکرها»). Rendering Markdown there would put a table or a heading inside a one-line slot; showing it raw put
 * `|`, `###`, `**` and `[…](https://…)` in front of the person. So the excerpt keeps what the text says, in order: a heading's words,
 * a list item's words, a table's cells («،» between cells, rows as lines), a link's words.
 */
export function markdownPlain(md: string): string {
  const out: string[] = [];
  let fence = false;
  for (const raw of md.replace(/\r/g, '').split('\n')) {
    if (/^\s*(```|~~~)/.test(raw)) { fence = !fence; continue; }
    if (fence) { if (raw.trim()) out.push(raw.trim()); continue; }
    let l = raw.trim();
    if (!l) { out.push(''); continue; }
    if (TABLE_RULE.test(l)) continue; // a table's rule line
    if (/^\|.*\|$/.test(l)) l = cells(l).join('، ');
    l = l
      .replace(/^(?:>\s?)+/, '')
      .replace(/^#{1,6}\s+/, '')
      .replace(/^(?:[-*+•]|\d{1,9}[.)])\s+/, '')
      .replace(/!?\[([^\]\n]*)\]\((?:[^()\s]|\([^()\s]*\))+\)/g, '$1')
      .replace(/\*\*([^*\n]+)\*\*|__([^_\n]+)__/g, '$1$2')
      .replace(/`([^`\n]+)`/g, '$1')
      .replace(/\\([|*_`#[\]\\])/g, '$1');
    out.push(l);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * The same words for a GLANCE: one to three clamped lines, a card on the canvas, a closed row. There a table's cells in a row read as a
 * broken sentence («بخش، برنامه، هزینه، حمل، قطار، …») and hide that it is a table at all. So the words around it stay and the table says
 * what it is: «جدول ۵ ردیفی: بخش، برنامه، هزینه», its columns telling what is in it. The table itself is where the text is read whole
 * (decisions §۱۲۱). Search and the pieces of an output need every cell: they read `markdownPlain`.
 */
export const markdownExcerpt = (md: string): string => markdownPlain(sayTables(md));

/** a text with each of its tables said in one line; the rest as it is written */
export function sayTables(md: string): string {
  const lines = md.replace(/\r/g, '').split('\n');
  const out: string[] = [];
  let fence = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) fence = !fence;
    const rule = lines[i + 1]?.trim() ?? '';
    if (fence || !lines[i].includes('|') || !rule.includes('|') || !TABLE_RULE.test(rule)) { out.push(lines[i]); continue; }
    const columns = cells(lines[i]);
    let end = i + 2;
    while (end < lines.length && lines[end].includes('|')) end++;
    const rows = end - i - 2;
    out.push(`جدول${rows ? ` ${formatNumber(rows)} ردیفی` : ''}${columns.length ? `: ${columns.join('، ')}` : ''}`);
    i = end - 1;
  }
  return out.join('\n');
}
