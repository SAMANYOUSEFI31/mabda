/** Shared types and helpers of the Repo domains (server/db/repo/*). */
import { readStatus } from '../../../src/core/contextStatus.ts';
import { KIND_ORDER } from '../../../src/core/kinds.ts';
import { isIsoDate } from '../../../src/core/metrics.ts';
import type { ContextChangeActor, ContextChangeKind, ContextObject, ContextProvenance, ContextState, ContextType, DecisionRecord, FileStatus, MetricExpectation, Note, ObjectDraft, ObjectSource, RedlineExample, StoredFile, Thought, ThoughtSession, ThoughtKind, TreeNode } from '../../../src/types/index.ts';
import crypto from 'node:crypto';
import { nowIso } from '../clock.ts';
import { tehranDay } from '../../../src/core/tehranDate.ts';
import { LABELS_PER_ITEM, cleanLabel } from '../../../src/core/labels.ts';

export interface Scope { userId: string; workspaceId: string }

export type RepoErrorCode = 'not_found' | 'invalid' | 'forbidden' | 'conflict';
export const CHANGED_ELSEWHERE = 'این مورد در دستگاه یا زبانهٔ دیگری تغییر کرده؛ نسخهٔ تازه آمد. تغییرت را دوباره بزن.';
export class RepoError extends Error {
  /** `act`: which act of a group was refused (server/db/routes/together.ts), counted from zero */
  constructor(public code: RepoErrorCode, message: string, public readonly act?: number) { super(message); }
}

/**
 * Ids are global (one primary key per table for everyone), and some come from the browser (an import, a saved chat, an output).
 * Before an upsert by id: if that id already belongs to another person (or, with `sameWorkspace`, another workspace), refuse —
 * an «INSERT OR REPLACE» must never take over someone else's row.
 */
export function claimId(db: { prepare(sql: string): { get(...a: unknown[]): unknown } }, table: string, id: string, s: Scope, opts: { sameWorkspace?: boolean } = {}): void {
  const r = db.prepare(`SELECT user_id, workspace_id FROM ${table} WHERE id = ?`).get(id) as { user_id: string; workspace_id: string } | undefined;
  if (r && (r.user_id !== s.userId || (opts.sameWorkspace !== false && r.workspace_id !== s.workspaceId))) throw new RepoError('forbidden', 'این شناسه مال جای دیگری است.');
}

export const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
export const now = () => nowIso();

/** who did it and why — optional on every mutating call; the actor is otherwise inferred from the object's `source` (none = the user) */
export interface ChangeMeta { actor?: ContextChangeActor; label?: string; reason?: string; kind?: ContextChangeKind }

export interface ImpactResult { count: number; /** items that rest on what changed and are asked about because of it (decisionGraph.newlyAsked) */ items: Array<{ id: string; title: string }>; assets: Array<{ id: string; title: string; reasons: string[] }> }

export const CONTEXT_TYPES: ContextType[] = KIND_ORDER;

export interface ObjectInput {
  type: ContextType; /** older copies and imports may still say «Needs Review»: read with readStatus */ status?: ContextState; provenance: ContextProvenance; title: string; content: string; nodeId: string; source?: ObjectSource; slotKey?: string; reach?: ContextObject['reach']; effectNodeIds?: string[]; validUntil?: string; observedOn?: string; assumption?: boolean; reviewBy?: string; record?: DecisionRecord; facets?: string[]; examples?: unknown;
}

/** reach / validUntil from client input: only valid values survive (anything else = the default) */
export const scopeFields = (i: { reach?: unknown; validUntil?: unknown }): Pick<ContextObject, 'reach' | 'validUntil'> => ({
  ...(i.reach === 'global' || i.reach === 'position' ? { reach: i.reach } : {}),
  ...(typeof i.validUntil === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(i.validUntil) ? { validUntil: i.validUntil } : {}),
});

export const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** an Observation's day (YYYY-MM-DD); on any other kind nothing (decisions §۸۳) */
/** an observation always has its day: the one given, else the Tehran day it was written (`at`); any other kind has none */
export const observedFields = (i: { type?: unknown; observedOn?: unknown }, at: string): Pick<ContextObject, 'observedOn'> =>
  (i.type !== 'Observation' ? {} : { observedOn: typeof i.observedOn === 'string' && DATE.test(i.observedOn) ? i.observedOn : tehranDay(new Date(at)) });
