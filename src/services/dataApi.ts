/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  ChatSession, ContextChange, ObjectSource, ContextObject, ContextProvenance, ContextRelationship, ContextStatus, ContextType, GeneratedDeliverable, LedgerEntry,
  Note, StoredFile, TextOwner, TextVersion, TreeNode, Workspace, WorkstreamSpec,
} from '../types';
import type { ImportParseResult, PackInfo, CostReportRowInfo, UsageInfo, CoachQuota, CoachResultInfo, FileChargeInfo, FileQuotaInfo, ImpactInfo, ProcessedFile, WorkspaceState } from '../types/state';
import type { StaleAsset } from '../core/impactEngine';
import { KINDS_VERSION } from '../core/kinds';
/** one item of a group that is labelled or moved together: only its place and labels, from the copy she saw */
export interface ArrangeItem { id: string; facets?: string[] | null; nodeId?: string; alsoIn?: string[] | null; expectedUpdatedAt?: string }
/** what she ticked: the places that lose the words too */
export type PurgePicks = Record<'notes' | 'thoughts' | 'sessions' | 'deliverables' | 'items', string[]>;
/** what an erase for good would touch (server/db/removal.ts → purgeImpact) */
export interface PurgeImpactInfo {
  title: string; status: string; versions: number; changes: number; relationships: number;
  /** its monitor and every number go with it */
  monitor: { numbers: number } | null;
  usedIn: Array<{ id: string; title: string }>;
  /** thoughts that were only ABOUT it or became it: they stay and say «منبع حذف‌شده» */
  pointers: { thoughtsAbout: number; thoughtsConverted: number };
  /** where else its words are (server/db/purgeCopies.ts). `sure` = ticked from the start: only these words would go */
  copies: {
    notes: Array<{ id: string; nodeLabel: string; lines: number; earlier: number; sure: boolean }>;
    /** `origin`: the living item it became, whose quote of it goes with it */
    thoughts: Array<{ id: string; nodeLabel: string; status: string; sure: boolean; origin?: string }>;
    sessions: Array<{ id: string; title: string }>;
    /** `now`: today's text says it, so the whole output goes; else only its earlier versions lose the lines */
    deliverables: Array<{ id: string; title: string; now: boolean; earlier: number; sure: boolean }>;
    /** other items that say it only in their past */
    items: Array<{ id: string; title: string }>;
    files: Array<{ id: string; name: string }>;
    stays: Array<{ kind: 'item' | 'template' | 'request' | 'section' | 'number' | 'record'; name?: string }>;
  };
  /** the mark of what she was shown: sent back with the last press, so nothing newer than it is erased */
  seen: string;
}
import type { UsageSummary } from '../types/ai';
import { getUserId } from './apiClient';
import { SIGNED_OUT_EVENT } from './session';
import { deadline } from './deadline';
import { ACT_DONE_CODE, ACT_HEADER, OpenActs, actSignature, unknownOutcomeOf } from '../core/requestOutcome';
import { clientId } from '../core/ids';
import { CHANGED_HEADER, READS_ROWS, type Changed } from '../core/changeLogView';
import { heardTime } from '../core/clock';
import type { SharedLists } from '../core/sharedLists';
import { noteAction, visitHeader } from './activity';

/**
 * The only way the UI reads or writes data. The server (SQLite) is the source of truth — there is no localStorage copy
 * and no offline fallback: a failure is a DataApiError the UI shows with a retry.
 */
export class DataApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly retryable: boolean, public readonly code?: string,
    /** a write whose answer never came: it may have been stored (src/core/requestOutcome.ts); `stored`: it was, the first time, and its answer is gone */ public readonly outcome?: 'unknown' | 'stored',
    /** which act of a group was refused (`dataApi.together`) */ public readonly act?: number,
    /** with `unknown`: which question is open; `listenToKnown` says when it has its answer */ public readonly question?: string) {
    super(message);
    this.name = 'DataApiError';
  }
}

/** the stored one is newer than the one she acted on (a 409 that is not «already stored») */
export const isNewerElsewhere = (e: unknown): e is DataApiError => e instanceof DataApiError && e.status === 409 && e.outcome !== 'stored';
/** «there is no such record», told apart from «it could not be read»: any other failure stays a failure (decisions §۱۳۴) */
export const noRecord = (e: unknown): undefined => { if (e instanceof DataApiError && e.status === 404) return undefined; throw e; };

const base = '/api';

/**
 * ARCH-04: no request waits forever. A plain read or write gets 20 s; sending or reading a document gets 120 s (a large PDF on a
 * slow phone line); the caller can also cancel with its own signal (leaving a page). A timeout says so and is retryable.
 */
export const REQUEST_TIMEOUT_MS = { normal: 20_000, document: 120_000 } as const;
const DOCUMENT_PATH = /\/(files|memory\/document|imports)(\/|$)/;

/** a second try after a lost answer: soon, and shorter, so what she waits for in the end is not much longer */
const AGAIN_AFTER_MS = 800;
const AGAIN_WITHIN_MS = 10_000;
let onKnown: ((question: string) => void) | undefined;
/** an act whose outcome was said to be unknown has a known one now */
export const listenToKnown = (fn: typeof onKnown): (() => void) => { onKnown = fn; return () => { if (onKnown === fn) onKnown = undefined; }; };
const acts = new OpenActs(() => clientId('act'), undefined, (key) => onKnown?.(key));
/** a proxy's own page in place of the server's answer: the request may have reached the server or not */
const FROM_PROXY = new Set([502, 503, 504]);
const SERVER_UNSURE = 'unknown_outcome';
const TOO_LATE = 'جواب سرور دیر رسید. دوباره امتحان کن.';
const NOT_REACHED = 'به سرور وصل نشد. اینترنتت را نگاه کن و دوباره امتحان کن.';

/**
 * What every stored act did to its space's change log, told to the page in one place, so that no handler has to pass it on.
 * `undefined`: this answer does not say (an older server), so the log has to be read again.
 */
let onStored: ((workspaceId: string, changed: Changed | undefined) => void) | undefined;
export const listenToStored = (fn: typeof onStored): (() => void) => { onStored = fn; return () => { if (onStored === fn) onStored = undefined; }; };
const SPACE_OF = /^\/workspaces\/([^/?]+)/;

type CallOptions = { signal?: AbortSignal; timeoutMs?: number };
/**
 * Every request. A write whose answer did not come is sent once more under the same key (the server does one act once,
 * src/core/requestOutcome.ts); if that answer is lost too, it is said as unknown, and the same press later goes under that key again.
 */
