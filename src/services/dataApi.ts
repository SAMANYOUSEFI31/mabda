/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  ChatSession, ContextObject, ContextType, GeneratedDeliverable, LedgerEntry,
  Note, TextOwner, TextVersion, Workspace, WorkstreamSpec,
} from '../types';
import type { ImpactInfo, WorkspaceState } from '../types/state';
import { KINDS_VERSION } from '../core/kinds';
import { addressOf, type ActName, type Answered, type ParamsOf, type PurgePicks, type Sent, type Together } from '../core/contract';
/** one item of a group that is labelled or moved together: only its place and labels, from the copy she saw */
export interface ArrangeItem { id: string; facets?: string[] | null; nodeId?: string; alsoIn?: string[] | null; expectedUpdatedAt?: string }
import { getUserId } from './apiClient';
import { SIGNED_OUT_EVENT } from './session';
import { deadline } from './deadline';
import { ACT_DONE_CODE, ACT_HEADER, OpenActs, actSignature, unknownOutcomeOf } from '../core/requestOutcome';
import { clientId } from '../core/ids';
import { CHANGED_HEADER, READS_ROWS, type Changed } from '../core/changeLogView';
import { heardTime } from '../core/clock';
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
const ACTS_KEY = 'mabda.openActs';
const acts = new OpenActs(() => clientId('act'), undefined, (key) => onKnown?.(key), {
  read: () => { try { return sessionStorage.getItem(ACTS_KEY); } catch { return null; } },
  write: (all) => { try { if (all) sessionStorage.setItem(ACTS_KEY, all); else sessionStorage.removeItem(ACTS_KEY); } catch { /* the page's memory still has them */ } },
});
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

type CallOptions = { signal?: AbortSignal; timeoutMs?: number; /** the thing being stored has a key of its own for as long as it lives (a row of «مرور چندموردی», §۱۸۷): whatever is sent of it, it is one act */ act?: string };
/**
 * Every request. A write whose answer did not come is sent once more under the same key (the server does one act once,
 * src/core/requestOutcome.ts); if that answer is lost too, it is said as unknown, and the same press later goes under that key again.
 */
