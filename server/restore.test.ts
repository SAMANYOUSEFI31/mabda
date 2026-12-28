/**
 * A restore of everyone's data (server/restore.ts, server/erasedSince.ts; decisions §۱۳۴), on the engine the suite runs on: SQLite, and
 * Postgres with MABDA_TEST_DATABASE_URL.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { restoreIfAsked, restoreIntoIfAsked } from './restore.ts';
import { ActivityLog } from './activity.ts';
import { Accounts } from './auth/accounts.ts';
import { openDatabase } from './db/database.ts';
import { deleteWorkspace, purgeObject, wipeUser } from './db/removal.ts';
import { Repo } from './db/repo.ts';
import { writeDump } from './db/sql/dump.ts';
import { SqliteDatabase } from './db/sql/sqlite.ts';
import { migrate } from './db/migrations.ts';
import type { SqlDatabase } from './db/sql/types.ts';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mabda-restore-'));
const names = (db: SqlDatabase) => (db.prepare('SELECT id FROM workspaces ORDER BY id').all() as Array<{ id: string }>).map((r) => r.id);
const space = (repo: Repo, user: string, id: string) => { repo.saveWorkspace(user, { id, name: `فضای ${id}`, createdAt: '2026-12-01T00:00:00Z' } as never); return { userId: user, workspaceId: id }; };
const item = (repo: Repo, s: { userId: string; workspaceId: string }, title: string) => repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title, content: `متن ${title}`, nodeId: repo.listNodes(s)[0].id });

async function dumped() {
  const dir = tmp(); const db = openDatabase(':memory:'); const repo = new Repo(db);
  const s = space(repo, 'a', 'w1'); item(repo, s, 'یک'); item(repo, s, 'دو');
  const file = path.join(dir, 'mabda-2026-12-10.jsonl.gz');
  await writeDump(db, file);
  space(repo, 'a', 'w2');
  return { dir, db, repo, s, file, env: { MABDA_BACKUP_DIR: dir, MABDA_RESTORE_FROM: path.basename(file) } };
}

test('A06 · a dump that reads well but lacks rows replaces nothing', async () => {
  const { dir, db, file, env } = await dumped();
  const lines = zlib.gunzipSync(fs.readFileSync(file)).toString('utf8').trimEnd().split('\n');
  const cut: Record<string, string[]> = { 'half.jsonl.gz': lines.slice(0, Math.ceil(lines.length / 2)), 'one.jsonl.gz': lines.slice(0, -1), 'middle.jsonl.gz': lines.filter((_, i) => i !== 3), 'twice.jsonl.gz': [...lines, lines.at(-1)!], 'header.jsonl.gz': lines.slice(0, 1) };
  for (const [name, some] of Object.entries(cut)) {
    fs.writeFileSync(path.join(dir, name), zlib.gzipSync(`${some.join('\n')}\n`));
    const r = await restoreIntoIfAsked(db, { ...env, MABDA_RESTORE_FROM: name }).catch((e) => ({ error: String(e), restored: undefined }));
    assert.equal(r.restored, undefined, name);
    assert.match(r.error ?? '', /not whole.*Nothing was changed/, name);
    assert.deepEqual(names(db), ['w1', 'w2'], name);
  }
  assert.ok(!fs.readdirSync(dir).some((f) => f.startsWith('before-restore-')), 'a refused copy sets nothing aside');
  assert.ok((await restoreIntoIfAsked(db, env)).restored);
  assert.deepEqual(names(db), ['w1']);
  db.close();
});

test('A06 · a dump from before the row counts is still taken (the copies people already have), a cut one never', async () => {
  const { dir, db, file, env } = await dumped();
  const [head, ...rest] = zlib.gunzipSync(fs.readFileSync(file)).toString('utf8').trimEnd().split('\n');
  const { counts: _c, ...old } = JSON.parse(head) as Record<string, unknown>;
  const bytes = zlib.gzipSync(`${[JSON.stringify(old), ...rest].join('\n')}\n`);
  fs.writeFileSync(path.join(dir, 'cut.jsonl.gz'), bytes.subarray(0, bytes.length - 40));
  fs.writeFileSync(path.join(dir, 'old.jsonl.gz'), bytes);
  assert.match((await restoreIntoIfAsked(db, { ...env, MABDA_RESTORE_FROM: 'cut.jsonl.gz' }).catch(() => ({ error: '' }))).error ?? '', /Nothing was changed/);
  assert.deepEqual(names(db), ['w1', 'w2']);
  assert.ok((await restoreIntoIfAsked(db, { ...env, MABDA_RESTORE_FROM: 'old.jsonl.gz' })).restored);
  assert.deepEqual(names(db), ['w1']);
  db.close();
});

test('A07 · an empty database, or another app\'s, is never brought in as if it were Mabda', async () => {
  const { dir, db, env } = await dumped();
  const other = SqliteDatabase.open(path.join(dir, 'other.sqlite')); other.exec('CREATE TABLE photos (id TEXT)'); other.close();
  const r = await restoreIntoIfAsked(db, { ...env, MABDA_RESTORE_FROM: 'other.sqlite' }).catch((e) => ({ error: String(e) }));
  assert.match(r.error ?? '', /not a Mabda database.*Nothing was changed/);
  assert.deepEqual(names(db), ['w1', 'w2']);
  db.close();
});

test('A08 · the data and the name of what was restored are one step: when the name cannot be written, the data stays', async () => {
  const { db, env } = await dumped();
  const prepare = db.prepare.bind(db);
  db.prepare = (sql: string) => { if (/INSERT.*restored_from/s.test(sql)) throw new Error('the server stopped here'); return prepare(sql); };
  assert.match((await restoreIntoIfAsked(db, env).catch((e) => ({ error: String(e) }))).error ?? '', /stopped here/);
  db.prepare = prepare;
  assert.deepEqual(names(db), ['w1', 'w2'], 'not half a restore');
  db.close();
});

/** two people, a backup, and then what they end: a space, an item, everything, a password, a device */
async function endedSince(db: SqlDatabase, backup: () => Promise<void>) {
  const repo = new Repo(db), accounts = new Accounts(db), log = new ActivityLog(db);
  const mk = (name: string) => accounts.invite(name);
  const [a, b, c] = [mk('الف'), mk('ب'), mk('پ')];
  const s = space(repo, a.account.id, 'keep'); space(repo, a.account.id, 'gone'); space(repo, b.account.id, 'b1');
  const stays = item(repo, s, 'می‌ماند'), goes = item(repo, s, 'پاک‌شده');
  const phone = accounts.startSession(a.account.id), laptop = accounts.startSession(a.account.id);
  await backup();
  deleteWorkspace(repo, a.account.id, 'gone');
  log.record({ userId: a.account.id, spaceId: 'gone', kind: 'action', name: 'DELETE /workspaces/:wid', status: 200 });
  repo.updateObject(s, goes.id, { status: 'Archived' }); purgeObject(repo, s, goes.id);
  wipeUser(repo, b.account.id); space(repo, b.account.id, 'b2');
  accounts.endSession(phone.token);
  accounts.setDisabled(c.account.id, true);
  const newLink = accounts.rotate(a.account.id); // closes the laptop too
  return { a, b, c, s, stays, goes, phone, laptop, newLink };
}
function stayedEnded(db: SqlDatabase, x: Awaited<ReturnType<typeof endedSince>>) {
  const repo = new Repo(db), accounts = new Accounts(db);
  assert.deepEqual(names(db), ['keep'], 'the erased space and the wiped person\'s spaces do not come back');
  assert.deepEqual(repo.listObjects(x.s).map((o) => o.id), [x.stays.id]);
  const text = JSON.stringify(db.tables().map((t) => db.prepare(`SELECT * FROM "${t}"`).all()));
  assert.ok(!text.includes('پاک‌شده') && !text.includes('فضای b1') && !text.includes('فضای gone'), 'no table has their words');
  assert.equal(accounts.byCode(x.a.code), undefined, 'the old link stays closed');
  assert.ok(accounts.byCode(x.newLink));
  assert.equal(accounts.byCode(x.c.code), undefined, 'a person turned off stays off');
  for (const d of [x.phone, x.laptop]) assert.equal(accounts.bySession(d.token), undefined, 'a signed-out device stays out');
}

