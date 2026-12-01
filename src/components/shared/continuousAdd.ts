/**
 * «ثبت پشت‌سرهم» (Linear's «Create more»): ONE preference for every kind of «افزودن» (فکر، حقیقت، and «افزودن فکر» of a section).
 * It was only on «فکر»: writing truths one after another closed the box each time (the user, 2026-12-01). Off unless she turned it
 * on (decisions.md §۴۸): the common case is one item, after which the box closes and the toast says where it went.
 * A per-viewer convenience: localStorage, and the page works the same without it.
 */
import { useState } from 'react';

const PREF = 'mabda.quickCapture.continuous';
export const readContinuous = (): boolean => { try { return localStorage.getItem(PREF) === 'on'; } catch { return false; } };
export const writeContinuous = (on: boolean): void => { try { localStorage.setItem(PREF, on ? 'on' : 'off'); } catch { /* optional */ } };

export function useContinuous(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(readContinuous);
  return [on, (v: boolean) => { setOn(v); writeContinuous(v); }];
}
