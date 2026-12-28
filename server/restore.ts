/**
 * MABDA_RESTORE_FROM=<a backup's file name, a path, or a Postgres address>: that copy replaces the whole database, once, at start-up
 * (docs/current/operations/backup-restore.md, decisions §۱۳۷).
 *
 * There is ONE way in, `restoreOnce`, and its order is the safety: check the source, set the current data aside, replace. What a
 * target replaces its data with is a `Checked` source, and only `Checked.open` makes one, so a target cannot be written that takes a
 * file nobody has read through. The name of what was restored is written INTO the new data before that data takes its place, never
 * beside it, so no stop can leave one without the other. What people ended for good since the copy ends again (erasedSince.ts).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { backupDirFor, readBack, whole } from './backup.ts';
import { DEFAULT_DB_PATH } from './db/database.ts';
import { LATEST_VERSION, currentVersion, migrate } from './db/migrations.ts';
import { checkDumpFile, copyDatabase, loadRows, readDumpFile } from './db/sql/dump.ts';
import { PostgresDatabase } from './db/sql/postgres.ts';
import { SqliteDatabase, asSql } from './db/sql/sqlite.ts';
import type { SqlDatabase } from './db/sql/types.ts';
import { applySince, readSince } from './erasedSince.ts';
import type { KeptGone, Since } from './erasedSince.ts';

export interface Restored { restored?: string; error?: string; rows?: number; /** what people had ended since the backup, ended again */ keptGone?: KeptGone; /** the current data could not be read, so that was not possible */ blind?: boolean }
/** the end of the restore's log line: numbers only */
export const restoreNote = (r: Restored): string => r.blind ? '; the database it replaced could not be read, so what people erased since that backup may be back'
  : r.keptGone && Object.values(r.keptGone).some(Boolean) ? `; ended since that backup, so ended again: ${r.keptGone.people} people's data, ${r.keptGone.spaces} spaces, ${r.keptGone.items} items, ${r.keptGone.others} other things, ${r.keptGone.signIns} sign-ins` : '';

const removeFile = (file: string) => { for (const f of [file, `${file}-wal`, `${file}-shm`]) fs.rmSync(f, { force: true }); };
/** a file (with its write-ahead log, if it has one) copied to a private place, where it can be opened without touching the original */
function privateCopy(src: string, to: string): void {
  removeFile(to);
  fs.copyFileSync(src, to);
  if (fs.existsSync(`${src}-wal`)) fs.copyFileSync(`${src}-wal`, `${to}-wal`);
}

const newer = (v: number) => `it is from a newer Mabda (schema ${v}, this one is ${LATEST_VERSION}); update Mabda first`;
/** throws unless this is a Mabda database this version can read (an empty or another app's database would otherwise be migrated into
 *  an empty Mabda and replace everything) */
function mustBeMabda(db: SqlDatabase): void {
  const tables = db.tables();
  if (!tables.includes('schema_migrations') || !tables.includes('workspaces')) throw new Error('it is not a Mabda database');
  const v = currentVersion(db);
  if (v > LATEST_VERSION) throw new Error(newer(v));
}

const isAddress = (asked: string) => /^postgres(ql)?:\/\//i.test(asked);
const isDump = (asked: string) => asked.endsWith('.jsonl.gz');

/** a source read through to its end and found whole, at the current schema. The original is never written to */
class Checked {
  private constructor(
    /** its rows in place of `db`'s, with what `also` writes, in one transaction */
    readonly into: (db: SqlDatabase, also: () => void) => { rows: number },
    readonly close: () => void,
    /** a source from a file: the private copy itself, open */
    readonly copy?: SqliteDatabase,
  ) {}
  /** `scratch`: where a file's private copy is made */
  static async open(src: string, scratch: string): Promise<Checked> {
    if (isAddress(src)) {
      const pg = new PostgresDatabase(src);
      try { mustBeMabda(pg); migrate(pg); return new Checked((db, also) => copyDatabase(pg, db, also), () => pg.close()); } catch (e) { pg.close(); throw e; }
    }
    if (isDump(src)) {
      await checkDumpFile(src);
      // into a database of its own schema version first, so an older copy goes through the same migrations as an older file
      const d = readDumpFile(src), v = d.header.schemaVersion;
      if (!(v <= LATEST_VERSION)) throw new Error(newer(v));
      removeFile(scratch);
      const made = SqliteDatabase.open(scratch);
      try { migrate(made, v); loadRows(made, d.rows, d.header); } catch (e) { removeFile(scratch); throw e; } finally { made.close(); }
    } else privateCopy(src, scratch);
    let lite: SqliteDatabase | undefined;
    const close = () => { lite?.close(); removeFile(scratch); };
    try { const db = lite = SqliteDatabase.open(scratch); whole(db.raw); mustBeMabda(db); migrate(db); return new Checked((to, also) => copyDatabase(db, to, also), close, db); } catch (e) { close(); throw e; }
  }
}

const readMark = (db: SqlDatabase) => (db.prepare("SELECT value FROM kv WHERE user_id = '__system__' AND key = 'restored_from'").get() as { value: string } | undefined)?.value;
const writeMark = (db: SqlDatabase, mark: string) => { db.prepare("INSERT OR REPLACE INTO kv (user_id, key, value) VALUES ('__system__', 'restored_from', ?)").run(mark); };

/** where the data lives. Each step is called by `restoreOnce` only, in this order */
interface Target {
  ext: string;
  /** beside the database: the last step may be a rename */
  scratch: string;
  restoredFrom(): string | undefined;
  /** the current data, whole, in `file`; and what people had ended by now (undefined: there is none, or it cannot be read) */
  setAside(file: string): Promise<{ since?: Since; blind?: boolean }>;
  /** the new data and everything `also` writes into it take the place of the old, or nothing changes */
  replace(source: Checked, also: (db: SqlDatabase) => void): { rows?: number };
}

