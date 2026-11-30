/**
 * Structure for a plain text box, written as clean Markdown (docs/ux/decisions.md §۶۱).
 *
 * The box stays a native <textarea> (the Persian keyboards of iOS and Android, `@` names and the per-line direction keep working
 * as they are); these pure functions only say WHAT to replace. The caller applies the replacement through the browser's own
 * editing (`document.execCommand('insertText')`), so ⌘Z / Ctrl+Z undoes it like typing.
 *
 *  · `formatEdit`  heading / bullet / number / bold for the lines or the words that are selected (a second press takes it away)
 *  · `listEnter`   after Enter inside a list item: the next item's marker, or, on an empty item, the end of the list
 */

export type FormatOp = 'heading' | 'bullet' | 'number' | 'bold';

/** replace text[from, to) with `insert`, then select [selStart, selEnd) in the NEW text */
export interface TextEdit { from: number; to: number; insert: string; selStart: number; selEnd: number }

/**
 * A heading written in a text is `###`: it reads as a heading in the item and in the reading document, one step under the section
 * headings, never as large as them (MarkdownImpl: h3 → headline in both).
 */
export const HEADING = '### ';

// the marker at the start of a line: indentation, then a heading, a bullet or a number (ASCII digits: CommonMark reads only those)
const PREFIX = /^([ \t]*)(#{1,6}[ \t]+|[-*+•][ \t]+|\d{1,9}[.)][ \t]+)?/;
const kindOf = (marker: string | undefined): FormatOp | null =>
  !marker ? null : marker.startsWith('#') ? 'heading' : /^\d/.test(marker) ? 'number' : 'bullet';

/** the start of the line `i` is on, and the end of the line `j` is on (a selection that ends right after a line break stops before it) */
function lineSpan(text: string, start: number, end: number): [number, number] {
  const from = text.lastIndexOf('\n', start - 1) + 1;
  const last = end > start && text[end - 1] === '\n' ? end - 1 : end;
  const nl = text.indexOf('\n', last);
  return [from, nl === -1 ? text.length : nl];
}

function lineFormat(op: Exclude<FormatOp, 'bold'>, text: string, start: number, end: number): TextEdit {
  const [from, to] = lineSpan(text, start, end);
  const lines = text.slice(from, to).split('\n');
  const parts = lines.map((l) => { const m = PREFIX.exec(l)!; return { indent: m[1], marker: m[2] ?? '', body: l.slice(m[0].length) }; });
  // only one line, and it is empty: the marker is written so she can start the item there
  const single = lines.length === 1;
  const counted = parts.filter((p) => single || p.body.trim() || p.marker);
  // a second press takes it away; a heading of another level becomes this one
  const off = counted.length > 0 && counted.every((p) => kindOf(p.marker) === op && (op !== 'heading' || p.marker.trim() === HEADING.trim()));
  let n = 0;
  const next = parts.map((p) => {
    if (!single && !p.body.trim() && !p.marker) return p.indent + p.body;
    if (off) return p.indent + p.body;
    n += 1;
    // a heading has no indentation (an indented `###` is not a heading in Markdown)
    if (op === 'heading') return HEADING + p.body;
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

function boldFormat(text: string, start: number, end: number): TextEdit {
  // no selection: the word under the caret, or an empty pair to type into
  if (start === end) {
    let a = start, b = start;
    while (a > 0 && !isSpace(text[a - 1])) a -= 1;
    while (b < text.length && !isSpace(text[b])) b += 1;
    if (a === b) return { from: start, to: start, insert: '****', selStart: start + 2, selEnd: start + 2 };
    const word = text.slice(a, b);
    if (word.length > 4 && word.startsWith('**') && word.endsWith('**')) {
      return { from: a, to: b, insert: word.slice(2, -2), selStart: Math.max(a, start - 2), selEnd: Math.max(a, start - 2) };
    }
    return { from: a, to: b, insert: `**${word}**`, selStart: start + 2, selEnd: start + 2 };
  }
  // spaces at the edges stay outside (`** a**` is not bold in Markdown)
  let a = start, b = end;
  while (a < b && isSpace(text[a])) a += 1;
  while (b > a && isSpace(text[b - 1])) b -= 1;
  if (a === b) return { from: start, to: end, insert: text.slice(start, end), selStart: start, selEnd: end };
  // already bold around it, or inside it: a second press takes it away
  if (text.slice(a - 2, a) === '**' && text.slice(b, b + 2) === '**') {
    return { from: a - 2, to: b + 2, insert: text.slice(a, b), selStart: a - 2, selEnd: b - 2 };
  }
  const inner = text.slice(a, b);
  if (inner.length > 4 && inner.startsWith('**') && inner.endsWith('**')) {
    return { from: a, to: b, insert: inner.slice(2, -2), selStart: a, selEnd: b - 4 };
  }
  // bold does not cross a line break in Markdown: each line of the selection is made bold on its own
  const insert = inner.split('\n').map((l) => {
    const m = /^(\s*)(.*?)(\s*)$/.exec(l)!;
    return m[2] ? `${m[1]}**${m[2]}**${m[3]}` : l;
  }).join('\n');
  // one line: the words stay selected (inside the stars), so a second press finds them and takes the bold away
  if (!inner.includes('\n')) return { from: a, to: b, insert, selStart: a + 2, selEnd: a + 2 + inner.length };
  return { from: a, to: b, insert, selStart: a, selEnd: a + insert.length };
}

/** what a press of heading / bullet / number / bold does to the text with [start, end) selected */
export function formatEdit(op: FormatOp, text: string, start: number, end: number): TextEdit {
  const s = Math.max(0, Math.min(start, end, text.length));
  const e = Math.max(0, Math.min(Math.max(start, end), text.length));
  return op === 'bold' ? boldFormat(text, s, e) : lineFormat(op, text, s, e);
}

/** which of the four the caret's line (or every selected line) already has: shown as the pressed state of the buttons */
export function activeFormats(text: string, start: number, end: number): Set<FormatOp> {
  const [from, to] = lineSpan(text, start, end);
  const kinds = text.slice(from, to).split('\n').filter((l) => l.trim()).map((l) => kindOf(PREFIX.exec(l)![2]));
  const on = new Set<FormatOp>();
  if (kinds.length && kinds.every((k) => k === kinds[0]) && kinds[0]) on.add(kinds[0]);
  return on;
}

const ITEM = /^([ \t]*)([-*+•]|\d{1,9}[.)])([ \t]+)/;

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

/** a TextEdit applied to a string (tests, and the fallback when the browser cannot edit the box itself) */
export function applyEdit(text: string, e: TextEdit): string {
  return text.slice(0, e.from) + e.insert + text.slice(e.to);
}
