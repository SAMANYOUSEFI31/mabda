/**
 * Assumptions and decision records — what a model may be told, and what it must NOT take as fact.
 *
 *  • an assumption is a THOUGHT (docs/current/product/product-scope.md → «هویت بخش‌ها»: «فکر» is what is not settled yet; decisions §۵۸). It
 *    has two states: raw, and «رویش کار می‌کنم» (`workingSince`, with a review date). Only a working one reaches the engines,
 *    and it reaches them through ONE view, `assumptionAsContext`: a Fact flagged `assumption`, which no engine ever counts as
 *    knowledge. So the pack, the contradiction finder and Context Replay keep the one rule they already had for it
 *  • it travels to a model only in its own labelled section, with an explicit instruction
 *  • a Decision's record keeps the options that were weighed; the rejected ones go to the model so it does not propose
 *    them again
 *  • due dates (`reviewBy`, `record.reviewOn`) are derived — nothing is scheduled or sent
 * Pure.
 */

import { tehranDay } from './tehranDate';
import type { ContextChange, ContextObject, Thought } from '../types';
import { isActiveContext } from './contextStatus';
import { guessTitle } from './knowledgeGuess';
import { formatNumber } from '../ui/format';

export const ASSUMPTION_RULE = 'این‌ها فرض‌اند، نه واقعیت. آن‌ها را واقعیت نگیر و چیزی را بر پایه‌شان قطعی ننویس؛ اگر لازم شد، صریح بگو «بر پایهٔ فرض …».';
export const REJECTED_RULE = 'این گزینه‌ها بررسی و رد شده‌اند. دوباره پیشنهادشان نکن مگر کاربر خودش بخواهد.';

export const isAssumption = (o: Pick<ContextObject, 'assumption' | 'status'>) => o.assumption === true && isActiveContext(o);

export interface RejectedOption { objectId: string; objectTitle: string; title: string; reason: string }
/** options that were weighed and rejected, from live Decisions (a superseded decision's rejections are history, not a rule) */
export function rejectedOptions(objects: ContextObject[]): RejectedOption[] {
  const out: RejectedOption[] = [];
  for (const o of objects) {
    if (o.type !== 'Decision' || !isActiveContext(o) || o.status === 'Proposed') continue;
    for (const opt of o.record?.options ?? []) if (opt.rejectedReason) out.push({ objectId: o.id, objectTitle: o.title, title: opt.title, reason: opt.rejectedReason });
  }
  return out;
}

// «today» is the Tehran day (tehranDate.ts): a date due today is due from 00:00 in Tehran, not from 03:30
const today = (now: Date | string | number) => tehranDay(now);

type ThoughtState = Pick<Thought, 'kind' | 'status' | 'workingSince'>;
/** «رویش کار می‌کنم»: an open assumption the person works on */
export const isWorkingAssumption = (t: ThoughtState) => reliedOn(t) && t.status === 'open';
/** requests are built on it: it leaves by its review («غلط بود»، «دیگر رویش کار نمی‌کنم»), never by «کنار گذاشتن», alone or with others */
export const reliedOn = (t: { kind?: string | null; workingSince?: string }) => t.kind === 'assumption' && !!t.workingSince;
/** an assumption that was worked on and then reviewed: «درست بود» (it became a fact) or «غلط بود» */
const isReviewedAssumption = (t: ThoughtState) => t.kind === 'assumption' && t.status === 'resolved' && !!t.workingSince;

/**
 * The engines' view of a working assumption: the same id (an output that carried it keeps pointing at it), the thought's version,
 * its section and review date, and the flag that makes every engine treat it as «فرض، نه واقعیت». A reviewed one is shown as
 * what happened to it, for Context Replay only: «درست بود» = replaced by the fact it became; «غلط بود» = put away.
 */
export function assumptionAsContext(t: Thought): ContextObject {
  const closed = t.status === 'resolved';
  return {
    id: t.id, workspaceId: t.workspaceId, type: 'Fact',
    status: !closed ? 'Confirmed' : t.resolvedObjectId ? 'Superseded' : 'Archived',
    ...(closed && t.resolvedObjectId ? { supersededById: t.resolvedObjectId } : {}),
    provenance: 'User Input', title: guessTitle(t.text), content: t.text, nodeId: t.nodeId, version: t.version ?? 1,
    assumption: true, ...(t.reviewBy ? { reviewBy: t.reviewBy } : {}), ...(t.facets ? { facets: t.facets } : {}),
    source: { kind: 'user', thoughtId: t.id, at: t.workingSince ?? t.createdAt },
    createdAt: t.createdAt, updatedAt: t.updatedAt,
  };
}

/**
 * What the engines read: the truth plus the working assumptions (flagged). `reviewed: true` adds the ones already reviewed, as
 * replaced / put away — for Context Replay, so an output that carried an assumption says it is no longer current. One that was
 * neither (the fact it became was erased for good) is left out: the output then says the item is gone.
 */
export function withAssumptions(objects: ContextObject[], thoughts: Thought[] | undefined, opts: { reviewed?: boolean } = {}): ContextObject[] {
  const extra = (thoughts ?? []).filter((t) => isWorkingAssumption(t) || (opts.reviewed && isReviewedAssumption(t) && (!!t.resolvedObjectId || !!t.refutedAt)));
  if (!extra.length) return objects;
  const ids = new Set(objects.map((o) => o.id));
  return [...objects, ...extra.filter((t) => !ids.has(t.id)).map(assumptionAsContext)];
}

