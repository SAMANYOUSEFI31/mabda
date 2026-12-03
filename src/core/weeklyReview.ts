/**
 * The weekly review («این هفته», ~5 minutes): three sections in a fixed order — what changed, what needs a review, which
 * decisions wait — each with one-click actions in the UI. Pure: it only gathers what the other engines already derive.
 * Nothing here notifies anyone; `reviewDue` only drives a quiet marker in the attention panel.
 */

import type { ContextChange, ContextObject, ContextRelationship, GeneratedDeliverable, Thought, TreeNode, WorkstreamSpec } from '../types';
import { orderWaitingByStructure } from './decisionOrder';
import { buildChangeDigest, DEFAULT_DAYS } from './changeDigest';
import type { Digest } from './changeDigest';
import { calculateReadinessAndGaps } from './contextEngine';
import { needsReview, planDecisions, waitingDecisions } from './decisionGraph';
import type { ReviewNeed, WaitingDecisions } from './decisionGraph';
import { assumptionsDue, decisionsDue } from './assumptions';
import { addDays, daysBetween, tehranDay, tehranDayStart } from './tehranDate';
import { formatNumber } from '../ui/format';


export interface WeeklyReviewData {
  digest: Digest;
  /** objects whose dependency changed after they were last written or reviewed */
  reviews: Array<{ object: ContextObject; need: ReviewNeed; dependencyTitles: string[] }>;
  waiting: WaitingDecisions;
  /** decision id → how many waiting decisions of its sub-sections follow it (only when the tree is given; display order only) */
  structure: Record<string, number>;
  /** assumptions whose review date has come, and decisions that ask «نتیجه چه شد؟» */
  due: { assumptions: Thought[]; decisions: ContextObject[] };
  /** how many items the three sections hold in total (what the review is about) */
  total: number;
  /** where «what changed» starts (reviewWindowStart): the review says this day, never «this week», since it is rarely exactly a week */
  from: string;
  /** never reviewed yet: `from` is the day the space was made */
  fromStart: boolean;
}

/**
 * where «what changed» starts: the last review itself (nothing seen in it comes back, nothing after it is missed), or, before
 * the first review, the day the space was made (`since`): a first review ten days in showed only the last seven and said «nothing
 * changed» about the first days' work. Without either, the start of the Tehran day a week ago (calendar days, not 7×24 h)
 */
export function reviewWindowStart(lastAt: string | null | undefined, now: Date = new Date(), since?: string | null): string {
  return lastAt ?? (since ? tehranDayStart(tehranDay(since)) : tehranDayStart(addDays(tehranDay(now), -DEFAULT_DAYS)));
}

export function buildWeeklyReview(input: { objects: ContextObject[]; thoughts?: Thought[]; relationships: ContextRelationship[]; changes: ContextChange[]; deliverables: GeneratedDeliverable[]; now?: Date; nodes?: TreeNode[]; lastReviewAt?: string | null; /** when the space was made */ since?: string | null }): WeeklyReviewData {
  const from = reviewWindowStart(input.lastReviewAt, input.now ?? new Date(), input.since);
  const digest = buildChangeDigest({ changes: input.changes, objects: input.objects, relationships: input.relationships, deliverables: input.deliverables, nodes: input.nodes, now: input.now, days: DEFAULT_DAYS, since: from });
  const byId = new Map(input.objects.map((o) => [o.id, o]));
  const reviews = [...needsReview(input.objects, input.relationships, input.changes)]
    .filter(([id]) => byId.has(id))
    .map(([id, need]) => ({ object: byId.get(id)!, need, dependencyTitles: need.changedDependencies.map((d) => byId.get(d.id)?.title ?? d.id) }))
    .sort((a, b) => b.need.since.localeCompare(a.need.since) || a.object.id.localeCompare(b.object.id));
  const plan = planDecisions(input.objects, input.relationships);
  const ordered = input.nodes ? orderWaitingByStructure(waitingDecisions(plan), plan, input.objects, input.nodes) : undefined;
  const waiting = ordered?.waiting ?? waitingDecisions(plan);
  const structure = Object.fromEntries([...(ordered?.below ?? [])].map(([id, b]) => [id, b.length]));
  const now = input.now ?? new Date();
  const due = { assumptions: assumptionsDue(input.thoughts ?? [], now), decisions: decisionsDue(input.objects, input.changes, now) };
  return { from, fromStart: !input.lastReviewAt && !!input.since, digest, reviews, waiting, structure, due, total: digest.total + reviews.length + waiting.ready.length + waiting.blocked.length + waiting.concurrent.length + due.assumptions.length + due.decisions.length };
}

