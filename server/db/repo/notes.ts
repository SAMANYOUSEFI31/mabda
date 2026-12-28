/**
 * Notes (raw Material) and their sync with Thoughts (docs/current/engineering/data-model.md → یادداشت ↔ فکر).
 * Part of the Repo (server/db/repo/index.ts): the methods are mixed into `Repo`, so `this` is the whole Repo and every
 * call and every transaction behaves exactly as when it was one class. See docs/current/engineering/architecture.md → «نقشهٔ پوشه‌ها».
 */
import { recordErased } from '../erasures.ts';
import type { Repo } from './index.ts';
import { RepoError, Scope, newId, now, rowToNote, claimId } from './shared.ts';
import type { Note, TextVersion, Thought } from '../../../src/types/index.ts';
import { composeThought } from '../../../src/core/thoughts.ts';
import { keepsThoughtsOnly, wholeNote, writtenAsThought } from '../../../src/core/noteRecord.ts';
import { withoutMarkers } from '../../../src/core/thinkingMarkers.ts';

/** the column of `Note.asThought`: absent (a note from before it was recorded) stays absent */
const asColumn = (v: unknown): number | null => (typeof v === 'boolean' ? Number(v) : null);

export interface EarlierText { content: string; backupDay: string; proof: string; createdAt: string }

