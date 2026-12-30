/**
 * One thing she is adding, from the first letter until it is stored (docs/decisions §۱۸۵–§۱۸۹): the words, what they are to be, where
 * they go, and, once she has cut them into several, the rows as she arranged them. It is ONE record, so going to the review and back,
 * another kind, a closed box, a refresh and an error all move inside the same thing. Pure: src/services/unsentDrafts.ts keeps it.
 *
 * Nothing is stored twice, by three facts that hold together and not by a look at what is there:
 *   1. a row has one key from the moment it is cut to the moment it is stored, and the server does one key once (§۱۳۵);
 *   2. the words of a stored row leave the words of the draft, so cutting them again has nothing of it to cut;
 *   3. a row whose answer was lost is locked: it can be sent again as the very same act, and nothing else can be made of it.
 */
import type { ThinkingKind } from './thinkingMarkers';
import type { ContextType, UsedContextRef } from '../types';
import type { ContextBlockKind, ParsedBlock, ParsedKind } from './answerParser';
import { parseByHeadings } from './answerParser';
import type { MapAction } from './answerMapping';
import { looksStructured, parseByStructure } from './answerStructure';
import { hasParagraphs, readLabel } from './typedKind';
import { isContinuation } from './batchLines';
import { closedFences, HEADING_LINE, TABLE_LINE, TYPED_ITEM } from './lineShape';
import { isQuestionLine } from './thinkingMarkers';
import { noteText, rawImportTitle } from './importFlow';
import { PACK_MARKER_RE } from './contextPack';
import { ACT_LIFE_MS } from './requestOutcome';

export type DraftKind = 'note' | 'thought' | 'truth' | 'output';
/** how a text becomes rows. `shape`: by its own headings, tables and lists; offered only where it has them */
export type CutMode = 'paragraph' | 'line' | 'shape';

export interface RowChoice {
  /** the kind the choice was made for: a new kind is a new mapping */
  kind?: ParsedKind;
  action: MapAction;
  nodeId: string;
  /** with nodeId NEW_SECTION: the new section's name and parent */
  newLabel?: string;
  parentId?: string;
  /** a suggestion that closes the thought it answers */
  closes?: boolean;
  /** «به‌روزرسانی یک مورد…»: the one she picked herself */
  targetId?: string;
  pick?: boolean;
  observedOn?: string;
  /** «به کدام وابسته است؟»: opened, and what she ticked (§۱۱۶) */
  asksBasis?: boolean;
  dependsOn?: string[];
}
export type RowOutcome = 'thought' | 'note' | 'output' | 'waiting' | 'skipped';
/** `id` is also the key its one save goes under */
export interface ReviewRow extends ParsedBlock {
  choice?: RowChoice;
  /** stored: what became of it, in her words */
  done?: string;
  outcome?: RowOutcome;
  /** sent, and no answer came: since when. Locked until it is known */
  unknownSince?: number;
  /** on its way at this moment. A page that opens again with one of these lost it on the way (`lostOnTheWay`) */
  sending?: boolean;
  /** set aside by her; it can come back to its place */
  removed?: boolean;
  /** why it was not stored */
  why?: string;
  titleEdited?: boolean;
}
/** the request this text answers, as the server found it */
export interface BoundRequest { packId: string | null; packTitle: string | null; packSpecId: string | null; packDeliverableId: string | null; packReplaces?: string | null; packUnknown?: boolean; usedContext: UsedContextRef[]; warning?: string; /** the thoughts the request was made from (its mark) */ fromThoughts?: string[] }
export interface Review {
  mode: CutMode;
  /** the words the rows were cut from: other words in the box since then never touch the rows by themselves */
  cutFrom: string;
  rows: ReviewRow[];
  bound?: BoundRequest;
  /** she changed a row since the cut: cutting again says first that it replaces them */
  touched?: boolean;
  /** the answer to «درخواست دوباره» already took the place of its output */
  replaced?: boolean;
}
export interface AddDraft {
  id: string;
  kind: DraftKind;
  /** she chose the kind herself, not the page she came from */
  kindPicked?: boolean;
  text: string;
  /** the title of an item of مبنا, or the name of an output, when she wrote one */
  title?: string;
  nodeId: string;
  outputNodeIds?: string[];
  nodePicked?: boolean;
  /** when the words were last changed (ISO) */
  at: string;
  thoughtKind?: ThinkingKind | null;
  truthType?: ContextType;
  /** an output made in a «نشست» (§۱۸۰): the items of مبنا that stood beside it, in the version she had there */
  basis?: UsedContextRef[];
  /** the file whose text was opened into the empty box: an act that was done, never read from the words */
  file?: string;
  /** «پاسخ یک درخواست»: the choice of the request is shown */
  answer?: boolean;
  packId?: string;
  review?: Review;
  /** the review is what she was looking at */
  reviewing?: boolean;
}

/** the picker's own value for a section that is not made yet */
export const NEW_SECTION = '__new_section__';

