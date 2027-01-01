/**
 * A portable copy of the whole database: every table's rows, engine-neutral.
 *
 * Goal: one way to move data that works between any two adapters — SQLite → Postgres (the move), Postgres → a file (daily
 * backups and the owner's download), a file → Postgres (restore). Check: `dump.test.ts` round-trips every table (Persian text,
 * numbers, nulls, binary vectors) and moves a SQLite file into Postgres.
 *
 * Format: gzip of JSON lines. Line 1 = header {format, schemaVersion, counts}; then one line per row {t: table, r: row}. Binary
 * values are {"$b64": …}. Rows are written in the order they were written to the table (rowid), so «same moment» ties keep their order.
 * `counts` = how many rows each table had, counted in the same snapshot: a copy with fewer (or more) is not the whole database and
 * never replaces one. A dump from before the counts is still accepted: gzip's own checksum shows a file that was cut short.
 */
import fs from 'node:fs';
import readline from 'node:readline';
import zlib from 'node:zlib';
import { currentVersion } from '../migrations.ts';
import type { SqlDatabase } from './types.ts';
import { ASSUMPTIONS_MOVED_AT, moveAssumptionsToThinking } from '../assumptionMove.ts';
import { EFFECT_FOLLOWS_AT, moveDeadEffects } from '../deadEffect.ts';

export interface DumpHeader { format: string; schemaVersion: number; engine?: string; counts?: Record<string, number> }

export const DUMP_FORMAT = 'mabda-db-dump';
const KEEP_OUT = new Set(['schema_migrations']);

const enc = (v: unknown) => (Buffer.isBuffer(v) ? { $b64: v.toString('base64') } : v);
const dec = (v: unknown) => (v && typeof v === 'object' && '$b64' in (v as object) ? Buffer.from((v as { $b64: string }).$b64, 'base64') : v);

/** tables a row of `table` points to must be filled first (and emptied last) */
function loadOrder(db: SqlDatabase, tables: string[]): string[] {
  const out: string[] = [], seen = new Set<string>();
  const visit = (t: string) => { if (seen.has(t)) return; seen.add(t); for (const p of db.parents(t)) if (tables.includes(p) && p !== t) visit(p); out.push(t); };
  for (const t of tables) visit(t);
  return out;
}

export function dataTables(db: SqlDatabase): string[] {
  return loadOrder(db, db.tables().filter((t) => !KEEP_OUT.has(t)));
}

export function* dumpLines(db: SqlDatabase): Generator<string> {
  const tables = dataTables(db);
  const counts = Object.fromEntries(tables.map((t) => [t, Number((db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get() as { n: number }).n)]));
  yield JSON.stringify({ format: DUMP_FORMAT, schemaVersion: currentVersion(db), engine: db.dialect, counts } satisfies DumpHeader);
  for (const t of tables) {
    for (const r of db.prepare(`SELECT * FROM "${t}" ORDER BY rowid`).all() as Array<Record<string, unknown>>) {
      const row: Record<string, unknown> = {};
      for (const k in r) row[k] = enc(r[k]);
      yield JSON.stringify({ t, r: row });
    }
  }
}

/**
 * One consistent copy: every table is read inside one snapshot, synchronously (nothing else runs on the shared connection
 * meanwhile), into a plain file; only then is it compressed, in the background. So a write that lands during a backup is either
 * wholly in it or wholly not — never a version without its object, or a link without one end.
 */
export async function writeDump(db: SqlDatabase, file: string): Promise<void> {
  const plain = `${file}.jsonl`;
  const fd = fs.openSync(plain, 'w');
  try { db.readSnapshot(() => { for (const line of dumpLines(db)) fs.writeSync(fd, `${line}\n`); }); } finally { fs.closeSync(fd); }
  try {
    await new Promise<void>((resolve, reject) => {
      const out = fs.createWriteStream(file);
      out.on('finish', resolve); out.on('error', reject);
      fs.createReadStream(plain).on('error', reject).pipe(zlib.createGzip()).on('error', reject).pipe(out);
    });
  } finally { fs.rmSync(plain, { force: true }); }
}

/** the rows found against the rows the copy says it has; what differs, in one sentence, or nothing */
function notWhole(header: DumpHeader, found: ReadonlyMap<string, number>): string | undefined {
  if (!header.counts) return found.size ? undefined : 'the copy has no rows';
  for (const t of new Set([...Object.keys(header.counts), ...found.keys()])) {
    const want = header.counts[t] ?? 0, have = found.get(t) ?? 0;
    if (want !== have) return `the copy is not whole: ${t} has ${have} of ${want} rows`;
  }
  return undefined;
}

