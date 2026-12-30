/**
 * Why an act that says its own outcome was not stored (docs/decisions §۱۷۱): told to the box that shows it instead of a message over the
 * page. `unknown`: no answer came, so it is never said as «ثبت نشد» (§۱۳۵). `stored`: it was, the first time, and only that answer was lost.
 */
export interface NotStored {
  outcome: 'refused' | 'unknown' | 'stored';
  why: string;
  /** it is what was sent that cannot be taken (too long, its section is gone): the very same act would be refused every time */
  never?: boolean;
  /** the item was changed elsewhere meanwhile: she sees the new text now, and the same act on the old one would be refused again */
  newer?: boolean;
  /** it is not about this one: no connection, signed out, too fast, or the server's own trouble. Another act sent now would meet the same */
  way?: boolean;
}
const OF_WHAT_WAS_SENT = new Set([400, 404, 413, 422]);
export const refusedForGood = (status: number): boolean => OF_WHAT_WAS_SENT.has(status);
export const troubleOnTheWay = (status: number): boolean => status === 0 || status === 401 || status === 429 || status >= 500;
export type TellHere = (n: NotStored) => void;
/** the caller says itself that it was stored (`true`), and, given a `TellHere`, also that it was not */
export type Quiet = boolean | TellHere;
export const tellOf = (quiet?: Quiet): TellHere | undefined => (typeof quiet === 'function' ? quiet : undefined);
