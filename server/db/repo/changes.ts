/**
 * The append-only Change log (what happened to knowledge; `reason` is for people only).
 * Part of the Repo (server/db/repo/index.ts): the methods are mixed into `Repo`, so `this` is the whole Repo and every
 * call and every transaction behaves exactly as when it was one class. See docs/current/engineering/architecture.md → «نقشهٔ پوشه‌ها».
 */
import type { Repo } from './index.ts';
import { ChangeMeta, Scope, newId, now, claimId } from './shared.ts';
import { actorOfSource } from '../../../src/core/changeLog.ts';
import type { Touched } from '../changeSet.ts';
import type { ChangedLog } from '../../../src/core/changeLogView.ts';
import type { ContextChange, ContextChangeActor, ContextChangeKind, ObjectSource } from '../../../src/types/index.ts';

type Row = Record<string, unknown>;
/** records about a section or a number (not an item) are read only on request */
const ITEMS_ONLY = "object_id NOT LIKE 'node:%' AND object_id NOT LIKE 'metric:%'";
const changeOf = (r: Row): ContextChange => ({
  id: r.id as string, workspaceId: r.workspace_id as string, objectId: r.object_id as string, fromVersion: r.from_version as number, toVersion: r.to_version as number,
  kind: r.kind as ContextChangeKind, actor: r.actor as ContextChangeActor, ...(r.actor_label ? { actorLabel: r.actor_label as string } : {}), ...(r.reason ? { reason: r.reason as string } : {}),
  ...(r.before ? { before: JSON.parse(r.before as string) } : {}), ...(r.after ? { after: JSON.parse(r.after as string) } : {}), at: r.at as string,
});

/** what one act did to the log: the rows it added, by id, or that it changed rows already there. Kept while the act is written (server/db/writeBoundary.ts) */
export interface LogJournal { added: Array<{ id: string; s: Scope }>; rewritten: boolean; /** the whole lists read since the last write (`Repo.once`) */ reads: Map<string, unknown>; /** every row it wrote to (server/db/changeSet.ts) */ touched?: Touched }
export const newJournal = (): LogJournal => ({ added: [], rewritten: false, reads: new Map() });

export const changesMethods = {
  importChange(this: Repo, s: Scope, c: ContextChange) {
    claimId(this.db, 'context_changes', c.id, s);
    if (this.journal) this.journal.rewritten = true;
    this.db.prepare('INSERT OR REPLACE INTO context_changes (id,user_id,workspace_id,object_id,from_version,to_version,kind,actor,actor_label,reason,before,after,at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(c.id, s.userId, s.workspaceId, c.objectId, c.fromVersion, c.toVersion, c.kind, c.actor, c.actorLabel ?? null, c.reason ?? null, c.before ? JSON.stringify(c.before) : null, c.after ? JSON.stringify(c.after) : null, c.at);
  },

  recordChange(this: Repo, s: Scope, c: { objectId: string; fromVersion: number; toVersion: number; kind: ContextChangeKind; meta?: ChangeMeta; before?: Record<string, unknown>; after?: Record<string, unknown>; source?: ObjectSource; at?: string }) {
    const inferred = actorOfSource(c.source);
    const actor = c.meta?.actor ?? inferred.actor;
    const label = c.meta?.label ?? (c.meta?.actor ? undefined : inferred.label);
    const id = newId('chg');
    this.journal?.added.push({ id, s });
    this.db.prepare('INSERT INTO context_changes (id,user_id,workspace_id,object_id,from_version,to_version,kind,actor,actor_label,reason,before,after,at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, s.userId, s.workspaceId, c.objectId, c.fromVersion, c.toVersion, c.kind, actor, label ?? null, c.meta?.reason?.trim() || null, c.before ? JSON.stringify(c.before) : null, c.after ? JSON.stringify(c.after) : null, c.at ?? now());
  },

  /** a row already in the log is changed or taken away (an erase for good): the only way to do it, so that the page is always told to read the log again */
  rewriteChanges(this: Repo, sql: string, ...args: unknown[]) {
    if (this.journal) this.journal.rewritten = true;
    this.db.prepare(sql).run(...args);
  },

  /** the act's part of one space's log, as the page keeps it: read back from the table, so what was rolled back on the way is not in it */
  changesOf(this: Repo, workspaceId: string, j: LogJournal): ChangedLog {
    if (j.rewritten) return 'reread';
    const mine = j.added.filter((r) => r.s.workspaceId === workspaceId);
    const ids = mine.map((r) => r.id);
    const rows: ContextChange[] = [];
    for (let i = 0; i < ids.length; i += 500) {
      const part = ids.slice(i, i + 500);
      rows.push(...(this.db.prepare(`SELECT * FROM context_changes WHERE workspace_id = ? AND user_id = ? AND ${ITEMS_ONLY} AND id IN (${part.map(() => '?').join(',')}) ORDER BY at, rowid`).all(workspaceId, mine[0].s.userId, ...part) as Row[]).map(changeOf));
    }
    return rows;
  },

  /**
   * The whole log asked for, oldest first, with NO cap: «قدیمی» is read from it and their silence says «all is current»,
   * while an item's last answer can be older than any number of later changes. A cap, on either end, would make them wrong without a word.
   */
  listChanges(this: Repo, s: Scope, f: { objectId?: string; since?: string; includeNodes?: boolean; fresh?: true } = {}): ContextChange[] {
    if (!f.includeNodes && !f.objectId && !f.since && !f.fresh) return this.once(s, 'changes', undefined, () => this.listChanges(s, { fresh: true }));
    const where = ['workspace_id = ?', 'user_id = ?']; const args: unknown[] = [s.workspaceId, s.userId];
    if (!f.includeNodes) where.push(ITEMS_ONLY);
    if (f.objectId) { where.push('object_id = ?'); args.push(f.objectId); }
    if (f.since) { where.push('at >= ?'); args.push(f.since); }
    return (this.db.prepare(`SELECT * FROM context_changes WHERE ${where.join(' AND ')} ORDER BY at, rowid`).all(...args) as Row[]).map(changeOf);
  },
};
