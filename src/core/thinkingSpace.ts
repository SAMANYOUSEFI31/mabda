/**
 * «فضای فکر»: everything that is NOT truth yet, in one place — persisted Thoughts plus the existing proposal/review records:
 *   • waiting      : suggestions (Proposed), knowledge that needs a look (Needs Review) and unapproved rewrites of confirmed
 *                    knowledge (a draft) — «منتظر تو»; drawn on Home since §۸۳ (WaitingDecisions asks this engine for the waiting kind only)
 *   • due          : working assumptions («رویش کار می‌کنم») whose review date has come — they wait for her too
 *   • thoughts     : open Thoughts that have not become Knowledge. An assumption is one of them, raw or worked on; it is never
 *                    knowledge, so it never shows in «حقیقت» (docs/current/product/product-scope.md → «هویت بخش‌ها», decisions §۵۸)
 *   • contradictions: two truths that do not agree. A decision that waits for her like a proposal, so it is part of «منتظر تو»
 *                    and obeys the same filters: the «what» facet (only with «منتظر تو» or nothing ticked) and the section (a
 *                    pair is in a section when either claim is in its sub-tree). It used to be drawn above the filters, so it
 *                    stayed on screen whatever was chosen (the user, 2026-11-28)
 * Pure.
 */

import type { ContextObject, ContextRelationship, Contradiction, Note, TreeNode } from '../types';
import { planDecisions } from './decisionGraph';
import { layerIndex, orderByStructure } from './decisionOrder';
import { flatten, subtreeIds } from './nodeTree';
import { thoughtInScope } from './thoughtAbout';
import { contradictionGroups } from './contradictionGroups';
import { tehranDay } from './tehranDate';
import { convertedTo, thinkingOf } from './thinkingMarkers';
import type { NoteThinkingItem, ThinkingKind } from './thinkingMarkers';

export type SpaceKind = ThinkingKind | 'waiting';
/** `kinds`: several at once, OR within the facet (faceted search, NN/g); with the section, AND. `kind` is one of them (kept) */
/** `own`: the section alone, without its sub-sections («فقط همین بخش»); default = its whole sub-tree («با زیربخش‌ها») */
export interface SpaceFilter { kind?: SpaceKind; kinds?: SpaceKind[]; nodeId?: string; own?: boolean }
export interface WaitingItem { type: 'proposal' | 'review' | 'draft'; object: ContextObject }
export interface SpaceView {
  waiting: WaitingItem[];
  /** unresolved contradictions in the view (part of «منتظر تو»; counted in `counts.waiting`) */
  contradictions: Contradiction[];
  /** working assumptions whose review date has come (part of «منتظر تو»; with «فرض» and without «منتظر تو» they are in `thoughts`) */
  due: NoteThinkingItem[];
  thoughts: NoteThinkingItem[];
  /** waiting item id → how many waiting items of its sub-sections come after it (the «اول این را روشن کن» line; display order only) */
  structure: Record<string, number>;
  /** the counts of the chips: in the view's section (its whole sub-tree, the same scope as the lists), whatever kind is picked */
  counts: SpaceCounts;
}

const live = (o: ContextObject) => o.status !== 'Archived' && o.status !== 'Superseded' && !o.sample;

/**
 * THE open thoughts: the stored Thoughts (the `thoughts` table, with their stable ids) that are not resolved and did not become
 * knowledge. Every screen that lists or counts thoughts (the thinking space, the badge, the canvas tray, the overview rows) reads
 * them through here, so they cannot disagree. Without `thoughts` (old data not yet synced, and the pure engine tests) the note
 * lines are parsed instead: that is a fallback for those, never what the app passes.
 */
export function openThoughts(input: { thoughts?: NoteThinkingItem[]; notes: Pick<Note, 'id' | 'nodeId' | 'content'>[]; objects: Pick<ContextObject, 'id' | 'status' | 'source'>[] }): NoteThinkingItem[] {
  return (input.thoughts ?? thinkingOf(input.notes)).filter((i) => i.status !== 'resolved' && !convertedTo(i, input.objects));
}

/** `reviews`: THE «قدیمی» (decisionGraph.needsReview: a changed dependency or a stored «Needs Review»). Without it (old callers, the
 *  pure tests) the stored status alone is read; the app always passes it, so «فکر» lists what Home, the margin and the tree count */
type SpaceInput = { objects: ContextObject[]; notes: Pick<Note, 'id' | 'nodeId' | 'content'>[]; thoughts?: NoteThinkingItem[]; nodes: TreeNode[]; relationships?: ContextRelationship[]; contradictions?: Contradiction[]; now?: Date | string | number; reviews?: { has: (id: string) => boolean }; /** outputs that ask to be looked at (impactEngine.askedOutputs): an output belongs to no one section, so they count only in the whole space */ outputs?: number; /** what a date or a loose number asks (upkeep.ts); one with no section counts only in the whole space */ upkeep?: { nodeId?: string }[] };

