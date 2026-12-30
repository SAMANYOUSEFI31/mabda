/**
 * Built outputs (deliverables).
 * Part of the Repo (server/db/repo/index.ts): the methods are mixed into `Repo`, so `this` is the whole Repo and every
 * call and every transaction behaves exactly as when it was one class. See docs/current/engineering/architecture.md → «نقشهٔ پوشه‌ها».
 */
import type { Repo } from './index.ts';
import { among, Scope, claimId } from './shared.ts';
import type { AnsweredChange, GeneratedDeliverable } from '../../../src/types/index.ts';
import type { PackRequest } from '../../../src/core/contract.ts';
import { textOf } from '../../../src/core/outputText.ts';
import { outputVersion } from './textVersions.ts';
import { LABELS_PER_ITEM, cleanLabel } from '../../../src/core/labels.ts';

/** «بخش و برچسب» of an output: ids as they are (a section that is gone is left out when it is read), labels cleaned like everywhere */
const cleanList = (v: unknown, clean: (x: string) => string, max: number): string[] | undefined =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string').map(clean).filter(Boolean))].slice(0, max) : undefined;

/** «هنوز درست است»: only well-formed answers are kept, the latest ones (one per change she answered; 200 is far past a real output) */
const cleanAnswers = (v: unknown): AnsweredChange[] =>
  Array.isArray(v) ? v.filter((x): x is AnsweredChange => !!x && Array.isArray(x.ids) && x.ids.every((i: unknown) => typeof i === 'string') && typeof x.state === 'string').map(({ ids, state }) => ({ ids, state })).slice(-200) : [];

export const deliverablesMethods = {
  /** `madeFrom` and `askedAt` are always read from the request's record, so a copy that was ever stored with the output never counts */
  withOrigins(this: Repo, s: Scope, dels: GeneratedDeliverable[]): GeneratedDeliverable[] {
    const origin = new Map<string, Pick<GeneratedDeliverable, 'madeFrom' | 'askedAt'>>();
    const packs = [...new Set(dels.flatMap((d) => d.sourcePackId ?? []))];
    if (packs.length) {
      const some = among('id', packs.length > 100 ? undefined : packs);
      for (const r of this.db.prepare(`SELECT id, request, created_at FROM context_packs WHERE workspace_id = ? AND user_id = ?${some.sql}`).all(s.workspaceId, s.userId, ...some.args) as Array<{ id: string; request: string | null; created_at: string }>) {
        origin.set(r.id, { askedAt: r.created_at });
        if (r.request) try {
          const q = JSON.parse(r.request) as Partial<PackRequest> | null;
          if (Array.isArray(q?.scopeNodeIds)) origin.set(r.id, { askedAt: r.created_at, madeFrom: { nodeIds: q.scopeNodeIds, ...(q.facets?.length ? { facets: q.facets } : {}) } });
        } catch { /* a record that cannot be read says nothing */ }
      }
    }
    const versions = this.countTextVersions(s, 'output', dels.length > 100 ? undefined : dels.map((d) => d.id));
    return dels.map(({ madeFrom: _stored, askedAt: _copied, ...d }) => { const from = d.sourcePackId ? origin.get(d.sourcePackId) : undefined; return this.withVersionCount(from ? { ...d, ...from } : d, versions); });
  },

  listDeliverables(this: Repo, s: Scope, ids?: string[]): GeneratedDeliverable[] {
    const some = among('id', ids);
    return this.once(s, 'deliverables', ids, () => this.withOrigins(s, (this.db.prepare(`SELECT data FROM deliverables WHERE workspace_id = ? AND user_id = ?${some.sql} ORDER BY created_at DESC, id`).all(s.workspaceId, s.userId, ...some.args) as Array<{ data: string }>).map((r) => JSON.parse(r.data))));
  },

  getDeliverable(this: Repo, s: Scope, id: string): GeneratedDeliverable | undefined {
    const r = this.db.prepare('SELECT data FROM deliverables WHERE id = ? AND workspace_id = ? AND user_id = ?').get(id, s.workspaceId, s.userId) as { data: string } | undefined;
    return r ? this.withOrigins(s, [JSON.parse(r.data)])[0] : undefined;
  },

  outputBasisVersions(this: Repo, s: Scope, d: GeneratedDeliverable) {
    const refs = d.usedContext ?? [];
    if (!refs.length) return [];
    const scope = among('v.object_id', [...new Set(refs.map((ref) => ref.id))]);
    const rows = this.db.prepare(`SELECT v.object_id AS id, v.version, v.title, v.content FROM context_object_versions v
      JOIN context_objects o ON o.id = v.object_id AND o.workspace_id = v.workspace_id AND o.user_id = v.user_id
      WHERE v.workspace_id = ? AND v.user_id = ? AND COALESCE(o.sample, 0) = 0${scope.sql}`)
      .all(s.workspaceId, s.userId, ...scope.args) as Array<{ id: string; version: number; title: string; content: string }>;
    const saved = new Map(rows.map((row) => [`${row.id}:${row.version}`, row]));
    return refs.flatMap((ref) => saved.get(`${ref.id}:${ref.version}`) ?? []);
  },

  saveDeliverable(this: Repo, s: Scope, d: GeneratedDeliverable): GeneratedDeliverable {
    this.assertWorkspace(s);
    claimId(this.db, 'deliverables', d.id, s);
    const cur = this.getDeliverable(s, d.id);
    const archivedAt = cur?.archivedAt;
    const { madeFrom: _derived, askedAt: _copied, earlierTexts: _counted, nodeIds: n, facets: f, stillRight: r, ...rest } = d;
    const stillRight = cleanAnswers(r);
    const nodeIds = cleanList(n, (x) => x, 40), facets = cleanList(f, cleanLabel, LABELS_PER_ITEM);
    const existingSections = new Set(cur?.nodeIds);
    const localSections = new Set(this.listNodes(s).map((node) => node.id));
    for (const id of nodeIds ?? []) if (!existingSections.has(id) && !localSections.has(id)) this.requireNode(s, id);
    const keep: GeneratedDeliverable = { ...rest, ...(nodeIds ? { nodeIds } : {}), ...(facets ? { facets } : {}), ...(stillRight.length ? { stillRight } : {}), workspaceId: s.workspaceId, ...(archivedAt ? { archivedAt } : {}) };
    if (!archivedAt) delete keep.archivedAt;
    // a save that changes its text keeps the one it replaces, with what that text rested on (§۱۱۷); a new name or basis is no new text
    const replaced = cur && cur.content !== d.content ? textOf(cur) : undefined;
    if (replaced && d.content.length > replaced.content.length) this.assertRoom(s.userId, d.content.length); // its growth and the version; a shorter one is always saved
    this.db.transaction(() => {
      if (replaced) this.keepTextVersion(s, 'output', d.id, outputVersion(replaced), d.content);
      this.db.prepare('INSERT INTO deliverables (id, user_id, workspace_id, data, created_at) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data = excluded.data')
        .run(d.id, s.userId, s.workspaceId, JSON.stringify(keep), d.createdAt);
    })();
    return this.withOrigins(s, [keep])[0];
  },
};
