/**
 * After a basis item's storage place changes, the effect stays. The sentence names both, from the stored effect, never from the new place.
 * Pure.
 */
import type { ContextObject, TreeNode } from '../types';
import { effectPlacesOf, reachOf } from './effectiveContext';
import { labelOf } from './nodeTree';
import { listNames } from './said';

/** where the item still applies, in the words the rest of the product uses */
export function effectStaySaid(o: Pick<ContextObject, 'nodeId' | 'alsoIn' | 'effectNodeIds' | 'type' | 'reach'>, nodes: TreeNode[]): string {
  if (reachOf(o) === 'global') return 'کل فضا';
  const names = effectPlacesOf(o).map((id) => labelOf(nodes, id, '')).filter(Boolean);
  if (!names.length) return 'همان دامنهٔ قبلی';
  return names.length === 1 ? `${listNames(names)} و زیربخش‌های آن` : `${listNames(names)} و زیربخش‌هایشان`;
}

/** the short news after a successful move of one item: the new place, and the effect that did not move with it */
export function movedKeepEffect(toLabel: string, effect: string): string {
  return `محل نگهداری به ${toLabel} منتقل شد؛ دامنهٔ اثر همچنان ${effect} است.`;
}
