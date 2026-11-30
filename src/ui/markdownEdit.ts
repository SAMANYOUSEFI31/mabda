/**
 * Structure for a plain text box, written as clean Markdown (docs/ux/decisions.md §۶۱).
 *
 * The box stays a native <textarea> (the Persian keyboards of iOS and Android, `@` names and the per-line direction keep working
 * as they are); these pure functions only say WHAT to replace. The caller applies the replacement through the browser's own
 * editing (`document.execCommand('insertText')`), so ⌘Z / Ctrl+Z undoes it like typing.
 *
 *  · `formatEdit`  heading / bullet / number / quote / bold / code / link / table / indent for the lines or the words selected
 *                  (a second press of a toggle takes it away) — the set of GitHub's comment box, refined (decisions.md §۶۲)
 *  · `listEnter`   after Enter inside a list item or a quote: the next marker, or, on an empty one, the end of the list
 *  · `pasteLink`   a URL pasted over selected words makes them a link (GitHub); `tableMarkdown` a table copied from a spreadsheet
 */

export type FormatOp = 'heading' | 'subheading' | 'bullet' | 'number' | 'quote' | 'bold' | 'code' | 'link' | 'table' | 'indent' | 'outdent';
type LineOp = 'heading' | 'subheading' | 'bullet' | 'number';

/** replace text[from, to) with `insert`, then select [selStart, selEnd) in the NEW text */
export interface TextEdit { from: number; to: number; insert: string; selStart: number; selEnd: number }

/**
 * Two levels of heading inside a text, as in Apple Notes (Heading · Subheading): «تیتر» `###` on the bar and «زیرتیتر» `####` under
 * «⋯». A truth sits under its own title and its section's: two levels inside it are enough for a long truth, and six (Word's list)
 * would hand a short card a document's hierarchy. Shown relative to each other, always under the item's title (MarkdownImpl), and
 * nested under the item's heading in the reading document (contextMarkdown.nestHeadings). A pasted `#`…`######` is kept as written.
 */
export const HEADING = '### ';
export const SUBHEADING = '#### ';
const headMark = (op: LineOp) => (op === 'subheading' ? SUBHEADING : HEADING);
const isHead = (op: LineOp) => op === 'heading' || op === 'subheading';

