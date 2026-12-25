/**
 * Level 2 of docs/current/design/design-principles.md: which features are SHOWN right now. A feature that has no data yet is not hidden
 * for ever — it is out of the way until there is something in it (or the user goes looking: «بیشتر» and the search find it).
 * Pure: the page asks, this decides; nothing is removed.
 */

export interface FeatureState {
  now: Date;
  /** the change records of this workspace (only `objectId` and `at` are read) */
  changes: Array<{ objectId: string; at: string }>;
  relationships: Array<{ type: string }>;
  contradictions: number;
  /** metrics that are not archived */
  metrics: number;
  savedPacks: number;
  proposed: number;
  /** approved knowledge (Confirmed): what a pack is made of */
  confirmed: number;
}

export interface VisibleFeatures {
  /** a dependency exists, so an order of decisions exists */
  waitingDecisions: boolean;
  contradictions: boolean;
  /** a metric is defined: its card and «انتظار در برابر نتیجه» */
  metrics: boolean;
  /** one is saved, or there is approved knowledge to make one from (its entry sits where its contents live: «منبع حقیقت») */
  packs: boolean;
  proposals: boolean;
}

export function visibleFeatures(s: FeatureState): VisibleFeatures {
  return {
    waitingDecisions: s.relationships.some((r) => r.type === 'depends_on'),
    contradictions: s.contradictions > 0,
    metrics: s.metrics > 0,
    packs: s.savedPacks > 0 || s.confirmed > 0,
    proposals: s.proposed > 0,
  };
}
