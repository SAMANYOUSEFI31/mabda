/**
 * What a restore must not undo (decisions §۱۳۷).
 *
 * Goal (principle): «حذف دائمی» says it never comes back, and «خروج» or a new password closes a device. A backup is from before
 * some of those, so bringing one back would quietly break them. The database being replaced still knows them; it is read first, and
 * the same acts are done again on what the backup brought, in the same transaction.
 *
 * Nothing new is recorded for this. It uses what is already there, and only what the backup does not know yet:
 *   everything of a person — the mark «حذف همهٔ داده‌ها» leaves (`legacy_import`, source «wiped»);
 *   a space                — its delete in the user-test record (`activity_events`: an id, never a name or a text);
 *   an item                — its `purged` change, which has no content;
 *   the way in             — an account's current link, phone, password and «خاموش», and only the sign-ins that are still open.
 * What it cannot know: a space erased before the owner cleared the record, a note or an output deleted by itself, and the other
 * places she ticked when she erased an item (no record says which). docs/current/operations/backup-restore.md says so.
 */
import { deleteWorkspace, purgeObject, wipeUser } from './db/removal.ts';
import { Repo } from './db/repo.ts';
import type { SqlDatabase } from './db/sql/types.ts';

type Row = Record<string, unknown>;
export interface Since { wiped: Row[]; spaces: Row[]; items: Row[]; accounts: Row[]; sessions: string[] }
export interface KeptGone { people: number; spaces: number; items: number; signIns: number }

const WAY_IN = ['invite_hash', 'phone', 'phone_verified_at', 'password_hash', 'disabled_at'] as const;
const all = (db: SqlDatabase, sql: string) => db.prepare(sql).all() as Row[];

/** read from the database that is about to be replaced; one from an older version may not have every table yet */
export function readSince(db: SqlDatabase): Since {
  const has = new Set(db.tables());
  const from = (table: string, sql: string) => (has.has(table) ? all(db, sql) : []);
  const cols = has.has('accounts') ? new Set(db.columns('accounts').map((c) => c.name)) : new Set<string>();
  return {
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
  const out: KeptGone = { people: 0, spaces: 0, items: 0, signIns: 0 };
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
  for (const i of since.items) {
    const s = { userId: String(i.user_id), workspaceId: String(i.workspace_id) };
    if (!repo.getObjectAny(s, String(i.object_id))) continue;
    db.prepare("UPDATE context_objects SET status = 'Archived' WHERE id = ? AND workspace_id = ? AND user_id = ?").run(i.object_id, s.workspaceId, s.userId);
    purgeObject(repo, s, String(i.object_id));
    out.items++;
  }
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
