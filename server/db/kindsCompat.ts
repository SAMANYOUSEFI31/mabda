/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Request } from 'express';
import { KINDS_VERSION, OLDER_KIND, defaultReach } from '../../src/core/kinds.ts';
import type { ParsedBlock } from '../../src/core/answerParser.ts';
import type { ContextObject, ContextType } from '../../src/types/index.ts';

/**
 * The kinds a client knows, for a stored-data change in a closed list (docs/current/engineering/architecture.md §۱۲ ۵ب): a build that knows «اصل» and
 * «مشاهده» says so in `x-mabda-kinds`; an older one (a tab left open across a release, a rollback) does not. That one is shown each
 * newer kind as the nearest kind it knows (OLDER_KIND), and its writes never turn a stored «اصل» into «تصمیم» by echoing that back.
 * Backups always carry the real kind (they are read by a server, not shown), so nothing is lost in a file either.
 */
export const KINDS_HEADER = 'x-mabda-kinds';

export const knowsKinds = (req: Pick<Request, 'get'>): boolean => Number(req.get(KINDS_HEADER) ?? 0) >= KINDS_VERSION;

const older = (t: unknown): ContextType | undefined => (typeof t === 'string' ? OLDER_KIND[t as ContextType] : undefined);

/**
 * A response body as an older build reads it: every `type` that is a newer kind becomes its older kind. A context object keeps
 * where it applies as it was (a principle applies everywhere unless she said otherwise, a decision only where it sits), so the
 * reach is written out instead of being left to the older build's default. Pure: the input is not changed.
 */
export function downgradeKinds<T>(body: T): T {
  const walk = (v: unknown, depth: number): unknown => {
    if (depth > 12 || v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1));
    const o = v as Record<string, unknown>;
    let out: Record<string, unknown> | undefined;
    for (const [k, x] of Object.entries(o)) {
      const w = k === 'type' && older(x) ? older(x) : walk(x, depth + 1);
      if (w !== x) (out ??= { ...o })[k] = w;
    }
    if (out && older(o.type) && 'status' in o && 'nodeId' in o && o.reach === undefined) out.reach = defaultReach(String(o.type));
    return out ?? o;
  };
  return walk(body, 0) as T;
}

/** a row of «وارد کردن متن» as an older build reads it (it knows fact, decision and constraint) */
export const olderBlock = (b: ParsedBlock): ParsedBlock => (b.kind === 'observation' ? { ...b, kind: 'fact' } : b.kind === 'principle' ? { ...b, kind: 'decision' } : b);

/**
 * A write from an older build about a stored newer kind: it can only have seen the older kind, so a `type` that equals it is an
 * echo, not her change, and the stored kind stays.
 */
export function keepStoredKind<P extends { type?: unknown }>(patch: P, stored: Pick<ContextObject, 'type'> | undefined): P {
  if (!stored || patch.type === undefined || older(stored.type) !== patch.type) return patch;
  const { type: _echo, ...rest } = patch;
  return rest as P;
}
