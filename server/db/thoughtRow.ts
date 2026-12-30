/**
 * The one writer of a thought's row and of its history (decisions §۱۳۹). A change says, in the same call, what the thought's history
 * tells about it, or why it tells nothing: a write that forgot its event cannot be typed. `scripts/writers.test.ts` keeps every other
 * file from writing these two tables. Plain functions over the database, so the permanent delete and the Repo use the same ones.
 */
import type { Thought, ThoughtSession } from '../../src/types/index.ts';
import { type Scope, newId, now } from './repo/shared.ts';
import type { SqlDatabase } from './sql/types.ts';

export type ThoughtEventKind =
  | 'created' | 'became_thought' | 'revised' | 'reclassified' | 'moved' | 'moved_why' | 'about_updated' | 'rests_on'
  | 'working' | 'not_working' | 'review_date' | 'confirmed' | 'refuted'
  | 'resolved' | 'set_aside' | 'kept_as_note' | 'reopened'
  | 'source_line_deleted' | 'source_note_deleted';
export interface ThoughtEvent { event: ThoughtEventKind; before?: string | null; after?: string | null }
/** what the history says; `quiet` = it says nothing, and why */
export type ThoughtSaid = ThoughtEvent | ThoughtEvent[] | { quiet: string };

/** the columns a change may set; a name that is absent is left as it is, `null` empties it */
export interface ThoughtSet {
  nodeId?: string; kind?: Thought['kind']; text?: string; status?: Thought['status']; inferred?: boolean; version?: number; facets?: string[] | null;
  sourceNoteId?: string; sourceLine?: number; sourceLineKey?: string; sourceQuote?: string; sourceState?: Thought['sourceState'] | null;
  resolvedObjectId?: string | null; resolvedRemoved?: true; workingSince?: string | null; reviewBy?: string | null; refutedAt?: string; session?: ThoughtSession | null;
  /** the day it was last touched; left out when something else moved it (its section was removed) */
  updatedAt?: string;
}
const COLUMN: Record<keyof ThoughtSet, string> = {
  nodeId: 'node_id', kind: 'kind', text: 'text', status: 'status', inferred: 'inferred', version: 'version', facets: 'facets',
  sourceNoteId: 'source_note_id', sourceLine: 'source_line', sourceLineKey: 'source_line_key', sourceQuote: 'source_quote', sourceState: 'source_state',
  resolvedObjectId: 'resolved_object_id', resolvedRemoved: 'resolved_removed', workingSince: 'working_since', reviewBy: 'review_by', refutedAt: 'refuted_at', session: 'work_session',
  updatedAt: 'updated_at',
};
const stored = (v: unknown): unknown => (typeof v === 'boolean' ? Number(v) : v !== null && typeof v === 'object' ? JSON.stringify(v) : v);

/** a step in a thought's history whose change is in another table (what it is about, what it rests on) */
export function sayThought(db: SqlDatabase, s: Scope, id: string, said: ThoughtEvent, at: string): void {
  db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(newId('th_ev'), id, s.userId, s.workspaceId, said.event, said.before ?? null, said.after ?? null, 'user', at);
}

/** change a thought's row and say so in its history, as one unit */
export function changeThought(db: SqlDatabase, s: Scope, id: string, set: ThoughtSet, said: ThoughtSaid, at: string = set.updatedAt ?? now()): void {
  const names = (Object.keys(set) as Array<keyof ThoughtSet>).filter((k) => set[k] !== undefined);
  db.transaction(() => {
    db.prepare(`UPDATE thoughts SET ${names.map((k) => `${COLUMN[k]} = ?`).join(', ')} WHERE id = ? AND workspace_id = ? AND user_id = ?`)
      .run(...names.map((k) => stored(set[k])), id, s.workspaceId, s.userId);
    if (!('quiet' in said)) for (const e of [said].flat()) sayThought(db, s, id, e, at);
  })();
}

/** a new thought, with the first line of its history */
export function addThought(db: SqlDatabase, s: Scope, t: Thought): void {
  db.transaction(() => {
    db.prepare(`INSERT INTO thoughts (id,user_id,workspace_id,node_id,kind,text,status,source_note_id,source_line,source_line_key,source_quote,inferred,resolved_object_id,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(t.id, s.userId, s.workspaceId, t.nodeId, t.kind, t.text, t.status,
      t.sourceNoteId ?? null, t.sourceLine ?? null, t.sourceLineKey ?? null, t.sourceQuote ?? null, t.inferred ? 1 : 0, t.resolvedObjectId ?? null, t.createdAt, t.updatedAt);
    sayThought(db, s, t.id, { event: 'created', after: t.text }, t.createdAt);
  })();
}
