import type { Repo, Scope } from './repo.ts';
import { defaultNodeId } from '../../src/core/nodeTree.ts';

/**
 * Where knowledge goes back to: its own section if it still lives; else the nearest section above it that still lives
 * (the parents are read from the removal records); only when nothing is known, the first section.
 */
export function restoreTarget(repo: Repo, s: Scope, nodeId: string): string {
  const nodes = repo.listNodes(s);
  const live = new Set(nodes.map((n) => n.id));
  if (live.has(nodeId)) return nodeId;
  const parentOf = new Map<string, string | undefined>();
  for (const r of repo.db.prepare("SELECT payload FROM removal_batches WHERE workspace_id = ? AND user_id = ? AND kind = 'node' ORDER BY created_at DESC").all(s.workspaceId, s.userId) as Array<{ payload: string }>) {
    try { for (const n of (JSON.parse(r.payload) as { nodes?: Array<{ id: string; parentId?: string }> }).nodes ?? []) if (!parentOf.has(n.id)) parentOf.set(n.id, n.parentId); } catch { /* an unreadable old record says nothing */ }
  }
  const seen = new Set<string>();
  let cur: string | undefined = nodeId;
  while (cur && !live.has(cur) && !seen.has(cur)) { seen.add(cur); cur = parentOf.get(cur); }
  return cur && live.has(cur) ? cur : defaultNodeId(nodes);
}
