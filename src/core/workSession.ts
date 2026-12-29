/**
 * «نشست»: work on ONE thought, with what she put beside it (decisions §۱۸۰). A section says which part of the space a thing belongs to;
 * a session says which question she is on, with which sources, and from where she goes on.
 *
 * It is a state of the thought, not a thing of its own: it has no name, no place in the tree and no list, so nothing new has to be kept in
 * order. It holds pointers and a draft; a source stays where it is. Of an item of «مبنا» it holds the VERSION she put there: what she has
 * been working with does not change under her hands when the item does, and what she makes of it says that version.
 * Pure: read by the server (what is stored) and the page (what is shown).
 */
import type { ContextObject, GeneratedDeliverable, Note, SessionSource, Thought, ThoughtSession, UsedContextRef } from '../types';
import { headId } from './rerequest.ts';

const KINDS = ['object', 'note', 'thought', 'asset'] as const;
export const sourceKey = (s: Pick<SessionSource, 'kind' | 'id'>): string => `${s.kind}:${s.id}`;

/** what a session says, from anything (a request, a stored cell, a copy on this device); null: not one. Each source once, unknown fields dropped */
export function readSession(raw: unknown): Pick<ThoughtSession, 'sources' | 'draft'> | null {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { sources?: unknown }).sources)) return null;
  const { sources, draft } = raw as { sources: unknown[]; draft?: unknown };
  const seen = new Set<string>();
  const out: SessionSource[] = [];
  for (const x of sources) {
    if (!x || typeof x !== 'object') return null;
    const { kind, id, version } = x as Partial<SessionSource>;
    if (!kind || !KINDS.includes(kind) || typeof id !== 'string' || !id) return null;
    if (kind === 'object' && !(Number.isInteger(version) && version! >= 1)) return null;
    if (seen.has(`${kind}:${id}`)) continue;
    seen.add(`${kind}:${id}`);
    out.push(kind === 'object' ? { kind, id, version } : { kind, id });
  }
  return { sources: out, ...(typeof draft === 'string' && draft.trim() ? { draft } : {}) };
}

/** nothing chosen and nothing written: there is no session to keep */
export const emptySession = (s: Pick<ThoughtSession, 'sources' | 'draft'> | null | undefined): boolean => !s || (!s.sources.length && !s.draft?.trim());

export interface SourceRow {
  source: SessionSource;
  /** what it is called today; absent when it is gone */
  title?: string;
  nodeId?: string;
  /** `changed`: the item says something else since · `replaced`: another item took its place · `away`: archived · `gone`: deleted */
  state: 'same' | 'changed' | 'replaced' | 'away' | 'gone';
  /** the version it has today, when it is another one */
  nowVersion?: number;
}
type Lists = { objects: ContextObject[]; notes: Note[]; thoughts: Thought[]; outputs: GeneratedDeliverable[] };

/** each source as it stands today, in the order she put them */
export function sourceRows(sources: SessionSource[], l: Lists, titleOfText: (text: string) => string): SourceRow[] {
  return sources.map((source): SourceRow => {
    if (source.kind === 'object') {
      const o = l.objects.find((x) => x.id === source.id);
      if (!o) return { source, state: 'gone' };
      const at = { source, title: o.title, nodeId: o.nodeId };
      if (o.status === 'Superseded') return { ...at, state: 'replaced' };
      if (o.status === 'Archived') return { ...at, state: 'away' };
      return o.version !== source.version ? { ...at, state: 'changed', nowVersion: o.version } : { ...at, state: 'same' };
    }
    if (source.kind === 'note') { const n = l.notes.find((x) => x.id === source.id); return n ? { source, title: titleOfText(n.content), nodeId: n.nodeId, state: 'same' } : { source, state: 'gone' }; }
    if (source.kind === 'thought') { const t = l.thoughts.find((x) => x.id === source.id); return t ? { source, title: titleOfText(t.text), nodeId: t.nodeId, state: 'same' } : { source, state: 'gone' }; }
    const d = l.outputs.find((x) => x.id === source.id);
    return d ? { source, title: d.title, ...(d.nodeIds?.[0] ? { nodeId: d.nodeIds[0] } : {}), state: 'same' } : { source, state: 'gone' };
  });
}

/** what an output made here rests on: the items of «مبنا» beside her, in the version she had, with where they are said to be */
export const basisOf = (sources: SessionSource[], objects: ContextObject[], placeOf: (nodeId: string) => string): UsedContextRef[] =>
  sources.flatMap((s) => {
    const o = s.kind === 'object' ? objects.find((x) => x.id === s.id) : undefined;
    return o ? [{ id: o.id, version: s.version!, nodeId: o.nodeId, place: placeOf(o.nodeId) }] : [];
  });

/** what a request started here carries: today's text of the items still in force, and the open thoughts. Never a note or an output */
export function requestOf(sources: SessionSource[], l: Pick<Lists, 'objects' | 'thoughts'>): { objectIds: string[]; thoughtIds: string[] } {
  const byId = new Map(l.objects.map((o) => [o.id, o]));
  const objectIds = sources.filter((s) => s.kind === 'object').map((s) => headId(s.id, byId)).filter((id) => byId.get(id)?.status === 'Confirmed');
  const thoughtIds = sources.filter((s) => s.kind === 'thought').map((s) => s.id).filter((id) => l.thoughts.some((t) => t.id === id && t.status === 'open'));
  return { objectIds: [...new Set(objectIds)], thoughtIds: [...new Set(thoughtIds)] };
}
