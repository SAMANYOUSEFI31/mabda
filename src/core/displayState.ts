import type { ContextObject, Contradiction } from '../types';
import { detectContradictions } from './contextEngine';
import { rivalsById } from './contradictionGroups';
import { formatNumber } from '../ui/format';
import { isExpired } from './validity';

/**
 * The ONE knowledge state a person sees for an object, wherever it is shown (tree, table, search, versions): the stored
 * status, overridden by the deterministic contradiction engine. Words are the Nuqta's names (src/ui/Nuqta.tsx).
 */
export type DisplayState = 'truth' | 'proposed' | 'stale' | 'conflict' | 'past';

export const DISPLAY_LABEL: Record<DisplayState, string> = { truth: 'تأییدشده', proposed: 'پیشنهاد', stale: 'قدیمی', conflict: 'تناقض', past: 'گذشته' };

/**
 * each object in an unresolved contradiction → EVERY claim it disagrees with (three rents that differ: each names the other two;
 * keeping only the first one found hid the rest, contradictionGroups.ts). UX-04: pass the SAME list the counters show
 * (unresolvedContradictions: resolutions respected, semantic verdicts included, governance and expiry applied), so a marker
 * and a number never disagree. Without it (a sample view, a test) the certain rules alone are used. Samples never take part.
 */
export function conflictPartners(objects: ContextObject[], unresolved?: Contradiction[]): Map<string, ContextObject[]> {
  const sample = new Set(objects.filter((o) => o.sample).map((o) => o.id));
  return rivalsById((unresolved ?? detectContradictions(objects.filter((o) => !o.sample))).filter((c) => !sample.has(c.itemA.id) && !sample.has(c.itemB.id)));
}

/** «با «الف» نمی‌خواند» / «با «الف» و ۲ مورد دیگر نمی‌خواند»: the first rival by name, the rest counted (the full list is in «فکر»). When
 *  they share its own title (three «اجارهٔ ماهانه»), the name alone would point at itself: «با ۲ «اجارهٔ ماهانه»ی دیگر» */
export function rivalsPhrase(rivals: Pick<ContextObject, 'title'>[], selfTitle?: string): string {
  const [first, ...rest] = rivals;
  const same = (t: string) => !!selfTitle && t.trim() === selfTitle.trim();
  if (rivals.every((r) => same(r.title))) return `با ${rivals.length === 1 ? 'یک' : formatNumber(rivals.length)} «${first.title}» دیگر`;
  return `با «${first.title}»${rest.length ? ` و ${formatNumber(rest.length)} مورد دیگر` : ''}`;
}

/** `reviews`: the ONE «قدیمی» (decisionGraph.needsReview: a changed dependency or a stored «Needs Review»). Without it (a sample view,
 *  a test) only the stored status is read; with it, a truth whose dependency changed wears «قدیمی» in the tree and the search too,
 *  as Home and «فکر» say (it used to be «قدیمی» on Home and a plain truth in the tree) */
/*  A truth whose «معتبر تا» has passed is «گذشته» wherever it is shown (validity.ts: no engine uses it any more): it wore the black
 *  «حقیقت» diamond in the tree while Home said «اعتبار گذشته», and with a changed dependency it was «قدیمی» too — one item, three words. */
export function displayState(o: Pick<ContextObject, 'id' | 'status'> & { validUntil?: string }, partners?: Map<string, unknown>, reviews?: { has: (id: string) => boolean }, now: Date | string | number = Date.now()): DisplayState {
  if (o.status === 'Superseded' || o.status === 'Archived') return 'past';
  if ((o.status === 'Confirmed' || o.status === 'Needs Review') && isExpired(o, now)) return 'past';
  if (partners?.has(o.id)) return 'conflict';
  if (reviews ? reviews.has(o.id) && (o.status === 'Confirmed' || o.status === 'Needs Review') : o.status === 'Needs Review') return 'stale';
  if (o.status === 'Proposed') return 'proposed';
  return 'truth';
}

/** an item its own tab points at («N مورد یک نگاه می‌خواهد», decisions §۱۰۹): anything but a settled truth in its place. What was replaced or
 *  archived is history, not work; one whose date passed is «گذشته» by itself, so she decides what becomes of it */
export function needsLook(o: Pick<ContextObject, 'status'> & { draft?: unknown }, state: DisplayState): boolean {
  if (o.status === 'Superseded' || o.status === 'Archived') return false;
  return state !== 'truth' || !!o.draft;
}
/** what «N مورد یک نگاه می‌خواهد» is made of, in the words the items themselves wear: the look a «قدیمی» wants is not the look a
 *  suggestion wants, and one number alone said neither. Heaviest first, as the groups of Home's «منتظر تو» */
export function lookParts(items: { state: DisplayState }[]): string {
  const word = (s: DisplayState) => (s === 'truth' ? 'تغییر منتظر' : DISPLAY_LABEL[s]);
  const order: DisplayState[] = ['conflict', 'truth', 'proposed', 'stale', 'past'];
  return order.map((s) => [s, items.filter((i) => i.state === s).length] as const).filter(([, n]) => n > 0).map(([s, n]) => `${formatNumber(n)} ${word(s)}`).join('، ');
}

/** «قدیمی» lists without the items that are «تناقض» now: one item is in ONE state (the one its nuqta shows, `displayState`), so it
 *  waits once — under its contradiction, which is decided first — and comes back as «قدیمی» only when that is settled. The margin
 *  «در این فضا» already counted it that way; Home's «منتظر تو» and «فکر › قدیمی‌ها» counted it twice. */
export function reviewsOutsideConflict<T>(reviews: Map<string, T>, partners: Map<string, unknown>): Map<string, T> {
  if (!partners.size) return reviews;
  return new Map([...reviews].filter(([id]) => !partners.has(id)));
}
