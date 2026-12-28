import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { dailyBackup, freshCopy, listBackups, KEEP_DAYS } from './backup.ts';
import { restoreIfAsked, restoreNote } from './restore.ts';
import { asSql } from './db/sql/sqlite.ts';
import { LATEST_VERSION, migrate } from './db/migrations.ts';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mabda-backup-'));
/** a real (empty) Mabda database: a restore takes nothing else */
const open = (file: string) => { const db = new Database(file); db.pragma('journal_mode = WAL'); migrate(db); return db; };
const rows = (file: string) => { const db = new Database(file, { readonly: true }); try { return (db.prepare('SELECT v FROM t ORDER BY v').all() as Array<{ v: string }>).map((r) => r.v); } finally { db.close(); } };

test('daily backup: one copy per Tehran day, complete while written, only the newest 14 kept', async () => {
  const dir = tmp(); const file = path.join(dir, 'mabda.sqlite'); const bdir = path.join(dir, 'backups');
  const db = open(file); db.exec('CREATE TABLE t (v TEXT)'); db.prepare('INSERT INTO t VALUES (?)').run('a');
  // 20:45 UTC on Nov 15 is already Nov 16 in Tehran
  const f1 = await dailyBackup(db, bdir, new Date('2026-11-15T20:45:00Z'));
  assert.equal(path.basename(f1!), 'mabda-2026-11-16.sqlite');
  assert.equal(await dailyBackup(db, bdir, new Date('2026-11-16T10:00:00Z')), undefined, 'the same Tehran day is not copied twice');
  assert.deepEqual(rows(f1!), ['a']);
  for (let d = 1; d <= 20; d++) await dailyBackup(db, bdir, new Date(Date.UTC(2026, 11, d, 8)));
  const kept = listBackups(bdir);
  assert.equal(kept.length, KEEP_DAYS);
  assert.equal(kept[0].day, '2026-12-20');
  assert.ok(!fs.readdirSync(bdir).some((f) => f.endsWith('.part')));
  db.close();
});

test('restore from a backup: the current data is set aside first, applied once, a missing file changes nothing', async () => {
  const dir = tmp(); const file = path.join(dir, 'mabda.sqlite'); const bdir = path.join(dir, 'backups');
  let db = open(file); db.exec('CREATE TABLE t (v TEXT)'); db.prepare('INSERT INTO t VALUES (?)').run('yesterday');
  const b = await dailyBackup(db, bdir, new Date('2026-11-15T08:00:00Z'));
  db.prepare('INSERT INTO t VALUES (?)').run('mistake'); // still in the write-ahead log
  db.close();

  const env = { MABDA_BACKUP_DIR: bdir, MABDA_RESTORE_FROM: path.basename(b!) };
  assert.ok((await restoreIfAsked(file, { ...env, MABDA_RESTORE_FROM: 'nope.sqlite' })).error);
  assert.deepEqual(rows(file), ['mistake', 'yesterday'], 'a wrong name changes nothing');

  assert.equal((await restoreIfAsked(file, env)).restored, b);
  assert.deepEqual(rows(file), ['yesterday']);
  const aside = fs.readdirSync(bdir).find((f) => f.startsWith('before-restore-'))!;
  assert.deepEqual(rows(path.join(bdir, aside)), ['mistake', 'yesterday'], 'what was there before is kept, write-ahead log included');

  // the setting left in place does not restore again on the next start
  db = open(file); db.prepare('INSERT INTO t VALUES (?)').run('today'); db.close();
  assert.deepEqual(await restoreIfAsked(file, env), {});
  assert.deepEqual(rows(file), ['today', 'yesterday']);
});

/** a database with one line in `t`, a backup of it, and a second line written after that backup */
async function withBackup() {
  const dir = tmp(); const file = path.join(dir, 'mabda.sqlite'); const bdir = path.join(dir, 'backups');
  const db = open(file); db.exec('CREATE TABLE t (v TEXT)'); db.prepare('INSERT INTO t VALUES (?)').run('yesterday');
  for (let i = 0; i < 400; i++) db.prepare('INSERT INTO kv (user_id, key, value) VALUES (?, ?, ?)').run('u', `k${i}`, 'متن '.repeat(60));
  const b = (await dailyBackup(db, bdir, new Date('2026-12-15T08:00:00Z')))!;
  db.prepare('INSERT INTO t VALUES (?)').run('today');
  db.close();
  return { dir, file, bdir, b, env: { MABDA_BACKUP_DIR: bdir, MABDA_RESTORE_FROM: path.basename(b) } };
}

