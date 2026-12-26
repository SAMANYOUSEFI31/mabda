/**
 * What is a NOTE to the person, and what is only where a thought is kept (decisions §۱۰۶).
 *
 * Every thought she writes in «افزودن» is stored as a line of a `Note` row, and the Thought points to it. That row is bookkeeping:
 * she wrote a thought, not a note. Shown as a note too, one sentence stood in «فکر» twice, under two names. What she wrote it AS
 * decides, and that is known when it is written (`Note.asThought`, set by the server on creation), so a note of hers stays a note
 * even after every line of it has been marked as a thought. A row from before the field is known has only its text to go by.
 *
 * One rule for every place that lists or counts notes: «فکر», the sections of «مبنا», Home, search and the delete dialog. Pure.
 */
import type { Note, Thought } from '../types';
import { isPendingNote } from './pendingNote';
import { parseThinking } from './thinkingMarkers';

const BULLET = /^[\s\u200c\u200f]*(?:[-*•–—]|گزینه\s*[\d۰-۹٠-٩]*\s*[:：])\s*/;

type Line = Pick<Thought, 'sourceNoteId' | 'sourceLineKey' | 'sourceState' | 'kind'>;

/**
 * The hashes of the thoughts a text is made of, or null when it holds anything else: a line without a marker is a note's own words
 * (also a question found by its «؟»: she did not write it as a thought). The options under an open decision belong to it.
 */
function thoughtsOnly(content: string, isDecision: (hash: string) => boolean): string[] | null {
  const lines = content.split(/\r?\n/);
  const items = parseThinking(content).filter((i) => !i.inferred);
  if (!items.length) return null;
  const covered = new Set<number>();
  for (const it of items) {
    const end = it.endLine ?? it.line;
    for (let l = it.line; l <= end; l++) covered.add(l);
    if (it.kind === 'open_decision' || isDecision(it.hash)) for (let l = end + 1; l < lines.length && !covered.has(l) && BULLET.test(lines[l]); l++) covered.add(l);
  }
  return lines.every((l, i) => covered.has(i) || !l.trim()) ? items.map((i) => i.hash) : null;
}

/** is this text, as it is saved, thoughts and nothing else? (what the server records on a new note) */
export const writtenAsThought = (content: string): boolean => thoughtsOnly(content, () => false) !== null;

/**
 * Is this row only where thoughts are kept? Never when a thought of it is no longer stored (erased for good, or let go of its line):
 * then the row is the only place her words are, and it is shown.
 */
export function keepsThoughtsOnly(note: Pick<Note, 'id' | 'content' | 'asThought'>, thoughts: Line[]): boolean {
  if (note.asThought === false) return false;
  const mine = thoughts.filter((t) => t.sourceNoteId === note.id && !t.sourceState);
  const hashes = thoughtsOnly(note.content, (h) => mine.some((t) => t.sourceLineKey === h && t.kind === 'open_decision'));
  if (!hashes) return false;
  return isPendingNote(note.id) || hashes.every((h) => mine.some((t) => t.sourceLineKey === h));
}

/** the notes that are notes to her: what every list and every «N یادداشت» reads */
export function ownNotes<N extends Pick<Note, 'id' | 'content' | 'asThought'>>(notes: N[], thoughts: Line[]): N[] {
  const byNote = new Map<string, Line[]>();
  for (const t of thoughts) if (t.sourceNoteId) byNote.set(t.sourceNoteId, [...(byNote.get(t.sourceNoteId) ?? []), t]);
  return notes.filter((n) => !keepsThoughtsOnly(n, byNote.get(n.id) ?? []));
}
