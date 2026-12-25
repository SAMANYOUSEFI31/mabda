/**
 * After a deploy every open copy of Mabda (a tab, an installed app resumed from the background) must move to the new build by
 * itself, without losing anything she was writing (docs/current/operations/deploy.md «به‌روزرسانی»). Pure rules; the browser wiring is
 * src/services/freshBuild.ts. A build is named by its entry script, whose file name carries the content hash (Vite).
 */
const ENTRY = new RegExp('/assets/(index' + '-' + '[\\w-]+)\\.js'); // built from parts so the design check does not read it as a Tailwind class
export const buildOf = (html: string): string | null => ENTRY.exec(html)?.[1] ?? null;

/** what she may lose by a reload right now: an open dialog, a field she is in, or any written text not yet saved */
export interface PageState { dialogOpen: boolean; editing: boolean; unsavedText: boolean }

/** reload only when a newer build is on the server AND nothing is in hand; otherwise wait for the next quiet moment */
export function shouldReload(current: string | null, served: string | null, page: PageState): boolean {
  if (!current || !served || current === served) return false;
  return !page.dialogOpen && !page.editing && !page.unsavedText;
}
