/**
 * The text of a PDF in reading order, as Markdown: Persian (RTL) and mixed lines included.
 *
 * Why not the text stream as it comes: a PDF stores where each piece of text is DRAWN, not the order it is read. Most writers
 * (Chromium «Save as PDF», LibreOffice, Word) draw RTL text in visual order, one word or one glyph at a time and in any
 * sequence; a reader that concatenates the stream (pdf-parse's `getText`) gave reversed words, the start of a sentence at its end,
 * and Arabic presentation forms (\uFEB0 \uFBFE \uFEE3) in place of letters. Measured on real Persian PDFs from Chromium and LibreOffice
 * (server/files/fixtures). So the order is rebuilt from position, the way the eye reads the page:
 *   1. pieces → lines by baseline; a line's pieces left → right by x;
 *   2. the line's direction from its strong letters; a RTL line is read right → left, while a LTR run inside it
 *      (an English word, a number) keeps its own order (the inverse of the Unicode bidi reordering, at piece level: pdf.js already
 *      puts the letters INSIDE each piece in reading order);
 *   3. presentation forms → letters (NFKC on those blocks only), a combining mark moved back after its letter, control characters
 *      and bidi marks dropped;
 *   4. lines → blocks: larger text is a heading, a bullet starts a list item, a wrapped line joins its paragraph, aligned columns
 *      on two or more lines are a table.
 * Whatever comes out is still checked (textSanity.ts) before anyone sees it: a PDF whose fonts carry no real letters cannot be read
 * correctly by anyone, and it is refused with a clear message instead of being shown wrong.
 */

/** one piece of drawn text: pdf.js's item, its letters already in reading order inside it when `dir` is rtl */
export interface PdfPiece { str: string; x: number; y: number; w: number; size: number; dir?: string }

const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
const LTR = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/;
const DIGIT = /[0-9\u0660-\u0669\u06F0-\u06F9]/;
const MARK = /[\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED]/;
const MARKS = /^[\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED]+/;
const BULLET = /^[\u2022\u25CF\u25AA\u25E6\u2023\u2219\u00B7\-\u2013\u2014*]\s*/;

/** one piece's characters without control or bidi characters (the order is rebuilt here); presentation forms stay until the
 *  line is in reading order, because their shape is the evidence of a zero-width non-joiner (joinBreaks) */
export function cleanPiece(s: string): string {
  return s
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F\uFEFF\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/\t/g, ' ');
}

/**
 * A RTL piece that pdf.js reversed into reading order has each combining mark BEFORE its letter (the letter was drawn
 * first, then its mark): «\u0654ه» for «ه\u0654». A mark can only follow a letter, so every mark that opens the piece or a word, or that
 * stands between two letters right after a space-less join, is moved back behind the letter that follows it.
 */
export function fixMarks(s: string): string {
  // a run of marks at the start of a word belongs to the letter after it
  return s.replace(/(^|[\s\u200C])([\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED]+)([^\s\u064B-\u065F\u0670])/g, '$1$3$2');
}

/**
 * The shapes of a letter in Unicode's presentation forms, in order isolated · final · initial · medial (a letter that joins only
 * to the right has the first two). Built from the blocks themselves: consecutive code points with the same base letter are one
 * letter's shapes.
 */
const { NON_JOINING_NEXT, RIGHT_JOINED } = (() => {
  const nonNext = new Set<string>();
  const rightJoined = new Set<string>();
  for (const [from, to] of [[0xFB50, 0xFBFF], [0xFE70, 0xFEFC]]) {
    let run: string[] = [];
    const close = () => {
      if (run.length === 4) { nonNext.add(run[0]); nonNext.add(run[1]); rightJoined.add(run[1]); rightJoined.add(run[3]); }
      else if (run.length === 2) { rightJoined.add(run[1]); }
      run = [];
    };
    for (let cp = from; cp <= to + 1; cp++) {
      const c = cp <= to ? String.fromCodePoint(cp) : '';
      const base = c.normalize('NFKC');
      if (run.length && (!c || base !== run[0].normalize('NFKC') || base.length !== 1 || run.length === 4)) close();
      if (c && base.length === 1 && base !== c) run.push(c);
    }
  }
  return { NON_JOINING_NEXT: nonNext, RIGHT_JOINED: rightJoined };
})();
const ARABIC_LETTER = /[\u0620-\u064A\u066E-\u06D3\u06D5\uFB50-\uFDFF\uFE70-\uFEFC]/;
export function unifyPersianLetters(s: string): string {
  const hasPersian = /[\u067E\u0686\u0698\u06AF\u06A9\u06CC\u06BE\u06C1\u06D5\u06C0]/.test(s) || /[\u06F0-\u06F9]/.test(s);
  let out = s.replace(/[\u06BE\u06C1\u06D5]/g, '\u0647').replace(/\u06C0/g, '\u0647\u0654');
  if (hasPersian) out = out.replace(/\u064A/g, '\u06CC').replace(/\u0643/g, '\u06A9');
  return out;
}

