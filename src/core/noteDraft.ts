/**
 * A line of a note, on its way to «مبنا» as an observation (decisions §۸۴, §۹۸). Pure: it only prepares the form; nothing is saved
 * until she says so there, because an observation claims a DAY and the line does not say one. The day offered is the day the note was
 * written, not the day she got round to it, and it stands in the form in plain sight.
 */
import type { ContextObject, Note } from '../types';
import { guessTitle } from './knowledgeGuess';
import { tehranDay } from './tehranDate';
import { lineHash } from './thinkingMarkers';

const BULLET = /^\s*(?:[-*•–—]|[\d۰-۹٠-٩]+[.)])\s+/;
/** what the line says, without the list sign it stood behind */
export const lineWords = (raw: string): string => raw.replace(/\\\s*$/, '').replace(BULLET, '').trim();

export function observationDraft(note: Pick<Note, 'id' | 'nodeId' | 'createdAt' | 'workspaceId'>, raw: string, now = new Date().toISOString()): ContextObject {
  const text = lineWords(raw);
  return {
    id: '', workspaceId: note.workspaceId, type: 'Observation', status: 'Confirmed', provenance: 'User Input',
    title: guessTitle(text), content: text, nodeId: note.nodeId, observedOn: tehranDay(note.createdAt),
    source: { kind: 'note', noteId: note.id, lineKey: lineHash(text), quote: text, at: now },
    version: 1, createdAt: now, updatedAt: now,
  };
}

/** the live item already made from this very line: the line says so and opens it, instead of making a second one */
export function madeFromLine<T extends Pick<ContextObject, 'status' | 'source'>>(noteId: string, raw: string, objects: readonly T[]): T | undefined {
  const key = lineHash(lineWords(raw));
  return objects.find((o) => o.source?.kind === 'note' && o.source.noteId === noteId && o.source.lineKey === key && !o.source.thoughtId && o.status !== 'Archived');
}