// the marker at the start of a line: indentation, then a heading, a bullet or a number (ASCII digits: CommonMark reads only those)
const PREFIX = /^([ \t]*)(#{1,6}[ \t]+|[-*+•][ \t]+|\d{1,9}[.)][ \t]+)?/;
const kindOf = (marker: string | undefined): LineOp | null =>
  !marker ? null : marker.startsWith('#') ? 'heading' : /^\d/.test(marker) ? 'number' : 'bullet';

/** the start of the line `i` is on, and the end of the line `j` is on (a selection that ends right after a line break stops before it) */
function lineSpan(text: string, start: number, end: number): [number, number] {
  const from = text.lastIndexOf('\n', start - 1) + 1;
  const last = end > start && text[end - 1] === '\n' ? end - 1 : end;
  const nl = text.indexOf('\n', last);
  return [from, nl === -1 ? text.length : nl];
}

function lineFormat(op: LineOp, text: string, start: number, end: number): TextEdit {
  const [from, to] = lineSpan(text, start, end);
  const lines = text.slice(from, to).split('\n');
  const parts = lines.map((l) => { const m = PREFIX.exec(l)!; return { indent: m[1], marker: m[2] ?? '', body: l.slice(m[0].length) }; });
  // only one line, and it is empty: the marker is written so she can start the item there
  const single = lines.length === 1;
  const counted = parts.filter((p) => single || p.body.trim() || p.marker);
  // a second press takes it away; a heading of another level becomes this one
  const off = counted.length > 0 && counted.every((p) => (isHead(op) ? p.marker.trim() === headMark(op).trim() : kindOf(p.marker) === op));
  let n = 0;
  const next = parts.map((p) => {
    if (!single && !p.body.trim() && !p.marker) return p.indent + p.body;
    if (off) return p.indent + p.body;
    n += 1;
    // a heading has no indentation (an indented `###` is not a heading in Markdown)
    if (isHead(op)) return headMark(op) + p.body;
    return p.indent + (op === 'bullet' ? '- ' : `${n}. `) + p.body;
  });
  const insert = next.join('\n');
  if (single) {
    // the caret keeps its place in the words: it moves by what the marker added or took
    const delta = insert.length - lines[0].length;
    const bodyStart = from + (insert.length - parts[0].body.length);
    const at = (x: number) => Math.max(bodyStart, x + delta);
    return { from, to, insert, selStart: at(start), selEnd: at(end) };
  }
  return { from, to, insert, selStart: from, selEnd: from + insert.length };
}

const isSpace = (c: string | undefined) => c === undefined || /\s/.test(c);

/** bold (`**`) or inline code (`` ` ``) around the selected words, or the word under the caret; a second press takes it away */
function wrapFormat(text: string, start: number, end: number, mark: string): TextEdit {
  const k = mark.length;
  // no selection: the word under the caret, or an empty pair to type into
  if (start === end) {
    let a = start, b = start;
    while (a > 0 && !isSpace(text[a - 1])) a -= 1;
    while (b < text.length && !isSpace(text[b])) b += 1;
    if (a === b) return { from: start, to: start, insert: mark + mark, selStart: start + k, selEnd: start + k };
    const word = text.slice(a, b);
    if (word.length > 2 * k && word.startsWith(mark) && word.endsWith(mark)) {
      return { from: a, to: b, insert: word.slice(k, -k), selStart: Math.max(a, start - k), selEnd: Math.max(a, start - k) };
    }
    return { from: a, to: b, insert: `${mark}${word}${mark}`, selStart: start + k, selEnd: start + k };
  }
  // spaces at the edges stay outside (`** a**` is not bold in Markdown)
  let a = start, b = end;
  while (a < b && isSpace(text[a])) a += 1;
  while (b > a && isSpace(text[b - 1])) b -= 1;
  if (a === b) return { from: start, to: end, insert: text.slice(start, end), selStart: start, selEnd: end };
  // already marked around it, or inside it: a second press takes it away
  if (text.slice(a - k, a) === mark && text.slice(b, b + k) === mark) {
    return { from: a - k, to: b + k, insert: text.slice(a, b), selStart: a - k, selEnd: b - k };
  }
  const inner = text.slice(a, b);
  if (inner.length > 2 * k && inner.startsWith(mark) && inner.endsWith(mark)) {
    return { from: a, to: b, insert: inner.slice(k, -k), selStart: a, selEnd: b - 2 * k };
  }
  // neither crosses a line break in Markdown: each line of the selection is marked on its own
  const insert = inner.split('\n').map((l) => {
    const m = /^(\s*)(.*?)(\s*)$/.exec(l)!;
    return m[2] ? `${m[1]}${mark}${m[2]}${mark}${m[3]}` : l;
  }).join('\n');
  // one line: the words stay selected (inside the marks), so a second press finds them and takes the mark away
  if (!inner.includes('\n')) return { from: a, to: b, insert, selStart: a + k, selEnd: a + k + inner.length };
  return { from: a, to: b, insert, selStart: a, selEnd: a + insert.length };
}

/** a line break before / after [from, to) when the text there is not already at an empty line: a block stands on its own */
function blockGaps(text: string, from: number, to: number): [string, string] {
  const before = from === 0 ? '' : text.slice(0, from).endsWith('\n\n') ? '' : text.slice(0, from).endsWith('\n') ? '\n' : '\n\n';
  const rest = text.slice(to);
  const after = !rest ? '' : rest.startsWith('\n\n') ? '' : rest.startsWith('\n') ? '\n' : '\n\n';
  return [before, after];
}

/** several selected lines of code: a fenced block (the lines keep their own direction: MarkdownImpl `pre dir=ltr`) */
function codeFormat(text: string, start: number, end: number): TextEdit {
  if (!text.slice(start, end).includes('\n')) return wrapFormat(text, start, end, '`');
  const [from, to] = lineSpan(text, start, end);
  const body = text.slice(from, to);
  const fenced = /^```[^\n]*\n([\s\S]*)\n```$/.exec(body);
  if (fenced) return { from, to, insert: fenced[1], selStart: from, selEnd: from + fenced[1].length };
  const insert = `\`\`\`\n${body}\n\`\`\``;
  return { from, to, insert, selStart: from + 4, selEnd: from + 4 + body.length };
}

/** `> ` before each selected line (a second press takes it away); an empty line after, or the next line would join the quote */
function quoteFormat(text: string, start: number, end: number): TextEdit {
  const [from, to] = lineSpan(text, start, end);
  const lines = text.slice(from, to).split('\n');
  const full = lines.filter((l) => l.trim());
  const off = full.length > 0 && full.every((l) => /^\s*>/.test(l));
  if (off) {
    const insert = lines.map((l) => l.replace(/^(\s*)> ?/, '$1')).join('\n');
    const delta = insert.length - (to - from);
    return lines.length === 1
      ? { from, to, insert, selStart: Math.max(from, start + delta), selEnd: Math.max(from, end + delta) }
      : { from, to, insert, selStart: from, selEnd: from + insert.length };
  }
  const body = lines.map((l) => (l.trim() ? `> ${l}` : '>')).join('\n');
  const single = lines.length === 1;
  const quoted = single && !lines[0].trim() ? '> ' : body;
  // the next line, if it has words and is not quoted itself, would be read as part of the quote: an empty line keeps it out
  const nextLine = text.slice(to + 1).split('\n')[0];
  const after = to < text.length && nextLine.trim() && !/^\s*>/.test(nextLine) ? '\n' : '';
  const insert = quoted + after;
  if (single) return { from, to, insert, selStart: start + 2, selEnd: end + 2 };
  return { from, to, insert, selStart: from, selEnd: from + quoted.length };
}

const URL_RE = /^https?:\/\/\S+$/i;
/** the link mark: the words become `[words](https://)` with the address part selected to paste over (GitHub selects its `url`) */
function linkFormat(text: string, start: number, end: number): TextEdit {
  let a = start, b = end;
  if (a === b) { while (a > 0 && !isSpace(text[a - 1])) a -= 1; while (b < text.length && !isSpace(text[b])) b += 1; }
  while (a < b && isSpace(text[a])) a += 1;
  while (b > a && isSpace(text[b - 1])) b -= 1;
  const words = text.slice(a, b);
  // the selection is an address: it becomes the link's target, and the caret waits for its words
  if (URL_RE.test(words)) return { from: a, to: b, insert: `[](${words})`, selStart: a + 1, selEnd: a + 1 };
  const insert = `[${words}](https://)`;
  const at = a + words.length + 3;
  // no words: the caret waits in the brackets for them
  if (!words) return { from: a, to: b, insert, selStart: a + 1, selEnd: a + 1 };
  return { from: a, to: b, insert, selStart: at, selEnd: at + 'https://'.length };
}

/** a 2 × 2 table to fill, on lines of its own, with the first header selected to type over */
export const TABLE_TEMPLATE = '| ستون ۱ | ستون ۲ |\n| --- | --- |\n|  |  |\n|  |  |';
function tableInsert(text: string, start: number, end: number): TextEdit {
  // on an empty line it takes that line; otherwise it comes after the caret's line, never in the middle of a sentence
  const [ls, le] = lineSpan(text, start, end);
  const blank = !text.slice(ls, le).trim();
  const from = blank ? ls : le;
  const [b, a] = blockGaps(text, from, le);
  const insert = b + TABLE_TEMPLATE + a;
  const s = from + b.length + 2;
  return { from, to: le, insert, selStart: s, selEnd: s + 'ستون ۱'.length };
}

const LIST_LINE = /^([ \t]*)([-*+•]|\d{1,9}[.)])([ \t]+)/;
/** every selected line that is a list item (the caret's line when nothing is selected): what Tab / Shift+Tab can move */
export function canIndent(text: string, start: number, end: number): boolean {
  const [from, to] = lineSpan(text, start, end);
  const lines = text.slice(from, to).split('\n').filter((l) => l.trim());
  return lines.length > 0 && lines.every((l) => LIST_LINE.test(l));
}

