/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What «مبنا» is narrowed by (decisions §۱۱۳): kind, state and label, ONE choice for all four views, as «بخش» is. A view changes how
 * things are shown, never which. Search stays the table's own: it looks for one thing, a filter gathers a group. Pure.
 */
import type { ContextObject, ContextStatus, ContextType, TreeNode } from '../types';
import { flatten, subtreeIds } from './nodeTree';
import { addLabel, hasLabel, labelsOf } from './labels';

export interface TruthFilter { type?: ContextType; state?: ContextStatus; label?: string }
type Item = Pick<ContextObject, 'id' | 'type' | 'status' | 'nodeId' | 'facets' | 'alsoIn'>;
type Reviews = { has: (id: string) => boolean } | undefined;

/** the state as every view says it: «قدیمی» is the one rule's answer (decisionGraph.needsReview), not the stored word */
export const stateOf = (o: Pick<ContextObject, 'id' | 'status'>, reviews: Reviews): ContextStatus =>
  reviews && (o.status === 'Confirmed' || o.status === 'Needs Review') ? (reviews.has(o.id) ? 'Needs Review' : 'Confirmed') : o.status;

export const inTruthFilter = (o: Item, f: TruthFilter, reviews?: Reviews): boolean =>
  (!f.type || o.type === f.type) && (!f.state || stateOf(o, reviews) === f.state) && hasLabel(o, f.label);

export const filterOn = (f: TruthFilter): number => [f.type, f.state, f.label].filter(Boolean).length;

/** a section with its sub-sections, and what is ALSO in one of them (§۸۷): the same reach in every view. No section = everything */
export function inSection(nodes: TreeNode[], sectionId: string | null | undefined): (o: Pick<ContextObject, 'nodeId' | 'alsoIn'>) => boolean {
  if (!sectionId || !nodes.some((n) => n.id === sectionId)) return () => true;
  const ids = new Set(subtreeIds(nodes, sectionId));
  return (o) => ids.has(o.nodeId) || !!o.alsoIn?.some((id) => ids.has(id));
}

export interface FilterChoice<T extends string> { value: T; count: number }
export interface TruthFilterChoices { types: FilterChoice<ContextType>[]; states: FilterChoice<ContextStatus>[]; labels: FilterChoice<string>[] }

/** what can be chosen: only what is there, each with the number it leaves beside the other filters. One value for all of them separates
 *  nothing, so that field is empty (not offered); a value already chosen always stays, so the way out never disappears */
export function truthFilterChoices(objects: readonly Item[], f: TruthFilter, reviews: Reviews, order: { types: readonly ContextType[]; states: readonly ContextStatus[] }): TruthFilterChoices {
  const n = (patch: TruthFilter) => objects.filter((o) => inTruthFilter(o, { ...f, ...patch }, reviews)).length;
  const types = order.types.filter((t) => t === f.type || objects.some((o) => o.type === t));
  const states = order.states.filter((x) => x === f.state || objects.some((o) => stateOf(o, reviews) === x));
  const labels = [...new Set([...labelsOf(objects), ...(f.label ? [f.label] : [])])];
  return {
    types: types.length > 1 || f.type ? types.map((value) => ({ value, count: n({ type: value }) })) : [],
    states: states.length > 1 || f.state ? states.map((value) => ({ value, count: n({ state: value }) })) : [],
    labels: labels.map((value) => ({ value, count: n({ label: value }) })),
  };
}

/** a narrowed list under its sections' names, in the tree's order, each item once: under its home, or, when only one of its other
 *  sections is in sight (one section is open), under that one */
export function bySection<T extends Pick<ContextObject, 'nodeId' | 'alsoIn'>>(nodes: TreeNode[], items: readonly T[], sectionId?: string | null): Array<{ node: TreeNode; items: T[] }> {
  const seen = sectionId ? new Set(subtreeIds(nodes, sectionId)) : new Set(nodes.map((n) => n.id));
  const at = (o: T) => (seen.has(o.nodeId) ? o.nodeId : o.alsoIn?.find((id) => seen.has(id)));
  return flatten(nodes).map(({ node }) => ({ node, items: items.filter((o) => at(o) === node.id) })).filter((g) => g.items.length > 0);
}

/** the labels every one of them has: what the field starts with when several are labelled together */
export const sharedLabels = (items: ReadonlyArray<{ facets?: string[] }>): string[] =>
  (items[0]?.facets ?? []).filter((l) => items.every((x) => x.facets?.includes(l)));

/**
 * Several items labelled together: what she added goes on each, what she took off leaves each, and a label only some of them have stays
 * as it was. `full`: how many had no room for one she added (said to her, never dropped in silence).
 */
export function relabel<T extends { id: string; facets?: string[] }>(items: readonly T[], after: readonly string[]): { changes: Array<{ id: string; facets: string[] }>; full: number } {
  const before = sharedLabels(items);
  const added = after.filter((l) => !before.includes(l));
  const gone = before.filter((l) => !after.includes(l));
  let full = 0;
  const changes: Array<{ id: string; facets: string[] }> = [];
  for (const x of items) {
    const had = x.facets ?? [];
    const facets = added.reduce((list, l) => addLabel(list, l), had.filter((l) => !gone.includes(l)));
    if (added.some((l) => !facets.includes(l))) full += 1;
    if (facets.length !== had.length || facets.some((l, i) => l !== had[i])) changes.push({ id: x.id, facets });
  }
  return { changes, full };
}
