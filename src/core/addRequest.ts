/**
 * «افزودن» (patterns.md §۳, docs/decisions §۲): two kinds of entry, one dialog per kind.
 * - the GLOBAL entry (header button, phone tab, `N`, palette) asks «what?»: the dialog opens on «فکر» with the switch فکر · حقیقت · فایل;
 * - a SCOPED entry (a section's «+ حقیقت», the thinking page's «+ فکر», «افزودن فایل» in a section menu) already knows what and where:
 *   its dialog is locked to that kind (no switch) and opens on that place (still changeable).
 * Pure rules + a window event, so every entry opens the same dialogs.
 */
/** «وارد کردن» (was «متن», before that «پاسخ ابزار»; decisions §۶۵ and §۶۷): a text she brings from elsewhere — another tool's answer (often to a «درخواست برای
 *  ابزار دیگر» she made here), a page, a message — is one more kind of the same «افزودن», not a door hidden in three «⋯» menus
 *  (the user, 2026-11-28). It opens the importer, which splits the text into items and says where each goes; nothing is saved
 *  without her. Named by the act, as the menus and the dialog title already are («وارد کردن متن»; the menus and the dialog title use one name since the 1405/09/13 audit) */
/** «یادداشت» is asked for by name where a place already says so (a section's «افزودن یادداشت», the palette), but it is not a door of its own in
 *  the switch (decisions §۱۴۴): it lives in «فکر», so it is written in the thought's box, with one tick under the text */
export type AddKind = 'thought' | 'note' | 'truth' | 'file' | 'answer';
export const ADD_KINDS: Array<{ id: Exclude<AddKind, 'note'>; label: string }> = [{ id: 'thought', label: 'فکر' }, { id: 'truth', label: 'مبنا' }, { id: 'file', label: 'فایل' }, { id: 'answer', label: 'وارد کردن' }];
/** `scoped`: opened from a place that already says what is added (no kind switch in the dialog) */
export interface AddRequest { kind: AddKind; text?: string; nodeId?: string; scoped?: boolean; /** she asked for a thought by name: the view she is in does not tick «یادداشت» */ named?: boolean; /** she comes here from another kind of the same «افزودن»: what she had answered about the words comes back with them */ switched?: boolean }
export const ADD_EVENT = 'mabda:add';

/** the global «افزودن» opens on the lightest kind, «فکر», on EVERY page: the same button does the same thing everywhere
 *  (Nielsen 4), and a first visit to «منبع حقیقت» does not start with the longer knowledge form. Scoped entries say their own kind. */
export function defaultAddKind(_page?: string): AddKind {
  return 'thought';
}

/** is «یادداشت است؛ فقط نگهش دار» ticked when the box opens (decisions §۱۴۴)? What she asked for by name wins; then the answer already given to
 *  the words still in the box; then where she stands: on the notes, «افزودن» adds a note. Everywhere else a thought, whose mistake is seen */
export function opensAsNote(o: { asked?: 'note' | 'thought'; draft?: boolean; notesInView: boolean }): boolean {
  if (o.asked) return o.asked === 'note';
  return o.draft ?? o.notesInView;
}

export function requestAdd(req: AddRequest): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<AddRequest>(ADD_EVENT, { detail: req }));
}

/** text carried into the «حقیقت» dialog when switching from another kind (read once by the dialog as it opens) */
let pendingText = '';
export const setPendingAddText = (t: string) => { pendingText = t; };
/** read by the new truth dialog's first render (a lazy dialog may mount long after the switch, and StrictMode runs an initializer
 *  twice), so reading does not clear it: the dialog clears it when it closes, and every «افزودن» sets it again */
export const takePendingAddText = (): string => pendingText;
export const clearPendingAddText = (): void => { pendingText = ''; };

/** does the next new-knowledge dialog show the kind switch? Only when it was opened from the global entry (or the switch itself);
 *  a section's «+ حقیقت» opens the same dialog through `openContext` directly and so stays locked to «حقیقت». Read once on mount. */
let switchable = false;
export const markAddSwitchable = (on: boolean): void => { switchable = on; };
export const addSwitchable = (): boolean => switchable;

/** is a real dialog open? (the inert copy that plays a dialog's exit does not count) */
export function dialogOpen(): boolean {
  if (typeof document === 'undefined') return false;
  // a full-screen canvas is a dialog that HOSTS «افزودن» (data-add-host): its own add opens above it instead of being refused
  return [...document.querySelectorAll('[role="dialog"],[role="alertdialog"]')].some((d) => !d.closest('[inert]') && !d.hasAttribute('data-add-host'));
}

/** the words she was writing, carried across «فکر · حقیقت · فایل»: a file has no text, so they wait here until she comes back
 *  to «فکر» or «حقیقت» (حقیقت ← فایل ← فکر keeps them) */
let carried = '';
export const carryAddText = (from: AddKind, to: AddKind, text: string | undefined): string => {
  if (from !== 'file') carried = text ?? '';
  const out = to === 'file' ? '' : carried;
  if (to !== 'file') carried = '';
  return out;
};

/** «افزودن ← فایل» → «تکه‌تکه به یادداشت‌ها»: the file she already picked waits here for «سند به یادداشت‌ها», so she does not pick it twice */
let pendingImport: File | null = null;
export const setPendingImportFile = (f: File | null): void => { pendingImport = f; };
/** read without clearing (a state initializer may run twice); clear with setPendingImportFile(null) once mounted */
export const pendingImportFile = (): File | null => pendingImport;
/** the files «سند به یادداشت‌ها» can read (DocumentImportDialog's picker) */
export const importableFile = (name: string): boolean => /\.(txt|md|pdf|docx)$/i.test(name);

/** text handed over when the user chooses «نگه داشتن در چند یادداشت» inside «وارد کردن متن» */
let pendingDoc = '';
let pendingDocFile = '';
export const setPendingDocText = (t: string, fileName = '') => { pendingDoc = t; pendingDocFile = fileName; };
export const pendingDocText = (): string => pendingDoc;
export const pendingDocFileName = (): string => pendingDocFile;
export const clearPendingDocText = (): void => { pendingDoc = ''; pendingDocFile = ''; };
