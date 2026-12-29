/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { startTransition, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { besideEachOther, partsInView } from '../../core/thinkingParts';
import type { ThinkingView } from '../../core/thinkingParts';
import { cx, hasRoom, useRoom } from '../../ui';
import { viewEnterClass } from '../../ui/pageTransition';

/** what the two columns need to be read: a thought with its steps beside it (about 35rem), a note (about 20.5rem) and the space
 *  between. Rem, so bigger letters ask for more; the page's own width, so the side bar open or folded counts */
export const BESIDE_ROOM = 58;

interface Props {
  /** «فکرها» or «یادداشت‌ها»: the one shown where there is no room for both, and the one she is in where there is */
  view: Exclude<ThinkingView, 'canvas'>;
  onView: (view: 'list' | 'notes') => void;
  has: { thoughts: number; notes: number; files: number };
  beside: boolean;
  onBeside: (beside: boolean) => void;
  /** she was among the notes, all of them, when the thoughts came beside: they stay as many as they were */
  onTurned: () => void;
  axis?: 'fwd' | 'back';
  thoughts: React.ReactNode;
  notes: React.ReactNode;
}

/**
 * What a part shows on the press is what it showed last, at once; what the press itself changes in it (whose filters stand in the page's
 * head) is drawn right after. Redrawing both lists first kept the last view on the screen, under the other one's name, for half a second.
 */
const AtOnce: React.FC<{ on: boolean; children: React.ReactNode }> = ({ on, children }) => {
  const [drawn, setDrawn] = useState(on);
  const last = useRef(children);
  const body = drawn === on ? children : last.current;
  useEffect(() => { last.current = body; });
  useEffect(() => { if (drawn !== on) requestAnimationFrame(() => requestAnimationFrame(() => startTransition(() => setDrawn(on)))); }, [drawn, on]);
  return <>{body}</>;
};

/** does this browser keep the page still when what is above grows? Where it does, a scroll it made by itself is not hers */
const holdsStill = () => typeof CSS !== 'undefined' && CSS.supports('overflow-anchor', 'auto');

/** the row she is reading in a part: the first one that is not above the window */
const rowInSight = (part: HTMLElement | null) => {
  if (!part || window.scrollY < 1) return undefined;
  for (const li of part.querySelectorAll<HTMLElement>('li[id]')) { const r = li.getBoundingClientRect(); if (r.height && r.bottom > 0) return r.top < window.innerHeight ? { li, top: r.top } : undefined; }
  return undefined;
};

/** what says «this move is hers»; a field that takes the focus is words about to be written, and the browser brings it into sight itself */
const HERS = ['wheel', 'touchstart', 'pointerdown', 'mousedown', 'keydown', 'click', 'focusin'] as const;
const isWriting = () => { const at = document.activeElement; return at instanceof HTMLElement && (at.isContentEditable || at.matches('textarea, input:not([type=checkbox]):not([type=radio])')); };
let release: (() => void) | undefined;
/**
 * The row back where it was, and kept there from what the browser scrolls by itself: after a new width Safari brings what has the focus to
 * the middle of the window (a box ticked a few rows up; she is reading, not there). It does so in a task of its own, before the next frame
 * or after it, so it is answered when it comes (a scroll is told before the paint) and not at a guessed frame. The rows above can also find
 * their last height a moment later (their own column is what they are laid out by): no scroll tells that, the list's size does. Her own first move ends the
 * hold, and so does a second, counted from the first frame drawn after the turn: laying the list out anew can itself take that long. While
 * she is writing there is no hold: the browser keeps her field in sight, over a phone's keyboard too
 */
const holdRow = ({ li, top }: { li: HTMLElement; top: number }) => {
  release?.();
  const putBack = () => { const by = li.isConnected ? li.getBoundingClientRect().top - top : 0; if (Math.abs(by) >= 1) window.scrollBy(0, by); };
  putBack();
  if (isWriting()) return;
  let late = 0, frame = 0;
  const list = li.closest('[data-part]'), grown = new ResizeObserver(putBack);
  const end = () => { grown.disconnect(); cancelAnimationFrame(frame); clearTimeout(late); window.removeEventListener('scroll', putBack); for (const act of HERS) window.removeEventListener(act, end, true); release = undefined; };
  release = end;
  frame = requestAnimationFrame(() => { late = window.setTimeout(end, 1000); });
  window.addEventListener('scroll', putBack, { passive: true });
  if (list) grown.observe(list);
  for (const act of HERS) window.addEventListener(act, end, { capture: true, passive: true });
};

/**
 * Thoughts and notes, side by side or one at a time (decisions §۱۷۴). Both arrangements are the same two parts in the same places of the
 * tree: a part once shown stays (hidden, not gone), so turning a tablet or folding the side bar never loses an open note, a selection or
 * words half written. With less room the part she was last in stays in sight, at the row she was reading.
 */
export const ThinkingParts: React.FC<Props> = ({ view, onView, has, beside, onBeside, onTurned, axis, thoughts, notes }) => {
  const [room, setRoom] = useState(beside);
  const parts = { list: useRef<HTMLDivElement>(null), notes: useRef<HTMLDivElement>(null) };
  const last = useRef(view);
  useEffect(() => { last.current = view; }, [view]);

  const both = besideEachOther({ room, ...has });
  const el = useRoom<HTMLDivElement>(BESIDE_ROOM, (now) => {
    if (now === room) return;
    const was = kept.current, moved = window.scrollY - (was?.y ?? 0);
    const seen = was?.li.isConnected && (!moved || !holdsStill()) ? { li: was.li, top: was.top - moved } : rowInSight(parts[last.current].current);
    const go = () => { setRoom(now); if (besideEachOther({ room: now, ...has }) !== beside) onBeside(!beside); if (!now && last.current !== view) onView(last.current); };
    // the first look is inside React's own commit; the later ones come from the observer, and the row must be put back before the paint
    if (!settled.current) { go(); return; }
    if (now && last.current === 'notes') onTurned();
    flushSync(go);
    if (seen) holdRow(seen);
  });
  // where the row was before the width changed. By the time the change is heard the rows have already been laid out anew, and Safari does not
  // hold the page still over that as other browsers do; so it is noted after every scroll and every change, never in the frame of a new width,
  // nor while a width that turns the page is still unanswered (Safari may draw more than one frame before it tells)
  const kept = useRef<{ li: HTMLElement; top: number; y: number } | undefined>(undefined), noted = useRef({ frame: 0, width: 0, room });
  const look = useRef(() => {
    if (!el.current || hasRoom(el.current, BESIDE_ROOM) !== noted.current.room) return;
    const width = el.current.clientWidth;
    if (width !== noted.current.width) { noted.current.width = width; note.current(); return; }
    const row = rowInSight(parts[last.current].current);
    kept.current = row && { ...row, y: window.scrollY };
  });
  const note = useRef(() => { cancelAnimationFrame(noted.current.frame); noted.current.frame = requestAnimationFrame(() => look.current()); });
  useEffect(() => { noted.current.room = room; note.current(); });
  useEffect(() => {
    const now = () => look.current(), frames = noted.current;
    window.addEventListener('scroll', now, { passive: true });
    return () => { window.removeEventListener('scroll', now); cancelAnimationFrame(frames.frame); release?.(); };
  }, []);
  const settled = useRef(false);
  useEffect(() => { settled.current = true; }, []);
  // the first note written, or the last one gone
  useLayoutEffect(() => { if (both !== beside) onBeside(both); }, [both, beside]); // eslint-disable-line react-hooks/exhaustive-deps

  const inView = partsInView(view, beside);
  const [shown, setShown] = useState(inView);
  const now = { thoughts: shown.thoughts || inView.thoughts, notes: shown.notes || inView.notes };
  if (now.thoughts !== shown.thoughts || now.notes !== shown.notes) setShown(now);
  // a view chosen in the switch comes in from its side; the page's first look, and a change of room, do not
  const chosen = useRef({ view, beside, moved: false });
  if (chosen.current.view !== view || chosen.current.beside !== beside) chosen.current = { view, beside, moved: !beside && chosen.current.view !== view && !chosen.current.beside };
  const enter = chosen.current.moved ? viewEnterClass : undefined;

  const part = (name: 'list' | 'notes', on: boolean, body: React.ReactNode) => (
    <div ref={parts[name]} data-waiting={!on || undefined} tabIndex={-1} data-part={name} data-axis={axis} className={cx('mb-part min-w-space-0', on && enter)} onFocusCapture={() => { last.current = name; }} onPointerDownCapture={() => { last.current = name; }}><AtOnce on={on}>{body}</AtOnce></div>
  );
  return (
    <div ref={el} className={beside ? 'mb-beside' : undefined} data-beside={beside || undefined}>
      {now.thoughts && part('list', inView.thoughts, thoughts)}
      {now.notes && part('notes', inView.notes, notes)}
    </div>
  );
};
