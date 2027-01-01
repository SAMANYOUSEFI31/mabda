/**
 * Helpers for the Change log (docs/current/engineering/data-model.md → Change). Pure.
 * A Change is append-only; its `reason` lives only here — never in an object's text and never in a model prompt.
 */

import type { ContextChange, ContextChangeActor, ContextChangeKind, ContextObject, ObjectSource, ContextState } from '../types';

export const TRACKED_FIELDS = ['type', 'title', 'content', 'nodeId', 'slotKey', 'provenance', 'status', 'reach', 'effectNodeIds', 'validUntil', 'assumption', 'reviewBy', 'record', 'facets', 'examples', 'observedOn', 'alsoIn'] as const;
export type TrackedField = (typeof TRACKED_FIELDS)[number];
const CONTENT_FIELDS: TrackedField[] = ['type', 'title', 'content', 'reach', 'effectNodeIds', 'validUntil', 'assumption', 'record', 'examples', 'observedOn']; // where / how long an object applies changes what outputs see

/** only the fields that differ, as {before, after}; undefined when nothing differs */
export function diffFields(a: Partial<ContextObject>, b: Partial<ContextObject>, fields: readonly TrackedField[] = TRACKED_FIELDS): { before: Record<string, unknown>; after: Record<string, unknown> } | undefined {
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const f of fields) {
    const x = a[f] ?? null;
    const y = b[f] ?? null;
    if (typeof x === 'object' || typeof y === 'object' ? JSON.stringify(x) !== JSON.stringify(y) : x !== y) { before[f] = x; after[f] = y; }
  }
  return Object.keys(after).length ? { before, after } : undefined;
}

/** the kind a status transition is recorded as */
export function statusChangeKind(from: ContextState, to: ContextState): ContextChangeKind {
  if (from === 'Proposed' && to === 'Confirmed') return 'proposal_accepted';
  if (from === 'Proposed' && to === 'Archived') return 'proposal_rejected';
  if (to === 'Archived') return 'archived';
  if (to === 'Superseded') return 'superseded';
  return 'status_changed';
}

const ACTOR_OF_SOURCE: Record<ObjectSource['kind'], ContextChangeActor> = {
  mcp: 'mcp', chat: 'chat', coach: 'coach', file: 'import', note: 'import', paste: 'import', asset: 'import', user: 'user',
};
/** who is behind an object that arrives with a `source` (no source = the user typed it) */
export function actorOfSource(source?: ObjectSource): { actor: ContextChangeActor; label?: string } {
  if (!source) return { actor: 'user' };
  return { actor: ACTOR_OF_SOURCE[source.kind] ?? 'system', ...(source.label ? { label: source.label } : {}) };
}

/**
 * What a decision record SAYS, without its review date: the date is a reminder for her (like an assumption's `reviewBy`), no output
 * or request reads it, so moving it («هنوز زود است») is not a new version and stales nothing (decisions §۴۹)
 */
export const recordSays = (r: unknown): string => { if (!r || typeof r !== 'object') return 'null'; const { reviewOn: _r, ...rest } = r as Record<string, unknown>; return JSON.stringify(Object.keys(rest).length ? rest : null); };
const onlyReviewDate = (c: { before?: Record<string, unknown>; after?: Record<string, unknown> }): boolean =>
  !!c.after && Object.keys(c.after).every((f) => f === 'record' || !CONTENT_FIELDS.includes(f as TrackedField)) && 'record' in c.after && recordSays(c.before?.record) === recordSays(c.after.record);

/**
 * The effect went along with a removed section (§۱۹۵): nobody weighed the item, so this neither counts as a look at it (that would hide a
 * review it waits for) nor as new words for what rests on it. An edit of the effect by hand is a new version; this one never is.
 */
const effectFollowed = (c: Pick<ContextChange, 'after'> & Partial<Pick<ContextChange, 'fromVersion' | 'toVersion'>>): boolean =>
  !!c.after && 'effectNodeIds' in c.after && c.toVersion !== undefined && c.toVersion === c.fromVersion && !CONTENT_FIELDS.some((f) => f !== 'effectNodeIds' && f in c.after!);

/** a change that altered what the object SAYS (not just where it lives or its status) */
export function isContentChange(c: Pick<ContextChange, 'kind' | 'after'> & Partial<Pick<ContextChange, 'before' | 'fromVersion' | 'toVersion'>>): boolean {
  if (c.kind === 'edited' && (onlyReviewDate(c as { before?: Record<string, unknown>; after?: Record<string, unknown> }) || effectFollowed(c))) return false;
  if (c.kind === 'superseded' || c.kind === 'archived') return true;
  if (c.kind === 'contradiction_resolved') return (c.after as { status?: string } | undefined)?.status === 'Superseded' || !!c.after && CONTENT_FIELDS.some((f) => f in c.after!);
  if (c.kind === 'edited') return !!c.after && CONTENT_FIELDS.some((f) => f in c.after!);
  return false;
}

