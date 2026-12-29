import type { ContextChange } from '../types';
import type { SpaceChanged } from './spaceView';

/** what an act did to a space's change log, said by the server with every answer: the rows it added, or that older rows changed and the log is to be read again */
export type ChangedLog = ContextChange[] | 'reread';
export interface Changed { workspaceId: string; log: ChangedLog; /** every other list of the space, row by row (§۱۵۵) */ space?: SpaceChanged }

/** a page that reads `changed` says so, and is not sent the whole log beside it; one that does not (opened before §۱۴۰) still is */
export const CHANGED_HEADER = 'x-mabda-changed';
/** its value from a page that also puts in the rows of the other lists (§۱۵۵) */
export const READS_ROWS = '2';

/** when a reading of the log was asked for: `LogView.asking` gives it, `LogView.read` takes it back */
export interface Asked { workspaceId: string; at: number }

const oldestFirst = (rows: ContextChange[]) => rows.map((c, i) => [c, i] as const).sort(([a, i], [b, j]) => (a.at < b.at ? -1 : a.at > b.at ? 1 : i - j)).map(([c]) => c);

/** the log with the new rows in it, each once. The same array when nothing is new, so nothing is computed again for it */
export function withRows(log: ContextChange[], rows: ContextChange[]): ContextChange[] {
  const have = new Set(log.map((c) => c.id));
  const fresh = rows.filter((c) => !have.has(c.id));
  return fresh.length ? oldestFirst([...log, ...fresh]) : log;
}

/**
 * The page's one copy of the space's change log (docs/decisions §۱۴۰). Goal: whatever order answers come in, the page never goes back to
 * an older log. Rows are only added, so they can come in any order; a whole reading is as old as the moment it was ASKED for: one asked
 * before a newer one that is already here is dropped, and rows that came after it was asked are put back into it.
 */
export class LogView {
  private clock = 0;
  private workspaceId = '';
  private log: ContextChange[] = [];
  private readAt = 0;
  private late: Array<{ at: number; rows: ContextChange[] }> = [];

  get now(): ContextChange[] { return this.log; }
  asking(workspaceId: string): Asked { return { workspaceId, at: ++this.clock }; }
  /** a whole reading came. Returns the log to show */
  read(asked: Asked, rows: ContextChange[]): ContextChange[] {
    if (asked.workspaceId !== this.workspaceId) { this.workspaceId = asked.workspaceId; this.readAt = 0; this.late = this.late.filter((l) => l.rows[0].workspaceId === asked.workspaceId); }
    if (asked.at < this.readAt) return this.log;
    this.readAt = asked.at;
    this.late = this.late.filter((l) => l.at > asked.at);
    this.log = this.late.reduce((log, l) => withRows(log, l.rows), rows);
    return this.log;
  }
  /** an act's rows came. A space that is not here yet keeps them for its reading, which may have been asked for before the act */
  add(workspaceId: string, rows: ContextChange[]): void {
    if (!rows.length) return;
    this.late.push({ at: ++this.clock, rows });
    if (workspaceId === this.workspaceId) this.log = withRows(this.log, rows);
  }
}
