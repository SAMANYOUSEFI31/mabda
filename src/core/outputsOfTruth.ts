/**
 * The way back from a piece of knowledge to the outputs built from it («خروجی‌ها»): for each object, how many live outputs used it
 * directly and how many of those are no longer up to date with it. An output's trace (Context Replay) already says which truths it
 * came from; this is the same fact read from the other end, so the truth's page can say «از این n خروجی ساخته شده». Pure.
 */
import type { ContextObject, GeneratedDeliverable, TreeNode } from '../types';
import { reasonFor } from './impactEngine';
import { placeOf } from './nodeTree';

export interface OutputsOfTruth { count: number; stale: number }

export function outputsByObject(deliverables: GeneratedDeliverable[], objects: ContextObject[], nodes: TreeNode[]): Map<string, OutputsOfTruth> {
  const byId = new Map(objects.map((o) => [o.id, o]));
  const place = (nodeId: string) => placeOf(nodes, nodeId);
  const out = new Map<string, OutputsOfTruth>();
  for (const d of deliverables) {
    if (d.archivedAt) continue;
    for (const used of d.usedContext ?? []) {
      const row = out.get(used.id) ?? { count: 0, stale: 0 };
      row.count += 1;
      if (reasonFor(used, byId, place)) row.stale += 1;
      out.set(used.id, row);
    }
  }
  return out;
}

/** how many of the truths an output rests on go into a thought about it as «دربارهٔ» chips (the rest are one tap away in its trail) */
const ABOUT_CAP = 3;

export interface ThoughtSeed { nodeId?: string; initialText: string; initialAbout: Array<{ kind: 'object'; id: string; label: string }> }

/**
 * The way from an output to a thought: a thought about THIS output, already tied to the truths it is about. Those are the ones that
 * changed since it was built (`staleObjectIds`, resolved to what they are now) when it is out of date, otherwise the first
 * truths it used. The thought lands in the section of the first one. A thought's «about» is a truth or a section, never an output,
 * so the output is named in the text and the truths carry the link. Pure.
 */
export function thoughtSeedFromOutput(d: Pick<GeneratedDeliverable, 'title' | 'usedContext'>, objects: ContextObject[], staleObjectIds: string[] = []): ThoughtSeed {
  const byId = new Map(objects.map((o) => [o.id, o]));
  const pick = (ids: string[]) => {
    const seen = new Set<string>(); const out: ContextObject[] = [];
    for (const id of ids) { const o = byId.get(id); if (o && !seen.has(o.id)) { seen.add(o.id); out.push(o); } }
    return out.slice(0, ABOUT_CAP);
  };
  const about = pick(staleObjectIds).length ? pick(staleObjectIds) : pick((d.usedContext ?? []).map((u) => u.id));
  return { nodeId: about[0]?.nodeId, initialText: `دربارهٔ خروجی «${d.title}»: `, initialAbout: about.map((o) => ({ kind: 'object' as const, id: o.id, label: o.title })) };
}
