/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import { clampView, firstX, FIRST_VIEW_K, fitZoom, zoomOnCard, zoomRange, type CardBox } from '../../core/canvasLod';

export interface View { x: number; y: number; k: number }
// zoom range and what each range shows: src/core/canvasLod.ts (`zoomRange`), docs/decisions §۵۰
const CARD_W = 220;

const pinchDistance = (pts: Map<number, { x: number; y: number }>) => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
const pinchCenter = (pts: Map<number, { x: number; y: number }>) => { const [a, b] = [...pts.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };

/**
 * Pan / zoom of a stage (shared by the map and the boards): drag or one finger pans, two fingers pinch, ctrl+wheel zooms,
 * arrow keys pan and +/−/0 zoom/fit when the stage itself has focus. Coordinates stay plain numbers; the stage is moved with `transform`.
 */
/** `endInset(stageWidth, k)`: room kept free at the stage's END edge (the right, the stage is LTR) for labels pinned there, so the first
 *  view, «متناسب‌سازی» and the pan limit never place a card under them (the overview's row labels). It depends on the zoom because
 *  the board's own end margin already covers part of it, more so the nearer the view */
/** `roam`: the free canvas keeps room around its cards to put new ones (40% of the stage); boards with a fixed layout keep only a small margin */
/** `steps`: a board whose far level is a separate representation (the overview's list of rows, §۵۰): the continuous zoom stops at
 *  `floor`, and `intent(factor, x, y, atFloor)` sees every zoom gesture first — returning true takes it (a step to or from that level) */
export interface ZoomSteps { floor: number; intent: (factor: number, x: number, y: number, atFloor: boolean) => boolean }
/** `wheelPans`: the stage fills what is left of the window (nothing around it scrolls), so a plain wheel / two-finger trackpad swipe
 *  pans it, the way every canvas tool does (Figma, FigJam, tldraw, Excalidraw); ctrl/⌘ + wheel and a trackpad pinch zoom */
/** `cards`: what a zoom without a pointer aims at (`zoomOnCard`), and the room the pinned labels cover at the end edge */
export interface ZoomCards { all: CardBox[]; selected: CardBox[]; covered: number }
/** `content.arranged`: the height of what she arranged herself, when more waits beside it (`fitZoom`) */
export function usePanZoom(content: { width: number; height: number; arranged?: number }, shapeKey: string, cards: (stageW: number) => ZoomCards, remountKey: unknown = 0, endInset: (w: number, k: number) => number | null = () => null, roam = false, steps?: ZoomSteps, wheelPans = false) {
  const [view, setRawView] = useState<View>({ x: 0, y: 0, k: 1 });
  // «moving»: a gesture is under way. Only then is the stage a fixed bitmap (`will-change: transform`, smooth on a mid phone); once it
  // rests the hint is dropped and the browser draws the text again at the new scale, so no zoom ever leaves text blurred
  // (Chrome keeps a will-change layer at the raster scale it had: developer.chrome.com/blog/re-rastering-composite)
  const [moving, setMoving] = useState(false);
  const restTimer = useRef<number | undefined>(undefined);
  const nudge = useCallback(() => {
    setMoving(true);
    window.clearTimeout(restTimer.current);
    restTimer.current = window.setTimeout(() => setMoving(false), 200);
  }, []);
  useEffect(() => () => window.clearTimeout(restTimer.current), []);
  const [size, setSize] = useState({ w: 800, h: 520 });
  // every change of the view goes through the clamp, so no gesture, button or jump can leave the board off screen
  const bounds = useRef({ size, content, endInset, roam });
  /** the part of the stage's bottom a sheet covers now (px) */
  const bottomRoom = useRef(0);
  const setView = useCallback((next: View | ((v: View) => View)) => { nudge(); setRawView((cur) => {
    const v = typeof next === 'function' ? next(cur) : next;
    const b = bounds.current;
    return clampView(v, { stageW: b.size.w, stageH: b.size.h, contentW: b.content.width, contentH: b.content.height, endInset: b.endInset(b.size.w, v.k) ?? 0, bottomInset: bottomRoom.current, marginX: b.roam ? b.size.w * 0.4 : 24, marginY: b.roam ? b.size.h * 0.4 : 24 });
  }); }, [nudge]);
  const [measured, setMeasured] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pts: Map<number, { x: number; y: number }>; last?: { x: number; y: number }; pinch?: number } | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    setMeasured(true);
    return () => ro.disconnect();
  }, [remountKey]);

  bounds.current = { size, content, endInset, roam };
  const inset = Math.max(0, endInset(size.w, 1) ?? 0);
  const range0 = zoomRange({ stageW: size.w - inset, stageH: size.h, contentW: content.width, contentH: content.height, cardW: CARD_W });
  const range = steps ? { ...range0, min: Math.min(range0.max, Math.max(range0.min, steps.floor)) } : range0;
  const viewNow = useRef(view); viewNow.current = view;
  const stepsRef = useRef(steps); stepsRef.current = steps;
  /** «متناسب‌سازی»: everything, or as much as still reads (a tall board: from its start, at the far floor) */
  const fit = useCallback(() => {
    const k = Math.max(range.min, fitZoom({ stageW: size.w - inset, stageH: size.h, contentW: content.width, contentH: content.height, arrangedH: content.arranged }));
    const ch = content.height * k;
    setView({ k, x: firstX(size.w, content.width * k, endInset(size.w, k)), y: ch <= size.h - 32 ? (size.h - ch) / 2 : 16 });
  }, [size.w, size.h, content.width, content.height, content.arranged, inset, endInset, range.min, setView]);
  /** first view: readable (cards stay comfortably tappable), anchored at the START of the flow (the right edge in RTL) */
  const overview = useCallback(() => {
    const k = Math.min(1, Math.max(FIRST_VIEW_K, Math.min((size.w - inset - 32) / Math.max(content.width, 1), (size.h - 32) / Math.max(content.height, 1))));
    setView({ k, x: firstX(size.w, content.width * k, endInset(size.w, k)), y: content.height * k <= size.h - 32 ? (size.h - content.height * k) / 2 : 16 });
  }, [size.w, size.h, content.width, content.height, inset, endInset, setView]);
  useEffect(() => { if (measured) overview(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapeKey, measured]);

  const cardsRef = useRef(cards); cardsRef.current = cards;
  /** with a point (a wheel, a pinch) the zoom is around it; without one (a button, a key) it is on a card (`zoomOnCard`) */
  const zoomAt = useCallback((factor: number, cx?: number, cy?: number) => {
    const st = stepsRef.current;
    if (st && st.intent(factor, cx ?? size.w / 2, cy ?? size.h / 2, viewNow.current.k <= range.min + 0.005)) return;
    // pinned names at the start edge: the zoom keeps the board's start beside them
    const b = bounds.current;
    const startX = b.endInset(size.w, 1) === null ? undefined : (k: number) => firstX(size.w, b.content.width * k, b.endInset(size.w, k));
    // a view already outside the range (the stage was resized) is never pushed further out, only back toward it
    setView((v) => { const k = Math.min(Math.max(range.max, v.k), Math.max(Math.min(range.min, v.k), v.k * factor));
      if (cx === undefined || cy === undefined) { const c = cardsRef.current(size.w); return zoomOnCard(v, k, { cards: c.all, selected: c.selected, w: size.w - c.covered, h: size.h - bottomRoom.current, startX }); }
      const r = k / v.k; return { k, x: cx - (cx - v.x) * r, y: cy - (cy - v.y) * r }; });
  }, [size.w, size.h, range.min, range.max, setView]);
  useEffect(() => { // ctrl/⌘ + wheel (and a trackpad pinch, which the browser sends as one) zooms; a plain wheel pans when `wheelPans`
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      // lines / pages (a mouse wheel on some systems) → px
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1;
      const dx = e.deltaX * unit, dy = e.deltaY * unit;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const r = el.getBoundingClientRect();
        // in proportion to how far the wheel / the fingers moved: a trackpad pinch sends many small steps, a mouse notch one large one
        // (a fixed ×1.15 per event made a pinch race through the whole range)
        zoomAt(Math.exp(-Math.max(-60, Math.min(60, dy)) * 0.01), e.clientX - r.left, e.clientY - r.top);
        return;
      }
      if (!wheelPans) return;
      e.preventDefault();
      // shift + a mouse wheel scrolls sideways, as everywhere
      if (e.shiftKey && !dx) setView((v) => ({ ...v, x: v.x - dy }));
      else setView((v) => ({ ...v, x: v.x - dx, y: v.y - dy }));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt, remountKey, wheelPans, setView]);

  // how far the last gesture moved: a pan or pinch ends in a click event too, and that click must not clear the selection
  const travel = useRef(0);
  /** true when the gesture that just ended moved the view (more than a tap's wobble): its click is not a tap */
  const panned = useCallback(() => travel.current > 6, []);
  const onPointerDown = (e: React.PointerEvent) => {
    // with a mouse, cards and controls keep their own gestures (a click, a drag on the free canvas). A FINGER is different: cards are
    // not dragged by touch (a long press opens their menu), so one finger on a card pans the board like one between cards, and a
    // pinch that starts on a card zooms (most of a dense board is cards). Controls (buttons, the far list, frame heads) keep the
    // finger: a tap on them must stay a tap, and the far list scrolls itself. A card's own buttons are controls
    const t = e.target as HTMLElement;
    const onControl = !!t.closest('button, textarea, input, [data-no-pan]');
    const onCard = e.pointerType === 'touch' && !t.closest('button, textarea, input') && !!t.closest('[data-item-id]');
    if (onControl && e.pointerType !== 'touch') return;
    if (!onControl) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const d: NonNullable<typeof drag.current> = drag.current ?? { pts: new Map<number, { x: number; y: number }>() };
    // the first finger of a new touch (and every mouse press) is the PRIMARY pointer: no other contact is down, so whatever is left
    // in the map is a finger whose «up» never reached the board (its control unmounted under it, a dialog opened over it). Left
    // there, it turned the next single finger into a pinch: the board zoomed under one finger
    if (e.isPrimary) d.pts.clear();
    d.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    d.last = onControl && !onCard && d.pts.size === 1 ? undefined : { x: e.clientX, y: e.clientY };
    d.pinch = d.pts.size === 2 ? pinchDistance(d.pts) : undefined;
    if (d.pts.size === 1) travel.current = 0;
    drag.current = d;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !d.pts.has(e.pointerId)) return;
    d.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (d.pts.size === 2) {
      const dist = pinchDistance(d.pts);
      travel.current = Infinity; // a pinch is never a tap
      if (d.pinch) { const r = box.current!.getBoundingClientRect(); const c = pinchCenter(d.pts); zoomAt(dist / d.pinch, c.x - r.left, c.y - r.top); }
      d.pinch = dist;
    } else if (d.last) {
      const dx = e.clientX - d.last.x, dy = e.clientY - d.last.y;
      travel.current += Math.abs(dx) + Math.abs(dy);
      d.last = { x: e.clientX, y: e.clientY };
      setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    d.pts.delete(e.pointerId);
    d.pinch = undefined;
    d.last = d.pts.size === 1 ? [...d.pts.values()][0] : undefined;
    if (!d.pts.size) drag.current = null;
  };
  // a finger lifted anywhere leaves the gesture, even when its «up» does not bubble to the board (the element under it is gone)
  useEffect(() => {
    const gone = (e: PointerEvent) => { const d = drag.current; if (!d?.pts.has(e.pointerId)) return; d.pts.delete(e.pointerId); d.pinch = undefined; d.last = d.pts.size === 1 ? [...d.pts.values()][0] : undefined; if (!d.pts.size) drag.current = null; };
    window.addEventListener('pointerup', gone, true);
    window.addEventListener('pointercancel', gone, true);
    return () => { window.removeEventListener('pointerup', gone, true); window.removeEventListener('pointercancel', gone, true); };
  }, []);
  /** a finger that lifted a card: from now on its moves carry the card, not the board */
  const holdPointer = useCallback((id: number) => { const d = drag.current; if (d?.pts.has(id)) d.last = undefined; }, []);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('button, input, textarea, select, [role=menu]')) return;
    const step = 80;
    if (e.key === 'ArrowDown') setView((v) => ({ ...v, y: v.y - step }));
    else if (e.key === 'ArrowUp') setView((v) => ({ ...v, y: v.y + step }));
    else if (e.key === 'ArrowRight') setView((v) => ({ ...v, x: v.x + step })); // check:design-ignore (key name)
    else if (e.key === 'ArrowLeft') setView((v) => ({ ...v, x: v.x - step })); // check:design-ignore (key name)
    else if (e.key === '+' || e.key === '=') zoomAt(1.2);
    else if (e.key === '-') zoomAt(1 / 1.2);
    else if (e.key === '0') fit();
    else return;
    e.preventDefault();
  };
  const sizeRef = useRef(size);
  sizeRef.current = size;
  /** keyboard focus on a card brings it into view */
  const reveal = useCallback((x: number, y: number, w: number, h: number) => setView((cur) => {
    const s = sizeRef.current;
    const sx = x * cur.k + cur.x, sy = y * cur.k + cur.y;
    const inside = sx >= 0 && sy >= 0 && sx + w * cur.k <= s.w && sy + h * cur.k <= s.h;
    return inside ? cur : { ...cur, x: s.w / 2 - (x + w / 2) * cur.k, y: s.h / 2 - (y + h / 2) * cur.k };
  }), [setView]);
  /** stage coordinates of a pointer position */
  const toStage = useCallback((clientX: number, clientY: number) => {
    const r = box.current?.getBoundingClientRect();
    return r ? { x: (clientX - r.left - view.x) / view.k, y: (clientY - r.top - view.y) / view.k } : { x: 0, y: 0 };
  }, [view]);

  return { box, view, moving, holdPointer, bottomRoom, setView, size, range, fit, overview, zoomAt, reveal, toStage, panned, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onKeyDown } };
}
