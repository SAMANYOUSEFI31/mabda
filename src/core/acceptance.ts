/**
 * What an acceptance reaches: how many outputs were built from a piece of knowledge, and the sentence that closes «هنوز درست است» /
 * «تأیید» with it. Pure. (It lived in the weekly review, removed in decisions.md §۷۴; the sentence is said wherever she accepts.)
 */

import type { GeneratedDeliverable } from '../types';

/** how many outputs were built from this object (any version) — «چون این را تأیید کردی، N خروجی از آن استفاده می‌کنند» */
export function outputsUsing(objectId: string, deliverables: Array<Pick<GeneratedDeliverable, 'usedContext'>>): number {
  return deliverables.filter((d) => (d.usedContext ?? []).some((u) => u.id === objectId)).length;
}

/** the sentence that closes an acceptance; empty when no output uses the object */
export function acceptanceSentence(title: string, uses: number, fa: (n: number) => string): string {
  return uses > 0 ? `چون «${title}» را تأیید کردی، ${fa(uses)} خروجی تو از آن استفاده می‌کنند.` : '';
}
