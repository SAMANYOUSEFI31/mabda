/**
 * «در این فضا»: one count of the space, in the words of the knowledge states (content.md واژه‌نامه; meaning-map.md), by the SAME
 * rule that draws each item's nuqta (displayState.ts): an item is counted once, under the state the tree shows it in. So a truth
 * that two of her sentences disagree on is «تناقض» here as it is in the tree, one whose base changed is «قدیمی» (the one
 * definition: decisionGraph.needsReview), and one whose «معتبر تا» has passed is no longer «حقیقت» (validity.ts: no engine uses it).
 * Home and «منبع حقیقت» both read their numbers from here, so the same thing is never called by two words or counted two ways. Pure.
 */

import { isActiveContext } from './contextStatus';
import { nowDate } from './clock';
import type { ContextObject } from '../types';
import { displayState } from './displayState';
import { isExpired } from './validity';

export interface SpaceTally {
  /** valid confirmed knowledge that nothing is wrong with (a confirmed assumption is truth too: it is used, in its own «فرض» part) */
  truth: number;
  /** every approved item in «مبنا», whatever state its nuqta shows (in a conflict, «قدیمی»): Home's one count of «مبنا» now that
   *  conflicts, «قدیمی» and suggestions are counted by the groups of «منتظر تو» (decisions §۸۳). Not suggestions, not expired */
  inMabna: number;
  /** things that disagree, counted as «فکر» and Home count them: one per thing to decide (contradictionGroups.ts), not one per item */
  conflict: number;
  /** confirmed knowledge that needs a look («قدیمی»): something it rests on changed, or it was marked */
  stale: number;
  /** suggestions waiting for a yes */
  proposed: number;
  /** open thoughts (every kind) */
  thoughts: number;
}

const live = (o: Pick<ContextObject, 'status' | 'sample'>) => isActiveContext(o) && !o.sample;

export function spaceTally(
  objects: Array<Pick<ContextObject, 'id' | 'status' | 'sample' | 'validUntil'>>,
  openThoughts: number,
  opts: { reviews?: { has: (id: string) => boolean }; partners?: Map<string, unknown>; conflictGroups?: number; now?: Date | string | number } = {},
): SpaceTally {
  const mine = objects.filter(live);
  const now = opts.now ?? nowDate();
  const state = (o: (typeof mine)[number]) => displayState(o, opts.partners, opts.reviews, now);
  return {
    truth: mine.filter((o) => state(o) === 'truth' && o.status !== 'Proposed' && !isExpired(o, now)).length,
    inMabna: mine.filter((o) => o.status !== 'Proposed' && !isExpired(o, now)).length,
    conflict: Math.max(0, opts.conflictGroups ?? 0),
    stale: mine.filter((o) => state(o) === 'stale').length,
    proposed: mine.filter((o) => state(o) === 'proposed').length,
    thoughts: Math.max(0, openThoughts),
  };
}
