/**
 * Thoughts: stable identity, revisions, about, derivation, promotion (docs/current/engineering/data-model.md → قرارداد Thinking).
 * Part of the Repo (server/db/repo/index.ts): the methods are mixed into `Repo`, so `this` is the whole Repo and every
 * call and every transaction behaves exactly as when it was one class. See docs/current/engineering/architecture.md → «نقشهٔ پوشه‌ها».
 */
import { recordErased } from '../erasures.ts';
import type { Repo } from './index.ts';
import { RepoError, Scope, cleanFacets, newId, now, rowToThought } from './shared.ts';
import { thoughtNextLookDays } from '../../../src/core/assumptions.ts';
import { guessTitle } from '../../../src/core/knowledgeGuess.ts';
import { addDays, tehranDay } from '../../../src/core/tehranDate.ts';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
import { normalizeFa } from '../../../src/core/contextEngine.ts';
import { lineOrigins } from '../../../src/core/noteEdits.ts';
import { optionsOf } from '../../../src/core/decisionOptions.ts';
import { keepsThoughtsOnly, onlyWords } from '../../../src/core/noteRecord.ts';
import { lineHash, parseThinking } from '../../../src/core/thinkingMarkers.ts';
import type { ContextObject, Note, ObjectSource, Thought, ThoughtKind, ThoughtRevision } from '../../../src/types/index.ts';

