/**
 * Whole-database backups for the test copy (INFRA-02, INFRA-08).
 *
 * Goal (principle): a tester's data survives a restart, a deploy and a mistake, and the owner can bring yesterday back without
 * a programmer. Method: once a day the server copies the live database with SQLite's online backup (consistent while it is being
 * written), keeps the last 14 in MABDA_BACKUP_DIR (they outlive a deploy only if the host gives that folder a persistent disk; on
 * Chabokan it does not today: docs/current/operations/deploy.md), and the owner can download a fresh copy at any time
 * (an off-host copy: a disk can be lost too). Bringing one back = one setting in the host's dashboard (MABDA_RESTORE_FROM), applied
 * once at start-up, after the backup is checked and the current database is itself saved aside. What people erased for good after
 * that backup does not come back with it (erasedSince.ts).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { tehranDay } from '../src/core/tehranDate.ts';
import { LATEST_VERSION, currentVersion, migrate } from './db/migrations.ts';
import { SqliteDatabase, asSql } from './db/sql/sqlite.ts';
import { applySince, readSince } from './erasedSince.ts';
import type { KeptGone, Since } from './erasedSince.ts';
import type { SqlDatabase, SqlLike } from './db/sql/types.ts';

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
async function readBack(file: string, kind: string): Promise<void> {
  if (kind === '.jsonl.gz') { const { checkDumpFile } = await import('./db/sql/dump.ts'); await checkDumpFile(file); return; }
  const db = new Database(file, { fileMustExist: true });
  try { whole(db); } finally { db.close(); }
}
/** every page and index of the file agrees with the others (a cut or damaged file does not) */
function whole(db: Database.Database): void {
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

export interface Restored { restored?: string; error?: string; rows?: number; /** what people had ended since the backup, ended again */ keptGone?: KeptGone; /** the current data could not be read, so that was not possible */ blind?: boolean }
/** the end of the restore's log line: numbers only */
export const restoreNote = (r: Restored): string => r.blind ? '; the database it replaced could not be read, so what people erased since that backup may be back'
  : r.keptGone && Object.values(r.keptGone).some(Boolean) ? `; ended since that backup, so ended again: ${r.keptGone.people} people's data, ${r.keptGone.spaces} spaces, ${r.keptGone.items} items, ${r.keptGone.signIns} sign-ins` : '';
const refused = (e: unknown) => ({ error: `MABDA_RESTORE_FROM: ${(e as Error).message}. Nothing was changed.` });
const stamp = (now: Date) => now.toISOString().replace(/[:.]/g, '-');

/** a file (with its write-ahead log, if it has one) copied to a private place, where it can be opened without touching the original */
function privateCopy(src: string, to: string): void {
  removeFile(to);
  fs.copyFileSync(src, to);
  if (fs.existsSync(`${src}-wal`)) fs.copyFileSync(`${src}-wal`, `${to}-wal`);
}
const removeFile = (file: string) => { for (const f of [file, `${file}-wal`, `${file}-shm`]) fs.rmSync(f, { force: true }); };

/** the source is a whole Mabda database this version can read; throws, with the reason, when it is not (an empty or another app's
 *  database would otherwise be migrated into an empty Mabda and replace everything) */
function mustBeMabda(db: SqlDatabase): void {
  const tables = db.tables();
  if (!tables.includes('schema_migrations') || !tables.includes('workspaces')) throw new Error('it is not a Mabda database');
  const v = currentVersion(db);
  if (v > LATEST_VERSION) throw new Error(`it is from a newer Mabda (schema ${v}, this one is ${LATEST_VERSION}); update Mabda first`);
}
/** a private copy of a SQLite file, checked and brought to the current schema */
function openChecked(copy: string): SqliteDatabase {
  const lite = SqliteDatabase.open(copy);
  try { whole(lite.raw); mustBeMabda(lite); migrate(lite); return lite; } catch (e) { lite.close(); throw e; }
}

/**
 * MABDA_RESTORE_FROM=<a backup file name or path>: before the database is opened, the named backup replaces it. Everything is
 * prepared and checked on a copy beside it, and the last step is one rename: a stop at any moment leaves either the old database
 * or the whole new one. The current database is first set aside (before-restore-…), also when it is damaged. Applied once: the
 * marker file remembers which backup was restored, so a forgotten setting does not roll the data back again on the next restart
 * (a stop between the rename and the marker repeats the same restore before anyone could write anything).
 */
export function restoreIfAsked(dbFile: string, env: NodeJS.ProcessEnv = process.env, now: Date = new Date()): Restored {
  const asked = (env.MABDA_RESTORE_FROM ?? '').trim();
  if (!asked || dbFile === ':memory:') return {};
  const dir = backupDirFor(dbFile, env);
  const src = path.isAbsolute(asked) ? asked : path.join(dir, asked);
  const marker = `${dbFile}.restored-from`;
  if (fs.existsSync(marker) && fs.readFileSync(marker, 'utf8').trim() === src) return {};
  if (!fs.existsSync(src)) return { error: `MABDA_RESTORE_FROM: ${src} was not found. Nothing was changed.` };
  const next = `${dbFile}.restoring`;
  let keptGone: KeptGone | undefined, blind = false;
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(path.dirname(dbFile), { recursive: true });
    privateCopy(src, next);
    const lite = openChecked(next);
    try {
      if (fs.existsSync(dbFile)) {
        const aside = path.join(dir, `before-restore-${stamp(now)}.sqlite`);
        let since: Since | undefined;
        try {
          // fold the write-ahead log into the file first, so the copy set aside is complete
          const cur = new Database(dbFile);
          try { cur.pragma('wal_checkpoint(TRUNCATE)'); since = readSince(asSql(cur)); } finally { cur.close(); }
        } catch { blind = true; } // a damaged database is why one restores: it is set aside as it is
        privateCopy(dbFile, aside);
        if (since) { const s = since; keptGone = lite.transaction(() => applySince(lite, s))(); }
      }
      lite.flushErased();
    } finally { lite.close(); }
    const fd = fs.openSync(next, 'r+'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  } catch (e) { removeFile(next); return refused(e); }
  for (const extra of ['-wal', '-shm']) fs.rmSync(dbFile + extra, { force: true });
  fs.renameSync(next, dbFile);
  fs.writeFileSync(marker, src);
  return { restored: src, ...(keptGone ? { keptGone } : {}), ...(blind ? { blind } : {}) };
}

/** a dump (.jsonl.gz) is loaded into the open database, whichever engine; a .sqlite file on SQLite is swapped before opening */
export const restoresIntoOpenDatabase = (env: NodeJS.ProcessEnv = process.env, onPostgres = false) => onPostgres || /\.jsonl\.gz$|^postgres(ql)?:\/\//i.test((env.MABDA_RESTORE_FROM ?? '').trim());

/**
 * The same setting, applied to the open database (Postgres always; SQLite for a dump): MABDA_RESTORE_FROM names a dump
 * (.jsonl.gz) from the backup folder, or — on Postgres — a SQLite file: the old database of a SQLite install, which is how an
 * existing install moves its data into Postgres. A Postgres dump loaded into SQLite is the way back. Before anything is replaced the current data is dumped aside (before-restore-…). Applied once:
 * the name of what was restored is kept in the database itself (kv, user `__system__`), so a forgotten setting does nothing
 * on the next start.
 */
export async function restoreIntoIfAsked(db: SqlDatabase, env: NodeJS.ProcessEnv = process.env, now: Date = new Date()): Promise<Restored> {
  const asked = (env.MABDA_RESTORE_FROM ?? '').trim();
  if (!asked) return {};
  const { checkDumpFile, copyDatabase, loadRows, readDumpFile } = await import('./db/sql/dump.ts');
  const { DEFAULT_DB_PATH } = await import('./db/database.ts');
  const dir = backupDirFor(DEFAULT_DB_PATH, env);
  // a Postgres address: the live data of that database, copied at this moment (the way back from Postgres loses nothing)
  const fromPostgres = /^postgres(ql)?:\/\//i.test(asked);
  const src = fromPostgres ? asked : path.isAbsolute(asked) ? asked : path.join(dir, asked);
  // what is remembered and printed: never a database address with its password
  const label = fromPostgres ? `Postgres ${new URL(asked).host}${new URL(asked).pathname}` : src;
  const mark = fromPostgres ? `postgres:${crypto.createHash('sha256').update(asked).digest('hex')}` : src;
  const MARK = "SELECT value FROM kv WHERE user_id = '__system__' AND key = 'restored_from'";
  if ((db.prepare(MARK).get() as { value: string } | undefined)?.value === mark) return {};
  if (fromPostgres && db.dialect === 'postgres') return { error: 'MABDA_RESTORE_FROM names a Postgres database while DATABASE_URL is set; to go back to SQLite, remove DATABASE_URL first. Nothing was changed.' };
  if (!fromPostgres && !fs.existsSync(src)) return { error: `MABDA_RESTORE_FROM: ${src} was not found. Nothing was changed.` };
  let rows: number, keptGone: KeptGone | undefined;
  // true together with the new data, or not at all: what people had ended since, and the name of what was restored
  let since: Since | undefined;
  const also = () => {
    keptGone = applySince(db, since!);
    db.prepare("INSERT OR REPLACE INTO kv (user_id, key, value) VALUES ('__system__', 'restored_from', ?)").run(mark);
  };
  /** only once the source is known to be good */
  const setAside = async () => {
    const aside = path.join(dir, `before-restore-${stamp(now)}${db.backupExt}`);
    await db.backupTo(`${aside}.part`);
    await readBack(`${aside}.part`, db.backupExt);
    fs.renameSync(`${aside}.part`, aside);
    since = readSince(db);
  };
  try {
    fs.mkdirSync(dir, { recursive: true });
    if (fromPostgres) {
      const { PostgresDatabase } = await import('./db/sql/postgres.ts');
      const pg = new PostgresDatabase(asked);
      try { mustBeMabda(pg); migrate(pg); await setAside(); rows = copyDatabase(pg, db, also).rows; } finally { pg.close(); }
    } else if (src.endsWith('.jsonl.gz')) {
      await checkDumpFile(src);
      await setAside();
      const d = readDumpFile(src);
      rows = loadRows(db, d.rows, d.header, also).rows;
    } else {
      // a SQLite file: read from a private copy brought to the current schema (the original stays as it was)
      const copy = path.join(dir, `.restore-${process.pid}.sqlite`);
      try {
        privateCopy(src, copy);
        const lite = openChecked(copy);
        try { await setAside(); rows = copyDatabase(lite, db, also).rows; } finally { lite.close(); }
      } finally { removeFile(copy); }
    }
  } catch (e) { return refused(e); }
  // the emptied tables still hold the old rows' bytes on Postgres; a fault here does not undo a finished restore
  try { db.flushErased(); } catch (e) { console.warn(`[backup] restored, but the old rows' space was not cleared: ${(e as Error).message}`); }
  return { restored: label, rows, keptGone };
}
