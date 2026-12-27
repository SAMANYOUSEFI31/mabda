/**
 * Her own words (a line of a note, a whole note, a thought) on their way to «مبنا» through its form (decisions §۸۴, §۹۸, §۱۱۰). Pure: it only
 * prepares the form; nothing is saved until she says so there, because an observation claims a DAY and the words do not say one
 * («دیروز دیدم…»). The day offered is the day they were written, not the day she got round to them, and it stands in the form in
 * plain sight.
 */
import type { ContextObject, Note, ObjectSource, Thought } from '../types';
import { guessTitle, guessType } from './knowledgeGuess';
import { truthLabel } from './typedKind';
import { tehranDay } from './tehranDate';
import { lineHash, withoutMarkers } from './thinkingMarkers';

const BULLET = /^\s*(?:[-*•–—]|[\d۰-۹٠-٩]+[.)])\s+/;
/** what the line says, without the list sign it stood behind */
export const lineWords = (raw: string): string => raw.replace(/\\\s*$/, '').replace(BULLET, '').trim();

/**
 * One line of a note: any of the five kinds, chosen in the form. It opens on what the form itself would say of these words («تصمیم: …»
 * names its kind, else «واقعیت»), and carries the day of the note for when she says it is an observation (§۱۱۰).
 */
export function lineDraft(note: Pick<Note, 'id' | 'nodeId' | 'createdAt' | 'workspaceId'>, raw: string, now = new Date().toISOString()): ContextObject {
  const line = lineWords(raw);
  const said = truthLabel(line);
  const text = said?.rest.trim() || line;
  return { ...draftOf(note, text, { kind: 'note', noteId: note.id, lineKey: lineHash(line), quote: line, at: now }, now), type: said?.rest.trim() ? said.label.kind : guessType(text) };
}

/** a whole note (its card on the canvas) */
export function observationOfNote(note: Pick<Note, 'id' | 'nodeId' | 'createdAt' | 'workspaceId' | 'content'>, now = new Date().toISOString()): ContextObject {
  return draftOf(note, withoutMarkers(note.content), { kind: 'note', noteId: note.id, at: now }, now);
}

/** a thought: saving the form closes it, like every «به مبنا» (`source.thoughtId`) */
export function observationOfThought(thought: Pick<Thought, 'id' | 'nodeId' | 'createdAt' | 'workspaceId' | 'text' | 'facets'>, now = new Date().toISOString()): ContextObject {
  return { ...draftOf(thought, thought.text, { kind: 'user', thoughtId: thought.id, quote: thought.text, at: now }, now), ...(thought.facets ? { facets: thought.facets } : {}) };
}

function draftOf(from: { nodeId: string; createdAt: string; workspaceId: string }, text: string, source: ObjectSource, now: string): ContextObject {
  return {
    id: '', workspaceId: from.workspaceId, type: 'Observation', status: 'Confirmed', provenance: 'User Input',
    title: guessTitle(text), content: text, nodeId: from.nodeId, observedOn: tehranDay(from.createdAt), source,
    version: 1, createdAt: now, updatedAt: now,
  };
}

/** the live item already made from this very line: the line says so and opens it, instead of making a second one */
export function madeFromLine<T extends Pick<ContextObject, 'status' | 'source'>>(noteId: string, raw: string, objects: readonly T[]): T | undefined {
  const key = lineHash(lineWords(raw));
  return objects.find((o) => o.source?.kind === 'note' && o.source.noteId === noteId && o.source.lineKey === key && !o.source.thoughtId && o.status !== 'Archived');
}