test('A17 · a restore does not bring back what people ended after that backup (open database, from a dump)', async () => {
  const dir = tmp(); const db = openDatabase(':memory:');
  const x = await endedSince(db, () => writeDump(db, path.join(dir, 'd.jsonl.gz')));
  const r = await restoreIntoIfAsked(db, { MABDA_BACKUP_DIR: dir, MABDA_RESTORE_FROM: 'd.jsonl.gz' });
  assert.ok(r.restored, r.error);
  stayedEnded(db, x);
  assert.deepEqual({ ...r.keptGone, signIns: 0 }, { people: 1, spaces: 1, items: 1, signIns: 0 });
  // and the next restore, of the same old copy under another name, still knows
  fs.copyFileSync(path.join(dir, 'd.jsonl.gz'), path.join(dir, 'again.jsonl.gz'));
  assert.ok((await restoreIntoIfAsked(db, { MABDA_BACKUP_DIR: dir, MABDA_RESTORE_FROM: 'again.jsonl.gz' })).restored);
  assert.deepEqual(names(db), ['keep']);
  db.close();
});

test('A17 · the same when a SQLite file replaces the database', async () => {
  const dir = tmp(); const file = path.join(dir, 'mabda.sqlite');
  const db = SqliteDatabase.open(file); migrate(db);
  const x = await endedSince(db, () => db.backupTo(path.join(dir, 'b.sqlite')));
  db.close();
  const r = await restoreIfAsked(file, { MABDA_BACKUP_DIR: dir, MABDA_RESTORE_FROM: 'b.sqlite' });
  assert.ok(r.restored, r.error);
  const back = SqliteDatabase.open(file);
  stayedEnded(back, x);
  back.close();
});

