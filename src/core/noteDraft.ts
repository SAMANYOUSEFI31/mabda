/**
 * Her own words (a line of a note, a whole note, a thought) on their way to «مبنا» through its form (decisions §۸۴, §۹۸, §۱۱۰). Pure: it only
 * prepares the form; nothing is saved until she says so there, because an observation claims a DAY and the words do not say one
 * («دیروز دیدم…»). The day offered is the day they were written, not the day she got round to them, and it stands in the form in
 * plain sight.
 */
import { nowDate } from './clock';
import type { ContextObject, ContextType, Note, ObjectSource, Thought } from '../types';
import { needsAnswer } from './answering';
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
export function lineDraft(note: Pick<Note, 'id' | 'nodeId' | 'createdAt' | 'workspaceId'>, raw: string, now = nowDate().toISOString()): ContextObject {
  const line = lineWords(raw);
  const said = truthLabel(line);
  const text = said?.rest.trim() || line;
  return { ...draftOf(note, text, { kind: 'note', noteId: note.id, lineKey: lineHash(line), quote: line, at: now }, now), type: said?.rest.trim() ? said.label.kind : guessType(text) };
}

/** a whole note (its card on the canvas) */
export function observationOfNote(note: Pick<Note, 'id' | 'nodeId' | 'createdAt' | 'workspaceId' | 'content'>, now = nowDate().toISOString()): ContextObject {
  return draftOf(note, withoutMarkers(note.content), { kind: 'note', noteId: note.id, at: now }, now);
}

/** a thought: saving the form closes it, like every «به مبنا» (`source.thoughtId`) */
export function observationOfThought(thought: Pick<Thought, 'id' | 'nodeId' | 'createdAt' | 'workspaceId' | 'text' | 'facets'>, now = nowDate().toISOString()): ContextObject {
  return { ...draftOf(thought, thought.text, { kind: 'user', thoughtId: thought.id, quote: thought.text, at: now }, now), ...(thought.facets ? { facets: thought.facets } : {}) };
}

/** a question or an open decision: the form opens on an empty answer (core/answering.ts), never on the question's own words */
export function answerToThought(thought: Pick<Thought, 'id' | 'kind' | 'nodeId' | 'createdAt' | 'workspaceId' | 'text' | 'facets'>, now = nowDate().toISOString()): ContextObject {
  return { ...observationOfThought(thought, now), type: thought.kind === 'open_decision' ? 'Decision' : 'Fact', title: '', content: '', observedOn: undefined };
}

/** «به مبنا» opens the item's form first, filled in, when there is one thing only she can say: the day of what she saw (§۹۸), or the section
 *  of words that have none (§۱۹۰). Else the press itself is the act, and its label names where it lands */
export const asksFirst = (type: ContextType, from: { nodeId: string } | undefined): boolean => type === 'Observation' || !from?.nodeId;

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

/**
 * «به مبنا» on a whole thought or a whole note, as the item it becomes: the one place that says so (decisions §۱۴۲). Her own act on one
 * thing of hers, so it is Confirmed at once (§۶۴), with the words as they were written as its origin. `form`: she went through the
 * item's form first (an observation, whose day she sees there; §۹۸), so its words, place, labels and dates are the ones she left in it.
 */
export function toBasis(from: { thought: Thought } | { note: Note }, type: ContextType, form?: Record<string, unknown>, now = nowDate().toISOString()) {
  const own = 'thought' in from ? from.thought : from.note;
  const words = 'thought' in from ? from.thought.text : withoutMarkers(from.note.content);
  const facets = 'thought' in from ? from.thought.facets : undefined;
  const said = (k: string, or: string): string => { const v = form?.[k]; return typeof v === 'string' && v.trim() ? v : or; };
  // a question never stands in for its answer: with none written, the item says nothing and the store refuses it (§۱۷۲)
  const content = said('content', 'thought' in from && needsAnswer(from.thought.kind) ? '' : words);
  const source: ObjectSource = 'thought' in from
    ? { kind: 'note', thoughtId: from.thought.id, ...(from.thought.sourceNoteId ? { noteId: from.thought.sourceNoteId } : {}), ...(from.thought.sourceLineKey ? { lineKey: from.thought.sourceLineKey } : {}), quote: words, at: now }
    : { kind: 'note', label: 'بوم فکر آزاد', noteId: from.note.id, at: now };
  return {
    // the thought's labels go with it (§۱۰۵); a form showed them, so there what it says holds
    ...(!form && facets ? { facets } : {}),
    ...Object.fromEntries(['reach', 'validUntil', 'record', 'facets', 'examples'].filter((k) => form?.[k] !== undefined).map((k) => [k, form![k]])),
    type, status: 'Confirmed' as const, provenance: 'User Input' as const, title: said('title', guessTitle(content)), content, nodeId: said('nodeId', own.nodeId),
    // with no day said, what she saw is dated by the day she wrote it down, not the day she sorted it
    ...(type === 'Observation' ? { observedOn: said('observedOn', tehranDay(own.createdAt)) } : {}),
    source,
  };
}
