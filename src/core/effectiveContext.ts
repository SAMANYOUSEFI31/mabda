/**
 * What is IN FORCE at a node — the one answer every consumer shares (AI generation guardrails, node chat, the Context
 * pack, the output validator and the «آنچه اینجا اثر دارد» view). Pure.
 *
 * Rules (docs/current/product/domain-rules.md):
 *  • an object in node M applies to M and to M's sub-nodes — never to M's parent and never to a sibling;
 *  • a Constraint (or anything marked reach = 'global') applies everywhere;
 *  • an `overrides` relation switches an ancestor or a global object off for the source's node and its sub-tree only,
 *    and only while the overriding object is approved and not expired;
 *  • `validUntil` in the past → expired: kept in history, never in force.
 */

import type { ContextObject, ContextRelationship, TreeNode } from '../types';
import { ancestorIds } from './nodeTree';
import { isActiveContext } from './contextStatus';
import { canSetAside, isExpired } from './validity';
import { defaultReach } from './kinds';

export type Origin = 'own' | 'inherited' | 'global' | 'overridden' | 'expired';

export interface EffectiveItem {
  object: ContextObject;
  origin: Origin;
  /** the section it is REGISTERED in (§۱۹۰), never the one its effect was put on: `origin` says how it reaches here, this says where it is
   *  kept. With more than one place (§۸۷), the nearest on the way up. The same as the node asked about only when it is registered there */
  fromNodeId: string;
  /** origin = 'overridden': the object that switched it off */
  overriddenBy?: string;
}

export const ORIGIN_FA: Record<Origin, string> = { own: 'مال این بخش', inherited: 'از بخش بالاتر', global: 'همه‌جا', overridden: 'کنار گذاشته‌شده', expired: 'قدیمی' };
/** origins that are in force */
export const IN_FORCE: ReadonlySet<Origin> = new Set<Origin>(['own', 'inherited', 'global']);

export const reachOf = (o: Pick<ContextObject, 'type' | 'reach'>): 'global' | 'position' => o.reach ?? defaultReach(o.type);

export { isExpired } from './validity';

/** A live exception can override an ancestor, or a global target in another branch. */
function validOverrides(objects: ContextObject[], nodes: TreeNode[], relations: ContextRelationship[], now: Date | string | number) {
  const byId = new Map(objects.map((o) => [o.id, o]));
  const out: Array<{ by: ContextObject; target: ContextObject }> = [];
  for (const r of relations) {
    if (r.type !== 'overrides') continue;
    const by = byId.get(r.sourceId), target = byId.get(r.targetId);
    if (!by || !target || !canSetAside(by, now)) continue;
    if (overrideProblem(by, target, nodes)) continue;
    out.push({ by, target });
  }
  return out;
}

/** why an `overrides` edge would not be accepted (the repo and the UI use the same words) */
export function overrideProblem(by: ContextObject | undefined, target: ContextObject | undefined, nodes: TreeNode[]): string | undefined {
  if (!by || !target) return 'یکی از دو مورد پیدا نشد.';
  if (by.id === target.id) return 'یک مورد را نمی‌شود با خودش کنار گذاشت.';
  const branch = effectPlacesOf(by)[0];
  if (!branch) return 'اول دامنهٔ اثر این مورد را مشخص کن.';
  if (effectPlacesOf(target).includes(branch)) return 'برای کنار گذاشتن، موردها باید در دو بخش متفاوت باشند.';
  if (reachOf(target) !== 'global' && !effectPlacesOf(target).some((p) => ancestorIds(nodes, branch).includes(p))) return 'چیزی را که کنار می‌گذاری باید در یکی از بخش‌های بالاتر باشد یا همه‌جا به کار برود.';
  return undefined;
}

/** every section an item stands in: its one home first, then «بخش‌های دیگر» (decisions §۸۷). Never a copy: the same id */
export const placesOf = (o: Pick<ContextObject, 'nodeId' | 'alsoIn'>): string[] => [o.nodeId, ...(o.alsoIn ?? []).filter((x) => x !== o.nodeId)].filter(Boolean);
export const effectPlacesOf = (o: Pick<ContextObject, 'nodeId' | 'alsoIn' | 'effectNodeIds'>): string[] => o.effectNodeIds ?? placesOf(o);
/**
 * The effect of an item after sections are removed (§۱۹۵), or undefined when it did not point at any of them. It goes where their content
 * goes (`to`), in the same place of the list; with no such place it only leaves them. It never climbs to a parent by itself: that would
 * widen a rule nobody widened. An empty list is «applies in no section», which the removal says before it is done.
 */
