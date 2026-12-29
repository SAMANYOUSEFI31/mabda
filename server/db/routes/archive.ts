/**
 * The archive: knowledge that is out of the way, outputs, recent removals; restore, permanent delete.
 * Registered on the shared router by routes.ts in the original order (Express matches in order).
 */
import type { RouteContext } from './context.ts';
import { RepoError } from '../repo.ts';
import { archiveDeliverable, archivedObjects, deleteDeliverable, listRemovals, liveReplacement, revertsTo, purgeImpact, purgeObject, restoreDeliverable, restoreObject, undoCreate } from '../removal.ts';
import { restoreTarget } from '../restoreTarget.ts';

export function registerArchiveRoutes(ctx: RouteContext): void {
  const { repo, router, scopeOf, body, wrap, stale } = ctx;
  router.get('/workspaces/:wid/archive', wrap((req, res) => { const s = scopeOf(req); const objects = archivedObjects(repo, s);
    const live = new Set(repo.listNodes(s).map((n) => n.id));
    // knowledge whose section is gone: where «برگردان» would put it, so the dialog can say so and offer another place
    const restoreTo = Object.fromEntries(objects.filter((o) => !live.has(o.nodeId)).map((o) => [o.id, restoreTarget(repo, s, o.nodeId)]));
    const supersededBy = Object.fromEntries(objects.filter((o) => o.status === 'Superseded' && o.supersededById).flatMap((o) => {
      // the truth in force at the end of the chain (not the next version, which may itself be replaced)
      const live = liveReplacement(repo, s, o);
      const rep = live ?? repo.getObjectAny(s, o.supersededById!);
      return rep ? [[o.id, { id: rep.id, title: rep.title, active: !!live, draft: !!live && revertsTo(repo, s, o, live) }]] : [];
    }));
    res.json({ objects, restoreTo, supersededBy, removals: listRemovals(repo, s), deliverables: repo.listDeliverables(s).filter((d) => d.archivedAt) }); }));
  router.post('/workspaces/:wid/objects/:id/restore', wrap((req, res) => { const s = scopeOf(req); const r = restoreObject(repo, s, req.params.id, typeof body(req).nodeId === 'string' ? body(req).nodeId : undefined); res.json({ object: r.object, as: r.as, impact: r.impact, state: () => ({ stale: stale(s), ...(r.object.source?.thoughtId ? { thoughts: repo.listThoughts(s, { includeResolved: true }) } : {}) }) }); }));
  router.post('/workspaces/:wid/objects/:id/undo-create', wrap((req, res) => { const s = scopeOf(req); const { linked } = body(req) as { linked?: unknown }; undoCreate(repo, s, req.params.id, Array.isArray(linked) ? linked.filter((x): x is string => typeof x === 'string') : []); res.json({ state: () => ({ objects: repo.listObjects(s), relationships: repo.listRelationships(s), thoughts: repo.listThoughts(s, { includeResolved: true }), changes: repo.listChanges(s), deliverables: repo.listDeliverables(s), stale: stale(s) }) }); }));
  router.get('/workspaces/:wid/objects/:id/purge-impact', wrap((req, res) => { res.json({ impact: purgeImpact(repo, scopeOf(req), req.params.id) }); }));
  router.delete('/workspaces/:wid/objects/:id/permanent', wrap((req, res) => {
    const s = scopeOf(req);
    const b = body(req);
    if (b.confirm !== true) throw new RepoError('invalid', 'برای حذف دائمی، اول تأییدش کن.');
    const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 200) : []);
    const r = purgeObject(repo, s, req.params.id, { notes: ids(b.copies?.notes), thoughts: ids(b.copies?.thoughts), sessions: ids(b.copies?.sessions), deliverables: ids(b.copies?.deliverables), items: ids(b.copies?.items) }, { seen: typeof b.seen === 'string' ? b.seen : '' });
    res.json({ ...r, state: () => ({ objects: repo.listObjects(s), notes: repo.listNotes(s), thoughts: repo.listThoughts(s, { includeResolved: true }), sessions: repo.listSessions(s), deliverables: repo.listDeliverables(s), relationships: repo.listRelationships(s), changes: repo.listChanges(s), stale: stale(s) }) });
  }));
  router.post('/workspaces/:wid/deliverables/:id/archive', wrap((req, res) => { const s = scopeOf(req); archiveDeliverable(repo, s, req.params.id); res.json({ state: () => ({ deliverables: repo.listDeliverables(s), stale: stale(s) }) }); }));
  router.post('/workspaces/:wid/deliverables/:id/restore', wrap((req, res) => { const s = scopeOf(req); restoreDeliverable(repo, s, req.params.id); res.json({ state: () => ({ deliverables: repo.listDeliverables(s), stale: stale(s) }) }); }));
  router.delete('/workspaces/:wid/deliverables/:id', wrap((req, res) => { const s = scopeOf(req); const versions = deleteDeliverable(repo, s, req.params.id); res.json({ versions, state: () => ({ deliverables: repo.listDeliverables(s), stale: stale(s) }) }); }));
}
