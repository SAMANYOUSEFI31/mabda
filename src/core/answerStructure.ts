/**
 * An ordinary chatbot answer, pasted as it is: no Mabda headings, no prompt given beforehand. Its Markdown already has a shape
 * (headings, paragraphs, lists, tables, code); this cuts it along THAT shape only, deterministically:
 *   • a heading (`#`…`######`, or a line that is all bold) opens a section; the section's text is ONE item, titled by the heading,
 *     and the headings above it are kept as its path (they can name a section of hers, src/core/answerMapping.ts);
 *   • outside every heading, a run of lines between blank lines is one item;
 *   • a list or a table is never cut (a table's rows, a list's items stay together), nor a code fence;
 *   • a lead-in that ends with «:» belongs to what follows it (its condition governs the list below), never on its own;
 *   • nothing is dropped, shortened or rewritten because of where it stands or how it sounds: an opening or closing pleasantry is an
 *     item like any other, she sets it aside herself. No name is invented: an item without a heading is titled by its first words.
 * Splitting a list or a table into one item per entry is HER choice, per item (`splitBlock`). Pure.
 */

import type { ParsedBlock } from './answerParser';
import { isQuestionLine } from './thinkingMarkers';

const HEAD = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;
/** a line that is only bold text («**گزینهٔ اول**», «**قیمت:**»): chat answers use it as a small heading */
const BOLD_HEAD = /^\s{0,3}\*\*([^*\n]{1,120}?)\*\*\s*[:：]?\s*$/;
const FENCE = /^\s*(```|~~~)/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const LIST_ITEM = /^(\s*)(?:[-*+•]|[\d۰-۹٠-٩]+[.)])\s+/;
const MARKERS = /<!--\s*mabda-(?:pack|thoughts):[A-Za-z0-9_,\s-]+-->/g;

const plain = (s: string) => s.replace(/^[#>*\-+•\s`|]+/, '').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
const clip = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** «۲. بازاریابی 🚀» → «بازاریابی»: numbering, emoji and trailing punctuation are not part of a heading's name */
export const headingName = (s: string) => plain(s).replace(/^[\d۰-۹٠-٩]+[.)\-–—:]\s*/, '').replace(/[\p{Extended_Pictographic}\u{FE0F}]/gu, '').replace(/[:：.،؛]+$/, '').trim();

/**
 * Markdown that is more than plain sentences (a table, a list, a code block, a heading, bold, a quote, a link, inline code): worth
 * rendering as Markdown. Every structure the writing bar makes is here, so what she made is shown as she made it (§۶۲).
 */