/**
 * A list item one step in (a sub-item of the one above) or one step out. A step is the width of the parent's marker (`- ` 2,
 * `1. ` 3), which is what CommonMark needs to read it as nested. A numbered item that becomes the first child starts at 1.
 */
function indentFormat(dir: 1 | -1, text: string, start: number, end: number): TextEdit {
  const [from, to] = lineSpan(text, start, end);
  const lines = text.slice(from, to).split('\n');
  const above = text.slice(0, Math.max(0, from - 1)).split('\n').reverse();
  const next = lines.map((l, i) => {
    const m = LIST_LINE.exec(l);
    if (!m) return l;
    const ind = m[1].length;
    const earlier = [...lines.slice(0, i).reverse(), ...above];
    if (dir === 1) {
      const parent = earlier.map((x) => LIST_LINE.exec(x)).find((x) => x && x[1].length <= ind);
      if (!parent || parent[1].length < ind) return l; // nothing above at its level to be the child of
      const step = parent[2].length + parent[3].length;
      const marker = /^\d/.test(m[2]) ? `1${m[2].slice(-1)}` : m[2];
      return ' '.repeat(ind + step) + marker + m[3] + l.slice(m[0].length);
    }
    if (!ind) return l;
    const parent = earlier.map((x) => LIST_LINE.exec(x)).find((x) => x && x[1].length < ind);
    const to0 = parent ? parent[1].length : 0;
    return ' '.repeat(to0) + l.slice(ind);
  });
  const insert = next.join('\n');
  if (lines.length === 1) {
    const delta = insert.length - lines[0].length;
    const bodyStart = from + (LIST_LINE.exec(insert)?.[0].length ?? 0);
    const at = (x: number) => Math.max(bodyStart, x + delta);
    return { from, to, insert, selStart: at(start), selEnd: at(end) };
  }
  return { from, to, insert, selStart: from, selEnd: from + insert.length };
}

