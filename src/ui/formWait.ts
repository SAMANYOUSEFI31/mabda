import { createContext, createElement, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

/**
 * Between a press and its answer the words in a form stand still (docs/decisions §۱۵۹). On a slow line that is seconds: what was typed
 * in them was taken by the box and then dropped, as the form closed over it or was filled with a newer text. The dialog holds this for
 * everything in it: a button that is `loading` says an answer is on its way, and every text field of `Forms.tsx` reads it.
 */
export const FormWait = createContext<{ waiting: boolean; hold: () => () => void } | null>(null);

/** the dialog's side: how many answers are on their way */
export function useFormWait(also = false) {
  const [n, setN] = useState(0);
  const [hold] = useState(() => () => { setN((c) => c + 1); return () => setN((c) => c - 1); });
  return { waiting: also || n > 0, hold };
}

/** a small form that stands in the page itself: the same rule as in a dialog */
export const FormScope = ({ children }: { children: ReactNode }) => createElement(FormWait.Provider, { value: useFormWait() }, children);

/** the button's side: it holds the form it stands in for as long as it is loading */
export function useHoldsForm(loading: boolean): void {
  const hold = useContext(FormWait)?.hold;
  useEffect(() => (loading && hold ? hold() : undefined), [loading, hold]);
}

/** the field's side */
export const useStandsStill = (): boolean => useContext(FormWait)?.waiting ?? false;

/**
 * An answer closes only the form that asked. She may leave while it is on its way and open another one: the caller's `close` shuts
 * whatever is open by then. Call the result at the press; what it gives back closes that very opening, or does nothing.
 */
export function useOwnClose(close: () => void, open = true): () => () => void {
  const turn = useRef<object | null>(null), now = useRef(close);
  useLayoutEffect(() => { now.current = close; });
  useLayoutEffect(() => { if (!open) return; turn.current = {}; return () => { turn.current = null; }; }, [open]);
  return () => { const mine = turn.current; return () => { if (mine && turn.current === mine) now.current(); }; };
}
