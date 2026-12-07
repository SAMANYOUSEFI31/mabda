/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ContextObject, UsedContextRef } from '../types';

/**
 * «وصل کردن» (the menu row of a linked output): the truths an output rests on after she edited the list.
 * - a truth that was already there keeps the version (and place) recorded when the output was made, so a change since then still
 *   shows «به‌روز نیست»: editing the list never silently hides a staleness (re-recording today's version would have);
 * - a truth added now is recorded as it is today;
 * - a truth taken off simply is not tracked any more (the dialog says so before she saves).
 * The order she picked is kept. `placeOf` is the tree place of a section (nodeTree.placeOf).
 */
export function basisRefs(
  previous: UsedContextRef[] | undefined,
  ids: string[],
  objects: Pick<ContextObject, 'id' | 'version' | 'nodeId'>[],
  placeOf: (nodeId: string) => string | undefined,
): UsedContextRef[] {
  const had = new Map((previous ?? []).map((r) => [r.id, r]));
  const out: UsedContextRef[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const kept = had.get(id);
    if (kept) { out.push(kept); continue; }
    const o = objects.find((x) => x.id === id);
    if (o) out.push({ id: o.id, version: o.version, nodeId: o.nodeId, place: placeOf(o.nodeId) });
  }
  return out;
}