/** what a press of one structure button does to the text with [start, end) selected */
export function formatEdit(op: FormatOp, text: string, start: number, end: number): TextEdit {
  const s = Math.max(0, Math.min(start, end, text.length));
  const e = Math.max(0, Math.min(Math.max(start, end), text.length));
  switch (op) {
    case 'bold': return wrapFormat(text, s, e, '**');
    case 'code': return codeFormat(text, s, e);
    case 'quote': return quoteFormat(text, s, e);
    case 'link': return linkFormat(text, s, e);
    case 'table': return tableInsert(text, s, e);
    case 'indent': return indentFormat(1, text, s, e);
    case 'outdent': return indentFormat(-1, text, s, e);
    default: return lineFormat(op, text, s, e);
  }
}

/** which of the four the caret's line (or every selected line) already has: shown as the pressed state of the buttons */
export function activeFormats(text: string, start: number, end: number): Set<FormatOp> {
  const [from, to] = lineSpan(text, start, end);
  const lines = text.slice(from, to).split('\n').filter((l) => l.trim());
  const on = new Set<FormatOp>();
  if (lines.length && lines.every((l) => /^\s*>/.test(l))) { on.add('quote'); return on; }
  // a heading is «تیتر» (`###`) or «زیرتیتر» (`####`); another level (pasted) is neither, so neither control says it is on
  const kinds = lines.map((l) => { const m = PREFIX.exec(l)![2]; const k = kindOf(m); return k !== 'heading' ? k : m!.trim() === '###' ? 'heading' : m!.trim() === '####' ? 'subheading' : null; });
  if (kinds.length && kinds.every((k) => k === kinds[0]) && kinds[0]) on.add(kinds[0]);
  return on;
}

const ITEM = /^([ \t]*)(>|[-*+•]|\d{1,9}[.)])([ \t]+)/;

/**
 * Enter was pressed: `prev` became `next` by ONE line break at `at` (anything else — a paste, a composition, an autocorrection —
 * returns null and nothing is touched). On a list item it continues the list: the same bullet, or the next number. On an EMPTY
 * item it ends the list (Apple Notes, Google Docs, GitHub): the marker goes and the caret is on a new line after an empty one.
 */
