/** The SQLite adapter: one file on a disk (or `:memory:`), via better-sqlite3. */
import Database from 'better-sqlite3';
import { EraseRetry } from './eraseRetry.ts';
import type { Column, SqlDatabase, SqlLike, SqlStatement, Transaction } from './types.ts';

export class SqliteDatabase implements SqlDatabase {
  readonly dialect = 'sqlite' as const;
  constructor(readonly raw: Database.Database) {}

  static open(file: string): SqliteDatabase {
    const db = new Database(file);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    // an erased row is overwritten with zeros (not just unlinked): «حذف دائمی» must not leave the words in the file
    db.pragma('secure_delete = ON');
    return new SqliteDatabase(db);
  }

  prepare(sql: string): SqlStatement { return this.raw.prepare(sql) as unknown as SqlStatement; }
  exec(sql: string) { this.raw.exec(sql); }
  transaction<F extends (...params: any[]) => unknown>(fn: F): Transaction<F> {
    const run = this.raw.transaction(fn) as unknown as F;
    return ((...args: Parameters<F>) => {
      const outer = !this.raw.inTransaction;
      if (outer) this.flushWanted = false;
      const out = run(...args) as ReturnType<F>;
      if (outer && this.flushWanted) this.flushErased();
      return out;
    }) as unknown as Transaction<F>;
  }
  close() { this.retry.done(); this.raw.close(); }

  tables(): string[] {
    return (this.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>).map((t) => t.name);
  }
  columns(table: string): Column[] {
    return (this.raw.prepare(`PRAGMA table_info(${JSON.stringify(table)})`).all() as Array<{ name: string; pk: number; type: string; notnull: number; dflt_value: string | null }>)
      .map((c) => ({ name: c.name, pk: c.pk, type: c.type, notnull: !!c.notnull, dflt: c.dflt_value }));
  }
  onEraseDelayed?: (err: unknown) => void;
  private flushWanted = false;
  private readonly retry = new EraseRetry(() => this.flushErased());
  /** fold the write-ahead log into the file, so the zeroed pages are what is on disk (an in-memory database has no log) */
  flushErased() {
    if (this.raw.inTransaction) { this.flushWanted = true; return; } // the log cannot be folded while its own write is open
    this.flushWanted = false;
    if (!this.raw.open || this.raw.memory) return;
    try {
      // `busy`: someone else is reading the old pages (a backup being copied); nothing was thrown, and nothing was folded
      const [r] = this.raw.pragma('wal_checkpoint(TRUNCATE)') as Array<{ busy: number }>;
      if (r?.busy) throw new Error('the write-ahead log is in use; the erased pages are still in it');
      this.retry.done();
    } catch (e) { this.onEraseDelayed?.(e); this.retry.later(); }
  }

  /** a read transaction: SQLite (WAL) keeps the view it began with */
  readSnapshot<T>(fn: () => T): T { return this.raw.transaction(fn).deferred(); }

  parents(table: string): string[] {
    return [...new Set((this.raw.prepare(`PRAGMA foreign_key_list(${JSON.stringify(table)})`).all() as Array<{ table: string }>).map((f) => f.table))];
  }

  readonly backupExt = '.sqlite';
  /** SQLite's online backup: a consistent copy while it is being written */
  async backupTo(file: string): Promise<void> { await this.raw.backup(file); }
}

/** a raw better-sqlite3 handle (tests, old call sites) becomes the adapter; an adapter is returned as it is */
export function asSql(db: SqlLike | SqlDatabase): SqlDatabase {
  if ((db as SqlDatabase).dialect) return db as SqlDatabase;
  return new SqliteDatabase(db as unknown as Database.Database);
}
