/**
 * Which acts are already done, kept in the database (docs/decisions §۱۳۵).
 *
 * The key of an act is stored in the same transaction as the act itself: either both are there or neither is. So the same act sent
 * again cannot happen twice, whatever came between the two: a restart, another server process, an answer or a commit that was lost.
 * Only the key is kept, never the answer: the answer is the person's own words, and it stays in memory (server/db/onceOnly.ts).
 */
import type { SqlDatabase } from './sql/types.ts';
import { nowIso } from './clock.ts';
import { ACT_DONE_CODE } from '../../src/core/requestOutcome.ts';

/** one act, named by the page that asked for it */
export interface Act { person: string; key: string }

/** far longer than a page keeps a question open (`ACT_LIFE_MS`), and short enough that the table stays small */
export const DONE_LIFE_MS = 24 * 60 * 60_000;

export class ActDone extends Error {
  readonly code = ACT_DONE_CODE;
  constructor() { super('این کار همان بار اول ذخیره شده بود و دوباره انجام نشد. نسخهٔ ذخیره‌شده را در همین فضا می‌بینی.'); }
}

/** refuses an act that is already stored */
export function refuseDone(db: SqlDatabase, act: Act) {
  if (db.prepare('SELECT 1 AS done FROM done_acts WHERE user_id = ? AND act_key = ?').get(act.person, act.key)) throw new ActDone();
}

/** inside the act's own transaction, after its last write */
export function rememberDone(db: SqlDatabase, act: Act) {
  const at = nowIso();
  db.prepare('DELETE FROM done_acts WHERE at < ?').run(new Date(Date.parse(at) - DONE_LIFE_MS).toISOString());
  db.prepare('INSERT INTO done_acts (user_id, act_key, at) VALUES (?, ?, ?)').run(act.person, act.key, at);
}