async function restoreOnce(asked: string, dir: string, target: Target, now: Date): Promise<Restored> {
  const address = isAddress(asked);
  const src = address || path.isAbsolute(asked) ? asked : path.join(dir, asked);
  // what is remembered and printed: never a database address with its password
  const label = address ? `Postgres ${new URL(asked).host}${new URL(asked).pathname}` : src;
  const mark = address ? `postgres:${crypto.createHash('sha256').update(asked).digest('hex')}` : src;
  if (target.restoredFrom() === mark) return {}; // a forgotten setting does nothing on the next start
  if (!address && !fs.existsSync(src)) return { error: `MABDA_RESTORE_FROM: ${src} was not found. Nothing was changed.` };
  let source: Checked | undefined;
  try {
    fs.mkdirSync(dir, { recursive: true });
    source = await Checked.open(src, target.scratch);
    const { since, blind } = await target.setAside(path.join(dir, `before-restore-${now.toISOString().replace(/[:.]/g, '-')}${target.ext}`));
    let keptGone: KeptGone | undefined;
    const { rows } = target.replace(source, (db) => { if (since) keptGone = applySince(db, since); writeMark(db, mark); });
    return { restored: label, ...(rows === undefined ? {} : { rows }), ...(keptGone ? { keptGone } : {}), ...(blind ? { blind } : {}) };
  } catch (e) { return { error: `MABDA_RESTORE_FROM: ${(e as Error).message}. Nothing was changed.` }; } finally { source?.close(); }
}

/** a SQLite file that is not open yet: the checked copy takes its place with one rename. It works when the current file is damaged too,
 *  which is a reason to restore */
const fileTarget = (dbFile: string): Target => ({
  ext: '.sqlite', scratch: `${dbFile}.restoring`,
  restoredFrom() {
    try { const db = new Database(dbFile, { fileMustExist: true }); try { const m = readMark(asSql(db)); if (m) return m; } finally { db.close(); } } catch { /* none yet, or damaged */ }
    // where versions before §۱۳۷ kept it
    try { return fs.readFileSync(`${dbFile}.restored-from`, 'utf8').trim(); } catch { return undefined; }
  },
  async setAside(file) {
    if (!fs.existsSync(dbFile)) return {};
    let since: Since | undefined;
    try {
      // fold the write-ahead log into the file first, so the copy set aside is complete
      const cur = new Database(dbFile);
      try { cur.pragma('wal_checkpoint(TRUNCATE)'); since = readSince(asSql(cur)); } finally { cur.close(); }
    } catch { /* set aside as it is */ }
    privateCopy(dbFile, file);
    return since ? { since } : { blind: true };
  },
  replace(source, also) {
    const db = source.copy;
    if (!db) throw new Error('only a .sqlite file can take the place of a .sqlite file');
    db.transaction(() => also(db))();
    db.flushErased();
    db.close();
    const next = `${dbFile}.restoring`;
    const fd = fs.openSync(next, 'r+'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    for (const extra of ['-wal', '-shm']) fs.rmSync(dbFile + extra, { force: true });
    fs.renameSync(next, dbFile);
    return {};
  },
});

/** an open database, on either engine: one transaction empties it and loads the copy */
const openTarget = (db: SqlDatabase, dir: string): Target => ({
  ext: db.backupExt, scratch: path.join(dir, `.restore-${process.pid}.sqlite`),
  restoredFrom: () => readMark(db),
  async setAside(file) {
    await db.backupTo(`${file}.part`);
    await readBack(`${file}.part`, db.backupExt);
    fs.renameSync(`${file}.part`, file);
    return { since: readSince(db) };
  },
  replace(source, also) {
    const { rows } = source.into(db, () => also(db));
    // the emptied tables still hold the old rows' bytes on Postgres; a fault here does not undo a finished restore
    try { db.flushErased(); } catch (e) { console.warn(`[backup] restored, but the old rows' space was not cleared: ${(e as Error).message}`); }
    return { rows };
  },
});

/** a dump, or a Postgres address, is loaded into the open database, whichever engine; a .sqlite file on SQLite replaces the file
 *  before it is opened */
export const restoresIntoOpenDatabase = (env: NodeJS.ProcessEnv = process.env, onPostgres = false) => { const asked = (env.MABDA_RESTORE_FROM ?? '').trim(); return onPostgres || isDump(asked) || isAddress(asked); };

/** before the database file is opened */
export async function restoreIfAsked(dbFile: string, env: NodeJS.ProcessEnv = process.env, now: Date = new Date()): Promise<Restored> {
  const asked = (env.MABDA_RESTORE_FROM ?? '').trim();
  if (!asked || dbFile === ':memory:') return {};
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  return restoreOnce(asked, backupDirFor(dbFile, env), fileTarget(dbFile), now);
}

/** into the open database: a dump, an old SQLite install's file (the move to Postgres), or a Postgres address (the way back) */
export async function restoreIntoIfAsked(db: SqlDatabase, env: NodeJS.ProcessEnv = process.env, now: Date = new Date()): Promise<Restored> {
  const asked = (env.MABDA_RESTORE_FROM ?? '').trim();
  if (!asked) return {};
  if (isAddress(asked) && db.dialect === 'postgres') return { error: 'MABDA_RESTORE_FROM names a Postgres database while DATABASE_URL is set; to go back to SQLite, remove DATABASE_URL first. Nothing was changed.' };
  const dir = backupDirFor(DEFAULT_DB_PATH, env);
  return restoreOnce(asked, dir, openTarget(db, dir), now);
}
