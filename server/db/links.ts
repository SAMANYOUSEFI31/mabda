/**
 * Every link one record holds to another, in one list, and whether each still leads somewhere.
 *
 * The database does not keep these itself (no foreign keys): some links outlive what they point at ON PURPOSE (a thought keeps the
 * note it came from after the note is gone), and the two engines would refuse at different moments. So the rule is a list, with the
 * reason beside each exception, and in test runs it is asked at the end of EVERY transaction (`keepLinks`, put on by
 * server/db/database.ts with MABDA_CHECK_LINKS; the live server never pays for it). A new act needs no test of its own for it.
 * A new `…_id` column that is in neither list fails server/db/links.test.ts. See docs/decisions §۱۵۱.
 */
import type { SqlDatabase } from './sql/types.ts';

type Target = 'tree_nodes' | 'context_objects' | 'thoughts' | 'notes' | 'files' | 'metrics' | 'deliverables';
export interface Link {
  table: string; column: string;
  /** where it may lead: any one of these */
  to: Target[];
  /** a row of this kind only (a table that points at several things by a kind column) */
  when?: string;
  /** it may lead nowhere in this case, and why */
  unless?: { sql: string; why: string };
}

const node = (table: string): Link => ({ table, column: 'node_id', to: ['tree_nodes'] });
export const LINKS: Link[] = [
  { ...node('context_objects'), unless: { sql: "t.status IN ('Archived', 'Superseded')", why: 'history stays with the section it was in; on every way back it gets one that stands (objectRow.ts)' } },
  node('notes'), node('thoughts'), node('files'),
  { table: 'tree_nodes', column: 'parent_id', to: ['tree_nodes'] },
  { table: 'context_objects', column: 'superseded_by_id', to: ['context_objects'] },
  { table: 'context_object_versions', column: 'object_id', to: ['context_objects'] },
  // a thought may rest on an item or on another thought
  { table: 'context_relationships', column: 'source_id', to: ['context_objects', 'thoughts'] },
  { table: 'context_relationships', column: 'target_id', to: ['context_objects', 'thoughts'] },
  { table: 'thoughts', column: 'resolved_object_id', to: ['context_objects'] },
  { table: 'thoughts', column: 'source_note_id', to: ['notes'], unless: { sql: "t.source_state = 'note_deleted'", why: 'the note is gone and the thought says so; it keeps the quote' } },
  { table: 'thought_events', column: 'thought_id', to: ['thoughts'] },
  { table: 'thought_revisions', column: 'thought_id', to: ['thoughts'] },
  { table: 'thought_about', column: 'thought_id', to: ['thoughts'] },
  { table: 'thought_about', column: 'target_id', to: ['context_objects'], when: "t.target_kind = 'object'" },
  { table: 'thought_derivations', column: 'parent_id', to: ['thoughts'] },
  { table: 'thought_derivations', column: 'child_id', to: ['thoughts'] },
  { table: 'metrics', column: 'object_id', to: ['context_objects'] },
  { table: 'measurements', column: 'metric_id', to: ['metrics'] },
  { table: 'measurements', column: 'decision_id', to: ['context_objects'] },
  { table: 'file_chunks', column: 'file_id', to: ['files'] },
  { table: 'text_versions', column: 'owner_id', to: ['notes'], when: "t.owner_kind = 'note'" },
  { table: 'text_versions', column: 'owner_id', to: ['deliverables'], when: "t.owner_kind = 'output'" },
  { table: 'note_earlier_texts', column: 'note_id', to: ['notes'] },
  { table: 'context_judgments', column: 'object_id', to: ['context_objects'] },
  { table: 'contradiction_judgments', column: 'a_id', to: ['context_objects', 'thoughts'] },
  { table: 'contradiction_judgments', column: 'b_id', to: ['context_objects', 'thoughts'] },
];

/** a cell that holds a list of sections (JSON). No name says so, so a new one is added here by hand */
export const LIST_LINKS: Array<{ table: string; column: string; /** the row is left out, and why */ unless?: { sql: string; why: string } }> = [
  { table: 'context_objects', column: 'also_in' },
  { table: 'context_objects', column: 'effect_nodes', unless: { sql: "t.status IN ('Archived', 'Superseded')", why: 'archived with its section, it keeps where it applied; on every way back it gets one that stands (objectRow.ts)' } },
];

