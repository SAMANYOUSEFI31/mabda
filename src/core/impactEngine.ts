/**
 * Impact engine (decisions v3.1 §3): when a Context object changes, assets built from the old version become «stale».
 * Pure: input = assets (with usedContext = exact id+version injected) + current objects.
 */

import { nowMs } from './clock';
import { basisReadAt } from './outputText';
import type { AnsweredChange, ContextChange, ContextObject, ContextRelationship, GeneratedDeliverable, Measurement, Metric, Thought, TreeNode, UsedContextRef } from '../types';
import { withAssumptions } from './assumptions';
import { placeOf } from './nodeTree';
import { latestOf } from './metrics';
import { formatNumber } from '../ui/format';
import { clipWords } from './said';
import { needsReview } from './decisionGraph';
import type { ReviewNeed } from './decisionGraph';
import { isExpired } from './validity';
import { isRecordOfEvent } from './kinds';

export type StaleReasonKind = 'version_changed' | 'superseded' | 'archived' | 'removed' | 'dependency_changed' | 'number_changed' | 'scope_changed' | 'expired';

export interface StaleReason {
  kind: StaleReasonKind;
  objectId: string;
  /** the object that is current now (for superseded: the head of the chain) */
  currentId?: string;
  title: string;
  usedVersion: number;
  currentVersion?: number;
  /** dependency_changed: the object it rests on that changed (and when) */
  dependencyId?: string;
  changedAt?: string;
  /** number_changed: the newer recorded number that differs from the one the output carried */
  measurementId?: string;
  /** scope_changed: the section the item stands in now */
  nodeId?: string;
  /** Persian, ready for the UI */
  message: string;
}

export interface StaleAsset {
  deliverableId: string;
  reasons: StaleReason[];
  /** changes whenever the set of reasons changes — the one-time half-price rebuild is tied to it */
  signature: string;
}

const FA = '۰۱۲۳۴۵۶۷۸۹';
const fa = (n: number) => String(n).replace(/[0-9]/g, (d) => FA[Number(d)]);

/** follow supersededById to the newest object (cycle-safe) */
function headOf(start: ContextObject, byId: Map<string, ContextObject>): ContextObject {
  let cur = start;
  const seen = new Set<string>();
  while (cur.supersededById && !seen.has(cur.id)) {
    seen.add(cur.id);
    const next = byId.get(cur.supersededById);
    if (!next) break;
    cur = next;
  }
  return cur;
}

/** the rows of a log by item, made once for a log: it is asked for each item of each output, and a log is only ever replaced, not changed in place */
const byItem = new WeakMap<ContextChange[], Map<string, ContextChange[]>>();
function rowsOf(changes: ContextChange[]): Map<string, ContextChange[]> {
  let rows = byItem.get(changes);
  if (!rows) {
    byItem.set(changes, rows = new Map());
    for (const c of changes) { const own = rows.get(c.objectId); if (own) own.push(c); else rows.set(c.objectId, [c]); }
  }
  return rows;
}

/** the versions between the one the output carried and today's differ only in «معتبر تا»: the text it was built on is the same one */
function onlyDateMoved(obj: ContextObject, from: number, changes: ContextChange[] | undefined): boolean {
  const steps = (changes ? rowsOf(changes).get(obj.id) ?? [] : []).filter((c) => (c.toVersion ?? 0) > from && c.toVersion !== c.fromVersion);
  const covered = new Set(steps.map((c) => c.toVersion));
  for (let v = from + 1; v <= obj.version; v++) if (!covered.has(v)) return false; // a step the log does not tell: nothing is proven
  return steps.every((c) => { const keys = Object.keys({ ...c.before, ...c.after }); return keys.length > 0 && keys.every((k) => k === 'validUntil'); });
}

/** the versions since the output only changed where the item applies, or wrote down the effect a storage move kept */
function onlyEffectMoved(obj: ContextObject, from: number, changes: ContextChange[] | undefined): boolean {
  const steps = (changes ? rowsOf(changes).get(obj.id) ?? [] : []).filter((c) => (c.toVersion ?? 0) > from && c.toVersion !== c.fromVersion);
  const covered = new Set(steps.map((c) => c.toVersion));
  for (let v = from + 1; v <= obj.version; v++) if (!covered.has(v)) return false;
  const effect = new Set(['effectNodeIds', 'reach', 'nodeId', 'alsoIn']);
  return steps.length > 0 && steps.every((c) => {
    const keys = Object.keys({ ...c.before, ...c.after });
    return keys.length > 0 && keys.every((k) => effect.has(k)) && keys.some((k) => k === 'effectNodeIds' || k === 'reach');
  });
}

