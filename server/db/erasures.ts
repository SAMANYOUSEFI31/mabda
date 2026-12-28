/**
 * What a person deleted, so that bringing back an older backup does not bring it back too (server/erasedSince.ts, decisions §۱۳۷).
 *
 * The delete itself writes this, in its own transaction, so no route can forget it. It says which row went and when: ids and a time,
 * never a name or a word. It lives in `kv`, belongs to the person (so «حذف همهٔ داده‌ها» takes it too), and is dropped once every
 * backup the server keeps is younger than it (`dropOldErasures`).
 */
import type { SqlLike } from './sql/types.ts';

/** where each kind lives; `versions` is «پاک کردن نسخه‌ها» of one note or output (its id is `<owner kind>:<id>`), not a row of its own */
export const ERASED_TABLE = {
  space: 'workspaces', item: 'context_objects', note: 'notes', output: 'deliverables', thought: 'thoughts', session: 'chat_sessions',
  file: 'files', template: 'templates', pack: 'saved_packs', measurement: 'measurements', versions: 'text_versions',
} as const;
export type ErasedKind = keyof typeof ERASED_TABLE;
/** `copies`: the other places she ticked when an item was deleted for good, by id */
export interface Erased { kind: ErasedKind; id: string; workspaceId: string; copies?: Record<string, string[] | undefined> }
const PREFIX = 'erased:';

export function recordErased(db: SqlLike, userId: string, e: Erased, now: Date = new Date()): void {
  db.prepare('INSERT OR REPLACE INTO kv (user_id, key, value) VALUES (?, ?, ?)').run(userId, `${PREFIX}${e.kind}:${e.workspaceId}:${e.id}`, `${now.toISOString()} ${JSON.stringify(e)}`);
}

export interface ErasedRow { user_id: string; key: string; value: string }
export const parseErased = (r: ErasedRow): Erased & { at: string } => { const i = r.value.indexOf(' '); return { ...(JSON.parse(r.value.slice(i + 1)) as Erased), at: r.value.slice(0, i) }; };
/** everyone's, for a restore only */
export const ALL_ERASED = `SELECT user_id, key, value FROM kv WHERE key LIKE '${PREFIX}%' ORDER BY value`;
/** `days`: how long the server keeps a backup; one more, because a day here is a day of the calendar */
export function dropOldErasures(db: SqlLike, days: number, now: Date): void {
  db.prepare(`DELETE FROM kv WHERE key LIKE '${PREFIX}%' AND value < ?`).run(new Date(now.getTime() - (days + 1) * 86_400_000).toISOString());
}