/** `…_id` columns that are not a link to a record that must be there, and why */
export const NOT_LINKS: Record<string, string> = {
  'activity_events.session_id': 'a visit, not a record',
  'activity_events.space_id': 'the test record outlives a space that was deleted',
  'auth_sessions.account_id': 'kept by the database itself (a foreign key)',
  'context_changes.object_id': 'the log says what happened, also to a section or a number; an erase for good rewrites it',
  'context_packs.spec_id': 'the workstream of a frozen part, also a built-in one that is in no table',
  'context_packs.deliverable_id': 'the kind of output asked for, not a stored output',
  'notes.source_file_id': 'the file may be deleted while its notes stay; «منبع» is shown only while the file is there',
  'intelligence_embeddings.item_id': 'kept by triggers of the database',
  'intelligence_suggestions.subject_id': 'kept by triggers of the database',
  'intelligence_reactions.suggestion_id': 'kept by the database itself (a foreign key)',
};

/** the links that lead nowhere now, as «table.column: how many» */
export function deadLinks(db: SqlDatabase): string[] {
  const out: string[] = [];
  for (const l of LINKS) {
    const nowhere = l.to.map((t) => `NOT EXISTS (SELECT 1 FROM ${t} n WHERE n.id = t.${l.column} AND n.workspace_id = t.workspace_id AND n.user_id = t.user_id)`).join(' AND ');
    const n = Number((db.prepare(`SELECT COUNT(*) AS n FROM ${l.table} t WHERE t.${l.column} IS NOT NULL AND t.${l.column} <> ''${l.when ? ` AND ${l.when}` : ''}${l.unless ? ` AND NOT (${l.unless.sql.replace(/^(t\.\w+)/, "COALESCE($1, '')")})` : ''} AND ${nowhere}`).get() as { n: number }).n);
    if (n) out.push(`${l.table}.${l.column}: ${n}`);
  }
  // read here and not in the query: the two engines open a JSON list each in its own way
  const key = (r: { user_id: string; workspace_id: string }, id: string) => JSON.stringify([r.user_id, r.workspace_id, id]);
  let sections: Set<string> | undefined;
  for (const l of LIST_LINKS) {
    const rows = db.prepare(`SELECT t.user_id, t.workspace_id, t.${l.column} AS ids FROM ${l.table} t WHERE t.${l.column} IS NOT NULL AND t.${l.column} <> '[]'${l.unless ? ` AND NOT (${l.unless.sql})` : ''}`).all() as Array<{ user_id: string; workspace_id: string; ids: string }>;
    if (!rows.length) continue;
    sections ??= new Set((db.prepare('SELECT user_id, workspace_id, id FROM tree_nodes').all() as Array<{ user_id: string; workspace_id: string; id: string }>).map((r) => key(r, r.id)));
    const n = rows.filter((r) => (JSON.parse(r.ids) as string[]).some((id) => !sections!.has(key(r, id)))).length;
    if (n) out.push(`${l.table}.${l.column}: ${n}`);
  }
  return out;
}

/**
 * For test runs: every outermost transaction on this database asks, before it is kept, whether all links still lead somewhere. An act
 * that leaves one to nothing is an error of ours, so it fails as any fault does and none of it is stored.
 */
export function keepLinks<T extends SqlDatabase>(db: T): T {
  const transaction = db.transaction.bind(db) as SqlDatabase['transaction'];
  let depth = 0;
  db.transaction = ((fn: (...a: unknown[]) => unknown) => transaction((...a: unknown[]) => {
    depth += 1;
    try {
      const out = fn(...a);
      const dead = depth === 1 ? deadLinks(db) : [];
      if (dead.length) { const said = `an act leaves a link to nothing: ${dead.join('، ')}`; console.error(said); throw new Error(said); } // printed too: a route answers a plain 500
      return out;
    } finally { depth -= 1; }
  })) as SqlDatabase['transaction'];
  return db;
}
