/**
 * Thoughts: stable identity, revisions, about, derivation, promotion (docs/current/engineering/data-model.md → قرارداد Thinking).
 * Part of the Repo (server/db/repo/index.ts): the methods are mixed into `Repo`, so `this` is the whole Repo and every
 * call and every transaction behaves exactly as when it was one class. See docs/current/engineering/architecture.md → «نقشهٔ پوشه‌ها».
 */
import { recordErased } from '../erasures.ts';
import { type ThoughtEvent, type ThoughtSaid, addThought, changeThought, sayThought } from '../thoughtRow.ts';
import { changeObject } from '../objectRow.ts';
import type { Repo } from './index.ts';
import { among, RepoError, Scope, cleanFacets, newId, now, rowToThought } from './shared.ts';
import { thoughtNextLookDays } from '../../../src/core/assumptions.ts';
import { guessTitle } from '../../../src/core/knowledgeGuess.ts';
import { askAnswer, isAnswer, needsAnswer } from '../../../src/core/answering.ts';
import { addDays, tehranDay } from '../../../src/core/tehranDate.ts';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
import { lineOrigins } from '../../../src/core/noteEdits.ts';
import { optionsOf } from '../../../src/core/decisionOptions.ts';
import { keepsThoughtsOnly, onlyWords } from '../../../src/core/noteRecord.ts';
import { emptySession, readSession, sourceKey } from '../../../src/core/workSession.ts';
import { LIMITS, sessionSourcesLimitMessage } from '../../../src/core/limits.ts';
import { aboutOf } from '../../../src/core/thoughtAbout.ts';
import { lineHash, parseThinking } from '../../../src/core/thinkingMarkers.ts';
import type { ContextObject, Note, ObjectSource, Thought, ThoughtKind, ThoughtRevision } from '../../../src/types/index.ts';

/** what a thought's text names (`@«…»`) is stored as its «دربارهٔ», by the rule the page shows it by (decisions §۱۶۱). It only adds: a
 *  link that is there stays, also when its item is archived later */
function linkNamed(repo: Repo, s: Scope, thoughtId: string, text: string, at: string): void {
  if (!text.includes('@«')) return;
  const about = aboutOf(text, repo.listObjects(s), repo.listNodes(s));
  const add = repo.db.prepare('INSERT OR IGNORE INTO thought_about (thought_id,target_kind,target_id,user_id,workspace_id,created_at) VALUES (?,?,?,?,?,?)');
  for (const id of about.objectIds) add.run(thoughtId, 'object', id, s.userId, s.workspaceId, at);
  for (const id of about.nodeIds) add.run(thoughtId, 'node', id, s.userId, s.workspaceId, at);
}

const oneSpace = (t: string) => t.replace(/\s+/g, ' ').trim();
/** the note said this line before the save, so it was not added now */
const saysAlready = (before: string, text: string): boolean => oneSpace(before).includes(oneSpace(text.split(/\r?\n/)[0]));

type ClosedAs = NonNullable<Thought['closedAs']>;
/** how each closed thought that became no item was closed: the last closing in its history (a thought closed again was opened between) */
function closings(repo: Repo, s: Scope, ids?: string[]): Map<string, ClosedAs> {
  const some = among('thought_id', ids);
  const rows = repo.db.prepare(`SELECT thought_id, event_kind, after_value FROM thought_events WHERE workspace_id = ? AND user_id = ? AND event_kind IN ('set_aside','kept_as_note','resolved')${some.sql} ORDER BY at, id`)
    .all(s.workspaceId, s.userId, ...some.args) as Array<{ thought_id: string; event_kind: string; after_value: string | null }>;
  const out = new Map<string, ClosedAs>();
  for (const r of rows) {
    if (r.event_kind === 'set_aside') out.set(r.thought_id, { how: 'set_aside' });
    else if (r.event_kind === 'kept_as_note') out.set(r.thought_id, { how: 'note' });
    else if (r.after_value) out.set(r.thought_id, { how: 'section', nodeId: r.after_value });
    else out.delete(r.thought_id);
  }
  return out;
}
/** only where the row itself does not say it: open, turned into an item, or reviewed as wrong are all on the row */
const withClosing = (t: Thought, how: ClosedAs | undefined): Thought => (how && t.status === 'resolved' && !t.resolvedObjectId && !t.resolvedRemoved && !t.refutedAt ? { ...t, closedAs: how } : t);

