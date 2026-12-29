/**
 * The showcase workspace (one click builds it, the same click resets it), the workspace list and the whole-workspace state.
 * Registered on the shared router by routes.ts in the original order (Express matches in order).
 */
import { nextSeq } from '../changeSet.ts';
import type { RouteContext } from './context.ts';
import type { Workspace } from '../../../src/types/index.ts';
import { applyDemo } from '../demo.ts';
import { applyLifeSample } from '../lifeSample/index.ts';
import { RepoError } from '../repo.ts';
import { isDevelopment } from '../../runMode.ts';

export function registerDemoRoutes(ctx: RouteContext): void {
  const { repo, clock, router, scopeOf, body, wrap, wrapAsync, userOf } = ctx;
  router.post('/demo/reset', wrap((req, res) => {
    // the sample is the owner's tool now that a new space starts from a template (decisions §۶۵ب): a tester cannot build one
    if (req.mabdaUser?.role === 'tester') throw new RepoError('forbidden', 'فضای نمونه فقط برای صاحب محصول است.');
    const demo = applyDemo(repo, userOf(req), clock());
    res.json({ workspaces: repo.listWorkspaces(userOf(req)), workspaceId: demo.id });
  }));

  // the long-use sample «زندگی من»: eight weeks of one person's use, told through these same routes (docs/current/operations/life-sample.md); replaces that space
  router.post('/demo/life/reset', wrapAsync(async (req, res) => {
    // a bulk rebuild: the owner (or the one local person) only, and only when the host has switched it on
    const role = req.mabdaUser?.role;
    if (role !== 'owner' && role !== 'local') throw new RepoError('forbidden', 'ساختن نمونهٔ کامل فقط برای صاحب محصول است.');
    if (!isDevelopment() && !/^(1|on|true|yes)$/i.test(process.env.MABDA_ALLOW_SAMPLES ?? '')) throw new RepoError('forbidden', 'ساختن نمونهٔ کامل روی این سرور خاموش است (MABDA_ALLOW_SAMPLES).');
    const ws = await applyLifeSample(repo, userOf(req), clock());
    res.json({ workspaces: repo.listWorkspaces(userOf(req)), workspaceId: ws.id });
  }));

  router.get('/workspaces', wrap((req, res) => { res.json({ workspaces: repo.listWorkspaces(userOf(req)) }); }));
  router.put('/workspaces/:wid', wrap((req, res) => {
    const ws = body(req) as Workspace;
    if (ws.id !== req.params.wid) throw new RepoError('invalid', 'شناسهٔ فضا نامطابق است.');
    // a rename travels through this save: a name is one trimmed line, never empty
    if (typeof ws.name !== 'string' || !ws.name.trim() || ws.name.trim().length > 100) throw new RepoError('invalid', 'نام فضا را بنویس.');
    ws.name = ws.name.trim();
    res.json(repo.saveWorkspace(userOf(req), ws));
  }));

  router.get('/workspaces/:wid/state', wrap((req, res) => { res.json({ ...repo.state(scopeOf(req)), seq: nextSeq() }); }));
}
