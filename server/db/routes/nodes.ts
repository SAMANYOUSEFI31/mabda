/**
 * The tree of sections: create, rename, move, the removal plan and delete, the recent removals and «برگرداندن».
 * Registered on the shared router by routes.ts in the original order (Express matches in order).
 */
import type { RouteContext } from './context.ts';
import { dismissRemoval, removeNode, undoRemoval } from '../removal.ts';
import { CHANGED_ELSEWHERE, RepoError } from '../repo.ts';

export function registerNodesRoutes(ctx: RouteContext): void {
  const { repo, files, router, scopeOf, body, wrap, stale } = ctx;
  router.post('/workspaces/:wid/nodes', wrap((req, res) => { res.json({ node: repo.createNode(scopeOf(req), body(req) as never), state: () => ({ nodes: repo.listNodes(scopeOf(req)) }) }); }));
  router.post('/workspaces/:wid/nodes/from-items', wrap((req, res) => {
    const s = scopeOf(req); const b = body(req);
    const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 200) : []);
    const r = repo.createNodeFromItems(s, { parentId: typeof b.parentId === 'string' && b.parentId ? b.parentId : undefined, label: typeof b.label === 'string' ? b.label : '', notes: ids(b.notes), thoughts: ids(b.thoughts), objects: ids(b.objects) });
    res.json({ node: r.node, moved: r.moved, state: () => ({ nodes: repo.listNodes(s), objects: repo.listObjects(s), notes: repo.listNotes(s), thoughts: repo.listThoughts(s, { includeResolved: true }), stale: stale(s) }) });
  }));
  // a name or a description written from a copy older than the stored one is refused (409), never written over it: she sends what
  // she saw (`expectedLabel` / `expectedDescription`); a section has no time stamp, so what she saw IS the check
  router.patch('/workspaces/:wid/nodes/:id', wrap((req, res) => {
    const s = scopeOf(req); const b = body(req);
    const cur = repo.listNodes(s).find((n) => n.id === req.params.id);
    if (cur && ((typeof b.expectedLabel === 'string' && b.expectedLabel !== cur.label) || (typeof b.expectedDescription === 'string' && b.expectedDescription !== (cur.description ?? '')))) throw new RepoError('conflict', CHANGED_ELSEWHERE);
    repo.updateNode(s, req.params.id, { ...(typeof b.label === 'string' ? { label: b.label } : {}), ...(typeof b.description === 'string' ? { description: b.description } : {}) });
    res.json({ state: () => ({ nodes: repo.listNodes(s) }) });
  }));
  router.post('/workspaces/:wid/nodes/:id/move', wrap((req, res) => { const s = scopeOf(req); const nodes = repo.moveNode(s, req.params.id, typeof body(req).parentId === 'string' ? String(body(req).parentId) : '', typeof body(req).index === 'number' ? body(req).index as number : undefined, typeof body(req).reason === 'string' ? String(body(req).reason) : undefined); res.json({ state: () => ({ nodes, stale: stale(s) }) }); }));
  // a node delete is previewed on the client (src/core/removal.ts planRemoval), done here in one transaction and recorded so it can be undone
  const modeOf = (v: unknown): 'move' | 'archive' => (v === 'archive' ? 'archive' : 'move');
  router.delete('/workspaces/:wid/nodes/:id', wrap((req, res) => {
    const s = scopeOf(req);
    const r = removeNode(repo, s, req.params.id, { mode: modeOf(req.query.mode), transferTo: typeof req.query.transferTo === 'string' && req.query.transferTo ? req.query.transferTo : undefined });
    res.json({ removal: r.removal, state: () => ({ nodes: r.nodes, objects: repo.listObjects(s), notes: repo.listNotes(s), thoughts: repo.listThoughts(s, { includeResolved: true }), files: repo.listFiles(s), stale: stale(s) }) });
  }));
  router.post('/workspaces/:wid/removals/:id/undo', wrap((req, res) => {
    const s = scopeOf(req);
    const r = undoRemoval(repo, s, req.params.id);
    res.json({ state: () => ({ nodes: r.nodes, objects: repo.listObjects(s), notes: repo.listNotes(s), thoughts: repo.listThoughts(s, { includeResolved: true }), files: repo.listFiles(s), samples: repo.listSampleObjects(s), changes: repo.listChanges(s), stale: stale(s) }) });
  }));
  router.delete('/workspaces/:wid/removals/:id', wrap((req, res) => {
    dismissRemoval(repo, scopeOf(req), req.params.id);
    res.json({ ok: true });
  }));
}