/**
 * «از چه ساخته شد»: what an output rests on, said as it is. An assumption is carried as a Fact flagged `assumption`
 * (assumptionAsContext), so counting every item as «حقیقت» called an assumption a truth.
 */
export function builtFromSentence(items: Array<Pick<ContextObject, 'assumption'>>): string {
  const m = items.filter((o) => o.assumption === true).length;
  const n = items.length - m;
  if (!m) return `بر پایهٔ ${formatNumber(n)} مورد ساخته شد.`;
  if (!n) return `بر پایهٔ ${formatNumber(m)} فرض ساخته شد.`;
  return `بر پایهٔ ${formatNumber(n)} مورد و ${formatNumber(m)} فرض ساخته شد.`;
}

/** open thoughts, of any kind, whose review day has come (inclusive; decisions §۱۲۴) — «منتظر تو» on Home and the line above «فکر» */
export function thoughtsDue(thoughts: Thought[], now: Date | string | number): Thought[] {
  const t = today(now);
  return thoughts.filter((x) => x.status === 'open' && !!x.reviewBy && x.reviewBy <= t).sort((a, b) => a.reviewBy!.localeCompare(b.reviewBy!) || a.id.localeCompare(b.id));
}

/** the day a decision asks «نتیجه چه شد؟»: hers, or the day its number was expected by */
export const outcomeDay = (o: Pick<ContextObject, 'record'>): string | undefined => o.record?.reviewOn ?? o.record?.metricExpectation?.by;
/** decisions whose «look back» date (or the date of their metric expectation) has come and whose outcome nobody has written down yet */
export function decisionsDue(objects: ContextObject[], changes: Pick<ContextChange, 'objectId' | 'kind' | 'at'>[], now: Date | string | number): ContextObject[] {
  const t = today(now);
  const noted = new Set(changes.filter((c) => c.kind === 'outcome_noted').map((c) => c.objectId));
  return objects.filter((o) => o.type === 'Decision' && o.status === 'Confirmed' && !!outcomeDay(o) && outcomeDay(o)! <= t && !noted.has(o.id)).sort((a, b) => outcomeDay(a)!.localeCompare(outcomeDay(b)!) || a.id.localeCompare(b.id));
}

/**
 * The next look at something the user could not judge yet — «هنوز زود است» on a decision's look-back, «هنوز فرض است» on an
 * assumption's review: how many days until the next look (decisions §۵۱).
 * Principle: the next look comes when there can be NEW EVIDENCE, not after a fixed number.
 *  • tied to a metric: two more numbers at its cadence (one number is a point; two give a direction) — 14 days weekly, 60 monthly
 *  • no metric: the user's own horizon — the wait they set the LAST time this date was set (that moment → the review date), kept in a
 *    sane band (a week at least, so it is not asked again tomorrow; a quarter at most, so it is not forgotten). Counted from the
 *    last look, not from when the item was written: an item written a year ago with a review in a month means «a month»
 *  • nothing to go on: 30 days
 * The new date is always counted from today, the look that just happened. For a monitor the date stands for «two numbers have
 * come»: numbers come at the monitor's cadence (Home asks for each one), so the date is where they are expected; when they have
 * not come, the look still happens and shows that the evidence is missing, which is itself worth seeing.
 */
export const TOO_EARLY_MIN_DAYS = 7;
export const TOO_EARLY_MAX_DAYS = 90;
/** when the review date of an item was last set: the latest change that wrote it, else when the item was written */
const reviewOnOf = (r: unknown) => (typeof r === 'object' && r !== null ? (r as { reviewOn?: unknown }).reviewOn : undefined);
export const lastLookAt = (o: Pick<ContextObject, 'id' | 'createdAt'>, changes: Array<Pick<ContextChange, 'objectId' | 'at' | 'after'> & { before?: Record<string, unknown> }>): string => {
  // a change that wrote the date: `reviewBy`, or a record whose `reviewOn` differs from before (editing a decision's options is not a look)
  const set = changes.filter((c) => c.objectId === o.id && c.after && ('reviewBy' in c.after || ('record' in c.after && reviewOnOf(c.after.record) !== undefined && reviewOnOf(c.after.record) !== reviewOnOf(c.before?.record))));
  return set.reduce((m, c) => (c.at > m ? c.at : m), '') || o.createdAt;
};
export const nextLookDays = (input: { cadence?: 'week' | 'month'; decidedAt?: string; reviewOn?: string }): number => {
  if (input.cadence) return input.cadence === 'week' ? 14 : 60;
  const from = input.decidedAt ? Date.parse(input.decidedAt.slice(0, 10)) : NaN;
  const to = input.reviewOn ? Date.parse(input.reviewOn.slice(0, 10)) : NaN;
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return 30;
  const horizon = Math.round((to - from) / 86_400_000);
  return Math.min(TOO_EARLY_MAX_DAYS, Math.max(TOO_EARLY_MIN_DAYS, horizon));
};
/** «هنوز زود است» on a thought: from the last time its date was set (or since it was written) to the date */
export const thoughtNextLookDays = (t: Pick<Thought, 'workingSince' | 'reviewBy'>, lastSetAt?: string): number =>
  nextLookDays({ decidedAt: lastSetAt ?? t.workingSince, reviewOn: t.reviewBy });

/** «هنوز زود است» (a decision's look-back) */
export const tooEarlyWaitDays = nextLookDays;
