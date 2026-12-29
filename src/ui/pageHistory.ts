/**
 * The one door to the browser's history (docs/decisions §۱۷۰). A step back is not done when it is asked for: the browser takes it a
 * moment later, and until then `history.state` is still the entry being left. Whoever wrote in that moment (a page chosen as a window
 * closed) wrote on the wrong entry, and a later «خانه» bounced to the page before. So: a step back is «on its way» until it lands, and
 * whatever is to be written waits for it. `pageHistory.test.ts` keeps every other file from touching the history itself.
 */
type Write = () => void;
let onItsWay: { quiet: boolean } | null = null;
let waiting: Write[] = [];
let giveUp: ReturnType<typeof setTimeout> | undefined;
/** a step that never lands (nothing behind this entry, a page being left) must not hold the rest for good */
const LANDS_WITHIN = 1500;

const landed = () => {
  clearTimeout(giveUp); onItsWay = null;
  // one of them can itself be a step back: the rest then wait for that one
  while (waiting.length && !onItsWay) { const next = waiting.shift()!; try { next(); } catch { /* optional: the page works without it */ } }
};

/** `quiet`: the page has already done what this step stands for, so nobody hears of it. Else the page's own listeners act on it */
const back = (quiet: boolean) => { onItsWay = { quiet }; giveUp = setTimeout(landed, LANDS_WITHIN); window.history.back(); };

export const pageHistory = {
  /** runs now, or once the step on its way has landed. Read `state()` inside it, not before */
  write: (fn: Write): void => { if (onItsWay) waiting.push(fn); else try { fn(); } catch { /* optional */ } },
  state: <T extends object>(): Partial<T> => { try { return (window.history.state ?? {}) as Partial<T>; } catch { return {}; } },
  push: (state: object, url = here()): void => window.history.pushState(state, '', url),
  /**
   * A step laid over the page for a while (a dialog): the page under it does not go anywhere, so coming back must not move it. Safari
   * brings the scroll of the entry it returns to, after a link in the dialog had already taken her to another place of the same page.
   */
  pushOver: (state: object, url = here()): void => { window.history.scrollRestoration = 'manual'; window.history.pushState(state, '', url); },
  replace: (state: object | null, url = here()): void => window.history.replaceState(state, '', url),
  /** only inside `write` */
  back: (): void => back(false),
  /** only inside `write` */
  backQuietly: (): void => back(true),
};
/** the address without a place in the page (`#…`) */
const here = () => window.location.pathname + window.location.search;

if (typeof window !== 'undefined') {
  // capture, and this module is loaded before whoever listens: a quiet step is unheard by all of them
  window.addEventListener('popstate', (e) => {
    // back on the page's own entry: a reload brings its place again
    setTimeout(() => { window.history.scrollRestoration = 'auto'; });
    if (!onItsWay) return;
    if (onItsWay.quiet) { e.stopImmediatePropagation(); landed(); } else setTimeout(landed); // after the page's own listeners
  }, true);
}
