/**
 * A form's save, in the order a person can trust: the dialog closes only once the server said yes. A failure (a 409 conflict
 * because the same item was changed in another tab or device, a dropped network) keeps the dialog open with everything she wrote,
 * so the error is followed by «try again», never by retyping (Nielsen 9; docs/current/engineering/development.md rule 3). docs/decisions §۵۳ ۲.
 */
export type SaveOutcome<T> = { ok: true; value: T } | { ok: false };

/**
 * Runs `save`; `close` is called only when it returned a value. `after` (the follow-up writes that need the saved id) runs before
 * the close, so a dialog never disappears while something it started is still on its way.
 */
export async function saveThenClose<T>(save: () => Promise<T | undefined | void>, close: () => void, after?: (value: T) => Promise<void>): Promise<SaveOutcome<T>> {
  let value: T | undefined | void;
  try { value = await save(); } catch { return { ok: false }; }
  if (value === undefined || value === null) return { ok: false };
  if (after) await after(value as T);
  close();
  return { ok: true, value: value as T };
}

/**
 * The one way a box lets go of what she typed: `clear` (empty the field, close the box) runs only when `save` answered `true`.
 * `save` must say whether it was stored, so a handler that hides a failure (`Promise<void>`) does not compile here, and a box
 * cannot empty itself on a failure by mistake. An error that is thrown goes on to the caller, with her text still in the box.
 * `saveFlow.test.ts` keeps every box on this path. docs/decisions §۱۳۵.
 */
export async function clearOnceSaved(save: () => Promise<boolean>, clear: () => void): Promise<boolean> {
  if ((await save()) !== true) return false;
  clear();
  return true;
}
