/**
 * What closes a question or an open decision: its answer, never the question itself (decisions §۱۷۲). A question sent to «مبنا» as it
 * stood became a confirmed fact that says «…؟» and went into every request as something settled. Pure, one place: the server asks it
 * at the one door every thought goes through, the screens ask it to know which form to open and what a closed thought may say.
 */
import type { ContextObject, Thought } from '../types';
import { persianFold } from './persianFold';

type Kind = Thought['kind'];
/** the two kinds that ask for something; an idea, or a thought with no kind, says it itself. Never read from the words («…؟») */
export const needsAnswer = (kind: Kind | undefined): kind is 'question' | 'open_decision' => kind === 'question' || kind === 'open_decision';

const wordsOf = (t: string): string => (persianFold(t).match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');
/** it says something, and that is not the question again (its signs and spaces aside) */
export const isAnswer = (question: string, text: string): boolean => !!wordsOf(text) && wordsOf(text) !== wordsOf(question);

export const NEEDS_ANSWER_FA: Record<'question' | 'open_decision', string> = {
  question: 'سؤال با جوابش به مبنا می‌رود. جواب را بنویس.',
  open_decision: 'تصمیم باز با تصمیمی که گرفتی به مبنا می‌رود. آن را بنویس.',
};

/** the question this item answers, when it was stored as an answer; an item from before §۱۷۲ says nothing */
export const questionOf = (o: Pick<ContextObject, 'source'>): string | undefined => (o.source?.asked ? o.source.quote?.trim() || undefined : undefined);

/**
 * The answer a closed question got, as it stands today: the item it became, or the one that has replaced it since. Nothing for a
 * question that went to «مبنا» without one, and nothing when the answer is archived (it no longer holds).
 */
export function answerOf(thought: { resolvedObjectId?: string }, objects: readonly ContextObject[]): ContextObject | undefined {
  const byId = new Map(objects.map((o) => [o.id, o]));
  let o = thought.resolvedObjectId ? byId.get(thought.resolvedObjectId) : undefined;
  if (!o || !questionOf(o)) return undefined;
  for (const seen = new Set<string>(); o?.status === 'Superseded' && o.supersededById && !seen.has(o.id);) { seen.add(o.id); o = byId.get(o.supersededById); }
  return o && (o.status === 'Confirmed' || o.status === 'Proposed') ? o : undefined;
}