export function effectAfterRemoval(o: Pick<ContextObject, 'nodeId' | 'alsoIn' | 'effectNodeIds'>, gone: ReadonlySet<string>, to?: string): string[] | undefined {
  const was = effectPlacesOf(o);
  if (!was.some((p) => gone.has(p))) return undefined;
  return [...new Set(was.flatMap((p) => (!gone.has(p) ? [p] : to ? [to] : [])))];
}
export const proposalHasScope = (o: Pick<ContextObject, 'nodeId' | 'reach' | 'effectNodeIds'>): boolean =>
  o.reach === 'global' || (o.effectNodeIds === undefined ? !!o.nodeId : o.reach === 'position' && o.effectNodeIds.length > 0);

/**
 * Every live object that could touch `nodeId`, each with where it comes from. Items with origin overridden / expired are
 * listed (so the UI can say why) but are NOT in force — use `inForce` / `effectiveObjects` for what a model may see.
 */
export function effectiveFor(nodeId: string, objects: ContextObject[], nodes: TreeNode[], relations: ContextRelationship[], now: Date | string | number): EffectiveItem[] {
  const chain = ancestorIds(nodes, nodeId); // the node and its parents, nearest first
  const inChain = new Set(chain);
  const overrides = validOverrides(objects, nodes, relations, now).filter((x) => inChain.has(effectPlacesOf(x.by)[0])); // only overrides whose subtree contains this node
  const killedBy = new Map<string, string>();
  for (const { by, target } of overrides) if (!killedBy.has(target.id)) killedBy.set(target.id, by.id);
  const rank = (i: EffectiveItem) => (i.origin === 'own' ? 0 : i.origin === 'inherited' ? 1 : i.origin === 'global' ? 2 : 3);
  /** the nearest section it reaches this node from: the order of the list, not a place to name */
  const near = new Map<string, number>();
  const out: EffectiveItem[] = [];
  for (const o of objects) {
    if (!isActiveContext(o) || (o.status === 'Proposed' && (!o.nodeId || !proposalHasScope(o)))) continue;
    // «بخش‌های دیگر» (§۸۷): an item stands in each of its places; it reaches this node from the nearest one (one item, listed once)
    const anchors = effectPlacesOf(o);
    const at = chain.find((p) => anchors.includes(p));
    const here = at !== undefined;
    if (!here && reachOf(o) !== 'global') continue;
    const base: Origin = at === nodeId ? 'own' : here ? 'inherited' : 'global';
    const places = placesOf(o);
    const item: EffectiveItem = { object: o, origin: base, fromNodeId: chain.find((p) => places.includes(p)) ?? o.nodeId };
    near.set(o.id, chain.indexOf(at ?? o.nodeId));
    if (isExpired(o, now)) item.origin = 'expired';
    else if (killedBy.has(o.id) && at !== nodeId) { item.origin = 'overridden'; item.overriddenBy = killedBy.get(o.id); }
    out.push(item);
  }
  return out.sort((a, b) => rank(a) - rank(b) || near.get(a.object.id)! - near.get(b.object.id)! || a.object.createdAt.localeCompare(b.object.createdAt) || a.object.id.localeCompare(b.object.id));
}

export const inForce = (items: EffectiveItem[]): EffectiveItem[] => items.filter((i) => i.object.status === 'Confirmed' && IN_FORCE.has(i.origin));

/** the exceptions in force on an item: who sets it aside, for that one's section and its sub-sections. An item that itself stands in the section stays */
export const exceptionsOf = (o: ContextObject, objects: ContextObject[], nodes: TreeNode[], relations: ContextRelationship[], now: Date | string | number): ContextObject[] =>
  relations.some((r) => r.type === 'overrides' && r.targetId === o.id)
    ? validOverrides(objects, nodes, relations, now).filter((x) => x.target.id === o.id && !effectPlacesOf(o).includes(effectPlacesOf(x.by)[0])).map((x) => x.by)
    : [];

/** what `by` will set aside once it is approved: said while it waits, so the approval hides nothing (decisions §۱۲۸). When it takes the
 *  place of another item (`replaces`) it takes that one's exceptions too: news only where it stands in another section */
export const waitingExceptions = (by: ContextObject, objects: ContextObject[], nodes: TreeNode[], relations: ContextRelationship[], replaces?: ContextObject): ContextObject[] => {
  if (by.status !== 'Proposed') return [];
  const ids = new Set(relations.filter((r) => r.type === 'overrides' && (r.sourceId === by.id || (!!replaces && replaces.nodeId !== by.nodeId && r.sourceId === replaces.id))).map((r) => r.targetId));
  return ids.size ? objects.filter((o) => ids.has(o.id) && isActiveContext(o) && !overrideProblem(by, o, nodes)) : [];
};

/** the objects a model may see at this node */
export const effectiveObjects = (nodeId: string, objects: ContextObject[], nodes: TreeNode[], relations: ContextRelationship[], now: Date | string | number): ContextObject[] =>
  inForce(effectiveFor(nodeId, objects, nodes, relations, now)).map((i) => i.object);
