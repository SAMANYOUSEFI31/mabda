/**
 * The cells of one row of a Markdown table, and how a cell is written into one. Every reader and writer of a table goes through here:
 * four readers used to cut a row each in its own way, and the one of «وارد کردن» lost a value when a cell held a pipe (decisions §۱۶۰).
 *
 * The rule is the one the screen draws by (GFM): a pipe divides, also inside code, unless a backslash stands before it; a backslash that
 * is itself escaped (`\\`) does not count. An empty cell keeps its place, so the cells still stand under their columns.
 */

/** the cells, trimmed, each pipe of a cell's own as «|» */
export function rowCells(row: string): string[] {
  const text = row.trim();
  const cells: string[] = [];
  let cell = '';
  for (let i = text.startsWith('|') ? 1 : 0; i < text.length; i++) {
    const next = text[i + 1];
    if (text[i] === '\\' && (next === '|' || next === '\\')) { cell += next === '|' ? '|' : '\\\\'; i++; }
    else if (text[i] === '|') { cells.push(cell.trim()); cell = ''; }
    else cell += text[i];
  }
  // what is left after the last divider: nothing when the row closes with a pipe
  if (cell.trim() || !cells.length) cells.push(cell.trim());
  return cells;
}

/** a text as one cell: on one line, its own pipes escaped (a backslash before a pipe too, or the pair would divide the row) */
export const cellText = (s: string): string => s.replace(/\s*\n\s*/g, ' ').replace(/(\\*)\|/g, '$1$1\\|').trim();
