import crypto from 'node:crypto';
import type { SqlDatabase } from './sql/types.ts';

/**
 * «فرض» moves from «حقیقت» to «فکر» (docs/decisions §۵۸; docs/current/product/product-scope.md → «هویت بخش‌ها»). Every assumption that was
 * kept as a Fact with `assumption = 1` becomes ONE thought of kind 'assumption', with:
 *   • the same id — every output that carried it (`usedContext`), every relation, recorded request and judgement still points at it
 *   • the same text (title and content joined once), section, review date, version and dates
 *   • its history: each Change it had is moved word for word into the thought's events ('truth_history'); the version snapshots it
 *     had are only what those Changes already say, so they go with the object row (nothing is told twice, nothing stays behind)
 *   • its state: Confirmed / Needs Review → «رویش کار می‌کنم»; Proposed → a raw assumption (she never chose to work on it);
 *     Superseded → reviewed, it became what replaced it; Archived → reviewed, «غلط بود»
 *   • the raw thought it was made from (if any) stays as it was, resolved, and is linked as its parent (thought_derivations)
 * Examples Mabda wrote (`sample = 1`) are not hers: they are removed, not moved. Derived rows (embeddings, board positions) go.
 *
 * Self-contained on purpose (a later edit of src/core must not change what an old database becomes). Used by migration 34, and by
 * every restore of data written before it (a workspace backup, a database dump), so an old copy never brings an assumption back
 * into «حقیقت». Idempotent: a second run finds nothing to move.
 */
export const ASSUMPTIONS_MOVED_AT = 34;

type Row = Record<string, unknown>;
const eventId = () => `th_ev_${crypto.randomBytes(9).toString('hex')}`;

/** the one text of the thought: the content when it already says the title, else the title, then the content */
export function assumptionText(title: string, content: string): string {
  const t = (title ?? '').trim(), c = (content ?? '').trim();
  if (!c) return t;
  if (!t) return c;
  const norm = (x: string) => x.replace(/[\s‌]+/g, ' ').replace(/[.؟?!،:؛]+$/g, '').trim();
  return norm(c).includes(norm(t)) ? c : `${t}\n${c}`;
}