/** `place(nodeId)` is the section's place in the tree now (nodeTree.placeOf); without it only a change of section is seen */
export function reasonFor(used: UsedContextRef, byId: Map<string, ContextObject>, place?: (nodeId: string) => string, changes?: ContextChange[], now: Date | string | number = nowMs()): StaleReason | null {
  const obj = byId.get(used.id);
  if (!obj) {
    return { kind: 'removed', objectId: used.id, title: used.id, usedVersion: used.version, message: 'یکی از موردهایی که در آن به کار رفته دیگر نیست.' };
  }
  // a working assumption the output carried (it lives in «فکر»; the engines see it flagged), reviewed since: say which way
  if (obj.assumption && obj.status === 'Superseded' && obj.supersededById) {
    const head = headOf(obj, byId);
    return { kind: 'superseded', objectId: obj.id, currentId: head.id, title: head.title, usedVersion: used.version, currentVersion: head.version, message: `فرض «${obj.title}» درست بود و حالا «${head.title}» در مبناست.` };
  }
  if (obj.assumption && obj.status === 'Archived') {
    return { kind: 'archived', objectId: obj.id, title: obj.title, usedVersion: used.version, currentVersion: obj.version, message: `فرض «${obj.title}» غلط بود.` };
  }
  if (obj.status === 'Superseded') {
    const head = headOf(obj, byId);
    if (head.status === 'Archived') {
      return { kind: 'archived', objectId: obj.id, currentId: head.id, title: head.title, usedVersion: used.version, currentVersion: head.version, message: `«${head.title}» بایگانی شد.` };
    }
    if (head.id !== obj.id) {
      // «keep this one» resolutions supersede an object with an existing one, whose version need not be higher
      if (head.version <= used.version) {
        return { kind: 'superseded', objectId: obj.id, currentId: head.id, title: head.title, usedVersion: used.version, currentVersion: head.version, message: `«${obj.title}» با «${head.title}» جایگزین شد.` };
      }
      return {
        kind: 'superseded', objectId: obj.id, currentId: head.id, title: head.title, usedVersion: used.version, currentVersion: head.version,
        message: `«${head.title}» از نسخهٔ ${fa(used.version)} به ${fa(head.version)} تغییر کرد.`,
      };
    }
  }
  if (obj.status === 'Archived') {
    return { kind: 'archived', objectId: obj.id, title: obj.title, usedVersion: used.version, currentVersion: obj.version, message: `«${obj.title}» بایگانی شد.` };
  }
  // «معتبر تا» has passed: the item left the truth by itself, as an archived one did by hand (decisions §۸۹). An observation is a
  // record of a day and has no end
  if (!isRecordOfEvent(obj.type) && isExpired(obj, now)) {
    return { kind: 'expired', objectId: obj.id, title: obj.title, usedVersion: used.version, currentVersion: obj.version, message: `اعتبار «${obj.title}» گذشت.` };
  }
  if (obj.version > used.version && onlyEffectMoved(obj, used.version, changes)) {
    return { kind: 'scope_changed', objectId: obj.id, title: obj.title, usedVersion: used.version, currentVersion: obj.version, nodeId: obj.nodeId, message: `دامنهٔ اثر «${obj.title}» عوض شد.` };
  }
  if (obj.version > used.version && !onlyDateMoved(obj, used.version, changes)) {
    return {
      kind: 'version_changed', objectId: obj.id, title: obj.title, usedVersion: used.version, currentVersion: obj.version,
      message: `${obj.assumption ? 'فرض ' : ''}«${obj.title}» از نسخهٔ ${fa(used.version)} به ${fa(obj.version)} تغییر کرد.`,
    };
  }
  // a storage move keeps the effect where it was, so an output that recorded the old place is not asked to look again.
  // the same storage section, moved elsewhere in the tree, still changes what reaches it
  if (used.place && place && obj.nodeId && (!used.nodeId || used.nodeId === obj.nodeId)) {
    const now = place(obj.nodeId);
    if (now !== used.place) return { kind: 'scope_changed', objectId: obj.id, title: obj.title, usedVersion: used.version, currentVersion: obj.version, nodeId: now, message: `«${obj.title}» با بخشش به جای دیگری از درخت رفت.` };
  }
  return null;
}

