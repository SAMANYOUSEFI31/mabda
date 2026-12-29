/** Shared context of the route files (server/db/routes/*): see docs/current/engineering/architecture.md → «نقشهٔ پوشه‌ها». */
import { currentDate } from '../clock.ts';
import { tehranDay } from '../../../src/core/tehranDate.ts';
import type { ContextSource } from '../../ai/routes.ts';
import type { AiService } from '../../ai/service.ts';
import { FileService } from '../../files/service.ts';
import { Repo, RepoError } from '../repo.ts';
import type { ChangeMeta, Scope } from '../repo.ts';
import express from 'express';
import type { Request, RequestHandler, Router } from 'express';

import { LOCAL_USER, userIdOf } from '../../auth/http.ts';
import { onceOnly } from '../onceOnly.ts';
import { writeBoundary, type ActHandler } from '../writeBoundary.ts';
import { misfitOf, type ActName } from '../../../src/core/contract.ts';
import { downgradeKinds, knowsKinds } from '../kindsCompat.ts';
/** the one user of the local mode (server/auth/http.ts); in the invite mode every request carries its own signed-in user */
export { LOCAL_USER };
/** the words that must be typed to delete every piece of data (nothing is half-confirmed) */
export const ACCOUNT_WIPE_WORDS = 'حذف همهٔ داده‌ها';

export interface DataRouterDeps { repo: Repo; ai: AiService; files?: FileService; /** builds the AI context from the database for one person (thread: only the node + its parents) */ sourceFor?: (userId: string) => ContextSource; admin?: boolean; clock?: () => Date; /** an unexpected fault in a route (reported to the owner, server/diagnostics.ts) */ onServerError?: (req: Request, err: unknown) => void }

/**
 * The door: what was sent must have the shape its row says (src/core/contract.ts), before any of it is read. A field its row
 * does not name is let through unread, so a page of another build is not turned away for saying more.
 */
const NOT_THIS_SHAPE = 'ذخیره نشد: این درخواست درست به سرور نرسید و گزارشش ثبت شد. اگر چیزی نوشته‌ای، اول کپی‌اش کن؛ بعد صفحه را تازه کن و دوباره امتحان کن.';
/** a refusal of the door. The page's own build is what is wrong, not the person, so it is reported: the act and the field, never what stood in it */
export class Misfit extends RepoError {
  constructor(public readonly route: string, public readonly field: string, act?: number) { super('invalid', NOT_THIS_SHAPE, act); }
  /** in the form of server/faultForms.ts; a field's name comes from the contract, so no word of hers can be in it */
  get report() { return { name: 'Misfit', message: `${this.route.split(' ')[0]} request of another shape: ${this.field.replace(/\[\d+\]/g, '').replace(/\./g, '_') || 'body'}` }; }
}
export function door(name: string, sent: unknown): void {
  const field = misfitOf(name, sent ?? {});
  if (field !== undefined) throw new Misfit(name, field);
}

/** Everything the route files share: the dependencies, the request helpers and the helpers that more than one route file uses. Built once per router. */
export function makeRouteContext(deps: DataRouterDeps) {
  const { repo, ai } = deps;
  const clock = deps.clock ?? currentDate;
  const files = deps.files ?? new FileService(repo, (aiUser, req) => ai.extract(aiUser, req));
  const router = express.Router();
  const { wrap, wrapAsync, wrapJoin } = writeBoundary(repo, userIdOf);
  // the same act sent again after a lost answer gets the answer it had (before the line below: what is kept is what was sent)
  router.use(onceOnly(userIdOf));
  // a client that does not say it knows «اصل» and «مشاهده» (an older build still open) reads them as «تصمیم» and «واقعیت»
  // (server/db/kindsCompat.ts); a backup always carries the real kind, since a server reads it, not a screen
  router.use((req, res, next) => {
    if (knowsKinds(req) || /\/backup(\/|$)/.test(req.path)) return next();
    res.locals.olderKinds = true;
    const json = res.json.bind(res);
    res.json = (b?: unknown) => json(downgradeKinds(b));
    next();
  });
  /** a route under its name in the contract: the only way one is added, so each has its row, and what it sends and answers is that row's */
  const on = <K extends ActName>(name: K, ...handlers: [...RequestHandler[], ActHandler<K>]): void => {
    const [method, path] = name.split(' ') as ['GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', string];
    const last = handlers.pop()!;
    // the marks of the write boundary stay on it (server/db/writeBoundary.ts)
    const held: RequestHandler = method === 'GET' ? last : Object.assign(((req, res, next) => { try { door(name, req.body); } catch (e) { return next(turnedAway(req, e)); } return last(req, res, next); }) as RequestHandler, last);
    router[method.toLowerCase() as 'get'](path, ...handlers, held);
  };
  const scopeOf = (req: Request<any, any, any>): Scope => {
    const workspaceId = String(req.params.wid);
    const userId = userIdOf(req);
    // the workspace must be this person's: someone else's id answers exactly like an id that does not exist
    if (!repo.getWorkspace(userId, workspaceId)) throw new RepoError('not_found', 'فضا پیدا نشد.');
    return { userId, workspaceId };
  };
  /** someone else's space answers «not found» whatever was sent to it, also when what was sent had no right shape */
  const turnedAway = (req: Request, why: unknown): unknown => { try { if (req.params.wid && req.route.path !== '/workspaces/:wid') scopeOf(req); return why; } catch (e) { return e; } };
  const body = <B,>(req: Request<any, any, B>): B => req.body ?? ({} as B);
  const ACTORS = ['user', 'chat', 'coach', 'import', 'system'];
  /** who did it and why, from the optional `change` field of a request (without an explicit actor the repo infers it from the object's source; no source = the user) */
  const metaOf = (b: Record<string, any>, extra: Partial<ChangeMeta> = {}): ChangeMeta => {
    const c = (b.change && typeof b.change === 'object' ? b.change : {}) as Record<string, unknown>;
    const reason = typeof b.reason === 'string' ? b.reason : typeof c.reason === 'string' ? c.reason : undefined;
    return { ...(ACTORS.includes(String(c.actor)) ? { actor: c.actor as ChangeMeta['actor'] } : {}), ...(typeof c.label === 'string' ? { label: c.label.slice(0, 80) } : {}), ...(reason ? { reason: reason.slice(0, 1000) } : {}), ...extra };
  };


  // ── context objects ──────────────────────────────────────────────────
  const stale = (s: Scope) => repo.computeStale(s);

  // ── decision layer: Gap ambiguity (cached per object version), Context Coach (daily fair-use cap) ──
  // daily allowances and «today» follow the Tehran day (src/core/tehranDate.ts), not the UTC one
  const today = () => tehranDay(clock());

  return { repo, ai, clock, files, router, on, scopeOf, body, ACTORS, metaOf, wrap, wrapAsync, wrapJoin, deps, userOf: userIdOf, ACCOUNT_WIPE_WORDS, stale, today };
}

export type RouteContext = ReturnType<typeof makeRouteContext>;
