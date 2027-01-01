/**
 * BETA-01: a whole workspace as one file, and back.
 *
 * Goal (principle): a person can keep their own copy of a workspace and bring it back whole, with nothing lost or invented:
 * knowledge with every version, thoughts with their revisions and events, relations, the change log, notes, files and their
 * text chunks, boards, packs, metrics, outputs, removal history and the weekly-review mark.
 * Method: the schema decides what belongs to a workspace (every table with workspace_id + user_id), so a table added later is
 * in the backup without anyone remembering. Rows are written as they are stored. Left out on purpose: derived data that is
 * rebuilt (intelligence_* : vectors and suggestions), retired AI keys (mcp_tokens) and templates (a template belongs to the
 * person, not to the workspace it was saved from).
 * A restore never overwrites: it makes a NEW workspace («… (برگردانده‌شده)») with new ids, every reference following
 * (server/db/userIds.ts), so the same file can be restored next to its original, into another account, or twice.
 */
import crypto from 'node:crypto';
import type { Repo } from './repo.ts';
import { RepoError } from './repo.ts';
import type { Scope } from './repo.ts';
import { currentVersion } from './migrations.ts';
import { remapIds } from './userIds.ts';
import type { Workspace } from '../../src/types/index.ts';
import { LIMITS } from '../../src/core/limits.ts';
import { formatNumber } from '../../src/ui/format.ts';
import { pairKey } from '../../src/core/contradictionCandidates.ts';
import { ASSUMPTIONS_MOVED_AT, moveAssumptionsToThinking } from './assumptionMove.ts';
import { EFFECT_FOLLOWS_AT, moveDeadEffects } from './deadEffect.ts';

export const BACKUP_FORMAT = 'mabda.workspace-backup';
export const BACKUP_VERSION = 1;
/** how many live workspaces a person may have for a restore to go ahead: the same fair-use limit as making one (a disk guard) */
export const RESTORE_WORKSPACE_CAP = LIMITS.workspaces;
const RESTORE_CAP_FA = formatNumber(LIMITS.workspaces);
const LEFT_OUT = new Set(['workspaces', 'templates', 'mcp_tokens', 'intelligence_embeddings', 'intelligence_suggestions', 'intelligence_reactions']);

export interface WorkspaceBackup {
  format: typeof BACKUP_FORMAT; version: number; schemaVersion: number; exportedAt: string;
  workspace: Workspace;
  weeklyReview: string | null;
  tables: Record<string, Array<Record<string, unknown>>>;
}

type Col = { name: string; pk: number };
const columnsOf = (repo: Repo, table: string): Col[] => repo.db.columns(table);
const q = (name: string) => JSON.stringify(name);

/** the tables that hold one workspace's rows, read from the schema itself */
export function workspaceTables(repo: Repo): string[] {
  return repo.db.tables()
    .filter((t) => !LEFT_OUT.has(t) && (() => { const c = columnsOf(repo, t).map((x) => x.name); return c.includes('workspace_id') && c.includes('user_id'); })());
}

/** one moment of the space: every table is read in one snapshot, so a write that lands meanwhile (another server on the same database,
 * as during a deploy) is wholly in the file or wholly not */
export function exportWorkspace(repo: Repo, s: Scope, now: Date = new Date()): WorkspaceBackup {
  return repo.db.readSnapshot(() => readWorkspace(repo, s, now));
}

function readWorkspace(repo: Repo, s: Scope, now: Date): WorkspaceBackup {
  const ws = repo.getWorkspace(s.userId, s.workspaceId);
  if (!ws) throw new RepoError('not_found', 'فضا پیدا نشد.');
  const tables: WorkspaceBackup['tables'] = {};
  for (const t of workspaceTables(repo)) {
    const rows = repo.db.prepare(`SELECT * FROM ${q(t)} WHERE workspace_id = ? AND user_id = ?`).all(s.workspaceId, s.userId) as Array<Record<string, unknown>>;
    if (rows.length) tables[t] = rows.map((r) => { const { user_id: _u, workspace_id: _w, ...rest } = r; return rest; });
  }
  const kv = repo.db.prepare('SELECT value FROM kv WHERE user_id = ? AND key = ?').get(s.userId, `weekly_review:${s.workspaceId}`) as { value: string } | undefined;
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, schemaVersion: currentVersion(repo.db), exportedAt: now.toISOString(), workspace: ws, weeklyReview: kv?.value ?? null, tables };
}