export const thoughtsMethods = {
  listThoughts(this: Repo, s: Scope, opts: { includeResolved?: boolean; ids?: string[] } = {}): Thought[] {
    const some = among('id', opts.ids), theirs = among('thought_id', opts.ids);
    const status = opts.includeResolved ? '' : " AND status = 'open'";
    const rows = this.db.prepare(`SELECT * FROM thoughts WHERE workspace_id = ? AND user_id = ?${status}${some.sql} ORDER BY created_at, id`).all(s.workspaceId, s.userId, ...some.args) as Array<Record<string, unknown>>;
    const aboutMap = new Map<string, { objectIds: string[]; nodeIds: string[] }>();
    const aboutRows = this.db.prepare(`SELECT thought_id, target_kind, target_id FROM thought_about WHERE workspace_id = ? AND user_id = ?${theirs.sql}`).all(s.workspaceId, s.userId, ...theirs.args) as Array<{ thought_id: string; target_kind: string; target_id: string }>;
    for (const a of aboutRows) {
      let cur = aboutMap.get(a.thought_id);
      if (!cur) { cur = { objectIds: [], nodeIds: [] }; aboutMap.set(a.thought_id, cur); }
      if (a.target_kind === 'object') cur.objectIds.push(a.target_id);
      else if (a.target_kind === 'node') cur.nodeIds.push(a.target_id);
    }
    const closed = opts.includeResolved ? closings(this, s, opts.ids) : undefined;
    return rows.map((r) => withClosing(rowToThought(r, aboutMap.get(r.id as string)), closed?.get(r.id as string)));
  },

  getThought(this: Repo, s: Scope, id: string): Thought | undefined {
    const r = this.db.prepare('SELECT * FROM thoughts WHERE id = ? AND workspace_id = ? AND user_id = ?').get(id, s.workspaceId, s.userId) as Record<string, unknown> | undefined;
    if (!r) return undefined;
    let about: { objectIds: string[]; nodeIds: string[] } | undefined;
    const aboutRows = this.db.prepare('SELECT target_kind, target_id FROM thought_about WHERE thought_id = ? AND workspace_id = ? AND user_id = ?').all(id, s.workspaceId, s.userId) as Array<{ target_kind: string; target_id: string }>;
    about = {
      objectIds: aboutRows.filter((a) => a.target_kind === 'object').map((a) => a.target_id),
      nodeIds: aboutRows.filter((a) => a.target_kind === 'node').map((a) => a.target_id),
    };
    return withClosing(rowToThought(r, about), r.status === 'resolved' ? closings(this, s, [id]).get(id) : undefined);
  },

  insertThought(this: Repo, s: Scope, input: { id?: string; nodeId: string; kind: ThoughtKind | null; text: string; sourceNoteId?: string; sourceLine?: number; sourceLineKey?: string; sourceQuote?: string; inferred?: boolean; status?: Thought['status']; resolvedObjectId?: string; at?: string; about?: Array<{ kind: 'object' | 'node'; id: string }>; working?: boolean; reviewBy?: string }): Thought {
    if (!input.text.trim()) throw new RepoError('invalid', 'متن فکر لازم است.');
    if (input.working && input.kind !== 'assumption') throw new RepoError('invalid', 'فقط روی یک فرض می‌شود «رویش کار می‌کنم» زد.');
    if (input.reviewBy !== undefined && !DATE.test(input.reviewBy)) throw new RepoError('invalid', 'تاریخ بازبینی معتبر نیست.');
    if (input.nodeId) this.requireNode(s, input.nodeId);
    if (input.sourceNoteId && !this.getNote(s, input.sourceNoteId)) throw new RepoError('not_found', 'یادداشت منبع پیدا نشد.');
    const at = input.at ?? now();
    const thought: Thought = {
      id: input.id ?? newId('thought'), workspaceId: s.workspaceId, nodeId: input.nodeId, kind: input.kind,
      text: input.text, status: input.status ?? 'open',
      ...(input.sourceNoteId ? { sourceNoteId: input.sourceNoteId } : {}),
      ...(input.sourceLine !== undefined ? { sourceLine: input.sourceLine } : {}),
      ...(input.sourceLineKey ? { sourceLineKey: input.sourceLineKey } : {}),
      ...(input.sourceQuote ? { sourceQuote: input.sourceQuote } : {}),
      ...(input.inferred ? { inferred: true } : {}),
      ...(input.resolvedObjectId ? { resolvedObjectId: input.resolvedObjectId } : {}),
      createdAt: at, updatedAt: at,
    };
    addThought(this.db, s, thought);
    if (input.working) this.markWorking(s, thought.id, input.reviewBy ?? null, at);

    const insAbout = this.db.prepare('INSERT OR IGNORE INTO thought_about (thought_id,target_kind,target_id,user_id,workspace_id,created_at) VALUES (?,?,?,?,?,?)');
    if (input.about?.length) {
      for (const target of input.about) insAbout.run(thought.id, target.kind, target.id, s.userId, s.workspaceId, at);
    } else linkNamed(this, s, thought.id, input.text, at);

    return this.getThought(s, thought.id)!;
  },

  /**
   * Note lines ↔ Thoughts (docs/current/engineering/data-model.md → «یادداشت ماده است، فکر هویت دارد»). A note line is matched to a Thought in this order:
   *   1. the same line with the same text (or the same text moved to another line) — nothing changes except where it sits;
   *   2. an EDITED line: a line the save changed IN PLACE (the line diff of the note before and after: a hunk replacing as many
   *      lines as it adds, between unchanged neighbours; src/core/noteEdits.ts) — its open Thought is REVISED (same id; a purely
   *      cosmetic change records no revision; its history shows before and after), never duplicated. No shared-word threshold:
   *      until 1405/09/13 a 15/25/50% word overlap re-pointed a Thought to another line's text (likeness acting on identity);
   *   3. a resolved (converted) Thought that matches the same way is left alone: editing the note neither changes it nor makes a twin;
   *   4. only a line that matches nothing makes a new Thought, and only a line she MARKED: a «؟» at the end of a line of minutes is
   *      someone's question written down, not one she put on her list (decisions §۱۱۰). Two exceptions, where the line already was a
   *      thought: a row from before that rule (`imported`, no `asThought`), and the undo of a delete (`questions`).
   * A Thought whose line is gone stays OPEN (it is the user's) with `sourceState = 'line_deleted'`; it is never closed or erased in silence.
   */
  syncNoteThoughts(this: Repo, s: Scope, note: Note, opts: { imported?: boolean; before?: string; questions?: Set<string>; convertedId?: string } = {}): void {
    const { imported = false, before, questions, convertedId } = opts;
    const current = this.db.prepare('SELECT * FROM thoughts WHERE workspace_id = ? AND user_id = ? AND source_note_id = ? ORDER BY source_line,id').all(s.workspaceId, s.userId, note.id) as Array<Record<string, unknown>>;
    const anchored = current.filter((t) => t.source_line !== null).map((r) => rowToThought(r));
    const used = new Set<string>();
    const pairs = parseThinking(note.content).map((item, ordinal) => ({ item, ordinal, thought: undefined as Thought | undefined, edited: false }));
    if (convertedId && pairs.length !== 1) throw new RepoError('invalid', 'این متن یک فکر نمی‌شود؛ خطی را که فکر است جدا علامت بزن.');
    for (const p of pairs) { // 1. exact
      const hit = anchored.find((t) => !used.has(t.id) && t.sourceLine === p.item.line && t.sourceLineKey === p.item.hash)
        ?? anchored.find((t) => !used.has(t.id) && t.sourceLineKey === p.item.hash);
      if (hit) { used.add(hit.id); p.thought = hit; }
    }
    // the kind follows the line only when THIS save changed the line's own kind (a marker, a «؟»). She may have given the thought
    // another kind in «فکر» since (`reclassifyThought` leaves the line alone); saving another line must not take it back (§۱۰۶)
    const kindWas = new Map((before === undefined ? [] : parseThinking(before)).map((i) => [i.line, i]));
    const keepsKind = (thought: Thought, item: { kind: ThoughtKind | null; inferred?: boolean }) => {
      const was = thought.sourceLine === undefined ? undefined : kindWas.get(thought.sourceLine);
      return !!was && was.kind === item.kind && !!was.inferred === !!item.inferred;
    };
    // the note as it was: without it (a new, imported or restored note) only the exact match above pairs a line
    const edits = before === undefined ? new Map<number, number>() : lineOrigins(before, note.content);
    for (const p of pairs) { // 2 & 3. a thought whose first line was kept or edited in place (its text changed)
      if (p.thought) continue;
      const was = edits.get(p.item.line);
      if (was === undefined) continue;
      const t = anchored.find((x) => !used.has(x.id) && x.sourceLine === was && x.sourceState !== 'line_deleted');
      if (!t) continue;
      used.add(t.id); p.thought = t; p.edited = true;
    }
    const at = now();
    // Two steps of an entry's journey that nothing else says and that cannot be found out later, written only when SHE changed the note
    // (never on an import): the day a text already in a note became a thought (the thought itself carries the note's day), and a kind changed
    // by the line's own mark. The first is kept and not yet shown anywhere (`getThoughtHistory` passes it over)
    for (const p of pairs) {
      const { item, thought } = p;
      if (!thought) { // 4. really new
        if (item.inferred && !(imported && note.asThought === undefined) && !questions?.has(item.hash)) continue;
        // a line this save added has today's day: it never stood in the note before (decisions §۱۶۳)
        const addedNow = before !== undefined && edits.size > 0 && !edits.has(item.line) && !saysAlready(before, item.text);
        const made = this.insertThought(s, {
          ...(convertedId ? { id: convertedId } : imported && current.length === 0 ? { id: `imported_thought_${note.id}_${p.ordinal}` } : {}),
          nodeId: !convertedId && note.asThought === false && before !== undefined ? '' : note.nodeId,
          kind: item.kind, text: item.text, sourceNoteId: note.id,
          sourceLine: item.line, sourceLineKey: item.hash, sourceQuote: item.text, inferred: item.inferred,
          at: addedNow ? at : note.createdAt,
        });
        if (before !== undefined && !addedNow) sayThought(this.db, s, made.id, { event: 'became_thought', after: note.id }, at);
        continue;
      }
      const kept = keepsKind(thought, item);
      const kind = kept || thought.status !== 'open' ? thought.kind : item.kind;
      const inferred = !!(kept || thought.status !== 'open' ? thought.inferred : item.inferred);
      const said: ThoughtSaid = before !== undefined && kind !== thought.kind ? { event: 'reclassified', before: thought.kind, after: kind } : { quiet: 'only where its line sits, or an import' };
      if (p.edited) {
        changeThought(this.db, s, thought.id, { kind, inferred, sourceLine: item.line, sourceLineKey: item.hash, sourceQuote: item.text, sourceState: null, updatedAt: at }, said);
        if (thought.status === 'open') this.reviseThought(s, thought.id, item.text); // same id; cosmetic changes record nothing
        continue;
      }
      if (thought.kind !== kind || !!thought.inferred !== inferred || thought.sourceLine !== item.line || thought.sourceState) {
        changeThought(this.db, s, thought.id, { kind, inferred, sourceLine: item.line, sourceState: null, updatedAt: at }, said);
      }
    }
    for (const t of anchored) { // the line is gone: the thought stays, open, and says so
      if (used.has(t.id) || t.sourceState === 'line_deleted') continue;
      changeThought(this.db, s, t.id, { sourceState: 'line_deleted', updatedAt: at }, { event: 'source_line_deleted' });
    }
  },

  /**
   * Erase thoughts for good: the row, every revision, every event, what they were about and their derivation links — and the pointer
   * knowledge keeps to them (`source.thoughtId`). Used by «حذف یادداشت با فکرهایش» and by the permanent delete of knowledge.
   */
  eraseThoughts(this: Repo, s: Scope, ids: string[]): number {
    const set = [...new Set(ids)];
    if (!set.length) return 0;
    const w = s.workspaceId, u = s.userId;
    let n = 0;
    this.db.transaction(() => {
      for (const id of set) {
        if (this.db.prepare('DELETE FROM thoughts WHERE id = ? AND workspace_id = ? AND user_id = ?').run(id, w, u).changes) { n++; recordErased(this.db, u, { kind: 'thought', id, workspaceId: w }); }
        this.db.prepare('DELETE FROM thought_revisions WHERE thought_id = ? AND workspace_id = ? AND user_id = ?').run(id, w, u);
        this.db.prepare('DELETE FROM thought_events WHERE thought_id = ? AND workspace_id = ? AND user_id = ?').run(id, w, u);
        this.db.prepare('DELETE FROM thought_about WHERE thought_id = ? AND workspace_id = ? AND user_id = ?').run(id, w, u);
        this.db.prepare('DELETE FROM thought_derivations WHERE workspace_id = ? AND user_id = ? AND (parent_id = ? OR child_id = ?)').run(w, u, id, id);
        this.db.prepare('DELETE FROM context_relationships WHERE workspace_id = ? AND user_id = ? AND (source_id = ? OR target_id = ?)').run(w, u, id, id);
      }
      // knowledge that came from an erased thought keeps its own text but not the pointer
      for (const o of this.db.prepare("SELECT id, source FROM context_objects WHERE workspace_id = ? AND user_id = ? AND source LIKE '%thoughtId%'").all(w, u) as Array<{ id: string; source: string }>) {
        const src = JSON.parse(o.source) as ObjectSource;
        if (!src.thoughtId || !set.includes(src.thoughtId)) continue;
        const { thoughtId: _t, ...rest } = src;
        changeObject(this, s, o.id, { source: rest }, { quiet: 'an erased thought leaves no trace, also not that it was here' });
      }
    })();
    return n;
  },

  reviseThought(this: Repo, s: Scope, id: string, text: string, opts?: { nodeId?: string; facets?: unknown }): { thought: Thought; revisions: ThoughtRevision[] } {
    const cur = this.getThought(s, id);
    if (!cur) throw new RepoError('not_found', 'فکر پیدا نشد.');
    if (!text.trim()) throw new RepoError('invalid', 'متن فکر لازم است.');
    const nextNodeId = opts?.nodeId !== undefined ? opts.nodeId : cur.nodeId;
    const moved = opts?.nodeId !== undefined && nextNodeId !== cur.nodeId;
    if (moved) this.requireNode(s, nextNodeId);
    const at = now();
    const textChanged = lineHash(cur.text) !== lineHash(text);
    this.db.transaction(() => {
      if (textChanged) {
        const nextRevision = (this.db.prepare('SELECT COALESCE(MAX(revision),0)+1 AS n FROM thought_revisions WHERE thought_id = ? AND workspace_id = ? AND user_id = ?').get(id, s.workspaceId, s.userId) as { n: number }).n;
        this.db.prepare('INSERT INTO thought_revisions (thought_id,revision,user_id,workspace_id,before_text,after_text,at) VALUES (?,?,?,?,?,?,?)')
          .run(id, nextRevision, s.userId, s.workspaceId, cur.text, text, at);
      }
      linkNamed(this, s, id, text, at);
      // a new wording is a new version (Context Replay: an output that carried a working assumption sees it changed); a cosmetic edit is not
      const said: ThoughtEvent[] = [...(textChanged ? [{ event: 'revised', before: cur.text, after: text } as const] : []), ...(moved ? [{ event: 'moved', before: cur.nodeId, after: nextNodeId } as const] : [])];
      changeThought(this.db, s, id, {
        text, nodeId: nextNodeId, updatedAt: at, ...(textChanged ? { version: (cur.version ?? 1) + 1 } : {}),
        // her labels, only when the caller names them (an old client does not, and must not clear them)
        ...(Array.isArray(opts?.facets) ? { facets: cleanFacets(opts.facets) ?? null } : {}),
      }, said.length ? said : { quiet: 'a cosmetic edit, or only its labels' });
      if (moved) {
        this.recordFollowsThoughts(s, cur.sourceNoteId);
        if (cur.sourceNoteId !== cur.id) this.recordFollowsThoughts(s, cur.id);
      }
    })();
    return { thought: this.getThought(s, id)!, revisions: this.listThoughtRevisions(s, id) };
  },

  reclassifyThought(this: Repo, s: Scope, id: string, kind: ThoughtKind | null): Thought {
    const cur = this.getThought(s, id);
    if (!cur) throw new RepoError('not_found', 'فکر پیدا نشد.');
    const at = now();
    changeThought(this.db, s, id, { kind, inferred: false, updatedAt: at }, { event: 'reclassified', before: cur.kind, after: kind });
    return this.getThought(s, id)!;
  },

  /**
   * A row that only keeps thoughts (core/noteRecord.ts) goes with them: once all of them are in one other section, so is it. Left
   * behind, it was a «note» nobody sees that still made an empty section not empty.
   */
  recordFollowsThoughts(this: Repo, s: Scope, noteId: string | undefined): void {
    const note = noteId ? this.getNote(s, noteId) : undefined;
    if (!note) return;
    const mine = this.listThoughts(s, { includeResolved: true }).filter((t) => t.id === note.id || t.sourceNoteId === note.id);
    const [to, ...others] = [...new Set(mine.map((t) => t.nodeId))];
    if (to === undefined || others.length || to === note.nodeId || !keepsThoughtsOnly(note, mine)) return;
    this.db.prepare('UPDATE notes SET node_id = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(to, note.id, s.workspaceId, s.userId);
  },

  setThoughtAbout(this: Repo, s: Scope, thoughtId: string, targets: Array<{ kind: 'object' | 'node'; id: string }>): Thought {
    const cur = this.getThought(s, thoughtId);
    if (!cur) throw new RepoError('not_found', 'فکر پیدا نشد.');
    const at = now();
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM thought_about WHERE thought_id = ? AND workspace_id = ? AND user_id = ?').run(thoughtId, s.workspaceId, s.userId);
      const ins = this.db.prepare('INSERT OR IGNORE INTO thought_about (thought_id, target_kind, target_id, user_id, workspace_id, created_at) VALUES (?, ?, ?, ?, ?, ?)');
      for (const t of targets) {
        ins.run(thoughtId, t.kind, t.id, s.userId, s.workspaceId, at);
      }
      sayThought(this.db, s, thoughtId, { event: 'about_updated', after: JSON.stringify(targets) }, at);
    })();
    return this.getThought(s, thoughtId)!;
  },

  deriveThought(this: Repo, s: Scope, input: { parentIds: string[]; nodeId: string; kind: ThoughtKind | null; text: string }): { thought: Thought; derivedFrom: string[] } {
    const parents = [...new Set(input.parentIds)];
    if (!parents.length) throw new RepoError('invalid', 'فکر تازه باید دست‌کم یک فکر مبدأ داشته باشد.');
    const parentThoughts = parents.map((id) => this.getThought(s, id));
    if (parentThoughts.some((t) => !t)) throw new RepoError('not_found', 'یکی از فکرهای مبدأ پیدا نشد.');
    if (input.nodeId) this.requireNode(s, input.nodeId);
    return this.db.transaction(() => {
      const child = this.insertThought(s, { nodeId: input.nodeId, kind: input.kind, text: input.text });
      const at = now();
      const edge = this.db.prepare('INSERT INTO thought_derivations (parent_id,child_id,user_id,workspace_id,created_at) VALUES (?,?,?,?,?)');
      for (const parentId of parents) edge.run(parentId, child.id, s.userId, s.workspaceId, at);
      return { thought: child, derivedFrom: parents };
    })();
  },

  listThoughtRevisions(this: Repo, s: Scope, thoughtId: string): ThoughtRevision[] {
    return (this.db.prepare('SELECT thought_id,revision,before_text,after_text,at FROM thought_revisions WHERE thought_id = ? AND workspace_id = ? AND user_id = ? ORDER BY revision').all(thoughtId, s.workspaceId, s.userId) as Array<Record<string, unknown>>)
      .map((r) => ({ thoughtId: r.thought_id as string, revision: r.revision as number, beforeText: r.before_text as string, afterText: r.after_text as string, at: r.at as string }));
  },

  listThoughtParents(this: Repo, s: Scope, thoughtId: string): string[] {
    return (this.db.prepare('SELECT parent_id FROM thought_derivations WHERE child_id = ? AND workspace_id = ? AND user_id = ? ORDER BY created_at,parent_id').all(thoughtId, s.workspaceId, s.userId) as Array<{ parent_id: string }>).map((r) => r.parent_id);
  },

  listDerivedThoughts(this: Repo, s: Scope, thoughtId: string): Thought[] {
    const childIds = (this.db.prepare('SELECT child_id FROM thought_derivations WHERE parent_id = ? AND workspace_id = ? AND user_id = ? ORDER BY created_at').all(thoughtId, s.workspaceId, s.userId) as Array<{ child_id: string }>).map((r) => r.child_id);
    return childIds.map((id) => this.getThought(s, id)).filter((t): t is Thought => !!t);
  },

  getProposedKnowledgeFromThought(this: Repo, s: Scope, thoughtId: string): ContextObject | undefined {
    const thought = this.getThought(s, thoughtId);
    if (thought?.resolvedObjectId) {
      const obj = this.getObject(s, thought.resolvedObjectId);
      if (obj) return obj;
    }
    const objects = this.listObjects(s);
    return objects.find((o) => o.source?.thoughtId === thoughtId);
  },

  splitThought(this: Repo, s: Scope, parentId: string, children: Array<{ text: string; kind: ThoughtKind; nodeId?: string }>): { parent: Thought; children: Thought[] } {
    const parent = this.getThought(s, parentId);
    if (!parent) throw new RepoError('not_found', 'فکر مبدأ پیدا نشد.');
    if (!children.length) throw new RepoError('invalid', 'دست‌کم یک فکر تازه برای تفکیک لازم است.');
    const created: Thought[] = [];
    this.db.transaction(() => {
      for (const c of children) {
        const derived = this.deriveThought(s, {
          parentIds: [parentId],
          nodeId: c.nodeId ?? parent.nodeId,
          kind: c.kind,
          text: c.text,
        });
        created.push(derived.thought);
      }
    })();
    return { parent: this.getThought(s, parentId)!, children: created };
  },

  getThoughtHistory(this: Repo, s: Scope, thoughtId: string): import('../../../src/types/index.ts').ThoughtHistoryReport {
    const thought = this.getThought(s, thoughtId);
    if (!thought) throw new RepoError('not_found', 'فکر پیدا نشد.');
    const revisions = this.listThoughtRevisions(s, thoughtId);
    const events = (this.db.prepare('SELECT event_kind, before_value, after_value, actor, at FROM thought_events WHERE thought_id = ? AND workspace_id = ? AND user_id = ? ORDER BY at').all(thoughtId, s.workspaceId, s.userId) as Array<{ event_kind: string; before_value: string | null; after_value: string | null; actor: string; at: string }>);
    const parents = this.listThoughtParents(s, thoughtId).map((id) => this.getThought(s, id)).filter((t): t is Thought => !!t);
    const derivedThoughts = this.listDerivedThoughts(s, thoughtId);
    const proposedObject = this.getProposedKnowledgeFromThought(s, thoughtId);

    // how it was first written and which kind it was, from what was recorded then: never the text and the kind of today (§۱۳۴)
    const firstKind = events.find((e) => e.event_kind === 'reclassified');
    const firstText = events.find((e) => e.event_kind === 'created')?.after_value || [...revisions].sort((a, b) => a.at.localeCompare(b.at))[0]?.beforeText || thought.text;

    const entries: import('../../../src/types/index.ts').ThoughtHistoryEntry[] = [
      {
        kind: 'created',
        at: thought.createdAt,
        actor: 'user',
        details: {
          afterText: firstText,
          afterKind: firstKind ? firstKind.before_value as ThoughtKind | null : thought.kind,
          sourceNoteId: thought.sourceNoteId,
          sourceQuote: thought.sourceQuote,
          parentIds: parents.map((p) => p.id),
        },
      },
    ];

    for (const r of revisions) {
      entries.push({
        kind: 'revision',
        at: r.at,
        actor: 'user',
        details: { beforeText: r.beforeText, afterText: r.afterText },
      });
    }

    for (const ev of events) {
      if (ev.event_kind === 'reclassified') {
        entries.push({
          kind: 'reclassification',
          at: ev.at,
          actor: ev.actor,
          details: { beforeKind: ev.before_value as ThoughtKind, afterKind: ev.after_value as ThoughtKind },
        });
      } else if (ev.event_kind === 'source_line_deleted' || ev.event_kind === 'source_note_deleted') {
        entries.push({ kind: ev.event_kind, at: ev.at, actor: ev.actor, details: {} });
      } else if (ev.event_kind === 'moved') {
        const why = events.find((e) => e.event_kind === 'moved_why' && e.at === ev.at && e.after_value === ev.after_value)?.before_value;
        entries.push({ kind: 'moved', at: ev.at, actor: ev.actor, details: { beforeNodeId: ev.before_value ?? undefined, afterNodeId: ev.after_value ?? undefined, ...(why ? { reason: why } : {}) } });
      } else if (ev.event_kind === 'working' || ev.event_kind === 'not_working' || ev.event_kind === 'review_date') {
        entries.push({ kind: ev.event_kind, at: ev.at, actor: ev.actor, details: ev.after_value ? { reviewBy: ev.after_value } : {} });
      } else if (ev.event_kind === 'confirmed' || ev.event_kind === 'refuted') {
        entries.push({ kind: ev.event_kind, at: ev.at, actor: ev.actor, details: { ...(ev.after_value ? { objectId: ev.after_value } : {}), ...(ev.before_value ? { note: ev.before_value } : {}) } });
      } else if (ev.event_kind === 'truth_history') {
        try { entries.push({ kind: 'truth_history', at: ev.at, actor: ev.actor, details: { change: JSON.parse(ev.after_value ?? '{}') } }); } catch { /* unreadable: skipped, the row stays */ }
      } else if (ev.event_kind === 'set_aside' || ev.event_kind === 'kept_as_note' || ev.event_kind === 'became_thought' || ev.event_kind === 'reopened' || ev.event_kind === 'rests_on') {
        entries.push({ kind: ev.event_kind, at: ev.at, actor: ev.actor, details: {} });
      } else if (ev.event_kind === 'resolved') {
        entries.push({
          kind: 'resolved',
          at: ev.at,
          actor: ev.actor,
          details: { objectId: ev.after_value ?? undefined },
        });
      }
    }

    entries.sort((a, b) => a.at.localeCompare(b.at));

    // what an entry's id names today (an item she merged, archived or renamed since says so); an id that names nothing is of something deleted
    const made: import('../../../src/types/index.ts').ThoughtHistoryReport['made'] = {};
    for (const id of new Set(entries.flatMap((e) => (e.details.objectId ? [e.details.objectId] : [])))) {
      const o = this.getObject(s, id);
      const n = o ? undefined : this.listNodes(s).find((x) => x.id === id);
      if (o) made[id] = { object: { id, title: o.title, status: o.status } };
      else if (n) made[id] = { section: n.label };
    }

    // the whole note became this one thought: what it said before is this thought's past
    const paired = this.hasPairedNote(s, thoughtId) ? this.getNote(s, thoughtId) : undefined;
    const row = thought.sourceNoteId ? this.getNote(s, thought.sourceNoteId) : undefined;
    const inRow = row ? this.listThoughts(s, { includeResolved: true }).filter((t) => t.sourceNoteId === row.id) : [];
    const noteTexts = paired ? this.listTextVersions(s, 'note', paired.id) : row && inRow.length === 1 && keepsThoughtsOnly(row, inRow) ? this.listTextVersions(s, 'note', row.id) : [];

    return {
      made,
      noteTexts,
      parents: parents.map((p) => ({ id: p.id, text: p.text })),
      thought,
      entries,
      derivedThoughts,
      proposedObject,
    };
  },

  /** `byHand`: the truth she made from this very thought with «به حقیقت» (createObject, decisions §۶۴) — Confirmed is right there */
  resolveThought(this: Repo, s: Scope, id: string, resolution: { objectId?: string; nodeId?: string; byHand?: boolean; again?: boolean }): Thought {
    const cur = this.getThought(s, id);
    if (!cur) throw new RepoError('not_found', 'فکر پیدا نشد.');
    if (resolution.objectId) {
      const object = this.getObject(s, resolution.objectId);
      const mine = !!resolution.byHand && object?.status === 'Confirmed' && object.source?.thoughtId === id;
      if (!object || (object.status !== 'Proposed' && !mine)) throw new RepoError('invalid', 'فکر فقط با دانش پیشنهادی می‌تواند تبدیل شود.');
      // `again`: a proposal that had closed it is back from the archive; what it said then is not judged now
      if (!resolution.again && needsAnswer(cur.kind) && !isAnswer(cur.text, object.content)) throw new RepoError('invalid', askAnswer(cur.kind, object.content));
    } else if (resolution.nodeId) this.requireNode(s, resolution.nodeId);
    else throw new RepoError('invalid', 'نتیجهٔ تبدیل فکر مشخص نیست.');
    const at = now();
    changeThought(this.db, s, id, { status: 'resolved', resolvedObjectId: resolution.objectId ?? null, updatedAt: at }, { event: 'resolved', before: 'open', after: resolution.objectId ?? resolution.nodeId });
    return this.getThought(s, id)!;
  },

  /**
   * «کنار گذاشتن»: an open thought she no longer needs (written by mistake, or it stopped mattering) leaves «فکر» without becoming
   * anything. It is closed, not erased: the row, its note line and its history stay, and `reopenThought` (the toast's «واگرد») brings
   * it back as it was. A thought that became knowledge, or an assumption under review, is closed by those paths, not this one.
   */
  setAsideThought(this: Repo, s: Scope, id: string): Thought {
    const cur = this.getThought(s, id);
    if (!cur) throw new RepoError('not_found', 'فکر پیدا نشد.');
    if (cur.status !== 'open') return cur;
    const at = now();
    changeThought(this.db, s, id, { status: 'resolved', resolvedObjectId: null, updatedAt: at }, { event: 'set_aside', before: 'open' });
    return this.getThought(s, id)!;
  },

  hasPairedNote(this: Repo, s: Scope, id: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM thought_events WHERE thought_id = ? AND event_kind = 'kept_as_note' AND after_value = ? AND workspace_id = ? AND user_id = ?").get(id, id, s.workspaceId, s.userId);
  },

  /**
   * «نگه داشتن به‌عنوان یادداشت»: what she wrote as a thought was only text to keep (minutes, a message). Its words become a note of the
   * same section with the day she wrote them, and the thought closes saying so. Nothing is moved or erased: the thought keeps its row
   * and history, its kind too. Only one that holds nothing a note cannot keep (`onlyWords`, decisions §۱۱۰).
   */
  keepThoughtAsNote(this: Repo, s: Scope, id: string): { thought: Thought; note: Note } {
    const cur = this.getThought(s, id);
    if (!cur) throw new RepoError('not_found', 'فکر پیدا نشد.');
    if (cur.status !== 'open') throw new RepoError('invalid', 'این فکر بسته است.');
    const row = cur.sourceNoteId && !cur.sourceState && cur.sourceLine !== undefined ? this.getNote(s, cur.sourceNoteId) : undefined;
    if (!onlyWords(cur, row && cur.kind === 'open_decision' ? optionsOf(row.content, cur.sourceLine!, [], []).length : 0, this.listRelationships(s).some((r) => r.sourceId === id || r.targetId === id))) throw new RepoError('invalid', 'این فکر گزینه، برچسب، وابستگی، بازبینی یا نشست دارد که در یادداشت جا ندارد.');
    return this.db.transaction(() => {
      const at = now();
      const paired = this.getNote(s, id);
      if (paired && (!paired.asThought || (cur.sourceNoteId !== id && !this.hasPairedNote(s, id)))) throw new RepoError('conflict', 'این رکورد هم‌اکنون یادداشت است.');
      if (paired) {
        this.db.prepare('UPDATE notes SET content = ?, as_thought = 0, node_id = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(cur.text, cur.nodeId, at, id, s.workspaceId, s.userId);
      } else {
        this.createNote(s, cur.nodeId, cur.text, { asNote: true, conversion: { id, createdAt: cur.createdAt } });
        const inRow = row ? this.listThoughts(s, { includeResolved: true }).filter((t) => t.sourceNoteId === row.id) : [];
        if (row && inRow.length === 1 && keepsThoughtsOnly(row, inRow)) this.putTextVersionsBack(s, 'note', id, this.listTextVersions(s, 'note', row.id));
      }
      changeThought(this.db, s, id, { status: 'resolved', resolvedObjectId: null, updatedAt: at }, { event: 'kept_as_note', before: 'open', after: id });
      return { thought: this.getThought(s, id)!, note: this.getNote(s, id)! };
    })();
  },
  /** a closed thought open again; a paired note changes kind rather than leaving both active */
  reopenThought(this: Repo, s: Scope, id: string): Thought {
    const cur = this.getThought(s, id);
    if (!cur) throw new RepoError('not_found', 'فکر پیدا نشد.');
    if (cur.status === 'open') return cur;
    if (cur.refutedAt) throw new RepoError('invalid', 'این فرض بازبینی شده و بسته است.');
    if (cur.closedAs?.how === 'note' && this.getNote(s, id)?.asThought === false && this.hasPairedNote(s, id)) return this.noteToThought(s, id).thought;
    const at = now();
    changeThought(this.db, s, id, { status: 'open', resolvedObjectId: null, updatedAt: at }, { event: 'reopened', before: 'resolved' });
    return this.getThought(s, id)!;
  },

  /**
   * The options of an open decision are the lines under it in its note (src/core/decisionOptions.ts). A decision with no line of its
   * own (made by «ساخت فکر ترکیبی» or «ساخت فکر تازه از این», or its note or line deleted) had nowhere to keep them, so the
   * «گزینه‌ها» button was missing on it. It gets a note of its own in its section, holding just its line, and is anchored to that
   * line (so the note's sync sees the SAME thought, never a twin). A decision that already has its line is returned as it is.
   */
  anchorDecisionNote(this: Repo, s: Scope, id: string): { thought: Thought; note?: Note } {
    const cur = this.getThought(s, id);
    if (!cur) throw new RepoError('not_found', 'فکر پیدا نشد.');
    if (cur.kind !== 'open_decision' || cur.status !== 'open') throw new RepoError('invalid', 'گزینه‌ها فقط برای یک تصمیم باز است.');
    const has = cur.sourceNoteId && !cur.sourceState && cur.sourceLine !== undefined && cur.sourceLine >= 0 ? this.getNote(s, cur.sourceNoteId) : undefined;
    if (has) return { thought: cur };
    const content = `[تصمیم باز] ${cur.text.split(/\r?\n/).map((l) => l.trim()).join(' \\\n')}`;
    const item = parseThinking(content)[0];
    if (!item) throw new RepoError('invalid', 'متن این تصمیم خالی است.');
    this.assertRoom(s.userId, content.length * 2);
    const nodeId = cur.nodeId;
    const at = now();
    const note: Note = { id: newId('note'), workspaceId: s.workspaceId, nodeId, content, asThought: true, createdAt: at, updatedAt: at };
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO notes (id, user_id, workspace_id, node_id, content, created_at, updated_at, as_thought) VALUES (?,?,?,?,?,?,?,1)').run(note.id, s.userId, s.workspaceId, nodeId, content, at, at);
      changeThought(this.db, s, id, { sourceNoteId: note.id, sourceLine: item.line, sourceLineKey: item.hash, sourceQuote: item.text, sourceState: null, updatedAt: at }, { quiet: 'a place for its options; its words and kind are the same' });
    })();
    return { thought: this.getThought(s, id)!, note };
  },

  /**
   * Thoughts that change section because of a step on something else (their note moved, a section was removed, or its removal undone). Each
   * gets its «moved» event, and `why` when it was not she who moved it; the day it was last touched stays, as nobody touched the thought itself.
   */
  carryThoughts(this: Repo, s: Scope, ids: string[], to: string, why?: string): void {
    const at = now();
    for (const id of new Set(ids)) {
      const t = this.db.prepare('SELECT node_id FROM thoughts WHERE id = ? AND workspace_id = ? AND user_id = ?').get(id, s.workspaceId, s.userId) as { node_id: string } | undefined;
      if (t && t.node_id !== to) changeThought(this.db, s, id, { nodeId: to }, [{ event: 'moved', before: t.node_id, after: to }, ...(why ? [{ event: 'moved_why', before: why, after: to } as const] : [])], at);
    }
  },

  /** one thought to another section (a contradiction «هر دو درست‌اند؛ بخش‌ها را جدا کن» on an assumption), with its «moved» event */
  moveThoughtToNode(this: Repo, s: Scope, id: string, nodeId: string): Thought {
    const cur = this.getThought(s, id);
    if (!cur) throw new RepoError('not_found', 'فکر پیدا نشد.');
    if (nodeId) this.requireNode(s, nodeId);
    if (cur.nodeId === nodeId) return cur;
    const at = now();
    changeThought(this.db, s, id, { nodeId, updatedAt: at }, { event: 'moved', before: cur.nodeId, after: nodeId });
    this.recordFollowsThoughts(s, cur.sourceNoteId);
    if (cur.sourceNoteId !== cur.id) this.recordFollowsThoughts(s, cur.id);
    return this.getThought(s, id)!;
  },

  /** the event + columns of «رویش کار می‌کنم» (one place, so a new thought and a raw one turned working are the same) */
  markWorking(this: Repo, s: Scope, id: string, reviewBy: string | null, at: string = now()): void {
    changeThought(this.db, s, id, { workingSince: at, reviewBy, updatedAt: at }, { event: 'working', after: reviewBy });
  },

  /**
   * The day an open thought is looked at again (decisions §۱۲۴): any kind, or none. A thought is what has no answer yet, so what it can
   * wait for is a day; nothing else about it goes out of date. On that day it is asked about in «منتظر تو». `null` takes the day off.
   */
  setThoughtReview(this: Repo, s: Scope, id: string, reviewBy: string | null): Thought {
    const cur = this.getThought(s, id);
    if (!cur) throw new RepoError('not_found', 'فکر پیدا نشد.');
    if (cur.status !== 'open') throw new RepoError('invalid', 'این فکر بسته است.');
    if (reviewBy !== null && !DATE.test(reviewBy)) throw new RepoError('invalid', 'تاریخ بازبینی معتبر نیست.');
    if ((reviewBy ?? undefined) === cur.reviewBy) return cur;
    const at = now();
    changeThought(this.db, s, id, { reviewBy, updatedAt: at }, { event: 'review_date', before: cur.reviewBy, after: reviewBy });
    return this.getThought(s, id)!;
  },

  /**
   * An assumption's state (docs/decisions §۵۸): `working: true` = «رویش کار می‌کنم» (with an optional review date),
   * `working: false` = back to a raw assumption (an undo, or she stopped working on it); `reviewBy` alone is the date (setThoughtReview).
   * Never on another kind, never on a closed thought.
   */
  setAssumptionWork(this: Repo, s: Scope, id: string, input: { working?: boolean; reviewBy?: string | null }): Thought {
    const cur = this.getThought(s, id);
    if (!cur) throw new RepoError('not_found', 'فکر پیدا نشد.');
    // the date alone is any open thought's (§۱۲۴); «رویش کار می‌کنم» is an assumption's
    if (input.working === undefined) return input.reviewBy === undefined ? cur : this.setThoughtReview(s, id, input.reviewBy);
    if (cur.kind !== 'assumption') throw new RepoError('invalid', 'فقط روی یک فرض می‌شود «رویش کار می‌کنم» زد.');
    if (cur.status !== 'open') throw new RepoError('invalid', 'این فرض بازبینی شده و بسته است.');
    if (input.reviewBy !== undefined && input.reviewBy !== null && !DATE.test(input.reviewBy)) throw new RepoError('invalid', 'تاریخ بازبینی معتبر نیست.');
    const at = now();
    if (input.working === true && !cur.workingSince) this.markWorking(s, id, input.reviewBy !== undefined ? input.reviewBy : cur.reviewBy ?? null, at);
    else if (input.working === false && cur.workingSince) {
      // its day stays: she stops sending it in requests, and says nothing about when she wants to see it again
      changeThought(this.db, s, id, { workingSince: null, updatedAt: at }, { event: 'not_working' });
    } else if (input.reviewBy !== undefined) return this.setThoughtReview(s, id, input.reviewBy);
    return this.getThought(s, id)!;
  },

  /**
   * «نشست» (decisions §۱۸۰): what stands beside this thought and what she is writing about it, stored as she left it. It is no change of the
   * thought (its text, its version and the day it was touched stay), and its history says nothing: a draft is written every few seconds.
   * `seen` = the stored one she worked on; another tab's newer one is never overwritten in silence.
   */
  saveThoughtSession(this: Repo, s: Scope, id: string, raw: unknown, seen: string | null): Thought {
    const cur = this.getThought(s, id);
    if (!cur) throw new RepoError('not_found', 'فکر پیدا نشد.');
    if ((cur.session?.at ?? null) !== seen) throw new RepoError('conflict', 'این نشست در جای دیگری عوض شده است؛ آخرین حالتش را ببین و دوباره بنویس.');
    const next = raw === null ? null : readSession(raw);
    if (raw !== null && !next) throw new RepoError('invalid', 'منبع‌های این نشست خوانده نشد.');
    if (next && next.sources.length > LIMITS.sessionSources) throw new RepoError('invalid', sessionSourcesLimitMessage());
    const had = new Set((cur.session?.sources ?? []).map(sourceKey));
    // a source that is gone since stays until she takes it out; a new one is something of this space, in a version it has had
    for (const x of next?.sources ?? []) {
      if (had.has(sourceKey(x))) continue;
      const o = x.kind === 'object' ? this.getObject(s, x.id) : undefined;
      const there = x.kind === 'object' ? !!o && x.version! <= o.version : x.kind === 'note' ? !!this.getNote(s, x.id) : x.kind === 'thought' ? x.id !== id && !!this.getThought(s, x.id) : !!this.getDeliverable(s, x.id);
      if (!there) throw new RepoError('invalid', 'یکی از منبع‌هایی که انتخاب کردی دیگر در این فضا نیست.');
    }
    const session = emptySession(next) ? null : { ...next!, at: now() };
    this.assertRoom(s.userId, (session?.draft?.length ?? 0) - (cur.session?.draft?.length ?? 0));
    // two saves in one millisecond must not carry the same mark
    if (session && session.at === cur.session?.at) session.at = new Date(Date.parse(session.at) + 1).toISOString();
    changeThought(this.db, s, id, { session }, { quiet: 'the work on it is not a change of it' });
    return this.getThought(s, id)!;
  },

  /** when the review date of a working assumption was last set: its last date event, else when she started working on it */
  assumptionLastLook(this: Repo, s: Scope, id: string): string | undefined {
    const r = this.db.prepare("SELECT MAX(at) AS at FROM thought_events WHERE thought_id = ? AND workspace_id = ? AND user_id = ? AND event_kind IN ('working', 'review_date')").get(id, s.workspaceId, s.userId) as { at: string | null } | undefined;
    const cur = r?.at ? undefined : this.getThought(s, id);
    return r?.at ?? cur?.workingSince ?? cur?.createdAt;
  },

  /**
   * The review of an assumption, three ways, none of them automatic (docs/decisions §۵۸):
   *   • 'right'  «درست بود»: it becomes a fact in «مبنا» (Confirmed: she just said so), in the same section, with her optional
   *              evidence or note under the text; the fact keeps «از فرض آمد» (source.thoughtId) and the thought is resolved to it
   *   • 'wrong'  «غلط بود»: closed and kept in history (refuted_at), with her optional note
   *   • 'later'  «هنوز زود است»: a new review date — the one she gives, else the next look when there can be new evidence
   *              (assumptions.ts → nextLookDays), counted from today
   * A raw assumption can be reviewed too (a fact she just checked needs no working stage first).
   */
  reviewAssumption(this: Repo, s: Scope, id: string, input: { verdict: 'right' | 'wrong' | 'later'; note?: string; /** where the fact is kept, asked only of an assumption that has no section */ nodeId?: string; reviewBy?: string; title?: string }): { thought: Thought; object?: ContextObject } {
    const cur = this.getThought(s, id);
    if (!cur) throw new RepoError('not_found', 'فکر پیدا نشد.');
    // «هنوز زود است» is an answer about any thought whose day came; right or wrong is asked of an assumption only
    if (cur.kind !== 'assumption' && input.verdict !== 'later') throw new RepoError('invalid', 'فقط یک فرض بازبینی می‌شود.');
    if (cur.status !== 'open') throw new RepoError('invalid', 'این فرض پیش‌تر بازبینی شده است.');
    const note = typeof input.note === 'string' ? input.note.trim().slice(0, 2000) : '';
    const at = now();
    if (input.verdict === 'later') {
      let next = input.reviewBy;
      if (next !== undefined && !DATE.test(next)) throw new RepoError('invalid', 'تاریخ بازبینی معتبر نیست.');
      if (!next) next = addDays(tehranDay(new Date(at)), thoughtNextLookDays(cur, this.assumptionLastLook(s, id)));
      return { thought: this.setThoughtReview(s, id, next) };
    }
    return this.db.transaction(() => {
      if (input.verdict === 'wrong') {
        changeThought(this.db, s, id, { status: 'resolved', refutedAt: at, workingSince: cur.workingSince ?? at, updatedAt: at }, { event: 'refuted', before: note || null });
        return { thought: this.getThought(s, id)! };
      }
      if (input.verdict !== 'right') throw new RepoError('invalid', 'نتیجهٔ بازبینی معتبر نیست.');
      const nodeId = cur.nodeId || input.nodeId;
      if (!nodeId) throw new RepoError('invalid', 'این فرض بخشی ندارد؛ اول بگو در کدام بخش به مبنا برود.');
      const title = (input.title?.trim() || guessTitle(cur.text)).slice(0, 200);
      const content = note ? `${cur.text}\n\nشاهد: ${note}` : cur.text;
      const object = this.createObject(s, {
        type: 'Fact', status: 'Confirmed', provenance: 'User Input', title, content, nodeId, ...(cur.facets ? { facets: cur.facets } : {}),
        source: { kind: 'user', thoughtId: id, quote: cur.text, reason: 'از فرض آمد: بازبینی شد و درست بود', at },
      }, { actor: 'user', reason: note ? `بازبینی فرض: درست بود (شاهد: ${note.slice(0, 120)})` : 'بازبینی فرض: درست بود' }, { reviewedAssumption: true });
      changeThought(this.db, s, id, { status: 'resolved', resolvedObjectId: object.id, workingSince: cur.workingSince ?? at, updatedAt: at }, { event: 'confirmed', before: note || null, after: object.id });
      return { thought: this.getThought(s, id)!, object };
    })();
  },
};
