/**
 * Error reports from testers' devices and from the server (BETA-05).
 *
 * Goal (principle): when something breaks on someone's phone we learn about it without asking them, and without ever receiving
 * what they wrote. Method: the browser sends only the error's name, its message when it is one of the
 * known forms (src/core/scrub.ts), the code locations of the stack, and the page path (no query, no hash). The server cleans the same
 * way again (the browser is not trusted), keeps the last 2000 reports and prints one line to the host's log.
 */
import crypto from 'node:crypto';
import { UNKNOWN, scrubMessage, scrubName, scrubPath, scrubStack } from '../src/core/scrub.ts';
import { SERVER_FORMS } from './faultForms.ts';
import type { SqlLike } from './db/sql/types.ts';

export interface ErrorReport { id: string; userId: string; source: 'client' | 'server'; name: string; message: string; stack?: string; path?: string; agent?: string; createdAt: string }

const KEEP = 2000;


/** a library's own code of the fault (SQLITE_BUSY, ECONNRESET, ERR_…, Postgres' «23505»): what is left to search by when its words are not known */
const CODE = /^(?:SQLITE_[A-Z_]{2,40}|ERR_[A-Z0-9_]{2,60}|E[A-Z]{3,20}|(?=[A-Z]*\d)[0-9A-Z]{5})$/;
export const messageOf = (raw: { message?: unknown; code?: unknown }): string => {
  const said = scrubMessage(raw.message, SERVER_FORMS);
  return said === UNKNOWN && typeof raw.code === 'string' && CODE.test(raw.code) ? `${said} (${raw.code})` : said;
};

export class ErrorLog {
  constructor(private readonly db: SqlLike, private readonly clock: () => Date = () => new Date()) {}

  record(userId: string, source: 'client' | 'server', raw: { name?: unknown; message?: unknown; code?: unknown; stack?: unknown; path?: unknown; agent?: unknown }): ErrorReport {
    const stack = scrubStack(raw.stack), path = scrubPath(raw.path);
    const r: ErrorReport = {
      id: `err_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`, userId, source, name: scrubName(raw.name), message: messageOf(raw),
      ...(stack ? { stack } : {}), ...(path ? { path } : {}),
      ...(typeof raw.agent === 'string' ? { agent: raw.agent.replace(/[^\x20-\x7E]+/g, '').slice(0, 160) } : {}),
      createdAt: this.clock().toISOString(),
    };
    this.db.prepare('INSERT INTO client_errors (id, user_id, source, name, message, stack, path, agent, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(r.id, r.userId, r.source, r.name, r.message, r.stack ?? null, r.path ?? null, r.agent ?? null, r.createdAt);
    // keep the newest KEEP (portable SQL: no SQLite-only LIMIT -1)
    this.db.prepare('DELETE FROM client_errors WHERE created_at < (SELECT created_at FROM client_errors ORDER BY created_at DESC LIMIT 1 OFFSET ?)').run(KEEP - 1);
    // one line in the host's log: enough to notice, nothing personal
    console.error(`[${source}-error] user=${userId} ${r.name}: ${r.message}${r.path ? ` (${r.path})` : ''}`);
    return r;
  }

  /** newest first; only the owner reads this (server/auth/owner.ts) */
  list(limit = 200): ErrorReport[] {
    return (this.db.prepare('SELECT * FROM client_errors ORDER BY created_at DESC, id DESC LIMIT ?').all(Math.min(Math.max(1, limit), KEEP)) as Array<Record<string, unknown>>).map((x) => ({
      id: x.id as string, userId: x.user_id as string, source: x.source as ErrorReport['source'], name: x.name as string, message: x.message as string,
      ...(x.stack ? { stack: x.stack as string } : {}), ...(x.path ? { path: x.path as string } : {}), ...(x.agent ? { agent: x.agent as string } : {}), createdAt: x.created_at as string,
    }));
  }
}
