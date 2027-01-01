/**
 * Knowledge (Context Objects): versions, drafts, samples, supersede, outcome, the impact each write reports.
 * Part of the Repo (server/db/repo/index.ts): the methods are mixed into `Repo`, so `this` is the whole Repo and every
 * call and every transaction behaves exactly as when it was one class. See docs/current/engineering/architecture.md → «نقشهٔ پوشه‌ها».
 */
import { readStatus, storedStatus } from '../../../src/core/contextStatus.ts';
import { addObject, changeObject } from '../objectRow.ts';
import type { Repo } from './index.ts';
import { withAssumptions } from '../../../src/core/assumptions.ts';
import { among, CONTEXT_TYPES, observedFields, ChangeMeta, ImpactResult, ObjectInput, RepoError, Scope, cleanAlsoIn, cleanFacets, newId, now, rowToObject, noAssumption, scopeFields, thinkingFields } from './shared.ts';
import { diffFields, recordSays, statusChangeKind } from '../../../src/core/changeLog.ts';
import { objectLimitMessage } from '../../../src/core/limits.ts';
import { newlyStale, staleOf } from '../../../src/core/impactEngine.ts';
import { needsReview, newlyAsked } from '../../../src/core/decisionGraph.ts';
import type { StaleAsset } from '../../../src/core/impactEngine.ts';
import { resolveNodeId } from '../../../src/core/nodeTree.ts';
import { canHaveExamples, cleanExamples } from '../../../src/core/redlineExamples.ts';
import { reasonAllowed } from '../../../src/core/versionHistory.ts';
import type { ContextChange, ContextObject, ContextType, ExpectationVerdict, GeneratedDeliverable, ObjectDraft, ContextState } from '../../../src/types/index.ts';
import { isSampleNote } from '../sampleIds.ts';
import { guessTitle } from '../../../src/core/knowledgeGuess.ts';
import { toBasis } from '../../../src/core/noteDraft.ts';
import { askAnswer, isAnswer, needsAnswer } from '../../../src/core/answering.ts';
import { holdsQuestion } from '../../../src/core/noteRecord.ts';