/**
 * Columns that hold words, by table: brought back letter for letter. A note that is exactly an id stays that note, and a note that
 * is a piece of JSON keeps its spaces and its long numbers.
 * POINTS is every other text column: ids, JSON with ids in it, dates and fixed values; an id there follows the copy's new ids.
 * Together they are the whole schema: `workspaceBackup.test.ts` is red until a new column is put in one of them.
 */
export const WORDS: Readonly<Record<string, readonly string[]>> = {
  context_changes: ['actor_label', 'reason'],
  context_judgments: ['reason'],
  context_object_versions: ['title', 'content'],
  context_objects: ['title', 'content', 'facets', 'examples', 'draft'],
  context_packs: ['title'],
  contradiction_judgments: ['reason'],
  file_chunks: ['text'],
  files: ['name', 'summary', 'error', 'raw_text'],
  measurements: ['note'],
  metrics: ['name', 'unit'],
  note_earlier_texts: ['content'],
  notes: ['content'],
  removal_batches: ['label'],
  saved_packs: ['name', 'instruction', 'template'],
  text_versions: ['content'],
  thought_revisions: ['before_text', 'after_text'],
  thoughts: ['text', 'source_line_key', 'source_quote', 'facets'],
  tree_nodes: ['label', 'description'],
};
export const POINTS: Readonly<Record<string, readonly string[]>> = {
  canvas_view_items: ['view', 'item_ref', 'lane'],
  chat_sessions: ['id', 'data', 'updated_at'],
  context_changes: ['id', 'object_id', 'kind', 'actor', 'before', 'after', 'at'],
  context_judgments: ['object_id', 'kind', 'created_at'],
  context_object_versions: ['object_id', 'type', 'created_at'],
  context_objects: ['id', 'type', 'status', 'provenance', 'node_id', 'superseded_by_id', 'created_at', 'updated_at', 'source', 'slot_key', 'reach', 'valid_until', 'review_by', 'decision_record', 'observed_on', 'also_in', 'effect_nodes'],
  context_packs: ['id', 'spec_id', 'deliverable_id', 'refs', 'created_at', 'request'],
  context_relationships: ['id', 'source_id', 'target_id', 'type', 'created_at'],
  contradiction_judgments: ['pair_key', 'a_id', 'b_id', 'resolution', 'created_at'],
  daily_usage: ['day', 'kind'],
  deliverables: ['id', 'data', 'created_at'],
  file_chunks: ['file_id'],
  file_usage: ['period'],
  files: ['id', 'node_id', 'mime', 'status', 'created_at', 'content_hash'],
  ledger: ['id', 'data', 'created_at'],
  measurements: ['id', 'metric_id', 'at', 'source', 'status', 'decision_id', 'created_at'],
  metrics: ['id', 'direction', 'created_at', 'updated_at', 'object_id', 'cadence'],
  note_earlier_texts: ['note_id', 'backup_day', 'proof', 'created_at'],
  notes: ['id', 'node_id', 'created_at', 'updated_at', 'source_file_id'],
  removal_batches: ['id', 'kind', 'payload', 'created_at', 'undone_at'],
  saved_packs: ['id', 'selection', 'created_at', 'updated_at', 'kind'],
  specs: ['id', 'data', 'created_at'],
  text_versions: ['id', 'owner_kind', 'owner_id', 'data', 'written_at', 'kept_at'],
  thought_about: ['thought_id', 'target_kind', 'target_id', 'created_at'],
  thought_derivations: ['parent_id', 'child_id', 'created_at'],
  thought_events: ['id', 'thought_id', 'event_kind', 'before_value', 'after_value', 'actor', 'at'],
  thought_revisions: ['thought_id', 'at'],
  thoughts: ['id', 'node_id', 'kind', 'status', 'source_note_id', 'resolved_object_id', 'created_at', 'updated_at', 'source_state', 'working_since', 'review_by', 'refuted_at', 'work_session'],
  tree_nodes: ['id', 'parent_id'],
};
/** an event of a thought says in one pair of columns either words or a pointer; its kind decides */
const eventWords = (kind: unknown, column: string): boolean => kind === 'created' || kind === 'revised' || ((kind === 'confirmed' || kind === 'refuted' || kind === 'moved_why') && column === 'before_value');
/** only a declared pointer follows the new ids: a column nobody has declared is brought back as it was written */
const isPointer = (table: string, column: string, row: Record<string, unknown>): boolean =>
  !!POINTS[table]?.includes(column) && !(table === 'thought_events' && (column === 'before_value' || column === 'after_value') && eventWords(row.event_kind, column));

