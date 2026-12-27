/**
 * The history of ONE thought as a path, newest first and quiet (decisions §۱۲۰): several edits of the text in a row are one row that says
 * what they did together and opens to each; every other event is its own row. Only a text can be brought back, never an event. Pure.
 */
import type { ThoughtHistoryEntry } from '../types';

export type ThoughtStep =
  | { type: 'event'; key: string; entry: ThoughtHistoryEntry }
  | { type: 'edits'; key: string; from: string; to: string; since: string; at: string; /** newest first */ entries: ThoughtHistoryEntry[] };

export function thoughtPath(entries: ThoughtHistoryEntry[]): ThoughtStep[] {
  const out: ThoughtStep[] = [];
  let run: ThoughtHistoryEntry[] = [];
  const close = () => {
    if (run.length > 1) out.push({ type: 'edits', key: `r${out.length}`, from: run[0].details.beforeText ?? '', to: run[run.length - 1].details.afterText ?? '', since: run[0].at, at: run[run.length - 1].at, entries: [...run].reverse() });
    else if (run.length) out.push({ type: 'event', key: `e${out.length}`, entry: run[0] });
    run = [];
  };
  for (const e of entries) {
    if (e.kind === 'revision') { run.push(e); continue; }
    close();
    out.push({ type: 'event', key: `e${out.length}`, entry: e });
  }
  close();
  return out.reverse();
}

/** the text an edit replaced, when it is worth a way back: not the one the thought says today */
export const bringable = (e: ThoughtHistoryEntry, today: string): string | undefined =>
  e.kind === 'revision' && e.details.beforeText?.trim() && e.details.beforeText.trim() !== today.trim() ? e.details.beforeText : undefined;
