/**
 * Several acts under one press: all of them or none (docs/decisions §۱۵۴).
 *
 * Goal: «انجام شد» is never said about a part. Method: the page sends the ordinary acts as one list; each is run by its own route's
 * handler, with every check that handler makes when the act is sent alone, and the whole list is one act of the write boundary: one
 * transaction, one key (sent twice, done once), one row of news to the page. The first act that is refused takes all of them back, and
 * the answer says which one it was. There is no second rule here for any act: a new kind of group needs no new route.
 *
 * Only a route that says so (`wrapJoin`) can be in a list. This one does not say so, so there is no list inside a list, and the space is
 * the one in this request's own address, so no act reaches another.
 */
import type { Request, RequestHandler } from 'express';
import { door, Misfit, type RouteContext } from './context.ts';
import { RepoError } from '../repo.ts';
import { JOINS, type JoinHandler } from '../writeBoundary.ts';
import type { DoneAct } from '../../activity.ts';
import { LIMITS, togetherLimitMessage } from '../../../src/core/limits.ts';

const SPACE = '/workspaces/:wid';
interface Known { method: string; path: string; parts: string[]; run?: JoinHandler }
const splitPath = (path: string) => path.split('/').slice(1);
const NOT_AN_ACT = 'این کار را نمی‌شود با کارهای دیگر یک‌جا انجام داد.';

export function registerTogetherRoutes(ctx: RouteContext): void {
  const { repo, router, on, scopeOf, body, wrap } = ctx;
  let table: Known[] | undefined;
  /** the routes of a space in the order they are matched, read once from the router itself: no second list of addresses to keep */
  const known = () => (table ??= (router.stack as unknown as Array<{ route?: { path: string; stack: Array<{ method: string; handle: RequestHandler }> } }>)
    .filter((l) => l.route?.path.startsWith(`${SPACE}/`))
    .map(({ route }) => ({ method: route!.stack[0].method.toUpperCase(), path: route!.path, parts: splitPath(route!.path.slice(SPACE.length)), run: (route!.stack[0].handle as unknown as Record<symbol, JoinHandler | undefined>)[JOINS] })));
  const find = (method: string, path: string): { name: string; run: JoinHandler; params: Record<string, string> } => {
    const parts = splitPath(path);
    const hit = known().find((r) => r.method === method && r.parts.length === parts.length && r.parts.every((p, i) => (p.startsWith(':') ? parts[i] !== '' : p === parts[i])));
    if (!hit?.run) throw new RepoError('invalid', NOT_AN_ACT);
    try { return { name: `${hit.method} ${hit.path}`, run: hit.run, params: Object.fromEntries(hit.parts.flatMap((p, i) => (p.startsWith(':') ? [[p.slice(1), decodeURIComponent(parts[i])]] : []))) }; } catch { throw new RepoError('invalid', NOT_AN_ACT); }
  };

  on('POST /workspaces/:wid/together', wrap((req, res) => {
    const s = scopeOf(req);
    const acts = (Array.isArray(body(req).acts) ? body(req).acts : []) as unknown[];
    if (!acts.length) throw new RepoError('invalid', 'کاری برای انجام نیامد.');
    if (acts.length > LIMITS.actsTogether) throw new RepoError('invalid', togetherLimitMessage());
    const done: Array<Record<string, unknown>> = [];
    const said: DoneAct[] = [];
    const states = new Map<JoinHandler, () => Record<string, unknown>>();
    const counting = <T>(run: () => T): T => { repo.countedText = { userId: '', stored: 0 }; try { return run(); } finally { repo.countedText = undefined; } };
    const { impact } = repo.withImpact(s, () => counting(() => acts.forEach((raw, i) => {
      try {
        const act = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
        const { name: route, run, params } = find(String(act.method ?? ''), String(act.path ?? ''));
        const sent = { ...(act.body && typeof act.body === 'object' && !Array.isArray(act.body) ? act.body : {}) } as Record<string, unknown>;
        // «the thing the act before me made»: its id is only known here
        for (const [field, of] of Object.entries((act.from && typeof act.from === 'object' ? act.from : {}) as Record<string, unknown>)) {
          const [at, name] = Array.isArray(of) ? of : [];
          const made = Number.isInteger(at) && at >= 0 && typeof name === 'string' && Object.hasOwn(done[at] ?? {}, name) ? (done[at][name] as { id?: unknown } | null)?.id : undefined;
          if (typeof made !== 'string') throw new RepoError('invalid', NOT_AN_ACT);
          sent[field] = made;
        }
        door(route, sent);
        const one = Object.create(req, { method: { value: act.method }, params: { value: { ...params, wid: s.workspaceId } }, query: { value: {} }, body: { value: sent } }) as Request;
        const { own, state } = run(one, res);
        const { impact: _part, ...rest } = own;
        done.push(rest);
        said.push({ name: route, body: sent, id: params.id, own: rest });
        if (state) { states.delete(run); states.set(run, state); }
      } catch (e) {
        if (e instanceof Misfit) throw new Misfit(e.route, e.field, i);
        if (e instanceof RepoError) throw new RepoError(e.code, e.message, i);
        throw e;
      }
    })));
    // a row an act answered with may have been changed by a later one: the page gets it as it is now, and no row that is gone
    for (const d of done) {
      const o = d.object as { id: string } | undefined; if (o) d.object = repo.getObjectAny(s, o.id);
      const n = d.note as { id: string } | undefined; if (n) d.note = repo.getNote(s, n.id);
    }
    res.locals.actsDone = said;
    res.json({ acts: done, impact, state: () => Object.assign({}, ...[...states.values()].map((read) => read())) });
  }));
}