const needsLook = (o: ContextObject, reviews?: { has: (id: string) => boolean }) => (reviews ? reviews.has(o.id) && (o.status === 'Confirmed' || o.status === 'Needs Review') : o.status === 'Needs Review');
const waitingOf = (objects: ContextObject[], reviews?: { has: (id: string) => boolean }): WaitingItem[] => [
  ...objects.filter((o) => live(o) && o.status === 'Proposed').map((o) => ({ type: 'proposal' as const, object: o })),
  ...objects.filter((o) => live(o) && needsLook(o, reviews)).map((o) => ({ type: 'review' as const, object: o })),
  ...objects.filter((o) => live(o) && o.status === 'Confirmed' && !!o.draft).map((o) => ({ type: 'draft' as const, object: o })),
];
/** a working assumption whose review date has come: asked on Home, and marked in «فکر» where it lives */
export const dueTest = (now?: Date | string | number) => { const today = tehranDay(now ?? new Date()); return (t: NoteThinkingItem) => t.kind === 'assumption' && !!t.workingSince && !!t.reviewBy && t.reviewBy <= today; };

/**
 * THE counts of the thinking space in a section (its whole sub-tree; no section = the whole space), whatever kind is picked: what
 * its chips say, and what every «N فکر باز» / «N منتظر تو» elsewhere says before opening it with that section and those kinds. One
 * rule, so a number can never promise a different set than the page it opens (a section's «۱ فکر باز» opened 23 items: the
 * counter counted the node alone and its proposals as «فکر», the page showed the sub-tree and the contradictions too).
 * Returns a counter for many sections at once (the lists are read once, not once per section).
 */
export type SpaceCounts = Record<SpaceKind, number> & { /** thoughts with no kind (free writing, §۸۴): a thought like any other */ untyped: number };
export function spaceCounter(input: SpaceInput): (nodeId?: string, own?: boolean) => SpaceCounts {
  const { objects, nodes } = input;
  const waitingAll = waitingOf(objects, input.reviews);
  const thoughtsAll = openThoughts({ thoughts: input.thoughts, notes: input.notes, objects });
  const isDue = dueTest(input.now);
  // two truths or more that disagree on ONE thing are one thing to decide, not one per pair (contradictionGroups.ts)
  const groups = contradictionGroups(input.contradictions ?? []);
  return (nodeId, own) => {
    const ids = nodeId ? new Set(own ? [nodeId] : subtreeIds(nodes, nodeId)) : null;
    const inNode = (id: string) => !ids || ids.has(id);
    const scoped = thoughtsAll.filter((t) => !ids || thoughtInScope(t, ids, objects, nodes));
    return {
      waiting: (nodeId ? 0 : input.outputs ?? 0) + waitingAll.filter((w) => inNode(w.object.nodeId)).length + groups.filter((g) => g.members.some((o) => inNode(o.nodeId))).length + scoped.filter(isDue).length + (input.upkeep ?? []).filter((u) => (u.nodeId ? inNode(u.nodeId) : !nodeId)).length,
      idea: scoped.filter((t) => t.kind === 'idea').length,
      question: scoped.filter((t) => t.kind === 'question').length,
      assumption: scoped.filter((t) => t.kind === 'assumption').length,
      open_decision: scoped.filter((t) => t.kind === 'open_decision').length,
      untyped: scoped.filter((t) => !t.kind).length,
    };
  };
}
/**
 * The canvas shows the whole space, whatever section the list was last filtered to, so its «منتظر تو (N)» counts the whole space
 * and opens the list on exactly that: no section, no «فقط همین بخش», only the waiting kind. Count and list come from one
 * value, so they cannot differ (the button showed the filtered section's number over a canvas of everything).
 */
export function canvasWaiting(counter: ReturnType<typeof spaceCounter>): { count: number; open: SpaceFilter } {
  const open: SpaceFilter = { kinds: ['waiting'], nodeId: undefined, own: false };
  return { count: counter(open.nodeId, open.own).waiting, open };
}
/** the kinds that are a thought (not «منتظر تو»): what «N فکر باز» counts and opens */
export const THOUGHT_SPACE_KINDS: SpaceKind[] = ['idea', 'question', 'assumption', 'open_decision'];
export const thoughtTotal = (c: SpaceCounts): number => THOUGHT_SPACE_KINDS.reduce((n, k) => n + c[k], c.untyped);

