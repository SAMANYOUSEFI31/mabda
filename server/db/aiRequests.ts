import { LIMITS, thoughtsPerRequestMessage } from '../../src/core/limits.ts';
import { buildAiRequest } from '../../src/core/aiRequest.ts';
import { needsReview } from '../../src/core/decisionGraph.ts';
import type { AiRequestResult, RequestKind } from '../../src/core/aiRequest.ts';
import { RepoError } from './repo.ts';
import type { Repo, Scope } from './repo.ts';

export interface AiRequestOptions {
  kind: RequestKind;
  request: string;
  scopeNodeId?: string;
  /** several sections (a saved request); `scopeNodeId` is the same for one */
  scopeNodeIds?: string[];
  /** the sub-sections of the picked sections are read too (default: yes — the same rule as the node chat) */
  withChildren?: boolean;
  /** a saved pack's dimensions, when the request starts from it */
  facets?: string[];
  /** false for a saved request older than labels on assumptions (types `PackSelection.assumptionsByLabel`) */
  assumptionsByLabel?: boolean;
  tokenBudget?: number;
  extraIds?: string[];
  /** taken off by hand (core/aiRequest.ts `excludeIds`) */
  excludeIds?: string[];
  /** only what she chose (core/aiRequest.ts `only`) */
  only?: boolean;
  focusObjectId?: string;
  thoughtIds?: string[];
  packId?: string;
}

/**
 * «درخواست برای AI», resolved NOW from the repo: objects come from `repo.listObjects` (samples are not there), so the UI
 * preview, the copy button and a saved request all show the same text (src/core/aiRequest.ts).
 */
export function renderAiRequest(repo: Repo, s: Scope, o: AiRequestOptions, now: Date): AiRequestResult {
  const ws = repo.getWorkspace(s.userId, s.workspaceId);
  const nodes = repo.listNodes(s);
  const objects = repo.engineObjects(s);
  const thoughtIds = [...new Set(o.thoughtIds ?? [])];
  if (thoughtIds.length > LIMITS.thoughtsPerRequest) throw new RepoError('invalid', thoughtsPerRequestMessage());
  const availableThoughts = repo.listThoughts(s).filter((t) => thoughtIds.includes(t.id));
  if (availableThoughts.length !== thoughtIds.length) throw new RepoError('invalid', 'یکی از فکرهای انتخاب‌شده دیگر باز نیست یا پیدا نشد؛ فهرست را تازه کن.');
  const scopeNodeIds = [...new Set([...(o.scopeNodeIds ?? []), ...(o.scopeNodeId ? [o.scopeNodeId] : [])])]; // a section that is gone is said, never dropped (core/packScope.ts)
  const relationships = repo.listRelationships(s), changes = repo.listChanges(s);
  return buildAiRequest({
    kind: o.kind, request: o.request, scopeNodeIds, withChildren: o.withChildren ?? true, facets: o.facets, assumptionsByLabel: o.assumptionsByLabel, tokenBudget: o.tokenBudget, workspaceName: ws?.name ?? '', nodes, objects,
    relationships, now, extraIds: o.extraIds, excludeIds: o.excludeIds, only: o.only, focusObjectId: o.focusObjectId, packId: o.packId,
    reviews: new Set(needsReview(objects, relationships, changes).keys()), // «قدیمی» by the one definition (decisionGraph.ts): never sent as fact
    thoughts: availableThoughts.map(({ id, kind, text, nodeId }) => ({ id, kind, text, nodeId })),
    changes: o.kind === 'change_review' ? changes : undefined,
    metrics: { metrics: repo.listMetrics(s), measurements: repo.listMeasurements(s), changes },
  });
}