async function call<T>(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}, opts: CallOptions = {}): Promise<T> {
  if (writingDown) { writingDown.push({ method, path, body }); return new Promise<T>(() => { /* its answer is the group's */ }); }
  if (method === 'GET') return send<T>(method, path, body, extraHeaders, opts);
  const act = actSignature(method, path, body);
  const key = acts.keyFor(act);
  const headers = { ...extraHeaders, [ACT_HEADER]: key };
  // with no connection at all it does not leave this device, so it is certain that nothing was stored
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const lost = (e: unknown) => e instanceof DataApiError && e.outcome === 'unknown';
  try {
    const r = await send<T>(method, path, body, headers, opts).catch(async (e) => {
      // a file is not pushed up a weak line twice unasked, and the owner's tools are outside the server's memory of acts
      if (!lost(e) || offline || body instanceof FormData || path.startsWith('/owner')) throw e;
      await new Promise((go) => setTimeout(go, AGAIN_AFTER_MS));
      if (opts.signal?.aborted) throw e;
      return send<T>(method, path, body, headers, { ...opts, timeoutMs: Math.min(opts.timeoutMs ?? AGAIN_WITHIN_MS, AGAIN_WITHIN_MS) });
    });
    acts.settled(act, path);
    const space = SPACE_OF.exec(path)?.[1];
    if (space && !(method === 'DELETE' && SPACE_OF.exec(path)![0] === path)) onStored?.(decodeURIComponent(space), (r as { changed?: Changed } | null)?.changed);
    return r;
  } catch (e) {
    // «already stored» keeps the key: the same press again must hear the same, not store it a second time
    if (e instanceof DataApiError && e.outcome === 'stored') { acts.unknown(act, key, path); throw e; }
    if (!lost(e)) { acts.settled(act); throw e; }
    if (offline) throw new DataApiError(NOT_REACHED, 0, true);
    acts.unknown(act, key, path);
    const { message, status, retryable, code, outcome, act: which } = e as DataApiError;
    throw new DataApiError(message, status, retryable, code, outcome, which, key);
  }
}

async function send<T>(method: string, path: string, body: unknown, extraHeaders: Record<string, string>, opts: CallOptions): Promise<T> {
  const ms = opts.timeoutMs ?? (body instanceof FormData || DOCUMENT_PATH.test(path) ? REQUEST_TIMEOUT_MS.document : REQUEST_TIMEOUT_MS.normal);
  const g = deadline(ms, opts.signal);
  const signal = g.signal;
  const write = method !== 'GET';
  /** no answer: a read is simply not there; a write may have been stored */
  const noAnswer = (status: number, read: string) => (write ? new DataApiError(unknownOutcomeOf(path, body), status, true, undefined, 'unknown') : new DataApiError(read, status, true));
  let res: Response;
  let answer: unknown;
  let readable = true;
  try {
    res = await fetch(base + path, {
      method, signal,
      headers: { ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), 'x-mabda-user': getUserId(), 'x-mabda-kinds': String(KINDS_VERSION), [CHANGED_HEADER]: READS_ROWS, ...visitHeader(), ...extraHeaders },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
    heardTime(res.headers.get('date'));
    // the line can also drop in the middle of the answer: the status alone is not the answer
    const text = await res.text();
    try { answer = JSON.parse(text); } catch { readable = false; }
  } catch {
    g.done();
    if (opts.signal?.aborted) throw new DataApiError('درخواست لغو شد.', 0, true);
    noteAction(method, path, 0);
    throw noAnswer(0, g.timedOut() ? TOO_LATE : NOT_REACHED);
  }
  g.done();
  noteAction(method, path, res.status, body instanceof FormData ? undefined : body);
  if (!readable && (res.ok || FROM_PROXY.has(res.status))) throw noAnswer(res.status, NOT_REACHED);
  if (!res.ok) {
    const error = (answer as { error?: { message?: unknown; code?: unknown; act?: unknown } } | null | undefined)?.error;
    const message = typeof error?.message === 'string' ? error.message
      : res.status === 413 ? 'حجم فایل یا متن از سقف مجاز سرور بیشتر است.' : `خطای سرور (${res.status}). دوباره امتحان کن.`;
    // not signed in (any more): the sign-in screen takes over (src/app/shell/SessionGate.tsx)
    if (res.status === 401) window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
    // the server itself could not tell (its link to the database died on the commit): unknown too, and safe to ask again under the same key
    if (error?.code === SERVER_UNSURE) throw noAnswer(res.status, NOT_REACHED);
    throw new DataApiError(message, res.status, res.status >= 500, typeof error?.code === 'string' ? error.code : undefined, error?.code === ACT_DONE_CODE ? 'stored' : undefined, typeof error?.act === 'number' ? error.act : undefined);
  }
  return answer as T;
}

/**
 * Several acts under one press: all of them are stored or none (docs/decisions §۱۵۴; the server's half: server/db/routes/together.ts).
 *
 * The acts are written with the same functions of `dataApi` that send them alone, so there is no second way to say an act: while the list
 * is being written, `call` notes the request down instead of sending it.
 */
let writingDown: Array<{ method: string; path: string; body?: unknown }> | undefined;
/** `name`: what she calls this one, said if it is the one that could not be stored. Gives the id of what it will make, for the acts after it */
export type AddAct = (name: string, act: () => Promise<unknown>) => (made: 'object' | 'metric' | 'note') => string;
/** what each act answered with, in order, and the shared lists after the last one */
export type Together = { acts: Array<{ object?: ContextObject; note?: Note; metric?: import('../types').Metric; undoId?: string }>; impact: ImpactInfo } & SharedLists;

async function together(workspaceId: string, write: (add: AddAct) => void): Promise<Together> {
  const names: string[] = [];
  const list: Array<{ method: string; path: string; body?: unknown; from?: Record<string, [number, string]> }> = [];
  const made = new Map<string, [number, string]>();
  write((name, act) => {
    const noted: NonNullable<typeof writingDown> = [];
    writingDown = noted;
    try { void act(); } finally { writingDown = undefined; }
    const [one] = noted;
    if (noted.length !== 1 || !one.path.startsWith(`${ws(workspaceId)}/`)) throw new Error('one act of this space at a time');
    const from: Record<string, [number, string]> = {}, body: Record<string, unknown> = {};
    for (const [k, v] of Object.entries((one.body ?? {}) as Record<string, unknown>)) { const of = typeof v === 'string' ? made.get(v) : undefined; if (of) from[k] = of; else body[k] = v; }
    const at = names.push(name) - 1;
    list.push({ method: one.method, path: one.path.slice(ws(workspaceId).length), body, ...(Object.keys(from).length ? { from } : {}) });
    return (what) => { const id = clientId('made'); made.set(id, [at, what]); return id; };
  });
  if (!list.length) return { acts: [], impact: { count: 0, items: [], assets: [] } };
  try { return await call<Together>('POST', `${ws(workspaceId)}/together`, { acts: list }); } catch (e) {
    if (!(e instanceof DataApiError) || e.act === undefined || list.length < 2) throw e;
    throw new DataApiError(`«${names[e.act]}»: ${e.message} ${NONE_STORED}`, e.status, e.retryable, e.code, e.outcome, e.act, e.question);
  }
}
const NONE_STORED = 'هیچ‌کدام از موردها ذخیره نشد.';

const ws = (id: string) => `/workspaces/${encodeURIComponent(id)}`;

export interface LegacyData {
  workspaces?: Workspace[];
  contextObjects?: ContextObject[];
  deliverables?: GeneratedDeliverable[];
  ledger?: LedgerEntry[];
  specs?: WorkstreamSpec[];
  sessions?: Record<string, ChatSession[]>;
}

const LEGACY_KEYS = ['mabda_workspaces', 'mabda_context_objects', 'mabda_deliverables', 'mabda_ledger', 'mabda_workstream_specs'] as const;
const read = <T,>(k: string): T | undefined => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : undefined; } catch { return undefined; } };

