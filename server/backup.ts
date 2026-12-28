/**
 * Whole-database backups for the test copy (INFRA-02, INFRA-08).
 *
 * Goal (principle): a tester's data survives a restart, a deploy and a mistake, and the owner can bring yesterday back without
 * a programmer. Method: once a day the server copies the live database with SQLite's online backup (consistent while it is being
 * written), keeps the last 14 in MABDA_BACKUP_DIR (they outlive a deploy only if the host gives that folder a persistent disk; on
 * Chabokan it does not today: docs/current/operations/deploy.md), and the owner can download a fresh copy at any time
 * (an off-host copy: a disk can be lost too). Bringing one back = one setting in the host's dashboard (MABDA_RESTORE_FROM), applied
 * once at start-up (restore.ts).
 */
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { tehranDay } from '../src/core/tehranDate.ts';
import { dropOldErasures } from './db/erasures.ts';
import { asSql } from './db/sql/sqlite.ts';
import type { SqlLike } from './db/sql/types.ts';

export const KEEP_DAYS = 14;
/** SQLite copies are database files (.sqlite); Postgres copies are portable dumps (.jsonl.gz, server/db/sql/dump.ts) */
const NAME = /^mabda-(\d{4}-\d{2}-\d{2})\.(sqlite|jsonl\.gz)$/;

export const backupDirFor = (dbFile: string, env: NodeJS.ProcessEnv = process.env) => env.MABDA_BACKUP_DIR || path.join(path.dirname(dbFile), 'backups');

/** the backups on disk, newest first */
export function listBackups(dir: string): Array<{ file: string; day: string; bytes: number }> {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).map((f) => ({ f, m: NAME.exec(f) })).filter((x) => x.m)
    .map((x) => ({ file: path.join(dir, x.f), day: x.m![1], bytes: fs.statSync(path.join(dir, x.f)).size }))
    .sort((a, b) => b.day.localeCompare(a.day));
}

/** files that are gone after the same time as a daily copy: the data set aside by a restore, and what an interrupted run left behind */
const ASIDE = /^before-restore-(\d{4}-\d{2}-\d{2})T/;
const LEFTOVER = /^(download-.*|\.restore-.*|.*\.part(\.jsonl)?)$/;
const dayBefore = (now: Date, days: number) => tehranDay(new Date(now.getTime() - days * 86_400_000));

/**
 * «تا ۱۴ روز» is what a person who erases something is told, so nothing with their words stays longer in this folder: not a daily
 * copy (a server that was off keeps no older one), not the data a restore set aside, not a half-made file.
 */
function dropOld(dir: string, now: Date): void {
  const oldest = dayBefore(now, KEEP_DAYS);
  listBackups(dir).forEach((b, i) => { if (i >= KEEP_DAYS || b.day <= oldest) fs.rmSync(b.file, { force: true }); });
  for (const f of fs.readdirSync(dir)) {
    const file = path.join(dir, f);
    const day = ASIDE.exec(f)?.[1];
    if (day ? day <= oldest : LEFTOVER.test(f) && now.getTime() - fs.statSync(file).mtimeMs > 86_400_000) fs.rmSync(file, { force: true });
  }
}

/** a copy is only a copy when it can be read back: every page of a database file, every row of a dump. Throws when it cannot */
export async function readBack(file: string, kind: string): Promise<void> {
  if (kind === '.jsonl.gz') { const { checkDumpFile } = await import('./db/sql/dump.ts'); await checkDumpFile(file); return; }
  const db = new Database(file, { fileMustExist: true });
  try { whole(db); } finally { db.close(); }
}
/** every page and index of the file agrees with the others (a cut or damaged file does not) */
export function whole(db: Database.Database): void {
  const said = db.pragma('integrity_check(1)', { simple: true });
  if (said !== 'ok') throw new Error(`the file is damaged (${String(said).split('\n')[0]})`);
}

/** today's copy (Tehran day), if it is not there yet, read back before it gets its name; then nothing older than KEEP_DAYS stays */
export async function dailyBackup(handle: SqlLike, dir: string, now: Date = new Date()): Promise<string | undefined> {
  const db = asSql(handle);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `mabda-${tehranDay(now)}${db.backupExt}`);
  if (fs.existsSync(file)) return undefined;
  const tmp = `${file}.part`;
  fs.rmSync(tmp, { force: true }); // one that failed its check is not written over
  await db.backupTo(tmp);
  await readBack(tmp, db.backupExt);
  fs.renameSync(tmp, file); // a half-written copy never has the final name
  dropOld(dir, now);
  dropOldErasures(db, KEEP_DAYS, now); // no copy is left that they could be missing from
  return file;
}

/** a fresh copy for the owner to download (not kept) */
export async function freshCopy(handle: SqlLike, dir: string, now: Date = new Date()): Promise<string> {
  const db = asSql(handle);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `download-${now.toISOString().replace(/[:.]/g, '-')}${db.backupExt}`);
  try { await db.backupTo(file); await readBack(file, db.backupExt); } catch (e) { fs.rmSync(file, { force: true }); throw e; }
  return file;
}

/** checks every hour whether today's backup exists; the timer never keeps the process alive */
export function scheduleDailyBackups(db: SqlLike, dir: string, clock: () => Date = () => new Date()): () => void {
  const run = () => { dailyBackup(db, dir, clock()).then((f) => { if (f) console.log(`[backup] saved ${path.basename(f)}`); }).catch((e) => console.error('[backup] failed:', (e as Error).message)); };
  run();
  const t = setInterval(run, 60 * 60 * 1000);
  t.unref();
  return () => clearInterval(t);
}