test('A17 · a move into an empty database takes everyone and every open sign-in along', async () => {
  const dir = tmp(); const db = openDatabase(':memory:'); const accounts = new Accounts(db);
  const a = accounts.invite('الف'); const token = accounts.startSession(a.account.id).token; space(new Repo(db), a.account.id, 'w');
  await writeDump(db, path.join(dir, 'd.jsonl.gz')); db.close();
  const to = openDatabase(':memory:');
  assert.ok((await restoreIntoIfAsked(to, { MABDA_BACKUP_DIR: dir, MABDA_RESTORE_FROM: 'd.jsonl.gz' })).restored);
  assert.ok(new Accounts(to).bySession(token));
  assert.deepEqual(names(to), ['w']);
  to.close();
});

test('A08 · a database file carries the name of what it was restored from inside itself; a mark from before §۱۳۴ is still heard', async () => {
  const dir = tmp(), file = path.join(dir, 'mabda.sqlite'), src = path.join(dir, 'b.sqlite');
  const make = (at: string, id: string) => { const db = SqliteDatabase.open(at); migrate(db); space(new Repo(db), 'a', id); db.close(); };
  const now = () => { const db = SqliteDatabase.open(file); try { return names(db); } finally { db.close(); } };
  make(file, 'now'); make(src, 'then');
  const env = { MABDA_BACKUP_DIR: dir, MABDA_RESTORE_FROM: 'b.sqlite' };
  fs.writeFileSync(`${file}.restored-from`, src);
  assert.deepEqual(await restoreIfAsked(file, env), {});
  assert.deepEqual(now(), ['now']);
  fs.rmSync(`${file}.restored-from`);
  assert.ok((await restoreIfAsked(file, env)).restored);
  assert.deepEqual(now(), ['then']);
  assert.ok(!fs.existsSync(`${file}.restored-from`), 'nothing beside the data has to be written after it');
  assert.deepEqual(await restoreIfAsked(file, env), {}, 'a forgotten setting does nothing');
});
