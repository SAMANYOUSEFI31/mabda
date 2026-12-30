/**
 * The canvas («بوم») and the relations between objects (dependencies, overrides), versions. Kept in the original registration order.
 * Registered on the shared router by routes.ts in the original order (Express matches in order).
 */
import type { Lane } from '../../../src/core/canvasModel.ts';
import type { RouteContext } from './context.ts';
import type { Scope } from '../repo.ts';
import { CHANGED_ELSEWHERE, RepoError } from '../repo.ts';
import { LANES, buildCanvasModel, moveEffect, rankBetween } from '../../../src/core/canvasModel.ts';
import { needsReview } from '../../../src/core/decisionGraph.ts';

export function registerCanvasRoutes(ctx: RouteContext): void {
  const { repo, on, scopeOf, body, metaOf, wrap, wrapJoin, stale } = ctx;
  const canvasBundle = (s: Scope) => ({
    objects: repo.listObjects(s), relationships: repo.listRelationships(s), changes: repo.listChanges(s), notes: repo.listNotes(s), stale: stale(s),
    thoughts: repo.listThoughts(s, { includeResolved: true }),
    canvas: { decisions: repo.listCanvasItems(s, 'decisions'), free: repo.listCanvasItems(s, 'free') },
  });
  const reviewIdsOf = (s: Scope) => new Set(needsReview(repo.listObjects(s), repo.listRelationships(s), repo.listChanges(s)).keys());

  on('POST /workspaces/:wid/canvas/decisions/move', wrapJoin((req, res) => {
    const s = scopeOf(req);
    const b = body(req);
    const obj = repo.getObject(s, String(b.objectId ?? ''));
    if (!obj) throw new RepoError('not_found', 'Context پیدا نشد.');
    const lane = String(b.lane) as Lane;
    if (!LANES.includes(lane)) throw new RepoError('invalid', 'ستون نامعتبر است.');
    const toNode = typeof b.nodeId === 'string' && b.nodeId ? b.nodeId : obj.nodeId;
    const eff = moveEffect(obj, reviewIdsOf(s), lane, toNode);
    if (eff.needsConfirm && b.confirmBackward !== true) throw new RepoError('forbidden', 'برای برگرداندن یک مورد به پیشنهاد، اول تأییدش کن.');
    const meta = metaOf(b);
    if (eff.kind === 'accept_review') {
      repo.acceptReview(s, obj.id, meta);
      if (eff.nodeChanged) repo.updateObject(s, obj.id, { nodeId: toNode }, meta);
    } else if (eff.status || eff.nodeChanged) {
      repo.updateObject(s, obj.id, { ...(eff.status ? { status: eff.status } : {}), ...(eff.nodeChanged ? { nodeId: toNode } : {}) }, meta);
    }
    // rank: between the card above and the card below the drop point (both given by the client), in the NEW cell
    const ranks = new Map(repo.listCanvasItems(s, 'decisions').filter((i) => i.rank !== undefined).map((i) => [i.itemRef.slice(4), i.rank!]));
    const model = buildCanvasModel({ nodes: repo.listNodes(s), objects: repo.listObjects(s), reviewIds: reviewIdsOf(s), ranks });
    const rankOf = (id: unknown) => (typeof id === 'string' ? model.cards.find((c) => c.objectId === id)?.rank : undefined);
    const prev = rankOf(b.beforeId), next = rankOf(b.afterId);
    if (prev !== undefined || next !== undefined || eff.kind === 'accept' || eff.kind === 'accept_review' || eff.status) {
      const rank = rankBetween(prev, next);
      if (rank !== ranks.get(obj.id)) repo.setRank(s, obj.id, rank, lane, meta);
    }
    return { own: { object: repo.getObject(s, obj.id) }, state: () => canvasBundle(s) };
  }));
  on('POST /workspaces/:wid/canvas/decisions/reset', wrapJoin((req, res) => { const s = scopeOf(req); repo.clearCanvas(s, 'decisions'); return { own: {}, state: () => canvasBundle(s) }; }));

  /** a line between two cards = a typed Relation; only the types docs/current/product/domain-rules.md allows by hand */
  on('POST /workspaces/:wid/canvas/connect', wrapJoin((req, res) => {
    const s = scopeOf(req);
    const b = body(req);
    const from = String(b.fromId ?? ''), to = String(b.toId ?? '');
    if (from === to) throw new RepoError('invalid', 'یک مورد را نمی‌شود به خودش وصل کرد.');
    if (b.type === 'depends_on') {
      repo.setDependencies(s, from, [...repo.dependenciesOf(s, from), to], metaOf(b));
    } else if (b.type === 'supersedes') {
      if (b.confirmed !== true) throw new RepoError('forbidden', 'برای جایگزین کردن، اول تأییدش کن.');
      repo.supersedeBy(s, to, from, metaOf(b, { kind: 'superseded' }));
    } else throw new RepoError('invalid', 'نوع اتصال مجاز نیست.');
    return { own: {}, state: () => canvasBundle(s) };
  }));

  // free-thinking zone: Notes with coordinates. Notes are never injected into a model; «تبدیل به قلم دانش» makes a PROPOSED object.
  on('POST /workspaces/:wid/canvas/free/notes', wrapJoin((req, res) => {
    const s = scopeOf(req);
    const b = body(req);
    const text = String(b.content ?? '').trim();
    if (!text) throw new RepoError('invalid', 'متن یادداشت خالی است.');
    const note = repo.createNote(s, typeof b.nodeId === 'string' ? b.nodeId : '', text, { asNote: true });
    repo.saveCanvasItem(s, 'free', `note:${note.id}`, { x: Number(b.x) || 0, y: Number(b.y) || 0 });
    return { own: { note }, state: () => canvasBundle(s) };
  }));
  on('PUT /workspaces/:wid/canvas/free/items/:id', wrapJoin((req, res) => {
    const s = scopeOf(req);
    if (!repo.getNote(s, req.params.id)) throw new RepoError('not_found', 'یادداشت پیدا نشد.');
    repo.saveCanvasItem(s, 'free', `note:${req.params.id}`, { x: Number(body(req).x) || 0, y: Number(body(req).y) || 0 });
    return { own: {}, state: () => ({ canvas: { decisions: repo.listCanvasItems(s, 'decisions'), free: repo.listCanvasItems(s, 'free') } }) };
  }));
  // off the board, not deleted: only where it was drawn is forgotten
  on('DELETE /workspaces/:wid/canvas/free/items/:id', wrapJoin((req, res) => {
    const s = scopeOf(req);
    repo.removeCanvasItem(s, 'free', `note:${req.params.id}`);
    return { own: {}, state: () => ({ canvas: { decisions: repo.listCanvasItems(s, 'decisions'), free: repo.listCanvasItems(s, 'free') } }) };
  }));
  // a card (a real object) placed in the free space: only where it is DRAWN is stored; the object itself is untouched
  on('PUT /workspaces/:wid/canvas/free/objects/:id', wrapJoin((req, res) => {
    const s = scopeOf(req);
    if (!repo.getObject(s, req.params.id)) throw new RepoError('not_found', 'Context پیدا نشد.');
    repo.saveCanvasItem(s, 'free', `obj:${req.params.id}`, { x: Number(body(req).x) || 0, y: Number(body(req).y) || 0 });
    return { own: {}, state: () => ({ canvas: { decisions: repo.listCanvasItems(s, 'decisions'), free: repo.listCanvasItems(s, 'free') } }) };
  }));
  on('DELETE /workspaces/:wid/canvas/free/objects/:id', wrapJoin((req, res) => {
    const s = scopeOf(req);
    repo.removeCanvasItem(s, 'free', `obj:${req.params.id}`);
    return { own: {}, state: () => ({ canvas: { decisions: repo.listCanvasItems(s, 'decisions'), free: repo.listCanvasItems(s, 'free') } }) };
  }));
  on('POST /workspaces/:wid/canvas/free/reset', wrapJoin((req, res) => {
    const s = scopeOf(req);
    repo.listNotes(s).forEach((n, i) => repo.saveCanvasItem(s, 'free', `note:${n.id}`, { x: (i % 4) * 260, y: Math.floor(i / 4) * 150 }));
    return { own: {}, state: () => canvasBundle(s) };
  }));
  on('POST /workspaces/:wid/canvas/free/notes/:id/to-knowledge', wrap((req, res) => {
    const s = scopeOf(req);
    const object = repo.toBasis(s, { noteId: req.params.id }, body(req).type);
    res.json({ object, state: () => canvasBundle(s) });
  }));

  /** accept a proposal AND replace an existing object with it (the old one becomes Superseded, never deleted) */
  on('POST /workspaces/:wid/objects/:id/replace', wrap((req, res) => {
    const s = scopeOf(req);
    const winner = repo.getObject(s, req.params.id);
    if (!winner) throw new RepoError('not_found', 'Context پیدا نشد.');
    if (winner.status !== 'Proposed') throw new RepoError('invalid', 'فقط یک پیشنهاد می‌تواند جای چیز دیگری را بگیرد.');
    const loserId = String(body(req).replacesId ?? '');
    // the approved text it replaces must be the one she saw: changed in another tab since → 409, nothing replaced
    const seen = body(req).expectedUpdatedAt;
    if (typeof seen === 'string') { const cur = repo.getObjectAny(s, loserId); if (cur && cur.updatedAt !== seen) throw new RepoError('conflict', CHANGED_ELSEWHERE); }
    const proposalSeen = body(req).expectedProposalUpdatedAt;
    if (typeof proposalSeen === 'string' && winner.updatedAt !== proposalSeen) throw new RepoError('conflict', CHANGED_ELSEWHERE);
    const { nodeId, reach, effectNodeIds } = body(req);
    if (nodeId !== undefined || reach !== undefined || effectNodeIds !== undefined) {
      repo.updateObject(s, winner.id, { ...(nodeId !== undefined ? { nodeId } : {}), ...(reach !== undefined ? { reach } : {}), ...(effectNodeIds !== undefined ? { effectNodeIds } : {}) });
    }
    const r = repo.supersedeBy(s, loserId, winner.id, metaOf(body(req), { kind: 'superseded' }));
    res.json({ impact: r.impact, state: () => ({ objects: repo.listObjects(s), relationships: repo.listRelationships(s), changes: repo.listChanges(s), stale: stale(s) }) });
  }));
  on('PUT /workspaces/:wid/objects/:id/dependencies', wrapJoin((req, res) => {
    const s = scopeOf(req);
    const list = Array.isArray(body(req).dependsOn) ? (body(req).dependsOn as unknown[]).filter((x): x is string => typeof x === 'string') : null;
    if (!list) throw new RepoError('invalid', 'فهرست وابستگی‌ها لازم است.');
    // the whole list is replaced: a list made from an older copy would drop a link added elsewhere in silence → 409 (what she saw is sent)
    const seen = body(req).expectedDependsOn;
    if (Array.isArray(seen) && [...seen].map(String).sort().join('|') !== repo.dependenciesOf(s, req.params.id).sort().join('|')) throw new RepoError('conflict', CHANGED_ELSEWHERE);
    repo.setDependencies(s, req.params.id, list, metaOf(body(req)));
    return { own: {}, state: () => ({ relationships: repo.listRelationships(s), changes: repo.listChanges(s), stale: stale(s) }) };
  }));
  /** «برای این بخش کنار بگذار»: this object (in a sub-node) switches an ancestor-node object off for its sub-tree. A reason is required. */
  on('POST /workspaces/:wid/objects/:id/overrides', wrapJoin((req, res) => {
    const s = scopeOf(req);
    repo.setOverride(s, req.params.id, String(body(req).targetId ?? ''), metaOf(body(req)));
    return { own: {}, state: () => ({ relationships: repo.listRelationships(s), changes: repo.listChanges(s), stale: stale(s) }) };
  }));
  on('POST /workspaces/:wid/objects/:id/overrides/remove', wrapJoin((req, res) => {
    const s = scopeOf(req);
    repo.removeOverride(s, req.params.id, String(body(req).targetId ?? ''), metaOf(body(req)));
    return { own: {}, state: () => ({ relationships: repo.listRelationships(s), changes: repo.listChanges(s), stale: stale(s) }) };
  }));
  on('POST /workspaces/:wid/objects/:id/review-accept', wrapJoin((req, res) => {
    const s = scopeOf(req);
    // «هنوز درست است» is said about the text she read
    const read = body(req).expectedUpdatedAt;
    if (typeof read === 'string') { const cur = repo.getObjectAny(s, req.params.id); if (cur && cur.updatedAt !== read) throw new RepoError('conflict', CHANGED_ELSEWHERE); }
    const change = repo.acceptReview(s, req.params.id, metaOf(body(req)));
    return { own: { change, object: repo.getObject(s, req.params.id) }, state: () => ({ changes: repo.listChanges(s), stale: stale(s) }) };
  }));
}