export const objectsMethods = {
  setDraft(this: Repo, s: Scope, id: string, draft: ObjectDraft | null) {
    changeObject(this, s, id, { draft }, { quiet: 'the approved text did not change; the draft itself is on the item' });
  },

  /** «تأیید»: the draft REPLACES the text — a normal confirmed edit (version + 1, a milestone in the history, the reason the user gave) */
  approveDraft(this: Repo, s: Scope, id: string, meta?: ChangeMeta): { object: ContextObject; impact: ImpactResult } {
    const cur = this.getObjectAny(s, id);
    if (!cur?.draft) throw new RepoError('not_found', 'پیش‌نویسی برای تأیید نیست.');
    const d = cur.draft;
    // writing the text ends the draft in the same transaction (updateObject)
    return this.updateObject(s, id, { title: d.title, content: d.content, examples: d.examples ?? null }, { ...meta, reason: meta?.reason ?? d.reason });
  },

  /** «رد»: the draft is thrown away; the approved text never changed */
  rejectDraft(this: Repo, s: Scope, id: string): ContextObject {
    const cur = this.getObjectAny(s, id);
    if (!cur?.draft) throw new RepoError('not_found', 'پیش‌نویسی برای رد نیست.');
    this.setDraft(s, id, null);
    return this.getObjectAny(s, id)!;
  },

  /**
   * THE one door to the user's knowledge for every AI path and every engine (injection, packs, Gap, Readiness,
   * contradictions, the validator, impact …): SAMPLES ARE NOT HERE. A sample (starter / template example) is only visible
   * through `listSampleObjects`, which only the UI's state reads.
   */
  listObjects(this: Repo, s: Scope, ids?: string[]): ContextObject[] {
    const some = among('id', ids);
    return this.once(s, 'objects', ids, () => (this.db.prepare(`SELECT * FROM context_objects WHERE workspace_id = ? AND user_id = ?${some.sql} AND (sample IS NULL OR sample = 0) ORDER BY created_at DESC, id`).all(s.workspaceId, s.userId, ...some.args) as Array<Record<string, unknown>>).map(rowToObject));
  },

  /** the examples that came with a starter / template — for display only (grey, «نمونه») */
  listSampleObjects(this: Repo, s: Scope, ids?: string[]): ContextObject[] {
    const some = among('id', ids);
    return this.once(s, 'samples', ids, () => (this.db.prepare(`SELECT * FROM context_objects WHERE workspace_id = ? AND user_id = ?${some.sql} AND sample = 1 ORDER BY created_at DESC, id`).all(s.workspaceId, s.userId, ...some.args) as Array<Record<string, unknown>>).map(rowToObject));
  },

  /** hides samples (same door as `listObjects`) */
  getObject(this: Repo, s: Scope, id: string): ContextObject | undefined {
    const o = this.getObjectAny(s, id);
    return o && !o.sample ? o : undefined;
  },

  /** includes samples: only for the editor of an example (replacing it makes it the user's own) and for deleting examples */
  getObjectAny(this: Repo, s: Scope, id: string): ContextObject | undefined {
    const r = this.db.prepare('SELECT * FROM context_objects WHERE id = ? AND workspace_id = ? AND user_id = ?').get(id, s.workspaceId, s.userId) as Record<string, unknown> | undefined;
    return r ? rowToObject(r) : undefined;
  },

  /**
   * An example from a starter or a template: grey in the UI, invisible to every AI path and engine, no cap, no Change.
   * Applying the same starter twice does not duplicate it (same node + title).
   */
  createSample(this: Repo, s: Scope, input: { id?: string; at?: string; type: ContextType; title: string; content: string; nodeId: string; facets?: string[]; slotKey?: string }): ContextObject | undefined {
    this.assertWorkspace(s);
    this.requireNode(s, input.nodeId);
    const dup = this.db.prepare('SELECT 1 FROM context_objects WHERE workspace_id = ? AND user_id = ? AND node_id = ? AND title = ? AND sample = 1').get(s.workspaceId, s.userId, input.nodeId, input.title.trim());
    if (dup) return undefined;
    const t = input.at ?? now();
    const o: ContextObject = { id: input.id ?? newId('smp'), workspaceId: s.workspaceId, type: input.type, status: 'Confirmed', provenance: 'Sample', title: input.title.trim(), content: input.content, nodeId: input.nodeId, version: 1, sample: true, ...(input.slotKey?.trim() ? { slotKey: input.slotKey.trim() } : {}), ...(cleanFacets(input.facets) ? { facets: cleanFacets(input.facets) } : {}), createdAt: t, updatedAt: t };
    this.insertObject(s, o);
    return o;
  },

  /** remove the examples (all, or only those in some nodes) — they were never knowledge, so nothing is archived */
  deleteSamples(this: Repo, s: Scope, nodeIds?: string[]): number {
    const ids = (this.db.prepare('SELECT id, node_id FROM context_objects WHERE workspace_id = ? AND user_id = ? AND sample = 1').all(s.workspaceId, s.userId) as Array<{ id: string; node_id: string }>).filter((r) => !nodeIds || nodeIds.includes(r.node_id)).map((r) => r.id);
    this.db.transaction(() => {
      for (const id of ids) {
        this.db.prepare('DELETE FROM context_object_versions WHERE object_id = ? AND workspace_id = ? AND user_id = ?').run(id, s.workspaceId, s.userId);
        this.db.prepare('DELETE FROM context_objects WHERE id = ? AND workspace_id = ? AND user_id = ? AND sample = 1').run(id, s.workspaceId, s.userId);
      }
    })();
    return ids.length;
  },

  listVersions(this: Repo, s: Scope, objectId: string): Array<{ version: number; type: string; title: string; content: string; createdAt: string }> {
    return (this.db.prepare('SELECT * FROM context_object_versions WHERE object_id = ? AND workspace_id = ? AND user_id = ? ORDER BY version DESC').all(objectId, s.workspaceId, s.userId) as Array<Record<string, unknown>>)
      .map((r) => ({ version: r.version as number, type: r.type as string, title: r.title as string, content: r.content as string, createdAt: r.created_at as string }));
  },

  snapshot(this: Repo, s: Scope, o: Pick<ContextObject, 'id' | 'version' | 'type' | 'title' | 'content'>, at: string) {
    this.db.prepare('INSERT OR REPLACE INTO context_object_versions (object_id, version, user_id, workspace_id, type, title, content, created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(o.id, o.version, s.userId, s.workspaceId, o.type, o.title, o.content, at);
  },

  insertObject(this: Repo, s: Scope, o: ContextObject) { addObject(this, s, o); },

  /**
   * Impact of a mutation = the outputs that are behind and the items that need a look after it, but not before. It reads the whole space
   * twice, so inside another `withImpact` it reads nothing and says nothing: the act that began it reports the impact of all of it
   * (labelling twenty items was twenty such readings, each thrown away).
   */
  withImpact<T>(this: Repo, s: Scope, run: () => T): { value: T; impact: ImpactResult } {
    if (this.impactDepth > 0) return { value: run(), impact: { count: 0, assets: [], items: [] } };
    // one unit with the readings around it: a fault in the second reading is not told as a failed write that in fact stayed
    return this.db.transaction(() => {
      const dels = this.listDeliverables(s);
      const look = () => { const objects = this.listObjects(s); return { objects, stale: this.computeStale(s), reviews: needsReview(objects, this.listRelationships(s), this.listChanges(s)) }; };
      const before = look();
      this.impactDepth += 1;
      let value: T;
      try { value = run(); } finally { this.impactDepth -= 1; }
      const after = look();
      const items = newlyAsked(before.reviews, after.reviews).map((id) => ({ id, title: after.objects.find((o) => o.id === id)!.title }));
      return { value, impact: { ...this.describeImpact(newlyStale(before.stale, after.stale), dels), items } };
    })() as { value: T; impact: ImpactResult };
  },

  /** stale assets with every reason: changed versions AND decisions they rest on (depends_on) that changed unreviewed */
  /**
   * What the engines read (packs, requests, contradictions, Context Replay): the truth plus the working assumptions of «فکر», each
   * flagged «فرض، نه واقعیت» (src/core/assumptions.ts → withAssumptions). `reviewed` adds the ones already reviewed, for Replay.
   */
  engineObjects(this: Repo, s: Scope, opts: { reviewed?: boolean } = {}): ContextObject[] {
    return withAssumptions(this.listObjects(s), this.listThoughts(s, { includeResolved: !!opts.reviewed }), opts);
  },

  computeStale(this: Repo, s: Scope): StaleAsset[] {
    return this.once(s, 'stale', undefined, () => staleOf({ deliverables: this.listDeliverables(s), objects: this.listObjects(s), thoughts: this.listThoughts(s, { includeResolved: true }), relationships: this.listRelationships(s), changes: this.listChanges(s), metrics: this.listMetrics(s), measurements: this.listMeasurements(s), nodes: this.listNodes(s) }));
  },

  describeImpact(this: Repo, list: StaleAsset[], dels: GeneratedDeliverable[]): Omit<ImpactResult, 'items'> {
    return { count: list.length, assets: list.map((a) => ({ id: a.deliverableId, title: dels.find((d) => d.id === a.deliverableId)?.title ?? a.deliverableId, reasons: a.reasons.map((r) => r.message) })) };
  },

  /** `opts.reviewedAssumption`: the fact an assumption became with «درست بود» (reviewAssumption) — Confirmed by her review, it keeps
   *  «از فرض آمد» (source.thoughtId) and the caller resolves the thought.
   *  `opts.byHand`: her own explicit act on ONE thought («به حقیقت», decisions §۶۴) — it becomes Confirmed truth at once (with
   *  «واگرد»). Anything else made from a thought (bulk input, an AI answer, the plain objects API) stays a suggestion. */
  createObject(this: Repo, s: Scope, input: ObjectInput & { id?: string }, meta?: ChangeMeta, opts: { reviewedAssumption?: boolean; byHand?: boolean } = {}): ContextObject {
    this.assertWorkspace(s);
    if (input.source?.kind === 'mcp') throw new RepoError('invalid', 'این نوع منشأ فقط برای خواندن داده‌های تاریخی پشتیبانی می‌شود.');
    noAssumption(input);
    // «بی‌بخش» is no section of hers to fill in: what is confirmed needs one she chose (§۱۹۰). Only a caller that names none gets the first
    if (input.nodeId === '' && input.status !== 'Proposed') throw new RepoError('invalid', 'بخش نگهداری را انتخاب کن.');
    if (input.nodeId || input.status !== 'Proposed') input = { ...input, nodeId: this.placeNode(s, input.nodeId) };
    else input = { ...input, nodeId: '', effectNodeIds: input.effectNodeIds ?? [] };
    if (input.effectNodeIds !== undefined) {
      for (const id of input.effectNodeIds) this.requireNode(s, id);
      if (input.status !== 'Proposed' && !input.nodeId) throw new RepoError('invalid', 'بخش نگهداری را انتخاب کن.');
    }
    if (!input.title.trim() && !input.source?.thoughtId) throw new RepoError('invalid', 'عنوان لازم است.');
    if (!CONTEXT_TYPES.includes(input.type)) throw new RepoError('invalid', 'نوع باید واقعیت، مشاهده، تصمیم، اصل یا خط قرمز باشد؛ خروجی‌ها در مبنا نیستند.');
    if (!input.provenance) throw new RepoError('invalid', 'هیچ Objectی بدون منبع (provenance) ذخیره نمی‌شود.');
    this.assertRoom(s.userId, (input.title.length + String(input.content ?? '').length) * 2); // the object and its first version
    const promotedThought = input.source?.thoughtId ? this.getThought(s, input.source.thoughtId) : undefined;
    if (input.source?.thoughtId && !promotedThought) throw new RepoError('not_found', 'فکر مبدأ پیدا نشد.');
    if (promotedThought && !opts.reviewedAssumption) {
      if (promotedThought.status !== 'open') throw new RepoError('invalid', 'این فکر قبلاً به نتیجه رسیده است.');
      if (input.status && input.status !== 'Proposed' && !(opts.byHand && input.status === 'Confirmed')) throw new RepoError('forbidden', 'فکر فقط می‌تواند دانش پیشنهادی بسازد؛ تأیید با کاربر است.');
      if (opts.byHand && promotedThought.kind === 'assumption') throw new RepoError('invalid', 'فرض فقط با بازبینی «درست بود» به «مبنا» می‌رود.');
      if (promotedThought.kind === 'assumption' && input.type !== 'Fact') throw new RepoError('invalid', 'فرض فقط به‌صورت واقعیت به مبنا می‌رود.');
      if (promotedThought.kind === 'open_decision' && input.type !== 'Decision') throw new RepoError('invalid', 'تصمیم باز فقط به‌صورت تصمیم به دانش می‌رود.');
      const asks = needsAnswer(promotedThought.kind);
      if (asks && !isAnswer(promotedThought.text, String(input.content ?? ''))) throw new RepoError('invalid', askAnswer(promotedThought.kind as 'question' | 'open_decision', String(input.content ?? '')));
      const { asked: _said, ...given } = input.source!;
      const source = {
        ...given,
        ...(asks ? { asked: true as const } : {}),
        kind: promotedThought.sourceNoteId ? 'note' as const : 'user' as const,
        thoughtId: promotedThought.id,
        ...(promotedThought.sourceNoteId ? { noteId: promotedThought.sourceNoteId } : {}),
        ...(promotedThought.sourceLineKey ? { lineKey: promotedThought.sourceLineKey } : {}),
        quote: promotedThought.text,
      };
      if (!promotedThought.sourceNoteId) { delete source.noteId; delete source.lineKey; }
      // an assumption made into knowledge is a plain fact (a suggestion until she approves it): no fact is ever flagged «فرض»
      input = { ...input, status: opts.byHand ? 'Confirmed' : 'Proposed', source };
    }
    if (!input.title.trim()) throw new RepoError('invalid', 'عنوان لازم است.');
    // a person never claims `Sample`; knowledge made from one of Mabda's example notes is Mabda's example too (sampleIds.ts)
    if (input.provenance === 'Sample') input = { ...input, provenance: 'User Input' };
    if (input.provenance === 'User Input' && input.source?.noteId && isSampleNote(this.getNote(s, input.source.noteId))) input = { ...input, provenance: 'Sample' };
    if (this.objectSlots(s) <= 0) throw new RepoError('forbidden', objectLimitMessage());
    const t = now();
    const o: ContextObject = { id: input.id ?? newId('ctx'), workspaceId: s.workspaceId, type: input.type, ...readStatus(input.status ?? 'Confirmed'), provenance: input.provenance, title: input.title.trim(), content: input.content, nodeId: input.nodeId, version: 1, ...(input.source ? { source: input.source } : {}), ...(input.slotKey?.trim() ? { slotKey: input.slotKey.trim() } : {}), ...scopeFields(input), ...(input.effectNodeIds !== undefined ? { effectNodeIds: [...new Set(input.effectNodeIds)] } : {}), ...observedFields(input, t), ...thinkingFields(input), ...(cleanFacets(input.facets) ? { facets: cleanFacets(input.facets) } : {}), ...(canHaveExamples({ type: input.type, reach: scopeFields(input).reach }) && cleanExamples(input.examples) ? { examples: cleanExamples(input.examples) } : {}), createdAt: t, updatedAt: t };
    this.db.transaction(() => {
      this.insertObject(s, o);
      this.recordChange(s, { objectId: o.id, fromVersion: 0, toVersion: 1, kind: o.provenance === 'Imported' ? 'imported' : 'created', meta, after: { type: o.type, title: o.title, nodeId: o.nodeId, status: storedStatus(o) }, source: o.source });
      // what waited for the open thought waits for the item it became, and what it rested on goes with it (§۱۱۴); before it closes
      if (promotedThought) this.carryDependencies(s, promotedThought.id, o.id);
      if (promotedThought && !opts.reviewedAssumption) this.resolveThought(s, promotedThought.id, { objectId: o.id, byHand: opts.byHand });
    })();
    return o;
  },

  /** «به مبنا» on one thought or one note, whatever screen it was pressed on (§۱۴۲): what the item says is `toBasis` (src/core/noteDraft.ts) */
  toBasis(this: Repo, s: Scope, from: { thoughtId: string } | { noteId: string }, type: unknown, opts: { form?: unknown; meta?: ChangeMeta } = {}): ContextObject {
    if (!(CONTEXT_TYPES as unknown[]).includes(type)) throw new RepoError('invalid', 'نوع مقصد را انتخاب کن.');
    const form = opts.form && typeof opts.form === 'object' ? opts.form as Record<string, unknown> : undefined;
    if ('noteId' in from) {
      const note = this.getNote(s, from.noteId);
      if (!note) throw new RepoError('not_found', 'یادداشت پیدا نشد.');
      // a row that only keeps thoughts, with an open question among them: one is that question itself; several go one by one (§۱۷۲)
      const held = this.listThoughts(s, { includeResolved: true }).filter((t) => t.sourceNoteId === note.id);
      if (holdsQuestion(note, held)) {
        if (held.length === 1) return this.toBasis(s, { thoughtId: held[0].id }, type, opts);
        throw new RepoError('invalid', 'در این فکرها سؤال یا تصمیم باز هست. هر کدام را جدا از «فکرها» به مبنا ببر.');
      }
      return this.createObject(s, toBasis({ note }, type as ContextType, form) as ObjectInput, opts.meta);
    }
    const thought = this.getThought(s, from.thoughtId);
    if (!thought) throw new RepoError('not_found', 'فکر پیدا نشد؛ شاید جای دیگری پاک شده.'); // a thought with no kind is a thought (§۸۴)
    return this.createObject(s, toBasis({ thought }, type as ContextType, form) as ObjectInput, opts.meta, { byHand: true });
  },

  /** Raw insert for the one-time localStorage import: keeps id, status, timestamps and version as they were. */
  importObject(this: Repo, s: Scope, o: ContextObject, opts: { silent?: boolean } = {}) {
    const node = resolveNodeId(this.listNodes(s), o.nodeId);
    // old localStorage data may carry the retired «Asset» type
    const type = CONTEXT_TYPES.includes(o.type) ? o.type : 'Fact';
    this.db.transaction(() => {
      if (this.db.prepare('SELECT 1 FROM context_objects WHERE id = ?').get(o.id)) return;
      this.insertObject(s, { ...o, type, nodeId: node, version: o.version ?? 1 });
      if (!opts.silent) this.recordChange(s, { objectId: o.id, fromVersion: 0, toVersion: o.version ?? 1, kind: 'created', meta: { actor: 'system', label: 'ورود داده‌های قدیمی' }, at: o.createdAt, after: { type, title: o.title, nodeId: node, status: o.status } });
    })();
  },

  importVersion(this: Repo, s: Scope, v: { objectId: string; version: number; type: string; title: string; content: string; at: string }) {
    this.db.prepare('INSERT OR REPLACE INTO context_object_versions (object_id, version, user_id, workspace_id, type, title, content, created_at) VALUES (?,?,?,?,?,?,?,?)').run(v.objectId, v.version, s.userId, s.workspaceId, v.type, v.title, v.content, v.at);
  },

  /** Edit in place. title / content / type changes bump `version`; status or node moves do not. */
  updateObject(this: Repo, s: Scope, id: string, patch: Partial<Pick<ContextObject, 'type' | 'title' | 'content' | 'nodeId' | 'provenance' | 'slotKey' | 'effectNodeIds'>> & { status?: ContextState; reach?: unknown; validUntil?: unknown; observedOn?: unknown; assumption?: unknown; reviewBy?: unknown; record?: unknown; facets?: unknown; alsoIn?: unknown; examples?: unknown; /** keep a change of the text as a DRAFT (only for Confirmed knowledge); the approved text stays the truth */ asDraft?: boolean }, meta?: ChangeMeta): { object: ContextObject; impact: ImpactResult } {
    const cur = this.getObjectAny(s, id); // an example can be edited: writing over it makes it the user's own
    if (!cur) throw new RepoError('not_found', 'Context پیدا نشد.');
    noAssumption(patch);
    if (patch.asDraft && cur.status === 'Confirmed' && !cur.sample) {
      // the TEXT (title, text, examples) of confirmed knowledge becomes a draft; the rest of the patch (where it lives, status, reach …) applies as before
      const title = typeof patch.title === 'string' ? patch.title.trim() || cur.title : cur.title;
      const content = typeof patch.content === 'string' ? patch.content : cur.content;
      const examples = 'examples' in patch ? cleanExamples(patch.examples) : cur.draft?.examples ?? cur.examples;
      const same = title === cur.title && content === cur.content && JSON.stringify(examples ?? null) === JSON.stringify(cur.examples ?? null);
      const { title: _t, content: _c, examples: _e, asDraft: _d, ...rest } = patch;
      void _t; void _c; void _e; void _d;
      return this.db.transaction(() => {
        this.setDraft(s, id, same ? null : { title, content, ...(examples ? { examples } : {}), at: now(), ...(meta?.reason ? { reason: meta.reason } : {}) });
        return this.updateObject(s, id, rest, { ...meta, reason: undefined });
      })();
    }
    // writing the text (title, text or examples) directly replaces it AND whatever draft was waiting (a draft never survives a
    // direct replace). On an item that is not a truth now the draft is only kept (`heldDraft`, §۱۴۱): no write there ends it unseen
    const endsDraft = !!cur.draft && ('content' in patch || 'title' in patch || 'examples' in patch);
    if (patch.nodeId) this.requireNode(s, patch.nodeId);
    if (patch.nodeId === '' && (patch.status ?? cur.status) !== 'Proposed' && cur.nodeId) throw new RepoError('invalid', 'بخش نگهداری لازم است.');
    if (patch.effectNodeIds !== undefined) for (const nodeId of patch.effectNodeIds) this.requireNode(s, nodeId);
    if (patch.type && !CONTEXT_TYPES.includes(patch.type)) throw new RepoError('invalid', 'نوع باید واقعیت، مشاهده، تصمیم، اصل یا خط قرمز باشد.');
    const { value, impact } = this.withImpact(s, () => this.db.transaction(() => {
      if (endsDraft) this.setDraft(s, id, null);
      const next: ContextObject = { ...cur, ...(patch as Partial<ContextObject>), title: (patch.title ?? cur.title).trim() || cur.title, updatedAt: now() };
      if (patch.status !== undefined) { delete next.reviewMark; Object.assign(next, readStatus(patch.status)); }
      if (!next.slotKey?.trim()) delete next.slotKey; else next.slotKey = next.slotKey.trim();
      // scope: only when the patch mentions it (null / '' clears); invalid values are ignored
      delete next.reach; delete next.validUntil;
      const sc = scopeFields('reach' in patch ? patch : cur), sd = scopeFields('validUntil' in patch ? patch : cur);
      if (sc.reach) next.reach = sc.reach;
      if (sd.validUntil) next.validUntil = sd.validUntil;
      if (patch.effectNodeIds !== undefined) next.effectNodeIds = [...new Set(patch.effectNodeIds)];
      // an Observation's day: only when the patch mentions it; kept across edits; dropped when it stops being an Observation
      delete next.observedOn;
      Object.assign(next, observedFields({ type: next.type, observedOn: 'observedOn' in patch ? patch.observedOn : cur.observedOn }, now()));
      // assumption (a Fact only), its review date, a Decision's record: only when the patch mentions them (null / false clears)
      delete next.assumption; delete next.reviewBy; delete next.record;
      const th = thinkingFields({ type: next.type, assumption: 'assumption' in patch ? patch.assumption : cur.assumption, reviewBy: 'reviewBy' in patch ? patch.reviewBy : cur.reviewBy, record: 'record' in patch ? patch.record : cur.record });
      Object.assign(next, th);
      // «بخش‌های دیگر» (§۸۷): only when the patch mentions it (null / [] clears); never the home section, only sections of this space
      delete next.alsoIn;
      const ai = cleanAlsoIn('alsoIn' in patch ? patch.alsoIn : cur.alsoIn, next.nodeId, new Set(this.listNodes(s).map((n) => n.id)));
      if (ai) next.alsoIn = ai;
      // facets: only when the patch mentions them (null / [] clears)
      delete next.facets;
      const fc = cleanFacets('facets' in patch ? patch.facets : cur.facets);
      if (fc) next.facets = fc;
      // examples of a red line: only when the patch mentions them (null / [] clears); only a red line keeps them
      delete next.examples;
      const ex = cleanExamples('examples' in patch ? patch.examples : cur.examples);
      if (ex && canHaveExamples(next)) next.examples = ex;
      // an example the user edits (text, type, status) is hers from now on; it enters every engine and AI path only then
      delete next.sample;
      const stillSample = !!cur.sample && next.title === cur.title && next.content === cur.content && next.type === cur.type && storedStatus(next) === storedStatus(cur) && JSON.stringify(next.examples ?? null) === JSON.stringify(cur.examples ?? null);
      if (stillSample) next.sample = true;
      // `Sample` (Mabda's example) is set by the server only: a patch can't claim it or drop it, but writing over the text makes it hers
      next.provenance = patch.provenance === 'Sample' || cur.provenance === 'Sample' ? cur.provenance : next.provenance;
      if (cur.provenance === 'Sample' && (next.title !== cur.title || next.content !== cur.content)) next.provenance = 'User Input';
      else if (cur.sample && this.objectSlots(s) <= 0) throw new RepoError('forbidden', objectLimitMessage());
      const contentChanged = (!!next.assumption !== !!cur.assumption) || recordSays(next.record) !== recordSays(cur.record) || next.title !== cur.title || next.content !== cur.content || next.type !== cur.type || JSON.stringify(next.examples ?? null) !== JSON.stringify(cur.examples ?? null) || next.reach !== cur.reach || JSON.stringify(next.effectNodeIds) !== JSON.stringify(cur.effectNodeIds) || next.validUntil !== cur.validUntil || next.observedOn !== cur.observedOn;
      if (contentChanged) next.version = cur.version + 1;
      // one record for a status transition, one for everything else that changed (edit / move / slot) — never silent
      const st = storedStatus(cur) !== storedStatus(next) ? { before: { status: storedStatus(cur) }, after: { status: storedStatus(next) } } : undefined;
      const rest = diffFields(cur, next, ['type', 'title', 'content', 'nodeId', 'slotKey', 'provenance', 'reach', 'effectNodeIds', 'validUntil', 'observedOn', 'assumption', 'reviewBy', 'record', 'facets', 'alsoIn', 'examples']);
      // a reason belongs to an edit of CONFIRMED knowledge; a suggestion carries none (src/core/versionHistory.ts)
      changeObject(this, s, id, {
        type: next.type, status: storedStatus(next), provenance: next.provenance, title: next.title, content: next.content, nodeId: next.nodeId, version: next.version, updatedAt: next.updatedAt,
        slotKey: next.slotKey, reach: next.reach, effectNodeIds: next.effectNodeIds, validUntil: next.validUntil, assumption: next.assumption, reviewBy: next.reviewBy, record: next.record, facets: next.facets, sample: next.sample, examples: next.examples, observedOn: next.observedOn, alsoIn: next.alsoIn,
      }, st || rest ? [
        ...(st ? [{ fromVersion: cur.version, toVersion: cur.version, kind: statusChangeKind(storedStatus(cur), storedStatus(next)), meta, before: st.before, after: st.after }] : []),
        ...(rest ? [{ fromVersion: cur.version, toVersion: next.version, kind: meta?.kind ?? 'edited', meta: reasonAllowed(cur.status) ? meta : { ...meta, reason: undefined }, before: rest.before, after: rest.after }] : []),
      ] : { quiet: 'saved with nothing different' });
      // a proposal made from a thought and REFUSED gives the thought back: «نه، این حقیقت نیست» is not «این فکر را دور بینداز»
      // (it used to vanish from «فکر» with nothing left of it). Its «واگرد» (the proposal back from the archive) closes it again
      const fromThought = cur.source?.thoughtId ? this.getThought(s, cur.source.thoughtId) : undefined;
      if (fromThought && !fromThought.refutedAt) {
        if (cur.status === 'Proposed' && next.status === 'Archived' && fromThought.status === 'resolved' && fromThought.resolvedObjectId === id) this.reopenThought(s, fromThought.id);
        else if (cur.status === 'Archived' && next.status === 'Proposed' && fromThought.status === 'open') this.resolveThought(s, fromThought.id, { objectId: id, again: true });
      }
      return this.getObjectAny(s, id)!; // as it is stored, never as it was put together here: the draft this ended is gone, the section is the one the writer gave
    })());
    return { object: value, impact };
  },

  /** A new object that replaces `oldId`: version = old + 1, relationship `supersedes`, old becomes Superseded (never deleted). */
  supersedeObject(this: Repo, s: Scope, oldId: string, input: ObjectInput, meta?: ChangeMeta): { object: ContextObject; previous: ContextObject; impact: ImpactResult } {
    const old = this.getObject(s, oldId);
    if (!old) throw new RepoError('not_found', 'Context پیدا نشد.');
    // CORE-10: only live knowledge can be replaced; an archived or already replaced item is history
    if (old.status === 'Superseded') throw new RepoError('invalid', 'این مورد قبلاً جایگزین شده است.');
    if (old.status === 'Archived') throw new RepoError('invalid', 'این مورد بایگانی شده است؛ اول آن را برگردان.');
    noAssumption(input);
    this.requireNode(s, input.nodeId);
    const { value, impact } = this.withImpact(s, () => this.db.transaction(() => {
      const t = now();
      const created: ContextObject = { id: newId('ctx'), workspaceId: s.workspaceId, type: input.type, ...readStatus(input.status ?? 'Confirmed'), provenance: input.provenance, title: input.title.trim(), content: input.content, nodeId: input.nodeId, version: old.version + 1, ...((input.slotKey ?? old.slotKey) ? { slotKey: (input.slotKey ?? old.slotKey)! } : {}), ...scopeFields({ reach: input.reach ?? old.reach, validUntil: input.validUntil ?? old.validUntil }), ...observedFields({ type: input.type, observedOn: input.observedOn ?? old.observedOn }, t), ...thinkingFields({ type: input.type, assumption: input.assumption ?? old.assumption, reviewBy: input.reviewBy ?? old.reviewBy, record: input.record ?? old.record }), ...(cleanFacets(input.facets ?? old.facets) ? { facets: cleanFacets(input.facets ?? old.facets) } : {}), ...(canHaveExamples({ type: input.type, reach: input.reach ?? old.reach }) && cleanExamples(input.examples ?? old.examples) ? { examples: cleanExamples(input.examples ?? old.examples) } : {}), createdAt: t, updatedAt: t };
      this.insertObject(s, created);
      this.db.prepare('INSERT INTO context_relationships (id, user_id, workspace_id, source_id, target_id, type, created_at) VALUES (?,?,?,?,?,?,?)')
        .run(newId('rel'), s.userId, s.workspaceId, created.id, oldId, 'supersedes', t);
      this.carryDependencies(s, oldId, created.id);
      this.carryMonitor(s, oldId, created.id);
      changeObject(this, s, oldId, { status: 'Superseded', supersededById: created.id, updatedAt: t }, { fromVersion: old.version, toVersion: created.version, kind: 'superseded', meta, before: { status: storedStatus(old) }, after: { status: 'Superseded', supersededById: created.id }, source: created.source });
      this.recordChange(s, { objectId: created.id, fromVersion: old.version, toVersion: created.version, kind: 'created', meta: { ...meta, reason: undefined }, after: { type: created.type, title: created.title, nodeId: created.nodeId, status: created.status, supersedes: oldId }, source: created.source });
      return created;
    })());
    return { object: value, previous: this.getObject(s, oldId)!, impact };
  },

  /** «بدون تغییر بپذیر»: the user looked at an object whose dependency changed and keeps it as it is. */
  acceptReview(this: Repo, s: Scope, objectId: string, meta?: ChangeMeta): ContextChange {
    const o = this.getObject(s, objectId);
    if (!o) throw new RepoError('not_found', 'Context پیدا نشد.');
    // «هنوز درست است» on a truth whose STORED status says «Needs Review» puts it back to Confirmed: it only wrote the Change before,
    // so the card stayed in «فکر» and the margin kept counting it after the green «بی‌تغییر تأیید شد» (one state, one definition:
    // src/core/decisionGraph.ts needsReview). The Change below is the record of it; no second status record is written
    return this.db.transaction(() => {
      const said = { fromVersion: o.version, toVersion: o.version, kind: 'review_accepted', meta: { actor: 'user', ...meta } } as const;
      if (o.reviewMark) changeObject(this, s, objectId, { status: 'Confirmed', updatedAt: now() }, said);
      else this.recordChange(s, { objectId, ...said });
      const all = this.listChanges(s, { objectId });
      return all[all.length - 1];
    })();
  },

  /**
   * «نتیجه چه شد؟»: the answer to a due decision is a Change (kind `outcome_noted`); the text is for people, never for a model.
   * With a metric expectation the user's verdict (met / partial / missed) is written into the Change, with the metric and the
   * last confirmed number it was read against — the data a later analysis would need, nothing derived from it here.
   */
  noteOutcome(this: Repo, s: Scope, objectId: string, text: string, meta?: ChangeMeta, verdict?: ExpectationVerdict): ContextChange {
    const o = this.getObject(s, objectId);
    if (!o) throw new RepoError('not_found', 'Context پیدا نشد.');
    if (o.type !== 'Decision') throw new RepoError('invalid', 'نتیجه فقط برای تصمیم ثبت می‌شود.');
    if (verdict !== undefined && verdict !== 'met' && verdict !== 'partial' && verdict !== 'missed') throw new RepoError('invalid', 'داوری معتبر نیست.');
    const t = text.trim();
    if (!t && !verdict) throw new RepoError('invalid', 'نتیجه را بنویس.');
    const exp = o.record?.metricExpectation;
    const last = verdict && exp ? this.listMeasurements(s, { metricId: exp.metricId, status: 'Confirmed' }).filter((m) => m.at <= exp.by).at(-1) : undefined;
    const VERDICT_FA = { met: 'به انتظار رسید', partial: 'نیمه', missed: 'نرسید' } as const;
    this.recordChange(s, { objectId, fromVersion: o.version, toVersion: o.version, kind: 'outcome_noted', meta: { ...meta, reason: (t || (verdict ? VERDICT_FA[verdict] : '')).slice(0, 1000) },
      ...(verdict ? { after: { verdict, ...(exp ? { metricId: exp.metricId } : {}), ...(last ? { measurementId: last.id, value: last.value, valueAt: last.at } : {}) } } : {}) });
    const all = this.listChanges(s, { objectId });
    return all[all.length - 1];
  },

  /**
   * The loop closed (decisions §۸۳): her answer to «نتیجه چه شد؟», in her own words, kept as an «مشاهده» of today in the
   * decision's section, tied to the decision (`derived_from`: the observation came out of it). Only on her pick, never a guess.
   */
  outcomeObservation(this: Repo, s: Scope, decisionId: string, text: string, meta?: ChangeMeta): ContextObject {
    const d = this.getObject(s, decisionId);
    if (!d || d.type !== 'Decision') throw new RepoError('invalid', 'نتیجه فقط برای تصمیم ثبت می‌شود.');
    const t = text.trim();
    if (!t) throw new RepoError('invalid', 'نتیجه را بنویس.');
    return this.db.transaction(() => {
      const o = this.createObject(s, { type: 'Observation', provenance: 'User Input', title: guessTitle(t), content: t, nodeId: d.nodeId || this.placeNode(s, undefined) }, meta);
      this.db.prepare('INSERT INTO context_relationships (id, user_id, workspace_id, source_id, target_id, type, created_at) VALUES (?,?,?,?,?,?,?)').run(newId('rel'), s.userId, s.workspaceId, o.id, d.id, 'derived_from', now());
      return o;
    })();
  },

  /** «keep» — the other object becomes Superseded by the kept one (never deleted); the history stays. */
  supersedeBy(this: Repo, s: Scope, loserId: string, winnerId: string, meta?: ChangeMeta): { loser: ContextObject; impact: ImpactResult } {
    const loser = this.getObject(s, loserId);
    const winner = this.getObject(s, winnerId);
    if (!loser || !winner) throw new RepoError('not_found', 'Context پیدا نشد.');
    if (loserId === winnerId) throw new RepoError('invalid', 'دو مورد یکی نیستند.');
    // CORE-10: neither side may already be history (a second «جایگزین» would rewrite who replaced it)
    if (loser.status === 'Superseded' || winner.status === 'Superseded') throw new RepoError('invalid', 'یکی از این دو قبلاً جایگزین شده است.');
    if (loser.status === 'Archived' || winner.status === 'Archived') throw new RepoError('invalid', 'یکی از این دو بایگانی شده است؛ اول آن را برگردان.');
    const { value, impact } = this.withImpact(s, () => this.db.transaction(() => {
      const t = now();
      this.db.prepare('INSERT INTO context_relationships (id, user_id, workspace_id, source_id, target_id, type, created_at) VALUES (?,?,?,?,?,?,?)').run(newId('rel'), s.userId, s.workspaceId, winnerId, loserId, 'supersedes', t);
      this.carryDependencies(s, loserId, winnerId);
      this.carryMonitor(s, loserId, winnerId);
      changeObject(this, s, loserId, { status: 'Superseded', supersededById: winnerId, updatedAt: t }, { fromVersion: loser.version, toVersion: loser.version, kind: meta?.kind ?? 'contradiction_resolved', meta, before: { status: storedStatus(loser) }, after: { status: 'Superseded', supersededById: winnerId } });
      if (storedStatus(winner) !== 'Confirmed') {
        changeObject(this, s, winnerId, { status: 'Confirmed', updatedAt: t }, { fromVersion: winner.version, toVersion: winner.version, kind: statusChangeKind(storedStatus(winner), 'Confirmed'), meta, before: { status: storedStatus(winner) }, after: { status: 'Confirmed' } });
      }
      return this.getObject(s, loserId)!;
    })());
    return { loser: value, impact };
  },
};
