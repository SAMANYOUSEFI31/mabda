/**
 * The user-test record on the server (docs/current/operations/test-data.md): an append-only log of actions and screens, never of text.
 *
 * - Every request that changes something (POST/PUT/PATCH/DELETE under /api) is one `action` event: the route TEMPLATE
 *   ("POST /workspaces/:wid/objects", never the ids in the path), the answer's status, the server time, and the label fields of
 *   the body (src/core/activity.ts → actionProps). Recorded when the answer is sent, so a refusal and a failure are recorded too.
 * - The browser sends `ui` events (screens, dialogs, visits, a heartbeat while someone is using the page) to POST /api/activity.
 * Reads (GET) are not recorded: the browser's `view` events say what was looked at, without one row per data fetch.
 * Owner-only reads and exports live in server/auth/owner.ts.
 */
import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { SqlLike } from './db/sql/types.ts';
import { actionProps, cleanProps, isUiEvent } from '../src/core/activity.ts';
import type { ActivityEvent, ActivityKind, Props } from '../src/core/activity.ts';

const SESSION = /^[A-Za-z0-9_-]{8,64}$/;
const SPACE = /^[A-Za-z0-9_-]{1,80}$/;
/** routes whose requests are not the person's own actions: the log itself, error reports, owner tools, counters, sign-in */
const SKIP = /^\/api\/(activity|client-errors|owner|usage|health|join|logout|session|auth|account\/(credentials|code|sign-out-others))(\/|$)/;

