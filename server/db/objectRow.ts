/**
 * The one writer of an item's row (decisions §۱۳۹). A change says, in the same call, what the item's change log tells about it, or why it
 * tells nothing, and what always goes with it is done here and not remembered by each caller: a new version keeps its text, and an item
 * that is approved (or becomes a proposal again) says which red lines it sets aside now. `scripts/writers.test.ts` keeps every other
 * file from writing this table.
 */
import { storedStatus, readStatus, isPastStatus } from '../../src/core/contextStatus.ts';
import type { ContextObject, ContextState } from '../../src/types/index.ts';
import type { Repo, Scope } from './repo.ts';
import { RepoError } from './repo/shared.ts';
import { effectPlacesOf, placesOf, proposalHasScope } from '../../src/core/effectiveContext.ts';
import { restoreTarget } from './restoreTarget.ts';

/** what the change log says; `quiet` = it says nothing, and why */
export type ObjectChange = Omit<Parameters<Repo['recordChange']>[1], 'objectId'>;
export type ObjectSaid = ObjectChange | ObjectChange[] | { quiet: string };

type Fields = Pick<ContextObject, 'type' | 'provenance' | 'title' | 'content' | 'nodeId' | 'version' | 'updatedAt'>
  & { [K in 'supersededById' | 'source' | 'slotKey' | 'reach' | 'effectNodeIds' | 'validUntil' | 'assumption' | 'reviewBy' | 'record' | 'facets' | 'sample' | 'examples' | 'draft' | 'observedOn' | 'alsoIn']: ContextObject[K] | null };
/** the columns a change may set; a name that is absent is left as it is, `null` or `undefined` empties it. `status` is the stored one */
export type ObjectSet = Partial<Fields> & { status?: ContextState };
const COLUMN: Record<keyof Fields | 'status', string> = {
  type: 'type', status: 'status', provenance: 'provenance', title: 'title', content: 'content', nodeId: 'node_id', supersededById: 'superseded_by_id',
  version: 'version', updatedAt: 'updated_at', source: 'source', slotKey: 'slot_key', reach: 'reach', validUntil: 'valid_until', assumption: 'assumption',
  reviewBy: 'review_by', record: 'decision_record', facets: 'facets', sample: 'sample', examples: 'examples', draft: 'draft', observedOn: 'observed_on', alsoIn: 'also_in', effectNodeIds: 'effect_nodes',
};
const stored = (v: unknown): unknown => (v === true ? 1 : v === false || v === undefined ? null : v !== null && typeof v === 'object' ? JSON.stringify(v) : v);


