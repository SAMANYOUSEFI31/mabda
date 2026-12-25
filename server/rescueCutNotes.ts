/**
 * The earlier text of a note the canvas editor cut, taken from the daily backups before they expire (decisions §۹۶).
 *
 * Goal: a person's words are not lost with the last backup that has them, and the 14-day promise to someone who erases a space
 * stands: no backup is kept longer. Only for a note that still exists; its text today is never touched; the earlier text is stored
 * beside it (`note_earlier_texts`), belongs to the same person, and goes with the note, the space or the account.
 *
 * Nothing is guessed. A backup's text of the same note is its earlier text only when one of these holds:
 *   whole — today's text IS that text's card extract: 400 characters and «…»;
 *   edge  — she typed on after the cut: the last 40 characters before the cut and its «…» still stand in the note, at the very place
 *           where the backup's text goes on;
 *   lines — short enough not to be cut: the same words, its lines run into one. (She may have joined them herself: the words are equal
 *           either way, so what is claimed is only «this is how it was on that day».)
 * Words of an item erased for good since then never come back this way; if such an item is in no backup its words are unknown, so
 * nothing is taken for that space.
 *
 * Backups are only read. A second run changes nothing. The log has numbers only. After RESCUE_UNTIL every backup is from after the
 * fix, so it does nothing; the next release then removes this file and server/cutNotes.ts.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import Database from 'better-sqlite3';
import { tehranDay } from '../src/core/tehranDate.ts';
import { containsAny, needlesOf } from '../src/core/removal.ts';
import { listBackups } from './backup.ts';
import { CUT_AT, cardExtractThen, oneLineThen } from './cutNotes.ts';
import { DUMP_FORMAT } from './db/sql/dump.ts';
import { asSql } from './db/sql/sqlite.ts';
import type { SqlLike } from './db/sql/types.ts';

export const RESCUE_UNTIL = '2027-01-15';
const EDGE = 40;
export type CutProof = 'whole' | 'edge' | 'lines';

/** how `was` (a backup's text of the note) is shown to be the text the editor cut into `now`; undefined = not shown, so nothing is claimed */
export function cutProof(was: string, now: string): CutProof | undefined {
  if (was === now) return undefined;
  const one = oneLineThen(was);
  if (one.length > CUT_AT) {
    if (now === cardExtractThen(was)) return 'whole';
    const edge = `${one.slice(CUT_AT - EDGE, CUT_AT)}…`;
    return now.includes(edge) && !was.includes(edge) ? 'edge' : undefined;
  }
  return now === one && !/[\r\n]/.test(now) && was.split(/\r?\n/).filter((l) => l.trim()).length > 1 ? 'lines' : undefined;
}

type Row = Record<string, unknown>;
const WANTED = ['notes', 'context_objects', 'context_object_versions'] as const;

/** the rows of the three tables, one at a time: a dump holds everyone's data, so it is never read whole into memory */
async function* backupRows(file: string): AsyncGenerator<{ t: string; r: Row }> {
  if (file.endsWith('.sqlite')) {
    // opened from memory: SQLite would otherwise write -wal and -shm files beside the backup (bytes 18–19: «in WAL mode» → «not»)
    const bytes = fs.readFileSync(file); bytes[18] = 1; bytes[19] = 1;
    const db = new Database(bytes, { readonly: true });
    try { for (const t of WANTED) for (const r of db.prepare(`SELECT * FROM ${t}`).iterate() as Iterable<Row>) yield { t, r }; } finally { db.close(); }
    return;
  }
  const source = fs.createReadStream(file), plain = zlib.createGunzip();
  source.on('error', (e) => plain.destroy(e));
  let first = true;
  for await (const line of readline.createInterface({ input: source.pipe(plain), crlfDelay: Infinity })) {
    if (first) { first = false; if (JSON.parse(line).format !== DUMP_FORMAT) throw new Error('not a Mabda database dump'); continue; }
    if (WANTED.some((t) => line.startsWith(`{"t":"${t}",`))) yield JSON.parse(line) as { t: string; r: Row };
  }
}

export interface RescueCounts { backups: number; unreadable: number; notes: number; whole: number; edge: number; lines: number; erased: number }

