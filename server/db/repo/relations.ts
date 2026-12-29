/**
 * depends_on, overrides and the other relations between knowledge objects.
 * Part of the Repo (server/db/repo/index.ts): the methods are mixed into `Repo`, so `this` is the whole Repo and every
 * call and every transaction behaves exactly as when it was one class. See docs/current/engineering/architecture.md → «نقشهٔ پوشه‌ها».
 */
import { sayThought } from '../thoughtRow.ts';
import type { Repo } from './index.ts';
import { among, ChangeMeta, RepoError, Scope, newId, now } from './shared.ts';
import { WAITED_KINDS } from '../../../src/core/openDecisions.ts';
import { LIMITS, restsOnLimitMessage } from '../../../src/core/limits.ts';
import { overrideProblem } from '../../../src/core/effectiveContext.ts';
import type { ContextChange, ContextRelationship } from '../../../src/types/index.ts';

/** `overrides` in the log means «from today this holds» (outputs are judged by it: impactEngine). What is recorded on a proposal holds nowhere
 *  yet, so it is logged under its own name; its approval writes the other (noteExceptionsTurn) */
const exceptionLog = (status: string, have: string[], want: string[]) => {
  const field = status === 'Proposed' ? 'overridesWaiting' : 'overrides';
  return { before: { [field]: have }, after: { [field]: want } };
};

