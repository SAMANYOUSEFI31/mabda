import type { ChatSession, ContextObject, Note, ContextRelationship, GeneratedDeliverable, LedgerEntry, Workspace, WorkstreamSpec } from '../../src/types/index.ts';
import { INITIAL_ASSUMPTIONS, INITIAL_CONTEXT_OBJECTS, INITIAL_DELIVERABLES, INITIAL_LEDGER, INITIAL_NOTES, INITIAL_RELATIONSHIPS, INITIAL_WORKSPACES } from '../../src/core/seedData.ts';
import { LIBRARY } from '../../src/core/specs.ts';
import type { Repo } from './repo.ts';
import { LOCAL_USER } from '../auth/http.ts';
import { idSuffixFor, idsOf, remapIds } from './userIds.ts';
import { asSample } from './sampleIds.ts';
import { moveAssumptionsToThinking } from './assumptionMove.ts';
import type { SeedAssumption } from '../../src/core/seedData.ts';

/** Everything the old localStorage-based client kept. Sent once by the browser to POST /api/bootstrap. */
export interface LegacyPayload {
  workspaces?: Workspace[];
  contextObjects?: ContextObject[];
  relationships?: ContextRelationship[];
  deliverables?: Array<GeneratedDeliverable & { usedContextIds?: string[] }>;
  ledger?: LedgerEntry[];
  specs?: WorkstreamSpec[];
  sessions?: Record<string, ChatSession[]>;
  /** raw notes (only the first-run sample sends them) */
  notes?: Note[];
  /** assumptions the first-run sample works on: thoughts of «فکر» («رویش کار می‌کنم»; decisions.md §۵۸) */
  assumptions?: SeedAssumption[];
}

export interface ImportCounts { workspaces: number; objects: number; deliverables: number; ledger: number; sessions: number; specs: number }

const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/**
 * One-time import. Idempotent per user (`kv.legacy_import`). Legacy assets only knew object ids, not versions:
 * they are imported at the version those objects have in the import (1 for legacy data), so nothing is falsely «stale».
 */
export function importLegacy(repo: Repo, userId: string, payload: LegacyPayload, source = 'localStorage'): ImportCounts | { skipped: true } {
  if (repo.isImported(userId)) return { skipped: true };
  const counts: ImportCounts = { workspaces: 0, objects: 0, deliverables: 0, ledger: 0, sessions: 0, specs: 0 };
  repo.db.transaction(() => {
    const workspaces = arr<Workspace>(payload.workspaces);
    for (const ws of workspaces) { repo.saveWorkspace(userId, ws, { skipLimit: true }); counts.workspaces++; }
    const known = new Set(workspaces.map((w) => w.id));
    const objects = arr<ContextObject>(payload.contextObjects).filter((o) => known.has(o.workspaceId));
    for (const o of objects) { repo.importObject({ userId, workspaceId: o.workspaceId }, { ...o, version: o.version ?? 1 }); counts.objects++; }
    const versionOf = new Map(objects.map((o) => [o.id, o.version ?? 1]));
    for (const r of arr<ContextRelationship>(payload.relationships)) {
      const w = objects.find((o) => o.id === r.sourceId)?.workspaceId;
      if (w) repo.importRelationship({ userId, workspaceId: w }, r);
    }
    for (const d of arr<GeneratedDeliverable & { usedContextIds?: string[] }>(payload.deliverables)) {
      if (!known.has(d.workspaceId)) continue;
      const { usedContextIds, ...rest } = d;
      const usedContext = rest.usedContext ?? (usedContextIds ?? []).map((id) => ({ id, version: versionOf.get(id) ?? 1 }));
      repo.saveDeliverable({ userId, workspaceId: d.workspaceId }, { ...rest, usedContext } as GeneratedDeliverable);
      counts.deliverables++;
    }
    for (const l of arr<LedgerEntry>(payload.ledger)) {
      if (!known.has(l.workspaceId)) continue;
      repo.addLedger({ userId, workspaceId: l.workspaceId }, l); counts.ledger++;
    }
    for (const [wid, list] of Object.entries(payload.sessions ?? {})) {
      if (!known.has(wid)) continue;
      for (const c of arr<ChatSession>(list)) { repo.saveSession({ userId, workspaceId: wid }, c); counts.sessions++; }
    }
    for (const n of arr<Note>(payload.notes)) if (known.has(n.workspaceId)) repo.importNote({ userId, workspaceId: n.workspaceId }, n);
    for (const a of arr<SeedAssumption>(payload.assumptions)) if (known.has(a.workspaceId)) repo.insertThought({ userId, workspaceId: a.workspaceId }, { id: a.id, nodeId: a.nodeId, kind: 'assumption', text: a.text, at: a.createdAt, working: true, ...(a.reviewBy ? { reviewBy: a.reviewBy } : {}) });
    // old browser data kept an assumption as a flagged Fact: it moves to «فکر» like every stored one (migration 34)
    for (const ws of workspaces) moveAssumptionsToThinking(repo.db, { userId, workspaceId: ws.id });
    // custom specs only; built-ins come from code
    const builtIn = new Set(LIBRARY.map((s) => s.id));
    const first = workspaces[0]?.id;
    if (first) for (const sp of arr<WorkstreamSpec>(payload.specs)) if (!builtIn.has(sp.id)) { repo.saveSpec({ userId, workspaceId: first }, sp); counts.specs++; }
    repo.markImported(userId, source);
  })();
  return counts;
}

/**
 * First run without any old browser data: the same sample workspaces the prototype always started with — under this person's
 * own ids (DB-PG-01: server/db/userIds.ts; the local user keeps the plain ids its database already has).
 */
export function seedPayload(userId: string = LOCAL_USER): LegacyPayload {
  const raw: LegacyPayload = {
    // pre-written by Mabda: stored as `Sample` so it is never shown as the person's own writing (server/db/sampleIds.ts)
    workspaces: INITIAL_WORKSPACES, contextObjects: INITIAL_CONTEXT_OBJECTS.map(asSample), relationships: INITIAL_RELATIONSHIPS,
    deliverables: INITIAL_DELIVERABLES, ledger: INITIAL_LEDGER, notes: INITIAL_NOTES, assumptions: INITIAL_ASSUMPTIONS,
  };
  return remapIds(raw, idsOf(raw.workspaces, raw.contextObjects, raw.relationships, raw.deliverables, raw.ledger, raw.notes, raw.assumptions), idSuffixFor(userId));
}