export async function rescueCutNotes(handle: SqlLike, dir: string, now: Date = new Date()): Promise<RescueCounts> {
  const db = asSql(handle);
  const out: RescueCounts = { backups: 0, unreadable: 0, notes: 0, whole: 0, edge: 0, lines: 0, erased: 0 };
  if (now.toISOString().slice(0, 10) >= RESCUE_UNTIL) return out;
  const key = (r: Row, id: unknown) => JSON.stringify([r.user_id, r.workspace_id, id]);
  const done = new Set((db.prepare('SELECT note_id, user_id, workspace_id FROM note_earlier_texts').all() as Row[]).map((r) => key(r, r.note_id)));
  const live = new Map((db.prepare('SELECT n.id, n.user_id, n.workspace_id, n.content FROM notes n JOIN workspaces w ON w.id = n.workspace_id AND w.user_id = n.user_id').all() as Row[])
    .filter((r) => !done.has(key(r, r.id))).map((r) => [key(r, r.id), String(r.content)]));
  out.notes = live.size;
  const backups = listBackups(dir);
  const oldest = backups.at(-1)?.day ?? '';
  // erased since the oldest backup (an earlier one is in none of them, and what she let stay in the note then was her choice)
  const purged = new Map((db.prepare("SELECT object_id, user_id, workspace_id, at FROM context_changes WHERE kind = 'purged'").all() as Row[])
    .filter((r) => tehranDay(new Date(String(r.at))) >= oldest).map((r) => [key(r, r.object_id), key(r, '')]));

  /** the newest backup that shows it wins; the words of erased items are collected from every backup before anything is stored */
  const found = new Map<string, { content: string; day: string; proof: CutProof }>();
  const erasedWords = new Map<string, string[]>();
  const seen = new Set<string>();
  for (const b of backups) {
    try {
      const here: Array<[string, string, CutProof]> = [];
      for await (const { t, r } of backupRows(b.file)) {
        if (t === 'notes') {
          const k = key(r, r.id), current = live.get(k);
          const proof = current === undefined || found.has(k) ? undefined : cutProof(String(r.content), current);
          if (proof) here.push([k, String(r.content), proof]);
        } else {
          const item = key(r, t === 'context_objects' ? r.id : r.object_id), space = purged.get(item);
          if (!space) continue;
          seen.add(item);
          erasedWords.set(space, [...(erasedWords.get(space) ?? []), ...needlesOf({ title: String(r.title ?? ''), content: String(r.content ?? '') })]);
        }
      }
      for (const [k, content, proof] of here) found.set(k, { content, day: b.day, proof });
      out.backups++;
    } catch { out.unreadable++; } // one damaged copy does not hide the others
  }
  const unknown = new Set([...purged].filter(([item]) => !seen.has(item)).map(([, space]) => space));
  for (const [k, f] of found) {
    const [user, space, id] = JSON.parse(k) as [string, string, string];
    const inSpace = JSON.stringify([user, space, '']);
    if (unknown.has(inSpace) || containsAny(f.content, erasedWords.get(inSpace) ?? [])) { out.erased++; continue; }
    db.transaction(() => {
      // the backups took a while to read: only if the note is still there and still says what was compared
      const cur = db.prepare('SELECT content FROM notes WHERE id = ? AND workspace_id = ? AND user_id = ?').get(id, space, user) as { content: string } | undefined;
      if (cur?.content !== live.get(k)) return;
      db.prepare('INSERT OR IGNORE INTO note_earlier_texts (note_id, user_id, workspace_id, content, backup_day, proof, created_at) VALUES (?,?,?,?,?,?,?)').run(id, user, space, f.content, f.day, f.proof, now.toISOString());
      out[f.proof]++;
    })();
  }
  return out;
}

/** at start-up, before today's backup drops the oldest one; a fault here never stops the server or the backups */
export async function rescueAtStart(db: SqlLike, dir: string): Promise<void> {
  try {
    if (!listBackups(path.resolve(dir)).length) return;
    const c = await rescueCutNotes(db, dir);
    if (c.backups || c.unreadable) console.log(`[rescue] ${c.notes} notes compared with ${c.backups} backups (${c.unreadable} unreadable): ${c.whole} whole, ${c.edge} edge, ${c.lines} lines stored; ${c.erased} left out (erased words)`);
  } catch (e) { console.error(`[rescue] failed: ${(e as Error).name}`); }
}
