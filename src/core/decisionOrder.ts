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

/** where an item stands among those it is tied to */
export interface RunPlace {
  /** the run it belongs to: the id of the run's first listed item */
  run: string;
  /** counted inside its run; what waits for anything still open, listed or not, never shares a step with what can be decided now */
  step: number;
  /** what the whole step comes after: nothing, the step before it, something that is not in this list, or some of it each */
  after: 'nothing' | 'before' | 'elsewhere' | 'either';
  /** it is the first of its run / of its step: the head is said before it */
  startsRun: boolean;
  startsStep: boolean;
  /** how many items the run has */
  size: number;
}
export interface DecisionRuns {
  /** every id: a run stands whole where its first item stood; inside it by step, a concurrent unit's members side by side */
  order: string[];
  /** none for what no other listed item is tied to: it has no order to say */
  place: Record<string, RunPlace>;
  /** the first listed member of a concurrent unit → how many of its members are listed: one decision with several parts */
  together: Record<string, number>;
  /** what each still waits for, listed here or not */
  waitsFor: Record<string, string[]>;
  /** the other members of its concurrent unit that are not in this list (an open decision of «فکر», a truth of the ring) */
  withOthers: Record<string, string[]>;
}
/**
 * The order of what waits to be decided, where it is decided (decisions §۱۰۹, §۱۱۴): Home's suggestions and the open decisions of «فکر»
 * read it here, from one relation («تکیه دارد بر», through planDecisions). It is never guessed.
 *
 * Several orders can stand side by side, so a step is counted only inside its own run, the items tied to each other through relations
 * between what is LISTED. One numbering over all of them said «after 1» about things that have nothing to do with each other, and laid
 * the runs through one another. What waits for something that is not in the list (an open decision of «فکر») says it by name; in a run
 * it stands one step later too, for «first» about an item that waits is not true.
 */
export function decisionRuns(ids: string[], waiting: WaitingDecisions): DecisionRuns {
  const unit = new Map<string, string>();
  const members = new Map<string, string[]>();
  const waitsFor: Record<string, string[]> = {};
  for (const u of waiting.stages.flat()) for (const id of u.ids) {
    unit.set(id, u.ids[0]);
    if (u.concurrent) members.set(u.ids[0], u.ids);
    if (u.blockedBy.length) waitsFor[id] = u.blockedBy;
  }
  const unitOfId = (id: string) => unit.get(id) ?? id;
  const at = new Map<string, number>(); // unit → where its first listed member stands
  ids.forEach((id, i) => { const k = unitOfId(id); if (!at.has(k)) at.set(k, i); });
  const needs = new Map<string, Set<string>>();
  for (const id of ids) for (const d of waitsFor[id] ?? []) {
    const k = unitOfId(id), on = unitOfId(d);
    if (at.has(on) && on !== k) needs.set(k, (needs.get(k) ?? new Set()).add(on));
  }
  // what waits only for something that is not listed stands a step later too, as if that thing stood in step 1
  const elsewhere = new Set(ids.filter((id) => (waitsFor[id] ?? []).some((d) => !at.has(unitOfId(d)))).map(unitOfId));
  // units, so no ring remains and the recursion ends
  const steps = new Map<string, number>();
  const stepOf = (k: string): number => {
    if (!steps.has(k)) steps.set(k, 1 + Math.max(elsewhere.has(k) ? 1 : 0, ...[...(needs.get(k) ?? [])].map(stepOf)));
    return steps.get(k)!;
  };
  // the runs: units joined by any relation between them, named by the one that stands first
  const root = new Map([...at.keys()].map((k) => [k, k]));
  const rootOf = (k: string): string => { while (root.get(k) !== k) k = root.get(k)!; return k; };
  for (const [k, on] of needs) for (const d of on) {
    const a = rootOf(k), b = rootOf(d);
    if (a !== b) root.set(at.get(a)! < at.get(b)! ? b : a, at.get(a)! < at.get(b)! ? a : b);
  }
  const tied = new Set([...needs].flatMap(([k, on]) => [k, ...on]));
  // a run in which everything waits still counts from 1, and stands with what waits
  const base = new Map<string, number>();
  for (const k of tied) base.set(rootOf(k), Math.min(base.get(rootOf(k)) ?? Infinity, stepOf(k)));
  const key = (id: string) => {
    const k = unitOfId(id);
    // what waits only for something elsewhere comes after what can be decided now
    return tied.has(k) ? [base.get(rootOf(k))! > 1 ? 1 : 0, at.get(rootOf(k))!, stepOf(k), at.get(k)!] : [waitsFor[id] ? 1 : 0, at.get(k)!, 0, 0];
  };
  const index = new Map(ids.map((id, i) => [id, i]));
  const order = [...ids].sort((a, b) => { const x = key(a), y = key(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || x[3] - y[3] || index.get(a)! - index.get(b)!; });

  const place: Record<string, RunPlace> = {};
  const first = new Map<string, string>();
  const size = new Map<string, number>();
  for (const id of order) if (tied.has(unitOfId(id))) { const r = rootOf(unitOfId(id)); if (!first.has(r)) first.set(r, id); size.set(r, (size.get(r) ?? 0) + 1); }
  const saidSteps = new Set<string>();
  // does the unit rest on a listed one of the step before it? If not, only something elsewhere put it in its step
  const follows = (k: string) => [...(needs.get(k) ?? [])].some((d) => stepOf(d) === stepOf(k) - 1);
  const afterOf = (r: string, step: number): RunPlace['after'] => {
    if (step === 1) return 'nothing';
    const said = [...tied].filter((k) => rootOf(k) === r && stepOf(k) === step).map(follows);
    return said.every(Boolean) ? 'before' : said.some(Boolean) ? 'either' : 'elsewhere';
  };
  for (const id of order) {
    const k = unitOfId(id);
    if (!tied.has(k)) continue;
    const r = rootOf(k), step = stepOf(k), stepKey = `${r} ${step}`;
    place[id] = { run: first.get(r)!, step: step - base.get(r)! + 1, after: afterOf(r, step), startsRun: first.get(r) === id, startsStep: !saidSteps.has(stepKey), size: size.get(r)! };
    saidSteps.add(stepKey);
  }
  const together: Record<string, number> = {};
  const withOthers: Record<string, string[]> = {};
  for (const id of order) {
    const all = members.get(unitOfId(id));
    if (!all) continue;
    const mates = order.filter((x) => unitOfId(x) === unitOfId(id));
    if (mates.length > 1 && mates[0] === id) together[id] = mates.length;
    const others = all.filter((x) => x !== id && !index.has(x));
    if (others.length) withOthers[id] = others;
  }
  return { order, place, together, waitsFor, withOthers };
}