/** reads a dump from end to end (one line at a time, never whole in memory) and throws unless every row it promises is in it */
export async function checkDumpFile(file: string): Promise<{ rows: number }> {
  const source = fs.createReadStream(file), plain = zlib.createGunzip();
  source.on('error', (e) => plain.destroy(e));
  let header: DumpHeader | undefined, rows = 0;
  const found = new Map<string, number>();
  for await (const line of readline.createInterface({ input: source.pipe(plain), crlfDelay: Infinity })) {
    if (!line) continue;
    if (!header) { header = JSON.parse(line) as DumpHeader; if (header.format !== DUMP_FORMAT) throw new Error('not a Mabda database dump'); continue; }
    const { t } = JSON.parse(line) as { t: string };
    found.set(t, (found.get(t) ?? 0) + 1); rows++;
  }
  if (!header) throw new Error('not a Mabda database dump');
  const bad = notWhole(header, found);
  if (bad) throw new Error(bad);
  return { rows };
}

export function readDumpFile(file: string): { header: DumpHeader; rows: Array<{ t: string; r: Record<string, unknown> }> } {
  const lines = zlib.gunzipSync(fs.readFileSync(file)).toString('utf8').split('\n').filter(Boolean);
  const header = JSON.parse(lines[0] ?? '{}') as DumpHeader;
  if (header.format !== DUMP_FORMAT) throw new Error('not a Mabda database dump');
  return { header, rows: lines.slice(1).map((l) => JSON.parse(l)) };
}

/**
 * Replaces everything in `db` with `rows` (one transaction: all or nothing). The target's schema must be at least as new as the
 * source's; columns the source did not have keep their defaults. With the source's `header`, a copy that lacks rows is refused.
 * `also` is part of the same transaction: what must be true together with the new data (server/restore.ts).
 */
export function loadRows(db: SqlDatabase, rows: Iterable<{ t: string; r: Record<string, unknown> }>, source: number | DumpHeader, also?: () => void): { rows: number } {
  const header: DumpHeader | undefined = typeof source === 'number' ? undefined : source;
  const sourceVersion = typeof source === 'number' ? source : source.schemaVersion;
  if (sourceVersion > currentVersion(db)) throw new Error(`the copy is from a newer schema (${sourceVersion}) than this database (${currentVersion(db)}); update Mabda first`);
  const tables = dataTables(db);
  const known = new Map(tables.map((t) => [t, new Set(db.columns(t).map((c) => c.name))]));
  const stmts = new Map<string, ReturnType<SqlDatabase['prepare']>>();
  let n = 0;
  const found = new Map<string, number>();
  db.transaction(() => {
    for (const t of [...tables].reverse()) db.prepare(`DELETE FROM "${t}"`).run();
    for (const { t, r } of rows) {
      const cols = known.get(t);
      if (!cols) throw new Error(`the copy has a table this database does not know: ${t}`);
      const names = Object.keys(r).filter((c) => cols.has(c));
      const key = `${t}|${names.join(',')}`;
      let st = stmts.get(key);
      if (!st) { st = db.prepare(`INSERT INTO "${t}" (${names.map((c) => `"${c}"`).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`); stmts.set(key, st); }
      st.run(...names.map((c) => dec(r[c])));
      n++; found.set(t, (found.get(t) ?? 0) + 1);
    }
    const bad = header && notWhole(header, found);
    if (bad) throw new Error(bad); // everything above is undone
    // a copy from before assumptions moved to «فکر» (migration 34) brings them as Facts: move them the same way
    if (sourceVersion < ASSUMPTIONS_MOVED_AT && known.has('thoughts') && known.get('thoughts')!.has('working_since')) moveAssumptionsToThinking(db);
    if (sourceVersion < EFFECT_FOLLOWS_AT && known.get('context_objects')?.has('effect_nodes')) moveDeadEffects(db);
    also?.();
  })();
  return { rows: n };
}

/** every row of `from` into `to` (which is emptied first) */
export function copyDatabase(from: SqlDatabase, to: SqlDatabase, also?: () => void): { rows: number } {
  (from as SqlDatabase & { ensureRowids?: () => void }).ensureRowids?.();
  return from.readSnapshot(() => {
    const lines = dumpLines(from);
    const header = JSON.parse(lines.next().value as string) as DumpHeader;
    const rows = (function* () { for (const l of lines) yield JSON.parse(l) as { t: string; r: Record<string, unknown> }; })();
    return loadRows(to, rows, header, also);
  });
}
