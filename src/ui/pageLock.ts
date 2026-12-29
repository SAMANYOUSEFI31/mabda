// The page-level lock of an open dialog: «the page under it does not scroll and cannot be reached» (inert).
// This is global state shared by every dialog that is open at once (a confirmation opens over its parent), so it is
// reference-counted at module level and never saved in a dialog's own local variable: the last release restores it,
// whatever order the layers unmount in. (A nested dialog that saved «hidden» as the previous value and wrote it back
// after its parent had restored the page left the whole app unscrollable.)

type Doc = { body: { style: { overflow: string }; children: ArrayLike<Element> } };

let scrollLocks = 0;
let scrollBefore = '';
const inertCounts = new Map<Element, number>();
/** inert before anyone held them (the copy that plays a dialog's exit): not ours to make reachable again */
const inertAlready = new Set<Element>();

export function lockScroll(doc: Doc = document): () => void {
  if (scrollLocks++ === 0) { scrollBefore = doc.body.style.overflow; doc.body.style.overflow = 'hidden'; }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--scrollLocks === 0) doc.body.style.overflow = scrollBefore;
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
