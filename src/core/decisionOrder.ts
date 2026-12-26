/**
 * «ترتیب پیشنهادی تصمیم‌ها»: when a decision (or red line) of a section AND one of its sub-sections both wait, the upper one is
 * shown first, with one line that says why it stands there: it holds in the sub-sections too, and something waits there as well.
 *
 * Display order only — never a lock, never a block. Two rules keep it from ever contradicting the engine:
 *  • it only breaks TIES: the existing deterministic order (decisionGraph layers, «با هم تصمیم بگیرید») comes first; two items
 *    are compared only when they sit in the same layer;
 *  • `depends_on` wins: if the upper item rests on the lower one, the lower one is in an earlier layer, so nothing is moved and
 *    no reason is shown. Pure.
 */

import type { ContextObject, TreeNode } from '../types';
import type { DecisionPlan, WaitingDecisions } from './decisionGraph';
import { ancestorIds } from './nodeTree';
import { isBinding } from './kinds';

/** only what the tree proves: it holds below, and n more wait there. Whether they DEPEND on it is her knowledge («وابسته به»), so the
 *  line claims no dependence and gives no order (§۱۱۲; it was «زیربخش‌ها به این بسته‌اند؛ اول این را روشن کن») */
export const structureReason = (n: string): string => `در زیربخش‌ها هم برقرار می‌شود؛ آن‌جا هم ${n} مورد منتظر توست.`;

const BINDING = (o: ContextObject) => isBinding(o.type);

/** which layer of the plan an object sits in (objects with no `depends_on` edge are layer 0) */
export function layerIndex(plan: DecisionPlan): Map<string, number> {
  const m = new Map<string, number>();
  plan.layers.forEach((layer, i) => layer.forEach((u) => u.ids.forEach((id) => m.set(id, i))));
  return m;
}

export interface Ordered<T> {
  items: T[];
  /** upper item id → ids of the waiting items in its sub-sections (the reason line is shown only for these) */
  below: Map<string, string[]>;
}

/**
 * Stable order that puts a section's item before the items of its sub-sections (same layer only). `objectOf` returns null for
 * things that are not single objects (a decided-together unit): they keep their place.
 */
export function orderByStructure<T>(items: T[], opts: { idOf: (t: T) => string; objectOf: (t: T) => ContextObject | null; nodes: TreeNode[]; layers?: Map<string, number> }): Ordered<T> {
  const objs = items.map((t) => opts.objectOf(t));
  const layer = (i: number) => opts.layers?.get(opts.idOf(items[i])) ?? 0;
  const anc = new Map<string, Set<string>>();
  const ancOf = (nodeId: string) => anc.get(nodeId) ?? anc.set(nodeId, new Set(ancestorIds(opts.nodes, nodeId).slice(1))).get(nodeId)!;

  const after: number[][] = items.map(() => []); // i → items that must come after i
  const indeg = items.map(() => 0);
  const below = new Map<string, string[]>();
  for (let i = 0; i < items.length; i++) {
    const a = objs[i];
    if (!a || !BINDING(a)) continue;
    for (let j = 0; j < items.length; j++) {
      const b = objs[j];
      if (i === j || !b || !BINDING(b) || layer(i) !== layer(j) || a.nodeId === b.nodeId) continue;
      if (!ancOf(b.nodeId).has(a.nodeId)) continue; // a's section is above b's
      after[i].push(j);
      indeg[j]++;
      below.set(opts.idOf(items[i]), [...(below.get(opts.idOf(items[i])) ?? []), opts.idOf(items[j])]);
    }
  }
  // an upper item takes the place of the FIRST item below it (it “jumps in front”); everything else stays where it was
  const pos = items.map((_, i) => i);
  for (let changed = true; changed;) { changed = false; for (let i = 0; i < items.length; i++) for (const j of after[i]) if (pos[j] < pos[i]) { pos[i] = pos[j]; changed = true; } }
  // stable topological order by that effective position
  const out: T[] = [];
  const done = items.map(() => false);
  for (let n = 0; n < items.length; n++) {
    let i = -1;
    for (let k = 0; k < items.length; k++) if (!done[k] && indeg[k] === 0 && (i < 0 || pos[k] < pos[i] || (pos[k] === pos[i] && k < i))) i = k;
    done[i] = true;
    out.push(items[i]);
    for (const j of after[i]) indeg[j]--;
  }
  return { items: out, below };
}

