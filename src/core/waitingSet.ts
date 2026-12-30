/**
 * What waits for her in a place: THE one set behind «منتظر تو», on «خانه» (the whole space) and on a section's page (docs/decisions §۱۸۱).
 * The two lay it out differently, so the set is made here and nowhere else: a thing decided in one is gone from the other, and neither
 * can count a thing the other leaves out. Pure.
 */

import { contradictionGroups } from './contradictionGroups';
import type { ContradictionGroup } from './contradictionGroups';
import { decisionRuns } from './decisionOrder';
import type { DecisionRuns } from './decisionOrder';
import type { ReviewNeed, WaitingDecisions } from './decisionGraph';
import type { StaleAsset } from './impactEngine';
import { subtreeIds } from './nodeTree';
import { thinkingSpace } from './thinkingSpace';
import type { NoteThinkingItem } from './thinkingMarkers';
import type { UpkeepItem } from './upkeep';
import type { ContextObject, ContextRelationship, Contradiction, GeneratedDeliverable, Note, TreeNode } from '../types';

export interface WaitingInput {
  objects: ContextObject[];
  notes: Pick<Note, 'id' | 'nodeId' | 'content'>[];
  thoughts?: NoteThinkingItem[];
  nodes: TreeNode[];
  relationships?: ContextRelationship[];
  contradictions?: Contradiction[];
  /** the «قدیمی» items asked about now, with their reason (decisionGraph.askedReviews) */
  reviews?: Map<string, ReviewNeed>;
  /** what waits, in the steps its relations give (decisionGraph.waitingDecisions) */
  order?: WaitingDecisions;
  /** the outputs, and which of them ask to be looked at (impactEngine.askedOutputs) */
  outputs?: GeneratedDeliverable[];
  stale?: StaleAsset[];
  /** what a date or a loose number asks (upkeep.ts, §۱۱۴) */
  upkeep?: UpkeepItem[];
  /** the sections an output belongs to (outputPlace.ts) */
  sectionsOf?: (d: GeneratedDeliverable) => readonly string[];
  /** a section's page: what waits in that section (and below, unless `own`); none = the whole space */
  nodeId?: string;
  own?: boolean;
}

export interface WaitingSet {
  contradictions: Contradiction[];
  /** a contradiction is ONE thing to decide however many pairs it holds */
  conflicts: ContradictionGroup[];
  proposals: ContextObject[];
  reviews: ContextObject[];
  drafts: ContextObject[];
  due: NoteThinkingItem[];
  outputs: Array<{ output: GeneratedDeliverable; reasons: StaleAsset['reasons'] }>;
  upkeep: UpkeepItem[];
  /** the order among the proposals, from «تکیه دارد بر» alone */
  runs: DecisionRuns;
  /** item → how many more wait in its sub-sections */
  structure: Record<string, number>;
  /** how many things there are to do: what every «منتظر تو (N)» says */
  count: number;
}

export function waitingSet(p: WaitingInput): WaitingSet {
  const view = thinkingSpace({ objects: p.objects, notes: p.notes, thoughts: p.thoughts, nodes: p.nodes, relationships: p.relationships, contradictions: p.contradictions, reviews: p.reviews }, { kinds: ['waiting'], nodeId: p.nodeId, own: p.own });
  const of = (type: 'proposal' | 'review' | 'draft') => view.waiting.filter((w) => w.type === type).map((w) => w.object);
  const here = p.nodeId ? new Set(p.own ? [p.nodeId] : subtreeIds(p.nodes, p.nodeId)) : null;
  const proposals = of('proposal');
  const conflicts = contradictionGroups(view.contradictions);
  const outputs = (p.stale ?? []).flatMap((s) => (p.outputs ?? []).filter((d) => d.id === s.deliverableId && (!here || !!p.sectionsOf?.(d).some((id) => here.has(id)))).map((output) => ({ output, reasons: s.reasons })));
  const upkeep = (p.upkeep ?? []).filter((u) => (here ? !!u.nodeId && here.has(u.nodeId) : true));
  return {
    contradictions: view.contradictions, conflicts, proposals, reviews: of('review'), drafts: of('draft'), due: view.due, outputs, upkeep,
    runs: decisionRuns(proposals.map((o) => o.id), p.order ?? { stages: [] }),
    structure: view.structure,
    count: view.waiting.length + conflicts.length + view.due.length + outputs.length + upkeep.length,
  };
}