export function listEnter(prev: string, next: string, at: number): TextEdit | null {
  if (next.length !== prev.length + 1 || next[at] !== '\n') return null;
  if (next.slice(0, at) !== prev.slice(0, at) || next.slice(at + 1) !== prev.slice(at)) return null;
  const from = prev.lastIndexOf('\n', at - 1) + 1;
  const before = prev.slice(from, at);
  const m = ITEM.exec(before);
  if (!m) return null;
  const nl = prev.indexOf('\n', at);
  const after = prev.slice(at, nl === -1 ? prev.length : nl);
  const empty = !before.slice(m[0].length).trim() && !after.trim();
  if (empty) {
    // in `next` the item's marker is next[from, at) and the new break is at `at`: the marker goes, the break stays. The empty line
    // left between is what ends a list in Markdown — without it the next line would be read as part of the last item
    return { from, to: at, insert: '', selStart: from + 1, selEnd: from + 1 };
  }
  const marker = /^\d/.test(m[2]) ? `${Number(m[2].slice(0, -1)) + 1}${m[2].slice(-1)}` : m[2];
  const insert = `${m[1]}${marker}${m[3]}`;
  return { from: at + 1, to: at + 1, insert, selStart: at + 1 + insert.length, selEnd: at + 1 + insert.length };
}

/**
 * She typed a marker of her own on a line the list had already begun (`- ` + `- `, or `- ` + `1. `): the two are one marker — hers.
 * Only right after the space that ends her marker (`at` is the caret); anything else returns null.
 */
export function doubleMarker(text: string, at: number): TextEdit | null {
  const from = text.lastIndexOf('\n', at - 1) + 1;
  const m = /^([ \t]*)([-*+•]|\d{1,9}[.)])[ \t]+(?:[-*+•]|\d{1,9}[.)]) $/.exec(text.slice(from, at));
  if (!m) return null;
  const cut = from + m[1].length;
  const len = text.slice(cut).search(/[^-*+•\d.)]/) + 1; // the first marker and its space
  return len > 1 ? { from: cut, to: cut + len, insert: '', selStart: at - len, selEnd: at - len } : null;
}

/** a URL pasted over selected words (not an address themselves, not already inside a link): `[words](url)` — GitHub's paste */
export function pasteLink(text: string, start: number, end: number, pasted: string): TextEdit | null {
  const url = pasted.trim();
  if (start === end || !URL_RE.test(url)) return null;
  const words = text.slice(start, end);
  if (!words.trim() || words.includes('\n') || URL_RE.test(words.trim()) || text.slice(start - 2, start) === '](') return null;
  const insert = `[${words}](${url})`;
  return { from: start, to: end, insert, selStart: start + insert.length, selEnd: start + insert.length };
}

/**
 * A table copied from a spreadsheet or a page (its cells as rows of text) as a Markdown table: the first row is the header, a
 * `|` in a cell is escaped, a line break in a cell becomes a space (no raw HTML is ever rendered). Null when it is not a table.
 */
export function tableMarkdown(rows: string[][]): string | null {
  const clean = rows.map((r) => r.map((c) => c.replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|').trim())).filter((r) => r.some(Boolean));
  const width = Math.max(0, ...clean.map((r) => r.length));
  if (clean.length < 2 || width < 2) return null;
  const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ')} |`;
  return [line(clean[0]), `| ${Array(width).fill('---').join(' | ')} |`, ...clean.slice(1).map(line)].join('\n');
}

/** a block (a pasted table) at the selection, on lines of its own; the caret after it */
export function insertBlock(text: string, start: number, end: number, block: string): TextEdit {
  const [b, a] = blockGaps(text, start, end);
  const insert = b + block + a;
  return { from: start, to: end, insert, selStart: start + b.length + block.length, selEnd: start + b.length + block.length };
}

/** a TextEdit applied to a string (tests, and the fallback when the browser cannot edit the box itself) */
export function applyEdit(text: string, e: TextEdit): string {
  return text.slice(0, e.from) + e.insert + text.slice(e.to);
}
