/**
 * Knowledge objects: create, edit, drafts, supersede, status; the weekly review marker.
 * Registered on the shared router by routes.ts in the original order (Express matches in order).
 */
import type { RouteContext } from './context.ts';
import { CHANGED_ELSEWHERE, RepoError } from '../repo.ts';
import { tieToOutput } from '../outputTie.ts';
import { keepStoredKind } from '../kindsCompat.ts';

export function registerObjectsRoutes(ctx: RouteContext): void {
  const { repo, router, scopeOf, body, metaOf, wrap, stale } = ctx;
  /** optimistic check (phone + laptop, two tabs): a write made from a copy older than what is stored is refused with 409, never
   *  applied over the newer text. Every write that replaces an item's text asks it: edit, approving a draft, replacing. */
  const expectFresh = (s: ReturnType<typeof scopeOf>, id: string, expected: unknown, said = CHANGED_ELSEWHERE) => {
    if (typeof expected !== 'string') return;
    const cur = repo.getObjectAny(s, id);
    if (cur && cur.updatedAt !== expected) throw new RepoError('conflict', said);
  };
  /** a yes or a no is not a change she can «make again»: she reads the newer text and decides on that */
  const NOT_DECIDED = 'این مورد پس از آنکه بازش کردی عوض شد، پس چیزی تأیید یا رد نشد. متن تازه آمد؛ آن را بخوان و دوباره تصمیم بگیر.';
  const mustSay = (expected: unknown) => { if (typeof expected !== 'string') throw new RepoError('invalid', 'معلوم نیست کدام نسخهٔ پیش‌نویس را دیدی. صفحه را تازه کن و دوباره امتحان کن.'); };
  router.post('/workspaces/:wid/objects', wrap((req, res) => {
    const s = scopeOf(req);
    // the server names a new row and its origin's «Sample»: a client's `id` is never used, and it cannot claim to be an example
    const { change: _c, reason: _r, id: _id, dependsOn, ...input } = body(req);
    const rests = Array.isArray(dependsOn) ? dependsOn.filter((x): x is string => typeof x === 'string') : [];
    const object = repo.transaction(() => { const o = repo.createObject(s, input as never, metaOf(body(req))); tieToOutput(repo, s, o);
      // what she said it rests on goes with it or not at all; what its thought already rested on stays
      if (rests.length) repo.setDependencies(s, o.id, [...repo.dependenciesOf(s, o.id), ...rests], metaOf(body(req)));
      return o; });
    res.json({ object, relationships: repo.listRelationships(s), thoughts: repo.listThoughts(s, { includeResolved: true }), ...(object.source?.outputId ? { deliverables: repo.listDeliverables(s), stale: stale(s) } : {}) });
  }));
  router.patch('/workspaces/:wid/objects/:id', wrap((req, res) => {
    const s = scopeOf(req);
    const { change: _c, reason: _r, expectedUpdatedAt, ...patch } = body(req);
    expectFresh(s, req.params.id, expectedUpdatedAt);
    const r = repo.updateObject(s, req.params.id, res.locals.olderKinds ? keepStoredKind(patch, repo.getObjectAny(s, req.params.id)) : patch, metaOf(body(req)));
    // its record of changes comes back with it: «قبل و بعد» of an output it made «قدیمی» is read from these, at once, not after a reload
    res.json({ ...r, stale: stale(s), changes: repo.listChanges(s, { objectId: req.params.id }), ...(r.object.source?.thoughtId ? { relationships: repo.listRelationships(s), thoughts: repo.listThoughts(s, { includeResolved: true }) } : {}) });
  }));
  /** several items labelled or moved together (decisions §۱۱۳): all of them or none, so a stop in the middle never leaves half. Only
   *  what gathers and places an item is taken here; its text, kind and status are answered one by one. */
  router.post('/workspaces/:wid/objects/arrange', wrap((req, res) => {
    const s = scopeOf(req);
    const items = (Array.isArray(body(req).items) ? body(req).items : []) as Array<Record<string, unknown>>;
    if (!items.length) throw new RepoError('invalid', 'موردی انتخاب نشده.');
    const { value: objects } = repo.withImpact(s, () => repo.transaction(() => items.map((item) => {
      const id = String(item?.id ?? '');
      expectFresh(s, id, item.expectedUpdatedAt);
      const patch = Object.fromEntries((['facets', 'nodeId', 'alsoIn'] as const).filter((k) => k in item).map((k) => [k, item[k]]));
      return repo.updateObject(s, id, patch, metaOf({})).object;
    })));
    res.json({ objects, stale: stale(s), changes: repo.listChanges(s) });
  }));
  /** an unapproved edit of confirmed knowledge: approve (it replaces the text) or reject (it is thrown away) */
  router.post('/workspaces/:wid/objects/:id/draft/approve', wrap((req, res) => {
    const s = scopeOf(req);
    // the draft she approves is the one she saw: another tab that saved a newer draft (or wrote the text) since makes this a 409. Without
    // saying which one she saw there is nothing to approve, so it is refused, never taken for the newest
    mustSay(body(req).expectedUpdatedAt);
    expectFresh(s, req.params.id, body(req).expectedUpdatedAt, NOT_DECIDED);
    const r = repo.approveDraft(s, req.params.id, metaOf(body(req)));
    res.json({ ...r, stale: stale(s) });
  }));
  // rejecting a draft throws it away: only the draft she saw (another tab that saved a newer one since makes this a 409)
  router.delete('/workspaces/:wid/objects/:id/draft', wrap((req, res) => { const s = scopeOf(req); mustSay(body(req).expectedUpdatedAt); expectFresh(s, req.params.id, body(req).expectedUpdatedAt, NOT_DECIDED); res.json({ object: repo.rejectDraft(s, req.params.id) }); }));
  router.post('/workspaces/:wid/objects/:id/supersede', wrap((req, res) => {
    const s = scopeOf(req);
    const { change: _c, reason: _r, expectedUpdatedAt, ...input } = body(req);
    expectFresh(s, req.params.id, expectedUpdatedAt);
    const old = res.locals.olderKinds ? repo.getObjectAny(s, req.params.id) : undefined;
    const r = repo.supersedeObject(s, req.params.id, (old && keepStoredKind(input, old).type === undefined && input.type !== undefined ? { ...input, type: old.type } : input) as never, metaOf(body(req)));
    res.json({ ...r, relationships: repo.listRelationships(s), stale: stale(s) });
  }));
  router.get('/workspaces/:wid/changes/log', wrap((req, res) => {
    const since = typeof req.query.since === 'string' && !Number.isNaN(Date.parse(req.query.since)) ? new Date(req.query.since).toISOString() : undefined;
    res.json({ changes: repo.listChanges(scopeOf(req), { objectId: typeof req.query.objectId === 'string' ? req.query.objectId : undefined, since }) });
  }));
  router.post('/workspaces/:wid/weekly-review/done', wrap((req, res) => { res.json({ weeklyReviewAt: repo.markWeeklyReview(scopeOf(req)) }); }));
}
