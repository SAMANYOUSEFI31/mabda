/**
 * A restore drill (docs/current/operations/backup-restore.md «تمرین برگرداندن»): made-up people with a long-used space each, a backup, a disaster,
 * the restore, and every row of every table compared; then the way back out of the restore. On SQLite, and on Postgres too when an
 * address is given. It only ever touches a temp folder and a fresh Postgres schema it makes and removes: never a live database.
 *   MABDA_TEST_DATABASE_URL=postgres://… npx tsx scripts/drill-restore.ts --people 40
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dailyBackup } from '../server/backup.ts';
import { Accounts } from '../server/auth/accounts.ts';
import { openDatabase } from '../server/db/database.ts';
import { applyLifeSample } from '../server/db/lifeSample/index.ts';
import { Repo } from '../server/db/repo.ts';
import { copyDatabase, dataTables } from '../server/db/sql/dump.ts';
import { restoreIfAsked, restoreIntoIfAsked } from '../server/restore.ts';
import type { SqlDatabase } from '../server/db/sql/types.ts';

const args = process.argv.slice(2);
const PEOPLE = args.includes('--people') ? Number(args[args.indexOf('--people') + 1]) : 40;
const url = process.env.MABDA_TEST_DATABASE_URL?.trim();
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mabda-drill-'));
const seconds = (from: number) => ((performance.now() - from) / 1000).toFixed(1);

/** every row of every table, as one mark per table (the mark of what was last restored aside: the restore itself writes it) */
function picture(db: SqlDatabase): Record<string, string> {
  return Object.fromEntries(dataTables(db).map((t) => {
    const rows = (db.prepare(`SELECT * FROM ${t}`).all() as Array<Record<string, unknown>>)
      .filter((r) => !(t === 'kv' && r.key === 'restored_from')).map((r) => JSON.stringify(r, Object.keys(r).sort())).sort();
    return [t, `${rows.length} ${crypto.createHash('sha256').update(rows.join('\n')).digest('hex')}`];
  }));
}
const count = (p: Record<string, string>) => Object.values(p).reduce((n, v) => n + Number(v.split(' ')[0]), 0);
/** hours of work after the backup, then the kind of mistake a restore is for: everyone's items gone */
function disaster(db: SqlDatabase) {
  new Repo(db).saveWorkspace('late', { id: 'late', name: 'فضای پس از پشتیبان', createdAt: new Date().toISOString() } as never);
  db.prepare('DELETE FROM context_objects').run();
}

const seed = path.join(root, 'seed.sqlite');
{
  const db = openDatabase(seed), repo = new Repo(db), accounts = new Accounts(db), t = performance.now();
  for (let i = 0; i < PEOPLE; i++) { const { account } = accounts.invite(`آدم ${i}`); accounts.startSession(account.id); await applyLifeSample(repo, account.id, new Date()); }
  console.log(`${PEOPLE} made-up people, ${count(picture(db))} rows, made in ${seconds(t)} s`);
  db.close();
}

async function drill(engine: 'SQLite' | 'Postgres') {
  const dir = path.join(root, engine), file = path.join(dir, 'mabda.sqlite'), backups = path.join(dir, 'backups');
  fs.mkdirSync(dir);
  let db: SqlDatabase;
  if (engine === 'SQLite') { fs.copyFileSync(seed, file); db = openDatabase(file); }
  else { db = openDatabase(':memory:', { MABDA_TEST_DATABASE_URL: url }); const from = openDatabase(seed); copyDatabase(from, db); from.close(); }
  const restore = async (name: string) => {
    const env = { MABDA_BACKUP_DIR: backups, MABDA_RESTORE_FROM: name }, t = performance.now();
    let r;
    if (engine === 'SQLite') { db.close(); r = await restoreIfAsked(file, env); db = openDatabase(file); } else r = await restoreIntoIfAsked(db, env);
    assert.ok(r.restored, r.error);
    return seconds(t);
  };
  try {
    const before = picture(db);
    const t = performance.now();
    const saved = (await dailyBackup(db, backups))!, took = seconds(t);
    disaster(db);
    const broken = picture(db);
    assert.notDeepEqual(broken, before);
    const back = await restore(path.basename(saved));
    assert.deepEqual(picture(db), before, 'a row differs from the day of the backup');
    const aside = fs.readdirSync(backups).find((f) => f.startsWith('before-restore-'))!;
    const again = await restore(aside);
    assert.deepEqual(picture(db), broken, 'the way back out of the restore lost something');
    console.log(`${engine}: ${count(before)} rows in ${Object.keys(before).length} tables, all the same after the restore\n  backup ${took} s (${(fs.statSync(saved).size / 1e6).toFixed(1)} MB, read back) · restore ${back} s · out of the restore ${again} s`);
  } finally {
    if (engine === 'Postgres') { const s = (db.prepare('SELECT current_schema() AS s').get() as { s: string }).s; assert.match(s, /^t_[0-9a-f]{12}$/); db.exec(`DROP SCHEMA "${s}" CASCADE`); }
    db.close();
  }
}
try {
  await drill('SQLite');
  if (url) await drill('Postgres'); else console.log('Postgres: not drilled (no MABDA_TEST_DATABASE_URL)');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
process.exit(0);