/** changes that count as «this object was looked at / written by someone» for the review baseline (linking its dependencies counts: the user just looked at it) */
export function isBaselineChange(c: Parameters<typeof isContentChange>[0]): boolean {
  return c.kind === 'created' || c.kind === 'imported' || c.kind === 'proposal_accepted' || c.kind === 'review_accepted' || (c.kind === 'edited' && (isContentChange(c) || (!!c.after && 'dependsOn' in c.after)));
}

/** why something is in another section when its own was removed: one sentence for an item and for a thought (decisions §۱۶۳). Where it went is not in it: the row's own line names that */
export const sectionGone = (from: string, withSubsections = false): string =>
  `بخش «${from}» ${withSubsections ? 'با زیربخش‌هایش بایگانی شد' : 'حذف شد'}`;
/** the undo of a removal, said with the removal's own name */
export const broughtBack = (removal: string): string => `${removal} — برگردانده شد.`;

/** «imported» says no more than «created»: where a text came from is hers to know (decisions §۱۶۳) */
export const CHANGE_KIND_FA: Record<ContextChangeKind, string> = {
  created: 'ثبت شد', edited: 'ویرایش شد', status_changed: 'وضعیت عوض شد', superseded: 'جایگزین شد', archived: 'بایگانی شد',
  proposal_accepted: 'پیشنهاد تأیید شد', proposal_rejected: 'پیشنهاد رد شد', contradiction_resolved: 'تناقض حل شد', imported: 'ثبت شد', review_accepted: 'بدون تغییر پذیرفته شد', outcome_noted: 'نتیجه ثبت شد', node_from_note: 'بخش از یادداشت ساخته شد', node_restored: 'بخش برگشت', purged: 'یک مورد حذف دائمی شد', node_deleted: 'بخش حذف شد', node_moved: 'بخش جابه‌جا شد',
  metric_created: 'پایش ثبت شد', metric_edited: 'پایش ویرایش شد', metric_archived: 'پایش بایگانی شد', metric_restored: 'پایش برگشت', measurement_added: 'عدد ثبت شد', measurement_proposed: 'عدد پیشنهاد شد', measurement_removed: 'عدد حذف شد',
};
/** said beside a change only when the product did it without her; every other change is an act of hers, whoever wrote the text (§۱۶۴) */
export const doneBy = (c: Pick<ContextChange, 'actor' | 'actorLabel'>): string => (c.actor === 'system' ? ['سامانه', c.actorLabel].filter(Boolean).join('، ') : '');

const IN_BASIS: ReadonlyArray<unknown> = ['Confirmed', 'Needs Review'] satisfies ContextState[];
/**
 * «تغییرهای مبنا»: the changes of what is confirmed, newest first. A suggestion that came, was edited or was refused never was in the
 * basis (Home says so above them: «تا تأیید نکنی، به مبنا نمی‌روند»), so it changed nothing there; from its approval on, it did.
 * The status an item had at each step is read back from the one it has now, by the before and after every change keeps.
 */
export function basisChanges(changes: ContextChange[], objects: Array<Pick<ContextObject, 'id' | 'status'>>): ContextChange[] {
  const now = new Map<string, unknown>(objects.map((o) => [o.id, o.status]));
  // two steps in one moment stay in the order they were recorded in (the log is kept oldest first)
  return [...changes].reverse().sort((a, b) => b.at.localeCompare(a.at)).filter((c) => {
    if (!now.has(c.objectId)) return false;
    const after = c.after?.status ?? now.get(c.objectId);
    const born = c.kind === 'created' || c.kind === 'imported';
    const before = born ? undefined : c.before?.status ?? after;
    now.set(c.objectId, before);
    return IN_BASIS.includes(after) || IN_BASIS.includes(before);
  });
}

/** the latest changed ITEMS, newest first, one line each (three edits of one truth do not fill three lines), whenever they were (§۴۹) */
export function latestItemChanges(changes: ContextChange[], objects: Array<{ id: string }>, n = 3): ContextChange[] {
  const here = new Set(objects.map((o) => o.id));
  const out: ContextChange[] = [];
  const seen = new Set<string>();
  for (const c of [...changes].sort((a, b) => b.at.localeCompare(a.at))) {
    if (!here.has(c.objectId) || seen.has(c.objectId)) continue;
    seen.add(c.objectId); out.push(c);
    if (out.length === n) break;
  }
  return out;
}
