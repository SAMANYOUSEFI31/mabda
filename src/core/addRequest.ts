/**
 * «افزودن» (patterns.md §۳, docs/decisions §۲): two kinds of entry, one switch over all kinds.
 * - the GLOBAL entry (header button, phone tab, `N`, palette) asks «what?»: it opens on the kind of the list in front of her, with the switch over it;
 * - a SCOPED entry (a section's «+ حقیقت», the thinking page's «+ فکر», «افزودن فایل» in a section menu) already knows what and where:
 *   its dialog is locked to that kind (no switch) and opens on that place (still changeable).
 * Pure rules + a window event, so every entry opens the same dialogs.
 */
/** four peers, in the order of the destinations they are kept in (decisions §۱۷۸). A text brought from elsewhere is not a fifth: it is written or
 *  pasted into the same box, and «از فایل» and «پاسخ یک درخواست» stand under it (§۱۸۵). `file`: a file kept whole, for the managed AI only */
export type AddKind = 'note' | 'thought' | 'truth' | 'output' | 'file';
export const ADD_KINDS: Array<{ id: Exclude<AddKind, 'file'>; label: string }> = [{ id: 'note', label: 'یادداشت' }, { id: 'thought', label: 'فکر' }, { id: 'truth', label: 'مبنا' }, { id: 'output', label: 'خروجی' }];
export interface AddRequest {
  /** absent = the global «افزودن»: the kind of the list in front of her */
  kind?: AddKind;
  text?: string;
  nodeId?: string;
  /** opened from a place that already says what is added (no switch of kinds) */
  scoped?: boolean;
  /** one she left before, exactly as it was: its own kind, place and rows (`useUnsentDrafts`) */
  draft?: string;
  /** «پاسخ یک درخواست»: the request is shown before anything is stored; `packId`, the one she copied just now */
  answer?: boolean;
  packId?: string;
  /** a new one, also when another waits */
  fresh?: boolean;
}
export const ADD_EVENT = 'mabda:add';

/** the kind the global «افزودن» opens with (decisions §۱۷۸): inside a list, that list's kind; from Home, the search or a section's summary «فکر»,
 *  whose mistake is seen. `page` = a destination, or the list of a section she is in */
export function defaultAddKind(page?: string): AddKind {
  return page === 'notes' ? 'note' : page === 'context' || page === 'basis' ? 'truth' : page === 'assets' || page === 'outputs' ? 'output' : 'thought';
}
type TextKind = Exclude<AddKind, 'file'>;
/** which kept words «افزودن» goes on with (decisions §۱۸۵): a list goes on with its own kind; Home, the search and a summary have none, so with
 *  the last she wrote. A place that names itself («+ فکر» of a section) goes on only with words kept for that place */
export const resumes = (r: Pick<AddRequest, 'kind' | 'text' | 'nodeId' | 'fresh'>, page?: string): { kinds?: readonly TextKind[]; nodeId?: string } | null =>
  (r.fresh || r.text?.trim() || r.kind === 'file' ? null : r.kind ? { kinds: [r.kind], ...(r.nodeId ? { nodeId: r.nodeId } : {}) }
    : defaultAddKind(page) === 'thought' && page !== 'thinking' && page !== 'thoughts' ? {} : { kinds: [defaultAddKind(page) as TextKind] });

export function requestAdd(req: AddRequest): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<AddRequest>(ADD_EVENT, { detail: req }));
}

/** is a real dialog open? (the inert copy that plays a dialog's exit does not count) */
export function dialogOpen(): boolean {
  if (typeof document === 'undefined') return false;
  // a full-screen canvas is a dialog that HOSTS «افزودن» (data-add-host): its own add opens above it instead of being refused
  return [...document.querySelectorAll('[role="dialog"],[role="alertdialog"]')].some((d) => !d.closest('[inert]') && !d.hasAttribute('data-add-host'));
}

/** text handed over when the user chooses «نگه داشتن در چند یادداشت» under a text of «افزودن» */
let pendingDoc = '';
let pendingDocFile = '';
export const setPendingDocText = (t: string, fileName = '') => { pendingDoc = t; pendingDocFile = fileName; };
export const pendingDocText = (): string => pendingDoc;
export const pendingDocFileName = (): string => pendingDocFile;
export const clearPendingDocText = (): void => { pendingDoc = ''; pendingDocFile = ''; };
