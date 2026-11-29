import type { Repo } from './repo.ts';
import type { Workspace } from '../../src/types/index.ts';
import { buildDemo, DEMO_ID, tehranAt } from '../../src/core/demoData.ts';
import { idSuffixFor, idsOf, remapIds } from './userIds.ts';
import { asSample } from './sampleIds.ts';

/** the one showcase workspace of an account (the local user's id; everyone else's carries their suffix: demoWorkspaceIdFor) */
export const DEMO_WORKSPACE_ID = DEMO_ID;
export const demoWorkspaceIdFor = (userId: string) => DEMO_WORKSPACE_ID + idSuffixFor(userId);

/**
 * Builds — or rebuilds from nothing — the showcase workspace («قهوهٔ تخصصی آنلاین»). Idempotent: every run deletes all data of
 * that workspace first and then inserts the same content (dates relative to `now`). Nothing stored here is an AI output or an AI
 * judgement; ids, versions and timestamps are written exactly as the builder says, bypassing the fair-use limits on purpose.
 */
export function applyDemo(repo: Repo, userId: string, now: Date): Workspace {
  const wsId = demoWorkspaceIdFor(userId);
  const s = { userId, workspaceId: wsId };
  const ws: Workspace = {
    id: wsId, name: 'قهوهٔ تخصصی آنلاین', slug: 'demo-coffee', description: 'فضای نمونهٔ کامل برای بررسی محصول؛ داده‌ها ساختگی‌اند.',
    todayChatCount: 0, isDemo: true, enabledSpecIds: [], createdAt: now.toISOString(),
  };
  // the same showcase for everyone, under this person's own ids (DB-PG-01: server/db/userIds.ts)
  const raw = buildDemo(now);
  const data = remapIds(raw, idsOf({ id: DEMO_WORKSPACE_ID }, raw.objects, raw.relationships, raw.changes, raw.notes, raw.file, raw.specs, raw.deliverables, raw.packs, raw.templates, raw.samples, raw.metrics, raw.measurements, raw.assumptions), idSuffixFor(userId));
  repo.db.transaction(() => {
    const exists = !!repo.getWorkspace(userId, wsId);
    repo.saveWorkspace(userId, exists ? { ...repo.getWorkspace(userId, wsId)!, ...ws, createdAt: repo.getWorkspace(userId, wsId)!.createdAt } : ws, { demo: true, skipLimit: true });
    if (exists) repo.resetWorkspaceData(s);
    for (const n of data.nodes) repo.importNode(s, n);
    for (const o of data.objects) repo.importObject(s, asSample(o), { silent: true });
    for (const v of data.versions) repo.importVersion(s, v);
    for (const r of data.relationships) repo.importRelationship(s, r);
    for (const c of data.changes) repo.importChange(s, c);
    for (const n of data.notes) repo.importNote(s, n);
    // an assumption she works on is a thought of «فکر» (decisions.md §۵۸), never an object
    for (const a of data.assumptions) {
      if (a.id) { repo.insertThought(s, { id: a.id, nodeId: a.nodeId, kind: 'assumption', text: a.text, at: a.createdAt, working: true, ...(a.reviewBy ? { reviewBy: a.reviewBy } : {}) }); continue; }
      const line = repo.listThoughts(s).find((t) => t.sourceNoteId === a.noteId && t.kind === 'assumption' && t.text === a.text);
      if (line) repo.markWorking(s, line.id, a.reviewBy ?? null, a.createdAt);
    }
    repo.importFile(s, data.file);
    data.specs.forEach((sp, i) => repo.importSpec(s, sp, tehranAt(now, 30, 10, data.specs.length - i)));
    for (const d of data.deliverables) repo.saveDeliverable(s, d);
    for (const i of data.canvas.decisions) repo.saveCanvasItem(s, 'decisions', i.itemRef, i);
    for (const i of data.canvas.free) repo.saveCanvasItem(s, 'free', i.itemRef, i);
    for (const p of data.packs) repo.importSavedPack(s, p);
    for (const t of data.templates) repo.saveTemplate(s, t.kind, t.name, t.payload, t.at, t.id);
    for (const x of data.samples) repo.createSample(s, x);
    for (const m of data.metrics) repo.createMetric(s, { id: m.id, name: m.name, unit: m.unit, direction: m.direction, target: m.target, objectId: m.objectId, cadence: m.cadence, at: m.at }, { actor: 'user' });
    for (const x of data.measurements) repo.addMeasurement(s, { id: x.id, metricId: x.metricId, value: x.value, at: x.day, note: x.note, source: 'demo', createdAt: `${x.day}T09:00:00.000Z` }, { actor: 'user' });
  })();
  return repo.getWorkspace(userId, wsId)!;
}