export const str = (v: unknown, max = 600) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
/** a decision's expectation of a Metric: a metric id, a direction, an optional finite target and the date it is looked at */
export function cleanExpectation(v: unknown): MetricExpectation | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const x = v as Record<string, unknown>;
  if (typeof x.metricId !== 'string' || !x.metricId || (x.direction !== 'up' && x.direction !== 'down') || typeof x.by !== 'string' || !isIsoDate(x.by)) return undefined;
  const target = typeof x.targetValue === 'number' && Number.isFinite(x.targetValue) ? x.targetValue : undefined;
  return { metricId: x.metricId, direction: x.direction, ...(target !== undefined ? { targetValue: target } : {}), by: x.by };
}
export function cleanRecord(r: unknown): DecisionRecord | undefined {
  if (!r || typeof r !== 'object') return undefined;
  const x = r as Record<string, unknown>;
  const options = (Array.isArray(x.options) ? x.options : []).slice(0, 12).map((o) => {
    const t = str((o as { title?: unknown })?.title, 160);
    return t ? { title: t, ...(str((o as { rejectedReason?: unknown })?.rejectedReason) ? { rejectedReason: str((o as { rejectedReason?: unknown }).rejectedReason)! } : {}) } : null;
  }).filter((o): o is NonNullable<typeof o> => !!o);
  const out: DecisionRecord = { ...(str(x.question) ? { question: str(x.question)! } : {}), ...(options.length ? { options } : {}), ...(str(x.expectation) ? { expectation: str(x.expectation)! } : {}), ...(typeof x.reviewOn === 'string' && DATE.test(x.reviewOn) ? { reviewOn: x.reviewOn } : {}), ...(cleanExpectation(x.metricExpectation) ? { metricExpectation: cleanExpectation(x.metricExpectation)! } : {}) };
  return Object.keys(out).length ? out : undefined;
}
/** «بخش‌های دیگر» (decisions §۸۷): sections of this space other than the home one, de-duplicated, at most 8; unknown ids dropped */
export function cleanAlsoIn(v: unknown, home: string, nodeIds: ReadonlySet<string>): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = [...new Set(v.filter((x): x is string => typeof x === 'string' && x !== home && nodeIds.has(x)))].slice(0, 8);
  return out.length ? out : undefined;
}
/** «برچسب»ها (decisions §۱۰۵), of an item, a thought or an output: trimmed, de-duplicated, short, a few (src/core/labels.ts) */
export function cleanFacets(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = [...new Set(v.map((x) => (typeof x === 'string' ? cleanLabel(x) : '')).filter(Boolean))].slice(0, LABELS_PER_ITEM);
  return out.length ? out : undefined;
}
/**
 * A Decision's record from client input. An object is never an assumption any more (assumptions live in «فکر», decisions
 * §۵۸): `assumption` / `reviewBy` from an old client are dropped here, so no write path can put one back into «مبنا».
 */
/** an old client (or a script) that still asks for an assumption in «مبنا» is told where it lives, instead of getting a plain fact */
export const noAssumption = (i: { assumption?: unknown }): void => {
  if (i.assumption === true) throw new RepoError('invalid', 'فرض در «مبنا» نیست: آن را در «فکر» بنویس و «رویش کار می‌کنم» را بزن.');
};
export const thinkingFields = (i: { type?: unknown; assumption?: unknown; reviewBy?: unknown; record?: unknown }): Pick<ContextObject, 'record'> => ({
  ...(i.type === 'Decision' && cleanRecord(i.record) ? { record: cleanRecord(i.record) } : {}),
});

/** a draft waits only on a truth: archived, replaced or back as a suggestion, the item keeps it and nothing is asked about it (§۱۴۱) */
const draftWaits = (status: unknown): boolean => readStatus(status).status === 'Confirmed';

