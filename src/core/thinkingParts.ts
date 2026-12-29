/**
 * What of «فکر» is on the page (decisions §۱۷۴). Thoughts and notes are two things (§۱۱۵) on one page where there is room for both, and
 * two views, one at a time, where there is not. Everything that opens a view, or asks what is in sight, asks this rule: a link says
 * which part it is about, and the page's room decides how much is beside it. Pure.
 */
export type ThinkingView = 'list' | 'notes' | 'canvas';
export interface ThinkingParts { thoughts: boolean; notes: boolean }

/** side by side only with room, and only when there are both to put beside each other: an empty column says nothing the views do not */
export const besideEachOther = (o: { room: boolean; thoughts: number; notes: number; files: number }): boolean => o.room && o.thoughts > 0 && o.notes + o.files > 0;

/** the parts in sight. The canvas holds thoughts, so a thought just written is in sight there too */
export function partsInView(view: ThinkingView, beside: boolean): ThinkingParts {
  if (view === 'canvas') return { thoughts: true, notes: false };
  return beside ? { thoughts: true, notes: true } : { thoughts: view === 'list', notes: view === 'notes' };
}

/** how many rows of notes stand beside the thoughts before «نمایش N مورد دیگر»: about two screens. One page scrolls, not each column, so a long
 *  archive of notes must not make the page many times longer than the thoughts in it */
export const NOTES_BESIDE = 12;

/** the newest written first; what has no day yet is still on its way, so it was written last */
export const newestWritten = <T extends { createdAt?: string }>(items: T[]): T[] => {
  const day = (x: T) => x.createdAt ?? '\uffff';
  return [...items].sort((a, b) => (day(a) < day(b) ? 1 : day(a) > day(b) ? -1 : 0));
};
