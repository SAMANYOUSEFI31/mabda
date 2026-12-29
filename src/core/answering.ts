/**
 * What closes a question or an open decision: its answer, never the question itself (decisions §۱۷۲). A question sent to «مبنا» as it
 * stood became a confirmed fact that says «…؟» and went into every request as something settled. Pure, one place: the server asks it
 * at the one door every thought goes through, the screens ask it to know which form to open and what a closed thought may say.
 */
import type { ContextObject, Thought } from '../types';
import { nowMs } from './clock';
import { isStale } from './contextStatus';
import type { Reviews } from './contextStatus';
import { persianFold } from './persianFold';
import { isExpired } from './validity';

type Kind = Thought['kind'];
/** the two kinds that ask for something; an idea, or a thought with no kind, says it itself. Never read from the words («…؟») */
export const needsAnswer = (kind: Kind | undefined): kind is 'question' | 'open_decision' => kind === 'question' || kind === 'open_decision';

const wordsOf = (t: string): string => (persianFold(t).match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');
/** it says something, and that is not the question again (its signs and spaces aside) */
export const isAnswer = (question: string, text: string): boolean => !!wordsOf(text) && wordsOf(text) !== wordsOf(question);

const WHAT: Record<'question' | 'open_decision', [string, string]> = { question: ['سؤال با جوابش', 'جواب'], open_decision: ['تصمیم باز با تصمیمی که گرفتی', 'تصمیم'] };
/** why it was refused, and what to do. With nothing written, only a page older than §۱۷۲ asks: it has no place for the answer until it is loaded again */
export const askAnswer = (kind: 'question' | 'open_decision', text: string): string => {
  const [whole, answer] = WHAT[kind];
  return wordsOf(text) ? `این متن همان ${kind === 'question' ? 'سؤال' : 'پرسش'} است. به‌جایش ${answer} را بنویس.` : `${whole} به مبنا می‌رود. صفحه را تازه کن و «به مبنا» را دوباره بزن تا ${answer} را بنویسی. فکرت سر جایش است.`;
};

/** the question this item answers, when it was stored as an answer; an item from before §۱۷۲ says nothing */
export const questionOf = (o: Pick<ContextObject, 'source'>): string | undefined => (o.source?.asked ? o.source.quote?.trim() || undefined : undefined);

/** `holds`: its text stands today (`item` is what it is now, or what she put in its place) · otherwise why no text is shown */
export type Answer = { item: ContextObject; how: 'holds' | 'stale' | 'waits' | 'archived' | 'expired' };

/**
 * The answer a closed question got, as it stands today: the item it became, or the one that has replaced it since. Nothing for a
 * question that went to «مبنا» without one, or whose answer was erased; one that is archived or past its date says that, not its words.
 */
export function answerOf(thought: { resolvedObjectId?: string }, objects: readonly ContextObject[], reviews?: Reviews, now: Date | string | number = nowMs()): Answer | undefined {
  const byId = new Map(objects.map((o) => [o.id, o]));
  let o = thought.resolvedObjectId ? byId.get(thought.resolvedObjectId) : undefined;
  if (!o || !questionOf(o)) return undefined;
  for (const seen = new Set<string>(); o?.status === 'Superseded' && o.supersededById && !seen.has(o.id);) { seen.add(o.id); o = byId.get(o.supersededById); }
  if (!o || o.status === 'Superseded') return undefined;
  return { item: o, how: o.status === 'Archived' ? 'archived' : isExpired(o, now) ? 'expired' : o.status === 'Proposed' ? 'waits' : isStale(o, reviews) ? 'stale' : 'holds' };
}