export function moveAssumptionsToThinking(db: SqlDatabase, scope?: { userId: string; workspaceId: string }): { moved: number; removedSamples: number } {
  const where = scope ? ' AND user_id = ? AND workspace_id = ?' : '';
  const args = scope ? [scope.userId, scope.workspaceId] : [];
  const rows = db.prepare(`SELECT * FROM context_objects WHERE assumption = 1${where} ORDER BY workspace_id, created_at, id`).all(...args) as Row[];
  let moved = 0, removedSamples = 0;
  const delObject = (id: string, u: string, w: string) => {
    db.prepare('DELETE FROM context_objects WHERE id = ? AND user_id = ? AND workspace_id = ?').run(id, u, w);
    db.prepare('DELETE FROM context_object_versions WHERE object_id = ? AND user_id = ? AND workspace_id = ?').run(id, u, w);
    db.prepare("DELETE FROM intelligence_embeddings WHERE item_kind = 'object' AND item_id = ? AND user_id = ? AND workspace_id = ?").run(id, u, w);
    db.prepare('DELETE FROM canvas_view_items WHERE item_ref = ? AND user_id = ? AND workspace_id = ?').run(`obj:${id}`, u, w);
  };
  const insEvent = db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)');
  for (const o of rows) {
    const id = o.id as string, u = o.user_id as string, w = o.workspace_id as string;
    if (o.sample) { delObject(id, u, w); removedSamples++; continue; }
    const status = o.status as string;
    const working = status === 'Confirmed' || status === 'Needs Review';
    const reviewed = status === 'Superseded' || status === 'Archived';
    const createdAt = o.created_at as string, updatedAt = o.updated_at as string;
    let source: { kind?: string; noteId?: string; thoughtId?: string; quote?: string } = {};
    try { source = o.source ? JSON.parse(o.source as string) : {}; } catch { /* a broken source is only a missing pointer */ }
    const note = source.noteId ? db.prepare('SELECT id FROM notes WHERE id = ? AND user_id = ? AND workspace_id = ?').get(source.noteId, u, w) : undefined;
    const existing = db.prepare('SELECT id FROM thoughts WHERE id = ?').get(id);
    if (existing) { delObject(id, u, w); continue; } // moved before (an interrupted restore): never a twin
    db.prepare(`INSERT INTO thoughts (id,user_id,workspace_id,node_id,kind,text,status,source_note_id,source_line,source_line_key,source_quote,inferred,resolved_object_id,created_at,updated_at,working_since,review_by,refuted_at,version)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      id, u, w, o.node_id, 'assumption', assumptionText(o.title as string, o.content as string), reviewed ? 'resolved' : 'open',
      note ? source.noteId : null, null, null, source.quote ?? null, 0,
      status === 'Superseded' ? (o.superseded_by_id ?? null) : null, createdAt, updatedAt,
      working || reviewed ? createdAt : null, working ? (o.review_by ?? null) : null, status === 'Archived' ? updatedAt : null, (o.version as number) ?? 1,
    );
    insEvent.run(eventId(), id, u, w, 'created', null, assumptionText(o.title as string, o.content as string), 'user', createdAt);
    // its history in «حقیقت», word for word, then the object row goes
    const changes = db.prepare('SELECT * FROM context_changes WHERE object_id = ? AND user_id = ? AND workspace_id = ? ORDER BY at, id').all(id, u, w) as Row[];
    for (const c of changes) {
      const parse = (v: unknown) => { try { return typeof v === 'string' ? JSON.parse(v) : undefined; } catch { return undefined; } };
      const change = { kind: c.kind, ...(c.reason ? { reason: c.reason } : {}), ...(c.actor_label ? { actorLabel: c.actor_label } : {}), fromVersion: c.from_version, toVersion: c.to_version, ...(c.before ? { before: parse(c.before) } : {}), ...(c.after ? { after: parse(c.after) } : {}) };
      insEvent.run(eventId(), id, u, w, 'truth_history', null, JSON.stringify(change), c.actor ?? 'user', c.at);
    }
    db.prepare('DELETE FROM context_changes WHERE object_id = ? AND user_id = ? AND workspace_id = ?').run(id, u, w);
    // and what it was when it left: every field a thought has no place for (facets, reach, end date, slot, provenance…) is kept here
    const parseJson = (v: unknown) => { try { return typeof v === 'string' ? JSON.parse(v) : undefined; } catch { return undefined; } };
    const last: Record<string, unknown> = { title: o.title, content: o.content, status, provenance: o.provenance, version: o.version };
    for (const [k, col] of [['facets', 'facets'], ['examples', 'examples'], ['draft', 'draft']] as const) if (o[col]) last[k] = parseJson(o[col]);
    for (const [k, col] of [['reach', 'reach'], ['validUntil', 'valid_until'], ['slotKey', 'slot_key'], ['reviewBy', 'review_by'], ['source', 'source']] as const) if (o[col]) last[k] = col === 'source' ? parseJson(o[col]) : o[col];
    insEvent.run(eventId(), id, u, w, 'truth_history', null, JSON.stringify({ kind: 'moved_to_thinking', reason: 'فرض از «مبنا» به «فکر» رفت', before: last }), 'system', updatedAt);
    if (working) insEvent.run(eventId(), id, u, w, 'working', null, (o.review_by as string | null) ?? null, 'system', createdAt);
    if (status === 'Archived') insEvent.run(eventId(), id, u, w, 'refuted', null, null, 'system', updatedAt);
    // the raw thought it was made from: kept, linked as the parent
    if (source.thoughtId && source.thoughtId !== id && db.prepare('SELECT id FROM thoughts WHERE id = ? AND user_id = ? AND workspace_id = ?').get(source.thoughtId, u, w)) {
      db.prepare('INSERT OR IGNORE INTO thought_derivations (parent_id, child_id, user_id, workspace_id, created_at) VALUES (?,?,?,?,?)').run(source.thoughtId, id, u, w, createdAt);
      db.prepare('UPDATE thoughts SET resolved_object_id = NULL WHERE id = ? AND resolved_object_id = ? AND user_id = ? AND workspace_id = ?').run(source.thoughtId, id, u, w);
    }
    delObject(id, u, w);
    moved++;
  }
  return { moved, removedSamples };
}
