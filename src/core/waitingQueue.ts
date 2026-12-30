/**
 * «منتظر تو» on «خانه» is ONE queue (docs/decisions §۱۸۱, §۱۸۲): every thing that waits is one item of it, whatever its kind, and the first
 * three rows are what to do first. This file says which comes first, what stands together in one row, and how the rows keep their place
 * while she works. It draws nothing and guesses nothing: a date, a relation and the day a thing came are all it reads. Pure.
 *
 *   1  a contradiction
 *   2  a day of hers that has come, the oldest first: a validity that ended, a thought to look at again, an outcome to say, a number to record
 *   3  what a change left behind: an item, then an output
 *   4  the rest, the one that has waited longest first. So a new one goes to the end and never hides what she was looking at.
 *      What waits for another answer comes after everything that can be answered now, whatever its age
 */

import type { ContradictionGroup } from './contradictionGroups';
import type { ReviewNeed, WaitingDecisions } from './decisionGraph';
import { WAITING_GROUPS } from './homeActions';
import type { WaitingGroup } from './homeActions';
import type { StaleAsset } from './impactEngine';
import { joinNames } from './said';
import type { NoteThinkingItem } from './thinkingMarkers';
import type { UpkeepItem } from './upkeep';
import type { WaitingSet } from './waitingSet';
import type { ContextObject, GeneratedDeliverable } from '../types';

/** what an item is about, as its card needs it */
export type WaitOf =
  | { group: 'contradictions'; conflict: ContradictionGroup }
  | { group: 'proposals' | 'reviews' | 'drafts'; object: ContextObject }
  | { group: 'due'; thought: NoteThinkingItem }
  | { group: 'outputs'; output: GeneratedDeliverable; reasons: StaleAsset['reasons'] }
  | { group: UpkeepItem['kind']; upkeep: UpkeepItem };

export type WaitItem = WaitOf & {
  id: string;
  /** every id this same question has gone by: a contradiction is named by its first pair, and that pair can be the one that was settled */
  aka: string[];
  title: string;
  tier: 1 | 2 | 3 | 4;
  /** tier 2: the day that came (YYYY-MM-DD) */
  day?: string;
  /** when it began to wait */
  since: string;
  /** 1 = it can be answered now; more = that many answers come before it */
  step: number;
  /** the decision it is a part of, when several are decided together */
  unit?: string;
}

const day = (iso: string) => iso.slice(0, 10);

export function waitItems(set: WaitingSet, from: { reviews?: ReadonlyMap<string, ReviewNeed>; order?: WaitingDecisions } = {}): WaitItem[] {
  const units = new Map<string, string>();
  for (const u of from.order?.stages.flat() ?? []) if (u.concurrent) for (const id of u.ids) units.set(id, u.ids[0]);
  const item = (group: WaitingGroup, key: string, rest: Partial<WaitItem>): WaitItem => ({ group, id: `${group}:${key}`, aka: [`${group}:${key}`], title: '', tier: 4, since: '', step: 1, ...rest }) as WaitItem;
  const stepOf = (id: string) => (set.runs.waitsFor[id] ? Math.max(2, set.runs.place[id]?.step ?? 2) : 1);
  const tierOfUpkeep = { expired: 2, outcomes: 2, numbers: 2, suggested: 4, unlinked: 4 } as const;
  return [
    ...set.conflicts.map((conflict) => item('contradictions', conflict.id, { conflict, tier: 1, aka: conflict.pairs.map((c) => `contradictions:${c.id}`), title: joinNames(conflict.members.map((o) => o.title)) } as Partial<WaitItem>)),
    ...set.due.map((thought) => item('due', thought.id ?? thought.key, { thought, tier: 2, day: thought.reviewBy, title: thought.text } as Partial<WaitItem>)),
    ...set.reviews.map((object) => {
      const need = from.reviews?.get(object.id);
      // marked by hand, with nothing changed under it: nothing is left behind by a change, so it waits with the rest
      return item('reviews', object.id, { object, tier: need?.changedDependencies.length ? 3 : 4, since: need?.since ?? object.updatedAt, title: object.title, unit: units.get(object.id) } as Partial<WaitItem>);
    }),
    ...set.outputs.map(({ output, reasons }) => item('outputs', output.id, { output, reasons, tier: 3, title: output.title } as Partial<WaitItem>)),
    ...set.proposals.map((object) => item('proposals', object.id, { object, since: object.source?.at ?? object.createdAt, step: stepOf(object.id), title: object.title, unit: units.get(object.id) } as Partial<WaitItem>)),
    ...set.drafts.map((object) => item('drafts', object.id, { object, since: object.draft!.at, title: object.title } as Partial<WaitItem>)),
    ...set.upkeep.map((upkeep) => item(upkeep.kind, upkeep.id, { upkeep, tier: tierOfUpkeep[upkeep.kind], day: upkeep.day, since: upkeep.since ?? '', title: upkeep.title } as Partial<WaitItem>)),
  ];
}

/** one row of the queue: one item, the parts of one decision, or the numbers whose day came */
export interface WaitRow { key: string; kind: 'one' | 'together' | 'numbers'; items: WaitItem[] }

