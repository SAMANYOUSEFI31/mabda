import { isValidElement, type ReactNode } from 'react';

/**
 * How long a toast stays (overlays.md «پیام گذرا»). One rule for every toast, so no caller guesses a number:
 *   • an error (danger) never leaves by the clock: 0
 *   • a toast is about the step that is done, so it never sits over the next one (`isOver`): when she opens another page or a dialog,
 *     plain news leaves, and an error leaves once its reading time has passed. A way back («واگرد») always keeps its whole time
 *   • the time it takes to read it: 1.5s to look over at it + 70ms a character (≈14 characters a second, slower than an average
 *     Persian silent reading of ≈17–20, so a slower reader also finishes)
 *   • never less than 5s; with a way back («واگرد», «دیدن») never less than 10s, plus the reading, because she must read it AND decide
 *   • a caller's own `duration` is a floor, never a ceiling: it can ask for more time, not for less than reading needs
 *   • a cap of 20s for reading-based time: a message that needs longer is not a toast (it is a note in the page)
 * Hover, focus, a finger held on it and a hidden tab pause the clock (WCAG 2.2.1), so this is the time she is actually shown it.
 */
export const TOAST_MIN_MS = 5000;
export const TOAST_ACTION_MIN_MS = 10000;
export const TOAST_MAX_MS = 20000;
const LOOK_MS = 1500;
const PER_CHAR_MS = 70;

/** the words a toast says, for timing: text of strings, numbers and elements' children */
export function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children);
  return '';
}

/** whether a toast shown at `since` gives way now. `moved`: she herself went on (another page, a dialog); otherwise only a new result
 *  came. News is over as soon as she goes on, unless it came with that very step (the time it takes to look over at it); what went
 *  wrong is over only after the time to read it. One with a way to act on it, or one she is on right now (hover, focus, a finger), stays */
export function isOver(t: { intent?: string; message: ReactNode; action?: unknown; since: number; held?: boolean }, now: number, moved: boolean): boolean {
  if (t.action || t.held) return false;
  const shown = now - t.since;
  if (t.intent === 'danger') return shown >= toastDuration({ message: t.message });
  return moved && shown >= (t.intent === 'warning' ? toastDuration({ message: t.message }) : LOOK_MS);
}

export function toastDuration(t: { intent?: string; message: ReactNode; action?: unknown; duration?: number }): number {
  if (t.intent === 'danger') return 0;
  const chars = textOf(t.message).replace(/\s+/g, ' ').trim().length;
  const reading = LOOK_MS + chars * PER_CHAR_MS;
  const need = t.action ? Math.max(TOAST_ACTION_MIN_MS, reading + TOAST_MIN_MS) : Math.max(TOAST_MIN_MS, reading);
  return Math.max(Math.min(need, TOAST_MAX_MS), t.duration && t.duration > 0 ? t.duration : 0);
}
