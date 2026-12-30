/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../../ui';

/** what she opened inside one row of a list that keeps her place (docs/decisions §۱۸۲); without it, what was opened lasts as long as the row */
interface RowMemory { has: (part: string) => boolean; set: (part: string, open: boolean) => void }
const RowMemoryContext = createContext<RowMemory | null>(null);
/** one row of such a list: `parts` holds what is open in all of them, each under its row's own name */
export const RowMemoryScope: React.FC<{ row: string; parts: Set<string>; children: React.ReactNode }> = ({ row, parts, children }) => {
  const memory = useMemo<RowMemory>(() => ({ has: (x) => parts.has(`${x}:${row}`), set: (x, open) => { if (open) parts.add(`${x}:${row}`); else parts.delete(`${x}:${row}`); } }), [row, parts]);
  return <RowMemoryContext.Provider value={memory}>{children}</RowMemoryContext.Provider>;
};
export function useKeptOpen(part: string): [boolean, (open: boolean) => void] {
  const memory = useContext(RowMemoryContext);
  const [open, setOpen] = useState(() => memory?.has(part) ?? false);
  return [open, (next) => { setOpen(next); memory?.set(part, next); }];
}

/**
 * A text of any length inside a row that asks for an answer (§۱۸۱): a short one is there whole; a long one shows its beginning and opens at a
 * press, so one long row never pushes the others out of sight. By the room it takes, not by its letters: a table and a sentence are measured alike.
 */
export const LongPart: React.FC<{ part: string; /** what the button opens, for a reader that hears it alone */ of: string; children: React.ReactNode }> = ({ part, of, children }) => {
  const [open, setOpen] = useKeptOpen(part);
  const [long, setLong] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    // a rest of two lines or less is not worth a press: css keeps the same ten lines
    const measure = () => setLong(el.offsetHeight > parseFloat(getComputedStyle(el).lineHeight) * 10);
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  const cut = long && !open;
  return (
    <div className="flex flex-col gap-stack-xs">
      {/* a link inside the hidden part that takes the focus is brought into sight */}
      <div ref={box} id={id} className="mb-longpart body" data-cut={cut || undefined} onFocus={(e) => { if (cut && e.target.getBoundingClientRect().bottom > box.current!.getBoundingClientRect().bottom) setOpen(true); }}>
        <div ref={inner} className="flex flex-col gap-stack-xs">{children}</div>
      </div>
      {long && <div><Button size="sm" variant="ghost" className="-ms-inset-md" iconStart={open ? 'ChevronUp' : 'ChevronDown'} aria-expanded={open} aria-controls={id} aria-label={`${open ? 'بستن متن' : 'دیدن همهٔ متن'}: ${of}`} onClick={() => setOpen(!open)}>{open ? 'بستن متن' : 'دیدن همهٔ متن'}</Button></div>}
    </div>
  );
};