type ClosedAs = NonNullable<Thought['closedAs']>;
/** how each closed thought that became no item was closed: the last closing in its history (a thought closed again was opened between) */
function closings(repo: Repo, s: Scope, thoughtId?: string): Map<string, ClosedAs> {
  const rows = repo.db.prepare(`SELECT thought_id, event_kind, after_value FROM thought_events WHERE workspace_id = ? AND user_id = ? AND event_kind IN ('set_aside','kept_as_note','resolved')${thoughtId ? ' AND thought_id = ?' : ''} ORDER BY at, id`)
    .all(...[s.workspaceId, s.userId, ...(thoughtId ? [thoughtId] : [])]) as Array<{ thought_id: string; event_kind: string; after_value: string | null }>;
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
  listThoughts(this: Repo, s: Scope, opts: { includeResolved?: boolean } = {}): Thought[] {
    const status = opts.includeResolved ? '' : " AND status = 'open'";
    const rows = this.db.prepare(`SELECT * FROM thoughts WHERE workspace_id = ? AND user_id = ?${status} ORDER BY created_at, id`).all(s.workspaceId, s.userId) as Array<Record<string, unknown>>;
    const aboutMap = new Map<string, { objectIds: string[]; nodeIds: string[] }>();
    const aboutRows = this.db.prepare('SELECT thought_id, target_kind, target_id FROM thought_about WHERE workspace_id = ? AND user_id = ?').all(s.workspaceId, s.userId) as Array<{ thought_id: string; target_kind: string; target_id: string }>;
    for (const a of aboutRows) {
      let cur = aboutMap.get(a.thought_id);
      if (!cur) { cur = { objectIds: [], nodeIds: [] }; aboutMap.set(a.thought_id, cur); }
      if (a.target_kind === 'object') cur.objectIds.push(a.target_id);
      else if (a.target_kind === 'node') cur.nodeIds.push(a.target_id);
    }
    const closed = opts.includeResolved ? closings(this, s) : undefined;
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
    return withClosing(rowToThought(r, about), r.status === 'resolved' ? closings(this, s, id).get(id) : undefined);
  },

  insertThought(this: Repo, s: Scope, input: { id?: string; nodeId: string; kind: ThoughtKind | null; text: string; sourceNoteId?: string; sourceLine?: number; sourceLineKey?: string; sourceQuote?: string; inferred?: boolean; status?: Thought['status']; resolvedObjectId?: string; at?: string; about?: Array<{ kind: 'object' | 'node'; id: string }>; working?: boolean; reviewBy?: string }): Thought {
    if (!input.text.trim()) throw new RepoError('invalid', 'متن فکر لازم است.');
    if (input.working && input.kind !== 'assumption') throw new RepoError('invalid', 'فقط روی یک فرض می‌شود «رویش کار می‌کنم» زد.');
    if (input.reviewBy !== undefined && !DATE.test(input.reviewBy)) throw new RepoError('invalid', 'تاریخ بازبینی معتبر نیست.');
    this.requireNode(s, input.nodeId);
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
    this.db.prepare(`INSERT INTO thoughts (id,user_id,workspace_id,node_id,kind,text,status,source_note_id,source_line,source_line_key,source_quote,inferred,resolved_object_id,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(thought.id, s.userId, s.workspaceId, thought.nodeId, thought.kind, thought.text, thought.status,
      thought.sourceNoteId ?? null, thought.sourceLine ?? null, thought.sourceLineKey ?? null, thought.sourceQuote ?? null, thought.inferred ? 1 : 0,
      thought.resolvedObjectId ?? null, thought.createdAt, thought.updatedAt);

    this.db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(newId('th_ev'), thought.id, s.userId, s.workspaceId, 'created', null, thought.text, 'user', at);
    if (input.working) this.markWorking(s, thought.id, input.reviewBy ?? null, at);

    const insAbout = this.db.prepare('INSERT OR IGNORE INTO thought_about (thought_id,target_kind,target_id,user_id,workspace_id,created_at) VALUES (?,?,?,?,?,?)');
    if (input.about?.length) {
      for (const target of input.about) insAbout.run(thought.id, target.kind, target.id, s.userId, s.workspaceId, at);
    } else if (input.text.includes('@«')) {
      const TOKEN = /@«([^»\n]+)»/g;
      const matches = [...input.text.matchAll(TOKEN)];
      if (matches.length > 0) {
        const objects = this.listObjects(s);
        const nodes = this.listNodes(s);
        for (const m of matches) {
          const k = normalizeFa(m[1].replace(/\s+/g, ' ').trim());
          const wsObjs = objects.filter((o) => normalizeFa(o.title.replace(/\s+/g, ' ').trim()) === k);
          if (wsObjs.length === 1) {
            insAbout.run(thought.id, 'object', wsObjs[0].id, s.userId, s.workspaceId, at);
            continue;
          }
          if (wsObjs.length > 1) continue;
          const wsNodes = nodes.filter((n) => normalizeFa(n.label.replace(/\s+/g, ' ').trim()) === k);
          if (wsNodes.length === 1) {
            insAbout.run(thought.id, 'node', wsNodes[0].id, s.userId, s.workspaceId, at);
          }
        }
      }
    }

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
  syncNoteThoughts(this: Repo, s: Scope, note: Note, opts: { imported?: boolean; before?: string; questions?: Set<string> } = {}): void {
    const { imported = false, before, questions } = opts;
    const current = this.db.prepare('SELECT * FROM thoughts WHERE workspace_id = ? AND user_id = ? AND source_note_id = ? ORDER BY source_line,id').all(s.workspaceId, s.userId, note.id) as Array<Record<string, unknown>>;
    const anchored = current.filter((t) => t.source_line !== null).map((r) => rowToThought(r));
    const used = new Set<string>();
    const pairs = parseThinking(note.content).map((item, ordinal) => ({ item, ordinal, thought: undefined as Thought | undefined, edited: false }));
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
    const event = (id: string, kind: 'became_thought' | 'reclassified', was: string | null, is: string | null) => {
      this.db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(newId('th_ev'), id, s.userId, s.workspaceId, kind, was, is, 'user', at);
    };
    for (const p of pairs) {
      const { item, thought } = p;
      if (!thought) { // 4. really new
        if (item.inferred && !(imported && note.asThought === undefined) && !questions?.has(item.hash)) continue;
        const made = this.insertThought(s, {
          ...(imported && current.length === 0 ? { id: `imported_thought_${note.id}_${p.ordinal}` } : {}), nodeId: note.nodeId, kind: item.kind, text: item.text, sourceNoteId: note.id,
          sourceLine: item.line, sourceLineKey: item.hash, sourceQuote: item.text, inferred: item.inferred,
          at: note.createdAt,
        });
        if (before !== undefined) event(made.id, 'became_thought', null, note.id);
        continue;
      }
      const kept = keepsKind(thought, item);
      const kind = kept || thought.status !== 'open' ? thought.kind : item.kind;
      const inferred = (kept || thought.status !== 'open' ? thought.inferred : item.inferred) ? 1 : 0;
      if (before !== undefined && kind !== thought.kind) event(thought.id, 'reclassified', thought.kind, kind);
      if (p.edited) {
        if (thought.status === 'open') this.reviseThought(s, thought.id, item.text); // same id; cosmetic changes record nothing
        this.db.prepare('UPDATE thoughts SET kind = ?, inferred = ?, source_line = ?, source_line_key = ?, source_quote = ?, source_state = NULL, updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?')
          .run(kind, inferred, item.line, item.hash, item.text, at, thought.id, s.workspaceId, s.userId);
        continue;
      }
      if (thought.kind !== kind || !!thought.inferred !== !!inferred || thought.sourceLine !== item.line || thought.sourceState) {
        this.db.prepare('UPDATE thoughts SET kind = ?, inferred = ?, source_line = ?, source_state = NULL, updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?')
          .run(kind, inferred, item.line, at, thought.id, s.workspaceId, s.userId);
      }
    }
    for (const t of anchored) { // the line is gone: the thought stays, open, and says so
      if (used.has(t.id) || t.sourceState === 'line_deleted') continue;
      this.db.prepare("UPDATE thoughts SET source_state = 'line_deleted', updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?").run(at, t.id, s.workspaceId, s.userId);
      this.db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(newId('th_ev'), t.id, s.userId, s.workspaceId, 'source_line_deleted', null, null, 'user', at);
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
        this.db.prepare('UPDATE context_objects SET source = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(JSON.stringify(rest), o.id, w, s.userId);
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
        this.db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)')
          .run(newId('th_ev'), id, s.userId, s.workspaceId, 'revised', cur.text, text, 'user', at);
      }
      if (moved) {
        this.db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)')
          .run(newId('th_ev'), id, s.userId, s.workspaceId, 'moved', cur.nodeId, nextNodeId, 'user', at);
      }
      if (text.includes('@«')) {
        const TOKEN = /@«([^»\n]+)»/g;
        const matches = [...text.matchAll(TOKEN)];
        if (matches.length > 0) {
          const objects = this.listObjects(s);
          const nodes = this.listNodes(s);
          const insAbout = this.db.prepare('INSERT OR IGNORE INTO thought_about (thought_id,target_kind,target_id,user_id,workspace_id,created_at) VALUES (?,?,?,?,?,?)');
          for (const m of matches) {
            const k = normalizeFa(m[1].replace(/\s+/g, ' ').trim());
            const wsObjs = objects.filter((o) => normalizeFa(o.title.replace(/\s+/g, ' ').trim()) === k);
            if (wsObjs.length === 1) {
              insAbout.run(id, 'object', wsObjs[0].id, s.userId, s.workspaceId, at);
              continue;
            }
            if (wsObjs.length > 1) continue;
            const wsNodes = nodes.filter((n) => normalizeFa(n.label.replace(/\s+/g, ' ').trim()) === k);
            if (wsNodes.length === 1) {
              insAbout.run(id, 'node', wsNodes[0].id, s.userId, s.workspaceId, at);
            }
          }
        }
      }
      // a new wording is a new version (Context Replay: an output that carried a working assumption sees it changed); a cosmetic edit is not
      const bump = textChanged ? 1 : 0;
      this.db.prepare('UPDATE thoughts SET text = ?, node_id = ?, updated_at = ?, version = version + ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(text, nextNodeId, at, bump, id, s.workspaceId, s.userId);
      // her labels, only when the caller names them (an old client does not, and must not clear them)
      if (Array.isArray(opts?.facets)) { const f = cleanFacets(opts.facets); this.db.prepare('UPDATE thoughts SET facets = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(f ? JSON.stringify(f) : null, id, s.workspaceId, s.userId); }
      if (moved) this.recordFollowsThoughts(s, cur.sourceNoteId);
    })();
    return { thought: this.getThought(s, id)!, revisions: this.listThoughtRevisions(s, id) };
  },

  reclassifyThought(this: Repo, s: Scope, id: string, kind: ThoughtKind | null): Thought {
    const cur = this.getThought(s, id);
    if (!cur) throw new RepoError('not_found', 'فکر پیدا نشد.');
    const at = now();
    this.db.prepare('UPDATE thoughts SET kind = ?, inferred = 0, updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?')
      .run(kind, at, id, s.workspaceId, s.userId);
    this.db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(newId('th_ev'), id, s.userId, s.workspaceId, 'reclassified', cur.kind, kind, 'user', at);
    return this.getThought(s, id)!;
  },

  /**
   * A row that only keeps thoughts (core/noteRecord.ts) goes with them: once all of them are in one other section, so is it. Left
   * behind, it was a «note» nobody sees that still made an empty section not empty.
   */
  recordFollowsThoughts(this: Repo, s: Scope, noteId: string | undefined): void {
    const note = noteId ? this.getNote(s, noteId) : undefined;
    if (!note) return;
    const mine = this.listThoughts(s, { includeResolved: true }).filter((t) => t.sourceNoteId === note.id);
    const [to, ...others] = [...new Set(mine.map((t) => t.nodeId))];
    if (!to || others.length || to === note.nodeId || !keepsThoughtsOnly(note, mine)) return;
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
      this.db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(newId('th_ev'), thoughtId, s.userId, s.workspaceId, 'about_updated', null, JSON.stringify(targets), 'user', at);
    })();
    return this.getThought(s, thoughtId)!;
  },

  getThoughtAbout(this: Repo, s: Scope, thoughtId: string): { objectIds: string[]; nodeIds: string[] } {
    const rows = this.db.prepare('SELECT target_kind, target_id FROM thought_about WHERE thought_id = ? AND workspace_id = ? AND user_id = ?').all(thoughtId, s.workspaceId, s.userId) as Array<{ target_kind: string; target_id: string }>;
    return {
      objectIds: rows.filter((r) => r.target_kind === 'object').map((r) => r.target_id),
      nodeIds: rows.filter((r) => r.target_kind === 'node').map((r) => r.target_id),
    };
  },

  listThoughtsAbout(this: Repo, s: Scope, objectId: string): Thought[] {
    const targetThoughtIds = (this.db.prepare("SELECT thought_id FROM thought_about WHERE target_kind = 'object' AND target_id = ? AND workspace_id = ? AND user_id = ?").all(objectId, s.workspaceId, s.userId) as Array<{ thought_id: string }>).map((r) => r.thought_id);
    const seen = new Set(targetThoughtIds);
    const all = this.listThoughts(s, { includeResolved: true });
    const obj = this.getObject(s, objectId);
    if (obj) {
      const token = `@«${obj.title}»`;
      for (const t of all) {
        if (!seen.has(t.id) && t.text.includes(token)) {
          seen.add(t.id);
        }
      }
    }
    return [...seen].map((id) => this.getThought(s, id)).filter((t): t is Thought => !!t);
  },

  listThoughtsInScope(this: Repo, s: Scope, nodeIds: string[]): Thought[] {
    const set = new Set(nodeIds);
    const all = this.listThoughts(s, { includeResolved: true });
    const objects = this.listObjects(s);
    const nodes = this.listNodes(s);
    return all.filter((t) => {
      if (set.has(t.nodeId)) return true;
      if (t.aboutNodeIds?.some((id) => set.has(id))) return true;
      const at = new Map(objects.map((o) => [o.id, o.nodeId]));
      if (t.aboutObjectIds?.some((id) => { const n = at.get(id); return !!n && set.has(n); })) return true;
      return false;
    });
  },

  deriveThought(this: Repo, s: Scope, input: { parentIds: string[]; nodeId: string; kind: ThoughtKind | null; text: string }): { thought: Thought; derivedFrom: string[] } {
    const parents = [...new Set(input.parentIds)];
    if (!parents.length) throw new RepoError('invalid', 'فکر تازه باید دست‌کم یک فکر مبدأ داشته باشد.');
    const parentThoughts = parents.map((id) => this.getThought(s, id));
    if (parentThoughts.some((t) => !t)) throw new RepoError('not_found', 'یکی از فکرهای مبدأ پیدا نشد.');
    this.requireNode(s, input.nodeId);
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

  getThoughtSources(this: Repo, s: Scope, thoughtId: string): { note?: Note; parents: Thought[]; quote?: string; inferred?: boolean } {
    const thought = this.getThought(s, thoughtId);
    if (!thought) throw new RepoError('not_found', 'فکر پیدا نشد.');
    const note = thought.sourceNoteId ? this.getNote(s, thought.sourceNoteId) : undefined;
    const parents = this.listThoughtParents(s, thoughtId).map((id) => this.getThought(s, id)).filter((t): t is Thought => !!t);
    return {
      note,
      parents,
      quote: thought.sourceQuote,
      inferred: thought.inferred,
    };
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

  getSynthesisLineage(this: Repo, s: Scope, thoughtId: string): { thought: Thought; parentThoughts: Thought[] } {
    const thought = this.getThought(s, thoughtId);
    if (!thought) throw new RepoError('not_found', 'فکر پیدا نشد.');
    const parentThoughts = this.listThoughtParents(s, thoughtId).map((id) => this.getThought(s, id)).filter((t): t is Thought => !!t);
    return { thought, parentThoughts };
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
        entries.push({ kind: 'moved', at: ev.at, actor: ev.actor, details: { beforeNodeId: ev.before_value ?? undefined, afterNodeId: ev.after_value ?? undefined } });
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
    const row = thought.sourceNoteId ? this.getNote(s, thought.sourceNoteId) : undefined;
    const inRow = row ? this.listThoughts(s, { includeResolved: true }).filter((t) => t.sourceNoteId === row.id) : [];
    const noteTexts = row && inRow.length === 1 && keepsThoughtsOnly(row, inRow) ? this.listTextVersions(s, 'note', row.id) : [];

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
  resolveThought(this: Repo, s: Scope, id: string, resolution: { objectId?: string; nodeId?: string; byHand?: boolean }): Thought {
    const cur = this.getThought(s, id);
    if (!cur) throw new RepoError('not_found', 'فکر پیدا نشد.');
    if (resolution.objectId) {
      const object = this.getObject(s, resolution.objectId);
      const mine = !!resolution.byHand && object?.status === 'Confirmed' && object.source?.thoughtId === id;
      if (!object || (object.status !== 'Proposed' && !mine)) throw new RepoError('invalid', 'فکر فقط با دانش پیشنهادی می‌تواند تبدیل شود.');
    } else if (resolution.nodeId) this.requireNode(s, resolution.nodeId);
    else throw new RepoError('invalid', 'نتیجهٔ تبدیل فکر مشخص نیست.');
    const at = now();
    this.db.prepare("UPDATE thoughts SET status = 'resolved', resolved_object_id = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?")
      .run(resolution.objectId ?? null, at, id, s.workspaceId, s.userId);
    this.db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(newId('th_ev'), id, s.userId, s.workspaceId, 'resolved', 'open', resolution.objectId ?? resolution.nodeId, 'user', at);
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
    this.db.prepare("UPDATE thoughts SET status = 'resolved', resolved_object_id = NULL, updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?").run(at, id, s.workspaceId, s.userId);
    this.db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(newId('th_ev'), id, s.userId, s.workspaceId, 'set_aside', 'open', null, 'user', at);
    return this.getThought(s, id)!;
  },

  /** a closed thought open again: the undo of «کنار گذاشتن», and a proposal made from it that was refused (it is hers again) */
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
    if (!onlyWords(cur, row && cur.kind === 'open_decision' ? optionsOf(row.content, cur.sourceLine!, [], []).length : 0, this.listRelationships(s).some((r) => r.sourceId === id || r.targetId === id))) throw new RepoError('invalid', 'این فکر گزینه، برچسب، وابستگی یا بازبینی دارد که در یادداشت جا ندارد.');
    return this.db.transaction(() => {
      const note = this.createNote(s, cur.nodeId, cur.text, { asNote: true });
      // a text that was a note before it was a thought has its «نسخه‌های قبلی» in the thought's row: the note has them too (§۱۱۷)
      if (row) this.putTextVersionsBack(s, 'note', note.id, this.listTextVersions(s, 'note', row.id));
      this.db.prepare('UPDATE notes SET created_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(cur.createdAt, note.id, s.workspaceId, s.userId);
      const at = now();
      this.db.prepare("UPDATE thoughts SET status = 'resolved', resolved_object_id = NULL, updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?").run(at, id, s.workspaceId, s.userId);
      this.db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(newId('th_ev'), id, s.userId, s.workspaceId, 'kept_as_note', 'open', note.id, 'user', at);
      return { thought: this.getThought(s, id)!, note: this.getNote(s, note.id)! };
    })();
  },
  reopenThought(this: Repo, s: Scope, id: string): Thought {
    const cur = this.getThought(s, id);
    if (!cur) throw new RepoError('not_found', 'فکر پیدا نشد.');
    if (cur.status === 'open') return cur;
    if (cur.refutedAt) throw new RepoError('invalid', 'این فرض بازبینی شده و بسته است.');
    const at = now();
    this.db.prepare("UPDATE thoughts SET status = 'open', resolved_object_id = NULL, updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?").run(at, id, s.workspaceId, s.userId);
    this.db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(newId('th_ev'), id, s.userId, s.workspaceId, 'reopened', 'resolved', null, 'user', at);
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
    const nodeId = this.placeNode(s, cur.nodeId);
    const at = now();
    const note: Note = { id: newId('note'), workspaceId: s.workspaceId, nodeId, content, asThought: true, createdAt: at, updatedAt: at };
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO notes (id, user_id, workspace_id, node_id, content, created_at, updated_at, as_thought) VALUES (?,?,?,?,?,?,?,1)').run(note.id, s.userId, s.workspaceId, nodeId, content, at, at);
      this.db.prepare('UPDATE thoughts SET source_note_id = ?, source_line = ?, source_line_key = ?, source_quote = ?, source_state = NULL, updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?')
        .run(note.id, item.line, item.hash, item.text, at, id, s.workspaceId, s.userId);
    })();
    return { thought: this.getThought(s, id)!, note };
  },

  /** thoughts that changed section by a step on something else (a section removed, or its removal undone): each gets its «moved» event */
  logThoughtMoves(this: Repo, s: Scope, moves: Array<{ id: string; from: string; to: string }>, at: string = now()): void {
    const ev = this.db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)');
    for (const m of moves) if (m.from !== m.to) ev.run(newId('th_ev'), m.id, s.userId, s.workspaceId, 'moved', m.from, m.to, 'user', at);
  },

  /** one thought to another section (a contradiction «هر دو درست‌اند؛ بخش‌ها را جدا کن» on an assumption), with its «moved» event */
  moveThoughtToNode(this: Repo, s: Scope, id: string, nodeId: string): Thought {
    const cur = this.getThought(s, id);
    if (!cur) throw new RepoError('not_found', 'فکر پیدا نشد.');
    this.requireNode(s, nodeId);
    if (cur.nodeId === nodeId) return cur;
    const at = now();
    this.db.prepare('UPDATE thoughts SET node_id = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(nodeId, at, id, s.workspaceId, s.userId);
    this.db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(newId('th_ev'), id, s.userId, s.workspaceId, 'moved', cur.nodeId, nodeId, 'user', at);
    this.recordFollowsThoughts(s, cur.sourceNoteId);
    return this.getThought(s, id)!;
  },

  /** the event + columns of «رویش کار می‌کنم» (one place, so a new thought and a raw one turned working are the same) */
  markWorking(this: Repo, s: Scope, id: string, reviewBy: string | null, at: string = now()): void {
    this.db.prepare('UPDATE thoughts SET working_since = ?, review_by = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(at, reviewBy, at, id, s.workspaceId, s.userId);
    this.db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(newId('th_ev'), id, s.userId, s.workspaceId, 'working', null, reviewBy, 'user', at);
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
    this.db.transaction(() => {
      this.db.prepare('UPDATE thoughts SET review_by = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(reviewBy, at, id, s.workspaceId, s.userId);
      this.db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(newId('th_ev'), id, s.userId, s.workspaceId, 'review_date', cur.reviewBy ?? null, reviewBy, 'user', at);
    })();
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
    const ev = this.db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)');
    if (input.working === true && !cur.workingSince) this.markWorking(s, id, input.reviewBy !== undefined ? input.reviewBy : cur.reviewBy ?? null, at);
    else if (input.working === false && cur.workingSince) {
      // its day stays: she stops sending it in requests, and says nothing about when she wants to see it again
      this.db.prepare('UPDATE thoughts SET working_since = NULL, updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(at, id, s.workspaceId, s.userId);
      ev.run(newId('th_ev'), id, s.userId, s.workspaceId, 'not_working', null, null, 'user', at);
    } else if (input.reviewBy !== undefined) return this.setThoughtReview(s, id, input.reviewBy);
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
   *   • 'right'  «درست بود»: it becomes a fact in «حقیقت» (Confirmed: she just said so), in the same section, with her optional
   *              evidence or note under the text; the fact keeps «از فرض آمد» (source.thoughtId) and the thought is resolved to it
   *   • 'wrong'  «غلط بود»: closed and kept in history (refuted_at), with her optional note
   *   • 'later'  «هنوز زود است»: a new review date — the one she gives, else the next look when there can be new evidence
   *              (assumptions.ts → nextLookDays), counted from today
   * A raw assumption can be reviewed too (a fact she just checked needs no working stage first).
   */
  reviewAssumption(this: Repo, s: Scope, id: string, input: { verdict: 'right' | 'wrong' | 'later'; note?: string; reviewBy?: string; title?: string }): { thought: Thought; object?: ContextObject } {
    const cur = this.getThought(s, id);
    if (!cur) throw new RepoError('not_found', 'فکر پیدا نشد.');
    // «هنوز زود است» is an answer about any thought whose day came; right or wrong is asked of an assumption only
    if (cur.kind !== 'assumption' && input.verdict !== 'later') throw new RepoError('invalid', 'فقط یک فرض بازبینی می‌شود.');
    if (cur.status !== 'open') throw new RepoError('invalid', 'این فرض پیش‌تر بازبینی شده است.');
    const note = typeof input.note === 'string' ? input.note.trim().slice(0, 2000) : '';
    const at = now();
    const ev = this.db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)');
    if (input.verdict === 'later') {
      let next = input.reviewBy;
      if (next !== undefined && !DATE.test(next)) throw new RepoError('invalid', 'تاریخ بازبینی معتبر نیست.');
      if (!next) next = addDays(tehranDay(new Date(at)), thoughtNextLookDays(cur, this.assumptionLastLook(s, id)));
      return { thought: this.setThoughtReview(s, id, next) };
    }
    return this.db.transaction(() => {
      if (input.verdict === 'wrong') {
        this.db.prepare("UPDATE thoughts SET status = 'resolved', refuted_at = ?, working_since = COALESCE(working_since, ?), updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?").run(at, at, at, id, s.workspaceId, s.userId);
        ev.run(newId('th_ev'), id, s.userId, s.workspaceId, 'refuted', note || null, null, 'user', at);
        return { thought: this.getThought(s, id)! };
      }
      if (input.verdict !== 'right') throw new RepoError('invalid', 'نتیجهٔ بازبینی معتبر نیست.');
      const title = (input.title?.trim() || guessTitle(cur.text)).slice(0, 200);
      const content = note ? `${cur.text}\n\nشاهد: ${note}` : cur.text;
      const object = this.createObject(s, {
        type: 'Fact', status: 'Confirmed', provenance: 'User Input', title, content, nodeId: cur.nodeId, ...(cur.facets ? { facets: cur.facets } : {}),
        source: { kind: 'user', thoughtId: id, quote: cur.text, reason: 'از فرض آمد: بازبینی شد و درست بود', at },
      }, { actor: 'user', reason: note ? `بازبینی فرض: درست بود (شاهد: ${note.slice(0, 120)})` : 'بازبینی فرض: درست بود' }, { reviewedAssumption: true });
      this.db.prepare("UPDATE thoughts SET status = 'resolved', resolved_object_id = ?, working_since = COALESCE(working_since, ?), updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?").run(object.id, at, at, id, s.workspaceId, s.userId);
      ev.run(newId('th_ev'), id, s.userId, s.workspaceId, 'confirmed', note || null, object.id, 'user', at);
      return { thought: this.getThought(s, id)!, object };
    })();
  },
};
