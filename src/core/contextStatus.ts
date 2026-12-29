import type { ContextObject, ContextState, ContextStatus } from '../types';

/**
 * THE questions about an item's status, and the one place the old stored word «Needs Review» is understood (decisions §۱۳۸).
 * `status` says what an item is: truth (Confirmed), a suggestion (Proposed) or history (Superseded, Archived). «قدیمی» is asked
 * apart, with `isStale`: it never takes an item out of the truth.
 */

/** not truth yet: a suggestion nobody confirmed. A truth that needs a look IS truth and is «قدیمی», never this (§۹۳) */
export const isProposal = (item: { status: ContextStatus }): boolean => item.status === 'Proposed';

/** history: replaced or archived. The one place that names the two together (`contextStatus.test.ts`); SQL has its own words */
export const isPastStatus = (status: unknown): boolean => status === 'Archived' || status === 'Superseded';
export const isActiveContext = (item: { status: string }): boolean => !isPastStatus(item.status);

/** the ids the one «قدیمی» rule gives (decisionGraph.needsReview) */
export type Reviews = { has: (id: string) => boolean };
type Marked = { id?: string; status: ContextStatus; reviewMark?: true };

/** «قدیمی»: a truth that needs a look. `reviews` decides when it is given; without it (a sample view) only the hand-made mark is known */
export const isStale = (o: Marked, reviews?: Reviews): boolean =>
  o.status === 'Confirmed' && (reviews ? !!o.id && reviews.has(o.id) : !!o.reviewMark);

/** truth with nothing to look at first: the only thing a model may be told as fact. (`isStale` truth still holds, §۹۳; it is left out of requests until she answers) */
export const isSettled = (o: Marked, reviews?: Reviews): boolean => o.status === 'Confirmed' && !isStale(o, reviews);

/** the state an item is shown as */
export const stateOf = (o: Marked, reviews?: Reviews): ContextState => (isStale(o, reviews) ? 'Needs Review' : o.status);

/** a status word from a stored row, a change record or an import → what the item is, and its mark */
export const readStatus = (word: unknown): Pick<ContextObject, 'status' | 'reviewMark'> =>
  word === 'Needs Review' ? { status: 'Confirmed', reviewMark: true } : { status: word as ContextStatus };

/** …and back: the word a row and the change history keep, unchanged from what older data has */
export const storedStatus = (o: { status: ContextStatus; reviewMark?: true }): ContextState => (o.reviewMark && o.status === 'Confirmed' ? 'Needs Review' : o.status);