/**
 * A letter that joins on both sides drawn in its isolated or final shape, with a letter right after it in the same word, was cut
 * from its neighbour by a zero-width non-joiner («می\u200Cماند», «خط\u200Cها»): the PDF draws the shapes and drops the invisible character.
 * Put back only where the shape proves it; then the presentation forms become letters.
 */
export function joinBreaks(s: string): string {
  const cs = [...s];
  let out = '';
  for (let i = 0; i < cs.length; i++) {
    out += cs[i];
    if (!NON_JOINING_NEXT.has(cs[i])) continue;
    let j = i + 1;
    while (j < cs.length && MARK.test(cs[j])) j++;
    if (j < cs.length && ARABIC_LETTER.test(cs[j]) && !RIGHT_JOINED.has(cs[j])) {
      // the marks after the letter stay with it, then the non-joiner
      while (i + 1 < j) out += cs[++i];
      out += '\u200C';
    }
  }
  return unifyPersianLetters(out.replace(/[\uFB50-\uFDFF\uFE70-\uFEFC]/g, (c) => c.normalize('NFKC')));
}

type Cls = 'R' | 'L' | 'D' | 'N';
/** Arabic-script digits and punctuation are numbers and neutrals for ordering, not letters («۱۰», «،») */
const NOT_LETTER = /[\u0660-\u066D\u06F0-\u06F9\u060C\u061B\u061F]/g;
const clsOf = (s: string): Cls => (RTL.test(s.replace(NOT_LETTER, '')) ? 'R' : LTR.test(s) ? 'L' : DIGIT.test(s) ? 'D' : 'N');

/** the direction a line is read in: from its strong letters (more RTL letters → RTL) */
export function lineDir(text: string, pageRtl = false): 'rtl' | 'ltr' {
  const clean = text.replace(NOT_LETTER, '');
  let r = 0, l = 0;
  for (const c of clean) { if (RTL.test(c)) r++; else if (LTR.test(c)) l++; }
  if (r === 0) return 'ltr';
  if (l === 0 || pageRtl || r >= l) return 'rtl';
  let rWords = 0, lWords = 0;
  for (const tok of clean.split(/\s+/)) {
    let tr = 0, tl = 0;
    for (const c of tok) { if (RTL.test(c)) tr++; else if (LTR.test(c)) tl++; }
    if (tr > 0 && tr >= tl) rWords++;
    else if (tl > 0) lWords++;
  }
  return rWords >= lWords ? 'rtl' : 'ltr';
}

