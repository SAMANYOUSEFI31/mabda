/**
 * A restore of everyone's data (server/restore.ts, server/erasedSince.ts; decisions §۱۳۷), on the engine the suite runs on: SQLite, and
 * Postgres with MABDA_TEST_DATABASE_URL.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { KEEP_DAYS } from './backup.ts';
import { restoreIfAsked, restoreIntoIfAsked } from './restore.ts';
import { ActivityLog } from './activity.ts';
import { Accounts } from './auth/accounts.ts';
import { openDatabase } from './db/database.ts';
import { deleteDeliverable, deleteWorkspace, purgeObject, wipeUser } from './db/removal.ts';
import { ERASED_TABLE, dropOldErasures } from './db/erasures.ts';
import type { ErasedKind } from './db/erasures.ts';
import { Repo } from './db/repo.ts';
import { readDumpFile, writeDump } from './db/sql/dump.ts';
import { SqliteDatabase } from './db/sql/sqlite.ts';
import { LATEST_VERSION, migrate } from './db/migrations.ts';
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
  assert.deepEqual({ ...r.keptGone, signIns: 0 }, { people: 1, spaces: 1, items: 1, others: 0, signIns: 0 });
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

test('A08 · a database file carries the name of what it was restored from inside itself; a mark from before §۱۳۷ is still heard', async () => {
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

/** one of everything a person can delete by itself. A new kind does not compile until it is here */
function oneOfEach(repo: Repo, s: { userId: string; workspaceId: string }): Record<ErasedKind, { id: string; end: () => unknown; there: () => boolean }> {
  const node = repo.listNodes(s)[0].id;
  const lives = (kind: ErasedKind, id: string) => !!repo.db.prepare(`SELECT 1 FROM ${ERASED_TABLE[kind]} WHERE id = ?`).get(id);
  const row = (kind: ErasedKind, id: string, end: () => unknown) => ({ id, end, there: () => lives(kind, id) });
  space(repo, s.userId, 'other');
  const o = item(repo, s, 'موردِ رفتنی');
  const n = repo.createNote(s, node, 'یادداشتِ رفتنی', { asNote: true });
  const kept = repo.createNote(s, node, 'متنِ پیشینِ رفتنی', { asNote: true }); repo.updateNote(s, kept.id, 'متن امروز');
  const lined = repo.createNote(s, node, '[فکر] فکرِ رفتنی'); const t = repo.listThoughts(s).find((x) => x.sourceNoteId === lined.id)!;
  repo.saveDeliverable(s, { id: 'out1', workspaceId: s.workspaceId, specId: 'x', title: 'خروجیِ رفتنی', content: 'متن', usedContext: [], createdAt: '2026-12-01T00:00:00Z' } as never);
  repo.saveSession(s, { id: 'ses1', workspaceId: s.workspaceId, title: 'گفتگوی رفتنی', createdAt: 't', updatedAt: 't', messages: [] } as never);
  const f = repo.createFile(s, { name: 'فایلِ رفتنی', mime: 'text/plain', sizeBytes: 1, rawText: 'x', tokens: 1 });
  const tpl = repo.saveTemplate(s, 'node', 'قالبِ رفتنی', {}), pack = repo.saveSavedPack(s, { name: 'بستهٔ رفتنی' });
  const m = repo.addMeasurement(s, { metricId: repo.createMetric(s, { name: 'فروش', direction: 'up' }).id, value: 5 });
  return {
    space: row('space', 'other', () => deleteWorkspace(repo, s.userId, 'other')),
    item: row('item', o.id, () => { repo.updateObject(s, o.id, { status: 'Archived' }); purgeObject(repo, s, o.id); }),
    note: row('note', n.id, () => repo.deleteNote(s, n.id)),
    thought: row('thought', t.id, () => repo.eraseThoughts(s, [t.id])),
    output: row('output', 'out1', () => deleteDeliverable(repo, s, 'out1')),
    session: row('session', 'ses1', () => repo.deleteSession(s, 'ses1')),
    file: row('file', f.id, () => repo.deleteFile(s, f.id)),
    template: row('template', tpl, () => repo.deleteTemplate(s.userId, tpl)),
    pack: row('pack', pack.id, () => repo.deleteSavedPack(s, pack.id)),
    measurement: row('measurement', m.id, () => repo.removeMeasurement(s, m.id)),
    versions: { id: `note:${kept.id}`, end: () => repo.clearTextVersions(s, 'note', kept.id), there: () => repo.listTextVersions(s, 'note', kept.id).length > 0 },
  };
}

