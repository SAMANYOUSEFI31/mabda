/**
 * Her own words (a line of a note, a whole note, a thought) on their way to «مبنا» as an observation (decisions §۸۴, §۹۸). Pure: it only
 * prepares the form; nothing is saved until she says so there, because an observation claims a DAY and the words do not say one
 * («دیروز دیدم…»). The day offered is the day they were written, not the day she got round to them, and it stands in the form in
 * plain sight.
 */
import type { ContextObject, Note, ObjectSource, Thought } from '../types';
import { guessTitle } from './knowledgeGuess';
import { tehranDay } from './tehranDate';
import { lineHash, withoutMarkers } from './thinkingMarkers';

const BULLET = /^\s*(?:[-*•–—]|[\d۰-۹٠-٩]+[.)])\s+/;
/** what the line says, without the list sign it stood behind */
export const lineWords = (raw: string): string => raw.replace(/\\\s*$/, '').replace(BULLET, '').trim();

export function observationDraft(note: Pick<Note, 'id' | 'nodeId' | 'createdAt' | 'workspaceId'>, raw: string, now = new Date().toISOString()): ContextObject {
  const text = lineWords(raw);
  return draftOf(note, text, { kind: 'note', noteId: note.id, lineKey: lineHash(text), quote: text, at: now }, now);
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
