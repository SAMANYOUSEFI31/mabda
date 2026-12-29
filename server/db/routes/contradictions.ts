/**
 * Semantic contradictions and the Context Coach (shares the daily judgement cap).
 * Registered on the shared router by routes.ts in the original order (Express matches in order).
 */
import type { RouteContext } from './context.ts';
import type { ImpactInfo } from '../../../src/types/state.ts';
import type { Scope } from '../repo.ts';
import { AiError } from '../../ai/errors.ts';
import { RepoError, newId } from '../repo.ts';
import { keepOne, undoKeep } from '../removal.ts';
import { ancestorIds, resolveNodeId } from '../../../src/core/nodeTree.ts';
import { reachOf } from '../../../src/core/effectiveContext.ts';
import { LIMITS } from '../../../src/core/limits.ts';
import { ledgerEntryFromUsage } from '../../../src/core/ledger.ts';
import { pairsToJudge } from '../../../src/core/contradictionCandidates.ts';
import { userOf as aiUserOf } from '../../ai/routes.ts';

export function registerContradictionsRoutes(ctx: RouteContext): void {
  const { repo, ai, on, scopeOf, body, metaOf, wrap, wrapJoin, wrapAsync, userOf, stale, today } = ctx;
  on('POST /workspaces/:wid/contradictions/judge', wrapAsync(async (req, res, store) => {
    const s = scopeOf(req);
    const objects = repo.engineObjects(s);
    // optional scope: only pairs that involve these objects (the client sends the ones changed in this session)
    const only = Array.isArray(body(req).objectIds) ? new Set((body(req).objectIds as unknown[]).map(String)) : null;
    const todo = pairsToJudge(objects, repo.listPairJudgments(s), undefined, repo.listRelationships(s), repo.listNodes(s)).filter((p) => !only || only.has(p.a.id) || only.has(p.b.id));
    const left = Math.max(0, LIMITS.decisionJudgmentsPerDay - repo.dailyUsage(s, today(), 'judge'));
    const limited = todo.length > left;
    if (limited) todo.length = left;
    const answer = () => ({ judged: todo.length, limited, state: () => ({ pairJudgments: repo.listPairJudgments(s), ledger: repo.listLedger(s) }) });
    if (todo.length) {
      const ctl = new AbortController();
      res.on('close', () => { if (!res.writableEnded) ctl.abort('client'); });
      const r = await ai.judgeContradictions(aiUserOf(req), todo.map((p) => ({ key: p.key, a: p.a, b: p.b })), ctl.signal);
      return void res.json(store(() => {
        for (const p of todo) { const j = r.results[p.key]; if (j) repo.savePairJudgment(s, p.a, p.b, j); }
        repo.addDailyUsage(s, today(), 'judge', todo.length);
        if (r.usage) repo.addLedger(s, ledgerEntryFromUsage({ workspaceId: s.workspaceId, action: 'تشخیص تناقض معنایی', mode: 'contradiction', usage: r.usage, id: newId('led') }));
        return answer();
      }));
    }
    res.json(answer());
  }));

  /** the user's decision on a pair: keep one (the other becomes Superseded) or keep both and move one to another node */
  on('POST /workspaces/:wid/contradictions/resolve', wrapJoin((req, res) => {
    const s = scopeOf(req);
    const b = body(req);
    const aId = String(b.aId ?? ''), bId = String(b.bId ?? '');
    // one side may be a working assumption of «فکر» (decisions §۵۸): it is seen by the engines as a flagged Fact, and resolved as a thought
    const engine = repo.engineObjects(s);
    const find = (id: string) => repo.getObject(s, id) ?? engine.find((x) => x.id === id && x.assumption);
    const a = find(aId), o = find(bId);
    if (!a || !o) throw new RepoError('not_found', 'یکی از دو مورد پیدا نشد.');
    let impact: ImpactInfo = { count: 0, items: [], assets: [] };
    let undoId: string | undefined;
    const assumed = [a, o].find((x) => x.assumption);
    const globalRule = [a, o].find((x) => x.type === 'Constraint' && reachOf(x) === 'global');
    let exception: { byId: string; targetId: string; added: boolean } | undefined;
    if (globalRule && b.action === 'separate') {
      const by = globalRule.id === a.id ? o : a;
      if (by.assumption) throw new RepoError('invalid', 'ابتدا فرض را به مبنا ببر.');
      if (by.status === 'Proposed' || globalRule.status === 'Proposed') throw new RepoError('invalid', 'برای تغییر کاربرد خط قرمز، ابتدا پیشنهادها را تأیید کن.');
      if (reachOf(by) === 'global') throw new RepoError('invalid', 'ابتدا کاربرد مورد دیگر را به همین بخش تغییر بده؛ دو مورد همه‌جا با جابه‌جایی جدا نمی‌شوند.');
      if (String(b.moveId ?? '') !== by.id) throw new RepoError('invalid', 'خط قرمز همه‌جا با جابه‌جایی جدا نمی‌شود؛ مشخص کن در کدام بخش اعمال نشود.');
      const nodeId = String(b.nodeId ?? '');
      const added = !repo.overridesOf(s, by.id).includes(globalRule.id);
      impact = repo.withImpact(s, () => repo.transaction(() => {
        repo.updateObject(s, by.id, { nodeId }, metaOf(b, { reason: 'تناقض: بخش کاربرد مشخص شد' }));
        repo.setOverride(s, by.id, globalRule.id, metaOf(b, { reason: 'هر دو درست‌اند؛ خط قرمز در این بخش اعمال نمی‌شود' }));
        repo.savePairJudgment(s, a, o, { conflict: false, reason: 'خط قرمز در این بخش اعمال نمی‌شود', resolution: 'excepted' });
      })).impact;
      exception = { byId: by.id, targetId: globalRule.id, added };
    } else if (assumed && b.action === 'keep') {
      // keep the truth → the assumption was wrong; keep the assumption → it was right: it becomes a fact, which replaces the other side
      const keepId = String(b.keepId ?? '');
      if (keepId !== aId && keepId !== bId) throw new RepoError('invalid', 'مورد نگه‌داشتنی مشخص نیست.');
      const other = keepId === aId ? o : a;
      const reason = 'تناقض: یکی نگه داشته شد';
      impact = repo.withImpact(s, () => {
        if (other.assumption) { repo.reviewAssumption(s, other.id, { verdict: 'wrong', note: reason }); return; }
        const r = repo.reviewAssumption(s, keepId, { verdict: 'right', note: reason });
        if (r.object) repo.supersedeBy(s, other.id, r.object.id, metaOf(b, { reason }));
      }).impact;
      repo.savePairJudgment(s, a, o, { conflict: true, reason: 'حل‌شده توسط کاربر', resolution: `kept:${keepId}` });
    } else if (assumed && b.action === 'separate') {
      const moveId = String(b.moveId ?? '');
      if (moveId !== aId && moveId !== bId) throw new RepoError('invalid', 'مورد جابه‌جاشونده مشخص نیست.');
      const nodeId = String(b.nodeId ?? '');
      if (moveId === assumed.id) {
        repo.requireNode(s, nodeId);
        impact = repo.withImpact(s, () => repo.moveThoughtToNode(s, moveId, nodeId)).impact;
      } else impact = repo.updateObject(s, moveId, { nodeId }, metaOf(b, { kind: 'contradiction_resolved', reason: 'تناقض: هر دو درست‌اند؛ بخش‌ها جدا شد' })).impact;
      repo.savePairJudgment(s, a, o, { conflict: false, reason: 'هر دو درست‌اند؛ بخش‌ها جدا شد', resolution: 'separated' });
    } else if (b.action === 'keep') {
      const keepId = String(b.keepId ?? '');
      if (keepId !== aId && keepId !== bId) throw new RepoError('invalid', 'مورد نگه‌داشتنی مشخص نیست.');
      // one tap, with «واگرد» (patterns.md §۴): the step is written down so the undo puts back exactly what it changed
      const r = keepOne(repo, s, a, o, keepId, metaOf(b, { reason: 'تناقض: یکی نگه داشته شد' }));
      impact = r.impact; undoId = r.undoId;
    } else if (b.action === 'unkeep') {
      impact = undoKeep(repo, s, String(b.undoId ?? ''));
    } else if (b.action === 'separate') {
      const moveId = String(b.moveId ?? '');
      if (moveId !== aId && moveId !== bId) throw new RepoError('invalid', 'مورد جابه‌جاشونده مشخص نیست.');
      const moved = repo.updateObject(s, moveId, { nodeId: String(b.nodeId ?? '') }, metaOf(b, { kind: 'contradiction_resolved', reason: 'تناقض: هر دو درست‌اند؛ بخش‌ها جدا شد' }));
      impact = moved.impact;
      repo.savePairJudgment(s, a, o, { conflict: false, reason: 'هر دو درست‌اند؛ بخش‌ها جدا شد', resolution: 'separated' });
    } else if (b.action === 'unseparate') {
      // «واگرد» of «بخش‌ها را جدا کن»: the moved claim goes back to its section and the pair is open again, with the verdict it had
      // before (a semantic one, sent back by the client) or none (a pair the rules found)
      const moveId = String(b.moveId ?? '');
      if (moveId !== aId && moveId !== bId) throw new RepoError('invalid', 'مورد جابه‌جاشونده مشخص نیست.');
      const back = String(b.nodeId ?? '');
      if (!repo.listNodes(s).some((n) => n.id === back)) throw new RepoError('invalid', 'بخش قبلی پیدا نشد.');
      impact = repo.withImpact(s, () => repo.transaction(() => {
        if (b.removeException === true && globalRule) repo.removeOverride(s, moveId, globalRule.id, metaOf(b, { reason: 'واگرد کاربرد خط قرمز در این بخش' }));
        if (moveId === assumed?.id) repo.moveThoughtToNode(s, moveId, back);
        else repo.updateObject(s, moveId, { nodeId: back }, metaOf(b, { reason: 'واگرد جدا کردن بخش‌ها' }));
      })).impact;
      const prev = b.previous as { conflict?: unknown; reason?: unknown } | undefined;
      const after = repo.engineObjects(s);
      const x = repo.getObject(s, aId) ?? after.find((z) => z.id === aId)!, y = repo.getObject(s, bId) ?? after.find((z) => z.id === bId)!;
      if (prev && typeof prev.reason === 'string') repo.savePairJudgment(s, x, y, { conflict: prev.conflict !== false, reason: prev.reason });
      else repo.deletePairJudgment(s, aId, bId);
    } else throw new RepoError('invalid', 'اقدام نامعتبر است.');
    return { own: { impact, ...(undoId ? { undoId } : {}), ...(exception ? { exception } : {}) }, state: () => ({ objects: repo.listObjects(s), thoughts: repo.listThoughts(s, { includeResolved: true }), relationships: repo.listRelationships(s), changes: repo.listChanges(s), pairJudgments: repo.listPairJudgments(s), stale: stale(s) }) };
  }));

  const coachQuota = (s: Scope) => {
    const limit = LIMITS.coachPerDay;
    const used = repo.dailyUsage(s, today(), 'coach');
    return { used, limit, remaining: Math.max(0, limit - used) };
  };
  on('GET /workspaces/:wid/coach/quota', wrap((req, res) => { res.json(coachQuota(scopeOf(req))); }));
  on('POST /workspaces/:wid/coach', wrapAsync(async (req, res, store) => {
    const s = scopeOf(req);
    const b = body(req);
    const text = String(b.text ?? '').trim();
    if (!text) throw new RepoError('invalid', 'متنی برای Coach نوشته نشده است.');
    if (coachQuota(s).remaining <= 0) throw new AiError('quota', { message: 'سقف روزانهٔ مربی دانش پر شده است؛ فردا دوباره امتحان کن.', retryable: false });
    const nodes = repo.listNodes(s);
    const nodeId = resolveNodeId(nodes, typeof b.nodeId === 'string' ? b.nodeId : undefined);
    const node = nodes.find((n) => n.id === nodeId);
    const chain = new Set(ancestorIds(nodes, nodeId));
    const existing = repo.listObjects(s).filter((o) => o.status === 'Confirmed' && chain.has(o.nodeId)).slice(0, 12).map((o) => `${o.title}: ${o.content}`);
    const ctl = new AbortController();
    res.on('close', () => { if (!res.writableEnded) ctl.abort('client'); });
    const r = await ai.coach(aiUserOf(req), {
      scope: b.scope === 'onboarding' ? 'onboarding' : 'node', text, nodeId, nodeLabel: node?.label, nodeDescription: node?.description,
      nodes: nodes.map((n) => ({ id: n.id, label: n.label })), existing,
      history: Array.isArray(b.history) ? (b.history as Array<{ role: 'user' | 'coach'; content: string }>).slice(-6) : undefined,
    }, ctl.signal);
    res.json(store(() => {
      repo.addDailyUsage(s, today(), 'coach'); // counted only after a successful answer
      repo.addLedger(s, ledgerEntryFromUsage({ workspaceId: s.workspaceId, action: 'Context Coach', mode: 'coach', usage: r.usage, id: newId('led') }));
      const { usage: _u, ...result } = r;
      return { result, quota: coachQuota(s), state: () => ({ ledger: repo.listLedger(s) }) };
    }));
  }));
}