export const notesMethods = {
  importNote(this: Repo, s: Scope, n: Note) {
    this.db.transaction(() => {
      claimId(this.db, 'notes', n.id, s);
      this.db.prepare('INSERT OR REPLACE INTO notes (id, user_id, workspace_id, node_id, content, created_at, updated_at, as_thought) VALUES (?,?,?,?,?,?,?,?)').run(n.id, s.userId, s.workspaceId, n.nodeId, n.content, n.createdAt, n.updatedAt, asColumn(n.asThought));
      this.syncNoteThoughts(s, n, { imported: true });
    })();
  },

  listNotes(this: Repo, s: Scope): Note[] {
    const earlier = this.countTextVersions(s, 'note');
    return (this.db.prepare('SELECT * FROM notes WHERE workspace_id = ? AND user_id = ? ORDER BY created_at DESC').all(s.workspaceId, s.userId) as Array<Record<string, unknown>>).map(rowToNote)
      .map((n) => (earlier.has(n.id) ? { ...n, earlierTexts: earlier.get(n.id) } : n));
  },

  getNote(this: Repo, s: Scope, id: string): Note | undefined {
    const r = this.db.prepare('SELECT * FROM notes WHERE id = ? AND workspace_id = ? AND user_id = ?').get(id, s.workspaceId, s.userId) as Record<string, unknown> | undefined;
    if (!r) return undefined;
    const earlierTexts = this.countTextVersions(s, 'note').get(id);
    return { ...rowToNote(r), ...(earlierTexts ? { earlierTexts } : {}) };
  },

  /** `asNote`: she wrote it as a note («افزودن ← یادداشت», the canvas, an imported document), whatever its text looks like (§۱۱۰) */
  createNote(this: Repo, s: Scope, nodeId: string, content: string, opts: { asNote?: boolean } = {}): Note {
    this.assertWorkspace(s);
    this.assertRoom(s.userId, content.length * 2); // the note and the thoughts read from it
    nodeId = this.placeNode(s, nodeId);
    const t = now();
    const n: Note = { id: newId('note'), workspaceId: s.workspaceId, nodeId, content, asThought: !opts.asNote && writtenAsThought(content), createdAt: t, updatedAt: t };
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO notes (id, user_id, workspace_id, node_id, content, created_at, updated_at, as_thought) VALUES (?,?,?,?,?,?,?,?)').run(n.id, s.userId, s.workspaceId, nodeId, content, t, t, asColumn(n.asThought));
      this.syncNoteThoughts(s, n);
    })();
    return n;
  },

  /**
   * A save that changes her words keeps the ones it replaces (§۱۱۷). Marking a line changes what the line is, not what it says; a row that
   * only keeps thoughts is no note (§۱۰۶), and its thoughts have their own history. `keep: false`: an erase for good, which must leave no copy.
   */
  updateNote(this: Repo, s: Scope, id: string, content: string, opts: { keep?: boolean } = {}): Note {
    const cur = this.getNote(s, id);
    if (!cur) throw new RepoError('not_found', 'یادداشت پیدا نشد.');
    const keep = opts.keep !== false && withoutMarkers(content) !== withoutMarkers(cur.content) && !keepsThoughtsOnly(cur, this.listThoughts(s, { includeResolved: true }));
    // a shorter text is always saved, also at the cap: refused, she could not even tidy up. Its version still counts from then on
    const longer = content.length - cur.content.length;
    this.assertRoom(s.userId, longer > 0 ? longer * 2 + (keep ? cur.content.length : 0) : 0);
    const t = now();
    // a note from before `asThought`: what it was is settled by its text BEFORE this edit, so marking its last line does not take it away
    const updated = { ...cur, content, asThought: cur.asThought ?? writtenAsThought(cur.content), updatedAt: t };
    this.db.transaction(() => {
      this.db.prepare('UPDATE notes SET content = ?, as_thought = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(content, asColumn(updated.asThought), t, id, s.workspaceId, s.userId);
      if (keep) this.keepTextVersion(s, 'note', id, { content: cur.content, at: cur.updatedAt }, content);
      this.syncNoteThoughts(s, updated, { before: cur.content });
    })();
    return this.getNote(s, id)!;
  },

  /**
   * «تبدیل به فکر»: the whole note is one thought (decisions §۱۱۰; the other way is `keepThoughtAsNote`). The row stays, with its id, day
   * and place on the canvas; the thought says her words exactly. A note that was a thought before gets that thought's kind back.
   */
  noteToThought(this: Repo, s: Scope, id: string): { note: Note; thought: Thought } {
    const cur = this.getNote(s, id);
    if (!cur) throw new RepoError('not_found', 'یادداشت پیدا نشد.');
    if (!wholeNote(cur.content, this.listThoughts(s, { includeResolved: true }).some((t) => t.sourceNoteId === id && !t.sourceState))) throw new RepoError('invalid', 'خطی از این یادداشت خودش فکر است؛ کل متن یک فکر نمی‌شود.');
    const was = this.db.prepare("SELECT t.kind AS kind FROM thought_events e JOIN thoughts t ON t.id = e.thought_id WHERE e.event_kind = 'kept_as_note' AND e.after_value = ? AND e.workspace_id = ? AND e.user_id = ?").get(id, s.workspaceId, s.userId) as { kind: Thought['kind'] } | undefined;
    this.assertRoom(s.userId, cur.content.length);
    return this.db.transaction(() => {
      const before = new Set(this.listThoughts(s).map((t) => t.id));
      this.db.prepare('UPDATE notes SET as_thought = 1 WHERE id = ? AND workspace_id = ? AND user_id = ?').run(id, s.workspaceId, s.userId);
      const note = this.updateNote(s, id, composeThought(cur.content, was?.kind ?? null), { keep: false });
      const made = this.listThoughts(s).filter((t) => !before.has(t.id));
      if (made.length !== 1) throw new RepoError('invalid', 'این متن یک فکر نمی‌شود؛ خطی را که فکر است جدا علامت بزن.');
      // the row writes a thought in its own form (no indents, one blank line); the thought itself keeps her text as it was
      this.db.prepare('UPDATE thoughts SET text = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(cur.content.trim(), made[0].id, s.workspaceId, s.userId);
      return { note, thought: this.getThought(s, made[0].id)! };
    })();
  },

  /** «واگرد» of it: the note exactly as it was, and no thought. Refused once she has done anything with the thought: that would be lost */
  undoNoteToThought(this: Repo, s: Scope, note: Note, thoughtId: string): Note {
    const cur = this.getNote(s, note.id); const t = this.getThought(s, thoughtId);
    if (!cur || !t || t.sourceNoteId !== cur.id) throw new RepoError('not_found', 'فکر پیدا نشد.');
    const touched = t.status !== 'open' || t.text !== note.content.trim() || cur.content !== composeThought(note.content, t.kind)
      || (this.db.prepare("SELECT COUNT(*) AS n FROM thought_events WHERE thought_id = ? AND event_kind NOT IN ('created','became_thought') AND workspace_id = ? AND user_id = ?").get(thoughtId, s.workspaceId, s.userId) as { n: number }).n > 0;
    if (touched) throw new RepoError('invalid', 'این فکر از آن وقت عوض شده است؛ از منوی خودش «نگه داشتن به‌عنوان یادداشت» را بزن.');
    this.db.transaction(() => {
      this.eraseThoughts(s, [thoughtId]);
      this.db.prepare('UPDATE notes SET content = ?, as_thought = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(note.content, asColumn(note.asThought), note.updatedAt, note.id, s.workspaceId, s.userId);
    })();
    return this.getNote(s, note.id)!;
  },

  /** a thought changes its SECTION (dragged into another section's frame on the free canvas); the text and the place stay */
  moveNoteToNode(this: Repo, s: Scope, id: string, nodeId: string): Note {
    const cur = this.getNote(s, id);
    if (!cur) throw new RepoError('not_found', 'یادداشت پیدا نشد.');
    if (!this.listNodes(s).some((n) => n.id === nodeId)) throw new RepoError('not_found', 'بخش پیدا نشد.');
    this.db.transaction(() => {
      // each thought that changes section gets a «moved» event: a section change is part of a thought's history, like its text and kind
      const moving = this.db.prepare('SELECT id, node_id FROM thoughts WHERE source_note_id = ? AND source_line IS NOT NULL AND node_id != ? AND workspace_id = ? AND user_id = ?').all(id, nodeId, s.workspaceId, s.userId) as Array<{ id: string; node_id: string }>;
      this.db.prepare('UPDATE notes SET node_id = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(nodeId, id, s.workspaceId, s.userId);
      this.db.prepare('UPDATE thoughts SET node_id = ? WHERE source_note_id = ? AND source_line IS NOT NULL AND workspace_id = ? AND user_id = ?').run(nodeId, id, s.workspaceId, s.userId);
      const ev = this.db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)');
      const at = now();
      for (const t of moving) ev.run(newId('th_ev'), t.id, s.userId, s.workspaceId, 'moved', t.node_id, nodeId, 'user', at);
    })();
    return { ...cur, nodeId };
  },

  /** «برگرداندن»: the note comes back with its own id, text, dates and (if it had one) its place on the free canvas */
  restoreNote(this: Repo, s: Scope, n: Note & { earlier?: EarlierText; versions?: TextVersion[]; questions?: string[] }, pos?: { x?: number; y?: number }): Note {
    this.assertWorkspace(s);
    if (this.getNote(s, n.id)) return this.getNote(s, n.id)!;
    const nodeId = this.placeNode(s, n.nodeId);
    const { earlier, versions, questions, earlierTexts: _counted, ...note } = n;
    const restored = { ...note, content: String(n.content ?? ''), nodeId, workspaceId: s.workspaceId };
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO notes (id, user_id, workspace_id, node_id, content, created_at, updated_at, as_thought) VALUES (?,?,?,?,?,?,?,?)').run(n.id, s.userId, s.workspaceId, nodeId, restored.content, n.createdAt, n.updatedAt, asColumn(n.asThought));
      this.syncNoteThoughts(s, restored, { questions: new Set(Array.isArray(questions) ? questions.map(String) : []) });
      if (earlier) this.db.prepare('INSERT OR IGNORE INTO note_earlier_texts (note_id, user_id, workspace_id, content, backup_day, proof, created_at) VALUES (?,?,?,?,?,?,?)').run(n.id, s.userId, s.workspaceId, String(earlier.content), String(earlier.backupDay), String(earlier.proof), String(earlier.createdAt));
      this.putTextVersionsBack(s, 'note', n.id, versions);
    })();
    if (pos && (pos.x !== undefined || pos.y !== undefined)) this.saveCanvasItem(s, 'free', `note:${n.id}`, pos);
    return this.getNote(s, n.id)!;
  },

  /** what the note said before the canvas editor cut it (server/rescueCutNotes.ts); handed out only with a deleted note, so its «واگرد» loses nothing */
  earlierTextOf(this: Repo, s: Scope, id: string): EarlierText | undefined {
    const r = this.db.prepare('SELECT content, backup_day, proof, created_at FROM note_earlier_texts WHERE note_id = ? AND workspace_id = ? AND user_id = ?').get(id, s.workspaceId, s.userId) as { content: string; backup_day: string; proof: string; created_at: string } | undefined;
    return r && { content: r.content, backupDay: r.backup_day, proof: r.proof, createdAt: r.created_at };
  },

  /** where a note sits on the free canvas (so a delete can be undone completely) */
  notePosition(this: Repo, s: Scope, id: string): { x?: number; y?: number } | undefined {
    const r = this.db.prepare("SELECT x, y FROM canvas_view_items WHERE workspace_id = ? AND user_id = ? AND view = 'free' AND item_ref = ?").get(s.workspaceId, s.userId, `note:${id}`) as { x: number | null; y: number | null } | undefined;
    return r ? { ...(r.x !== null ? { x: r.x } : {}), ...(r.y !== null ? { y: r.y } : {}) } : undefined;
  },

  /** how many OPEN thoughts a note holds (what the delete dialog tells the user: «N فکر باز دارد؛ می‌مانند») */
  countOpenThoughtsOf(this: Repo, s: Scope, noteId: string): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM thoughts WHERE workspace_id = ? AND user_id = ? AND source_note_id = ? AND status = 'open'").get(s.workspaceId, s.userId, noteId) as { n: number }).n;
  },

  /**
   * Deleting a note: its thoughts are the user's, so by default they STAY (open ones say «یادداشت حذف شد»). With `removeThoughts`
   * the OPEN ones go too (converted ones are knowledge now and always stay).
   */
  deleteNote(this: Repo, s: Scope, id: string, opts: { removeThoughts?: boolean } = {}): { keptThoughts: number; removedThoughts: number } {
    let removed = 0, kept = 0;
    this.db.transaction(() => {
      const mine = this.db.prepare('SELECT id, status FROM thoughts WHERE workspace_id = ? AND user_id = ? AND source_note_id = ?').all(s.workspaceId, s.userId, id) as Array<{ id: string; status: string }>;
      const open = mine.filter((t) => t.status === 'open').map((t) => t.id);
      if (opts.removeThoughts) removed = this.eraseThoughts(s, open);
      const at = now();
      for (const t of mine) {
        if (opts.removeThoughts && open.includes(t.id)) continue;
        this.db.prepare("UPDATE thoughts SET source_state = 'note_deleted', updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?").run(at, t.id, s.workspaceId, s.userId);
        if (t.status === 'open') {
          kept++;
          this.db.prepare('INSERT INTO thought_events (id,thought_id,user_id,workspace_id,event_kind,before_value,after_value,actor,at) VALUES (?,?,?,?,?,?,?,?,?)')
            .run(newId('th_ev'), t.id, s.userId, s.workspaceId, 'source_note_deleted', null, null, 'user', at);
        }
      }
      this.db.prepare("DELETE FROM canvas_view_items WHERE workspace_id = ? AND user_id = ? AND view = 'free' AND item_ref = ?").run(s.workspaceId, s.userId, `note:${id}`);
      this.db.prepare('DELETE FROM note_earlier_texts WHERE note_id = ? AND workspace_id = ? AND user_id = ?').run(id, s.workspaceId, s.userId);
      this.db.prepare("DELETE FROM text_versions WHERE owner_kind = 'note' AND owner_id = ? AND workspace_id = ? AND user_id = ?").run(id, s.workspaceId, s.userId);
      if (this.db.prepare('DELETE FROM notes WHERE id = ? AND workspace_id = ? AND user_id = ?').run(id, s.workspaceId, s.userId).changes) recordErased(this.db, s.userId, { kind: 'note', id, workspaceId: s.workspaceId });
    })();
    return { keptThoughts: kept, removedThoughts: removed };
  },
};
