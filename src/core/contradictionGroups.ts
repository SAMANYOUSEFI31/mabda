/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The engines find contradictions in PAIRS (contextEngine.ts, and the semantic judge). A person thinks of ONE thing that disagrees:
 * three rents of 15, 18 and 20 million are one question («which rent is right?»), not three. So every place that counts or shows
 * contradictions reads them as groups: the claims linked by at least one pair, with the pairs inside them.
 *
 * A group is not always «everyone against everyone» (A against B and B against C, while A and C agree). So keeping one claim of a
 * group steps aside exactly the claims that disagree WITH IT (`rivalsOf`); a claim it does not disagree with stays, and if it still
 * disagrees with another, that stays a group of its own. Nothing here guesses: it only regroups what the engines said.
 */

import type { ContextObject, Contradiction } from '../types';
import { proposalContext } from './proposalContext';

export interface ContradictionGroup {
  /** stable: the id of the group's first pair */
  id: string;
  /** every claim in the group, in the order the pairs name them */
  members: ContextObject[];
  /** the pairs behind it, as the engines gave them */
  pairs: Contradiction[];
}

/** connected parts of the «disagrees with» graph, in the order of the list (the first pair's group first) */
export function contradictionGroups(list: Contradiction[]): ContradictionGroup[] {
  const parent = new Map<string, string>();
  const find = (x: string): string => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; let y = x; while (parent.get(y) !== r) { const n = parent.get(y)!; parent.set(y, r); y = n; } return r; };
  const add = (x: string) => { if (!parent.has(x)) parent.set(x, x); };
  for (const c of list) {
    add(c.itemA.id); add(c.itemB.id);
    const a = find(c.itemA.id), b = find(c.itemB.id);
    if (a !== b) parent.set(b, a);
  }
  const byRoot = new Map<string, ContradictionGroup>();
  const out: ContradictionGroup[] = [];
  for (const c of list) {
    const root = find(c.itemA.id);
    let g = byRoot.get(root);
    if (!g) { g = { id: c.id, members: [], pairs: [] }; byRoot.set(root, g); out.push(g); }
    g.pairs.push(c);
    for (const o of [c.itemA, c.itemB]) if (!g.members.some((m) => m.id === o.id)) g.members.push(o);
  }
  return out;
}

/** the pairs of a group that set `keepId` against another claim: what «نگه داشتن این» resolves */
export const pairsOf = (g: Pick<ContradictionGroup, 'pairs'>, keepId: string): Contradiction[] =>
  g.pairs.filter((c) => c.itemA.id === keepId || c.itemB.id === keepId);

/** the claims that disagree with `id` in the group (what keeping it steps aside) */
export const rivalsOf = (g: Pick<ContradictionGroup, 'pairs'>, id: string): ContextObject[] =>
  pairsOf(g, id).map((c) => (c.itemA.id === id ? c.itemB : c.itemA));

/** each claim in an unresolved contradiction → ALL the claims it disagrees with (not only the first one found) */
export function rivalsById(list: Contradiction[]): Map<string, ContextObject[]> {
  const m = new Map<string, ContextObject[]>();
  const push = (id: string, o: ContextObject) => { const l = m.get(id) ?? []; if (!l.some((x) => x.id === o.id)) l.push(o); m.set(id, l); };
  for (const c of list) { push(c.itemA.id, c.itemB); push(c.itemB.id, c.itemA); }
  return m;
}

/**
 * The pairs that are a decision of their own. A suggestion that provably replaces the claim it disagrees with (same slot, or the
 * same claim with another amount: proposalContext.replaces) is ONE decision, the suggestion's: «فکر» shows it as «جای X را می‌گیرد»
 * and counts it as a suggestion. Counting the pair again as a contradiction showed one decision twice (Home and «منتظر تو»).
 * Every other pair, a suggestion's included, stays: nothing here guesses.
 */
export function decisionPairs(list: Contradiction[]): Contradiction[] {
  const replaced = (p: ContextObject, other: ContextObject) => p.status === 'Proposed' && proposalContext(p, [other]).replaces?.id === other.id;
  return list.filter((c) => !replaced(c.itemA, c.itemB) && !replaced(c.itemB, c.itemA));
}