/** a pointer: an id, `<kind>:<id>`, or JSON with ids in it (words inside the JSON are left alone there too, userIds.ts) */
const remapCell = (v: unknown, ids: ReadonlySet<string>, suffix: string, map: Map<string, string>): unknown => {
  if (typeof v !== 'string') return v;
  if (map.has(v)) return map.get(v);
  const i = v.indexOf(':');
  if (i > 0 && i < 12 && map.has(v.slice(i + 1))) return `${v.slice(0, i + 1)}${map.get(v.slice(i + 1))}`;
  if ((v.startsWith('{') || v.startsWith('[')) && v.length > 1) {
    try { return JSON.stringify(remapIds(JSON.parse(v), ids, suffix)); } catch { return v; }
  }
  return v;
};

/** a contradiction judgment is keyed by its two ids in order (`pairKey`): with new ids the key is rebuilt and the order (with its
 * versions) fixed, or a resolved contradiction would come back open */
function pairRow(row: Record<string, unknown>): void {
  if (typeof row.a_id !== 'string' || typeof row.b_id !== 'string') return;
  if (row.a_id > row.b_id) [row.a_id, row.b_id, row.a_version, row.b_version] = [row.b_id, row.a_id, row.b_version, row.a_version];
  if ('pair_key' in row) row.pair_key = pairKey(row.a_id as string, row.b_id as string);
}

