/**
 * Decision graph (docs/current/engineering/data-model.md → Relation `depends_on`). Pure: active objects + `depends_on` relations (+ the change log).
 * `A depends_on B` = relationship { sourceId: A, targetId: B }: A rests on B.
 *
 *  • planDecisions   — layers of an order (what is ready, what is blocked) and «concurrent decisions» (cycles are not errors)
 *  • dependentsOf    — transitive dependents of an object
 *  • needsReview     — THE one definition of «قدیمی» (a truth that needs a look), read by every count and list (Home, the
 *                      margin, «فکر», the tree, the weekly review): a dependent whose (transitive) dependency changed after it
 *                      was last written or reviewed, unless an item between them answered that change, OR one whose stored status is «Needs Review» (older data, samples, an
 *                      import). «هنوز درست است» / «پذیرفتن بدون تغییر» writes a `review_accepted` Change, which clears both
 */

import type { ContextChange, ContextObject, ContextRelationship } from '../types';
import { isBaselineChange, isContentChange } from './changeLog';
import { stronglyConnected } from './graphAlgo';
import { isActiveContext } from './contextStatus';
import { isExpired } from './validity';
import { isRecordOfEvent } from './kinds';
import { joinNames } from './said';

export interface DepEdge { from: string; to: string }

/** `depends_on` edges between ACTIVE objects (no duplicates; self-loops count as a one-member cycle) */
export function dependencyEdges(objects: ContextObject[], relationships: ContextRelationship[]): DepEdge[] {
  const active = new Set(objects.filter(isActiveContext).map((o) => o.id));
  const seen = new Set<string>();
  const out: DepEdge[] = [];
  for (const r of relationships) {
    if (r.type !== 'depends_on' || !active.has(r.sourceId) || !active.has(r.targetId)) continue;
    const k = `${r.sourceId}>${r.targetId}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ from: r.sourceId, to: r.targetId });
  }
  return out;
}

export type UnitState = 'done' | 'ready' | 'blocked';
export interface DecisionUnit {
  /** one object, or the members of a cycle */
  ids: string[];
  /** a cycle (or self-loop): decide these together */
  concurrent: boolean;
  /** done = all members Confirmed · blocked = something it depends on is not Confirmed yet · ready = its inputs are Confirmed */
  state: UnitState;
  /** what it waits for: the unconfirmed members of every OPEN unit it rests on. A unit is settled only as a whole, so resting on a
   *  confirmed member of a concurrent unit that is still open is waiting too (that member can still change with the others) */
  blockedBy: string[];
  /** open units only: its step in the order of what is left (0 = can be decided now; n = after step n-1). Done units have none */
  stage?: number;
}
export interface DecisionPlan {
  /** layer 0 depends on nothing (outside itself); layer n depends on layers < n. Only objects with at least one `depends_on` edge appear. */
  layers: DecisionUnit[][];
  /** the concurrent units (also present in `layers`) */
  groups: string[][];
}

export function planDecisions(objects: ContextObject[], relationships: ContextRelationship[]): DecisionPlan {
  const edges = dependencyEdges(objects, relationships);
  const byId = new Map(objects.map((o) => [o.id, o]));
  const deps = new Map<string, string[]>();
  const ids = new Set<string>();
  for (const e of edges) { ids.add(e.from); ids.add(e.to); deps.set(e.from, [...(deps.get(e.from) ?? []), e.to]); }
  const sorted = [...ids].sort();
  // members in the order of their bond (a ring reads as a ring, A → B → C), the same order every surface shows (unitBonds)
  const comps = stronglyConnected(sorted, deps).map((c) => (c.length > 1 ? bondOrder(c, deps) : c));
  const compOf = new Map<string, number>();
  comps.forEach((c, i) => c.forEach((id) => compOf.set(id, i)));
  const selfLoop = new Set(edges.filter((e) => e.from === e.to).map((e) => e.from));

  const outside = comps.map((c, i) => [...new Set(c.flatMap((id) => deps.get(id) ?? []).filter((d) => compOf.get(d) !== i))].sort());
  const level = new Map<number, number>();
  const levelOf = (i: number): number => {
    if (level.has(i)) return level.get(i)!;
    level.set(i, 0); // the condensation is a DAG; this only guards against surprises
    const l = outside[i].length ? 1 + Math.max(...outside[i].map((d) => levelOf(compOf.get(d)!))) : 0;
    level.set(i, l);
    return l;
  };

  // a unit is decided as a whole: done only when every member is Confirmed, and what rests on any member of an open unit waits for it
  const done = comps.map((c) => c.every((id) => byId.get(id)?.status === 'Confirmed'));
  const dependsOnComps = outside.map((ds) => [...new Set(ds.map((d) => compOf.get(d)!))]);
  const openDeps = dependsOnComps.map((cs) => cs.filter((j) => !done[j]));
  // the step among what remains: the longest chain of OPEN units below it (settled ones are not steps any more)
  const stage = new Map<number, number>();
  const stageOf = (i: number): number => {
    if (stage.has(i)) return stage.get(i)!;
    stage.set(i, 0);
    const s = openDeps[i].length ? 1 + Math.max(...openDeps[i].map(stageOf)) : 0;
    stage.set(i, s);
    return s;
  };
  const layers: DecisionUnit[][] = [];
  comps.forEach((c, i) => {
    const blockedBy = [...new Set(openDeps[i].flatMap((j) => comps[j].filter((id) => byId.get(id)?.status !== 'Confirmed')))].sort();
    const unit: DecisionUnit = { ids: c, concurrent: c.length > 1 || selfLoop.has(c[0]), state: done[i] ? 'done' : blockedBy.length ? 'blocked' : 'ready', blockedBy, ...(done[i] ? {} : { stage: stageOf(i) }) };
    const l = levelOf(i);
    (layers[l] ??= []).push(unit);
  });
  layers.forEach((l) => l.sort((a, b) => [...a.ids].sort()[0].localeCompare([...b.ids].sort()[0])));
  return { layers, groups: layers.flat().filter((u) => u.concurrent).map((u) => u.ids) };
}

/** every object that rests (directly or through others) on `id`, nearest first; cycle-safe; never includes `id` */
export function dependentsOf(id: string, relationships: ContextRelationship[], objects?: ContextObject[]): string[] {
  const rev = new Map<string, string[]>();
  const active = objects ? new Set(objects.filter(isActiveContext).map((o) => o.id)) : null;
  for (const r of relationships) {
    if (r.type !== 'depends_on' || (active && (!active.has(r.sourceId) || !active.has(r.targetId)))) continue;
    rev.set(r.targetId, [...(rev.get(r.targetId) ?? []), r.sourceId]);
  }
  const seen = new Set<string>([id]);
  const out: string[] = [];
  let frontier = [id];
  while (frontier.length) {
    const next: string[] = [];
    for (const f of frontier) for (const d of (rev.get(f) ?? []).slice().sort()) if (!seen.has(d)) { seen.add(d); out.push(d); next.push(d); }
    frontier = next;
  }
  return out;
}

export interface ReviewNeed {
  /** objects it depends on (transitively) that changed after it was last written or reviewed; `via` = the items between, on the
   *  shortest path (absent when it depends on it directly), so a sentence naming a far change can say why it concerns this one */
  changedDependencies: Array<{ id: string; at: string; via?: string[] }>;
  /** when the newest of those changes happened */
  since: string;
  /** when it was last written or reviewed: what changed in a dependency is measured from here (dependencyChange) */
  baseline?: string;
  /** every change here reaches it through an item that is itself «قدیمی» for it: those items (askedReviews) */
  behind?: string[];
  /** its stored status says «Needs Review» (not derived from a dependency): when that was set, and the reason given then */
  marked?: { at: string; reason?: string };
}

/** THE review state («قدیمی»). Superseded/Archived dependencies still count (their replacement is exactly what changed). */
/*  An item whose «معتبر تا» has passed is not asked about: it is «گذشته» (displayState) and waits in Home's own «اعتبار گذشته» row;
 *  counting it here too made one item «قدیمی» and «گذشته» at once. */
export function needsReview(objects: ContextObject[], relationships: ContextRelationship[], changes: ContextChange[], now: Date | string | number = Date.now()): Map<string, ReviewNeed> {
  const deps = new Map<string, string[]>();
  // a suggestion (Proposed) is not truth: a relation to one — however it was drawn — neither flags nor is flagged
  const proposed = new Set(objects.filter((o) => o.status === 'Proposed').map((o) => o.id));
  for (const r of relationships) if (r.type === 'depends_on' && !proposed.has(r.sourceId) && !proposed.has(r.targetId)) deps.set(r.sourceId, [...(deps.get(r.sourceId) ?? []), r.targetId]);
  const latest = (pred: (c: ContextChange) => boolean) => {
    const m = new Map<string, string>();
    for (const c of changes) if (pred(c) && (m.get(c.objectId) ?? '') < c.at) m.set(c.objectId, c.at);
    return m;
  };
  const contentAt = latest(isContentChange);
  const baselineAt = latest(isBaselineChange);
  // the stored «Needs Review»: when it was set (and why). A `review_accepted` after it clears it, even where the stored status was
  // never put back (before the server did that, «هنوز درست است» left the card in «فکر» for ever)
  const markedAt = new Map<string, { at: string; reason?: string }>();
  for (const c of changes) {
    if ((c.after as { status?: string } | undefined)?.status !== 'Needs Review') continue;
    if ((markedAt.get(c.objectId)?.at ?? '') < c.at) markedAt.set(c.objectId, { at: c.at, ...(c.reason?.trim() ? { reason: c.reason.trim() } : {}) });
  }
  const acceptedAt = latest((c) => c.kind === 'review_accepted');
  const byId = new Map(objects.map((o) => [o.id, o]));
  const baseOf = (o: ContextObject) => baselineAt.get(o.id) ?? o.createdAt ?? '';
  const current = (o: ContextObject) => (o.status === 'Confirmed' || o.status === 'Needs Review') && !isExpired(o, now);
  // an observation records what happened that day: a change in what it rests on does not make it stale (only her own mark does), but
  // it passes on to what rests on the observation, as through any item that is never asked (a replaced or expired one)
  const asked = (o: ContextObject) => current(o) && !isRecordOfEvent(o.type);
  // from each changed item out to what rests on it, breadth first (so `via` is a shortest path). A change goes THROUGH an item only
  // while that item has not answered it: once she kept it («هنوز درست است») or rewrote it after the change, what rests on it rests on
  // that answer. Kept: nothing below it changed. Rewritten: that is its own change, and those below are asked about it (decisions §۱۰۹)
  const dependents = new Map<string, string[]>();
  for (const [from, tos] of deps) for (const to of new Set(tos)) dependents.set(to, [...(dependents.get(to) ?? []), from]);
  type Hit = ReviewNeed['changedDependencies'][number];
  const hits = new Map<string, Hit[]>();
  for (const [id, at] of contentAt) {
    const via = new Map<string, string[]>([[id, []]]);
    const queue = [id];
    for (let i = 0; i < queue.length; i++) {
      for (const d of dependents.get(queue[i]) ?? []) {
        const o = byId.get(d);
        if (via.has(d) || !o || baseOf(o) >= at) continue;
        const path = queue[i] === id ? [] : [queue[i], ...via.get(queue[i])!];
        via.set(d, path);
        queue.push(d);
        if (asked(o)) hits.set(d, [...(hits.get(d) ?? []), path.length ? { id, at, via: path } : { id, at }]);
      }
    }
  }
  const out = new Map<string, ReviewNeed>();
  for (const y of objects) {
    if (!current(y)) continue;
    const mark = y.status === 'Needs Review' ? markedAt.get(y.id) ?? { at: y.updatedAt ?? y.createdAt ?? '' } : undefined;
    const marked = mark && !((acceptedAt.get(y.id) ?? '') > mark.at) ? mark : undefined;
    const hit = (hits.get(y.id) ?? []).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
    if (!hit.length) { if (marked) out.set(y.id, { changedDependencies: [], since: marked.at, ...(deps.has(y.id) && !isRecordOfEvent(y.type) ? { baseline: baseOf(y) } : {}), marked }); continue; }
    const last = hit[hit.length - 1].at;
    // the item nearest to each change that is itself asked about it (the last on the path): while one answers for every change here,
    // this one has no question of its own yet
    const gates = hit.map((h) => h.via?.filter((id) => asked(byId.get(id)!)).pop());
    const behind = !marked && gates.every((g): g is string => !!g) ? [...new Set(gates as string[])] : undefined;
    out.set(y.id, { changedDependencies: hit, since: marked && marked.at > last ? marked.at : last, baseline: baseOf(y), ...(marked ? { marked } : {}), ...(behind ? { behind } : {}) });
  }
  return out;
}

/**
 * The «قدیمی» items that have a question of their own now (decisions §۱۰۹). One change is asked once, at the first item it reaches:
 * an item that rests on it only THROUGH another that is still open waits for that answer (`behind`), because the answer decides whether
 * there is anything to ask. It stays «قدیمی» everywhere (its nuqta, the packs and requests that leave it out); it is only not a second
 * row and not counted twice. Items not in the map given (settled, or decided elsewhere) hide nothing: what waited for them is asked.
 */
export function askedReviews(reviews: Map<string, ReviewNeed>): Map<string, ReviewNeed> {
  return new Map([...reviews].filter(([, n]) => !n.behind?.some((id) => reviews.has(id))));
}
/** the items a change made «قدیمی» and Home now asks about. One that was «قدیمی» already did not become so now: its question is open since then, so it is not news */
export function newlyAsked(before: Map<string, ReviewNeed>, after: Map<string, ReviewNeed>): string[] {
  return [...askedReviews(after)].filter(([id, n]) => n.changedDependencies.length > 0 && !before.has(id)).map(([id]) => id);
}
/** the same, before the change is made: what would be asked about if the text of `id` changed now */
export function wouldAsk(id: string, objects: ContextObject[], relationships: ContextRelationship[], changes: ContextChange[], now: string = new Date().toISOString()): string[] {
  const next = { objectId: id, kind: 'edited', at: now, before: {}, after: { content: '' } } as unknown as ContextChange;
  return newlyAsked(needsReview(objects, relationships, changes, now), needsReview(objects, relationships, [...changes, next], now));
}
/** what waits for the answer to `id`: the ids of the «قدیمی» items that rest on it and are not asked about on their own */
export function waitingBehind(id: string, reviews: Map<string, ReviewNeed>): string[] {
  const asked = askedReviews(reviews);
  return [...reviews].filter(([k, n]) => !asked.has(k) && n.behind?.includes(id)).map(([k]) => k);
}

export interface WaitingDecisions {
  /** what is left, in steps: stages[0] can be decided now (its inputs are settled); stages[n] waits for something in stages[n-1].
   *  A concurrent unit sits in its step like any other: it is one decision with several members */
  stages: DecisionUnit[][];
}

/** what the order of Home’s «پیشنهادها» reads: every unit that is not done yet, in the steps the order gives */
export function waitingDecisions(plan: DecisionPlan): WaitingDecisions {
  const stages: DecisionUnit[][] = [];
  for (const u of plan.layers.flat()) if (u.state !== 'done') (stages[u.stage ?? 0] ??= []).push(u);
  return { stages: stages.filter(Boolean).map((s) => s.sort((a, b) => a.ids[0].localeCompare(b.ids[0]))) };
}

/** the open units of a waiting order, all steps */
export const openUnits = (w: WaitingDecisions): DecisionUnit[] => w.stages.flat();

/** the unit an object belongs to in a plan (undefined when it has no `depends_on` edge) */
export const unitOf = (plan: DecisionPlan, id: string): DecisionUnit | undefined => plan.layers.flat().find((u) => u.ids.includes(id));

function bondOrder(ids: string[], deps: Map<string, string[]>): string[] {
  const inUnit = new Set(ids);
  const order: string[] = [];
  const seen = new Set<string>();
  const walk = (id: string) => { if (seen.has(id)) return; seen.add(id); order.push(id); for (const d of (deps.get(id) ?? []).filter((x) => inUnit.has(x)).sort()) walk(d); };
  for (const id of [...ids].sort()) walk(id);
  return order;
}

/**
 * the members of a concurrent unit in reading order, each with what it rests on INSIDE the unit: the bond itself, so a surface can
 * show why they are decided together. Order follows the bond (a ring reads as a ring: A → B → C), from the first id.
 */
export function unitBonds(unitIds: string[], relationships: ContextRelationship[]): Array<{ id: string; restsOn: string[] }> {
  const inUnit = new Set(unitIds);
  const deps = new Map<string, string[]>();
  for (const r of relationships) if (r.type === 'depends_on' && inUnit.has(r.sourceId) && inUnit.has(r.targetId)) deps.set(r.sourceId, [...new Set([...(deps.get(r.sourceId) ?? []), r.targetId])].sort());
  const order = bondOrder(unitIds, deps);
  return order.map((id) => ({ id, restsOn: deps.get(id) ?? [] }));
}

export interface FlipFlop { id: string; times: number }

/**
 * Soft warning: a decision that has been REPLACED many times (counted from the Change log: `superseded` records, followed
 * back along the chain of replacements) or changed in place with a reason given each time. Never blocks anything.
 */
export function flipFlops(objects: ContextObject[], changes: ContextChange[], min = 3): FlipFlop[] {
  const predecessors = new Map<string, string[]>(); // replacement → what it replaced
  for (const c of changes) {
    const by = (c.after as { supersededById?: unknown } | undefined)?.supersededById;
    if (c.kind !== 'superseded' || typeof by !== 'string') continue;
    predecessors.set(by, [...(predecessors.get(by) ?? []), c.objectId]);
  }
  const depth = (id: string, seen: Set<string>): number => {
    if (seen.has(id)) return 0;
    seen.add(id);
    return Math.max(0, ...(predecessors.get(id) ?? []).map((p) => 1 + depth(p, seen)));
  };
  // a decision can also be changed in place: an edit of its text that carries a reason is a deliberate change (a typo fix carries none)
  const reasonedEdits = new Map<string, number>();
  for (const c of changes) if (c.kind === 'edited' && c.reason?.trim() && isContentChange(c)) reasonedEdits.set(c.objectId, (reasonedEdits.get(c.objectId) ?? 0) + 1);
  return objects
    .filter(isActiveContext)
    .map((o) => ({ id: o.id, times: depth(o.id, new Set()) + (o.type === 'Decision' ? reasonedEdits.get(o.id) ?? 0 : 0) }))
    .filter((x) => x.times >= min)
    .sort((a, b) => b.times - a.times || a.id.localeCompare(b.id));
}

/**
 * why a truth needs a look, in one clause, for every place that says it (Home, «فکر», the weekly review, the truth itself):
 * ««الف» عوض شده است» / ««الف» و «ب» عوض شده‌اند» for a changed dependency, or the reason given when it was marked by hand.
 */
export function reviewReason(need: ReviewNeed, titleOf: (id: string) => string): string {
  const deps = [...new Set(need.changedDependencies.map((d) => titleOf(d.id)))];
  // one far dependency: the items between are named, so the sentence says why it concerns this one; several: each has its own
  // block in ReviewEvidence (with its own path), and the summary sentence stays short
  const via = deps.length === 1 ? need.changedDependencies.find((d) => d.via?.length)?.via : undefined;
  const through = via ? `از راه ${joinNames(via.map(titleOf))} ` : '';
  if (deps.length) return `${joinNames(deps)} ${deps.length === 1 ? 'عوض شده است' : 'عوض شده‌اند'}، و این ${through}به ${deps.length === 1 ? 'آن' : 'آن‌ها'} تکیه دارد.`;
  return need.marked?.reason ? need.marked.reason : 'برای نگاه دوباره علامت خورده است.';
}

/**
 * what a «قدیمی» item is asked to be checked against: the text of a dependency as it was when the item was last written or reviewed,
 * and as it is now (or the text of what replaced it). The review is a judgement of one change, so the change itself is shown where
 * the judgement is made; a sentence naming it («X عوض شده است») asked her to remember or go and look. Undefined when the text
 * itself did not change (only its kind or section), so nothing is shown that is not a difference.
 */
export function dependencyChange(depId: string, baseline: string, changes: Array<Pick<ContextChange, 'objectId' | 'kind' | 'at' | 'after'> & { before?: ContextChange['before'] }>, objects: ContextObject[]): { before: string; after: string } | undefined {
  const dep = objects.find((o) => o.id === depId);
  if (!dep) return undefined;
  const after = changes.filter((c) => c.objectId === depId && c.at > baseline && isContentChange(c)).sort((a, b) => a.at.localeCompare(b.at));
  if (!after.length) return undefined;
  let now = dep;
  for (let n = 0; now.supersededById && n < 20; n++) { const next = objects.find((o) => o.id === now.supersededById); if (!next) break; now = next; }
  const first = after[0];
  const was = typeof (first.before as { content?: unknown } | undefined)?.content === 'string' ? (first.before as { content: string }).content : dep.content;
  const is = now.content;
  return was.trim() === is.trim() ? undefined : { before: was, after: is };
}

/**
 * the steps of «تأیید با هم» (ConcurrentDecisionDialog), in order: the edits (in the order given), then for every member that is not
 * truth yet its confirmation (a proposal) or its review acceptance (a stored «قدیمی»), and for every confirmed member a review
 * acceptance when ANY member was edited after its own last write in this act. Each step writes a baseline after the edits it
 * follows, so no member ends «قدیمی» because of the act itself, whatever order the edits were made in (a member edited before
 * another was edited is read again after it, the last edited one needs nothing).
 */
export function togetherSteps(ids: string[], statusOf: (id: string) => ContextObject['status'] | undefined, editOrder: string[]): Array<{ id: string; step: 'edit' | 'confirm' | 'accept' }> {
  const out: Array<{ id: string; step: 'edit' | 'confirm' | 'accept' }> = editOrder.map((id) => ({ id, step: 'edit' as const }));
  const lastEdit = editOrder.length ? editOrder[editOrder.length - 1] : undefined;
  for (const id of ids) {
    const st = statusOf(id);
    if (st === 'Proposed') out.push({ id, step: 'confirm' });
    else if (st === 'Needs Review') out.push({ id, step: 'accept' });
    else if (st === 'Confirmed' && lastEdit && id !== lastEdit) out.push({ id, step: 'accept' });
  }
  return out;
}
