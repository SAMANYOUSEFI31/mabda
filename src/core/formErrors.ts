/**
 * Where a refused request's message goes on a form: on the field the server named, if that field is on the screen now; otherwise as
 * the form's own message. A message is never put on a field the form is not showing: it would be invisible, and the button would
 * seem to do nothing (2026-12-02: the password change once SMS was on, a foreign number on the sign-up step).
 */
export function placeError<F extends string>(field: string | undefined, message: string, shown: readonly F[]): Partial<Record<F | 'form', string>> {
  const at = field && (shown as readonly string[]).includes(field) ? (field as F) : 'form';
  return { [at]: message } as Partial<Record<F | 'form', string>>;
}
