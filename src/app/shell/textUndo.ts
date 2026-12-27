/**
 * The message after a text of hers was replaced (an edit of a note, an earlier version brought back), with its «واگرد» (decisions §۱۱۶).
 * One at a time: a second save makes the first one's way back untrue (it would undo a text that is no longer there), so it leaves.
 */
import type { useToast } from '../../ui';

type Toasts = Pick<ReturnType<typeof useToast>, 'show' | 'dismiss'>;
let last: string | null = null;

/** «نسخه‌های قبلی» is opened: it holds the same way back, and the message would lie over it on a phone */
export const endTextUndo = (toast: Toasts) => { if (last) toast.dismiss(last); last = null; };
export const sayTextUndo = (toast: Toasts, message: string, undo: () => void) => {
  endTextUndo(toast);
  last = toast.show({ intent: 'success', message, duration: 10000, action: { label: 'واگرد', onClick: undo } });
};
