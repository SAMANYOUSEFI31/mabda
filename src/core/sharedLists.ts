import type { ContextObject, Note } from '../types';
import type { WorkspaceState } from '../types/state';

/** the lists of a space that an answer brings whole, as they are after the act */
const LISTS = ['objects', 'relationships', 'notes', 'thoughts', 'deliverables', 'stale', 'canvas', 'metrics', 'measurements', 'pairJudgments'] as const;
export type SharedLists = Partial<Pick<WorkspaceState, (typeof LISTS)[number]>>;

const put = <T extends { id: string }>(rows: T[], row: T): T[] => (rows.some((x) => x.id === row.id) ? rows.map((x) => (x.id === row.id ? row : x)) : [row, ...rows]);

/**
 * What several acts under one press did, put into the page at once (docs/decisions §۱۵۴): the lists that came whole take the place of the
 * old ones, and each row an act made or changed goes in by its id, the last one made on top, as when each is added alone.
 */
export function withTogether<D extends Omit<WorkspaceState, 'changes'>>(d: D, r: SharedLists & { acts: Array<{ object?: ContextObject; note?: Note }> }): D {
  const next = { ...d };
  for (const k of LISTS) if (r[k] !== undefined) Object.assign(next, { [k]: r[k] });
  for (const { object, note } of r.acts) {
    if (object) next.objects = put(next.objects, object);
    if (note) next.notes = put(next.notes, note);
  }
  return next;
}