export const hasMarkdown = (s: string) => /(^|\n)\s*\|.*\|\s*(\n|$)|(^|\n)\s*(?:[-*+•]|[\d۰-۹٠-٩]+[.)])\s+\S|```|\*\*[^*\n]+\*\*|(^|\n)#{1,6}\s|(^|\n)\s*>\s?\S|\[[^\]\n]+\]\(https?:\/\/[^)\s]+\)|`[^`\n]+`/.test(s);

/**
 * The text has an answer's shape (used to offer «بخش‌بندی در "پاسخ ابزار"» on a pasted text, which says «تیتر یا جدول دارد»):
 * a table, or headings (`#`, or a line that is all bold) that cut it into two or more items. Paragraphs and a list alone are
 * not that shape: three thoughts with blank lines between them, or «سه ایده: - … - …», are an ordinary note, and calling them
 * «پاسخ یک ابزار» was a wrong claim (heuristicFixtures.ts).
 */
export function looksStructured(text: string): boolean {
  const t = text.replace(/\r/g, '');
  if (t.split('\n').filter((l) => l.trim()).length < 3) return false;
  if (/(^|\n)\s*\|.*\|\s*\n\s*\|?\s*:?-{3,}/.test(t)) return true;
  // a heading line (outside a code block) and two or more items: a bold line counts only where it stands alone, as in the parser
  let fence = false, prevBlank = true, heads = 0;
  for (const l of t.split('\n')) {
    if (FENCE.test(l)) { fence = !fence; continue; }
    if (!fence && (HEAD.test(l) || (prevBlank && BOLD_HEAD.test(l)))) heads++;
    prevBlank = !l.trim();
  }
  return heads > 0 && (parseByStructure(t)?.length ?? 0) > 1;
}

interface Unit { kind: 'text' | 'list' | 'table' | 'code'; lines: string[]; /** its first and last line in the source */ from: number; to: number }

/** the lines of one section → its units (blank lines separate text; a list / table / fence is one unit however long) */
function unitsOf(lines: string[]): Unit[] {
  const out: Unit[] = [];
  let cur: Unit | null = null;
  let fence: string | null = null;
  const close = () => {
    if (cur) {
      // trailing blank lines of a list are not part of it
      while (cur.lines.length && !cur.lines[cur.lines.length - 1].trim()) cur.lines.pop();
      cur.to = cur.from + cur.lines.length - 1;
      if (cur.lines.length) out.push(cur);
    }
    cur = null;
  };
  const open = (kind: Unit['kind'], i: number) => { close(); cur = { kind, lines: [], from: i, to: i }; };
  lines.forEach((line, i) => {
    if (fence) { cur!.lines.push(line); if (line.trim().startsWith(fence)) { fence = null; close(); } return; }
    const f = FENCE.exec(line);
    if (f) { open('code', i); cur!.lines.push(line); fence = f[1]; return; }
    if (!line.trim()) {
      // a blank line inside a list (between its items, or before an indented continuation) does not end it
      if (cur?.kind === 'list') { cur.lines.push(line); return; }
      close(); return;
    }
    const kind: Unit['kind'] = TABLE_ROW.test(line) ? 'table' : LIST_ITEM.test(line) ? 'list' : 'text';
    if (cur?.kind === 'list' && kind !== 'list') {
      // an indented line continues the list item above; a plain line right under an item too (lazy continuation)
      const blankBefore = !cur.lines[cur.lines.length - 1].trim();
      if (/^\s{2,}\S/.test(line) || (!blankBefore && kind === 'text')) { cur.lines.push(line); return; }
    }
    if (!cur || cur.kind !== kind) open(kind, i);
    cur!.lines.push(line);
  });
  close(); // an unclosed fence keeps what it has
  return out;
}

const endsWithColon = (u: Unit) => u.kind === 'text' && /[:：]\s*$/.test(u.lines[u.lines.length - 1]);

/** units → groups: a lead-in that ends with «:» joins the unit after it, and so do the units after a colon-ended unit in the same run */
function groupsOf(units: Unit[]): Unit[][] {
  const out: Unit[][] = [];
  for (let i = 0; i < units.length; i++) {
    const g = [units[i]];
    while (endsWithColon(g[g.length - 1]) && i + 1 < units.length) g.push(units[++i]);
    out.push(g);
  }
  return out;
}

/** the source lines a run of units spans, exactly as written (blank lines between them included) */
const spanOf = (src: string[], g: Unit[]) => src.slice(g[0].from, g[g.length - 1].to + 1).join('\n').replace(/\n{3,}/g, '\n\n').trim();
const firstWords = (md: string) => clip(plain(md.split('\n').find((l) => plain(l)) ?? ''));
/** a question only when the item IS one (its heading asks, or it is a single paragraph that ends with «؟»): a closing «سؤالی داری؟»
 *  under a section of tables and lists does not make that section a question */
const kindOf = (md: string, heading?: string): ParsedBlock['kind'] => {
  if (heading && isQuestionLine(heading)) return 'question';
  const units = unitsOf(md.split('\n'));
  const last = md.split('\n').filter((l) => l.trim()).pop() ?? '';
  return units.length === 1 && units[0].kind === 'text' && isQuestionLine(last) ? 'question' : 'idea';
};

/**
 * null when the answer has no shape to cut along (one paragraph). Every item is a THOUGHT by default (an «ایده», or a «سؤال» when
 * it ends with «؟»): text from outside is hers to weigh, never truth by itself, and «فرض» / «تصمیم باز» are never guessed from words
 * (src/core/thoughtBatch.ts). She changes the kind of each item.
 */
export function parseByStructure(input: string): ParsedBlock[] | null {
  const text = input.replace(/\r\n?/g, '\n').replace(MARKERS, '').trim();
  const m = text.match(/^```[a-zA-Z]*\n([\s\S]*?)\n```$/);
  const lines = (m ? m[1] : text).split('\n');
  type Section = { title?: string; level: number; path: string[]; lines: string[] };
  const sections: Section[] = [{ level: 0, path: [], lines: [] }];
  const stack: Array<{ level: number; name: string }> = [];
  let fence: string | null = null;
  for (const line of lines) {
    const f = FENCE.exec(line);
    if (fence) { if (line.trim().startsWith(fence)) fence = null; sections[sections.length - 1].lines.push(line); continue; }
    if (f) { fence = f[1]; sections[sections.length - 1].lines.push(line); continue; }
    const h = HEAD.exec(line);
    const b = h ? null : BOLD_HEAD.exec(line);
    // a bold line is a heading only when it stands alone (a blank line or a heading before it): «**مهم:** متن» stays text
    const prev = sections[sections.length - 1].lines;
    const standsAlone = !prev.length || !prev[prev.length - 1].trim();
    if (h || (b && standsAlone)) {
      // a bold heading sits below every real heading
      const level = h ? h[1].length : 7;
      const name = headingName(h ? h[2] : b![1]);
      if (!name) continue;
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      sections.push({ title: name, level, path: stack.map((s) => s.name), lines: [] });
      stack.push({ level, name });
      continue;
    }
    sections[sections.length - 1].lines.push(line);
  }
  const out: ParsedBlock[] = [];
  let n = 0;
  for (const s of sections) {
    const units = unitsOf(s.lines);
    if (!units.length) continue;
    if (s.title) {
      // a section is one item, whatever it holds: its heading is the title, the headings above it its path
      const md = spanOf(s.lines, units);
      out.push({ id: `s${++n}`, kind: kindOf(md, s.title), title: s.title, markdown: md, method: 'structure', path: s.path, kindGuessed: true });
      continue;
    }
    // outside every heading: one item per group of lines
    for (const g of groupsOf(units)) {
      const md = spanOf(s.lines, g);
      out.push({ id: `s${++n}`, kind: kindOf(md), title: firstWords(md), markdown: md, method: 'structure', path: [], kindGuessed: true });
    }
  }
  return out.length > 1 || (out.length === 1 && out[0].path?.length) ? out : null;
}

/** a list's top-level items, each with its own indented lines */
function listItems(lines: string[]): string[][] {
  const items: string[][] = [];
  const base = Math.min(...lines.filter((l) => LIST_ITEM.test(l)).map((l) => LIST_ITEM.exec(l)![1].length));
  for (const l of lines) {
    const mm = LIST_ITEM.exec(l);
    if (mm && mm[1].length === base) items.push([l]);
    else if (items.length) items[items.length - 1].push(l);
  }
  return items.map((it) => { while (it.length && !it[it.length - 1].trim()) it.pop(); return it; });
}

const cells = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
const isDelimiter = (row: string) => cells(row).every((c) => /^:?-{1,}:?$/.test(c));

/** what `splitBlock` can split this item into (for the button's words), or null */
export function splitKind(markdown: string, atom = false): 'rows' | 'items' | null {
  if (atom) return null;
  const units = unitsOf(markdown.split('\n'));
  const table = units.find((u) => u.kind === 'table' && u.lines.length >= 4 && isDelimiter(u.lines[1]));
  if (table) return 'rows';
  const list = units.find((u) => u.kind === 'list');
  return list && listItems(list.lines).length >= 2 ? 'items' : null;
}

/**
 * Her «هر سطر جدا» / «هر مورد جدا» on one item: a table → one item per row, a list of «ستون: مقدار» so it reads on its own; a list →
 * one item per top-level entry (its sub-lines stay with it). The text around the table or list stays as an item of its own, first.
 * The path of the item is kept by every part. null when there is nothing to split.
 */
export function splitBlock(block: ParsedBlock): ParsedBlock[] | null {
  if (block.atom) return null;
  const src = block.markdown.split('\n');
  const units = unitsOf(src);
  // the same order as `splitKind`: a table first, else a list
  const table = units.findIndex((u) => u.kind === 'table' && u.lines.length >= 4 && isDelimiter(u.lines[1]));
  const at = table >= 0 ? table : units.findIndex((u) => u.kind === 'list' && listItems(u.lines).length >= 2);
  if (at < 0) return null;
  const u = units[at];
  const base = { method: block.method, path: block.title && block.path ? [...block.path, block.title] : block.path, kindGuessed: true } as const;
  const parts: Array<{ title: string; markdown: string }> = [];
  if (u.kind === 'table') {
    const head = cells(u.lines[0]);
    for (const row of u.lines.slice(2)) {
      const c = cells(row);
      if (!c.some(Boolean)) continue;
      // one line per column, as a list: each «ستون: مقدار» stays on its own line wherever it is read
      const md = head.map((h, i) => (c[i] ? `- ${h ? `**${h}:** ` : ''}${c[i]}` : '')).filter(Boolean).join('\n');
      parts.push({ title: clip(plain(c.find(Boolean) ?? '')), markdown: md });
    }
  } else {
    for (const it of listItems(u.lines)) {
      const md = it.map((l, i) => (i === 0 ? l.replace(LIST_ITEM, '') : l.replace(/^\s{2,4}/, ''))).join('\n').trim();
      const bold = /^\*\*([^*]+?)\*\*\s*[:：\-—–]?\s*/.exec(md);
      parts.push({ title: clip(bold ? headingName(bold[1]) : firstWords(md)), markdown: md });
    }
  }
  const around = [...units.slice(0, at), ...units.slice(at + 1)];
  const out: ParsedBlock[] = [];
  if (around.length) {
    const md = [units.slice(0, at), units.slice(at + 1)].filter((g) => g.length).map((g) => spanOf(src, g)).join('\n\n');
    out.push({ ...base, id: `${block.id}.0`, kind: kindOf(md), title: block.title || firstWords(md), markdown: md });
  }
  parts.forEach((p, i) => out.push({ ...base, id: `${block.id}.${i + 1}`, kind: kindOf(p.markdown), title: p.title || firstWords(p.markdown), markdown: p.markdown, ...(u.kind === 'table' ? { atom: true } : {}) }));
  return out.length > 1 ? out : null;
}