export interface OrderedWaiting { waiting: WaitingDecisions; below: Map<string, string[]> }

/** the home list: inside each step of the order, a section's decision before its sub-sections' (units in one step never rest on each
 *  other, so this cannot contradict the order); a concurrent unit keeps its place */
export function orderWaitingByStructure(w: WaitingDecisions, objects: ContextObject[], nodes: TreeNode[]): OrderedWaiting {
  const byId = new Map(objects.map((o) => [o.id, o]));
  const below = new Map<string, string[]>();
  const stages = w.stages.map((stage) => {
    const r = orderByStructure(stage, { idOf: (u) => u.ids[0], objectOf: (u) => (u.concurrent ? null : byId.get(u.ids[0]) ?? null), nodes });
    for (const [k, v] of r.below) below.set(k, v);
    return r.items;
  });
  return { waiting: { stages }, below };
}

export interface ProposalSteps {
  /** the ids in the order they can be decided; within a step the order given, a concurrent unit's members side by side */
  order: string[];
  /** the head said before this id (the first of its step); none for what no other suggestion here is tied to: it has no order to say */
  heads: Record<string, string>;
  /** the first listed member of a concurrent unit → how many of its members are listed: one decision with several parts */
  together: Record<string, number>;
  /** what each still waits for, whatever kind of open item that is */
  waitsFor: Record<string, string[]>;
}
/**
 * The order of the suggestions that wait, where they are decided (decisions §۱۰۹). It comes only from the relations she (or an accepted
 * request) drew, «تکیه دارد بر», read by planDecisions: one after
 * another, together, or no order at all. All three stand in ONE list: what has no order comes first and carries no step. Never guessed.
 */
export function proposalSteps(ids: string[], plan: WaitingDecisions, fa: (n: number) => string): ProposalSteps {
  const unit = new Map<string, string>();
  const waitsFor: Record<string, string[]> = {};
  const joined = new Set<string>();
  plan.stages.flat().forEach((u) => u.ids.forEach((id) => {
    unit.set(id, u.ids[0]); if (u.concurrent) joined.add(id);
    if (u.blockedBy.length) waitsFor[id] = u.blockedBy;
  }));
  const unitOfId = (id: string) => unit.get(id) ?? id;
  const place = new Map<string, number>();
  ids.forEach((id, i) => { const k = unitOfId(id); if (!place.has(k)) place.set(k, i); });
  // a step is a claim («after this one»), so it is counted only from the relations between what is LISTED here. What waits for something
  // else says it on its card («منتظر …»), and what no listed one is tied to has no step at all: a number on it would invent an order
  const needs = new Map<string, Set<string>>();
  for (const id of ids) for (const d of waitsFor[id] ?? []) if (place.has(unitOfId(d))) needs.set(unitOfId(id), (needs.get(unitOfId(id)) ?? new Set()).add(unitOfId(d)));
  const inOrder = new Set([...needs].flatMap(([k, on]) => [k, ...on]));
  const stepOf = (k: string): number => Math.max(-1, ...[...(needs.get(k) ?? [])].map(stepOf)) + 1; // units, so no ring is left here
  // first what can be decided freely, then what waits for something that is not in this list, then the steps
  const at = (id: string) => { const k = unitOfId(id); return inOrder.has(k) ? stepOf(k) : waitsFor[id] ? -1 : -2; };
  const order = [...ids].sort((a, b) => at(a) - at(b) || place.get(unitOfId(a))! - place.get(unitOfId(b))! || ids.indexOf(a) - ids.indexOf(b));
  const heads: Record<string, string> = {};
  for (const id of order) { const s = at(id); if (s >= 0 && !order.some((x) => heads[x] && at(x) === s)) heads[id] = s === 0 ? `این‌ها ترتیب دارند: ${fa(1)}. اول` : `${fa(s + 1)}. بعد از ${fa(s)}`; }
  const together: Record<string, number> = {};
  for (const id of order) if (joined.has(id)) {
    const mates = order.filter((x) => unitOfId(x) === unitOfId(id));
    if (mates.length > 1 && mates[0] === id) together[id] = mates.length;
  }
  return { order, heads, together, waitsFor };
}
