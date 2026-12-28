/**
 * How long the server took to answer, by kind of request, since this build came up (decisions §۱۵۲). The owner sees which acts are slow
 * without anyone having to say so. Kept in memory on purpose: it holds the route's TEMPLATE and a time, never who, which space, an id or a
 * text, and it starts again with each start, so what it says is about the build that runs now.
 * It is the server's own time; the way to the phone and back is not in it.
 */
import type { NextFunction, Request, Response } from 'express';

/** an answer that takes longer is named (a second is where a person's train of thought breaks; Nielsen) */
export const SLOW_MS = 1000;
/** the newest times kept for each kind of request: enough for a median, and a bound on memory */
const KEEP = 200;

export interface SlowRequest { name: string; count: number; slow: number; medianMs: number; worstMs: number }
export interface SpeedReport { since: string; requests: number; slowMs: number; slow: SlowRequest[] }

export class SpeedLog {
  private readonly seen = new Map<string, { count: number; slow: number; worst: number; times: number[] }>();
  private readonly since: string;
  private requests = 0;
  constructor(clock: () => Date = () => new Date(), private readonly say: (line: string) => void = (l) => console.warn(l)) { this.since = clock().toISOString(); }

  add(name: string, ms: number): void {
    const r = this.seen.get(name) ?? { count: 0, slow: 0, worst: 0, times: [] };
    this.seen.set(name, r);
    this.requests += 1; r.count += 1; r.worst = Math.max(r.worst, ms);
    r.times.push(ms); if (r.times.length > KEEP) r.times.shift();
    if (ms > SLOW_MS) { r.slow += 1; this.say(`[slow] ${name} ${Math.round(ms)} ms`); }
  }

  /** only the kinds that were slow at least once, the most often slow first */
  report(): SpeedReport {
    const slow = [...this.seen].filter(([, r]) => r.slow > 0).map(([name, r]) => {
      const t = [...r.times].sort((a, b) => a - b);
      return { name, count: r.count, slow: r.slow, medianMs: Math.round(t[Math.floor((t.length - 1) / 2)]), worstMs: Math.round(r.worst) };
    }).sort((a, b) => b.slow - a.slow || b.worstMs - a.worstMs);
    return { since: this.since, requests: this.requests, slowMs: SLOW_MS, slow };
  }

  /** one time per request under /api that a route answered; what no route knows has no name to group by and is left out */
  middleware() {
    return (req: Request, res: Response, next: NextFunction) => {
      const start = process.hrtime.bigint();
      res.on('finish', () => {
        const route = req.route?.path as unknown;
        if (typeof route === 'string') this.add(`${req.method} ${(req.baseUrl + route).replace(/^\/api(?=\/)/, '')}`, Number(process.hrtime.bigint() - start) / 1e6);
      });
      next();
    };
  }
}
