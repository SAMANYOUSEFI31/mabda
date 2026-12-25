/**
 * The red lines in force where something is being written or approved (decisions §۹۵). The product cannot judge meaning (§۷۳), so
 * it shows the person every line that applies and lets her judge; the contradiction rule only points at the ones it can prove.
 * Pure. One answer for the form, the options of an open decision and a proposal's card.
 */

import type { ContextObject, ContextRelationship, TreeNode } from '../types';
import { detectContradictions } from './contextEngine';
import { effectiveFor, inForce } from './effectiveContext';
import type { EffectiveItem } from './effectiveContext';

/** every red line in force at any of these sections, nearest first, each once. One waiting for a second look is still in force;
 *  a proposed one is not yet, and an untouched example of ours never is */
export function governingRedLines(places: string[], objects: ContextObject[], nodes: TreeNode[], relationships: ContextRelationship[], now: Date | string | number, exceptId?: string): EffectiveItem[] {
  const seen = new Set<string>(exceptId ? [exceptId] : []);
  const out: EffectiveItem[] = [];
  for (const place of places) {
    for (const i of inForce(effectiveFor(place, objects, nodes, relationships, now))) {
      const o = i.object;
      if (o.type !== 'Constraint' || o.sample || (o.status !== 'Confirmed' && o.status !== 'Needs Review') || seen.has(o.id)) continue;
      seen.add(o.id);
      out.push(i);
    }
  }
  return out;
}

/** the ones among `lines` that this text provably says the opposite of, with the rule's own reason. Finding none proves nothing */
export function brokenRedLines(text: Pick<ContextObject, 'type' | 'title' | 'content' | 'nodeId'>, lines: EffectiveItem[]): Array<{ constraint: ContextObject; reason: string }> {
  if (!lines.length || !text.content.trim()) return [];
  const probe = { id: '__probe__', workspaceId: '', status: 'Confirmed', provenance: 'User Input', version: 1, createdAt: '', updatedAt: '', ...text } as ContextObject;
  const out = new Map<string, { constraint: ContextObject; reason: string }>();
  for (const c of detectContradictions([probe, ...lines.map((l) => l.object)])) {
    const other = c.itemA.id === probe.id ? c.itemB : c.itemB.id === probe.id ? c.itemA : undefined;
    if (other && !out.has(other.id)) out.set(other.id, { constraint: other, reason: c.reason });
  }
  return [...out.values()];
}
