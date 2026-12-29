/**
 * Whose clock says what day it is (docs/decisions §۱۵۵). The server's: what is past its date, stale or due must be the same on her phone, on
 * her laptop, in a request she copies and in a backup, also when the phone's own clock is wrong. Every answer of the server carries its time
 * (`Date`), so the page keeps how far its own clock is from it. On the server itself, and before the first answer, it is the device's clock.
 *
 * For days, never for order: that header has whole seconds and spends time on the way, so here it can be a second or more behind, and two things
 * written close together would stand the wrong way round. What is still on its way has its place
 * by being on its way (a note not saved yet is first because it is not saved yet), not by a time.
 */
let ahead = 0;
/** now, by the server's clock */
export const nowMs = (): number => Date.now() + ahead;
export const nowDate = (): Date => new Date(nowMs());
/** an answer came with the server's time on it; anything unreadable changes nothing */
export function heardTime(date: string | null | undefined): void {
  const at = Date.parse(date ?? '');
  if (Number.isFinite(at)) ahead = at - Date.now();
}