/** pieces of ONE line in visual order (left → right) → the line in reading order */
export function readLine(visual: PdfPiece[], pageRtl = false): string {
  const ps = visual.map((p) => ({ ...p, str: cleanPiece(p.str) })).filter((p) => p.str.length > 0);
  if (!ps.length) return '';
  const dir = lineDir(ps.map((p) => p.str).join(''), pageRtl);
  // the space between two pieces: one the PDF drew, or a gap wider than a fifth of the letter size. Never next to a piece that is
  // all marks or has no width (a mark drawn over a letter) — that gap is the letter it sits on, not a word boundary
  const segs: Array<{ str: string; cls: Cls; dir?: string }> = [];
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (i > 0) {
      const q = ps[i - 1];
      const gap = p.x - (q.x + q.w);
      const glued = q.w <= 0.01 || p.w <= 0.01 || MARKS.test(p.str) || MARK.test(q.str.slice(-1)) || MARKS.test(q.str.trim());
      const qCls = clsOf(q.str), pCls = clsOf(p.str);
      const scriptSwitch = (qCls === 'R' && pCls === 'L') || (qCls === 'L' && pCls === 'R');
      const minGap = (scriptSwitch ? 0.06 : 0.14) * Math.min(p.size, q.size);
      if (!glued && gap > minGap && !/\s$/.test(q.str) && !/^\s/.test(p.str)) segs.push({ str: ' ', cls: 'N' });
    }
    segs.push({ str: p.dir === 'rtl' ? fixMarks(p.str) : p.str, cls: clsOf(p.str), dir: p.dir });
  }
  // a RTL line is read right → left; a run of the OTHER direction inside a line (an English word in Persian, a Persian
  // phrase in English) keeps its own order: the inverse of the bidi reordering, per piece. Numbers are NOT that kind of run: digits
  // that follow Persian letters are Arabic numbers (UBA rule W2) and two of them with a neutral between («۸ - ۱۰», «۱، ۲، ۳»)
  // lay out right to left like words, so they are read in the line's own direction; only digits after Latin text join its run
  const ltrDigits = new Set<number>();
  if (dir === 'rtl') {
    let visStrong: 'L' | 'R' = 'R';
    segs.forEach((sg, idx) => {
      if (sg.cls === 'L') visStrong = 'L';
      else if (sg.cls === 'R') visStrong = 'R';
      else if (sg.cls === 'D' && visStrong === 'L' && !/[\u0660-\u0669\u06F0-\u06F9]/.test(sg.str)) ltrDigits.add(segs.length - 1 - idx);
    });
  }
  const base = dir === 'rtl' ? [...segs].reverse() : segs;
  const an = new Set<number>();
  if (dir === 'rtl') {
    base.forEach((sg, k) => { if (sg.cls === 'D' && !ltrDigits.has(k)) an.add(k); });
  }
  const inner = (c: Cls, k: number) => (dir === 'rtl' ? c === 'L' || (c === 'D' && !an.has(k)) : c === 'R');
  const readNumbers = (str: string) => (str.match(/[0-9\u0660-\u0669\u06F0-\u06F9]+(?:[.,:/\u066B\u066C\u060C][0-9\u0660-\u0669\u06F0-\u06F9]+)*|[^0-9\u0660-\u0669\u06F0-\u06F9]/g) ?? [str]).reverse().join('');
  const MATCH_OPEN: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  const order: typeof segs = [];
  let i = 0;
  while (i < base.length) {
    const openBr = dir === 'rtl' ? MATCH_OPEN[base[i].str] : undefined;
    if (openBr && i + 2 < base.length && inner(base[i + 1].cls, i + 1)) {
      let j = i + 1, hit = -1;
      while (j + 1 < base.length && base[j + 1].cls !== 'R') { j++; if (base[j].str === openBr) { hit = j; break; } }
      if (hit > 0) { order.push(...base.slice(i, hit + 1).reverse()); i = hit + 1; continue; }
    }
    if (an.has(i)) {
      let j = i;
      while (j + 1 < base.length && an.has(j + 1)) j++;
      while (j + 2 < base.length && /^[.,:/\u066B\u066C\u060C]$/.test(base[j + 1].str) && an.has(j + 2) && base[j + 1].cls === 'N') { j += 2; while (j + 1 < base.length && an.has(j + 1)) j++; }
      order.push(...base.slice(i, j + 1).reverse().map((sg) => (sg.dir === 'rtl' ? sg : { ...sg, str: readNumbers(sg.str) })));
      i = j + 1;
    } else if (inner(base[i].cls, i)) {
      let j = i, last = i;
      while (j + 1 < base.length && (dir === 'rtl' ? base[j + 1].cls !== 'R' : base[j + 1].cls !== 'L')) { j++; if (inner(base[j].cls, j)) last = j; }
      order.push(...base.slice(i, last + 1).reverse());
      i = last + 1;
    } else { order.push(base[i]); i++; }
  }
  const cleaned = joinBreaks(fixMarks(order.map((s) => s.str).join(''))).replace(/[ \u00A0]{2,}/g, ' ').trim();
  return dir === 'rtl' ? fixMirroredBrackets(cleaned) : cleaned;
}

function balancedPair(s: string, o: string, c: string): boolean {
  let d = 0;
  for (const ch of s) { if (ch === o) d++; else if (ch === c) { if (d === 0) return false; d--; } }
  return d === 0;
}