export const isOpen = (r: ReviewRow): boolean => !r.done && !r.removed && r.unknownSince === undefined;
/** its words are still hers to use: open, or set aside */
const unsent = (r: ReviewRow): boolean => !r.done && r.unknownSince === undefined;
export const leftRows = (d: AddDraft): ReviewRow[] => d.review?.rows.filter((r) => !r.done && !r.removed) ?? [];
export const isEmptyDraft = (d: AddDraft): boolean => !d.text.trim() && !d.title?.trim() && leftRows(d).length === 0;
/** the words have moved on since the rows were cut from them */
export const wordsMoved = (d: AddDraft): boolean => !!d.review && d.text.trim() !== d.review.cutFrom.trim();

/** headings of Mabda's own, a table, or headings that make two or more parts */
export const hasShape = (text: string): boolean => !!parseByHeadings(text) || looksStructured(text);
export const firstCut = (text: string): CutMode => (hasShape(text) ? 'shape' : hasParagraphs(text) ? 'paragraph' : 'line');
/** long, or written over several lines: worth offering «جدا کردن به چند مورد» for. One sentence is never asked */
export const LONG_TEXT_CHARS = 800;
export const canBeSeveral = (text: string): boolean => text.trim().length >= LONG_TEXT_CHARS || text.split('\n').filter((l) => l.trim()).length > 1;

const unmarked = (text: string) => text.replace(/\r\n?/g, '\n').replace(PACK_MARKER_RE, '').replace(/<!--\s*mabda-thoughts:[^>]*-->/g, '');

/** the pieces of a text, in order, with every word of it: a heading goes with what stands under it, a table or a code block is never cut */
export function piecesOf(text: string, mode: 'paragraph' | 'line'): string[] {
  const lines = unmarked(text).split('\n'), code = closedFences(lines);
  const out: string[][] = [];
  let cur: string[] = [];
  const close = () => { if (cur.some((l) => l.trim())) out.push(cur); cur = []; };
  lines.forEach((line, i) => {
    if (code[i]) { if (code[i] === 'open' && mode === 'line') close(); cur.push(line); if (code[i] === 'close' && mode === 'line') close(); return; }
    if (mode === 'line') {
      const goesOn = cur.length > 0 && (isContinuation(line) || (TABLE_LINE.test(line) && TABLE_LINE.test(cur[cur.length - 1])));
      if (!goesOn) close();
      if (line.trim()) cur.push(goesOn ? line : line.replace(/^\s+/, ''));
      return;
    }
    // a blank line ends the piece, unless all it holds so far is a heading: that names what comes next
    if (!line.trim()) { if (cur.every((l) => !l.trim() || HEADING_LINE.test(l))) { if (cur.length) cur.push(line); return; } close(); return; }
    if (HEADING_LINE.test(line) && cur.some((l) => l.trim() && !HEADING_LINE.test(l))) close();
    cur.push(line);
  });
  close();
  return out.map((p) => p.join('\n').trim());
}

const OF_KIND: Record<DraftKind, ParsedKind> = { note: 'note', thought: 'thought', truth: 'fact', output: 'asset' };
const OF_TRUTH: Record<ContextType, ContextBlockKind> = { Fact: 'fact', Observation: 'observation', Decision: 'decision', Principle: 'principle', Constraint: 'constraint' };
/** what the rows are to be: the kind she is adding. The answer to a request came here as an output by itself, so cut it is read by its own words */
export const rowKindOf = (d: Pick<AddDraft, 'kind' | 'kindPicked' | 'answer' | 'truthType'>): ParsedKind => (d.kind === 'output' && d.answer && !d.kindPicked ? 'thought' : d.kind === 'truth' && d.truthType ? OF_TRUTH[d.truthType] : OF_KIND[d.kind]);

/** a text → blocks. A typed «فرض: …» is a kind she wrote, and «؟» at the end a question; nothing else is read from the words */
export function cutText(text: string, mode: CutMode, kind: ParsedKind): ParsedBlock[] {
  if (mode === 'shape') {
    const named = parseByHeadings(text);
    if (named) return named.map((b) => (b.kind === 'paragraph' ? { ...b, kind } : b));
    const cut = parseByStructure(text);
    if (cut) return cut.map((b) => (kind === 'thought' ? { ...b, kind: b.kind === 'question' ? 'question' : 'thought' } : { ...b, kind, kindGuessed: false }));
  }
  return piecesOf(text, mode === 'shape' ? 'paragraph' : mode).map((piece, i): ParsedBlock => {
    const said = readLabel(piece);
    const body = said ? said.rest : mode === 'line' ? piece.replace(TYPED_ITEM, '') : piece;
    const own: ParsedKind = said ? (said.label.family === 'truth' ? OF_TRUTH[said.label.kind] : said.label.kind)
      : kind === 'thought' && !body.includes('\n') && isQuestionLine(body) ? 'question' : kind;
    return { id: `p${i}`, kind: own, title: rawImportTitle(body), markdown: body, method: 'raw', ...(own === 'question' && !said ? { kindGuessed: true } : {}) };
  }).filter((b) => b.markdown.trim());
}

