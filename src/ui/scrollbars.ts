/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * When a scrollbar is drawn (layout.md «اسکرول و نوار اسکرول»). The bar's place and look are CSS (index.css); this says WHICH bar
 * shows and when, one scroller at a time:
 *  - while that box scrolls (wheel, trackpad, keys, dragging, a jump), and a moment after;
 *  - while the mouse is over a box that scrolls inside the page (the innermost one), or near the page's own bar;
 *  - once when it appears holding more than fits: a page opening, a dialog, sheet, menu or picker opening (macOS and iOS flash
 *    a scroller's indicators when it appears, so she sees there is more).
 * Scrolling one box never lights another (the page's bar does not show while a dialog's body scrolls, nor the outline's while
 * the page does).
 * It also measures what the track must keep clear: a head pinned inside the box (a menu's or picker's search) and the box's
 * rounded corners (--track-start / --track-end), and gives the pinned head's height to scroll-padding, so a row reached with the
 * keys never stops under it (WCAG 2.4.11).
 * Touch screens keep the system's own overlay bars: nothing here is drawn there (the CSS is for a fine pointer only).
 */
const timers = new WeakMap<Element, number>();
const SCROLLS = /(auto|scroll)/;

/** the box scrolls now (holds more than fits, in a direction it may scroll) */
function scrolls(el: Element): boolean {
  const cs = getComputedStyle(el);
  return (SCROLLS.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1) || (SCROLLS.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1);
}

/** what the track keeps clear at its two ends: a pinned head or foot inside the box, else the box's rounded corner */
export function fitTrack(el: HTMLElement): void {
  if (el === document.documentElement || el === document.body) return;
  const cs = getComputedStyle(el);
  const box = el.getBoundingClientRect();
  const top = box.top + (parseFloat(cs.borderTopWidth) || 0);
  const bottom = box.bottom - (parseFloat(cs.borderBottomWidth) || 0);
  let head = 0, foot = 0;
  // a pinned head is a child or grandchild that sticks to the box's top (Menu's search, NodePicker's search)
  for (const c of el.querySelectorAll<HTMLElement>(':scope > *, :scope > * > *')) {
    const s = getComputedStyle(c);
    if (s.position !== 'sticky') continue;
    const r = c.getBoundingClientRect();
    if (s.insetBlockStart !== 'auto' && r.top <= top + 1) head = Math.max(head, r.bottom - top);
    else if (s.insetBlockEnd !== 'auto' && r.bottom >= bottom - 1 && r.height > 0) foot = Math.max(foot, bottom - r.top);
  }
  const radius = (a: string, b: string) => Math.max(parseFloat(a) || 0, parseFloat(b) || 0);
  const start = Math.max(head, radius(cs.borderStartStartRadius, cs.borderStartEndRadius));
  const end = Math.max(foot, radius(cs.borderEndStartRadius, cs.borderEndEndRadius));
  el.style.setProperty('--track-start', `${Math.round(start)}px`);
  el.style.setProperty('--track-end', `${Math.round(end)}px`);
  if (head) el.style.scrollPaddingBlockStart = `${Math.round(head)}px`;
  else el.style.removeProperty('scroll-padding-block-start');
}

function show(el: Element, ms = 1200): void {
  if (!el.hasAttribute('data-scrolling')) {
    if (el instanceof HTMLElement) fitTrack(el);
    el.setAttribute('data-scrolling', '');
  }
  window.clearTimeout(timers.get(el));
  timers.set(el, window.setTimeout(() => { el.removeAttribute('data-scrolling'); timers.delete(el); }, ms));
}

/** the innermost box under the pointer that scrolls (inside the page; the page's own bar is handled by its edge) */
function scrollerAt(target: EventTarget | null): Element | null {
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body && el !== document.documentElement) {
    if (scrolls(el)) return el;
    el = el.parentElement;
  }
  return null;
}

/** a layer that just opened (a dialog, sheet, menu, picker): fit and flash the boxes in it that hold more than fits */
function opened(layer: Element): void {
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const all = [layer, ...layer.querySelectorAll('*')];
  for (const el of all) {
    if (!(el instanceof HTMLElement) || !scrolls(el)) continue;
    fitTrack(el);
    if (fine) show(el, 1500);
  }
}

export function installScrollbars(): () => void {
  const root = document.documentElement;
  const onScroll = (e: Event) => {
    const el = e.target === document ? root : e.target;
    if (el instanceof Element) show(el);
  };
  // where the page's bar is: Chromium draws it on the right even in an RTL page, Firefox on the left; the reserved gutter
  // tells which (the body starts after it when it is on the left)
  let near: Element | null = null;
  let rest = 0;
  const setNear = (el: Element | null) => {
    if (el === near) return;
    near?.removeAttribute('data-scroll-near');
    near = el;
    if (el) { if (el instanceof HTMLElement && el !== root) fitTrack(el); el.setAttribute('data-scroll-near', ''); }
  };
  /** the pointer is in the box's bar lane (or a few px from it): she is reaching for the bar */
  const inLane = (el: Element, x: number): boolean => {
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    const bl = parseFloat(cs.borderLeftWidth) || 0, br = parseFloat(cs.borderRightWidth) || 0;
    const lane = (el as HTMLElement).offsetWidth - el.clientWidth - bl - br;
    if (lane <= 0) return false;
    // Chromium puts an RTL box's bar on its left (clientLeft then counts it), Firefox too; an LTR box's on its right
    return el.clientLeft - bl > 0.5 ? x <= r.left + bl + lane + 8 : x >= r.right - br - lane - 8;
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    window.clearTimeout(rest);
    const gutter = window.innerWidth - root.clientWidth;
    const left = document.body.getBoundingClientRect().left;
    const onLeft = gutter > 0 && left > 0 && left >= gutter - 0.5;
    const atEdge = gutter > 0 && (onLeft ? e.clientX <= gutter + 8 : e.clientX >= window.innerWidth - gutter - 8);
    if (atEdge) { setNear(root); return; }
    const box = scrollerAt(e.target);
    setNear(box);
    // over a box the bar shows while the mouse moves and a moment after it rests (Windows 11 overlay bars), so a resting mouse
    // never keeps a bar beside the text she reads; in the bar's own lane it stays, she is reaching for it
    if (box && !inLane(box, e.clientX)) rest = window.setTimeout(() => setNear(null), 1200);
  };
  const onLeave = (e: PointerEvent) => { if (!e.relatedTarget) { window.clearTimeout(rest); setNear(null); } };
  // layers are portals: each opens as a new child of <body>
  const mo = new MutationObserver((list) => {
    for (const m of list) for (const n of m.addedNodes) if (n instanceof Element) requestAnimationFrame(() => requestAnimationFrame(() => { if (n.isConnected) opened(n); }));
  });
  mo.observe(document.body, { childList: true });
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  document.addEventListener('pointermove', onMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave);
  return () => {
    mo.disconnect();
    document.removeEventListener('scroll', onScroll, { capture: true });
    document.removeEventListener('pointermove', onMove);
    document.documentElement.removeEventListener('pointerleave', onLeave);
    window.clearTimeout(rest);
  };
}

/** a page or view just opened: show the page's bar for a moment so she sees how much is below (only when there is more than one screen) */
export function flashScrollbar(): void {
  if (typeof document === 'undefined') return;
  // after the new page has laid out
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const de = document.documentElement;
    if (de.scrollHeight > de.clientHeight + 1) show(de, 1500);
    // a box of the page beside the text that holds more than fits (the document's outline) says so too
    for (const el of document.querySelectorAll('main .doc-outline')) if (scrolls(el)) show(el, 1500);
  }));
}
