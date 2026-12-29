/**
 * Decision layer: Gap ambiguity judgments (cached per object version).
 * Registered on the shared router by routes.ts in the original order (Express matches in order).
 */
import type { RouteContext } from './context.ts';
import { LIMITS } from '../../../src/core/limits.ts';
import { ledgerEntryFromUsage } from '../../../src/core/ledger.ts';
import { newId } from '../repo.ts';
import { userOf as aiUserOf } from '../../ai/routes.ts';

export function registerJudgmentsRoutes(ctx: RouteContext): void {
  const { repo, ai, router, scopeOf, body, wrapAsync, userOf, today } = ctx;
  router.post('/workspaces/:wid/gap/judge', wrapAsync(async (req, res, store) => {
    const s = scopeOf(req);
    const ids = Array.isArray(body(req).objectIds) ? (body(req).objectIds as unknown[]).map(String) : [];
    const have = repo.listJudgments(s);
    const todo = ids.map((id) => repo.getObject(s, id)).filter((o): o is NonNullable<typeof o> => !!o && have[o.id]?.version !== o.version);
    // Platform-paid judgements are always capped per day (fair use, src/core/limits.ts).
    const left = Math.max(0, LIMITS.decisionJudgmentsPerDay - repo.dailyUsage(s, today(), 'judge'));
    const limited = todo.length > left;
    if (limited) todo.length = left;
    const answer = () => ({ limited, state: () => ({ judgments: repo.listJudgments(s), ledger: repo.listLedger(s) }) });
    if (todo.length) {
      const ctl = new AbortController();
      res.on('close', () => { if (!res.writableEnded) ctl.abort('client'); });
      const r = await ai.judgeAmbiguity(aiUserOf(req), todo.map((o) => ({ id: o.id, title: o.title, content: o.content })), ctl.signal);
      return void res.json(store(() => {
        for (const o of todo) { const j = r.judgments[o.id]; if (j) repo.saveJudgment(s, o.id, o.version, j); }
        repo.addDailyUsage(s, today(), 'judge', todo.length);
        // the decision-layer call is free for the user (PRD P3) but its real tokens/cost are in the ledger
        if (r.usage) repo.addLedger(s, ledgerEntryFromUsage({ workspaceId: s.workspaceId, action: 'تشخیص ابهام Context (Gap)', mode: 'gap_judge', usage: r.usage, id: newId('led') }));
        return answer();
      }));
    }
    res.json(answer());
  }));
}