test('A17 · whatever a person deleted by itself stays deleted, whichever kind; what was not deleted, or was undone, comes back', async () => {
  const dir = tmp(), db = openDatabase(':memory:'), repo = new Repo(db), s = space(repo, 'a', 'w1');
  const each = oneOfEach(repo, s), kinds = Object.keys(each) as ErasedKind[];
  const stays = repo.createNote(s, repo.listNodes(s)[0].id, 'می‌ماند', { asNote: true }), undone = repo.createNote(s, repo.listNodes(s)[0].id, 'واگرد شد', { asNote: true });
  await writeDump(db, path.join(dir, 'd.jsonl.gz'));
  for (const k of kinds) { assert.ok(each[k].there(), k); each[k].end(); assert.ok(!each[k].there(), k); }
  const row = db.prepare('SELECT * FROM notes WHERE id = ?').get(undone.id) as Record<string, unknown>;
  repo.deleteNote(s, undone.id);
  db.prepare(`INSERT INTO notes (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).run(...Object.values(row));
  db.prepare('DELETE FROM notes WHERE id = ?').run(stays.id); // a fault, not a person
  // ids and a time: no word of hers, no name
  const record = JSON.stringify(db.prepare("SELECT key, value FROM kv WHERE key LIKE 'erased:%'").all());
  assert.ok(!/[\u0600-\u06ff]/.test(record), record);
  const env = (f: string) => ({ MABDA_BACKUP_DIR: dir, MABDA_RESTORE_FROM: f });
  const r = await restoreIntoIfAsked(db, env('d.jsonl.gz')); assert.ok(r.restored, r.error);
  for (const k of kinds) assert.ok(!each[k].there(), `${k} came back`);
  for (const n of [stays, undone]) assert.ok(repo.getNote(s, n.id));
  // the mistake of restoring: the copy set aside brings the other state back
  assert.ok((await restoreIntoIfAsked(db, env(fs.readdirSync(dir).find((f) => f.startsWith('before-restore-'))!))).restored);
  assert.equal(repo.getNote(s, stays.id), undefined);
  for (const k of kinds) assert.ok(!each[k].there(), k);
  db.close();
});

test('A17 · the lines she ticked when she erased an item go again from the restored note, and the rest of the note stays', async () => {
  const dir = tmp(), db = openDatabase(':memory:'), repo = new Repo(db), s = space(repo, 'a', 'w1');
  const o = item(repo, s, 'رمز کارت من ۶۰۳۷۹۹۱۱ است'), n = repo.createNote(s, repo.listNodes(s)[0].id, 'خرید نان\nرمز کارت من ۶۰۳۷۹۹۱۱ است', { asNote: true });
  await writeDump(db, path.join(dir, 'd.jsonl.gz'));
  repo.updateObject(s, o.id, { status: 'Archived' }); purgeObject(repo, s, o.id, { notes: [n.id] });
  assert.equal(repo.getNote(s, n.id)!.content, 'خرید نان');
  const r = await restoreIntoIfAsked(db, { MABDA_BACKUP_DIR: dir, MABDA_RESTORE_FROM: 'd.jsonl.gz' }); assert.ok(r.restored, r.error);
  assert.equal(repo.getNote(s, n.id)!.content, 'خرید نان');
  db.close();
});

test('A17 · the record of a delete goes once no backup the server keeps can be older', () => {
  const db = openDatabase(':memory:'), repo = new Repo(db), s = space(repo, 'a', 'w1');
  repo.deleteNote(s, repo.createNote(s, repo.listNodes(s)[0].id, 'x', { asNote: true }).id);
  const left = () => (db.prepare("SELECT key FROM kv WHERE key LIKE 'erased:%'").all()).length;
  dropOldErasures(db, KEEP_DAYS, new Date(Date.now() + KEEP_DAYS * 86_400_000)); assert.equal(left(), 1);
  dropOldErasures(db, KEEP_DAYS, new Date(Date.now() + (KEEP_DAYS + 2) * 86_400_000)); assert.equal(left(), 0);
  db.close();
});

test('A17 · a new password, and every device it or «خروج» closed, survive the restore', async () => {
  const dir = tmp(), db = openDatabase(':memory:'), accounts = new Accounts(db);
  const a = accounts.signUp({ name: 'سارا', phone: '+989120000001', passwordHash: 'old', verified: true });
  const lost = accounts.startSession(a.id), left = accounts.startSession(a.id);
  await writeDump(db, path.join(dir, 'd.jsonl.gz'));
  accounts.setPassword(a.id, 'new'); accounts.endSession(left.token);
  const mine = accounts.startSession(a.id); accounts.endOtherSessions(a.id, mine.token);
  assert.ok((await restoreIntoIfAsked(db, { MABDA_BACKUP_DIR: dir, MABDA_RESTORE_FROM: 'd.jsonl.gz' })).restored);
  assert.equal(accounts.passwordHashOf(a.id), 'new');
  for (const t of [lost, left]) assert.equal(accounts.bySession(t.token), undefined);
  db.close();
});

test('an older Mabda\'s dump goes through every migration since; a newer one is refused with the reason', async () => {
  const dir = tmp(), old = SqliteDatabase.open(':memory:'); migrate(old, 35);
  old.prepare("INSERT INTO accounts (id, name, role, invite_hash, password_hash, created_at) VALUES ('a1', 'سارا', 'tester', 'link', 'pw', '2026-11-01')").run();
  await writeDump(old, path.join(dir, 'old.jsonl.gz')); old.close();
  const db = openDatabase(':memory:');
  const r = await restoreIntoIfAsked(db, { MABDA_BACKUP_DIR: dir, MABDA_RESTORE_FROM: 'old.jsonl.gz' }); assert.ok(r.restored, r.error);
  assert.deepEqual(db.prepare('SELECT password_hash, invite_hash FROM accounts').get(), { password_hash: 'pw', invite_hash: null }, 'migration 36: a password replaces the link');
  const { header, rows } = readDumpFile(path.join(dir, 'old.jsonl.gz'));
  fs.writeFileSync(path.join(dir, 'new.jsonl.gz'), zlib.gzipSync([{ ...header, schemaVersion: LATEST_VERSION + 1 }, ...rows].map((x) => JSON.stringify(x)).join('\n')));
  assert.match((await restoreIntoIfAsked(db, { MABDA_BACKUP_DIR: dir, MABDA_RESTORE_FROM: 'new.jsonl.gz' })).error ?? '', /newer Mabda.*update Mabda first.*Nothing was changed/);
  db.close();
});
