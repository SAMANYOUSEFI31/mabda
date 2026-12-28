/**
 * The write boundary: one act is one write (docs/decisions §۱۳۵; docs/current/engineering/architecture.md → «مرز ذخیره»).
 *
 * Goal: what the person is told about a save is always what happened. Method: everything a changing request does — reading what is
 * stored, checking the version she saw, every write, and putting the answer together — is one transaction, and the answer leaves
 * only after the commit. A fault at any step rolls all of it back, so «انجام نشد» means nothing was stored.
 *
 * It is the default, not something a route remembers: `wrap` (server/db/routes/context.ts) puts every changing route behind it, and an
 * async handler cannot be passed to it. A route that waits for something outside (a file being read, a model) says so by name
 * (`wrapAsync`) and stores what came of it through the `store` it is given: one transaction too. server/db/writeBoundary.test.ts lists those.
 *
 * Both ways keep the act's key in that same transaction (server/db/doneActs.ts), so an act that is stored cannot be stored again.
 */
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Repo } from './repo.ts';
import { refuseDone, rememberDone, type Act } from './doneActs.ts';

type Handler = (req: Request, res: Response) => unknown;
/** everything a route stores after its wait: all or none, with the act's key */
export type Store = <T>(fn: () => T) => T;
const actOf = (res: Response) => res.locals.act as Act | undefined;
const READS = new Set(['GET', 'HEAD', 'OPTIONS']);
const isAsync = (fn: Handler) => fn.constructor.name === 'AsyncFunction';

/** how a handler reaches the database: read by the guard that no changing route is outside the boundary */
export const BOUNDARY = Symbol('write boundary');
export type Boundary = 'one-write' | 'waits-outside';
const mark = (h: RequestHandler, kind: Boundary): RequestHandler => Object.assign(h, { [BOUNDARY]: kind });

export function writeBoundary(repo: Repo) {
  const wrap = (fn: Handler): RequestHandler => {
    if (isAsync(fn)) throw new Error('an async route cannot be one transaction: use wrapAsync and put what it stores through `store`');
    return mark((req: Request, res: Response, next: NextFunction) => {
      const json = res.json;
      let answer: { body: unknown } | undefined;
      try {
        if (READS.has(req.method)) return void fn(req, res);
        res.json = (body?: unknown) => { answer = { body }; return res; };
        repo.transaction(() => {
          const act = actOf(res);
          if (act) refuseDone(repo.db, act);
          fn(req, res);
          if (act && res.statusCode < 400) rememberDone(repo.db, act);
        });
      } catch (e) { res.json = json; return next(e); }
      res.json = json;
      if (answer) res.json(answer.body);
    }, 'one-write');
  };
  const wrapAsync = (fn: (req: Request, res: Response, store: Store) => Promise<unknown>): RequestHandler => mark(async (req, res, next) => {
    const act = actOf(res);
    let kept = false;
    const store: Store = (write) => repo.transaction(() => {
      if (act && !kept) refuseDone(repo.db, act); // another server may have stored it during the wait
      const out = write();
      if (act && !kept) rememberDone(repo.db, act);
      return out;
    });
    const once: Store = (write) => { const out = store(write); kept = true; return out; };
    // asked before the wait too: no model is called, and no file read, for something that is already stored
    try { if (act) refuseDone(repo.db, act); await fn(req, res, once); } catch (e) { next(e); }
  }, 'waits-outside');
  return { wrap, wrapAsync };
}