export const staleSignature = (reasons: StaleReason[]): string =>
  reasons.map((r) => `${r.objectId}>${r.currentId ?? r.objectId}@${r.currentVersion ?? 'x'}:${r.kind}${r.nodeId ? `^${r.nodeId}` : ''}${r.kind === 'scope_changed' && r.changedAt ? `@${r.changedAt}` : ''}${r.dependencyId ? `~${r.dependencyId}@${r.changedAt ?? ''}` : ''}${r.measurementId ? `#${r.measurementId}` : ''}`).sort().join('|');

/** one reason as the exact change it is about: another version, date or number is another change */
export const staleKey = (r: StaleReason): AnsweredChange => ({
  ids: [r.objectId, r.currentId, r.dependencyId, r.measurementId].filter((x): x is string => !!x),
  state: [r.kind, r.currentVersion ?? '', r.changedAt ?? '', r.nodeId ?? ''].join('@'),
});
const sameKey = (a: AnsweredChange, b: AnsweredChange) => a.state === b.state && a.ids.join('|') === b.ids.join('|');

/**
 * «هنوز درست است» on an output (decisions §۱۰۹): she saw these reasons and the text still holds, so exactly these stop being said.
 * `reasons` = the ones on screen when she answered, never recomputed: a change that arrived meanwhile was not seen, so it is not answered.
 */
export function answerStale<T extends Pick<GeneratedDeliverable, 'stillRight'>>(d: T, reasons: StaleReason[]): T {
  const before = d.stillRight ?? [];
  const added = reasons.map(staleKey).filter((k) => !before.some((b) => sameKey(b, k)));
  return { ...d, stillRight: [...before, ...added] };
}

/**
 * The outputs that have a question of their own now (§۱۰۹): one whose every reason is an item she is already asked about («قدیمی»,
 * not looked at yet) waits for that answer. It stays «قدیمی» in «خروجی‌ها»; it is only not asked twice. `reviews` = every «قدیمی» decided on
 * Home, asked or waiting behind another: an output on the second kind waits for the same first answer.
 */
export function askedOutputs(stale: StaleAsset[], reviews: { has: (id: string) => boolean }): StaleAsset[] {
  return stale.filter((s) => !s.reasons.every((r) => r.kind === 'dependency_changed' && reviews.has(r.objectId)));
}

function overrideReason(used: UsedContextRef, byId: Map<string, ContextObject>, changes: ContextChange[], builtAt?: string): StaleReason | null {
  const obj = byId.get(used.id);
  if (!obj) return null;
  for (let i = changes.length - 1; i >= 0; i--) {
    const c = changes[i];
    if (builtAt && c.at <= builtAt) continue;
    const before = c.before?.overrides, after = c.after?.overrides;
    if (!Array.isArray(before) || !Array.isArray(after)) continue;
    const changed = [...before, ...after].filter((id) => before.includes(id) !== after.includes(id));
    if (!changed.length || (c.objectId !== used.id && !changed.includes(used.id))) continue;
    return {
      kind: 'scope_changed', objectId: obj.id, title: obj.title, usedVersion: used.version, currentVersion: obj.version, changedAt: c.at,
      message: `کاربرد «${obj.title}» در بخش‌ها عوض شد؛ کاربردش در این خروجی را دوباره ببین.`,
    };
  }
  return null;
}

/** an object the asset used rests on another object that changed since — and nobody has reviewed it (derived, see decisionGraph.needsReview) */
function dependencyReason(used: UsedContextRef, byId: Map<string, ContextObject>, review: Map<string, ReviewNeed>, builtAt?: string): StaleReason | null {
  const need = review.get(used.id);
  const obj = byId.get(used.id);
  if (!need || !obj) return null;
  // a rebuild reads the Context again: only changes AFTER the asset was built make it stale
  const fresh = need.changedDependencies.filter((c) => !builtAt || c.at > builtAt);
  if (!fresh.length) return null;
  const last = fresh[fresh.length - 1];
  const dep = byId.get(last.id);
  const depTitle = dep ? (dep.supersededById ? byId.get(dep.supersededById)?.title ?? dep.title : dep.title) : last.id;
  return {
    kind: 'dependency_changed', objectId: obj.id, title: obj.title, usedVersion: used.version, currentVersion: obj.version, dependencyId: last.id, changedAt: last.at,
    message: `«${obj.title}» به «${depTitle}» وابسته است و «${depTitle}» عوض شده و هنوز نگاهش نکرده‌ای.`,
  };
}

export interface NumbersNow { metrics: Metric[]; measurements: Measurement[] }

/**
 * A monitored number the output carried, and a newer confirmed number with another value since (owner decision, §۴۲): only the
 * outputs whose text carried this number go stale, never the others. A stopped monitor, the same value again or no newer number:
 * nothing. The number the output carried being removed counts too, when what is recorded now differs.
 */
export function numberReason(used: UsedContextRef, byId: Map<string, ContextObject>, numbers: NumbersNow): StaleReason | null {
  const n = used.number;
  if (!n) return null;
  const metric = numbers.metrics.find((m) => m.id === n.metricId);
  if (!metric || metric.archived) return null;
  const last = latestOf(metric.id, numbers.measurements);
  if (!last || last.id === n.measurementId || last.value === n.value) return null;
  const carriedStill = numbers.measurements.some((x) => x.id === n.measurementId && x.status === 'Confirmed');
  if (carriedStill && last.at < n.at) return null;
  const obj = byId.get(used.id);
  const title = obj?.title ?? metric.name;
  const unit = metric.unit ? ` ${metric.unit}` : '';
  return {
    kind: 'number_changed', objectId: used.id, title, usedVersion: used.version, currentVersion: obj?.version, measurementId: last.id, changedAt: last.at,
    message: `عدد «${title}» از ${formatNumber(n.value, 2)}${unit} به ${formatNumber(last.value, 2)}${unit} رسید.`,
  };
}

/** the rows of the log about where an item applies: only a few, and the log has no cap, so they are looked for once */
const scopeChangesOf = (changes?: ContextChange[]) => changes?.filter((c) => Array.isArray(c.before?.overrides) && Array.isArray(c.after?.overrides));

/** what says when an output's text was made (core/outputText.ts) */
type BuiltWhen = { createdAt?: string; rebuildCount?: number; source?: { at?: string }; askedAt?: string };

export function staleReasonsOf(d: Pick<GeneratedDeliverable, 'usedContext' | 'stillRight'> & BuiltWhen, objects: ContextObject[] | Map<string, ContextObject>, review?: Map<string, ReviewNeed>, numbers?: NumbersNow, nodes?: TreeNode[], changes?: ContextChange[], now: Date | string | number = nowMs(), scopeChanges = scopeChangesOf(changes)): StaleReason[] {
  const places = new Map<string, string>();
  const place = nodes ? (id: string) => places.get(id) ?? places.set(id, placeOf(nodes, id)).get(id)! : undefined;
  const byId = objects instanceof Map ? objects : new Map(objects.map((o) => [o.id, o]));
  const out: StaleReason[] = [];
  const seen = new Set<string>();
  // the text's own day, not the record's: an answer brought back by «درخواست دوباره» already read every change before its request was copied (§۱۰۴, §۱۳۴)
  const builtAt = d.createdAt ? basisReadAt({ ...d, createdAt: d.createdAt }) : undefined;
  for (const used of d.usedContext ?? []) {
    // an item taken out of the text says nothing about what changed before it was taken (§۱۱۶)
    const since = used.takenAt && (!builtAt || used.takenAt > builtAt) ? used.takenAt : builtAt;
    // the first reason she has not answered: an answered one must not hide a different change of the same item behind it
    const open = (r: StaleReason | null) => (r && !d.stillRight?.some((k) => sameKey(k, staleKey(r))) ? r : null);
    const r = open(reasonFor(used, byId, place, changes, now)) ?? (scopeChanges ? open(overrideReason(used, byId, scopeChanges, since)) : null) ?? (review ? open(dependencyReason(used, byId, review, since)) : null) ?? (numbers ? open(numberReason(used, byId, numbers)) : null);
    if (!r) continue;
    const key = `${r.objectId}:${r.kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

/** The list of stale assets with the reason. Assets without lineage (usedContext empty) are never stale. */
export function computeStaleAssets(
  deliverables: Array<Pick<GeneratedDeliverable, 'id' | 'usedContext' | 'stillRight'> & BuiltWhen>,
  objects: ContextObject[],
  /** with the `depends_on` relations and the change log, an asset also goes stale when a decision it rests on changed (`dependency_changed`) */
  graph?: { relationships: ContextRelationship[]; changes: ContextChange[]; numbers?: NumbersNow; /** the tree now: a moved section counts too */ nodes?: TreeNode[] },
  now: Date | string | number = nowMs(),
): StaleAsset[] {
  const review = graph ? needsReview(objects, graph.relationships, graph.changes) : undefined;
  const out: StaleAsset[] = [], byId = new Map(objects.map((o) => [o.id, o])), scope = scopeChangesOf(graph?.changes);
  for (const d of deliverables) {
    const reasons = staleReasonsOf(d, byId, review, graph?.numbers, graph?.nodes, graph?.changes, now, scope);
    if (reasons.length) out.push({ deliverableId: d.id, reasons, signature: staleSignature(reasons) });
  }
  return out;
}

/** «قدیمی» of a whole space, from its lists: the one rule for the server and the page. It is made from almost everything, so it is computed where
 *  the lists are and never sent as something an act changed (docs/decisions §۱۵۵) */
export function staleOf(d: { deliverables: GeneratedDeliverable[]; objects: ContextObject[]; thoughts: Thought[]; relationships: ContextRelationship[]; changes: ContextChange[]; metrics: Metric[]; measurements: Measurement[]; nodes: TreeNode[] }, now: Date | string | number = nowMs()): StaleAsset[] {
  return computeStaleAssets(d.deliverables.filter((x) => !x.archivedAt), withAssumptions(d.objects, d.thoughts, { reviewed: true }), { relationships: d.relationships, changes: d.changes, numbers: { metrics: d.metrics, measurements: d.measurements }, nodes: d.nodes }, now);
}

/** assets that are stale after a change but were not before — the «N خروجی قدیمی شد» number */
export function newlyStale(before: StaleAsset[], after: StaleAsset[]): StaleAsset[] {
  const was = new Map(before.map((s) => [s.deliverableId, s.signature]));
  return after.filter((s) => was.get(s.deliverableId) !== s.signature);
}

/** Sentence for the toast after a change. Empty when nothing is affected. */
export function impactMessage(impact: { count: number; items?: Array<{ title: string }> }): string {
  const items = impact.items ?? [];
  const rest = items.length === 0 ? '' : `${items.length === 1 ? `«${clipWords(items[0].title, 60)}»` : `${fa(items.length)} مورد مبنا`} به این تکیه دارد و قدیمی شد.`;
  const outputs = impact.count > 0 ? `${fa(impact.count)} خروجی ${rest ? 'هم ' : ''}قدیمی شد.` : '';
  return [rest, outputs].filter(Boolean).join(' ');
}

/** the same, said BEFORE a text gives way to another: what will need a look once it does */
export function impactAhead(items: string[], outputs: number): string {
  const rest = items.length === 0 ? '' : `${items.length === 1 ? `«${clipWords(items[0], 60)}»` : `${fa(items.length)} مورد مبنا`} به آن تکیه دارد و قدیمی می‌شود.`;
  const made = outputs > 0 ? `${fa(outputs)} خروجی از آن ساخته شده و قدیمی می‌شود.` : '';
  return [rest, made].filter(Boolean).join(' ');
}

/** the outputs that are behind for exactly the same reasons, together; in the order the outputs came in (decisions §۱۰۴) */
export function staleTogether<T extends { id: string }>(outputs: T[], stale: StaleAsset[]): Array<{ reasons: StaleReason[]; outputs: T[] }> {
  const groups = new Map<string, { reasons: StaleReason[]; outputs: T[] }>();
  for (const o of outputs) {
    const reasons = stale.find((x) => x.deliverableId === o.id)?.reasons ?? [];
    // by the item and the sentence: two items of one name are two changes, and two outputs built on different versions read differently
    const key = reasons.map((r) => `${r.objectId}\u0000${r.message}`).sort().join('\u0001');
    const g = groups.get(key);
    if (g) g.outputs.push(o); else groups.set(key, { reasons, outputs: [o] });
  }
  return [...groups.values()];
}
