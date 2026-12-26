/**
 * Legacy Note-line syntax (idea, question, assumption, open decision).
 *
 * Architecture & boundaries:
 *  • The parser still interprets Note lines for legacy migration, compatibility, and Note-to-Thought synchronization.
 *  • The parser result alone is a projection / legacy candidate and may not have a persisted ID (`NoteThinkingItem.id`).
 *  • In the current model, a Thought is a persisted entity with a stable ID (`thoughts` table).
 *  • `noteId + line hash/sourceLineKey` is only used for anchoring, migration, and soft matching of legacy data; it is NOT the Thought's identity.
 *  • Note text is not the sole source of truth for Thoughts; editing or deleting a Note must not silently rewrite or delete a persisted Thought.
 *  • NO SYNTAX NEEDED: a line that ENDS with `؟` or `?` is an inferred question (an explicit marker on the same line wins). `markLine` writes a marker from a menu.
 *  • A thought of SEVERAL lines: every line but the last ends with `\` (the Markdown hard line break), so `- [ایده] الف\` / `ب\` / `ج` is ONE thought whose text is «الف⏎ب⏎ج».
 *  • Neither Notes nor Thoughts are injected into AI without explicit user request.
 *  • Promotion from Thought only creates Proposed Knowledge; it never directly creates Confirmed Truth.
 */

import type { ContextObject, Note, ThoughtKind, ThoughtStatus } from '../types';
import { jaccard, normalizeFa, titleTokens } from './contextEngine';

export type ThinkingKind = ThoughtKind;

export const THINKING_FA: Record<ThinkingKind, string> = { idea: 'ایده', question: 'سؤال', assumption: 'فرض', open_decision: 'تصمیم باز' };

export interface ThinkingItem {
  /** null: a thought with no kind yet («[فکر]», §۸۴) */
  kind: ThinkingKind | null;
  /** true when the kind was recognised from the line's ending (؟ / ?), not from a bracket marker */
  inferred?: boolean;
  /** the text after the marker (as the user wrote it, trimmed) */
  text: string;
  /** 0-based line of the note (the first one) */
  line: number;
  /** the last line of a thought that continues over several lines (absent = the same as `line`) */
  endLine?: number;
  /** hash of the normalised text (stable across whitespace / ZWNJ / digit-style changes) */
  hash: string;
}
export interface NoteThinkingItem extends ThinkingItem {
  /** its line / its note is gone; the thought stays and says so */
  sourceState?: 'line_deleted' | 'note_deleted';
  /** the knowledge it became was erased for good */
  resolvedRemoved?: boolean;
  /** a closed thought: the item of «مبنا» it became, or that it was reviewed as wrong */
  resolvedObjectId?: string;
  closedAs?: import('../types').Thought['closedAs'];
  refutedAt?: string;
  noteId: string;
  nodeId: string;
  /** Stable persisted identity; legacy parser results do not have one. */
  id?: string;
  status?: ThoughtStatus;
  sourceLineKey?: string;
  aboutObjectIds?: string[];
  /** «برچسب»ها (decisions §۱۰۵) */
  facets?: string[];
  aboutNodeIds?: string[];
  /** an assumption she works on («رویش کار می‌کنم»), and when it is looked at again (Thought.workingSince / reviewBy) */
  workingSince?: string;
  reviewBy?: string;
  /** note id + hash (+ #n for a repeated line), only for legacy-derived results */
  key: string;
}

/** Project a persisted Thought into the existing display shape without deriving identity from mutable text. */
export function thoughtItem(thought: import('../types').Thought): NoteThinkingItem | undefined {
  // a thought with no kind is a thought (free writing, decisions §۸۴): it is listed, searched, drawn and sent like any other
  const hash = thought.sourceLineKey ?? thought.id;
  return {
    id: thought.id, status: thought.status, sourceLineKey: thought.sourceLineKey, kind: thought.kind, text: thought.text,
    line: thought.sourceLine ?? -1, hash, noteId: thought.sourceNoteId ?? '',
    nodeId: thought.nodeId, key: thought.id,
    ...(thought.sourceState ? { sourceState: thought.sourceState } : {}),
    ...(thought.resolvedRemoved ? { resolvedRemoved: true } : {}),
    ...(thought.resolvedObjectId ? { resolvedObjectId: thought.resolvedObjectId } : {}),
    ...(thought.closedAs ? { closedAs: thought.closedAs } : {}),
    ...(thought.refutedAt ? { refutedAt: thought.refutedAt } : {}),
    ...(thought.aboutObjectIds ? { aboutObjectIds: thought.aboutObjectIds } : {}),
    ...(thought.aboutNodeIds ? { aboutNodeIds: thought.aboutNodeIds } : {}),
    ...(thought.workingSince ? { workingSince: thought.workingSince } : {}),
    ...(thought.reviewBy ? { reviewBy: thought.reviewBy } : {}),
    ...(thought.facets?.length ? { facets: thought.facets } : {}),
  };
}