/** change an item's row and say so in its log, as one unit */
export function changeObject(repo: Repo, s: Scope, id: string, asked: ObjectSet, said: ObjectSaid): void {
  repo.transaction(() => {
    const placement = asked.nodeId !== undefined || 'alsoIn' in asked;
    const was = asked.status !== undefined || asked.version !== undefined || placement ? repo.getObjectAny(s, id) : undefined;
    // an item kept as history stays with the section it was in, also when that section is gone; on every way back it needs one that
    // stands («برگردان» shows the same place beforehand: restoreTarget)
    const back = was && isPastStatus(was.status) && asked.status !== undefined && !isPastStatus(asked.status) ? was : undefined;
    const home = back?.nodeId ? restoreTarget(repo, s, asked.nodeId ?? back.nodeId) : undefined;
    const moved = was && home !== undefined && home !== (asked.nodeId ?? was.nodeId);
    const set: ObjectSet = moved ? { ...asked, nodeId: home } : { ...asked };
    // its effect comes back the same way (§۱۹۵): what pointed at its own gone section goes with it, the rest to the nearest one that stands
    const effectWas = back && (asked.effectNodeIds ?? effectPlacesOf(back));
    const effectIs = effectWas && [...new Set(effectWas.map((p) => { const at = restoreTarget(repo, s, p); return at !== p && p === back.nodeId ? home ?? at : at; }))];
    const reanchored = !!effectIs && JSON.stringify(effectIs) !== JSON.stringify(effectWas);
    if (reanchored) set.effectNodeIds = effectIs;
    if (was && was.effectNodeIds === undefined && set.effectNodeIds === undefined && (
      (set.nodeId !== undefined && set.nodeId !== was.nodeId) ||
      ('alsoIn' in set && JSON.stringify(set.alsoIn ?? []) !== JSON.stringify(was.alsoIn ?? []))
    )) set.effectNodeIds = placesOf(was);
    if (was?.status === 'Proposed' && readStatus(set.status).status === 'Confirmed') {
      const next = { ...was, ...set, reach: 'reach' in set ? set.reach ?? undefined : was.reach, effectNodeIds: 'effectNodeIds' in set ? set.effectNodeIds ?? undefined : was.effectNodeIds };
      if (!next.nodeId) throw new RepoError('invalid', 'برای تأیید، بخش نگهداری را انتخاب کن.');
      repo.requireNode(s, next.nodeId);
      const existing = new Set(repo.listNodes(s).map((n) => n.id));
      if (!proposalHasScope(next) || (next.reach !== 'global' && next.effectNodeIds?.some((id) => !existing.has(id)))) {
        throw new RepoError('invalid', 'برای تأیید، دامنهٔ اثر را انتخاب کن.');
      }
    }
    const names = Object.keys(set) as Array<keyof ObjectSet>;
    repo.db.prepare(`UPDATE context_objects SET ${names.map((k) => `${COLUMN[k]} = ?`).join(', ')} WHERE id = ? AND workspace_id = ? AND user_id = ?`)
      .run(...names.map((k) => stored(set[k])), id, s.workspaceId, s.userId);
    const is = was && repo.getObjectAny(s, id);
    if (was && is && is.version !== was.version) repo.snapshot(s, is, is.updatedAt);
    if ('quiet' in said) return;
    for (const c of [said].flat()) {
      const returned = c.after?.status !== undefined;
      repo.recordChange(s, { objectId: id, ...c, ...(returned && (moved || reanchored) ? {
        before: { ...c.before, ...(moved ? { nodeId: was.nodeId } : {}), ...(reanchored ? { effectNodeIds: effectWas } : {}) },
        after: { ...c.after, ...(moved ? { nodeId: home } : {}), ...(reanchored ? { effectNodeIds: effectIs } : {}) },
      } : {}) });
      if (was && is && c.after?.status !== undefined) repo.noteExceptionsTurn(s, id, was.version, was.status, is.status);
    }
  });
}

/** a new item with its first text; who made it and why is the caller's Change (made, brought in, put in place of another) */
export function addObject(repo: Repo, s: Scope, o: ContextObject): void {
  const row: ObjectSet = { type: o.type, status: storedStatus(o), provenance: o.provenance, title: o.title, content: o.content, nodeId: o.nodeId, supersededById: o.supersededById, updatedAt: o.updatedAt, version: o.version, source: o.source, slotKey: o.slotKey, reach: o.reach, effectNodeIds: o.effectNodeIds, validUntil: o.validUntil, assumption: o.assumption, reviewBy: o.reviewBy, record: o.record, facets: o.facets, sample: o.sample, examples: o.examples, draft: o.draft ?? o.heldDraft, observedOn: o.observedOn, alsoIn: o.alsoIn?.length ? o.alsoIn : null };
  const names = Object.keys(row) as Array<keyof ObjectSet>;
  repo.db.prepare(`INSERT INTO context_objects (id, user_id, workspace_id, created_at, ${names.map((k) => COLUMN[k]).join(', ')}) VALUES (?,?,?,?${',?'.repeat(names.length)})`)
    .run(o.id, s.userId, s.workspaceId, o.createdAt, ...names.map((k) => stored(row[k])));
  repo.snapshot(s, o, o.createdAt);
}