async function call<T>(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}, opts: CallOptions = {}): Promise<T> {
  if (writingDown) { writingDown.push({ method, path, body }); return new Promise<T>(() => { /* its answer is the group's */ }); }
  if (method === 'GET') return send<T>(method, path, body, extraHeaders, opts);
  const act = actSignature(method, path, body);
  const key = opts.act ?? acts.keyFor(act);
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

type AskOptions = CallOptions & { query?: string };
/**
 * A request under its name in the contract (src/core/contract.ts): what is sent and what is answered are that row's, the same row the
 * server answers under. This file only says which of them each act of the page is.
 */
function ask<K extends ActName>(name: K, params: ParamsOf<K>, ...rest: object extends Sent<K> ? [sent?: Sent<K>, opts?: AskOptions] : [sent: Sent<K>, opts?: AskOptions]): Promise<Answered<K>> {
  const [sent, { query, ...opts } = {} as AskOptions] = rest;
  const { method, path } = addressOf(name, params);
  const empty = sent === undefined || (!(sent instanceof FormData) && Object.keys(sent as object).length === 0);
  return call<Answered<K>>(method, query ? `${path}?${query}` : path, !empty ? sent : method === 'GET' || method === 'DELETE' ? undefined : {}, {}, opts);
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
  try { return await ask('POST /workspaces/:wid/together', { wid: workspaceId }, { acts: list }); } catch (e) {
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
  restoreBackup: (backup: unknown) => ask('POST /backup/restore', {}, { backup }, { timeoutMs: REQUEST_TIMEOUT_MS.document }),
  async bootstrap(): Promise<Workspace[]> {
    const legacy = readLegacyData();
    const r = await ask('POST /bootstrap', {}, legacy ? { legacy } : {});
    if (legacy && r.imported && !(r.imported as { skipped?: boolean }).skipped) clearLegacyData(legacy.workspaces?.map((w) => w.id) ?? []);
    else if (legacy && (r.imported as { skipped?: boolean } | null)?.skipped) clearLegacyData(legacy.workspaces?.map((w) => w.id) ?? []);
    return r.workspaces;
  },
  state: (id: string) => ask('GET /workspaces/:wid/state', { wid: id }),
  saveWorkspace: (w: Workspace) => ask('PUT /workspaces/:wid', { wid: w.id }, w),

  createNodeFromItems: (id: string, input: Sent<'POST /workspaces/:wid/nodes/from-items'>) => ask('POST /workspaces/:wid/nodes/from-items', { wid: id }, input),
  createNode: (id: string, input: Sent<'POST /workspaces/:wid/nodes'>, opts?: AskOptions) => ask('POST /workspaces/:wid/nodes', { wid: id }, input, opts),
  renameNode: (id: string, nodeId: string, patch: Sent<'PATCH /workspaces/:wid/nodes/:id'>) => ask('PATCH /workspaces/:wid/nodes/:id', { wid: id, id: nodeId }, patch),
  moveNode: (id: string, nodeId: string, parentId: string, index?: number, reason?: string) => ask('POST /workspaces/:wid/nodes/:id/move', { wid: id, id: nodeId }, { parentId, index, ...(reason ? { reason } : {}) }),
  deleteNode: (id: string, nodeId: string, transferTo?: string, mode: 'move' | 'archive' = 'move') =>
    ask('DELETE /workspaces/:wid/nodes/:id', { wid: id, id: nodeId }, {}, { query: `mode=${mode}${transferTo ? `&transferTo=${encodeURIComponent(transferTo)}` : ''}` }),
  /** «واگرد»: a node removal is undone on the server (the sections, what moved, what was archived) */
  undoRemoval: (id: string, removalId: string) => ask('POST /workspaces/:wid/removals/:id/undo', { wid: id, id: removalId }),
  dismissRemoval: (id: string, removalId: string) => ask('DELETE /workspaces/:wid/removals/:id', { wid: id, id: removalId }),
  archive: (id: string) => ask('GET /workspaces/:wid/archive', { wid: id }),
  restoreObject: (id: string, objectId: string, nodeId?: string) => ask('POST /workspaces/:wid/objects/:id/restore', { wid: id, id: objectId }, nodeId ? { nodeId } : {}),
  purgeImpact: (id: string, objectId: string) => ask('GET /workspaces/:wid/objects/:id/purge-impact', { wid: id, id: objectId }),
  purgeObject: (id: string, objectId: string, copies: PurgePicks, seen: string) => ask('DELETE /workspaces/:wid/objects/:id/permanent', { wid: id, id: objectId }, { confirm: true, copies, seen }),
  archiveDeliverable: (id: string, did: string) => ask('POST /workspaces/:wid/deliverables/:id/archive', { wid: id, id: did }),
  restoreDeliverable: (id: string, did: string) => ask('POST /workspaces/:wid/deliverables/:id/restore', { wid: id, id: did }),
  /** «نسخه‌های قبلی» of a note or an output (§۱۱۷); clearing hands them back, so «واگرد» can put them back */
  textVersions: (id: string, kind: TextOwner, ownerId: string) => ask('GET /workspaces/:wid/versions/:kind/:id', { wid: id, kind, id: ownerId }),
  outputBasisVersions: (wid: string, id: string) => ask('GET /workspaces/:wid/deliverables/:id/basis-versions', { wid, id }),
  clearTextVersions: (id: string, kind: TextOwner, ownerId: string) => ask('DELETE /workspaces/:wid/versions/:kind/:id', { wid: id, kind, id: ownerId }),
  putTextVersionsBack: (id: string, kind: TextOwner, ownerId: string, versions: TextVersion[]) => ask('POST /workspaces/:wid/versions/:kind/:id', { wid: id, kind, id: ownerId }, { versions }),
  deleteDeliverable: (id: string, did: string) => ask('DELETE /workspaces/:wid/deliverables/:id', { wid: id, id: did }),
  archiveWorkspace: (id: string, archive: boolean) => ask('POST /workspaces/:wid/archive', { wid: id }, { archive }),
  deleteWorkspace: (id: string, confirmName?: string) => ask('DELETE /workspaces/:wid', { wid: id }, { confirmName }),
  /** «حذف همهٔ داده‌ها»: every row of this user in every table */
  deleteAccountData: (confirm: string) => ask('POST /account/delete-all', {}, { confirm }),
  restoreNote: (id: string, note: Note, position?: { x?: number; y?: number }) => ask('POST /workspaces/:wid/notes/restore', { wid: id }, { note, position }),
  restoreSavedPack: (id: string, pack: import('../types').SavedPack) => ask('POST /workspaces/:wid/saved-packs/restore', { wid: id }, { pack }),
  restoreTemplate: (id: string, template: { id: string; kind: 'node' | 'workstream'; name: string; payload: unknown; createdAt: string }) => ask('POST /workspaces/:wid/templates/restore', { wid: id }, { template }),

  createObject: (id: string, input: Sent<'POST /workspaces/:wid/objects'>, opts?: AskOptions) => ask('POST /workspaces/:wid/objects', { wid: id }, input, opts),
  updateObject: (id: string, objectId: string, patch: Sent<'PATCH /workspaces/:wid/objects/:id'>, opts?: AskOptions) => ask('PATCH /workspaces/:wid/objects/:id', { wid: id, id: objectId }, patch, opts),
  /** several items labelled or moved together: all or none (decisions §۱۱۳) */
  arrangeObjects: (id: string, items: ArrangeItem[]) => ask('POST /workspaces/:wid/objects/arrange', { wid: id }, { items }),
  /** `expectedUpdatedAt`: the version whose draft she read; the server refuses without it */
  approveDraft: (id: string, objectId: string, expectedUpdatedAt: string) => ask('POST /workspaces/:wid/objects/:id/draft/approve', { wid: id, id: objectId }, { expectedUpdatedAt }),
  rejectDraft: (id: string, objectId: string, expectedUpdatedAt: string) => ask('DELETE /workspaces/:wid/objects/:id/draft', { wid: id, id: objectId }, { expectedUpdatedAt }),

  /** `as: 'note'`: written as a note, whatever its text looks like (without it the server reads it from the text) */
  createNote: (id: string, nodeId: string, content: string, as?: 'note', opts?: AskOptions) => ask('POST /workspaces/:wid/notes', { wid: id }, { nodeId, content, ...(as ? { as } : {}) }, opts),
  updateNote: (id: string, noteId: string, content: string, expectedUpdatedAt?: string) => ask('PATCH /workspaces/:wid/notes/:id', { wid: id, id: noteId }, { content, ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}) }),
  deleteNote: (id: string, noteId: string, removeThoughts = false) => ask('DELETE /workspaces/:wid/notes/:id', { wid: id, id: noteId }, {}, { query: removeThoughts ? 'thoughts=remove' : '' }),
  extractDeliverable: (id: string, deliverableId: string) => ask('POST /workspaces/:wid/deliverables/:id/extract', { wid: id, id: deliverableId }),
  extractNote: (id: string, noteId: string) => ask('POST /workspaces/:wid/notes/:id/extract', { wid: id, id: noteId }),

  saveDeliverable: (id: string, d: GeneratedDeliverable & { versions?: TextVersion[] }, expectedUpdatedAt?: string, opts?: AskOptions) => ask('PUT /workspaces/:wid/deliverables/:id', { wid: id, id: d.id }, { ...d, ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}) }, opts),
  addLedger: (id: string, e: LedgerEntry) => ask('POST /workspaces/:wid/ledger', { wid: id }, e),
  saveSession: (id: string, s: ChatSession) => ask('PUT /workspaces/:wid/sessions/:id', { wid: id, id: s.id }, s),
  deleteSession: (id: string, sessionId: string) => ask('DELETE /workspaces/:wid/sessions/:id', { wid: id, id: sessionId }),
  saveSpec: (id: string, s: WorkstreamSpec) => ask('PUT /workspaces/:wid/specs/:id', { wid: id, id: s.id }, s),

  judgeAmbiguity: (id: string, objectIds: string[]) => ask('POST /workspaces/:wid/gap/judge', { wid: id }, { objectIds }),
  judgeContradictions: (id: string, objectIds?: string[]) => ask('POST /workspaces/:wid/contradictions/judge', { wid: id }, objectIds ? { objectIds } : {}),
  resolveContradiction: (id: string, input: Sent<'POST /workspaces/:wid/contradictions/resolve'>) => ask('POST /workspaces/:wid/contradictions/resolve', { wid: id }, input),
  changeLog: (id: string, f: { objectId?: string } = {}) => ask('GET /workspaces/:wid/changes/log', { wid: id }, {}, { query: f.objectId ? `objectId=${encodeURIComponent(f.objectId)}` : '' }),
  replaceWith: (id: string, proposalId: string, input: Sent<'POST /workspaces/:wid/objects/:id/replace'>) => ask('POST /workspaces/:wid/objects/:id/replace', { wid: id, id: proposalId }, input),
  resetDemo: () => ask('POST /demo/reset', {}),
  canvasMove: (id: string, input: Sent<'POST /workspaces/:wid/canvas/decisions/move'>) => ask('POST /workspaces/:wid/canvas/decisions/move', { wid: id }, input),
  canvasReset: (id: string) => ask('POST /workspaces/:wid/canvas/decisions/reset', { wid: id }),
  canvasConnect: (id: string, input: Sent<'POST /workspaces/:wid/canvas/connect'>) => ask('POST /workspaces/:wid/canvas/connect', { wid: id }, input),
  freeNoteCreate: (id: string, input: Sent<'POST /workspaces/:wid/canvas/free/notes'>) => ask('POST /workspaces/:wid/canvas/free/notes', { wid: id }, input),
  noteMoveNode: (id: string, noteId: string, nodeId: string) => ask('POST /workspaces/:wid/notes/:id/move-node', { wid: id, id: noteId }, { nodeId }),
  freeNoteMove: (id: string, noteId: string, x: number, y: number) => ask('PUT /workspaces/:wid/canvas/free/items/:id', { wid: id, id: noteId }, { x, y }),
  freeNoteRemove: (id: string, noteId: string) => ask('DELETE /workspaces/:wid/canvas/free/items/:id', { wid: id, id: noteId }),
  freeObjectPlace: (id: string, objectId: string, x: number, y: number) => ask('PUT /workspaces/:wid/canvas/free/objects/:id', { wid: id, id: objectId }, { x, y }),
  freeObjectRemove: (id: string, objectId: string) => ask('DELETE /workspaces/:wid/canvas/free/objects/:id', { wid: id, id: objectId }),
  freeReset: (id: string) => ask('POST /workspaces/:wid/canvas/free/reset', { wid: id }),
  freeNoteToKnowledge: (id: string, noteId: string, type: ContextType) => ask('POST /workspaces/:wid/canvas/free/notes/:id/to-knowledge', { wid: id, id: noteId }, { type }),
  setOverride: (id: string, objectId: string, targetId: string, reason: string) => ask('POST /workspaces/:wid/objects/:id/overrides', { wid: id, id: objectId }, { targetId, reason }),
  removeOverride: (id: string, objectId: string, targetId: string, reason?: string) => ask('POST /workspaces/:wid/objects/:id/overrides/remove', { wid: id, id: objectId }, { targetId, reason }),
  /** «واگرد» of «به حقیقت»: the just-made truth goes as if never made; its thought is open again (decisions §۶۴) */
  /** `linked`: the links the same form wrote with the item, so they are not «something since» */
  undoCreate: (id: string, objectId: string, linked?: string[]) => ask('POST /workspaces/:wid/objects/:id/undo-create', { wid: id, id: objectId }, linked?.length ? { linked } : {}),
  convertThinkingItem: (id: string, thoughtId: string, type: ContextObject['type'], /** what the form says, when she went through it */ form?: Partial<import('../types').ContextDraft>, ties?: { dependsOn: string[]; affects: string[] }) => ask('POST /workspaces/:wid/thoughts/:id/promote', { wid: id, id: thoughtId }, { type, ...(form ? { form } : {}), ...ties }),
  reviseThought: (id: string, thoughtId: string, text: string, expectedUpdatedAt?: string, nodeId?: string, facets?: string[]) => ask('POST /workspaces/:wid/thoughts/:id/revise', { wid: id, id: thoughtId }, { text, ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}), ...(nodeId !== undefined ? { nodeId } : {}), ...(facets ? { facets } : {}) }),
  /** an assumption: «رویش کار می‌کنم» on / off, or its review date (docs/decisions §۵۸) */
  saveThoughtSession: (id: string, thoughtId: string, input: Sent<'PUT /workspaces/:wid/thoughts/:id/session'>) => ask('PUT /workspaces/:wid/thoughts/:id/session', { wid: id, id: thoughtId }, input),
  setAssumptionWork: (id: string, thoughtId: string, input: Sent<'POST /workspaces/:wid/thoughts/:id/working'>) => ask('POST /workspaces/:wid/thoughts/:id/working', { wid: id, id: thoughtId }, input),
  /** the review of an assumption: «درست بود» (a fact), «غلط بود» (closed), «هنوز زود است» (a new date) */
  reviewAssumption: (id: string, thoughtId: string, input: Sent<'POST /workspaces/:wid/thoughts/:id/review'>) => ask('POST /workspaces/:wid/thoughts/:id/review', { wid: id, id: thoughtId }, input),
  reclassifyThought: (id: string, thoughtId: string, kind: import('../types').ThoughtKind | null) => ask('POST /workspaces/:wid/thoughts/:id/reclassify', { wid: id, id: thoughtId }, { kind }),
  deriveThought: (id: string, input: Sent<'POST /workspaces/:wid/thoughts/derive'>, opts?: AskOptions) => ask('POST /workspaces/:wid/thoughts/derive', { wid: id }, input, opts),
  thoughtHistory: (id: string, thoughtId: string) => ask('GET /workspaces/:wid/thoughts/:id/history', { wid: id, id: thoughtId }),
  updateThoughtAbout: (id: string, thoughtId: string, targets: Array<{ kind: 'object' | 'node'; id: string }>) => ask('POST /workspaces/:wid/thoughts/:id/about', { wid: id, id: thoughtId }, { targets }),
  splitThought: (id: string, thoughtId: string, children: Array<{ text: string; kind: import('../types').ThoughtKind; nodeId?: string }>) => ask('POST /workspaces/:wid/thoughts/:id/split', { wid: id, id: thoughtId }, { children }),
  /** what an open decision rests on: the same relation as an item's (§۱۱۴) */
  setThoughtDependencies: (id: string, thoughtId: string, dependsOn: string[], expectedDependsOn?: string[]) => ask('PUT /workspaces/:wid/thoughts/:id/dependencies', { wid: id, id: thoughtId }, { dependsOn, ...(expectedDependsOn ? { expectedDependsOn } : {}) }),
  anchorDecisionNote: (id: string, thoughtId: string) => ask('POST /workspaces/:wid/thoughts/:id/decision-note', { wid: id, id: thoughtId }),
  noteToThought: (id: string, noteId: string) => ask('POST /workspaces/:wid/notes/:id/to-thought', { wid: id, id: noteId }),
  undoNoteToThought: (id: string, was: Note, thoughtId: string, convertedAt?: string) => ask('POST /workspaces/:wid/notes/:id/to-thought/undo', { wid: id, id: was.id }, { note: was, thoughtId, convertedAt }),
  keepThoughtAsNote: (id: string, thoughtId: string) => ask('POST /workspaces/:wid/thoughts/:id/keep-as-note', { wid: id, id: thoughtId }),
  setAsideThought: (id: string, thoughtId: string) => ask('POST /workspaces/:wid/thoughts/:id/set-aside', { wid: id, id: thoughtId }),
  reopenThought: (id: string, thoughtId: string) => ask('POST /workspaces/:wid/thoughts/:id/reopen', { wid: id, id: thoughtId }),
  resolveThought: (id: string, thoughtId: string, resolution: { objectId?: string; nodeId?: string }) => ask('POST /workspaces/:wid/thoughts/:id/resolve', { wid: id, id: thoughtId }, resolution),
  splitNote: (id: string, noteId: string) => ask('POST /workspaces/:wid/notes/:id/split', { wid: id, id: noteId }),
  noteOutcome: (id: string, objectId: string, text: string, verdict?: import('../types').ExpectationVerdict, asObservation = false) => ask('POST /workspaces/:wid/objects/:id/outcome', { wid: id, id: objectId }, { text, ...(verdict ? { verdict } : {}), ...(asObservation ? { asObservation: true } : {}) }),
  createMetric: (id: string, m: Sent<'POST /workspaces/:wid/metrics'>) => ask('POST /workspaces/:wid/metrics', { wid: id }, m),
  /** «پایش»: change a monitor (unit, cadence, target …) or link a number made earlier to a truth (`objectId`) */
  updateMetric: (id: string, metricId: string, m: Sent<'PUT /workspaces/:wid/metrics/:id'>) => ask('PUT /workspaces/:wid/metrics/:id', { wid: id, id: metricId }, m),
  archiveMetric: (id: string, metricId: string) => ask('POST /workspaces/:wid/metrics/:id/archive', { wid: id, id: metricId }),
  restoreMetric: (id: string, metricId: string) => ask('POST /workspaces/:wid/metrics/:id/restore', { wid: id, id: metricId }),
  addMeasurement: (id: string, m: Sent<'POST /workspaces/:wid/measurements'>) => ask('POST /workspaces/:wid/measurements', { wid: id }, m),
  addMeasurements: (id: string, entries: Array<{ metricId: string; value: number }>, at?: string) => ask('POST /workspaces/:wid/measurements/batch', { wid: id }, { entries, ...(at ? { at } : {}) }),
  addMeasurementsCsv: (id: string, text: string) => ask('POST /workspaces/:wid/measurements/csv', { wid: id }, { text }),
  confirmMeasurement: (id: string, measurementId: string) => ask('POST /workspaces/:wid/measurements/:id/confirm', { wid: id, id: measurementId }),
  removeMeasurement: (id: string, measurementId: string) => ask('DELETE /workspaces/:wid/measurements/:id', { wid: id, id: measurementId }),
  restoreMeasurement: (id: string, measurement: import('../types').Measurement) => ask('POST /workspaces/:wid/measurements/restore', { wid: id }, { measurement }),
  listSavedPacks: (id: string) => ask('GET /workspaces/:wid/saved-packs', { wid: id }),
  createSavedPack: (id: string, p: Sent<'POST /workspaces/:wid/saved-packs'>) => ask('POST /workspaces/:wid/saved-packs', { wid: id }, p),
  updateSavedPack: (id: string, packId: string, p: Sent<'PUT /workspaces/:wid/saved-packs/:id'>) => ask('PUT /workspaces/:wid/saved-packs/:id', { wid: id, id: packId }, p),
  deleteSavedPack: (id: string, packId: string) => ask('DELETE /workspaces/:wid/saved-packs/:id', { wid: id, id: packId }),
  aiRequest: (id: string, input: Sent<'POST /workspaces/:wid/ai-requests'>) => ask('POST /workspaces/:wid/ai-requests', { wid: id }, input),
  renderSavedPack: (id: string, packId: string) => ask('GET /workspaces/:wid/saved-packs/:id/render', { wid: id, id: packId }),
  /** the copy of a saved request: its text, and the record its answer is bound to */
  copySavedPack: (id: string, packId: string) => ask('POST /workspaces/:wid/saved-packs/:id/copy', { wid: id, id: packId }),
  previewSavedPack: (id: string, p: Sent<'POST /workspaces/:wid/saved-packs/preview'>) => ask('POST /workspaces/:wid/saved-packs/preview', { wid: id }, p),
  deleteSamples: (id: string, nodeIds?: string[]) => ask('POST /workspaces/:wid/samples/delete', { wid: id }, nodeIds ? { nodeIds } : {}),
  listTemplates: () => ask('GET /templates', {}),
  saveTemplate: (id: string, t: Sent<'POST /workspaces/:wid/templates'>) => ask('POST /workspaces/:wid/templates', { wid: id }, t),
  applyTemplate: (id: string, templateId: string, parentId?: string) => ask('POST /workspaces/:wid/templates/:id/apply', { wid: id, id: templateId }, { parentId }),
  applyStartTemplate: (id: string, templateId: string, parentId: string | undefined, withSamples: boolean) => ask('POST /workspaces/:wid/start-templates/:id/apply', { wid: id, id: templateId }, { parentId, withSamples }),
  deleteTemplate: (templateId: string) => ask('DELETE /templates/:id', { id: templateId }),
  setDependencies: (id: string, objectId: string, dependsOn: string[], expectedDependsOn?: string[]) => ask('PUT /workspaces/:wid/objects/:id/dependencies', { wid: id, id: objectId }, { dependsOn, ...(expectedDependsOn ? { expectedDependsOn } : {}) }),
  acceptReview: (id: string, objectId: string, expectedUpdatedAt?: string) => ask('POST /workspaces/:wid/objects/:id/review-accept', { wid: id, id: objectId }, expectedUpdatedAt ? { expectedUpdatedAt } : {}),
  importMemory: (id: string, input: Sent<'POST /workspaces/:wid/memory/import'>) => ask('POST /workspaces/:wid/memory/import', { wid: id }, input),
  threadTurn: (id: string, nodeId: string, input: Sent<'POST /workspaces/:wid/threads/:nodeId/turn'>) => ask('POST /workspaces/:wid/threads/:nodeId/turn', { wid: id, nodeId }, input),
  threadFinish: (id: string, nodeId: string, transcript: Array<{ role: string; content: string }>) => ask('POST /workspaces/:wid/threads/:nodeId/finish', { wid: id, nodeId }, { transcript }),
  coachQuota: (id: string) => ask('GET /workspaces/:wid/coach/quota', { wid: id }),
  coach: (id: string, input: Sent<'POST /workspaces/:wid/coach'>) => ask('POST /workspaces/:wid/coach', { wid: id }, input),

  createPack: (id: string, input: Sent<'POST /workspaces/:wid/packs'>) => ask('POST /workspaces/:wid/packs', { wid: id }, input),
  /** undefined = there is no such record; a read that failed throws, so no caller can take one for the other */
  getPack: (id: string, packId: string) => ask('GET /workspaces/:wid/packs/:id', { wid: id, id: packId }).then((r) => r.pack).catch(noRecord),
  listPacks: (id: string) => ask('GET /workspaces/:wid/packs', { wid: id }).then((r) => r.packs),
  parseImport: (id: string, input: Sent<'POST /workspaces/:wid/imports/parse'>) => ask('POST /workspaces/:wid/imports/parse', { wid: id }, input),

  usage: (id: string) => ask('GET /workspaces/:wid/usage', { wid: id }),
  featureUsage: () => ask('GET /admin/usage', {}),
  costReport: (month?: string) => ask('GET /admin/cost-report', {}, {}, { query: month ? `month=${month}` : '' }),

  previewDocument: (id: string, input: { file: File } | { text: string; name?: string }) => {
    if ('file' in input) { const form = new FormData(); form.set('file', input.file); return ask('POST /workspaces/:wid/memory/document/preview', { wid: id }, form); }
    return ask('POST /workspaces/:wid/memory/document/preview', { wid: id }, input);
  },
  importDocument: (id: string, input: Sent<'POST /workspaces/:wid/memory/document'>) => ask('POST /workspaces/:wid/memory/document', { wid: id }, input),

  fileQuota: (id: string) => ask('GET /workspaces/:wid/files/quota', { wid: id }),
  uploadFile: (id: string, file: File, nodeId?: string) => {
    const form = new FormData();
    form.set('file', file);
    if (nodeId) form.set('nodeId', nodeId);
    return ask('POST /workspaces/:wid/files', { wid: id }, form);
  },
  fileText: (id: string, fileId: string) => ask('GET /workspaces/:wid/files/:id/text', { wid: id, id: fileId }),
  processFile: (id: string, fileId: string) => ask('POST /workspaces/:wid/files/:id/process', { wid: id, id: fileId }),
  moveFile: (id: string, fileId: string, nodeId: string) => ask('POST /workspaces/:wid/files/:id/move', { wid: id, id: fileId }, { nodeId }),
  deleteFile: (id: string, fileId: string) => ask('DELETE /workspaces/:wid/files/:id', { wid: id, id: fileId }),
};

export type { WorkspaceState, ImpactInfo };
export type { DocumentImportResult, DocumentPreviewInfo, PurgeImpactInfo, PurgePicks, Stored, Together } from '../core/contract';
