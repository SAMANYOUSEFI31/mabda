/**
 * An open decision of «فکر» in the one graph of decisions (decisions §۱۱۴). It rests on other things by the same `depends_on` relation as
 * an item of «مبنا», so its order is read by the same planDecisions and shown the same way. No second mechanism, and no migration: a
 * relation's end is an id, and here it is a thought's.
 *
 * Only what is still open counts. A thought that was set aside or became an item is waited for by nobody: when it becomes an item its
 * relations go on to that item (server: carryDependencies), and when it is opened again they are its own again.
 */
import type { ContextObject, ContextRelationship } from '../types';
import { isActiveContext } from './contextStatus';
import { openThoughts } from './thinkingSpace';
import { stripAbout } from './thoughtAbout';
import type { NoteThinkingItem, ThinkingKind } from './thinkingMarkers';

/** what an open decision may wait for among her thoughts: something that has an answer to come. An idea has none */
export const WAITED_KINDS: readonly ThinkingKind[] = ['open_decision', 'question', 'assumption'];

/** what a thought is called where another item names it: its first line, without its «دربارهٔ» links */
export const thoughtTitle = (t: Pick<NoteThinkingItem, 'text'>): string => {
  const line = (stripAbout(t.text) || t.text).split('\n').map((l) => l.trim()).find(Boolean) ?? '';
  return line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line;
};

/** the open thoughts that stand at an end of a relation, as undecided decisions of the graph. For planDecisions only: never shown as items */
export function openDecisionNodes(objects: ContextObject[], thoughts: NoteThinkingItem[], relationships: ContextRelationship[]): ContextObject[] {
  const ends = new Set(relationships.filter((r) => r.type === 'depends_on').flatMap((r) => [r.sourceId, r.targetId]));
  return openThoughts({ thoughts, notes: [], objects }).filter((t) => t.id && ends.has(t.id) && !!t.kind && WAITED_KINDS.includes(t.kind)).map((t) => ({
    id: t.id!, workspaceId: '', type: 'Decision', status: 'Proposed', provenance: 'User Input', title: thoughtTitle(t), content: t.text, nodeId: t.nodeId, version: 1, createdAt: '', updatedAt: '',
  }));
}

/** the relations of an item or a thought as its form shows them: an end that is a closed thought is history, not something she can see or take off */
export function livingRelations(relationships: ContextRelationship[], thoughts: Array<{ id?: string; status?: string }>): ContextRelationship[] {
  const closed = new Set(thoughts.filter((t) => t.id && t.status === 'resolved').map((t) => t.id!));
  return closed.size ? relationships.filter((r) => !closed.has(r.sourceId) && !closed.has(r.targetId)) : relationships;
}

/** what an open decision can be said to rest on: the other open thoughts that have an answer to come, and the active items of «مبنا» */
export function restCandidates(id: string | undefined, objects: ContextObject[], thoughts: NoteThinkingItem[]): Array<Pick<ContextObject, 'id' | 'title' | 'content' | 'nodeId'> & { thought?: ThinkingKind }> {
  return [
    ...openThoughts({ thoughts, notes: [], objects }).filter((t) => t.id && t.id !== id && !!t.kind && WAITED_KINDS.includes(t.kind)).map((t) => ({ id: t.id!, title: thoughtTitle(t), content: t.text === thoughtTitle(t) ? '' : t.text, nodeId: t.nodeId, thought: t.kind! })),
    ...objects.filter((o) => isActiveContext(o) && !o.sample).map(({ id: oid, title, content, nodeId }) => ({ id: oid, title, content, nodeId })),
  ];
}
