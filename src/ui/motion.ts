/**
 * One answer to «should this move?» for script-driven motion (smooth scrolls, leaving rows). The person's choice in the app wins
 * (`data-motion` = `reduced` or `full`, set by the theme settings); with no choice, the system's «کاهش حرکت» decides.
 * CSS does the same with `@media (prefers-reduced-motion)` and `:root[data-motion]` (components.css).
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  const choice = document.documentElement.dataset.motion;
  if (choice === 'reduced') return true;
  if (choice === 'full') return false;
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}
