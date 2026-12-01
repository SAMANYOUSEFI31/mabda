/**
 * One answer to «should this move?» for script-driven motion (smooth scrolls, leaving rows): the system's «کاهش حرکت»
 * (`prefers-reduced-motion`), the same condition the CSS reads (components.css «کاهش حرکت», where the motion tokens go to zero).
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}
