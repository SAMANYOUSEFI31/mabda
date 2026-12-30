/**
 * CORE-06: two pieces of knowledge can contradict only where BOTH govern the same place at the same time. The same rules as
 * «what is in force here» (effectiveContext.ts), made cheap enough to ask for thousands of pairs:
 *
 *  • both are valid knowledge now (validity.ts: live and not expired);
 *  • an item governs its own section and every sub-section; a «همه‌جا» item (a red line, or reach = global) governs everywhere;
 *  • an exception (`overrides`, from an approved, valid item in a sub-section) switches the ancestor's item off in that sub-tree.
 *
 * The overlap of two places is the deeper item's section (or, when one is everywhere, the other's section): they conflict iff the
 * other one is in force there. Two «همه‌جا» items always meet. Two sibling sections never govern the same place.
 *
 * An item in more than one section («بخش‌های دیگر», decisions §۸۷) stands in each of them: two items meet if any of their places do.
 */
import { nowMs } from './clock';
import type { ContextObject, ContextRelationship, TreeNode } from '../types';
import { ancestorIds } from './nodeTree';
import { effectPlacesOf, overrideProblem, reachOf } from './effectiveContext';
import { canSetAside, isValidKnowledge } from './validity';

export interface GovernanceInput { objects: ContextObject[]; nodes?: TreeNode[]; relationships?: ContextRelationship[]; now?: Date | string | number }

/** builds `(a, b) => do they govern a common place now?` with every ancestor chain and exception computed once */
export function governanceOf(input: GovernanceInput): (a: ContextObject, b: ContextObject) => boolean {
  const now = input.now ?? nowMs();
  const nodes = input.nodes ?? [];
  const chains = new Map<string, Set<string>>();
  /** the node and its ancestors */
  const chain = (nodeId: string) => { let c = chains.get(nodeId); if (!c) { c = new Set(nodes.length ? ancestorIds(nodes, nodeId) : [nodeId]); chains.set(nodeId, c); } return c; };
  const byId = new Map(input.objects.map((o) => [o.id, o]));
  // target id → the sections where a valid exception switches it off (each a strict descendant of the target's section)
  const offIn = new Map<string, string[]>();
  /** `target>by` → the section where that proposal will set it aside */
  const waiting = new Map<string, string>();
  for (const r of input.relationships ?? []) {
    if (r.type !== 'overrides') continue;
    const by = byId.get(r.sourceId), target = byId.get(r.targetId);
    if (!by || !target || overrideProblem(by, target, nodes)) continue;
    // a proposal sets nothing aside until it is approved; only the pair itself is not asked as a contradiction, for she already answered it
    const branch = effectPlacesOf(by)[0];
    if (by.status === 'Proposed') waiting.set(`${target.id}>${by.id}`, branch);
    if (!canSetAside(by, now)) continue;
    offIn.set(target.id, [...(offIn.get(target.id) ?? []), branch]);
  }
  /** is `o` in force at section `nodeId`, for `other`? */
  const governs = (o: ContextObject, nodeId: string, other: ContextObject) => {
    const here = chain(nodeId);
    if (!effectPlacesOf(o).some((p) => here.has(p)) && reachOf(o) !== 'global') return false;
    const soon = waiting.get(`${o.id}>${other.id}`);
    if (soon && here.has(soon)) return false;
    return !(offIn.get(o.id) ?? []).some((n) => here.has(n));
  };
  return (a, b) => {
    if (!isValidKnowledge(a, now) || !isValidKnowledge(b, now)) return false;
    if (!nodes.length) return true; // without the tree nothing is known about places: every valid pair may meet
    const ga = reachOf(a) === 'global', gb = reachOf(b) === 'global';
    if (ga && gb) return true;
    const aPlaces = effectPlacesOf(a).filter((p) => nodes.some((n) => n.id === p));
    const bPlaces = effectPlacesOf(b).filter((p) => nodes.some((n) => n.id === p));
    if (ga) return bPlaces.some((p) => governs(a, p, b));
    if (gb) return aPlaces.some((p) => governs(b, p, a));
    for (const pa of aPlaces) for (const pb of bPlaces) {
      if (pa === pb) return true;
      if (chain(pb).has(pa) && governs(a, pb, b)) return true; // a is in an ancestor section of b
      if (chain(pa).has(pb) && governs(b, pa, a)) return true;
    }
    return false; // sibling sections only
  };
}
