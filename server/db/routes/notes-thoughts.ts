/**
 * Notes (never injected into the model) and Thoughts: revise, derive, resolve, promote, split; outcomes. Kept in the original registration order.
 * Registered on the shared router by routes.ts in the original order (Express matches in order).
 */
import type { RouteContext } from './context.ts';
import { CHANGED_ELSEWHERE, RepoError } from '../repo.ts';
import { headingSections } from '../../../src/core/thinkingMarkers.ts';

export function registerNotesThoughtsRoutes(ctx: RouteContext): void {
  const { repo, on, scopeOf, body, metaOf, wrap, wrapJoin } = ctx;
  /** the note row a thought is kept in, as it is after the change (its section may have followed the thought) */
  const recordOf = (s: ReturnType<typeof scopeOf>, t: { sourceNoteId?: string }) => { const note = t.sourceNoteId ? repo.getNote(s, t.sourceNoteId) : undefined; return note ? { note } : {}; };
  on('POST /workspaces/:wid/notes', wrapJoin((req, res) => {
    const s = scopeOf(req);
    const note = repo.createNote(s, String(body(req).nodeId ?? ''), String(body(req).content ?? ''), { asNote: body(req).as === 'note' });
    return { own: { note }, state: () => ({ thoughts: repo.listThoughts(s, { includeResolved: true }) }) };
  }));
  on('POST /workspaces/:wid/notes/:id/move-node', wrapJoin((req, res) => {
    const s = scopeOf(req);
    const note = repo.moveNoteToNode(s, req.params.id, String(body(req).nodeId ?? ''));
    return { own: { note }, state: () => ({ thoughts: repo.listThoughts(s, { includeResolved: true }) }) };
  }));
  on('POST /workspaces/:wid/thoughts/:id/revise', wrap((req, res) => {
    const b = body(req); const s = scopeOf(req);
    // the text she rewrote must be the one she saw: a thought changed in another tab since → 409, never overwritten in silence
    if (typeof b.expectedUpdatedAt === 'string') { const cur = repo.getThought(s, req.params.id); if (cur && cur.updatedAt !== b.expectedUpdatedAt) throw new RepoError('conflict', CHANGED_ELSEWHERE); }
    const opts = { ...(typeof b.nodeId === 'string' ? { nodeId: b.nodeId } : {}), ...(Array.isArray(b.facets) ? { facets: b.facets } : {}) };
    const r = repo.reviseThought(s, req.params.id, String(b.text ?? ''), opts);
    res.json({ ...r, ...recordOf(s, r.thought) });
  }));
  on('POST /workspaces/:wid/thoughts/:id/reclassify', wrap((req, res) => {
    const b = body(req);
    // null: a thought with no kind (decisions §۸۴)
    if (b.kind !== null && !['idea', 'question', 'assumption', 'open_decision'].includes(String(b.kind))) throw new RepoError('invalid', 'نوع فکر معتبر نیست.');
    res.json({ thought: repo.reclassifyThought(scopeOf(req), req.params.id, b.kind as import('../../../src/types/index.ts').ThoughtKind | null) });
  }));
  on('POST /workspaces/:wid/thoughts/derive', wrap((req, res) => {
    const b = body(req);
    const parentIds = Array.isArray(b.parentIds) ? b.parentIds.filter((id): id is string => typeof id === 'string') : [];
    // null: a thought with no kind (decisions §۸۴)
    if (b.kind !== null && !['idea', 'question', 'assumption', 'open_decision'].includes(String(b.kind))) throw new RepoError('invalid', 'نوع فکر معتبر نیست.');
    res.json(repo.deriveThought(scopeOf(req), { parentIds, nodeId: String(b.nodeId ?? ''), kind: b.kind as import('../../../src/types/index.ts').ThoughtKind | null, text: String(b.text ?? '') }));
  }));
  on('POST /workspaces/:wid/thoughts/:id/resolve', wrap((req, res) => {
    const b = body(req);
    res.json({ thought: repo.resolveThought(scopeOf(req), req.params.id, { ...(typeof b.objectId === 'string' ? { objectId: b.objectId } : {}), ...(typeof b.nodeId === 'string' ? { nodeId: b.nodeId } : {}) }) });
  }));
  /** «کنار گذاشتن» an open thought (closed, kept in history) and its «واگرد» */
  on('POST /workspaces/:wid/thoughts/:id/set-aside', wrapJoin((req) => {
    const s = scopeOf(req);
    return { own: { thought: repo.setAsideThought(s, req.params.id) }, state: () => ({ relationships: repo.listRelationships(s), thoughts: repo.listThoughts(s, { includeResolved: true }) }) };
  }));
  /** a thought that was only text to keep: a note with its words, and the thought closed (decisions §۱۱۰) */
  on('POST /workspaces/:wid/thoughts/:id/keep-as-note', wrap((req, res) => {
    const s = scopeOf(req);
    res.json({ ...repo.keepThoughtAsNote(s, req.params.id), state: () => ({ thoughts: repo.listThoughts(s, { includeResolved: true }) }) });
  }));
  /** the other way: a note that is one thought, whole, and its «واگرد» (decisions §۱۱۰) */
  on('POST /workspaces/:wid/notes/:id/to-thought', wrap((req, res) => {
    const s = scopeOf(req);
    const was = repo.getNote(s, req.params.id);
    if (!was) throw new RepoError('not_found', 'یادداشت پیدا نشد.');
    res.json({ ...repo.noteToThought(s, req.params.id), was, state: () => ({ thoughts: repo.listThoughts(s, { includeResolved: true }) }) });
  }));
  on('POST /workspaces/:wid/notes/:id/to-thought/undo', wrap((req, res) => {
    const s = scopeOf(req); const b = body(req);
    const was = { ...(b.note as import('../../../src/types/index.ts').Note), id: req.params.id };
    if (typeof was.content !== 'string' || typeof was.updatedAt !== 'string') throw new RepoError('invalid', 'یادداشت پیدا نشد.');
    res.json({ note: repo.undoNoteToThought(s, was, String(b.thoughtId ?? ''), b.convertedAt), state: () => ({ thoughts: repo.listThoughts(s, { includeResolved: true }) }) });
  }));
  on('POST /workspaces/:wid/thoughts/:id/reopen', wrapJoin((req) => {
    const s = scopeOf(req);
    return { own: { thought: repo.reopenThought(s, req.params.id) }, state: () => ({ relationships: repo.listRelationships(s), thoughts: repo.listThoughts(s, { includeResolved: true }) }) };
  }));
  /** what an open decision rests on: the same relation as an item's (§۱۱۴), with the same guard against a list made from an older copy */
  on('PUT /workspaces/:wid/thoughts/:id/dependencies', wrap((req, res) => {
    const s = scopeOf(req); const b = body(req);
    if (!repo.getThought(s, req.params.id)) throw new RepoError('not_found', 'فکر پیدا نشد.');
    const list = Array.isArray(b.dependsOn) ? (b.dependsOn as unknown[]).filter((x): x is string => typeof x === 'string') : null;
    if (!list) throw new RepoError('invalid', 'فهرست وابستگی‌ها لازم است.');
    if (Array.isArray(b.expectedDependsOn) && [...b.expectedDependsOn].map(String).sort().join('|') !== repo.dependenciesOf(s, req.params.id).sort().join('|')) throw new RepoError('conflict', CHANGED_ELSEWHERE);
    const { relationships } = repo.setDependencies(s, req.params.id, list);
    res.json({ state: () => ({ relationships }) });
  }));
  /** an open decision with no line of its own gets one (a note in its section), so its options have somewhere to live */
  on('POST /workspaces/:wid/thoughts/:id/decision-note', wrap((req, res) => {
    const s = scopeOf(req);
    const r = repo.anchorDecisionNote(s, req.params.id);
    res.json({ ...r, state: () => ({ notes: repo.listNotes(s), thoughts: repo.listThoughts(s, { includeResolved: true }) }) });
  }));
  /** an assumption: «رویش کار می‌کنم» on / off and its review date (docs/decisions §۵۸) */
  on('POST /workspaces/:wid/thoughts/:id/working', wrap((req, res) => {
    const s = scopeOf(req); const b = body(req);
    const reviewBy = b.reviewBy === null || b.reviewBy === '' ? null : typeof b.reviewBy === 'string' ? b.reviewBy : undefined;
    const thought = repo.setAssumptionWork(s, req.params.id, { ...(typeof b.working === 'boolean' ? { working: b.working } : {}), ...(reviewBy !== undefined ? { reviewBy } : {}) });
    res.json({ thought, state: () => ({ thoughts: repo.listThoughts(s, { includeResolved: true }), stale: repo.computeStale(s) }) });
  }));
  /** «نشست»: the sources and the draft of the work on one thought (docs/decisions §۱۸۰) */
  on('PUT /workspaces/:wid/thoughts/:id/session', wrap((req, res) => {
    const s = scopeOf(req); const b = body(req);
    const thought = repo.saveThoughtSession(s, req.params.id, b.session, typeof b.seen === 'string' ? b.seen : null);
    res.json({ thought, state: () => ({ thoughts: repo.listThoughts(s, { includeResolved: true }) }) });
  }));
  /** the review of an assumption: «درست بود» (a fact in «مبنا»), «غلط بود» (closed, in history); of any thought, «هنوز زود است» (a new date) */
  on('POST /workspaces/:wid/thoughts/:id/review', wrap((req, res) => {
    const s = scopeOf(req); const b = body(req);
    if (!['right', 'wrong', 'later'].includes(String(b.verdict))) throw new RepoError('invalid', 'نتیجهٔ بازبینی معتبر نیست.');
    const r = repo.reviewAssumption(s, req.params.id, { verdict: b.verdict as 'right' | 'wrong' | 'later', ...(typeof b.note === 'string' ? { note: b.note } : {}), ...(typeof b.nodeId === 'string' ? { nodeId: b.nodeId } : {}), ...(typeof b.reviewBy === 'string' ? { reviewBy: b.reviewBy } : {}) });
    res.json({ ...r, state: () => ({ objects: repo.listObjects(s), relationships: repo.listRelationships(s), thoughts: repo.listThoughts(s, { includeResolved: true }), changes: repo.listChanges(s), stale: repo.computeStale(s) }) });
  }));
  on('GET /workspaces/:wid/thoughts/:id/history', wrap((req, res) => {
    res.json(repo.getThoughtHistory(scopeOf(req), req.params.id));
  }));
  on('POST /workspaces/:wid/thoughts/:id/about', wrap((req, res) => {
    const b = body(req);
    const targets = Array.isArray(b.targets) ? b.targets : [];
    res.json({ thought: repo.setThoughtAbout(scopeOf(req), req.params.id, targets) });
  }));
  on('POST /workspaces/:wid/thoughts/:id/split', wrap((req, res) => {
    const b = body(req);
    const children = Array.isArray(b.children) ? b.children : [];
    res.json(repo.splitThought(scopeOf(req), req.params.id, children));
  }));
  on('POST /workspaces/:wid/thoughts/:id/promote', wrapJoin((req, res) => {
    const s = scopeOf(req);
    const b = body(req);
    const object = repo.toBasis(s, { thoughtId: req.params.id }, b.type, { form: b.form, meta: metaOf(b) });
    repo.tieNew(s, object.id, b, metaOf(b));
    return { own: { object }, state: () => ({ objects: repo.listObjects(s), relationships: repo.listRelationships(s), thoughts: repo.listThoughts(s, { includeResolved: true }) }) };
  }));
  on('PATCH /workspaces/:wid/notes/:id', wrap((req, res) => {
    const s = scopeOf(req);
    const expected = body(req).expectedUpdatedAt;
    if (typeof expected === 'string') { const cur = repo.getNote(s, req.params.id); if (cur && cur.updatedAt !== expected) throw new RepoError('conflict', CHANGED_ELSEWHERE); }
    const note = repo.updateNote(s, req.params.id, String(body(req).content ?? ''));
    res.json({ note, state: () => ({ thoughts: repo.listThoughts(s, { includeResolved: true }) }) });
  }));
  // a deleted note is handed back (with its place) so «برگرداندن» can put it exactly where it was
  // `?thoughts=remove`: the note's OPEN thoughts go with it; by default they stay and say «یادداشت حذف شد»
  on('DELETE /workspaces/:wid/notes/:id', wrapJoin((req) => {
    const s = scopeOf(req);
    const note = repo.getNote(s, req.params.id);
    const earlier = note && repo.earlierTextOf(s, note.id);
    const versions = note ? repo.listTextVersions(s, 'note', note.id).filter((v) => v.id !== 'rescued') : [];
    const position = note ? repo.notePosition(s, note.id) : undefined;
    const removeThoughts = req.query.thoughts === 'remove';
    // a question read from a «؟» has no marker in the text, so the note has to say which of its lines were thoughts for «واگرد»
    const questions = removeThoughts ? repo.listThoughts(s).filter((t) => t.sourceNoteId === req.params.id && t.inferred && t.sourceLineKey).map((t) => t.sourceLineKey!) : [];
    const r = repo.deleteNote(s, req.params.id, { removeThoughts });
    return { own: { ok: true, note: note && { ...note, ...(earlier ? { earlier } : {}), ...(versions.length ? { versions } : {}), ...(questions.length ? { questions } : {}) }, position, ...r }, state: () => ({ thoughts: repo.listThoughts(s, { includeResolved: true }) }) };
  }));
  on('POST /workspaces/:wid/notes/restore', wrap((req, res) => { const s = scopeOf(req); const b = body(req); res.json({ note: repo.restoreNote(s, b.note as never, b.position as never), state: () => ({ thoughts: repo.listThoughts(s, { includeResolved: true }) }) }); }));

  /** «ببر بالاتر»-style split: every ## section of a note becomes a child node (the note stays) */
  on('POST /workspaces/:wid/notes/:id/split', wrap((req, res) => {
    const s = scopeOf(req);
    const note = repo.getNote(s, req.params.id);
    if (!note) throw new RepoError('not_found', 'یادداشت پیدا نشد.');
    const nodes = repo.nodesFromNote(s, note.id, headingSections(note.content), metaOf(body(req)));
    res.json({ created: nodes, state: () => ({ nodes: repo.listNodes(s), notes: repo.listNotes(s), thoughts: repo.listThoughts(s, { includeResolved: true }) }) });
  }));
  on('POST /workspaces/:wid/objects/:id/outcome', wrap((req, res) => {
    const s = scopeOf(req);
    const b = body(req);
    const text = typeof b.text === 'string' ? b.text : '';
    const change = repo.noteOutcome(s, req.params.id, text, metaOf(b), b.verdict as never);
    // her words kept as an observation too, when she asked (the checkbox under the answer)
    const object = b.asObservation === true && text.trim() ? repo.outcomeObservation(s, req.params.id, text, metaOf(b)) : undefined;
    res.json({ change, ...(object ? { object } : {}), state: () => ({ changes: repo.listChanges(s), ...(object ? { relationships: repo.listRelationships(s) } : {}) }) });
  }));
}
