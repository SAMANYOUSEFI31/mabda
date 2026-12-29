// The page-level lock of an open dialog: «the page under it does not scroll and cannot be reached» (inert).
// This is global state shared by every dialog that is open at once (a confirmation opens over its parent), so it is
// reference-counted at module level and never saved in a dialog's own local variable: the last release restores it,
// whatever order the layers unmount in. (A nested dialog that saved «hidden» as the previous value and wrote it back
// after its parent had restored the page left the whole app unscrollable.)

type Doc = { body: { offsetWidth: number; style: { overflow: string }; children: ArrayLike<Element> }; documentElement: { style: { paddingInlineStart: string } } };

let scrollLocks = 0;
let scrollBefore = '', paddingBefore = '';
const inertCounts = new Map<Element, number>();
/** inert before anyone held them (the copy that plays a dialog's exit): not ours to make reachable again */
const inertAlready = new Set<Element>();

export function lockScroll(doc: Doc = document): () => void {
  if (scrollLocks++ === 0) {
    const root = doc.documentElement, width = doc.body.offsetWidth; // the page's own width: a window's clientWidth grows with the bar gone even where its place is held
    scrollBefore = doc.body.style.overflow; paddingBefore = root.style.paddingInlineStart; doc.body.style.overflow = 'hidden';
    // an engine that holds no place for the window's bar (Safari's) would widen the page here: keep its lane, on the side it draws it (the right, where a Persian line starts)
    const lane = doc.body.offsetWidth - width; if (lane > 0) root.style.paddingInlineStart = `${lane}px`;
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--scrollLocks === 0) { doc.body.style.overflow = scrollBefore; doc.documentElement.style.paddingInlineStart = paddingBefore; }
  };
}

/** make these elements inert; each one stays inert until every holder released it, and one that was inert before stays so after */
export function holdInert(els: Element[]): () => void {
  for (const el of els) {
    const n = inertCounts.get(el) ?? 0;
    if (n === 0) { if (el.hasAttribute('inert')) inertAlready.add(el); else el.setAttribute('inert', ''); }
    inertCounts.set(el, n + 1);
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (const el of els) {
      const n = (inertCounts.get(el) ?? 1) - 1;
      if (n <= 0) { inertCounts.delete(el); if (!inertAlready.delete(el)) el.removeAttribute('inert'); } else inertCounts.set(el, n);
    }
  };
}
