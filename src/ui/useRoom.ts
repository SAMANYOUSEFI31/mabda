import { useLayoutEffect, useRef } from 'react';

/** a length in rem as it is on this screen now (a reader who made the letters bigger needs more room for the same words) */
const px = (rem: number) => rem * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);

/** the same question asked once, now: for work that may run before a new width has been answered by `useRoom` */
export const hasRoom = (at: HTMLElement, rem: number) => at.clientWidth >= px(rem);

/**
 * Is there room for `rem` in this element itself? By its own width and not the window's: the side bar open or folded, a phone turned, a
 * window narrowed or the letters made bigger all change it. For a page that shows something ELSE with room (a container query is enough
 * where only the look changes). `onChange` is called before the page is painted, the first time and then only when the answer changes.
 */
export function useRoom<T extends HTMLElement>(rem: number, onChange: (room: boolean) => void) {
  const el = useRef<T>(null);
  const tell = useRef(onChange); tell.current = onChange;
  useLayoutEffect(() => {
    const at = el.current; if (!at) return;
    let last: boolean | undefined;
    const look = () => { const room = hasRoom(at, rem); if (at.clientWidth && room !== last) { last = room; tell.current(room); } };
    look();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(look); ro.observe(at);
    return () => ro.disconnect();
  }, [rem]);
  return el;
}
