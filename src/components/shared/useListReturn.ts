/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useLayoutEffect, useRef } from 'react';

/**
 * A list in a dialog gives way to one of its items (a dialog never stands three deep) and comes back when that item is closed
 * (decisions §۱۱۴): at the line she left, with that line focused, so the next one is where her eye and her Tab already are.
 * `host` goes on the list's own box, `leave()` is called on the press, `returned` says this opening is a coming back.
 */
export function useListReturn(open: boolean, returned: boolean) {
  const host = useRef<HTMLDivElement>(null);
  const at = useRef<{ top: number; row: number } | null>(null);
  const body = () => host.current?.closest<HTMLElement>('.mb-dialog__body');
  const buttons = () => [...(host.current?.querySelectorAll<HTMLElement>('button') ?? [])];
  const leave = () => { at.current = { top: body()?.scrollTop ?? 0, row: buttons().findIndex((b) => b === document.activeElement) }; };
  useLayoutEffect(() => {
    if (!open || !returned || !at.current) return;
    const { top, row } = at.current;
    const put = () => { const b = body(); if (b) b.scrollTop = top; };
    put();
    // after the dialog has taken the focus for itself
    const t = requestAnimationFrame(() => requestAnimationFrame(() => { put(); buttons()[row]?.focus({ preventScroll: true }); }));
    return () => cancelAnimationFrame(t);
  }, [open, returned]); // eslint-disable-line react-hooks/exhaustive-deps
  return { host, leave };
}