const rankOf = (i: WaitItem): Array<string | number> => [
  i.tier,
  i.tier === 2 ? day(i.day ?? i.since) : '',
  i.tier === 3 ? (i.group === 'reviews' ? 0 : 1) : 0,
  i.step,
  i.tier === 1 ? '' : i.since,
];
function byRank(a: Array<string | number>, b: Array<string | number>): number {
  for (let n = 0; n < a.length; n++) if (a[n] !== b[n]) return a[n] < b[n] ? -1 : 1;
  return 0;
}
/** which row an item belongs to: numbers whose day came stand together, and so do the parts of one decision */
const rowKey = (i: WaitItem): string => (i.group === 'numbers' ? 'numbers' : i.unit ? `unit:${i.unit}` : i.id);
const kindOf = (items: WaitItem[]): WaitRow['kind'] => (items.length < 2 ? 'one' : items[0].group === 'numbers' ? 'numbers' : 'together');

/** the rows as she finds them when she comes: a row stands where its most urgent item would */
export function arrangeQueue(items: WaitItem[]): WaitRow[] {
  const rows = new Map<string, WaitItem[]>();
  for (const i of [...items].sort((a, b) => byRank(rankOf(a), rankOf(b)))) rows.set(rowKey(i), [...(rows.get(rowKey(i)) ?? []), i]);
  return [...rows.values()].map((of) => ({ key: of[0].id, kind: kindOf(of), items: of }));
}

/** the place of a row, kept while she is on the page: its own items by every id they have had, the ones that are gone too */
export interface WaitSlot { key: string; ids: string[]; /** it held several numbers: it stays that row when one is left */ numbers?: true }
export const slotsOf = (rows: WaitRow[]): WaitSlot[] => rows.map((r) => ({ key: r.key, ids: r.items.flatMap((i) => i.aka), ...(r.kind === 'numbers' ? { numbers: true as const } : {}) }));

/**
 * The same rows after something changed, with nothing moved (level 6 of the agreed design): what is gone leaves, what comes back (an undo,
 * a refused act) is where it was, what is new goes to the end. Only what is decided together moves, since it may not stand apart.
 */
export function keepQueue(slots: readonly WaitSlot[], items: WaitItem[]): { slots: WaitSlot[]; rows: WaitRow[] } {
  const next: WaitSlot[] = slots.map((s) => ({ ...s, ids: [...s.ids] }));
  const at = new Map<WaitSlot, WaitItem[]>();
  const fresh: WaitItem[] = [];
  const put = (s: WaitSlot, i: WaitItem) => { at.set(s, [...(at.get(s) ?? []), i]); s.ids.push(...i.aka.filter((x) => !s.ids.includes(x))); };
  const unitOf = (s: WaitSlot) => at.get(s)?.find((x) => x.unit)?.unit;
  for (const i of items) {
    const s = next.find((x) => i.aka.some((id) => x.ids.includes(id)));
    if (!s) { fresh.push(i); continue; }
    // one contradiction came apart into two: the second stands right after, in a row of its own
    if (i.group === 'contradictions' && at.get(s)?.length) { const own: WaitSlot = { key: i.id, ids: [] }; next.splice(next.indexOf(s) + 1, 0, own); put(own, i); continue; }
    put(s, i);
  }
  // two rows whose items became parts of one decision: the later comes to the earlier
  for (const s of [...next]) {
    const first = unitOf(s) && next.find((x) => unitOf(x) === unitOf(s));
    if (!first || first === s) continue;
    for (const i of at.get(s)!) { s.ids = s.ids.filter((id) => !i.aka.includes(id)); put(first, i); }
    at.delete(s);
  }
  for (const r of arrangeQueue(fresh)) {
    const mates = r.items[0].unit ? next.find((x) => unitOf(x) === r.items[0].unit) : undefined;
    const s = mates ?? { key: r.key, ids: [], ...(r.kind === 'numbers' ? { numbers: true as const } : {}) };
    if (!mates) next.push(s);
    for (const i of r.items) put(s, i);
  }
  const rows = next.flatMap((s): WaitRow[] => {
    const own = (at.get(s) ?? []).sort((a, b) => Math.min(...a.aka.map((x) => s.ids.indexOf(x))) - Math.min(...b.aka.map((x) => s.ids.indexOf(x))));
    return own.length ? [{ key: s.key, kind: s.numbers ? 'numbers' : kindOf(own), items: own }] : [];
  });
  return { slots: next, rows };
}

/** she comes back to the page: her place is worth keeping only while everything that waits already had one. Something new has its own rank, so the rows are made again */
export const nothingNew = (slots: readonly WaitSlot[], items: WaitItem[]): boolean => { const had = new Set(slots.flatMap((s) => s.ids)); return items.every((i) => i.aka.some((id) => had.has(id))); };

/** how many THINGS some rows hold, and which kinds, the many first: the number on the way to the rest and its line are this same sum */
export function tallyOf(rows: WaitRow[]): { count: number; kinds: Array<{ group: WaitingGroup; count: number }> } {
  const all = rows.flatMap((r) => r.items);
  const n = new Map<WaitingGroup, number>();
  for (const i of all) n.set(i.group, (n.get(i.group) ?? 0) + 1);
  return { count: all.length, kinds: WAITING_GROUPS.filter((g) => n.has(g)).map((group) => ({ group, count: n.get(group)! })).sort((a, b) => b.count - a.count) };
}
