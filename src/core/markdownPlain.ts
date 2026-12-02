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
    if (/^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/.test(l)) continue; // a table's rule line
    if (/^\|.*\|$/.test(l)) l = l.slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim()).filter(Boolean).join('، ');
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