/** Data the old localStorage-based version left in this browser (sent once, then removed after the server confirms). */
export function readLegacyData(): LegacyData | undefined {
  const workspaces = read<Workspace[]>('mabda_workspaces');
  if (!workspaces?.length) return undefined;
  const sessions: Record<string, ChatSession[]> = {};
  for (const w of workspaces) {
    const s = read<ChatSession[]>(`mabda_chat_sessions_${w.id}`);
    if (s?.length) sessions[w.id] = s;
  }
  return {
    workspaces, contextObjects: read('mabda_context_objects'), deliverables: read('mabda_deliverables'), ledger: read('mabda_ledger'),
    specs: read('mabda_workstream_specs'), sessions,
  };
}

export function clearLegacyData(workspaceIds: string[]) {
  for (const k of LEGACY_KEYS) localStorage.removeItem(k);
  for (const id of workspaceIds) localStorage.removeItem(`mabda_chat_sessions_${id}`);
}

export type MetricsBundle = { metrics: import('../types').Metric[]; measurements: import('../types').Measurement[]; stale?: import('../core/impactEngine').StaleAsset[] };
export type TesterGroup = 'tester' | 'internal' | 'assisted';
export interface PersonInfo { id: string; name: string; role: 'tester'; group?: TesterGroup; createdAt: string; disabledAt?: string; lastSeenAt?: string; consentedAt?: string; consentVersion?: number; hasLink: boolean; /** masked (0912•••6789) */ phone?: string; hasPassword?: boolean; joinedVia?: 'invite' | 'signup' }
export interface ErrorReportInfo { id: string; userId: string; source: 'client' | 'server'; name: string; message: string; stack?: string; path?: string; createdAt: string }
/** the owner's tools (server/auth/owner.ts): people and their links, error reports */
export interface LiveInfo {
  build: { commit?: string; builtAt?: string };
  speed: { since: string; requests: number; slowMs: number; slow: Array<{ name: string; count: number; slow: number; medianMs: number; worstMs: number }> };
}
export const ownerApi = {
  people: () => call<{ mode: 'local' | 'invite'; people: PersonInfo[] }>('GET', '/owner/people'),
  invite: (name: string) => call<{ person: PersonInfo; link: string }>('POST', '/owner/people', { name }),
  newLink: (id: string) => call<{ link: string }>('POST', `/owner/people/${encodeURIComponent(id)}/link`, {}),
  setDisabled: (id: string, disabled: boolean) => call<{ person: PersonInfo }>('POST', `/owner/people/${encodeURIComponent(id)}/disabled`, { disabled }),
  setGroup: (id: string, group: TesterGroup) => call<{ ok: true; id: string; group: TesterGroup }>('POST', `/owner/people/${encodeURIComponent(id)}/group`, { group }),
  errors: () => call<{ errors: ErrorReportInfo[] }>('GET', '/owner/errors'),
  /** the build that runs now and the kinds of request it was slow at, no person in it (server/speed.ts) */
  live: () => call<LiveInfo>('GET', '/owner/live'),
  /** how many notes the old canvas editor cut, and how many of them are whole in a thought (server/cutNotes.ts) */
  cutNotes: () => call<{ cut: number; inThoughts: number }>('GET', '/owner/cut-notes'),
  /** the whole database, every person's data (a download, not JSON) */
  backupUrl: '/api/owner/backup',
  /** the user-test record (server/activity.ts): measures computed from the raw events, and the raw events as a download */
  activityKpis: () => call<import('../core/activity').Kpis>('GET', '/owner/activity/kpis'),
  activityRecent: (q: { person?: string; kind?: 'action' | 'ui'; after?: string; limit?: number } = {}) => {
    const p = new URLSearchParams(); for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '') p.set(k, String(v));
    return call<{ events: import('../core/activity').ActivityEvent[]; total: number; people: import('../core/activity').PersonInput[] }>('GET', `/owner/activity/recent${p.size ? `?${p}` : ''}`);
  },
  activityPurge: (before?: string) => call<{ events: number; errors: number }>('POST', '/owner/activity/purge', before ? { before } : {}),
  activityExportUrl: (format: 'csv' | 'json') => `/api/owner/activity/export${format === 'csv' ? '?format=csv' : ''}`,
};

