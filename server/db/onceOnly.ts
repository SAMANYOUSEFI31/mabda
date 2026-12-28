/**
 * The same act sent twice happens once (docs/decisions §۱۳۵; the page's half: src/core/requestOutcome.ts).
 *
 * A write names itself with a key. When its answer was given, the answer is kept for a while, and the same key gets the same answer
 * instead of a second write; while it is still running, the second one waits for it. Only answers of acts that were stored are kept: an
 * act that failed stored nothing (server/db/writeBoundary.ts), so it is simply done again.
 *
 * The answers are kept in this process's memory, not in the database: they are the person's own words, and a table of them would be one
 * more place an erase for good has to reach. The key alone is stored with the act (server/db/doneActs.ts), so when the answer is gone (a
 * restart, another server) the repeat is told that the act was already stored; it is never done twice.
 */
import type { Request, RequestHandler } from 'express';
import { ACT_HEADER, ANSWER_LIFE_MS } from '../../src/core/requestOutcome.ts';

const MOST_BYTES = 32 * 1024 * 1024;
interface Kept { status: number; body: string; at: number }

export class AnswerStore {
  private readonly kept = new Map<string, Kept>();
  private bytes = 0;
  constructor(private readonly most = MOST_BYTES, private readonly life = ANSWER_LIFE_MS, private readonly now: () => number = () => Date.now()) {}
  private drop(id: string) { const k = this.kept.get(id); if (k) { this.bytes -= k.body.length * 2; this.kept.delete(id); } }
  get(id: string): Kept | undefined {
    const k = this.kept.get(id);
    if (k && this.now() - k.at >= this.life) { this.drop(id); return undefined; }
    return k;
  }
  put(id: string, status: number, body: string) {
    this.drop(id);
    if (body.length * 2 > this.most / 4) return; // one answer never pushes everyone else's out
    this.kept.set(id, { status, body, at: this.now() }); this.bytes += body.length * 2;
    // oldest first: past their life, or over the room there is
    for (const [old, k] of this.kept) { if (this.bytes <= this.most && this.now() - k.at < this.life) break; this.drop(old); }
  }
  /** everything kept for one person goes with an erase: an answer kept here may hold the erased words */
  forget(person: string) { for (const id of [...this.kept.keys()]) if (id.startsWith(`${person} `)) this.drop(id); }
  get size() { return this.kept.size; }
}

export function onceOnly(personOf: (req: Request) => string, store = new AnswerStore()): RequestHandler {
  const running = new Map<string, Array<() => void>>();
  const handle: RequestHandler = (req, res, next) => {
    if (req.method === 'GET') return next();
    const key = req.get(ACT_HEADER);
    const person = personOf(req);
    const id = key && /^[A-Za-z0-9_-]{8,64}$/.test(key) ? `${person} ${key}` : undefined;
    if (id) {
      res.locals.act = { person, key: key! };
      const was = store.get(id);
      if (was) { res.locals.repeated = true; return void res.status(was.status).type('application/json').send(was.body); }
      const waiting = running.get(id);
      if (waiting) return void waiting.push(() => handle(req, res, next));
      running.set(id, []);
      // every answer ends here, a refusal and one whose reader has gone included: whoever waits goes on, to the kept answer or to the act
      const end = res.end;
      res.end = ((...a: Parameters<typeof res.end>) => { const out = end.apply(res, a); const then = running.get(id); running.delete(id); then?.forEach((go) => go()); return out; }) as typeof res.end;
    }
    const json = res.json;
    res.json = ((body?: unknown) => {
      if (res.statusCode < 400) {
        if (ERASES.test(`${req.method} ${req.path}`)) store.forget(person);
        if (id) store.put(id, res.statusCode, JSON.stringify(body));
      }
      return json.call(res, body);
    }) as typeof res.json;
    next();
  };
  return handle;
}
/** what takes words away (a DELETE, a whole space or account): no answer kept before it may go on holding them */
const ERASES = /^(DELETE .+|POST \/account\/delete-all|POST \/demo\/.*reset|POST .+\/samples\/delete)$/;
