/**
 * The output a text of «افزودن» becomes, the same from the one box and from a row of the review (decisions §۱۸۶, §۱۸۷). Its origin holds only
 * what was done: the request it was recorded as the answer of, or the file whose text was opened. A text she wrote or pasted has none, and
 * nothing is said about where it is from. Pure.
 */
import type { GeneratedDeliverable, UsedContextRef } from '../types';
import type { BoundRequest } from './addDraft';
import { withVersion } from './outputText';

export interface OutputWords { id: string; wid: string; title: string; content: string; nodeId?: string; facets?: string[]; file?: string; /** the items that stood beside it in a «نشست» */ basis?: UsedContextRef[]; at: string }
export function outputFrom(w: OutputWords, bound?: BoundRequest, target?: GeneratedDeliverable): GeneratedDeliverable {
  const origin = bound?.packId ? { source: { kind: 'paste' as const, label: bound.packTitle ?? undefined, at: w.at }, sourcePackId: bound.packId }
    : w.file ? { source: { kind: 'file' as const, label: w.file, at: w.at } } : {};
  // «درخواست دوباره»: another text on the same output; nothing said or cut from the text before it comes along (core/outputText.ts)
  if (target) return { ...withVersion(target, { content: w.content, output: { usedContext: bound?.usedContext ?? [], createdAt: target.createdAt, ...origin } }), rebuildCount: (target.rebuildCount ?? 0) + 1 };
  const spec = bound?.packDeliverableId && bound.packSpecId;
  return {
    id: w.id, workspaceId: w.wid, workstreamId: spec ? bound!.packSpecId! : 'external', deliverableId: spec ? bound!.packDeliverableId! : w.id, title: w.title, content: w.content,
    executionMode: 'auto', usedContext: w.basis ?? bound?.usedContext ?? [],
    // an answer belongs where its request was for (core/outputPlace.ts), unless she says a section
    ...(w.nodeId || !bound?.packId ? { nodeIds: w.nodeId ? [w.nodeId] : [] } : {}),
    ...(w.facets?.length ? { facets: w.facets } : {}), rebuildCount: 0, createdAt: w.at, ...origin,
  };
}
