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
 *
 * And both say what the act did to the space's change log (`changed`), read back in that same transaction: no route lists it, so none can
 * forget it (docs/decisions §۱۴۰; the page's half: src/core/changeLogView.ts).
 */
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Repo } from './repo.ts';
import { CHANGED_HEADER, READS_ROWS, type Changed } from '../../src/core/changeLogView.ts';
import { CHECKING, nothingYet, spaceChanged } from './changeSet.ts';
import { newJournal, type LogJournal } from './repo/changes.ts';
import { refuseDone, rememberDone, type Act } from './doneActs.ts';
import type { ActName, Answered, Sent } from '../../src/core/contract.ts';

type Handler = (req: Request, res: Response) => unknown;
/** the request and the answer of one row of the contract (src/core/contract.ts); `state`: the lists, for a page opened before §۱۵۵ */
export type ActRequest<K extends ActName> = Request<Record<string, string>, unknown, Exclude<Sent<K>, FormData>>;
export type ActResponse<K extends ActName> = Response<Answered<K> & { state?: () => Record<string, unknown> }>;
/** a handler that answers one row of the contract, and can be put under that name only */
export type ActHandler<K extends ActName> = RequestHandler & { readonly answers?: (k: K) => K };
/** everything a route stores after its wait: all or none, with the act's key */
export type Store = <T>(fn: () => T) => T;
const actOf = (res: Response) => res.locals.act as Act | undefined;
const READS = new Set(['GET', 'HEAD', 'OPTIONS']);
const isAsync = (fn: Handler) => fn.constructor.name === 'AsyncFunction';

/** how a handler reaches the database: read by the guard that no changing route is outside the boundary */
export const BOUNDARY = Symbol('write boundary');
export type Boundary = 'one-write' | 'waits-outside';
const mark = (h: RequestHandler, kind: Boundary): RequestHandler => Object.assign(h, { [BOUNDARY]: kind });

/**
 * What an act answers: what is its own, and under `state` the lists of the space as they are after it. The lists are for a page opened before
 * §۱۵۵ only: they are read, once, just before such a page is answered. A page that reads the rows has them from `changed` already, so for
 * it they are neither read nor sent.
 */
export interface Answer<Own = Record<string, unknown>> { own: Own; state?: () => Record<string, unknown> }
export type JoinHandler = (req: Request, res: Response) => Answer;
/** on a route whose act may be one of a group (server/db/routes/together.ts): the act itself, without its answer being sent */
export const JOINS = Symbol('may be one of a group');

export function writeBoundary(repo: Repo, userOf: (req: Request) => string = () => 'local') {
  /** run the writes of an act with its journal open; an act inside another keeps the outer one's */
  const noting = <T>(j: LogJournal, fn: () => T): T => { const was = repo.journal; repo.journal = j; try { return fn(); } finally { repo.journal = was; } };
  /** a page that reads the rows says so; an older one is answered as before, and nothing is measured for it (but in test runs, where every act is checked) */
  const opened = (req: Request): LogJournal => ({ ...newJournal(), ...(req.params.wid && (CHECKING || req.get(CHANGED_HEADER) === READS_ROWS) ? { touched: nothingYet({ userId: userOf(req), workspaceId: req.params.wid }) } : {}) });
  const changedIn = (req: Request, j: LogJournal): Changed | undefined => {
    if (!req.params.wid) return undefined;
    const said = j.touched && spaceChanged(repo, j.touched), space = req.get(CHANGED_HEADER) === READS_ROWS ? said : undefined;
    return { workspaceId: req.params.wid, log: repo.changesOf(req.params.wid, j), ...(space ? { space } : {}) };
  };
  /** the lists of an answer (`state`), read now, or left out for a page that has the rows. Called inside the act's transaction: a list that cannot be read takes the act back with it */
  const withLists = <T,>(body: T, changed: ReturnType<typeof changedIn>): T => {
    const { state, ...own } = (body && typeof body === 'object' ? body : {}) as { state?: unknown };
    return typeof state !== 'function' ? body : { ...own, ...(changed?.space ? {} : (state as () => object)()) } as T;
  };
  const withChanged = (req: Request, body: unknown, changed: ReturnType<typeof changedIn>) => {
    const said = withLists(body, changed);
    if (!changed || !said || typeof said !== 'object' || Array.isArray(said)) return said;
    const { changes, ...rest } = said as { changes?: unknown };
    return { ...rest, ...(changes !== undefined && !req.get(CHANGED_HEADER) ? { changes } : {}), changed };
  };
  const wrap = <K extends ActName>(typed: (req: ActRequest<K>, res: ActResponse<K>) => unknown): ActHandler<K> => {
    const fn = typed as unknown as Handler;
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
          const j = opened(req);
          noting(j, () => fn(req, res));
          if (answer && res.statusCode < 400) answer.body = withChanged(req, answer.body, changedIn(req, j));
          if (act && res.statusCode < 400) rememberDone(repo.db, act);
        });
      } catch (e) { res.json = json; return next(e); }
      res.json = json;
      if (answer) res.json(answer.body);
    }, 'one-write');
  };
  const wrapAsync = <K extends ActName>(typed: (req: ActRequest<K>, res: ActResponse<K>, store: Store) => Promise<unknown>): ActHandler<K> => mark(async (req, res, next) => {
    const fn = typed as unknown as (req: Request, res: Response, store: Store) => Promise<unknown>;
    const act = actOf(res);
    let kept = false;
    const j = opened(req);
    let changed: ReturnType<typeof changedIn>;
    const store: Store = (write) => repo.transaction(() => {
      if (act && !kept) refuseDone(repo.db, act); // another server may have stored it during the wait
      const wrote = noting(j, write);
      changed = changedIn(req, j);
      const out = withLists(wrote, changed);
      if (act && !kept) rememberDone(repo.db, act);
      return out;
    });
    const once: Store = (write) => { const out = store(write); kept = true; return out; };
    const json = res.json;
    // an answer after the wait that stored nothing says so too: its log is as it was
    res.json = (body?: unknown) => { res.json = json; return res.json(res.statusCode < 400 ? withChanged(req, body, changed ?? changedIn(req, j)) : body); };
    // asked before the wait too: no model is called, and no file read, for something that is already stored
    try { if (act) refuseDone(repo.db, act); await fn(req, res, once); } catch (e) { next(e); }
  }, 'waits-outside');
  /** an act that can also be one of several under one press (docs/decisions §۱۵۴): alone it answers as every other route does */
  const wrapJoin = <K extends ActName>(typed: (req: ActRequest<K>, res: ActResponse<K>) => Answer<Answered<K>>): ActHandler<K> => {
    const fn = typed as unknown as JoinHandler;
    return Object.assign(wrap<K>((req, res) => { const a = fn(req as unknown as Request, res); (res as Response).json({ ...a.own, state: a.state }); }), { [JOINS]: fn });
  };
  return { wrap, wrapAsync, wrapJoin };
}
