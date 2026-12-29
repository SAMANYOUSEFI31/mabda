/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ContextObject, GeneratedDeliverable } from '../types';
import { REQUEST_KINDS } from './aiRequest';
import { UNKNOWN_SECTION } from './packScope';
import type { RequestKind } from './aiRequest';

/**
 * «درخواست دوباره» of an output, from ONE source: the truths the output rests on (`usedContext`, the list «از چه ساخته شد» shows and
 * «وصل کردن» edits). The request it came from (its record, when there is one) is the recipe; the basis is what must be in it:
 * - every truth of the basis comes, as it is today (a replaced one by its newest version), even when the recipe's sections would not
 *   bring it (a truth she linked by hand since), so the request never disagrees with «از چه ساخته شد»;
 * - a truth the recipe brought but she has since taken off the basis («وصل کردن») stays out, listed as «برداشتی» (one tap brings it
 *   back). Only a truth the recorded request really carried counts: one added to those sections since then is new, and comes;
 * - with no recipe (a text she wrote herself, or an answer brought back without its request) the sections are where the basis lives,
 *   without their sub-sections: the closest thing to the request it never had, read from her own links, never from a guess.
 *   With neither, it is the whole space, as before.
 * A section that is gone since is passed on as it is: the window says it is gone, never opens on more than was asked (§۱۳۴).
 */
export interface RecordedRequest {
  request?: { scopeNodeIds: string[]; withChildren?: boolean; facets?: string[]; extraIds?: string[]; excludeIds?: string[]; only?: boolean };
  /** what the recorded request carried (the pack's refs) */
  refs?: Array<{ id: string }>;
}
export interface Rerequest {
  scopeNodeIds: string[];
  withChildren?: boolean;
  facets?: string[];
  extraIds: string[];
  excludeIds: string[];
  /** it carried nothing but what she chose (a «نشست», §۱۸۰), so the next one does too */
  only?: boolean;
  /** the basis as it stands today, in her order: these are the rows «بر پایهٔ همین خروجی» shows ticked */
  basisIds: string[];
}

/** the newest version of a truth (a replaced one points at what replaced it; cycle-safe) */
export function headId(id: string, byId: Map<string, Pick<ContextObject, 'id' | 'supersededById'>>): string {
  let cur = byId.get(id);
  const seen = new Set<string>();
  while (cur?.supersededById && !seen.has(cur.id)) {
    seen.add(cur.id);
    const next = byId.get(cur.supersededById);
    if (!next) break;
    cur = next;
  }
  return cur?.id ?? id;
}

export function rerequestOf(
  d: Pick<GeneratedDeliverable, 'usedContext'>,
  recorded: RecordedRequest | undefined,
  objects: Pick<ContextObject, 'id' | 'supersededById' | 'nodeId' | 'status'>[],
): Rerequest {
  const byId = new Map(objects.map((o) => [o.id, o]));
  const basisIds = [...new Set((d.usedContext ?? []).map((r) => headId(r.id, byId)))];
  const basis = new Set(basisIds);
  const asked = recorded?.request;
  if (asked) {
    const carried = [...new Set((recorded?.refs ?? []).map((r) => headId(r.id, byId)))];
    const extraIds = [...new Set([...(asked.extraIds ?? []).map((id) => headId(id, byId)), ...basisIds])];
    const excludeIds = [...new Set([...(asked.excludeIds ?? []), ...carried].map((id) => headId(id, byId)))].filter((id) => !basis.has(id));
    return { scopeNodeIds: asked.scopeNodeIds, ...(asked.withChildren !== undefined ? { withChildren: asked.withChildren } : {}), ...(asked.facets?.length ? { facets: asked.facets } : {}), ...(asked.only ? { only: true } : {}), extraIds, excludeIds, basisIds };
  }
  if (!basisIds.length) return { scopeNodeIds: [], extraIds: [], excludeIds: [], basisIds };
  // the sections the basis lives in, in her order (without sub-sections: a picked parent does not pull in its children); of an item that
  // is gone, the section the output remembers it in
  const homes = [...new Set((d.usedContext ?? []).map((r) => byId.get(headId(r.id, byId))?.nodeId ?? r.nodeId).filter((n): n is string => !!n))];
  return { scopeNodeIds: homes.length ? homes : [UNKNOWN_SECTION], withChildren: false, extraIds: basisIds, excludeIds: [], basisIds };
}


/**
 * The request an output came from, when its record does not keep it (older records, samples): the record is named
 * «<kind> — <line>», so the kind comes back as the kind and only the line goes into the line (it used to land in the line whole).
 */
export const requestOf = (d: Pick<GeneratedDeliverable, 'title' | 'source'>): { kind?: RequestKind; request: string } => {
  const label = d.source?.label?.trim();
  if (!label || label === 'نمونهٔ دستی') return { request: d.title };
  for (const k of REQUEST_KINDS) if (label.startsWith(`${k.label} — `)) return { kind: k.kind, request: label.slice(k.label.length + 3).trim() };
  return { request: label };
};
