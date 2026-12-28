/** For tests only: a database that fails on purpose at a chosen statement, and a picture of everything in it (docs/decisions §۱۳۵). */
import type { SqlDatabase, SqlStatement } from './sql/types.ts';

/** the server's own records of what happened (one row per request, one per fault): written beside the act on purpose, never part of it */
const RECORDS = /\b(activity_events|client_errors)\b/;
export const WRITE = /^\s*(INSERT|UPDATE|DELETE)/i;

/** `cut(k)`: the k-th statement fails, counted from the act's first write (that write is 1), reads and writes alike */
export function faulty(db: SqlDatabase) {
  let at = 0, seen = 0, fired: string | undefined;
  const prepare = db.prepare.bind(db);
  const step = (sql: string) => {
    if (!at || fired || RECORDS.test(sql) || (!seen && !WRITE.test(sql))) return;
    seen += 1;
    if (seen === at) { fired = sql.trim().slice(0, 60); throw new Error('cut on purpose'); }
  };
  db.prepare = (sql: string): SqlStatement => {
    const st = prepare(sql);
    return { get: (...p) => { step(sql); return st.get(...p); }, all: (...p) => { step(sql); return st.all(...p); }, run: (...p) => { step(sql); return st.run(...p); } };
  };
  return { cut(k: number) { at = k; seen = 0; fired = undefined; }, off() { at = 0; return fired; } };
}

/** every row of every table, but the server's own records */
export const dump = (db: SqlDatabase) => Object.fromEntries(db.tables().filter((t) => !RECORDS.test(t)).map((t) => [t, db.prepare(`SELECT * FROM ${t}`).all().map((r) => JSON.stringify(r)).sort()]));
