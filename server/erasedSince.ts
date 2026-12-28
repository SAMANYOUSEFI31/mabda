/**
 * What a restore must not undo (decisions §۱۳۷).
 *
 * Goal (principle): «حذف دائمی» says it never comes back, and «خروج» or a new password closes a device. A backup is from before
 * some of those, so bringing one back would quietly break them. The database being replaced still knows them; it is read first, and
 * the same acts are done again on what the backup brought, in the same transaction.
 *
 * What was ended is known from, and only what the backup does not know yet:
 *   anything a person deletes — what the delete itself writes down: ids and a time, for as long as a backup is kept (db/erasures.ts);
 *   everything of a person    — the mark «حذف همهٔ داده‌ها» leaves (`legacy_import`, source «wiped»);
 *   the way in                — an account's current link, phone, password and «خاموش», and only the sign-ins that are still open;
 *   before §۱۳۷               — a space's delete in the user-test record, and an item's `purged` change, neither with any content.
 * It is all in the database being replaced: when that one is lost, or the host puts its own copy back, nothing here can run.
 * docs/current/operations/backup-restore.md says so.
 */
import { deleteDeliverable, deleteWorkspace, purgeObject, wipeUser } from './db/removal.ts';
import { changeObject } from './db/objectRow.ts';
import { Repo } from './db/repo.ts';
import { ALL_ERASED, ERASED_TABLE, parseErased } from './db/erasures.ts';
import type { ErasedRow } from './db/erasures.ts';
import type { SqlDatabase } from './db/sql/types.ts';

type Row = Record<string, unknown>;
export interface Since { erased: ErasedRow[]; wiped: Row[]; spaces: Row[]; items: Row[]; accounts: Row[]; sessions: string[] }
export interface KeptGone { people: number; spaces: number; items: number; /** notes, outputs, thoughts, files and the rest */ others: number; signIns: number }

const WAY_IN = ['invite_hash', 'phone', 'phone_verified_at', 'password_hash', 'disabled_at'] as const;
const all = (db: SqlDatabase, sql: string) => db.prepare(sql).all() as Row[];

const split = (id: string): [string, string] => { const i = id.indexOf(':'); return [id.slice(0, i), id.slice(i + 1)]; };

/** read from the database that is about to be replaced; one from an older version may not have every table yet */
export function readSince(db: SqlDatabase): Since {
  const has = new Set(db.tables());
  const from = (table: string, sql: string) => (has.has(table) ? all(db, sql) : []);
  const cols = has.has('accounts') ? new Set(db.columns('accounts').map((c) => c.name)) : new Set<string>();
  /** «واگرد» put it back: it was not ended */
  const back = (r: ErasedRow) => {
    const e = parseErased(r);
    if (e.kind === 'versions') { const [kind, id] = split(e.id); return !!db.prepare('SELECT 1 FROM text_versions WHERE user_id = ? AND owner_kind = ? AND owner_id = ? AND kept_at <= ?').get(r.user_id, kind, id, e.at); }
    return !!db.prepare(`SELECT 1 FROM ${ERASED_TABLE[e.kind]} WHERE id = ? AND user_id = ?`).get(e.id, r.user_id);
  };
  return {
    erased: (from('kv', ALL_ERASED) as unknown as ErasedRow[]).filter((r) => !back(r)),
    wiped: from('kv', "SELECT user_id, value FROM kv WHERE key = 'legacy_import'").filter((r) => /"source":"wiped"/.test(String(r.value))),
    // a space with that id that lives today (the sample, built again) was not erased
    spaces: has.has('workspaces') ? from('activity_events', "SELECT * FROM activity_events WHERE name = 'DELETE /workspaces/:wid' AND status = 200 AND space_id IS NOT NULL AND space_id NOT IN (SELECT id FROM workspaces)") : [],
    items: from('context_changes', "SELECT object_id, user_id, workspace_id FROM context_changes WHERE kind = 'purged'"),
    accounts: from('accounts', 'SELECT * FROM accounts').map((r) => Object.fromEntries(['id', ...WAY_IN].filter((c) => cols.has(c)).map((c) => [c, r[c]]))),
    sessions: from('auth_sessions', 'SELECT token_hash FROM auth_sessions').map((r) => String(r.token_hash)),
  };
}

