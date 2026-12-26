/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * «برچسب» (decisions §۱۰۵): the ONE free means to gather things that live in different sections and different tabs (a season, an
 * event, a channel, a customer). The same list serves an item of «مبنا», a thought and an output. In code it is `facets`.
 * A label never decides which rules hold: that is a section's job («بخش»). Pure.
 */
import { persianFold } from './persianFold';

export const LABEL_CHARS = 40;
export const LABELS_PER_ITEM = 8;

export const cleanLabel = (raw: string): string => raw.replace(/\s+/g, ' ').trim().slice(0, LABEL_CHARS).trim();
const key = (s: string) => persianFold(s).replace(/\s+/g, ' ').trim();

/**
 * One label added to a list. A word she already uses in this space keeps the spelling it has («پائیز» / «پاییز», «ي» / «ی»): two
 * spellings of one word would split what the label is there to gather.
 */
export function addLabel(list: readonly string[], raw: string, known: readonly string[] = []): string[] {
  const typed = cleanLabel(raw);
  if (!typed) return [...list];
  const label = known.find((k) => key(k) === key(typed)) ?? typed;
  return list.some((l) => key(l) === key(label)) || list.length >= LABELS_PER_ITEM ? [...list] : [...list, label];
}

/** every label used in the space, in alphabetical order: what the field offers and what a filter lists */
export const labelsOf = (...lists: ReadonlyArray<ReadonlyArray<{ facets?: string[] }>>): string[] =>
  [...new Set(lists.flatMap((l) => l.flatMap((x) => x.facets ?? [])))].sort((a, b) => a.localeCompare(b, 'fa'));

export const hasLabel = (x: { facets?: string[] }, label: string | undefined): boolean => !label || !!x.facets?.includes(label);
export const sameLabels = (a: readonly string[] = [], b: readonly string[] = []): boolean => a.length === b.length && a.every((x) => b.includes(x));
/** does a label fit what is being typed? (nothing typed = every label) */
export const labelMatches = (label: string, typed: string): boolean => key(label).includes(key(typed));

/**
 * Does a selection's label filter let this one in? No label picked = everything. `assumptionsByLabel` false: the pack was saved when an
 * assumption could carry no label, so one without a label still comes; one she has labelled since is chosen by it.
 */
export const labelLets = (o: { facets?: string[]; assumption?: boolean }, picked: ReadonlySet<string>, assumptionsByLabel = true): boolean =>
  !picked.size || (o.facets ?? []).some((f) => picked.has(f)) || (!assumptionsByLabel && !!o.assumption && !o.facets?.length);
