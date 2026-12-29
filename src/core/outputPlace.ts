/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Where an output belongs (decisions §۱۰۵). The same two means as the rest of the product, «بخش» and «برچسب», and no third one of
 * its own. It is read from what is already recorded, never guessed from the words:
 *   1. what she said herself on the output («بخش و برچسب»), when she did;
 *   2. the request it came from: the sections she picked there. A request for the whole space is «کل فضا»;
 *   3. with no such record: the home sections of the items it was built from. A red line or a principle that holds everywhere is in
 *      every request, so it says nothing about where this one belongs and is not counted.
 * A section that is gone is never shown; when every section she picked in the request is gone, rule 3 speaks. Pure.
 */
import type { ContextObject, GeneratedDeliverable, TreeNode } from '../types';
import { ancestorIds, flatten, subtreeIds, treeIndent } from './nodeTree';
import { builtFrom } from './outputTaken';
import { reachOf } from './effectiveContext';
import { labelsOf, sameLabels } from './labels';

export interface OutputPlace {
  /** `whole`: made for the whole space; `none`: nothing recorded says where */
  kind: 'sections' | 'whole' | 'none';
  nodeIds: string[];
  facets: string[];
}
type Out = Pick<GeneratedDeliverable, 'usedContext' | 'nodeIds' | 'facets' | 'madeFrom'>;
type Basis = Pick<ContextObject, 'id' | 'type' | 'nodeId' | 'reach'>;

/** what the records say, before anything she said herself */
export function recordedPlace(d: Out, objects: readonly Basis[], nodes: TreeNode[]): OutputPlace {
  const there = new Set(nodes.map((n) => n.id));
  const facets = d.madeFrom?.facets ?? [];
  const asked = d.madeFrom?.nodeIds;
  if (asked && !asked.length) return { kind: 'whole', nodeIds: [], facets };
  const picked = [...new Set(asked ?? [])].filter((id) => there.has(id));
  if (picked.length) return { kind: 'sections', nodeIds: picked, facets };
  const byId = new Map(objects.map((o) => [o.id, o]));
  const homes = new Set<string>();
  for (const ref of builtFrom(d.usedContext)) {
    const o = byId.get(ref.id);
    if (o && reachOf(o) === 'global') continue;
    const home = o?.nodeId ?? ref.nodeId;
    if (home && there.has(home)) homes.add(home);
  }
  // the tree's order, so the same sections always read the same way
  const nodeIds = flatten(nodes).map((x) => x.node.id).filter((id) => homes.has(id));
  return { kind: nodeIds.length ? 'sections' : 'none', nodeIds, facets };
}

export function outputPlace(d: Out, objects: readonly Basis[], nodes: TreeNode[]): OutputPlace {
  const auto = recordedPlace(d, objects, nodes);
  const facets = d.facets ?? auto.facets;
  if (!d.nodeIds) return { ...auto, facets };
  const nodeIds = d.nodeIds.filter((id) => nodes.some((n) => n.id === id));
  return { kind: nodeIds.length ? 'sections' : 'none', nodeIds, facets };
}

/** what to store for a choice she made: only what differs from the records, so an untouched output keeps following them */
export function chosenPlace(d: Out, choice: { nodeIds: string[]; facets: string[] }, objects: readonly Basis[], nodes: TreeNode[]): Pick<GeneratedDeliverable, 'nodeIds' | 'facets'> {
  const auto = recordedPlace(d, objects, nodes);
  return {
    nodeIds: sameLabels(choice.nodeIds, auto.nodeIds) ? undefined : choice.nodeIds,
    facets: sameLabels(choice.facets, auto.facets) ? undefined : choice.facets,
  };
}

/** does it belong to this section, or to one under it (unless `own`)? */
export function inBranch(p: OutputPlace, nodes: TreeNode[], nodeId: string, own = false): boolean {
  const ids = new Set(own ? [nodeId] : subtreeIds(nodes, nodeId));
  return p.nodeIds.some((n) => ids.has(n));
}

export const ALL = 'all';
export const WHOLE = 'whole';
export const NO_SECTION = 'none';
/** the section filter's value is prefixed, so a section can never be taken for one of the words above */
const IN = 'in:';

export interface OutputFilters {
  /** empty = there is nothing to separate, so no control is shown */
  sections: Array<{ value: string; label: string; count: number }>;
  labels: Array<{ value: string; label: string; count: number }>;
}

/** what the page can be narrowed by: only what exists, with how many it will show; a section counts its sub-sections too */
export function outputFilters(places: readonly OutputPlace[], nodes: TreeNode[]): OutputFilters {
  const none: OutputFilters = { sections: [], labels: [] };
  if (places.length < 2) return none;
  const within = (id: string) => { const ids = new Set(subtreeIds(nodes, id)); return places.filter((p) => p.nodeIds.some((n) => ids.has(n))).length; };
  const direct = new Set(places.flatMap((p) => p.nodeIds));
  // a parent is offered when it gathers more than any one of its children does; a lone ancestor of one section is the same list twice
  const offered = flatten(nodes).map(({ node }) => ({ node, count: within(node.id) }))
    .filter(({ node, count }) => count > 0 && (direct.has(node.id) || nodes.filter((n) => n.parentId === node.id).every((c) => within(c.id) < count)));
  // indented under what is offered above it, never under a parent that is not in the list
  const listed = new Set(offered.map((o) => o.node.id));
  const depthOf = (id: string) => ancestorIds(nodes, id).filter((a) => a !== id && listed.has(a)).length;
  const whole = places.filter((p) => p.kind === 'whole').length;
  const placeless = places.filter((p) => p.kind === 'none').length;
  const sections = [
    ...offered.map(({ node, count }) => ({ value: `${IN}${node.id}`, label: `${treeIndent(depthOf(node.id))}${node.label}`, count })),
    ...(whole ? [{ value: WHOLE, label: 'کل فضا', count: whole }] : []),
    ...(placeless ? [{ value: NO_SECTION, label: 'بی‌بخش', count: placeless }] : []),
  ];
  return {
    sections: sections.length > 1 ? sections : [],
    labels: labelsOf(places).map((l) => ({ value: l, label: l, count: places.filter((p) => p.facets.includes(l)).length })),
  };
}

/** the same choices, each with the number it will show beside the other filter as it stands now («همه» too) */
export function filterCounts(f: OutputFilters, places: readonly OutputPlace[], section: string, label: string, nodes: TreeNode[]): OutputFilters & { allSections: number; allLabels: number } {
  const n = (s: string, l: string) => places.filter((p) => inFilter(p, s, l, nodes)).length;
  return {
    sections: f.sections.map((x) => ({ ...x, count: n(x.value, label) })), labels: f.labels.map((x) => ({ ...x, count: n(section, x.value) })),
    allSections: n(ALL, label), allLabels: n(section, ALL),
  };
}

export function inFilter(p: OutputPlace, section: string, label: string, nodes: TreeNode[]): boolean {
  if (label !== ALL && !p.facets.includes(label)) return false;
  if (section === ALL) return true;
  if (section === WHOLE || section === NO_SECTION) return p.kind === section;
  return inBranch(p, nodes, section.slice(IN.length));
}