const MARKS = '\\u200c\\u200d\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069\\ufeff';
const LEAD = new RegExp(`^[\\s${MARKS}]*(?:[-*•–—]|[\\d۰-۹٠-٩]+[.)])?[\\s${MARKS}]*`);
const MARKER = new RegExp(`^\\[[\\s${MARKS}]*(ایده|سؤال|سوال|فرض|تصمیم[\\s${MARKS}]*باز|فکر|idea|question|assumption|open[\\s${MARKS}]*decision|thought)[\\s${MARKS}]*\\][\\s${MARKS}]*[:：\\-–—]?[\\s${MARKS}]*`, 'i');

const KIND_OF = (raw: string): ThinkingKind | null => {
  const w = raw.replace(new RegExp(`[\\s${MARKS}]`, 'g'), '').toLowerCase();
  if (w === 'ایده' || w === 'idea') return 'idea';
  if (w === 'سؤال' || w === 'سوال' || w === 'question') return 'question';
  if (w === 'فرض' || w === 'assumption') return 'assumption';
  // «[فکر]»: a thought she has not given a kind (decisions §۸۴): free writing is a thought, its kind is optional
  if (w === 'فکر' || w === 'thought') return null;
  return 'open_decision';
};

/** FNV-1a over the normalised text — small, deterministic, no crypto needed */
export function lineHash(text: string): string {
  // punctuation is cosmetic (a «؟» that makes a line a question changes its KIND, which is recorded on its own); digits: normalizeFa makes them Latin
  const t = normalizeFa(text.replace(/\u200c/g, '')).replace(new RegExp(`[${MARKS}]`, 'g'), '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

/** the line ends with ؟ or ? (closing quotes / brackets / invisible marks / spaces after it are ignored); a heading (`#`) and a bare «؟» are not questions */
const TAIL = new RegExp(`[\\s${MARKS}»"')\\]}”’]*$`);
export function isQuestionLine(line: string): boolean {
  const t = line.replace(TAIL, '');
  if (!/[؟?]$/.test(t)) return false;
  const body = line.replace(LEAD, '').trim();
  if (!/\s/.test(body) && body.includes('://')) return false; // a bare link that ends with «?»
  return !body.startsWith('#') && /[\p{L}\p{N}]/u.test(t.slice(0, -1));
}

const HARD_BREAK = /\\[ \t]*$/;

export function parseThinking(content: string): ThinkingItem[] {
  const out: ThinkingItem[] = [];
  let open: ThinkingItem | undefined; // a marked thought whose previous line ended with `\`
  content.split(/\r?\n/).forEach((raw, line) => {
    if (open) {
      open.text = `${open.text}\n${raw.replace(HARD_BREAK, '').trim()}`;
      open.endLine = line;
      open.hash = lineHash(open.text);
      if (!HARD_BREAK.test(raw)) open = undefined;
      return;
    }
    const rest = raw.replace(LEAD, '');
    const m = MARKER.exec(rest);
    if (!m) {
      // a marker in the middle of a line is not a marker; but a line that ends with a question mark is a question
      if (isQuestionLine(rest)) out.push({ kind: 'question', inferred: true, text: rest.trim(), line, hash: lineHash(rest) });
      return;
    }
    const more = HARD_BREAK.test(rest);
    const text = rest.slice(m[0].length).replace(HARD_BREAK, '').trim();
    if (!text) return;
    const item: ThinkingItem = { kind: KIND_OF(m[1]), text, line, hash: lineHash(text) };
    out.push(item);
    if (more) open = item;
  });
  return out;
}

/** the 0-based lines that only CONTINUE the thought above them (not the first line of it): no badge, no marker menu */
export function continuationLines(content: string): Set<number> {
  const s = new Set<number>();
  for (const it of parseThinking(content)) if (it.endLine !== undefined) for (let l = it.line + 1; l <= it.endLine; l++) s.add(l);
  return s;
}

/** every thinking item of the notes, each with a unique key (note id + hash, `#n` for a repeated line) */
export function thinkingOf(notes: Pick<Note, 'id' | 'nodeId' | 'content'>[]): NoteThinkingItem[] {
  const out: NoteThinkingItem[] = [];
  for (const n of notes) {
    const seen = new Map<string, number>();
    for (const it of parseThinking(n.content)) {
      const k = `${n.id}:${it.hash}`;
      const c = (seen.get(k) ?? 0) + 1;
      seen.set(k, c);
      out.push({ ...it, noteId: n.id, nodeId: n.nodeId, key: c > 1 ? `${k}#${c}` : k });
    }
  }
  return out;
}

const SOFT = 0.6;
const sameLine = (a: string, b: string) => jaccard(titleTokens(a), titleTokens(b)) >= SOFT;

/** Resolve a legacy line reference by hash/text; persisted Thoughts use their stable ID first. */
export function findItem<T extends ThinkingItem>(items: T[], ref: { kind?: ThinkingKind; hash?: string; text?: string }): T | undefined {
  const exact = ref.hash ? items.find((i) => i.hash === ref.hash && (!ref.kind || i.kind === ref.kind)) : undefined;
  if (exact || !ref.text) return exact;
  return items.find((i) => (!ref.kind || i.kind === ref.kind) && sameLine(i.text, ref.text!));
}

/** has this item been turned into an object? (the object's `source` carries the note id and the line hash; an edited line still matches softly) */
export function convertedTo(item: NoteThinkingItem, objects: Pick<ContextObject, 'id' | 'status' | 'source'>[]): string | undefined {
  if (item.id) return item.status === 'resolved' ? item.id : objects.find((o) => o.source?.thoughtId === item.id && o.status !== 'Archived')?.id;
  return objects.find((o) => o.source?.kind === 'note' && o.source.noteId === item.noteId && o.status !== 'Archived'
    && (o.source.lineKey === item.hash || (!!o.source.quote && sameLine(o.source.quote, item.text))))?.id;
}

/** `##` sections of a note: two or more headings = «this part has grown, make it a node?» */
export function headingSections(content: string): Array<{ title: string; body: string }> {
  const lines = content.split(/\r?\n/);
  const out: Array<{ title: string; lines: string[] }> = [];
  for (const l of lines) {
    const m = /^##(?!#)\s*(.+?)\s*$/.exec(l);
    if (m) out.push({ title: m[1], lines: [] });
    else if (out.length) out[out.length - 1].lines.push(l);
  }
  return out.map((s) => ({ title: s.title, body: s.lines.join('\n').trim() }));
}
export const canSplit = (content: string) => headingSections(content).length >= 2;

/** the marker written for each kind (Persian; the parser reads Latin too) */
export const MARKER_OF: Record<ThinkingKind, string> = { idea: '[ایده]', question: '[سؤال]', assumption: '[فرض]', open_decision: '[تصمیم باز]' };
/** the marker of a thought, also one with no kind yet: «[فکر]» (decisions §۸۴) */
export const markerOf = (kind: ThinkingKind | null): string => (kind ? MARKER_OF[kind] : '[فکر]');

/**
 * «علامت‌گذاری»: put (or replace, or with `null` remove) the marker of line `line` — the user never types a bracket.
 * Only that line changes; its bullet / number, its text and every other line stay exactly as written. A line that is already
 * recognised as that kind (explicitly, or as a question by its «؟») is left as is. Pure.
 */
/** `'untyped'`: a thought with no kind yet («[فکر]», decisions §۸۴), unlike `null`, which takes the marker off */
export function markLine(content: string, line: number, kind: ThinkingKind | null | 'untyped'): string {
  const lines = content.split('\n');
  const raw = lines[line];
  if (raw === undefined) return content;
  const cr = raw.endsWith('\r') ? '\r' : '';
  const body = cr ? raw.slice(0, -1) : raw;
  const lead = LEAD.exec(body)?.[0] ?? '';
  const rest = body.slice(lead.length);
  const m = MARKER.exec(rest);
  const text = m ? rest.slice(m[0].length) : rest;
  if (!text.trim()) return content;
  if (kind === null) { if (!m) return content; lines[line] = `${lead}${text}${cr}`; return lines.join('\n'); }
  if (kind === 'untyped') { if (m && KIND_OF(m[1]) === null) return content; lines[line] = `${lead}${markerOf(null)} ${text}${cr}`; return lines.join('\n'); }
  if (m && KIND_OF(m[1]) === kind) return content;
  if (!m && kind === 'question' && isQuestionLine(rest)) return content;
  lines[line] = `${lead}${MARKER_OF[kind]} ${text}${cr}`;
  return lines.join('\n');
}

/** a line as it is SHOWN: the bracket marker is not displayed (the badge says it); bullet and text stay */
export function displayLine(line: string): string {
  const lead = LEAD.exec(line)?.[0] ?? '';
  const rest = line.slice(lead.length);
  const m = MARKER.exec(rest);
  return m ? `${lead}${rest.slice(m[0].length)}` : line;
}

/** a whole text without the thought markers at the start of its lines (a list sign before a marker goes with it): what a card shows */
export const withoutMarkers = (content: string): string =>
  content.split(/\r?\n/).map((l) => { const rest = l.replace(LEAD, ''); const m = MARKER.exec(rest); return m ? rest.slice(m[0].length) : l; }).join('\n');

/** the note IS one thought: one marked (or asked) thought and no other words */
export function isSingleThought(content: string): boolean {
  const items = parseThinking(content);
  if (items.length !== 1) return false;
  const { line, endLine = line } = items[0];
  return content.split(/\r?\n/).every((l, i) => (i >= line && i <= endLine) || !l.trim());
}

/** the kind a line currently has (explicit marker, or a question by its ending) — for the checked entry of the menu */
export function kindOfLine(line: string): ThinkingKind | null {
  const rest = line.replace(LEAD, '');
  const m = MARKER.exec(rest);
  if (m) return KIND_OF(m[1]);
  return isQuestionLine(rest) ? 'question' : null;
}
