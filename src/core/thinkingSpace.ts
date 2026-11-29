/**
 * «فضای فکر»: everything that is NOT truth yet, in one place — persisted Thoughts plus the existing proposal/review records:
 *   • waiting      : suggestions (Proposed), knowledge that needs a look (Needs Review) and unapproved rewrites of confirmed
 *                    knowledge (a draft) — «منتظر تصمیم تو»; this is a passage, not a place, so it lives here, on top
 *   • due          : working assumptions («رویش کار می‌کنم») whose review date has come — they wait for her too
 *   • thoughts     : open Thoughts that have not become Knowledge. An assumption is one of them, raw or worked on; it is never
 *                    knowledge, so it never shows in «حقیقت» (docs/product-scope.md → «هویت بخش‌ها», decisions.md §۵۸)
 *   • contradictions: two truths that do not agree. A decision that waits for her like a proposal, so it is part of «منتظر تو»
 *                    and obeys the same filters: the «what» facet (only with «منتظر تو» or nothing ticked) and the section (a
 *                    pair is in a section when either claim is in its sub-tree). It used to be drawn above the filters, so it
 *                    stayed on screen whatever was chosen (the user, 2026-11-28)
 * Pure.
 */

import type { ContextObject, ContextRelationship, Contradiction, Note, TreeNode } from '../types';
import { planDecisions } from './decisionGraph';
import { layerIndex, orderByStructure } from './decisionOrder';
import { subtreeIds } from './nodeTree';
import { thoughtInScope } from './thoughtAbout';
import { tehranDay } from './tehranDate';
import { convertedTo, thinkingOf } from './thinkingMarkers';
import type { NoteThinkingItem, ThinkingKind } from './thinkingMarkers';

export type SpaceKind = ThinkingKind | 'waiting';
/** `kinds`: several at once, OR within the facet (faceted search, NN/g); with the section, AND. `kind` is one of them (kept) */
export interface SpaceFilter { kind?: SpaceKind; kinds?: SpaceKind[]; nodeId?: string }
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
  counts: Record<SpaceKind, number>;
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

/** the three lists, filtered by kind and by node (a node's whole sub-tree) */
export function thinkingSpace(input: { objects: ContextObject[]; notes: Pick<Note, 'id' | 'nodeId' | 'content'>[]; thoughts?: NoteThinkingItem[]; nodes: TreeNode[]; relationships?: ContextRelationship[]; contradictions?: Contradiction[]; now?: Date | string | number }, filter: SpaceFilter = {}): SpaceView {
  const { objects, notes, nodes } = input;
  const waitingAll: WaitingItem[] = [
    ...objects.filter((o) => live(o) && o.status === 'Proposed').map((o) => ({ type: 'proposal' as const, object: o })),
    ...objects.filter((o) => live(o) && o.status === 'Needs Review').map((o) => ({ type: 'review' as const, object: o })),
    ...objects.filter((o) => live(o) && o.status === 'Confirmed' && !!o.draft).map((o) => ({ type: 'draft' as const, object: o })),
  ];
  const thoughtsAll = openThoughts({ thoughts: input.thoughts, notes, objects });
  const today = tehranDay(input.now ?? new Date());
  const isDue = (t: NoteThinkingItem) => t.kind === 'assumption' && !!t.workingSince && !!t.reviewBy && t.reviewBy <= today;
  const ids = filter.nodeId ? new Set(subtreeIds(nodes, filter.nodeId)) : null;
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
    thoughts: thoughtsAll.filter((t) => inScope(t) && has(t.kind) && !(isDue(t) && has('waiting'))),
    // a chip says how many it will show when tapped: the section filter applies to the counts too (NEW-08), the kind filter does not
    counts: {
      waiting: waitingAll.filter((w) => inNode(w.object.nodeId)).length + contradictionsScoped.length + thoughtsScoped.filter(isDue).length,
      idea: thoughtsScoped.filter((t) => t.kind === 'idea').length,
      question: thoughtsScoped.filter((t) => t.kind === 'question').length,
      assumption: thoughtsScoped.filter((t) => t.kind === 'assumption').length,
      open_decision: thoughtsScoped.filter((t) => t.kind === 'open_decision').length,
    },
  };
}

/** «۳ فکر باز» on a node: open thoughts + what waits for approval, in THAT node (not its children — they have their own) */
export function openThoughtCount(input: { objects: ContextObject[]; notes: Pick<Note, 'id' | 'nodeId' | 'content'>[]; thoughts?: NoteThinkingItem[] }, nodeId: string): number {
  const v = thinkingSpace({ ...input, nodes: [] });
  return v.waiting.filter((w) => w.object.nodeId === nodeId).length + v.due.filter((t) => t.nodeId === nodeId).length + v.thoughts.filter((t) => t.nodeId === nodeId).length;
}
