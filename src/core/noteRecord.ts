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
import type { ItemState } from './itemActions';
import type { Note, Thought } from '../types';
import { needsAnswer } from './answering';
import { isPendingNote } from './pendingNote';
import { parseThinking, withoutMarkers } from './thinkingMarkers';
import { foldLines, markdownExcerpt } from './markdownPlain';
import { OPTION_LINE } from './lineShape';


type Line = Pick<Thought, 'sourceNoteId' | 'sourceLineKey' | 'sourceState' | 'kind'> & { id?: string };

/** the thoughts written in a text, each with every line that is its own: the lines it goes on over, and the options under an open decision */
function blocks(content: string, isDecision: (hash: string) => boolean): Array<{ hash: string; from: number; to: number }> {
  const lines = content.split(/\r?\n/);
  const items = parseThinking(content).filter((i) => !i.inferred);
  const starts = new Set(items.map((i) => i.line));
  return items.map((it) => {
    let to = it.endLine ?? it.line;
    if (it.kind === 'open_decision' || isDecision(it.hash)) while (to + 1 < lines.length && !starts.has(to + 1) && OPTION_LINE.test(lines[to + 1])) to++;
    return { hash: it.hash, from: it.line, to };
  });
}

/**
 * The hashes of the thoughts a text is made of, or null when it holds anything else: a line without a marker is a note's own words
 * (also a question found by its «؟»: she did not write it as a thought).
 */
function thoughtsOnly(content: string, isDecision: (hash: string) => boolean): string[] | null {
  const own = blocks(content, isDecision);
  if (!own.length) return null;
  return content.split(/\r?\n/).every((l, i) => !l.trim() || own.some((b) => i >= b.from && i <= b.to)) ? own.map((b) => b.hash) : null;
}

/** what a thought's row holds of it, as she wrote it, and the row without it (erasing a thought for good takes both, §۱۰۶) */
export function recordOf(content: string, thought: Pick<Thought, 'sourceLine' | 'sourceLineKey' | 'kind'>): { text: string; rest: string } | null {
  const b = blocks(content, (h) => h === thought.sourceLineKey && thought.kind === 'open_decision').find((x) => x.from === thought.sourceLine && x.hash === thought.sourceLineKey);
  if (!b) return null;
  const lines = content.split(/\r?\n/);
  return { text: lines.slice(b.from, b.to + 1).join('\n'), rest: [...lines.slice(0, b.from), ...lines.slice(b.to + 1)].join('\n') };
}

/** is this text, as it is saved, thoughts and nothing else? (what the server records on a new note) */
export const writtenAsThought = (content: string): boolean => thoughtsOnly(content, () => false) !== null;

/**
 * Is this row only where thoughts are kept? Never when a thought of it is no longer stored (erased for good, or let go of its line):
 * then the row is the only place her words are, and it is shown.
 */
export function keepsThoughtsOnly(note: Pick<Note, 'id' | 'content' | 'asThought'>, thoughts: Line[]): boolean {
  if (note.asThought === false) return false;
  if (note.asThought === true && thoughts.some((t) => t.id === note.id)) return true;
  const mine = thoughts.filter((t) => t.sourceNoteId === note.id && !t.sourceState);
  const hashes = thoughtsOnly(note.content, (h) => mine.some((t) => t.sourceLineKey === h && t.kind === 'open_decision'));
  if (!hashes) return false;
  return isPendingNote(note.id) || hashes.every((h) => mine.some((t) => t.sourceLineKey === h));
}

/** the form this id has now: an open thought, or a note that is still a note. A kept id opens that form, not the one it had */
export function livingKind(id: string, notes: Array<Pick<Note, 'id' | 'content' | 'asThought'>>, thoughts: Array<Line & { status?: string }>): 'note' | 'thought' | undefined {
  if (thoughts.some((t) => t.id === id && t.status !== 'resolved')) return 'thought';
  if (ownNotes(notes, thoughts).some((n) => n.id === id)) return 'note';
  return undefined;
}

/** the notes that are notes to her: what every list and every «N یادداشت» reads */
export function ownNotes<N extends Pick<Note, 'id' | 'content' | 'asThought'>>(notes: N[], thoughts: Line[]): N[] {
  const byNote = new Map<string, Line[]>();
  for (const t of thoughts) {
    if (t.sourceNoteId) byNote.set(t.sourceNoteId, [...(byNote.get(t.sourceNoteId) ?? []), t]);
    if (t.id && t.id !== t.sourceNoteId) byNote.set(t.id, [...(byNote.get(t.id) ?? []), t]);
  }
  return notes.filter((n) => !keepsThoughtsOnly(n, byNote.get(n.id) ?? []));
}

/**
 * Does this thought hold nothing but its words? Only then can it become a note with nothing lost (decisions §۱۱۰). A kind alone is
 * not a loss: it is often read from a «؟», and it stays on the closed thought. The options of a decision, what it waits on or holds up (§۱۱۴), «رویش کار می‌کنم» with its
 * review day, labels and the work on it («نشست», §۱۸۰) have no place on a note.
 */
export const onlyWords = (t: Pick<Thought, 'workingSince' | 'reviewBy' | 'facets' | 'session'>, options: number, rests: boolean): boolean => options === 0 && !rests && !t.workingSince && !t.reviewBy && !t.facets?.length && !t.session;

/**
 * Can this whole note become one thought (decisions §۱۱۰)? Not when a line of it already is one: then her answer about the text was
 * «it holds several things», and each goes its own way.
 */
export const wholeNote = (content: string, holdsThoughts: boolean): boolean => !!content.trim() && !holdsThoughts;

/** several thoughts kept together, an open question among them: sent whole, the question would stand in «مبنا» as settled (§۱۷۲) */
export const holdsQuestion = (note: Pick<Note, 'id' | 'content' | 'asThought'>, thoughts: Array<Line & { status?: string }>): boolean =>
  thoughts.some((t) => t.sourceNoteId === note.id && !t.sourceState && t.status !== 'resolved' && needsAnswer(t.kind)) && keepsThoughtsOnly(note, thoughts);

/**
 * The one line of a note that has only one, and is not a thought yet; null otherwise (decisions §۱۴۶). There the line IS the note, so what
 * is done with either is one list: a mark on the line would leave the same sentence twice, as a note and as a thought.
 */
export function onlyLine(content: string, holdsThoughts: boolean): string | null {
  const written = content.split(/\r?\n/).filter((l) => l.trim());
  return written.length === 1 && wholeNote(content, holdsThoughts) ? written[0] : null;
}

/** what the «⋯» of a note depends on (core/itemActions.ts), read the same way in the list and on the canvas */
export const noteState = (n: Pick<Note, 'id' | 'content' | 'earlierTexts'>, thoughts: Array<{ noteId: string; sourceState?: string }>): ItemState['note'] =>
  ({ whole: wholeNote(n.content, thoughts.some((t) => t.noteId === n.id && !t.sourceState)), earlier: !!n.earlierTexts });

/** the words a note is known by in a list (decisions §۱۷۴): its first line, and what comes right after it. Without its marks, whatever its length */
export function firstWords(content: string): { first: string; rest: string } {
  const [first = '', ...rest] = markdownExcerpt(withoutMarkers(content)).split('\n').map((l) => l.trim()).filter(Boolean);
  return { first, rest: foldLines(rest.slice(0, 12)) };
}
