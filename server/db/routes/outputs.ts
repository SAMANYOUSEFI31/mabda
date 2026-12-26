/**
 * Assets (deliverables), the ledger, saved chats and specs.
 * Registered on the shared router by routes.ts in the original order (Express matches in order).
 */
import type { ChatSession, GeneratedDeliverable, LedgerEntry, WorkstreamSpec } from '../../../src/types/index.ts';
import type { RouteContext } from './context.ts';
import { CHANGED_ELSEWHERE, RepoError } from '../repo.ts';
import { withEarlierText } from '../../../src/core/outputText.ts';
import { validateSpec } from '../../../src/core/specGraph.ts';

export function registerOutputsRoutes(ctx: RouteContext): void {
  const { repo, router, scopeOf, body, wrap, userOf, stale } = ctx;
  router.put('/workspaces/:wid/deliverables/:id', wrap((req, res) => {
    const s = scopeOf(req);
    const d = body(req) as GeneratedDeliverable;
    if (d.id !== req.params.id) throw new RepoError('invalid', 'شناسهٔ دارایی نامطابق است.');
    if (!Array.isArray(d.usedContext)) throw new RepoError('invalid', 'usedContext (شناسه و نسخهٔ Contextهای استفاده‌شده) لازم است.');
    // an output is saved whole: a copy older than the stored one (renamed in a tab that missed a rebuild) would bring the old text back
    // → 409. The copy says which version it saw (`expectedUpdatedAt`: its updatedAt, or its createdAt before it was ever saved again)
    const { expectedUpdatedAt, ...rest } = d as GeneratedDeliverable & { expectedUpdatedAt?: unknown };
    const cur = repo.getDeliverable(s, d.id);
    if (cur && typeof expectedUpdatedAt === 'string' && (cur.updatedAt ?? cur.createdAt) !== expectedUpdatedAt) throw new RepoError('conflict', CHANGED_ELSEWHERE);
    res.json({ deliverable: repo.saveDeliverable(s, { ...withEarlierText(rest, cur), updatedAt: new Date().toISOString() }), stale: stale(s) });
  }));
  router.post('/workspaces/:wid/ledger', wrap((req, res) => { res.json({ entry: repo.addLedger(scopeOf(req), body(req) as LedgerEntry) }); }));
  router.put('/workspaces/:wid/sessions/:id', wrap((req, res) => { res.json({ session: repo.saveSession(scopeOf(req), body(req) as ChatSession) }); }));
  router.delete('/workspaces/:wid/sessions/:id', wrap((req, res) => { repo.deleteSession(scopeOf(req), req.params.id); res.json({ ok: true }); }));
  router.put('/workspaces/:wid/specs/:id', wrap((req, res) => {
    const s = scopeOf(req);
    const spec = body(req) as WorkstreamSpec;
    if (spec.id !== req.params.id) throw new RepoError('invalid', 'شناسهٔ spec نامطابق است.');
    const issues = validateSpec(spec);
    if (issues.length) throw new RepoError('invalid', issues.map((i) => i.message).join(' '));
    res.json({ spec: repo.saveSpec(s, spec) });
  }));
}