test('A07 · a database file that is cut, not a database, not Mabda or from a newer Mabda never replaces the data', async () => {
  const { file, bdir, b, env } = await withBackup();
  const bytes = fs.readFileSync(b);
  const bad: Record<string, () => void> = {
    'cut.sqlite': () => fs.writeFileSync(path.join(bdir, 'cut.sqlite'), bytes.subarray(0, Math.floor(bytes.length / 2))),
    'text.sqlite': () => fs.writeFileSync(path.join(bdir, 'text.sqlite'), 'this is not a database'),
    'empty.sqlite': () => fs.writeFileSync(path.join(bdir, 'empty.sqlite'), ''),
    'other.sqlite': () => { const o = new Database(path.join(bdir, 'other.sqlite')); o.exec('CREATE TABLE photos (id TEXT)'); o.close(); },
    'newer.sqlite': () => { fs.writeFileSync(path.join(bdir, 'newer.sqlite'), bytes); const o = new Database(path.join(bdir, 'newer.sqlite')); o.prepare('INSERT INTO schema_migrations VALUES (?, ?, ?)').run(LATEST_VERSION + 1, 'later', '2027-01-01'); o.close(); },
  };
  for (const [name, make] of Object.entries(bad)) {
    make();
    const r = await restoreIfAsked(file, { ...env, MABDA_RESTORE_FROM: name });
    assert.match(r.error ?? '', /Nothing was changed/, name);
    assert.deepEqual(rows(file), ['today', 'yesterday'], name);
    assert.ok(!fs.existsSync(`${file}.restored-from`), name);
    assert.ok(!fs.existsSync(`${file}.restoring`), name);
  }
  assert.equal((await restoreIfAsked(file, env)).restored, b, 'the good one still works after them');
});

test('A07 · a damaged current database does not stop the restore, and is set aside as it is', async () => {
  const { file, bdir, b, env } = await withBackup();
  fs.writeFileSync(file, 'damaged beyond reading');
  const r = await restoreIfAsked(file, env);
  assert.equal(r.restored, b);
  assert.match(restoreNote(r), /could not be read/);
  assert.deepEqual(rows(file), ['yesterday']);
  assert.equal(fs.readFileSync(path.join(bdir, fs.readdirSync(bdir).find((f) => f.startsWith('before-restore-'))!), 'utf8'), 'damaged beyond reading');
});

test('A17 · «تا ۱۴ روز»: nothing with people\'s words stays longer in the backup folder, also not what a restore set aside', async () => {
  const { file, bdir, env } = await withBackup();
  await restoreIfAsked(file, env, new Date('2026-12-16T08:00:00Z'));
  const left = path.join(bdir, 'download-2026-12-16T08-00-00-000Z.sqlite');
  fs.writeFileSync(left, 'x'); fs.utimesSync(left, new Date('2026-12-16T08:00:00Z'), new Date('2026-12-16T08:00:00Z'));
  fs.writeFileSync(path.join(bdir, 'my-own-file.txt'), 'x');
  const db = open(file);
  await dailyBackup(db, bdir, new Date('2026-12-29T08:00:00Z'));
  assert.ok(fs.readdirSync(bdir).some((f) => f.startsWith('before-restore-')), 'the 13th day: the way back is still there');
  // the server was off meanwhile: fewer than 14 copies, but older than 14 days
  await dailyBackup(db, bdir, new Date('2026-12-30T08:00:00Z'));
  db.close();
  assert.deepEqual(fs.readdirSync(bdir).sort(), ['mabda-2026-12-29.sqlite', 'mabda-2026-12-30.sqlite', 'my-own-file.txt']);
});

test('A12 · a copy that cannot be read back is not called a copy', async () => {
  const { file, bdir } = await withBackup();
  const db = open(file);
  const half = Object.assign(asSql(db), { backupTo: async (f: string) => { const whole = path.join(bdir, 'whole.sqlite'); await db.backup(whole); fs.writeFileSync(f, fs.readFileSync(whole).subarray(0, 40_000)); } });
  await assert.rejects(dailyBackup(half, bdir, new Date('2026-12-16T08:00:00Z')));
  assert.ok(!listBackups(bdir).some((x) => x.day === '2026-12-16'));
  await assert.rejects(freshCopy(half, bdir));
  assert.ok(!fs.readdirSync(bdir).some((f) => f.startsWith('download-')));
  db.close();
});