const newId = () => `act_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;

const rowToEvent = (r: Record<string, unknown>): ActivityEvent => ({
  id: r.id as string, userId: r.user_id as string, ...(r.session_id ? { sessionId: r.session_id as string } : {}), ...(r.space_id ? { spaceId: r.space_id as string } : {}),
  kind: r.kind as ActivityKind, name: r.name as string,
  ...(r.status !== null && r.status !== undefined ? { status: Number(r.status) } : {}), ...(r.ms !== null && r.ms !== undefined ? { ms: Number(r.ms) } : {}),
  ...(r.props ? { props: JSON.parse(r.props as string) as Props } : {}), at: r.created_at as string,
});

/** one act of a group, as its own route would have been recorded (server/db/routes/together.ts leaves them on `res.locals.actsDone`) */
export interface DoneAct { name: string; body: unknown; id?: string; own: unknown }
/** the ids of what an answer says was made or changed */
const idsIn = (answer: unknown): Props => {
  const out: Props = {};
  for (const k of ['object', 'note', 'thought', 'file', 'node', 'deliverable', 'pack']) {
    const id = ((answer as Record<string, unknown> | undefined)?.[k] as { id?: unknown } | undefined)?.id;
    if (typeof id === 'string' && SPACE.test(id)) out[`${k}Id`] = id;
  }
  return out;
};

export class ActivityLog {
  constructor(private readonly db: SqlLike, private readonly clock: () => Date = () => new Date(), private readonly classify?: (userId: string, spaceId: string, itemId?: string) => Props) {}

  record(e: { userId: string; sessionId?: string; spaceId?: string; kind: ActivityKind; name: string; status?: number; ms?: number; props?: Props; at?: string }): void {
    this.db.prepare('INSERT INTO activity_events (id, user_id, session_id, space_id, kind, name, status, ms, props, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(
      newId(), e.userId, e.sessionId && SESSION.test(e.sessionId) ? e.sessionId : null, e.spaceId && SPACE.test(e.spaceId) ? e.spaceId : null,
      e.kind, e.name.slice(0, 120), e.status ?? null, e.ms === undefined ? null : Math.max(0, Math.round(e.ms)), e.props ? JSON.stringify(e.props) : null,
      e.at ?? this.clock().toISOString(),
    );
  }

  /**
   * A batch from the browser: at most 50 events, each a known ui name with clean props. The time is the server's (a device
   * clock can be wrong by hours), shifted back by the event's own age in the batch (`ago`, at most 10 minutes).
   */
  recordUi(userId: string, sessionHeader: string | undefined, raw: unknown): number {
    const list = Array.isArray((raw as { events?: unknown })?.events) ? (raw as { events: unknown[] }).events.slice(0, 50) : [];
    const now = this.clock().getTime();
    let n = 0;
    this.db.transaction(() => {
      for (const x of list) {
        const ev = x as { name?: unknown; space?: unknown; props?: unknown; ms?: unknown; ago?: unknown };
        if (!isUiEvent(ev.name)) continue;
        const ago = typeof ev.ago === 'number' && Number.isFinite(ev.ago) ? Math.min(Math.max(0, ev.ago), 600_000) : 0;
        this.record({
          userId, sessionId: sessionHeader, spaceId: typeof ev.space === 'string' ? ev.space : undefined, kind: 'ui', name: ev.name,
          ms: typeof ev.ms === 'number' && Number.isFinite(ev.ms) ? Math.min(ev.ms, 86_400_000) : undefined, props: cleanProps(ev.props),
          at: new Date(now - ago).toISOString(),
        });
        n++;
      }
    })();
    return n;
  }

  /** Express middleware: one `action` per changing request, written when the answer goes out. Never fails a request. */
  middleware() {
    return (req: Request, res: Response, next: NextFunction) => {
      if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS' || SKIP.test(req.originalUrl.split('?')[0])) return next();
      const start = process.hrtime.bigint();
      // the route's params and the ids in the answer are read while the matched route still holds them
      let params: Record<string, string> = {}; let template: string | undefined; let result: Props = {};
      const json = res.json.bind(res);
      res.json = (body: unknown) => {
        try {
          params = { ...req.params }; template = req.route?.path as string | undefined;
          result = idsIn(body);
          const thoughts = (body as { thoughts?: unknown } | undefined)?.thoughts;
          if (Array.isArray(thoughts)) result.thoughts = thoughts.length;
        } catch { result = {}; }
        return json(body);
      };
      res.on('finish', () => {
        try {
          if (res.locals.repeated) return; // the same act sent again after a lost answer: it happened once and is recorded once
          const userId = req.mabdaUser?.id;
          // nothing is recorded before the person has read and accepted the notice that says so, except that acceptance itself
          const route = (template ?? (req.route?.path as string | undefined))?.replace(/^\/api(?=\/)/, '');
          if (!userId || (req.mabdaUser?.consented === false && route !== '/consent')) return;
          const spaceId = params.wid ?? req.params?.wid;
          const ms = Number(process.hrtime.bigint() - start) / 1e6;
          const write = (name: string, body: unknown, id: string | undefined, made: Props) => {
            const props: Props = { ...(actionProps(body) ?? {}), ...made };
            if (id && SPACE.test(id)) props.id = id;
            // whose item it was: an example space or one of Mabda's example items is not the person's own work (sampleIds.ts)
            if (spaceId) Object.assign(props, this.classify?.(userId, spaceId, id ?? (made.objectId as string | undefined)) ?? {});
            this.record({ userId, sessionId: req.get('x-mabda-session') ?? undefined, spaceId, kind: 'action', name, status: res.statusCode, ms, props: Object.keys(props).length ? props : undefined });
          };
          // several acts under one press are what she did, each by its own name: twenty confirmations stay twenty (§۱۵۴). Refused, it is one
          const acts = res.statusCode < 400 ? (res.locals.actsDone as DoneAct[] | undefined) : undefined;
          if (acts) this.db.transaction(() => { for (const a of acts) write(a.name, a.body, a.id, idsIn(a.own)); })();
          else write(`${req.method} ${route ?? 'unmatched'}`, req.body, params.id, result);
        } catch { /* the record must never break the product */ }
      });
      next();
    };
  }

  /** every event, oldest first (the owner's export and the measures) */
  list(f: { since?: string } = {}): ActivityEvent[] {
    const rows = (f.since
      ? this.db.prepare('SELECT * FROM activity_events WHERE created_at >= ? ORDER BY created_at, id').all(f.since)
      : this.db.prepare('SELECT * FROM activity_events ORDER BY created_at, id').all()) as Array<Record<string, unknown>>;
    return rows.map(rowToEvent);
  }

  /**
   * the live feed (§۵۴ ۱۶): the newest events first, at most `limit` (≤ 500), optionally one person's or one kind's; `after` (an
   * ISO time) returns only what is newer, so a polling page asks for what changed, not for everything again. With the total.
   */
  recent(f: { limit?: number; userId?: string; kind?: ActivityKind; after?: string } = {}): { events: ActivityEvent[]; total: number } {
    const where: string[] = []; const args: unknown[] = [];
    if (f.userId) { where.push('user_id = ?'); args.push(f.userId); }
    if (f.kind === 'action' || f.kind === 'ui') { where.push('kind = ?'); args.push(f.kind); }
    if (f.after) { where.push('created_at > ?'); args.push(f.after); }
    const w = where.length ? ` WHERE ${where.join(' AND ')}` : '';
    const limit = Math.min(500, Math.max(1, Math.floor(f.limit ?? 100)));
    const rows = this.db.prepare(`SELECT * FROM activity_events${w} ORDER BY created_at DESC, id DESC LIMIT ${limit}`).all(...args) as Array<Record<string, unknown>>;
    const total = Number((this.db.prepare('SELECT COUNT(*) AS n FROM activity_events').get() as { n: number | string } | undefined)?.n ?? 0);
    return { events: rows.map(rowToEvent), total };
  }

  /**
   * the end of a test round (§۵۳ ۱۲): every recorded event and device error report before `before` (ISO; all of them when absent) is
   * removed for good. The owner downloads the record first; people's spaces and knowledge are never touched. Returns how many went.
   */
  purge(before?: string): { events: number; errors: number } {
    const cut = before ?? '9999-12-31T23:59:59.999Z';
    const n = (sql: string) => Number((this.db.prepare(sql).get(cut) as { n: number | string } | undefined)?.n ?? 0);
    const events = n('SELECT COUNT(*) AS n FROM activity_events WHERE created_at < ?');
    const errors = n('SELECT COUNT(*) AS n FROM client_errors WHERE created_at < ?');
    this.db.prepare('DELETE FROM activity_events WHERE created_at < ?').run(cut);
    this.db.prepare('DELETE FROM client_errors WHERE created_at < ?').run(cut);
    return { events, errors };
  }

  /** client error reports per person (for the error measure) */
  clientErrorsByUser(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const r of this.db.prepare("SELECT user_id, COUNT(*) AS n FROM client_errors WHERE source = 'client' GROUP BY user_id").all() as Array<{ user_id: string; n: number | string }>) out[r.user_id] = Number(r.n);
    return out;
  }
}
