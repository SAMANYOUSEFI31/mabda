/**
 * Assets (deliverables), the ledger, saved chats and specs.
 * Registered on the shared router by routes.ts in the original order (Express matches in order).
 */
import type { ChatSession, GeneratedDeliverable, LedgerEntry, WorkstreamSpec } from '../../../src/types/index.ts';
import type { RouteContext } from './context.ts';
import { CHANGED_ELSEWHERE, RepoError } from '../repo.ts';
import { datedHere, forStoring } from '../../../src/core/outputText.ts';
import { validateSpec } from '../../../src/core/specGraph.ts';

export function registerOutputsRoutes(ctx: RouteContext): void {
  const { repo, on, scopeOf, body, wrap, stale } = ctx;
  on('GET /workspaces/:wid/deliverables/:id/basis-versions', wrap((req, res) => {
    const s = scopeOf(req);
    const d = repo.getDeliverable(s, req.params.id);
    if (!d) throw new RepoError('not_found', 'خروجی پیدا نشد.');
    res.json({ versions: repo.outputBasisVersions(s, d) });
  }));
  on('PUT /workspaces/:wid/deliverables/:id', wrap((req, res) => {
    const s = scopeOf(req);
    const d = body(req) as GeneratedDeliverable;
    if (d.id !== req.params.id) throw new RepoError('invalid', 'شناسهٔ دارایی نامطابق است.');
    if (!Array.isArray(d.usedContext)) throw new RepoError('invalid', 'usedContext (شناسه و نسخهٔ Contextهای استفاده‌شده) لازم است.');
    // an output is saved whole: a copy older than the stored one (renamed in a tab that missed a rebuild) would bring the old text back
    // → 409. The copy says which version it saw (`expectedUpdatedAt`: its updatedAt, or its createdAt before it was ever saved again)
    const { expectedUpdatedAt, versions, ...rest } = d as GeneratedDeliverable & { expectedUpdatedAt?: unknown; versions?: unknown };
    const cur = repo.getDeliverable(s, d.id);
    if (cur && typeof expectedUpdatedAt === 'string' && (cur.updatedAt ?? cur.createdAt) !== expectedUpdatedAt) throw new RepoError('conflict', CHANGED_ELSEWHERE);
    // «واگرد» of a delete: the output comes back with its versions (`versions`), in one step
    const now = new Date().toISOString(), back = !cur && !!versions;
    const saved = repo.transaction(() => {
      const kept = cur && cur.content !== rest.content ? repo.listTextVersions(s, 'output', d.id) : [];
      const r = repo.saveDeliverable(s, { ...forStoring(back ? rest : datedHere(rest, cur, kept, now), cur, kept), updatedAt: now });
      if (back) { repo.putTextVersionsBack(s, 'output', d.id, versions); return repo.getDeliverable(s, d.id)!; }
      return r;
    });
    res.json({ deliverable: saved, state: () => ({ stale: stale(s) }) });
  }));
  // «نسخه‌های قبلی» of a note or an output (§۱۱۷): read when she opens them, never with the space
  on('GET /workspaces/:wid/versions/:kind/:id', wrap((req, res) => { res.json({ versions: repo.listTextVersions(scopeOf(req), req.params.kind, req.params.id) }); }));
  on('DELETE /workspaces/:wid/versions/:kind/:id', wrap((req, res) => { res.json({ versions: repo.clearTextVersions(scopeOf(req), req.params.kind, req.params.id) }); }));
  on('POST /workspaces/:wid/versions/:kind/:id', wrap((req, res) => { const s = scopeOf(req); repo.putTextVersionsBack(s, req.params.kind, req.params.id, body(req).versions); res.json({ versions: repo.listTextVersions(s, req.params.kind, req.params.id) }); }));
  on('POST /workspaces/:wid/ledger', wrap((req, res) => { res.json({ entry: repo.addLedger(scopeOf(req), body(req) as LedgerEntry) }); }));
  on('PUT /workspaces/:wid/sessions/:id', wrap((req, res) => { res.json({ session: repo.saveSession(scopeOf(req), body(req) as ChatSession) }); }));
  on('DELETE /workspaces/:wid/sessions/:id', wrap((req, res) => { repo.deleteSession(scopeOf(req), req.params.id); res.json({ ok: true }); }));
  on('PUT /workspaces/:wid/specs/:id', wrap((req, res) => {
    const s = scopeOf(req);
    const spec = body(req) as WorkstreamSpec;
    if (spec.id !== req.params.id) throw new RepoError('invalid', 'شناسهٔ spec نامطابق است.');
    const issues = validateSpec(spec);
    if (issues.length) throw new RepoError('invalid', issues.map((i) => i.message).join(' '));
    res.json({ spec: repo.saveSpec(s, spec) });
  }));
}