/** the words of a row as they go back into the box */
export const wordsOf = (r: ReviewRow): string => {
  const whole = noteText(r);
  return whole === r.markdown ? r.markdown.trim() : `## ${r.title}\n\n${r.markdown.trim()}`;
};
/** the words without those of a row that is stored: only where they stand as she cut them; other words are never touched */
function without(text: string, row: ReviewRow): string {
  const piece = wordsOf(row), at = text.indexOf(piece);
  const [from, long] = at >= 0 ? [at, piece.length] : [text.indexOf(row.markdown.trim()), row.markdown.trim().length];
  if (from < 0) return text;
  // a whole line or more, never a part of another sentence
  const before = text.slice(0, from), after = text.slice(from + long);
  if (!/(^|\n)[ \t]*(?:[-*•–—]|[\d۰-۹]+[.)])?[ \t]*$/.test(before) || !/^[ \t]*(\n|$)/.test(after)) return text;
  return `${before.replace(/[^\n]*$/, '').trimEnd()}\n\n${after.trimStart()}`.trim();
}

/** the review of these words. What is stored, and what may be, stands; every row still open gives its place to the new ones */
export function cutAgain(d: AddDraft, mode: CutMode, newId: () => string, blocks?: ParsedBlock[], bound?: BoundRequest): AddDraft {
  const kept = d.review?.rows.filter((r) => !unsent(r)) ?? [];
  const rows = (blocks ?? cutText(d.text, mode, rowKindOf(d))).map((b): ReviewRow => ({ ...b, id: newId() }));
  // the mark of the request goes with the words of a stored row: what it said stays here
  const to = bound?.packId || !d.review?.bound ? bound : d.review.bound;
  return { ...d, reviewing: true, ...(to?.packId ? { packId: to.packId, answer: true } : {}), review: { mode, cutFrom: d.text, rows: [...kept, ...rows], ...(to ? { bound: to } : {}), ...(d.review?.replaced ? { replaced: true } : {}) } };
}

/** her change to the rows: arranging them, never storing */
export const arrange = (d: AddDraft, change: (rows: ReviewRow[]) => ReviewRow[]): AddDraft => (d.review ? { ...d, review: { ...d.review, rows: change(d.review.rows), touched: true } } : d);
export const patchRow = (d: AddDraft, id: string, patch: Partial<ReviewRow>): AddDraft => (d.review ? { ...d, review: { ...d.review, rows: d.review.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) } } : d);

/** what became of a row that was sent. Stored or unknown, its words are no longer in the box; refused, they are again */
export function settleRow(d: AddDraft, id: string, now: { done: string; outcome: RowOutcome } | { unknownSince: number } | { why: string }): AddDraft {
  if (!d.review) return d;
  const was = d.review.rows.find((r) => r.id === id);
  if (!was || was.done) return d;
  const moved = wordsMoved(d);
  const next: ReviewRow = { ...was, sending: undefined, why: undefined, unknownSince: undefined, ...now, ...('unknownSince' in now && was.unknownSince !== undefined ? { unknownSince: was.unknownSince } : {}) };
  const rows = d.review.rows.map((r) => (r.id === id ? next : r));
  // a refused row that was never in doubt changed nothing about the words
  if ((unsent(was) || was.sending) && unsent(next)) return { ...d, review: { ...d.review, rows } };
  const left = rows.filter(unsent).map(wordsOf).join('\n\n');
  return { ...d, text: moved ? (unsent(next) ? d.text : without(d.text, was)) : left, review: { ...d.review, rows, cutFrom: left } };
}
/** the page went away while it was being sent: nobody read its answer, so it may be stored */
export const lostOnTheWay = (d: AddDraft): AddDraft => (d.review?.rows ?? []).filter((r) => r.sending && !r.done).reduce((x, r) => settleRow(x, r.id, { unknownSince: r.unknownSince ?? Date.parse(d.at) }), d);
/** the server has forgotten which acts it did by now, so the same key says nothing: she looks, and says which it was */
export const tooOldToAsk = (r: ReviewRow, now: number): boolean => r.unknownSince !== undefined && now - r.unknownSince >= ACT_LIFE_MS;

/** the words of `from` under those of `into`, in the kind and place she said; nothing of either is lost */
export function mergeRows(rows: readonly ReviewRow[], fromId: string, intoId: string, as: Partial<Pick<ReviewRow, 'kind' | 'choice'>> = {}): ReviewRow[] {
  const from = rows.find((r) => r.id === fromId), into = rows.find((r) => r.id === intoId);
  if (!from || !into || from === into || !isOpen(from) || !isOpen(into)) return [...rows];
  const first = rows.indexOf(from) < rows.indexOf(into) ? from : into, second = first === from ? into : from;
  const own = noteText(second) === second.markdown;
  const markdown = `${first.markdown.trim()}\n\n${own ? '' : `### ${second.title}\n\n`}${second.markdown.trim()}`;
  const one: ReviewRow = { ...into, title: first.title, titleEdited: first.titleEdited, kindGuessed: false, why: undefined, ...as, markdown };
  return rows.flatMap((r) => (r === first ? [one] : r === second ? [] : [r]));
}
