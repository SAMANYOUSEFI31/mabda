/**
 * Workspaces, the fair-use limits (src/core/limits.ts) and the demo flag.
 * Part of the Repo (server/db/repo/index.ts): the methods are mixed into `Repo`, so `this` is the whole Repo and every
 * call and every transaction behaves exactly as when it was one class. See docs/current/engineering/architecture.md → «نقشهٔ پوشه‌ها».
 */
import type { Repo } from './index.ts';
import { RepoError, Scope } from './shared.ts';
import { LIMITS, objectsRemaining, storageAllows, storageLimitMessage, workspaceLimitMessage } from '../../../src/core/limits.ts';
import { LIBRARY, purposeOf } from '../../../src/core/specs.ts';
import { chooseStartTemplate } from '../../../src/core/spaceTemplates.ts';
import { nextSpaceColor, spaceColorOf, withSpaceColors } from '../../../src/core/spaceColor.ts';
import type { Workspace } from '../../../src/types/index.ts';

/** fields of the removed subscription model that old rows, old backups or an old client may still carry (limits.test.ts allows them only here) */
const REMOVED_PLAN_FIELDS = ['planId', 'creditsRemaining'];

/** a stored row as the app reads it: the old «خالی» purpose is «دیگر» now (no migration: the purpose lives in the JSON `data`) */
const readWorkspace = (data: string): Workspace => { const ws = JSON.parse(data) as Workspace; const p = purposeOf(ws.purpose); if (p) ws.purpose = p; else delete ws.purpose; return ws; };