/** the three lists, filtered by kind and by node (a node's whole sub-tree) */
export function thinkingSpace(input: SpaceInput, filter: SpaceFilter = {}): SpaceView {
  const { objects, notes, nodes } = input;
  const waitingAll = waitingOf(objects, input.reviews);
  const thoughtsAll = openThoughts({ thoughts: input.thoughts, notes, objects });
  const isDue = dueTest(input.now);
  const ids = filter.nodeId ? new Set(filter.own ? [filter.nodeId] : subtreeIds(nodes, filter.nodeId)) : null;
  const inNode = (id: string) => !ids || ids.has(id);
  // a thought is also in the view of every section / knowledge it names with @«…» (its «دربارهٔ»), not only its home
  const inScope = (t: NoteThinkingItem) => !ids || thoughtInScope(t, ids, objects, nodes);
  const ks = filter.kinds?.length ? new Set(filter.kinds) : filter.kind ? new Set([filter.kind]) : null;
  const has = (x: SpaceKind) => !ks || ks.has(x);
  const thoughtsScoped = thoughtsAll.filter(inScope);
  // the order of «منتظر تصمیم تو»: the upper section's item before its sub-sections' (ties only; depends_on layers come first)
  const layers = layerIndex(planDecisions(objects, input.relationships ?? []));
  const structure: Record<string, number> = {};
  const orderWaiting = (items: WaitingItem[]): WaitingItem[] => {
    const r = orderByStructure(items, { idOf: (w) => w.object.id, objectOf: (w) => w.object, nodes, layers });
    for (const [id, below] of r.below) structure[id] = below.length;
    return r.items;
  };
  const pairInNode = (c: Contradiction) => inNode(c.itemA.nodeId) || inNode(c.itemB.nodeId);
  const contradictionsScoped = (input.contradictions ?? []).filter(pairInNode);
  const waitingShown = has('waiting') ? waitingAll.filter((w) => inNode(w.object.nodeId)) : [];
  const newest = (w: WaitingItem) => w.object.source?.at ?? w.object.createdAt;
  const waitingOrdered = (['proposal', 'review', 'draft'] as const).flatMap((t) => orderWaiting(waitingShown.filter((w) => w.type === t).sort(t === 'proposal' ? (a, b) => newest(b).localeCompare(newest(a)) : () => 0)));
  return {
    structure,
    waiting: waitingOrdered,
    contradictions: has('waiting') ? contradictionsScoped : [],
    due: has('waiting') ? thoughtsScoped.filter(isDue).sort((a, b) => a.reviewBy!.localeCompare(b.reviewBy!)) : [],
    // a due assumption is listed once: on top in «منتظر تو» when that is shown, else with the other assumptions
    // a thought with no kind is listed whenever the view is not narrowed to some kinds of thought (all four = no narrowing)
    thoughts: thoughtsAll.filter((t) => inScope(t) && (t.kind ? has(t.kind) : THOUGHT_SPACE_KINDS.every(has)) && !(isDue(t) && has('waiting'))),
    // a chip says how many it will show when tapped: the section filter applies to the counts too (NEW-08), the kind filter does not
    counts: spaceCounter(input)(filter.nodeId, filter.own),
  };
}

/** «۳ فکر باز» on a node: open thoughts + what waits for approval, in THAT node (not its children — they have their own) */
export function openThoughtCount(input: { objects: ContextObject[]; notes: Pick<Note, 'id' | 'nodeId' | 'content'>[]; thoughts?: NoteThinkingItem[] }, nodeId: string): number {
  const v = thinkingSpace({ ...input, nodes: [] });
  return v.waiting.filter((w) => w.object.nodeId === nodeId).length + v.due.filter((t) => t.nodeId === nodeId).length + v.thoughts.filter((t) => t.nodeId === nodeId).length;
}

/** what «فکر» can be filtered to: the kinds of thought, the notes (raw text she keeps; decisions §۸۴) and the closed thoughts (§۱۰۶) */
export type ThinkingFacet = SpaceKind | 'notes' | 'closed';

/** the thoughts that are closed (went to «مبنا», became a section, set aside, reviewed as wrong), newest first, in the same scope as the open ones */
export function closedThoughts(input: Pick<SpaceInput, 'thoughts' | 'objects' | 'nodes'>, filter: Pick<SpaceFilter, 'nodeId' | 'own'> = {}): NoteThinkingItem[] {
  const ids = filter.nodeId ? new Set(filter.own ? [filter.nodeId] : subtreeIds(input.nodes, filter.nodeId)) : null;
  return (input.thoughts ?? []).filter((t) => t.status === 'resolved' && (!ids || thoughtInScope(t, ids, input.objects, input.nodes))).reverse();
}

/**
 * The notes «فکر» shows (§۸۴: notes moved from the truth tab to «فکر», view only): with a section, that section (and its
 * sub-sections unless `own`); without one, every section. One group per section that has notes, in the tree's order; the
 * chosen section always has a group (empty too), so a note can be written to it from there.
 */
export function notesInScope(notes: Note[], nodes: TreeNode[], nodeId?: string, own = false): Array<{ nodeId: string; notes: Note[] }> {
  const scope = nodeId ? new Set(own ? [nodeId] : subtreeIds(nodes, nodeId)) : null;
  const byNode = new Map<string, Note[]>();
  for (const n of notes) {
    if (scope && !scope.has(n.nodeId)) continue;
    byNode.set(n.nodeId, [...(byNode.get(n.nodeId) ?? []), n]);
  }
  if (nodeId && !byNode.has(nodeId)) byNode.set(nodeId, []);
  const order = new Map(flatten(nodes).map((f, i) => [f.node.id, i]));
  return [...byNode.entries()]
    .sort(([a], [b]) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity))
    .map(([id, list]) => ({ nodeId: id, notes: list.slice().sort((x, y) => x.createdAt.localeCompare(y.createdAt)) }));
}