export const dataApi = {
  together,
  /** BETA-01: the whole workspace as one file (server/db/workspaceBackup.ts); a link, so the browser saves it itself */
  backupUrl: (id: string) => `/api${ws(id)}/backup`,
  /** a backup file comes back as a NEW workspace next to the others (never over one) */
  restoreBackup: (backup: unknown) => call<{ workspace: Workspace; workspaces: Workspace[] }>('POST', '/backup/restore', { backup }, {}, { timeoutMs: REQUEST_TIMEOUT_MS.document }),
  async bootstrap(): Promise<Workspace[]> {
    const legacy = readLegacyData();
    const r = await call<{ workspaces: Workspace[]; imported: unknown }>('POST', '/bootstrap', legacy ? { legacy } : {});
    if (legacy && r.imported && !(r.imported as { skipped?: boolean }).skipped) clearLegacyData(legacy.workspaces?.map((w) => w.id) ?? []);
    else if (legacy && (r.imported as { skipped?: boolean } | null)?.skipped) clearLegacyData(legacy.workspaces?.map((w) => w.id) ?? []);
    return r.workspaces;
  },
  state: (id: string) => call<WorkspaceState>('GET', `${ws(id)}/state`),
  saveWorkspace: (w: Workspace) => call<Workspace>('PUT', ws(w.id), w),

  createNodeFromItems: (id: string, input: { parentId?: string; label: string; notes: string[]; thoughts: string[]; objects: string[] }) => call<{ node: TreeNode; moved: number; nodes: TreeNode[]; objects: ContextObject[]; notes: Note[]; thoughts: import('../types').Thought[]; stale: StaleAsset[] }>('POST', `${ws(id)}/nodes/from-items`, input),
  createNode: (id: string, input: { parentId?: string; label: string; description?: string }) => call<{ node: TreeNode; nodes: TreeNode[] }>('POST', `${ws(id)}/nodes`, input),
  renameNode: (id: string, nodeId: string, patch: { label?: string; description?: string; expectedLabel?: string; expectedDescription?: string }) => call<{ nodes: TreeNode[] }>('PATCH', `${ws(id)}/nodes/${nodeId}`, patch),
  moveNode: (id: string, nodeId: string, parentId: string, index?: number, reason?: string) => call<{ nodes: TreeNode[]; stale: StaleAsset[] }>('POST', `${ws(id)}/nodes/${nodeId}/move`, { parentId, index, ...(reason ? { reason } : {}) }),
  deleteNode: (id: string, nodeId: string, transferTo?: string, mode: 'move' | 'archive' = 'move') =>
    call<{ nodes: TreeNode[]; objects: ContextObject[]; notes: Note[]; thoughts: import('../types').Thought[]; files: StoredFile[]; removal: { id: string; label: string }; stale: StaleAsset[] }>('DELETE', `${ws(id)}/nodes/${nodeId}?mode=${mode}${transferTo ? `&transferTo=${encodeURIComponent(transferTo)}` : ''}`),
  /** «واگرد»: a node removal is undone on the server (the sections, what moved, what was archived) */
  undoRemoval: (id: string, removalId: string) => call<{ nodes: TreeNode[]; objects: ContextObject[]; notes: Note[]; thoughts: import('../types').Thought[]; files: StoredFile[]; samples: ContextObject[]; stale: StaleAsset[] }>('POST', `${ws(id)}/removals/${removalId}/undo`, {}),
  dismissRemoval: (id: string, removalId: string) => call<{ ok: true }>('DELETE', `${ws(id)}/removals/${removalId}`),
  archive: (id: string) => call<{ objects: ContextObject[]; restoreTo?: Record<string, string>; supersededBy?: Record<string, { id: string; title: string; active: boolean; /** «برگرداندن» puts the old text as a draft on it (a version), else it comes back as a suggestion */ draft?: boolean }>; removals: Array<{ id: string; kind: string; label: string; createdAt: string }>; deliverables: GeneratedDeliverable[] }>('GET', `${ws(id)}/archive`),
  restoreObject: (id: string, objectId: string, nodeId?: string) => call<{ object: ContextObject; /** what she got back: the item as a truth or a suggestion, or its old text as a draft on the truth in force */ as: 'truth' | 'proposal' | 'draft'; impact: ImpactInfo; stale: StaleAsset[]; thoughts?: import('../types').Thought[] }>('POST', `${ws(id)}/objects/${objectId}/restore`, nodeId ? { nodeId } : {}),
  purgeImpact: (id: string, objectId: string) => call<{ impact: PurgeImpactInfo }>('GET', `${ws(id)}/objects/${objectId}/purge-impact`),
  purgeObject: (id: string, objectId: string, copies: PurgePicks, seen: string) =>
    call<{ purged: string; scrubbed: Record<keyof PurgePicks, number>; objects: ContextObject[]; notes: Note[]; thoughts: import('../types').Thought[]; sessions: ChatSession[]; deliverables: GeneratedDeliverable[]; relationships: ContextRelationship[]; stale: StaleAsset[] }>('DELETE', `${ws(id)}/objects/${objectId}/permanent`, { confirm: true, copies, seen }),
  archiveDeliverable: (id: string, did: string) => call<{ deliverables: GeneratedDeliverable[]; stale: StaleAsset[] }>('POST', `${ws(id)}/deliverables/${did}/archive`, {}),
  restoreDeliverable: (id: string, did: string) => call<{ deliverables: GeneratedDeliverable[]; stale: StaleAsset[] }>('POST', `${ws(id)}/deliverables/${did}/restore`, {}),
  /** «نسخه‌های قبلی» of a note or an output (§۱۱۷); clearing hands them back, so «واگرد» can put them back */
  textVersions: (id: string, kind: TextOwner, ownerId: string) => call<{ versions: TextVersion[] }>('GET', `${ws(id)}/versions/${kind}/${ownerId}`),
  clearTextVersions: (id: string, kind: TextOwner, ownerId: string) => call<{ versions: TextVersion[] }>('DELETE', `${ws(id)}/versions/${kind}/${ownerId}`),
  putTextVersionsBack: (id: string, kind: TextOwner, ownerId: string, versions: TextVersion[]) => call<{ versions: TextVersion[] }>('POST', `${ws(id)}/versions/${kind}/${ownerId}`, { versions }),
  deleteDeliverable: (id: string, did: string) => call<{ versions: TextVersion[]; deliverables: GeneratedDeliverable[]; stale: StaleAsset[] }>('DELETE', `${ws(id)}/deliverables/${did}`),
  archiveWorkspace: (id: string, archive: boolean) => call<{ workspaces: Workspace[] }>('POST', `${ws(id)}/archive`, { archive }),
  deleteWorkspace: (id: string, confirmName?: string) => call<{ removed: number; workspaces: Workspace[] }>('DELETE', ws(id), { confirmName }),
  /** «حذف همهٔ داده‌ها»: every row of this user in every table */
  deleteAccountData: (confirm: string) => call<{ removed: number; workspaces: Workspace[] }>('POST', '/account/delete-all', { confirm }),
  restoreNote: (id: string, note: Note, position?: { x?: number; y?: number }) => call<{ note: Note; thoughts: import('../types').Thought[] }>('POST', `${ws(id)}/notes/restore`, { note, position }),
  restoreSavedPack: (id: string, pack: import('../types').SavedPack) => call<{ pack: import('../types').SavedPack }>('POST', `${ws(id)}/saved-packs/restore`, { pack }),
  restoreTemplate: (id: string, template: { id: string; kind: 'node' | 'workstream'; name: string; payload: unknown; createdAt: string }) => call<{ templates: unknown[] }>('POST', `${ws(id)}/templates/restore`, { template }),

  createObject: (id: string, input: { /** written with the item, in one act: what it rests on, and what rests on it */ dependsOn?: string[]; affects?: string[]; type: ContextType; status?: ContextStatus; provenance: ContextProvenance; title: string; content: string; nodeId: string; source?: ObjectSource; slotKey?: string; reach?: ContextObject['reach']; validUntil?: string; assumption?: boolean; reviewBy?: string; record?: import('../types').DecisionRecord; facets?: string[]; examples?: import('../types').RedlineExample[]; observedOn?: string }) =>
    call<{ object: ContextObject; relationships: ContextRelationship[]; thoughts: import('../types').Thought[]; /** taken out of an output: that output goes by it now (§۱۱۶) */ deliverables?: GeneratedDeliverable[]; stale?: StaleAsset[] }>('POST', `${ws(id)}/objects`, input),
  updateObject: (id: string, objectId: string, patch: Partial<Pick<ContextObject, 'type' | 'title' | 'content' | 'nodeId' | 'status' | 'provenance' | 'slotKey'>> & { reach?: ContextObject['reach'] | null; validUntil?: string | null; assumption?: boolean; reviewBy?: string | null; record?: import('../types').DecisionRecord | null; facets?: string[] | null; alsoIn?: string[] | null; examples?: import('../types').RedlineExample[] | null; reason?: string; asDraft?: boolean; expectedUpdatedAt?: string }) =>
    call<{ object: ContextObject; impact: ImpactInfo; stale: StaleAsset[]; relationships?: ContextRelationship[]; thoughts?: import('../types').Thought[] }>('PATCH', `${ws(id)}/objects/${objectId}`, patch),
  /** several items labelled or moved together: all or none (decisions §۱۱۳) */
  arrangeObjects: (id: string, items: ArrangeItem[]) => call<{ objects: ContextObject[]; stale: StaleAsset[] }>('POST', `${ws(id)}/objects/arrange`, { items }),
  /** `expectedUpdatedAt`: the version whose draft she read; the server refuses without it */
  approveDraft: (id: string, objectId: string, expectedUpdatedAt: string) => call<{ object: ContextObject; impact: ImpactInfo; stale: StaleAsset[] }>('POST', `${ws(id)}/objects/${objectId}/draft/approve`, { expectedUpdatedAt }),
  rejectDraft: (id: string, objectId: string, expectedUpdatedAt: string) => call<{ object: ContextObject }>('DELETE', `${ws(id)}/objects/${objectId}/draft`, { expectedUpdatedAt }),

  /** `as: 'note'`: written as a note, whatever its text looks like (without it the server reads it from the text) */
  createNote: (id: string, nodeId: string, content: string, as?: 'note') => call<{ note: Note; thoughts: import('../types').Thought[] }>('POST', `${ws(id)}/notes`, { nodeId, content, ...(as ? { as } : {}) }),
  updateNote: (id: string, noteId: string, content: string, expectedUpdatedAt?: string) => call<{ note: Note; thoughts: import('../types').Thought[] }>('PATCH', `${ws(id)}/notes/${noteId}`, { content, ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}) }),
  deleteNote: (id: string, noteId: string, removeThoughts = false) => call<{ ok: true; note?: Note; position?: { x?: number; y?: number }; keptThoughts: number; removedThoughts: number; thoughts: import('../types').Thought[] }>('DELETE', `${ws(id)}/notes/${noteId}${removeThoughts ? '?thoughts=remove' : ''}`),
  extractDeliverable: (id: string, deliverableId: string) => call<{ created: ContextObject[]; found: number; skipped: number; ledger: LedgerEntry[] }>('POST', `${ws(id)}/deliverables/${deliverableId}/extract`, {}),
  extractNote: (id: string, noteId: string) => call<{ created: ContextObject[]; ledger: LedgerEntry; usage: UsageSummary }>('POST', `${ws(id)}/notes/${noteId}/extract`, {}),

  saveDeliverable: (id: string, d: GeneratedDeliverable & { versions?: TextVersion[] }, expectedUpdatedAt?: string) => call<{ deliverable: GeneratedDeliverable; stale: StaleAsset[] }>('PUT', `${ws(id)}/deliverables/${d.id}`, { ...d, ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}) }),
  addLedger: (id: string, e: LedgerEntry) => call<{ entry: LedgerEntry }>('POST', `${ws(id)}/ledger`, e),
  saveSession: (id: string, s: ChatSession) => call<{ session: ChatSession }>('PUT', `${ws(id)}/sessions/${s.id}`, s),
  deleteSession: (id: string, sessionId: string) => call<{ ok: true }>('DELETE', `${ws(id)}/sessions/${sessionId}`),
  saveSpec: (id: string, s: WorkstreamSpec) => call<{ spec: WorkstreamSpec }>('PUT', `${ws(id)}/specs/${s.id}`, s),

  judgeAmbiguity: (id: string, objectIds: string[]) => call<{ judgments: WorkspaceState['judgments']; ledger: LedgerEntry[] }>('POST', `${ws(id)}/gap/judge`, { objectIds }),
  judgeContradictions: (id: string, objectIds?: string[]) => call<{ pairJudgments: WorkspaceState['pairJudgments']; ledger: LedgerEntry[]; judged: number; limited: boolean }>('POST', `${ws(id)}/contradictions/judge`, objectIds ? { objectIds } : {}),
  resolveContradiction: (id: string, input: { aId: string; bId: string; action: 'keep'; keepId: string } | { aId: string; bId: string; action: 'separate'; moveId: string; nodeId: string } | { aId: string; bId: string; action: 'unseparate'; moveId: string; nodeId: string; removeException?: boolean; previous?: { conflict: boolean; reason: string } } | { aId: string; bId: string; action: 'unkeep'; undoId: string }) =>
    call<{ objects: ContextObject[]; thoughts?: import('../types').Thought[]; relationships: ContextRelationship[]; pairJudgments: WorkspaceState['pairJudgments']; stale: StaleAsset[]; impact: ImpactInfo; undoId?: string; exception?: { byId: string; targetId: string; added: boolean } }>('POST', `${ws(id)}/contradictions/resolve`, input),
  changeLog: (id: string, f: { objectId?: string } = {}) => call<{ changes: import('../types').ContextChange[] }>('GET', `${ws(id)}/changes/log${f.objectId ? `?objectId=${encodeURIComponent(f.objectId)}` : ''}`),
  replaceWith: (id: string, proposalId: string, input: { replacesId: string; reason?: string; expectedUpdatedAt?: string; expectedProposalUpdatedAt?: string }) =>
    call<{ objects: ContextObject[]; relationships: ContextRelationship[]; stale: StaleAsset[]; impact: ImpactInfo }>('POST', `${ws(id)}/objects/${proposalId}/replace`, input),
  resetDemo: () => call<{ workspaces: Workspace[]; workspaceId: string }>('POST', '/demo/reset', {}),
  canvasMove: (id: string, input: { objectId: string; lane: string; nodeId?: string; beforeId?: string; afterId?: string; reason?: string; confirmBackward?: boolean }) => call<CanvasBundle>('POST', `${ws(id)}/canvas/decisions/move`, input),
  canvasReset: (id: string) => call<CanvasBundle>('POST', `${ws(id)}/canvas/decisions/reset`, {}),
  canvasConnect: (id: string, input: { fromId: string; toId: string; type: 'depends_on' | 'supersedes'; reason?: string; confirmed?: boolean }) => call<CanvasBundle>('POST', `${ws(id)}/canvas/connect`, input),
  freeNoteCreate: (id: string, input: { content: string; x: number; y: number; nodeId?: string }) => call<CanvasBundle & { note: Note }>('POST', `${ws(id)}/canvas/free/notes`, input),
  noteMoveNode: (id: string, noteId: string, nodeId: string) => call<{ note: import('../types').Note; thoughts: import('../types').Thought[] }>('POST', `${ws(id)}/notes/${noteId}/move-node`, { nodeId }),
  freeNoteMove: (id: string, noteId: string, x: number, y: number) => call<{ canvas: CanvasBundle['canvas'] }>('PUT', `${ws(id)}/canvas/free/items/${noteId}`, { x, y }),
  freeObjectPlace: (id: string, objectId: string, x: number, y: number) => call<{ canvas: CanvasBundle['canvas'] }>('PUT', `${ws(id)}/canvas/free/objects/${objectId}`, { x, y }),
  freeObjectRemove: (id: string, objectId: string) => call<{ canvas: CanvasBundle['canvas'] }>('DELETE', `${ws(id)}/canvas/free/objects/${objectId}`),
  freeReset: (id: string) => call<CanvasBundle>('POST', `${ws(id)}/canvas/free/reset`, {}),
  freeNoteToKnowledge: (id: string, noteId: string, type: ContextType) => call<CanvasBundle & { object: ContextObject }>('POST', `${ws(id)}/canvas/free/notes/${noteId}/to-knowledge`, { type }),
  setOverride: (id: string, objectId: string, targetId: string, reason: string) => call<{ relationships: ContextRelationship[]; stale: StaleAsset[] }>('POST', `${ws(id)}/objects/${objectId}/overrides`, { targetId, reason }),
  removeOverride: (id: string, objectId: string, targetId: string, reason?: string) => call<{ relationships: ContextRelationship[]; stale: StaleAsset[] }>('POST', `${ws(id)}/objects/${objectId}/overrides/remove`, { targetId, reason }),
  /** «واگرد» of «به حقیقت»: the just-made truth goes as if never made; its thought is open again (decisions §۶۴) */
  /** `linked`: the links the same form wrote with the item, so they are not «something since» */
  undoCreate: (id: string, objectId: string, linked?: string[]) => call<{ objects: ContextObject[]; relationships: ContextRelationship[]; thoughts: import('../types').Thought[]; deliverables: GeneratedDeliverable[]; stale: StaleAsset[] }>('POST', `${ws(id)}/objects/${objectId}/undo-create`, linked?.length ? { linked } : {}),
  convertThinkingItem: (id: string, thoughtId: string, type: ContextObject['type'], /** what the form says, when she went through it */ form?: Partial<import('../types').ContextDraft>, ties?: { dependsOn: string[]; affects: string[] }) => call<{ object: ContextObject; objects: ContextObject[]; relationships: ContextRelationship[]; thoughts: import('../types').Thought[] }>('POST', `${ws(id)}/thoughts/${thoughtId}/promote`, { type, ...(form ? { form } : {}), ...ties }),
  reviseThought: (id: string, thoughtId: string, text: string, expectedUpdatedAt?: string, nodeId?: string, facets?: string[]) => call<{ thought: import('../types').Thought; revisions: import('../types').ThoughtRevision[]; note?: Note }>('POST', `${ws(id)}/thoughts/${thoughtId}/revise`, { text, ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}), ...(nodeId !== undefined ? { nodeId } : {}), ...(facets ? { facets } : {}) }),
  /** an assumption: «رویش کار می‌کنم» on / off, or its review date (docs/decisions §۵۸) */
  setAssumptionWork: (id: string, thoughtId: string, input: { working?: boolean; reviewBy?: string | null }) => call<{ thought: import('../types').Thought; thoughts: import('../types').Thought[]; stale: StaleAsset[] }>('POST', `${ws(id)}/thoughts/${thoughtId}/working`, input),
  /** the review of an assumption: «درست بود» (a fact), «غلط بود» (closed), «هنوز زود است» (a new date) */
  reviewAssumption: (id: string, thoughtId: string, input: { verdict: 'right' | 'wrong' | 'later'; note?: string; reviewBy?: string }) => call<{ thought: import('../types').Thought; object?: ContextObject; objects: ContextObject[]; relationships: ContextRelationship[]; thoughts: import('../types').Thought[]; stale: StaleAsset[] }>('POST', `${ws(id)}/thoughts/${thoughtId}/review`, input),
  reclassifyThought: (id: string, thoughtId: string, kind: import('../types').ThoughtKind | null) => call<{ thought: import('../types').Thought }>('POST', `${ws(id)}/thoughts/${thoughtId}/reclassify`, { kind }),
  deriveThought: (id: string, input: { parentIds: string[]; nodeId: string; kind: import('../types').ThoughtKind | null; text: string }) => call<{ thought: import('../types').Thought; derivedFrom: string[] }>('POST', `${ws(id)}/thoughts/derive`, input),
  thoughtHistory: (id: string, thoughtId: string) => call<import('../types').ThoughtHistoryReport>('GET', `${ws(id)}/thoughts/${thoughtId}/history`),
  updateThoughtAbout: (id: string, thoughtId: string, targets: Array<{ kind: 'object' | 'node'; id: string }>) => call<{ thought: import('../types').Thought }>('POST', `${ws(id)}/thoughts/${thoughtId}/about`, { targets }),
  splitThought: (id: string, thoughtId: string, children: Array<{ text: string; kind: import('../types').ThoughtKind; nodeId?: string }>) => call<{ parent: import('../types').Thought; children: import('../types').Thought[] }>('POST', `${ws(id)}/thoughts/${thoughtId}/split`, { children }),
  /** what an open decision rests on: the same relation as an item's (§۱۱۴) */
  setThoughtDependencies: (id: string, thoughtId: string, dependsOn: string[], expectedDependsOn?: string[]) => call<{ relationships: ContextRelationship[] }>('PUT', `${ws(id)}/thoughts/${thoughtId}/dependencies`, { dependsOn, ...(expectedDependsOn ? { expectedDependsOn } : {}) }),
  anchorDecisionNote: (id: string, thoughtId: string) => call<{ thought: import('../types').Thought; note?: import('../types').Note; notes: import('../types').Note[]; thoughts: import('../types').Thought[] }>('POST', `${ws(id)}/thoughts/${thoughtId}/decision-note`, {}),
  noteToThought: (id: string, noteId: string) => call<{ note: Note; was: Note; thought: import('../types').Thought; thoughts: import('../types').Thought[] }>('POST', `${ws(id)}/notes/${noteId}/to-thought`, {}),
  undoNoteToThought: (id: string, was: Note, thoughtId: string) => call<{ note: Note; thoughts: import('../types').Thought[] }>('POST', `${ws(id)}/notes/${was.id}/to-thought/undo`, { note: was, thoughtId }),
  keepThoughtAsNote: (id: string, thoughtId: string) => call<{ note: Note; thought: import('../types').Thought; thoughts: import('../types').Thought[] }>('POST', `${ws(id)}/thoughts/${thoughtId}/keep-as-note`, {}),
  setAsideThought: (id: string, thoughtId: string) => call<{ thought: import('../types').Thought; relationships: ContextRelationship[]; thoughts: import('../types').Thought[] }>('POST', `${ws(id)}/thoughts/${thoughtId}/set-aside`, {}),
  reopenThought: (id: string, thoughtId: string) => call<{ thought: import('../types').Thought; relationships: ContextRelationship[]; thoughts: import('../types').Thought[] }>('POST', `${ws(id)}/thoughts/${thoughtId}/reopen`, {}),
  resolveThought: (id: string, thoughtId: string, resolution: { objectId?: string; nodeId?: string }) => call<{ thought: import('../types').Thought }>('POST', `${ws(id)}/thoughts/${thoughtId}/resolve`, resolution),
  splitNote: (id: string, noteId: string) => call<{ nodes: TreeNode[]; created: TreeNode[]; notes: Note[]; thoughts: import('../types').Thought[] }>('POST', `${ws(id)}/notes/${noteId}/split`, {}),
  noteOutcome: (id: string, objectId: string, text: string, verdict?: import('../types').ExpectationVerdict, asObservation = false) => call<{ change: import('../types').ContextChange; object?: ContextObject; relationships?: ContextRelationship[] }>('POST', `${ws(id)}/objects/${objectId}/outcome`, { text, ...(verdict ? { verdict } : {}), ...(asObservation ? { asObservation: true } : {}) }),
  createMetric: (id: string, m: { name?: string; unit: string; direction: import('../types').MetricDirection; target?: number; objectId?: string; cadence?: import('../types').MetricCadence }) => call<MetricsBundle & { metric: import('../types').Metric }>('POST', `${ws(id)}/metrics`, m),
  /** «پایش»: change a monitor (unit, cadence, target …) or link a number made earlier to a truth (`objectId`) */
  updateMetric: (id: string, metricId: string, m: { unit?: string; direction?: import('../types').MetricDirection; target?: number | null; objectId?: string; cadence?: import('../types').MetricCadence | null }) => call<MetricsBundle & { metric: import('../types').Metric }>('PUT', `${ws(id)}/metrics/${metricId}`, m),
  archiveMetric: (id: string, metricId: string) => call<MetricsBundle>('POST', `${ws(id)}/metrics/${metricId}/archive`, {}),
  restoreMetric: (id: string, metricId: string) => call<MetricsBundle>('POST', `${ws(id)}/metrics/${metricId}/restore`, {}),
  addMeasurement: (id: string, m: { metricId: string; value: number }) => call<MetricsBundle & { measurement: import('../types').Measurement }>('POST', `${ws(id)}/measurements`, m),
  addMeasurements: (id: string, entries: Array<{ metricId: string; value: number }>, at?: string) => call<MetricsBundle>('POST', `${ws(id)}/measurements/batch`, { entries, ...(at ? { at } : {}) }),
  addMeasurementsCsv: (id: string, text: string) => call<MetricsBundle & { added: number; errors: Array<{ line: number; text: string; reason: string }> }>('POST', `${ws(id)}/measurements/csv`, { text }),
  confirmMeasurement: (id: string, measurementId: string) => call<MetricsBundle>('POST', `${ws(id)}/measurements/${measurementId}/confirm`, {}),
  removeMeasurement: (id: string, measurementId: string) => call<MetricsBundle>('DELETE', `${ws(id)}/measurements/${measurementId}`),
  restoreMeasurement: (id: string, measurement: import('../types').Measurement) => call<MetricsBundle>('POST', `${ws(id)}/measurements/restore`, { measurement }),
  listSavedPacks: (id: string) => call<{ packs: Array<import('../types').SavedPack & { tokens: number; counts: Record<string, number> }> }>('GET', `${ws(id)}/saved-packs`),
  createSavedPack: (id: string, p: { name: string; instruction: string; selection: import('../types').PackSelection; kind?: import('../core/aiRequest').RequestKind; template?: string }) => call<{ pack: import('../types').SavedPack }>('POST', `${ws(id)}/saved-packs`, p),
  updateSavedPack: (id: string, packId: string, p: { name: string; instruction: string; selection: import('../types').PackSelection; kind?: import('../core/aiRequest').RequestKind; template?: string }) => call<{ pack: import('../types').SavedPack }>('PUT', `${ws(id)}/saved-packs/${packId}`, p),
  deleteSavedPack: (id: string, packId: string) => call<{ ok: boolean; pack?: import('../types').SavedPack }>('DELETE', `${ws(id)}/saved-packs/${packId}`),
  aiRequest: (id: string, input: { kind: import('../core/aiRequest').RequestKind; request: string; scopeNodeId?: string; scopeNodeIds?: string[]; withChildren?: boolean; facets?: string[]; tokenBudget?: number; extraIds?: string[]; excludeIds?: string[]; thoughtIds?: string[]; packId?: string; record?: boolean; replaces?: string }) => call<import('../core/aiRequest').AiRequestResult & { packId: string; recorded: boolean }>('POST', `${ws(id)}/ai-requests`, input),
  renderSavedPack: (id: string, packId: string) => call<{ markdown: string; tokens: number; counts: Record<string, number>; explain: import('../core/scopeExplain').Explain }>('GET', `${ws(id)}/saved-packs/${packId}/render`),
  /** the copy of a saved request: its text, and the record its answer is bound to */
  copySavedPack: (id: string, packId: string) => call<{ packId: string; markdown: string }>('POST', `${ws(id)}/saved-packs/${packId}/copy`, {}),
  previewSavedPack: (id: string, p: { instruction: string; selection: import('../types').PackSelection; kind?: import('../core/aiRequest').RequestKind; template?: string }) => call<{ markdown: string; tokens: number; chars: number; counts: Record<string, number>; explain: import('../core/scopeExplain').Explain }>('POST', `${ws(id)}/saved-packs/preview`, p),
  deleteSamples: (id: string, nodeIds?: string[]) => call<{ removed: number; samples: ContextObject[] }>('POST', `${ws(id)}/samples/delete`, nodeIds ? { nodeIds } : {}),
  listTemplates: () => call<{ templates: Array<{ id: string; kind: 'node' | 'workstream'; name: string; createdAt: string }> }>('GET', '/templates'),
  saveTemplate: (id: string, t: { kind: 'node' | 'workstream'; sourceId: string; name: string }) => call<{ id: string }>('POST', `${ws(id)}/templates`, t),
  applyTemplate: (id: string, templateId: string, parentId?: string) => call<{ nodes?: TreeNode[]; samples?: ContextObject[]; added?: number; spec?: WorkstreamSpec }>('POST', `${ws(id)}/templates/${templateId}/apply`, { parentId }),
  applyStartTemplate: (id: string, templateId: string, parentId: string | undefined, withSamples: boolean) => call<{ nodes: TreeNode[]; samples: ContextObject[]; added: number; rootId?: string }>('POST', `${ws(id)}/start-templates/${templateId}/apply`, { parentId, withSamples }),
  deleteTemplate: (templateId: string) => call<{ ok: boolean; template?: { id: string; kind: 'node' | 'workstream'; name: string; payload: unknown; createdAt: string } }>('DELETE', `/templates/${templateId}`),
  setDependencies: (id: string, objectId: string, dependsOn: string[], expectedDependsOn?: string[]) => call<{ relationships: ContextRelationship[]; stale: StaleAsset[] }>('PUT', `${ws(id)}/objects/${objectId}/dependencies`, { dependsOn, ...(expectedDependsOn ? { expectedDependsOn } : {}) }),
  acceptReview: (id: string, objectId: string, expectedUpdatedAt?: string) => call<{ change: import('../types').ContextChange; stale: StaleAsset[]; object?: ContextObject }>('POST', `${ws(id)}/objects/${objectId}/review-accept`, expectedUpdatedAt ? { expectedUpdatedAt } : {}),
  importMemory: (id: string, input: { text: string; sourceLabel: string; mode?: 'text' | 'memory' }) => call<{ created: ContextObject[]; found: number; skipped: number; truncated: boolean; ledger: LedgerEntry[] }>('POST', `${ws(id)}/memory/import`, input),
  threadTurn: (id: string, nodeId: string, input: { message: string; history: Array<{ role: string; content: string }> }) =>
    call<{ blocks: import('../types/ai').ContentBlock[]; markdown: string; created: ContextObject[]; ledger: LedgerEntry[] }>('POST', `${ws(id)}/threads/${encodeURIComponent(nodeId)}/turn`, input),
  threadFinish: (id: string, nodeId: string, transcript: Array<{ role: string; content: string }>) =>
    call<{ note: Note; ledger: LedgerEntry[] }>('POST', `${ws(id)}/threads/${encodeURIComponent(nodeId)}/finish`, { transcript }),
  coachQuota: (id: string) => call<CoachQuota>('GET', `${ws(id)}/coach/quota`),
  coach: (id: string, input: { scope: 'onboarding' | 'node'; nodeId: string; text: string; history?: Array<{ role: 'user' | 'coach'; content: string }> }) =>
    call<{ result: CoachResultInfo; quota: CoachQuota; ledger: LedgerEntry[] }>('POST', `${ws(id)}/coach`, input),

  createPack: (id: string, input: { specId?: string; deliverableId?: string; nodeId?: string }) => call<PackInfo>('POST', `${ws(id)}/packs`, input),
  /** undefined = there is no such record; a read that failed throws, so no caller can take one for the other */
  getPack: (id: string, packId: string) => call<{ pack: { id: string; title: string; request?: { kind: import('../core/aiRequest').RequestKind; request: string; scopeNodeIds: string[]; withChildren?: boolean; facets?: string[]; extraIds?: string[]; excludeIds?: string[]; replaces?: string }; refs?: Array<{ id: string; version: number }> } }>('GET', `${ws(id)}/packs/${encodeURIComponent(packId)}`).then((r) => r.pack).catch(noRecord),
  listPacks: (id: string) => call<{ packs: Array<{ id: string; title: string; tokens: number; createdAt: string; replaces?: string }> }>('GET', `${ws(id)}/packs`).then((r) => r.packs),
  parseImport: (id: string, input: { text: string; packId?: string }) => call<ImportParseResult>('POST', `${ws(id)}/imports/parse`, input),

  usage: (id: string) => call<UsageInfo>('GET', `${ws(id)}/usage`),
  featureUsage: () => call<{ rows: Array<{ feature: string; count: number; lastAt: string }> }>('GET', '/admin/usage'),
  costReport: (month?: string) => call<{ month: string; rows: CostReportRowInfo[] }>('GET', `/admin/cost-report${month ? `?month=${month}` : ''}`),

  previewDocument: (id: string, input: { file: File } | { text: string; name?: string }) => {
    if ('file' in input) { const form = new FormData(); form.set('file', input.file); return call<DocumentPreviewInfo>('POST', `${ws(id)}/memory/document/preview`, form); }
    return call<DocumentPreviewInfo>('POST', `${ws(id)}/memory/document/preview`, input);
  },
  importDocument: (id: string, input: { name: string; text: string; chunks: Array<{ text: string; section?: string }> }) => call<DocumentImportResult>('POST', `${ws(id)}/memory/document`, input),

  fileQuota: (id: string) => call<FileQuotaInfo>('GET', `${ws(id)}/files/quota`),
  uploadFile: (id: string, file: File, nodeId?: string) => {
    const form = new FormData();
    form.set('file', file);
    if (nodeId) form.set('nodeId', nodeId);
    return call<{ file: StoredFile; charge: FileChargeInfo; period: string; policy: 'ok' | 'blocked' }>('POST', `${ws(id)}/files`, form);
  },
  fileText: (id: string, fileId: string) => call<{ text: string }>('GET', `${ws(id)}/files/${fileId}/text`),
  processFile: (id: string, fileId: string) => call<ProcessedFile>('POST', `${ws(id)}/files/${fileId}/process`, {}),
  moveFile: (id: string, fileId: string, nodeId: string) => call<{ file: StoredFile }>('POST', `${ws(id)}/files/${fileId}/move`, { nodeId }),
  deleteFile: (id: string, fileId: string) => call<{ ok: true }>('DELETE', `${ws(id)}/files/${fileId}`),
};

/** «سند به یادداشت‌ها»: the preview of the notes a document would become (nothing is saved) and the commit */
export interface DocumentPreviewInfo {
  name: string;
  text: string;
  hash: string;
  chars: number;
  chunks: import('../core/docImportEdit').ImportChunk[];
  headings: string[];
  duplicate?: { fileId: string; name: string; importedAt: string; noteCount: number };
}
export interface DocumentImportResult { duplicate: boolean; file: StoredFile; notes: Note[]; thoughts: import('../types').Thought[]; nodes: TreeNode[] }

export type { WorkspaceState, ImpactInfo };

/** what every board request returns: the pieces of workspace state that a board action can touch */
export interface CanvasBundle {
  objects: ContextObject[];
  relationships: ContextRelationship[];
 
  notes: Note[];
  thoughts: import('../types').Thought[];
  stale: StaleAsset[];
  canvas: { decisions: import('../types/state').CanvasItem[]; free: import('../types/state').CanvasItem[] };
}