export const workspacesMethods = {
  listWorkspaces(this: Repo, userId: string): Workspace[] {
    const rows = (this.db.prepare('SELECT data FROM workspaces WHERE user_id = ? ORDER BY created_at').all(userId) as Array<{ data: string }>).map((r) => readWorkspace(r.data));
    // spaces made before colours get theirs once, in the order they were made, and keep it (spaceColor.ts)
    const coloured = withSpaceColors(rows);
    coloured.forEach((w, i) => { if (rows[i].color !== w.color) this.db.prepare('UPDATE workspaces SET data = ? WHERE id = ? AND user_id = ?').run(JSON.stringify(w), w.id, userId); });
    return coloured;
  },

  getWorkspace(this: Repo, userId: string, id: string): Workspace | undefined {
    const r = this.db.prepare('SELECT data FROM workspaces WHERE user_id = ? AND id = ?').get(userId, id) as { data: string } | undefined;
    return r ? readWorkspace(r.data) : undefined;
  },

  /**
   * Create or update the workspace row. A new workspace also gets the tree of its start template (the one she chose, if it belongs to
   * that kind of space, else the kind's default) and, only when she asked (`withSamples`, never stored), that template's grey examples.
   */
  saveWorkspace(this: Repo, userId: string, ws: Workspace & { withSamples?: boolean }, opts: { skipLimit?: boolean; demo?: boolean } = {}): Workspace {
    const withSamples = ws.withSamples === true;
    ws = { ...ws };
    delete ws.withSamples;
    return this.db.transaction(() => {
      const exists = this.db.prepare('SELECT 1 FROM workspaces WHERE id = ?').get(ws.id);
      // `isDemo` is decided by the server only: a client can neither claim nor drop it
      const stored = exists ? this.getWorkspace(userId, ws.id) : undefined;
      ws = { ...ws, ...((opts.demo || stored?.isDemo) ? { isDemo: true } : { isDemo: undefined }) };
      // fields of the removed subscription model: never kept, whatever a client or an old backup sends
      for (const k of REMOVED_PLAN_FIELDS) delete (ws as unknown as Record<string, unknown>)[k];
      if (!ws.isDemo) delete ws.isDemo;
      // archived is decided by the server only (a client save must not un-archive, nor archive)
      if (stored?.archivedAt) ws.archivedAt = stored.archivedAt; else delete ws.archivedAt;
      // the purpose and the start template are set once, when the space is made; later saves keep them
      const purpose = purposeOf(stored ? stored.purpose : ws.purpose);
      if (purpose) ws.purpose = purpose; else delete ws.purpose;
      const template = chooseStartTemplate(purpose, stored ? stored.startTemplate : ws.startTemplate);
      if (stored && !stored.startTemplate) delete ws.startTemplate; else ws.startTemplate = template.id;
      // the colour: hers when she picks one of the six; otherwise the one it has, or (new) the one her other spaces use least
      const color = spaceColorOf(ws.color) ?? spaceColorOf(stored?.color) ?? (exists ? undefined : nextSpaceColor(this.listWorkspaces(userId).map((w) => w.color)));
      if (color) ws.color = color; else delete ws.color;
      // only ids of the library survive, once, in library order
      if (ws.enabledSpecIds !== undefined) ws.enabledSpecIds = LIBRARY.map((x) => x.id).filter((id) => Array.isArray(ws.enabledSpecIds) && ws.enabledSpecIds.includes(id));
      if (!exists) {
        // the showcase workspace is not counted: it never uses up the workspace limit
        if (!opts.skipLimit && !ws.isDemo && this.listWorkspaces(userId).filter((w) => !w.isDemo && !w.archivedAt).length >= LIMITS.workspaces) throw new RepoError('forbidden', workspaceLimitMessage());
        this.db.prepare('INSERT INTO workspaces (id, user_id, workspace_id, data, created_at) VALUES (?,?,?,?,?)').run(ws.id, userId, ws.id, JSON.stringify(ws), ws.createdAt);
        const s = { userId, workspaceId: ws.id };
        this.seedStartNodes(s, template);
        // the tree is brand new, so a template key IS the node id: every example lands exactly in the branch it was written for
        if (withSamples && !ws.isDemo) for (const x of template.samples) this.createSample(s, { type: x.type, title: x.title, content: x.content, nodeId: x.node, ...(x.slotKey ? { slotKey: x.slotKey } : {}), ...(x.facets ? { facets: x.facets } : {}) });
      } else {
        const r = this.db.prepare('UPDATE workspaces SET data = ? WHERE id = ? AND user_id = ?').run(JSON.stringify(ws), ws.id, userId);
        if (!r.changes) throw new RepoError('forbidden', 'این فضا مال شما نیست.');
      }
      return ws;
    })();
  },

  /**
   * Deletes EVERYTHING that belongs to one workspace (every table that carries `workspace_id`, plus the weekly-review marker) and
   * seeds the five system nodes again. Retired token records remain historical metadata, not content. Used by the
   * showcase workspace's reset, which therefore always rebuilds from nothing.
   */
  resetWorkspaceData(this: Repo, s: Scope) {
    this.assertWorkspace(s);
    this.db.transaction(() => {
      const tables = this.db.tables();
      for (const t of tables) {
        if (t === 'workspaces' || t === 'mcp_tokens' || t === 'schema_migrations' || t === 'templates') continue; // (a template belongs to the user, not to the workspace it was saved from)
        const cols = this.db.columns(t).map((c) => c.name);
        if (cols.includes('workspace_id') && cols.includes('user_id')) this.db.prepare(`DELETE FROM ${JSON.stringify(t)} WHERE workspace_id = ? AND user_id = ?`).run(s.workspaceId, s.userId);
      }
      this.db.prepare('DELETE FROM kv WHERE user_id = ? AND key = ?').run(s.userId, `weekly_review:${s.workspaceId}`);
      const ws = this.getWorkspace(s.userId, s.workspaceId);
      this.seedStartNodes(s, chooseStartTemplate(ws?.purpose, ws?.startTemplate));
    })();
  },

  assertWorkspace(this: Repo, s: Scope) {
    if (!this.getWorkspace(s.userId, s.workspaceId)) throw new RepoError('not_found', 'فضا پیدا نشد.');
  },

  /** active Context objects (Archived and Superseded do not count against the limit) */
  countActiveObjects(this: Repo, s: Scope): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM context_objects WHERE workspace_id = ? AND user_id = ? AND (sample IS NULL OR sample = 0) AND status NOT IN ('Archived','Superseded')").get(s.workspaceId, s.userId) as { n: number }).n;
  },

  /** how many more objects the limit allows right now (bulk creators — files, notes — stop here instead of failing) */
  objectSlots(this: Repo, s: Scope): number { return this.isDemo(s) ? 1_000_000 : objectsRemaining(this.countActiveObjects(s)); },

  /** the showcase workspace (see Workspace.isDemo) */
  /** characters of text this person keeps in ALL their workspaces (every version of knowledge, notes, thoughts, outputs, text read
   *  from files): what LIMITS.storedTextPerPerson caps. A plain sum; ten people's rows read in a few milliseconds. */
  storedText(this: Repo, userId: string): number {
    const sum = (sql: string) => ((this.db.prepare(sql).get(userId) as { n: number | null }).n ?? 0);
    return sum('SELECT SUM(LENGTH(content) + LENGTH(title)) AS n FROM context_object_versions WHERE user_id = ?')
      + sum('SELECT SUM(LENGTH(content) + LENGTH(title)) AS n FROM context_objects WHERE user_id = ?')
      + sum('SELECT SUM(LENGTH(content)) AS n FROM notes WHERE user_id = ?')
      + sum("SELECT SUM(LENGTH(text) + LENGTH(COALESCE(work_session, ''))) AS n FROM thoughts WHERE user_id = ?")
      + sum('SELECT SUM(LENGTH(text)) AS n FROM file_chunks WHERE user_id = ?')
      + sum('SELECT SUM(LENGTH(raw_text)) AS n FROM files WHERE user_id = ?')
      + sum('SELECT SUM(LENGTH(data)) AS n FROM deliverables WHERE user_id = ?')
      + sum('SELECT SUM(LENGTH(content)) AS n FROM text_versions WHERE user_id = ?');
  },

  /** refuse a write that would take this person past the shared-disk cap (removing text is always allowed) */
  assertRoom(this: Repo, userId: string, added: number): void {
    if (added <= 0) return;
    // in a group of acts the sum of everything she keeps is read once and then counted on: read for each of 500 cards it was four fifths
    // of the whole time. What was removed meanwhile is not taken off, so before a «no» it is read again
    const counted = this.countedText;
    if (counted?.userId === userId && storageAllows(counted.stored, added)) { counted.stored += added; return; }
    const stored = this.storedText(userId);
    if (!storageAllows(stored, added)) throw new RepoError('forbidden', storageLimitMessage());
    if (counted) Object.assign(counted, { userId, stored: stored + added });
  },

  isDemo(this: Repo, s: Scope): boolean { return !!this.getWorkspace(s.userId, s.workspaceId)?.isDemo; },
};