export const relationsMethods = {
  importRelationship(this: Repo, s: Scope, r: ContextRelationship) {
    this.db.prepare('INSERT OR IGNORE INTO context_relationships (id, user_id, workspace_id, source_id, target_id, type, created_at) VALUES (?,?,?,?,?,?,?)')
      .run(r.id, s.userId, s.workspaceId, r.sourceId, r.targetId, r.type, r.createdAt);
  },

  dependenciesOf(this: Repo, s: Scope, objectId: string): string[] {
    return this.listRelationships(s).filter((r) => r.type === 'depends_on' && r.sourceId === objectId).map((r) => r.targetId);
  },

  /**
   * Replaces what `objectId` depends on. Cycles are allowed (a «concurrent decision»); a self-dependency is not. Either end may be an open
   * thought (decisions §۱۱۴): an open decision rests on an item, a question or another open decision by the very same relation.
   */
  /** what a new item is tied to, said in the act that makes it: what it rests on (besides what it already does) and what rests on it */
  tieNew(this: Repo, s: Scope, id: string, said: { dependsOn?: unknown; affects?: unknown }, meta?: ChangeMeta): void {
    const ids = (x: unknown) => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : []);
    const rests = ids(said.dependsOn);
    if (rests.length) this.setDependencies(s, id, [...this.dependenciesOf(s, id), ...rests], meta);
    for (const other of new Set(ids(said.affects))) this.setDependencies(s, other, [...this.dependenciesOf(s, other), id], meta);
  },
  setDependencies(this: Repo, s: Scope, objectId: string, dependsOn: string[], meta?: ChangeMeta): { relationships: ContextRelationship[]; change?: ContextChange } {
    const o = this.getObject(s, objectId);
    const thought = o ? undefined : this.getThought(s, objectId);
    if (!o && !thought) throw new RepoError('not_found', 'Context پیدا نشد.');
    if (thought && thought.status !== 'open') throw new RepoError('invalid', 'این فکر بسته شده است.');
    const have = this.dependenciesOf(s, objectId).sort();
    const want = [...new Set(dependsOn)].sort();
    if (thought && thought.kind !== 'open_decision' && want.some((id) => !have.includes(id))) throw new RepoError('invalid', 'فقط یک تصمیم باز می‌تواند به چیز دیگری تکیه کند.');
    if (want.length > LIMITS.restsOn) throw new RepoError('invalid', restsOnLimitMessage());
    for (const id of want) {
      if (id === objectId) throw new RepoError('invalid', 'یک مورد نمی‌تواند به خودش وابسته باشد.');
      if (have.includes(id)) continue; // what is already there is only kept
      const t = this.getObject(s, id);
      const waited = t ? undefined : this.getThought(s, id);
      if (waited && waited.status === 'open' && waited.kind && WAITED_KINDS.includes(waited.kind)) continue;
      if (!t) throw new RepoError('not_found', 'یکی از مورد‌های وابستگی پیدا نشد.');
      if (t.status === 'Superseded' || t.status === 'Archived') throw new RepoError('invalid', 'به مورد جایگزین‌شده یا بایگانی‌شده نمی‌شود وابسته شد.');
    }
    if (have.join('|') === want.join('|')) return { relationships: this.listRelationships(s) };
    this.db.transaction(() => {
      // only the ones she sees: a relation to a closed thought is kept, so opening that thought again gives it back
      const del = this.db.prepare("DELETE FROM context_relationships WHERE workspace_id = ? AND user_id = ? AND type = 'depends_on' AND source_id = ? AND target_id = ?");
      for (const id of have) del.run(s.workspaceId, s.userId, objectId, id);
      const t = now();
      for (const id of want) this.db.prepare('INSERT INTO context_relationships (id, user_id, workspace_id, source_id, target_id, type, created_at) VALUES (?,?,?,?,?,?,?)').run(newId('rel'), s.userId, s.workspaceId, objectId, id, 'depends_on', t);
      if (o) this.recordChange(s, { objectId, fromVersion: o.version, toVersion: o.version, kind: 'edited', meta, before: { dependsOn: have }, after: { dependsOn: want } });
      else sayThought(this.db, s, objectId, { event: 'rests_on', before: JSON.stringify(have), after: JSON.stringify(want) }, t);
    })();
    if (!o) return { relationships: this.listRelationships(s) };
    const all = this.listChanges(s, { objectId });
    return { relationships: this.listRelationships(s), change: all[all.length - 1] };
  },

  overridesOf(this: Repo, s: Scope, objectId: string): string[] {
    return this.listRelationships(s).filter((r) => r.type === 'overrides' && r.sourceId === objectId).map((r) => r.targetId);
  },

  /** A branch can override an ancestor or a global target. The required reason lives in the Change. On a proposal it is recorded and waits:
   *  it holds from that one's approval, which is its approval too (§۱۳۴) */
  setOverride(this: Repo, s: Scope, byId: string, targetId: string, meta?: ChangeMeta): { relationships: ContextRelationship[]; change?: ContextChange } {
    const by = this.getObject(s, byId), target = this.getObject(s, targetId);
    const problem = overrideProblem(by, target, this.listNodes(s));
    if (problem) throw new RepoError('invalid', problem);
    if (by!.status === 'Superseded' || by!.status === 'Archived' || target!.status === 'Superseded' || target!.status === 'Archived') throw new RepoError('invalid', 'مورد جایگزین‌شده یا بایگانی‌شده را نمی‌شود کنار گذاشت یا جایگزین کرد.');
    if (!meta?.reason?.trim()) throw new RepoError('invalid', 'برای کنار گذاشتن یک خط قرمز یا تصمیم، دلیل لازم است.');
    const have = this.overridesOf(s, byId).sort();
    if (have.includes(targetId)) return { relationships: this.listRelationships(s) };
    const want = [...have, targetId].sort();
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO context_relationships (id, user_id, workspace_id, source_id, target_id, type, created_at) VALUES (?,?,?,?,?,?,?)').run(newId('rel'), s.userId, s.workspaceId, byId, targetId, 'overrides', now());
      this.recordChange(s, { objectId: byId, fromVersion: by!.version, toVersion: by!.version, kind: 'edited', meta, ...exceptionLog(by!.status, have, want) });
    })();
    const all = this.listChanges(s, { objectId: byId });
    return { relationships: this.listRelationships(s), change: all[all.length - 1] };
  },

  /** a proposal's exceptions hold from its approval (decisions §۱۲۸): the log says it that day, so the history and the outputs that
   *  used the item set aside both see it; taking the approval back is said the same way */
  noteExceptionsTurn(this: Repo, s: Scope, id: string, version: number, from: string, to: string) {
    if ((from !== 'Proposed' || to !== 'Confirmed') && (from !== 'Confirmed' || to !== 'Proposed')) return;
    const nodes = this.listNodes(s), by = this.getObject(s, id);
    const set = this.overridesOf(s, id).filter((t) => !overrideProblem(by ?? undefined, this.getObject(s, t) ?? undefined, nodes)).sort();
    if (!set.length) return;
    const on = to === 'Confirmed';
    this.recordChange(s, { objectId: id, fromVersion: version, toVersion: version, kind: 'edited', before: { overrides: on ? [] : set }, after: { overrides: on ? set : [] } });
  },

  removeOverride(this: Repo, s: Scope, byId: string, targetId: string, meta?: ChangeMeta): { relationships: ContextRelationship[] } {
    const by = this.getObject(s, byId);
    if (!by) throw new RepoError('not_found', 'Context پیدا نشد.');
    const have = this.overridesOf(s, byId).sort();
    if (!have.includes(targetId)) return { relationships: this.listRelationships(s) };
    this.db.transaction(() => {
      this.db.prepare("DELETE FROM context_relationships WHERE workspace_id = ? AND user_id = ? AND type = 'overrides' AND source_id = ? AND target_id = ?").run(s.workspaceId, s.userId, byId, targetId);
      this.recordChange(s, { objectId: byId, fromVersion: by.version, toVersion: by.version, kind: 'edited', meta, ...exceptionLog(by.status, have, have.filter((x) => x !== targetId)) });
    })();
    return { relationships: this.listRelationships(s) };
  },

  /** when an object is replaced, whatever rested on it (and whatever it rested on) now points at the replacement too; old edges stay as history */
  carryDependencies(this: Repo, s: Scope, fromId: string, toId: string) {
    const t = now();
    const rels = this.listRelationships(s).filter((r) => r.type === 'depends_on');
    const has = new Set(rels.map((r) => `${r.sourceId}>${r.targetId}`));
    const add = (a: string, b: string) => {
      if (a === b || has.has(`${a}>${b}`)) return;
      has.add(`${a}>${b}`);
      this.db.prepare('INSERT INTO context_relationships (id, user_id, workspace_id, source_id, target_id, type, created_at) VALUES (?,?,?,?,?,?,?)').run(newId('rel'), s.userId, s.workspaceId, a, b, 'depends_on', t);
    };
    for (const r of rels) {
      if (r.targetId === fromId) add(r.sourceId, toId);
      if (r.sourceId === fromId) add(toId, r.targetId);
    }
    // CORE-09: exceptions («این‌جا به کار نرود») follow the new version too, so replacing a red line does not silently switch it
    // back on in the sub-section that was excepted. Only where the exception still makes sense (overrideProblem: the excepting
    // item must sit below a position-reach target, or in another node for a global target); invalid edges are not invented.
    const nodes = this.listNodes(s);
    const exc = this.listRelationships(s).filter((r) => r.type === 'overrides');
    const hasExc = new Set(exc.map((r) => `${r.sourceId}>${r.targetId}`));
    const addExc = (by: string, target: string) => {
      if (by === target || hasExc.has(`${by}>${target}`)) return;
      if (overrideProblem(this.getObject(s, by) ?? undefined, this.getObject(s, target) ?? undefined, nodes)) return;
      hasExc.add(`${by}>${target}`);
      this.db.prepare('INSERT INTO context_relationships (id, user_id, workspace_id, source_id, target_id, type, created_at) VALUES (?,?,?,?,?,?,?)').run(newId('rel'), s.userId, s.workspaceId, by, target, 'overrides', t);
    };
    for (const r of exc) {
      if (r.targetId === fromId) addExc(r.sourceId, toId);
      if (r.sourceId === fromId) addExc(toId, r.targetId);
    }
  },

  /** the living relations: one whose end is a closed thought stays stored (reopening gives it back) and is read by nobody meanwhile */
  listRelationships(this: Repo, s: Scope, ids?: string[]): ContextRelationship[] {
    const some = among('id', ids);
    return this.once(s, 'relationships', ids, () => (this.db.prepare(`SELECT * FROM context_relationships r WHERE workspace_id = ? AND user_id = ?${some.sql} AND NOT EXISTS (SELECT 1 FROM thoughts t WHERE t.id IN (r.source_id, r.target_id) AND t.status = 'resolved') ORDER BY created_at, rowid`).all(s.workspaceId, s.userId, ...some.args) as Array<Record<string, unknown>>)
      .map((r) => ({ id: r.id as string, sourceId: r.source_id as string, targetId: r.target_id as string, type: r.type as ContextRelationship['type'], createdAt: r.created_at as string })));
  },
};
