/**
 * The write boundary: one act is one write (docs/decisions §۱۳۴; docs/current/engineering/architecture.md → «مرز ذخیره»).
 *
 * Goal: what the person is told about a save is always what happened. Method: everything a changing request does — reading what is
 * stored, checking the version she saw, every write, and putting the answer together — is one transaction, and the answer leaves
 * only after the commit. A fault at any step rolls all of it back, so «انجام نشد» means nothing was stored.
 *
 * It is the default, not something a route remembers: `wrap` (server/db/routes/context.ts) puts every changing route behind it, and an
 * async handler cannot be passed to it. A route that waits for something outside (a file being read, a model) says so by name
 * (`wrapAsync`) and puts what it stores after the wait in one `repo.transaction`; server/db/writeBoundary.test.ts lists those.
 */
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Repo } from './repo.ts';

type Handler = (req: Request, res: Response) => unknown;
const READS = new Set(['GET', 'HEAD', 'OPTIONS']);
const isAsync = (fn: Handler) => fn.constructor.name === 'AsyncFunction';

/** how a handler reaches the database: read by the guard that no changing route is outside the boundary */
export const BOUNDARY = Symbol('write boundary');
export type Boundary = 'one-write' | 'waits-outside';
const mark = (h: RequestHandler, kind: Boundary): RequestHandler => Object.assign(h, { [BOUNDARY]: kind });

export function writeBoundary(repo: Repo) {
  const wrap = (fn: Handler): RequestHandler => {
    if (isAsync(fn)) throw new Error('an async route cannot be one transaction: use wrapAsync and store after the wait in one repo.transaction');
    return mark((req: Request, res: Response, next: NextFunction) => {
      const json = res.json;
      let answer: { body: unknown } | undefined;
      try {
        if (READS.has(req.method)) return void fn(req, res);
        res.json = (body?: unknown) => { answer = { body }; return res; };
        repo.transaction(() => { fn(req, res); });
      } catch (e) { res.json = json; return next(e); }
      res.json = json;
      if (answer) res.json(answer.body);
    }, 'one-write');
  };
  const wrapAsync = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler => mark(async (req, res, next) => {
    try { await fn(req, res); } catch (e) { next(e); }
  }, 'waits-outside');
  return { wrap, wrapAsync };
}