export function fixMirroredBrackets(line: string): string {
  if (!RTL.test(line)) return line;
  line = line
    .replace(/(^|[\s\u200C])\)(\s*[A-Za-z][^()\n]{0,60}?)\)/g, (_m, lead: string, inner: string) => `${lead}(${inner.trim()})`)
    .replace(/(^|[\s\u200C])\((\s*[A-Za-z][^()\n]{0,60}?)\(/g, (_m, lead: string, inner: string) => `${lead}(${inner.trim()})`);
  let chars = [...line];
  for (const [o, c] of [['(', ')'], ['[', ']'], ['{', '}'], ['«', '»']] as const) {
    if (!chars.includes(o) || !chars.includes(c)) continue;
    if (balancedPair(chars.join(''), o, c)) continue;
    const flipped = chars.map((ch) => (ch === o ? c : ch === c ? o : ch)).join('');
    if (balancedPair(flipped, o, c)) { chars = [...flipped]; continue; }
    const stack: number[] = [];
    const matched = new Set<number>();
    chars.forEach((ch, idx) => { if (ch === o) stack.push(idx); else if (ch === c && stack.length) { matched.add(stack.pop()!); matched.add(idx); } });
    const rest = chars.map((ch, idx) => ((ch === o || ch === c) && !matched.has(idx) ? idx : -1)).filter((idx) => idx >= 0);
    if (rest.length && balancedPair(rest.map((idx) => (chars[idx] === o ? c : o)).join(''), o, c)) {
      for (const idx of rest) chars[idx] = chars[idx] === o ? c : o;
    }
  }
  return chars.join('');
}

interface Line { pieces: PdfPiece[]; y: number; size: number; x0: number; x1: number }

/** the pieces of one page → its lines, top to bottom (one line = one baseline, within half a letter) */
export function groupLines(pieces: PdfPiece[]): Line[] {
  const sorted = pieces.filter((p) => p.str.length > 0 && p.size > 0).sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Line[] = [];
  for (const p of sorted) {
    const cur = lines[lines.length - 1];
    if (cur && Math.abs(cur.y - p.y) <= 0.5 * Math.min(cur.size, p.size)) {
      cur.pieces.push(p); cur.size = Math.max(cur.size, p.size); cur.x0 = Math.min(cur.x0, p.x); cur.x1 = Math.max(cur.x1, p.x + p.w);
    } else lines.push({ pieces: [p], y: p.y, size: p.size, x0: p.x, x1: p.x + p.w });
  }
  for (const l of lines) l.pieces.sort((a, b) => a.x - b.x);
  return lines;
}

/** a line split at gaps wider than a letter: the cells of a table row (visual order), or one cell for an ordinary line */
function cellsOf(l: Line): PdfPiece[][] {
  const out: PdfPiece[][] = [[]];
  let end = -Infinity;
  for (const p of l.pieces) {
    const ink = cleanPiece(p.str).trim();
    if (ink && out[out.length - 1].length && p.x - end > 1.0 * l.size) out.push([]);
    out[out.length - 1].push(p);
    if (ink) end = Math.max(end, p.x + p.w);
  }
  return out.filter((c) => c.some((p) => cleanPiece(p.str).trim()));
}
const span = (c: PdfPiece[]): [number, number] => [Math.min(...c.map((p) => p.x)), Math.max(...c.map((p) => p.x + p.w))];
const overlaps = (a: [number, number], b: [number, number]) => a[0] <= b[1] && b[0] <= a[1];

const escCell = (s: string) => s.replace(/\|/g, '\\|');
const PAGE_NUMBER = /^[\s\-\u2013\u2014]*[0-9\u06F0-\u06F9\u0660-\u0669]{1,4}[\s\-\u2013\u2014]*$/;

/** the lines of every page → Markdown blocks */
export function pagesToMarkdown(pages: PdfPiece[][]): string {
  type Row = { text: string; cells: string[]; spans: Array<[number, number]>; size: number; y: number; x0: number; x1: number; dir: 'rtl' | 'ltr'; page: number };
  const rows: Row[] = [];
  const docRtl = lineDir(pages.flatMap((ps) => ps.map((p) => p.str)).join(' ')) === 'rtl';
  pages.forEach((pieces, page) => {
    const lines = groupLines(pieces);
    lines.forEach((l, i) => {
      let cells = cellsOf(l);
      if (cells.length === 2 && cells.some((c) => /^[\u2022\u25CF\u25AA\u25E6\u2023\u2219\u00B7\-\u2013\u2014*]$/.test(readLine(c, docRtl)))) cells = [l.pieces];
      const cellTexts = cells.map((c) => readLine(c, docRtl));
      const spans = cells.map(span);
      const text = readLine(l.pieces, docRtl);
      if (!text) return;
      if ((i === 0 || i === lines.length - 1) && PAGE_NUMBER.test(text)) return;
      const dir = lineDir(text, docRtl);
      rows.push({ text, cells: cellTexts, spans, size: l.size, y: l.y, x0: l.x0, x1: l.x1, dir, page });
    });
  });
  if (!rows.length) return '';

  // the body size: the size most of the letters are set in; larger by 15% or more is a heading, the largest sizes the highest levels
  const weight = new Map<number, number>();
  for (const r of rows) { const k = Math.round(r.size * 2) / 2; weight.set(k, (weight.get(k) ?? 0) + r.text.length); }
  const body = [...weight.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const headSizes = [...new Set(rows.filter((r) => r.size >= body * 1.15 && r.text.length <= 120).map((r) => Math.round(r.size * 2) / 2))].sort((a, b) => b - a);
  const level = (r: Row) => { const i = headSizes.indexOf(Math.round(r.size * 2) / 2); return i < 0 || r.text.length > 120 ? 0 : Math.min(i + 1, 3); };
  // the measure of a full line, per page: a line that reaches it was wrapped, so the next one continues the paragraph
  const width = new Map<number, number>();
  for (const r of rows) if (!level(r)) width.set(r.page, Math.max(width.get(r.page) ?? 0, r.x1 - r.x0));

  const blocks: string[] = [];
  let para: string[] = [];
  let item: string | null = null;
  const flushPara = () => { if (para.length) blocks.push(para.join(' ')); para = []; };
  const flushItem = () => { if (item !== null) { const prev = blocks[blocks.length - 1]; if (prev?.startsWith('- ')) blocks[blocks.length - 1] = `${prev}\n- ${item}`; else blocks.push(`- ${item}`); } item = null; };
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    // a table: two or more rows in a row with the same number (≥ 2) of cells, each cell under the one above it (a justified
    // paragraph's wide spaces never line up like that)
    if (r.cells.length >= 2) {
      let j = i;
      const aligned = (a: Row, b: Row) => a.spans.every((s, k) => overlaps(s, b.spans[k]));
      while (j + 1 < rows.length && rows[j + 1].cells.length === r.cells.length && rows[j + 1].page === r.page && aligned(rows[j], rows[j + 1])) j++;
      if (j > i) {
        flushPara(); flushItem();
        // the table's direction from all its words: a RTL table's first column is its rightmost one
        const group = rows.slice(i, j + 1);
        const rtl = lineDir(group.map((x) => x.text).join(' ')) === 'rtl';
        const t = group.map((x) => `| ${(rtl ? [...x.cells].reverse() : x.cells).map(escCell).join(' | ')} |`);
        blocks.push([t[0], `| ${r.cells.map(() => '---').join(' | ')} |`, ...t.slice(1)].join('\n'));
        i = j;
        continue;
      }
    }
    const lv = level(r);
    if (lv) { flushPara(); flushItem(); blocks.push(`${'#'.repeat(lv)} ${r.text}`); continue; }
    const prev = rows[i - 1];
    const full = (x: Row) => x.x1 - x.x0 >= 0.8 * (width.get(x.page) ?? 0);
    const continues = !!prev && !level(prev) && prev.page === r.page && prev.cells.length < 2 && Math.abs(prev.size - r.size) < 0.5
      && prev.y - r.y <= 1.6 * r.size && full(prev);
    const bullet = BULLET.test(r.text) && r.text.replace(BULLET, '').trim().length > 0;
    if (bullet) { flushPara(); flushItem(); item = r.text.replace(BULLET, '').trim(); continue; }
    if (item !== null) { if (continues) { item += ` ${r.text}`; continue; } flushItem(); }
    if (!continues) flushPara();
    para.push(r.text);
  }
  flushPara(); flushItem();
  return blocks.join('\n\n');
}

export function itemsToPieces(items: ReadonlyArray<unknown>): PdfPiece[] {
  const pieces: PdfPiece[] = [];
  for (const raw of items) {
    const it = raw as { str?: unknown; transform?: unknown; width?: unknown; dir?: unknown };
    if (!it || typeof it.str !== 'string' || !it.str || !Array.isArray(it.transform)) continue;
    const [a, b, c, d, x, y] = it.transform as number[];
    if (Math.abs(b) > 0.01 * Math.abs(a) || Math.abs(c) > 0.01 * Math.abs(d)) continue;
    pieces.push({ str: it.str, x, y, w: Number(it.width) || 0, size: Math.hypot(c, d) || Math.abs(a), dir: typeof it.dir === 'string' ? it.dir : undefined });
  }
  return pieces;
}
