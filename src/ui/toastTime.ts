import { isValidElement, type ReactNode } from 'react';

/**
 * How long a toast stays (overlays.md «پیام گذرا»). One rule for every toast, so no caller guesses a number:
 *   • an error (danger) never leaves by the clock: 0. Once its reading time has passed it is over with her next step, a new result
 *     or another page (`errorIsOver`), so an old failure never sits over the work that came after it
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

/** whether an error shown at `since` has been on screen long enough to be read, so the next step may take it away. One with a way
 *  to act on it, or one she is on right now (hover, focus, a finger), stays until she closes it */
export function errorIsOver(t: { intent?: string; message: ReactNode; action?: unknown; since: number; held?: boolean }, now: number): boolean {
  return t.intent === 'danger' && !t.action && !t.held && now - t.since >= toastDuration({ message: t.message });
}

export function toastDuration(t: { intent?: string; message: ReactNode; action?: unknown; duration?: number }): number {
  if (t.intent === 'danger') return 0;
  const chars = textOf(t.message).replace(/\s+/g, ' ').trim().length;
  const reading = LOOK_MS + chars * PER_CHAR_MS;
  const need = t.action ? Math.max(TOAST_ACTION_MIN_MS, reading + TOAST_MIN_MS) : Math.max(TOAST_MIN_MS, reading);
  return Math.max(Math.min(need, TOAST_MAX_MS), t.duration && t.duration > 0 ? t.duration : 0);
}