/** done on the restored data, inside the restore's own transaction */
export function applySince(db: SqlDatabase, since: Since): KeptGone {
  const repo = new Repo(db);
  const out: KeptGone = { people: 0, spaces: 0, items: 0, others: 0, signIns: 0 };
  for (const w of since.wiped) {
    const user = String(w.user_id);
    const mark = db.prepare("SELECT value FROM kv WHERE user_id = ? AND key = 'legacy_import'").get(user) as { value: string } | undefined;
    if (mark?.value === w.value) continue; // the backup is from after it
    if (wipeUser(repo, user).removed) out.people++;
    db.prepare("INSERT OR REPLACE INTO kv (user_id, key, value) VALUES (?, 'legacy_import', ?)").run(user, w.value);
  }
  for (const e of since.spaces) {
    if (db.prepare('SELECT 1 FROM activity_events WHERE id = ? AND user_id = ?').get(e.id, e.user_id)) continue;
    if (repo.getWorkspace(String(e.user_id), String(e.space_id))) { deleteWorkspace(repo, String(e.user_id), String(e.space_id)); out.spaces++; }
    // the record comes along, so the next restore knows it too
    const names = Object.keys(e);
    db.prepare(`INSERT INTO activity_events (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...names.map((n) => e[n]));
  }
  const news = since.erased.filter((r) => (db.prepare('SELECT value FROM kv WHERE user_id = ? AND key = ?').get(r.user_id, r.key) as { value: string } | undefined)?.value !== r.value);
  const ticked = new Map(news.map((r) => [r.key, parseErased(r).copies]));
  for (const i of since.items) {
    const s = { userId: String(i.user_id), workspaceId: String(i.workspace_id) };
    if (!repo.getObjectAny(s, String(i.object_id))) continue;
    changeObject(repo, s, String(i.object_id), { status: 'Archived' }, { quiet: 'erased for good on the next line' });
    purgeObject(repo, s, String(i.object_id), ticked.get(`erased:item:${s.workspaceId}:${String(i.object_id)}`));
    out.items++;
  }
  for (const r of news) {
    const e = parseErased(r), s = { userId: r.user_id, workspaceId: e.workspaceId };
    if (e.kind === 'versions') out.others += repo.clearTextVersions(s, ...split(e.id)).length ? 1 : 0;
    else if (db.prepare(`SELECT 1 FROM ${ERASED_TABLE[e.kind]} WHERE id = ? AND user_id = ?`).get(e.id, r.user_id)) {
      if (e.kind === 'space') { deleteWorkspace(repo, r.user_id, e.id); out.spaces++; continue; }
      if (e.kind === 'item') continue; // above, from its change
      if (e.kind === 'note') repo.deleteNote(s, e.id);
      else if (e.kind === 'output') deleteDeliverable(repo, s, e.id);
      else if (e.kind === 'thought') repo.eraseThoughts(s, [e.id]);
      else if (e.kind === 'session') repo.deleteSession(s, e.id);
      else if (e.kind === 'file') repo.deleteFile(s, e.id);
      else if (e.kind === 'template') repo.deleteTemplate(r.user_id, e.id);
      else if (e.kind === 'pack') repo.deleteSavedPack(s, e.id);
      else e.kind satisfies 'measurement', repo.removeMeasurement(s, e.id);
      out.others++;
    }
  }
  // the record comes along with its own time, so the next restore knows it too
  for (const r of since.erased) db.prepare('INSERT OR REPLACE INTO kv (user_id, key, value) VALUES (?, ?, ?)').run(r.user_id, r.key, r.value);
  // an empty database (a move to a new server, a lost disk) knows no one: everyone's way in is what the backup says
  if (since.accounts.length) {
    const known = since.accounts.filter((a) => db.prepare('SELECT 1 FROM accounts WHERE id = ?').get(a.id));
    const names = WAY_IN.filter((c) => c in since.accounts[0]);
    // both are unique, and two people may have swapped a number since: emptied first, then filled
    for (const c of names.filter((n) => n === 'phone' || n === 'invite_hash')) for (const a of known) db.prepare(`UPDATE accounts SET ${c} = NULL WHERE id = ?`).run(a.id);
    if (names.length) for (const a of known) db.prepare(`UPDATE accounts SET ${names.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...names.map((c) => a[c]), a.id);
    const open = new Set(since.sessions);
    for (const r of all(db, 'SELECT token_hash FROM auth_sessions')) if (!open.has(String(r.token_hash))) { db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(r.token_hash); out.signIns++; }
  }
  return out;
}
