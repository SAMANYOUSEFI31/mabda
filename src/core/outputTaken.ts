/**
 * An item taken out of an output and the output it came from (decisions §۱۱۶). From that moment the item is what holds, and the output is one
 * of the texts that must match it: when the item changes, the output is «به‌روز نیست». A record of what she did, never a guess. Pure.
 */
import type { ContextObject, GeneratedDeliverable, UsedContextRef } from '../types';

type Out = Pick<GeneratedDeliverable, 'usedContext'>;

/** the output, now going by the item taken from it. Its section is not kept: where the item stands was never part of this text */
export function goingBy<T extends Out>(d: T, item: Pick<ContextObject, 'id' | 'version'>, at: string): T {
  if (d.usedContext?.some((u) => u.id === item.id)) return d;
  return { ...d, usedContext: [...(d.usedContext ?? []), { id: item.id, version: item.version, takenAt: at }] };
}

/** «واگرد»: the output as it was before the item was taken from it */
export function notGoingBy<T extends Out>(d: T, itemId: string): T {
  return { ...d, usedContext: (d.usedContext ?? []).filter((u) => !(u.id === itemId && u.takenAt)) };
}

/** what the text was really made from, without the items that were taken out of it */
export const builtFrom = (refs: readonly UsedContextRef[] | undefined): UsedContextRef[] => (refs ?? []).filter((u) => !u.takenAt);