export const rowToObject = (r: Record<string, unknown>): ContextObject => ({
  id: r.id as string, workspaceId: r.workspace_id as string, type: r.type as ContextType, ...readStatus(r.status),
  provenance: r.provenance as ContextProvenance, title: r.title as string, content: r.content as string, nodeId: r.node_id as string,
  version: r.version as number, ...(r.source ? { source: JSON.parse(r.source as string) as ObjectSource } : {}), ...(r.slot_key ? { slotKey: r.slot_key as string } : {}), ...(r.facets ? { facets: JSON.parse(r.facets as string) as string[] } : {}), ...(r.also_in ? { alsoIn: JSON.parse(r.also_in as string) as string[] } : {}), ...(r.sample ? { sample: true } : {}), ...(r.assumption ? { assumption: true } : {}), ...(r.review_by ? { reviewBy: r.review_by as string } : {}), ...(r.decision_record ? { record: JSON.parse(r.decision_record as string) as DecisionRecord } : {}), ...(r.reach ? { reach: r.reach as ContextObject['reach'] } : {}), ...(r.valid_until ? { validUntil: r.valid_until as string } : {}), ...(r.observed_on ? { observedOn: r.observed_on as string } : {}), ...(r.examples ? { examples: JSON.parse(r.examples as string) as RedlineExample[] } : {}), ...(r.draft ? { [draftWaits(r.status) ? 'draft' : 'heldDraft']: JSON.parse(r.draft as string) as ObjectDraft } : {}), ...(r.superseded_by_id ? { supersededById: r.superseded_by_id as string } : {}),
  createdAt: r.created_at as string, updatedAt: r.updated_at as string,
  ...(r.effect_nodes ? { effectNodeIds: JSON.parse(r.effect_nodes as string) as string[] } : {}),
});
/** the part of a list's question that asks for some rows only (server/db/changeSet.ts); nothing when all are asked for */
export const among = (column: string, ids?: string[]): { sql: string; args: string[] } => (ids ? { sql: ` AND ${column} IN (${ids.map(() => '?').join(',') || 'NULL'})`, args: ids } : { sql: '', args: [] });
export const rowToNode = (r: Record<string, unknown>): TreeNode => ({
  id: r.id as string, label: r.label as string, description: r.description as string,
  ...(r.parent_id ? { parentId: r.parent_id as string } : {}), order: r.ord as number,
});
export const rowToNote = (r: Record<string, unknown>): Note => ({
  id: r.id as string, workspaceId: r.workspace_id as string, nodeId: r.node_id as string, content: r.content as string,
  ...(r.as_thought === null || r.as_thought === undefined ? {} : { asThought: Number(r.as_thought) === 1 }),
  createdAt: r.created_at as string, updatedAt: r.updated_at as string,
});
export const rowToThought = (r: Record<string, unknown>, about?: { objectIds: string[]; nodeIds: string[] }): Thought => ({
  id: r.id as string, workspaceId: r.workspace_id as string, nodeId: r.node_id as string,
  kind: r.kind as ThoughtKind | null, text: r.text as string, status: r.status as Thought['status'],
  ...(r.source_note_id ? { sourceNoteId: r.source_note_id as string } : {}),
  ...(r.source_line !== null && r.source_line !== undefined ? { sourceLine: r.source_line as number } : {}),
  ...(r.source_line_key ? { sourceLineKey: r.source_line_key as string } : {}),
  ...(r.source_quote ? { sourceQuote: r.source_quote as string } : {}),
  ...(r.inferred ? { inferred: true } : {}),
  ...(r.resolved_object_id ? { resolvedObjectId: r.resolved_object_id as string } : {}),
  ...(r.resolved_removed ? { resolvedRemoved: true } : {}),
  ...(r.source_state ? { sourceState: r.source_state as 'line_deleted' | 'note_deleted' } : {}),
  ...(about?.objectIds?.length ? { aboutObjectIds: about.objectIds } : {}),
  ...(about?.nodeIds?.length ? { aboutNodeIds: about.nodeIds } : {}),
  ...(r.working_since ? { workingSince: r.working_since as string } : {}),
  ...(r.review_by ? { reviewBy: r.review_by as string } : {}),
  ...(r.refuted_at ? { refutedAt: r.refuted_at as string } : {}),
  ...(typeof r.version === 'number' && r.version > 1 ? { version: r.version } : {}),
  ...(r.work_session ? { session: JSON.parse(r.work_session as string) as ThoughtSession } : {}),
  ...(r.facets ? { facets: JSON.parse(r.facets as string) as string[] } : {}),
  createdAt: r.created_at as string, updatedAt: r.updated_at as string,
});
export const rowToFile = (r: Record<string, unknown>, chunkCount: number): StoredFile => ({
  id: r.id as string, workspaceId: r.workspace_id as string, ...(r.node_id ? { nodeId: r.node_id as string } : {}),
  name: r.name as string, mime: r.mime as string, sizeBytes: r.size_bytes as number, status: r.status as FileStatus,
  tokens: r.tokens as number, chunkCount, ...(r.summary ? { summary: r.summary as string } : {}), ...(r.error ? { error: r.error as string } : {}),
  createdAt: r.created_at as string,
});

export interface StoredChunk { fileId: string; index: number; text: string; tokens: number }