/**
 * a quiet «it is time» marker: a week since the last review AND something to look at. A week is counted in Tehran
 * calendar days (Saturday 23:30 → the next Saturday morning is a week), not in milliseconds. Never reviewed: a week since the space
 * was made (`since`), so a space made five minutes ago never asks for «بازبینی هفتگی» after its first truth.
 */
export function reviewDue(lastAt: string | null | undefined, data: Pick<WeeklyReviewData, 'total'>, now: Date = new Date(), since?: string | null): boolean {
  if (data.total === 0) return false;
  const from = lastAt || since;
  if (!from) return true;
  return daysBetween(tehranDay(from), tehranDay(now)) >= DEFAULT_DAYS;
}

export interface WorkstreamReadiness { specId: string; title: string; score: number; status: 'ready' | 'needs_work' | 'blocked'; missing: number }

/** «آمادگی برای هر جریان کار» — the deterministic readiness of every workstream (never a model's opinion) */
export function readinessPerWorkstream(specs: WorkstreamSpec[], objects: ContextObject[], relationships: ContextRelationship[], changes?: ContextChange[]): WorkstreamReadiness[] {
  const reviews = changes ? needsReview(objects, relationships, changes) : undefined; // the one «قدیمی»
  return specs.map((s) => {
    const r = calculateReadinessAndGaps(s, objects, relationships, {}, Date.now(), reviews);
    return { specId: s.id, title: s.title, score: r.score, status: r.status, missing: r.gaps.filter((g) => g.importance === 'required').length };
  });
}

/** how many outputs were built from this object (any version) — «چون این را تأیید کردی، N خروجی از آن استفاده می‌کنند» */
export function outputsUsing(objectId: string, deliverables: Array<Pick<GeneratedDeliverable, 'usedContext'>>): number {
  return deliverables.filter((d) => (d.usedContext ?? []).some((u) => u.id === objectId)).length;
}

/** the sentence that closes an acceptance; empty when no output uses the object */
export function acceptanceSentence(title: string, uses: number, fa: (n: number) => string): string {
  return uses > 0 ? `چون «${title}» را تأیید کردی، ${fa(uses)} خروجی تو از آن استفاده می‌کنند.` : '';
}

/**
 * The summary line of «این هفته»: everything she did in it counts, not only accepting and confirming (a due item she answered and a
 * number she recorded are changes too; before, a review of only those said «چیزی را تغییر ندادی»).
 */
export function weeklySummaryText(done: { accepted: number; due: number; numbers: number; outputs: number }): string {
  const parts = [
    done.accepted ? `${formatNumber(done.accepted)} مورد را پذیرفتی یا تأیید کردی` : '',
    done.due ? `به ${formatNumber(done.due)} سررسید جواب دادی` : '',
    done.numbers ? `${formatNumber(done.numbers)} عدد ثبت کردی` : '',
  ].filter(Boolean);
  if (!parts.length) return 'در این بازبینی چیزی را عوض نکردی؛ همه‌چیز همان‌طور ماند.';
  const list = parts.length > 1 ? `${parts.slice(0, -1).join('، ')} و ${parts[parts.length - 1]}` : parts[0];
  return `در این بازبینی ${list}.${done.accepted && done.outputs ? ` چون این موارد را تأیید کردی، ${formatNumber(done.outputs)} خروجی تو از آن‌ها استفاده می‌کنند.` : ''}`;
}