export function restoreWorkspace(repo: Repo, userId: string, raw: unknown, now: Date = new Date()): Workspace {
  const b = raw as Partial<WorkspaceBackup> | null;
  if (!b || b.format !== BACKUP_FORMAT || typeof b.tables !== 'object' || !b.workspace || typeof b.workspace !== 'object') throw new RepoError('invalid', 'این فایل پشتیبان یک فضای مبدأ نیست.');
  if ((b.version ?? 0) > BACKUP_VERSION || (b.schemaVersion ?? 0) > currentVersion(repo.db)) throw new RepoError('invalid', 'این پشتیبان را نسخهٔ تازه‌تری از مبدأ ساخته است؛ اول مبدأ را به‌روز کن.');
  const live = workspaceTables(repo);
  const unknown = Object.keys(b.tables!).filter((t) => !live.includes(t));
  if (unknown.length) throw new RepoError('invalid', 'بخشی از این پشتیبان برای این نسخهٔ مبدأ ناشناخته است؛ چیزی برگردانده نشد.');
  // No plan exists (the subscription model was removed), and anything written INSIDE the file is never read as an allowance
  // (a tampered file must not pass). A fixed, plain safety cap remains so one person cannot fill the shared disk with copies; it counts only their live workspaces.
  const ws0 = b.workspace as Workspace;
  if (repo.listWorkspaces(userId).filter((w) => !w.isDemo && !w.archivedAt).length >= RESTORE_WORKSPACE_CAP) throw new RepoError('forbidden', `${RESTORE_CAP_FA} فضا داری و این سقف برگرداندن است؛ برای برگرداندن، اول یکی را بایگانی یا حذف کن.`);

  // the text it brings counts against this person's shared-disk cap (src/core/limits.ts), like any other write
  const TEXT_COLS: Record<string, string[]> = { context_objects: ['title', 'content'], context_object_versions: ['title', 'content'], notes: ['content'], thoughts: ['text', 'work_session'], file_chunks: ['text'], files: ['raw_text'], deliverables: ['data'] };
  let incoming = 0;
  for (const [t, cols] of Object.entries(TEXT_COLS)) for (const r of b.tables![t] ?? []) for (const c of cols) if (typeof r[c] === 'string') incoming += (r[c] as string).length;
  repo.assertRoom(userId, incoming);

  // a new id for every row that has its own global id (the workspace too); tree nodes are keyed by workspace already
  const suffix = `_r${crypto.randomBytes(4).toString('hex')}`;
  const ids = new Set<string>([ws0.id]);
  for (const [t, rows] of Object.entries(b.tables!)) {
    const cols = columnsOf(repo, t);
    const pk = cols.filter((c) => c.pk > 0).map((c) => c.name);
    if (pk.length === 1 && pk[0] === 'id') for (const r of rows) if (typeof r.id === 'string') ids.add(r.id);
  }
  const map = new Map([...ids].map((id) => [id, id + suffix]));
  const wsId = map.get(ws0.id)!;
  const ws: Workspace = { ...remapIds(ws0, ids, suffix), id: wsId, name: `${ws0.name} (برگردانده‌شده)`.slice(0, 120), createdAt: now.toISOString() };
  delete ws.isDemo; delete ws.archivedAt;

  repo.transaction(() => {
    repo.db.prepare('INSERT INTO workspaces (id, user_id, workspace_id, data, created_at) VALUES (?,?,?,?,?)').run(wsId, userId, wsId, JSON.stringify(ws), ws.createdAt);
    for (const t of live) {
      const rows = b.tables![t];
      if (!rows?.length) continue;
      // the columns this backup has and this schema knows (a backup from an older version leaves later columns to their default)
      const cols = columnsOf(repo, t).map((c) => c.name).filter((c) => c !== 'user_id' && c !== 'workspace_id' && c in rows[0]);
      const ins = repo.db.prepare(`INSERT INTO ${q(t)} (${[...cols, 'user_id', 'workspace_id'].map(q).join(', ')}) VALUES (${[...cols, 'u', 'w'].map(() => '?').join(', ')})`);
      for (const r of rows) {
        const row = Object.fromEntries(cols.map((c) => [c, isPointer(t, c, r) ? remapCell(r[c], ids, suffix, map) : r[c]]));
        if (t === 'contradiction_judgments') pairRow(row);
        ins.run(...cols.map((c) => row[c]), userId, wsId);
      }
    }
    if (typeof b.weeklyReview === 'string') repo.db.prepare('INSERT INTO kv (user_id, key, value) VALUES (?, ?, ?)').run(userId, `weekly_review:${wsId}`, b.weeklyReview);
    // a backup from before assumptions moved to «فکر» (migration 34) brings them as Facts: they move the same way, never back into «مبنا»
    if ((b.schemaVersion ?? 0) < ASSUMPTIONS_MOVED_AT) moveAssumptionsToThinking(repo.db, { userId, workspaceId: wsId });
    // and one from before the effect followed a removed section (migration 46) has it put right the same way
    if ((b.schemaVersion ?? 0) < EFFECT_FOLLOWS_AT) moveDeadEffects(repo.db, { userId, workspaceId: wsId });
  });
  return repo.getWorkspace(userId, wsId)!;
}
