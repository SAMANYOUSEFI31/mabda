/**
 * Notes (raw Material) and their sync with Thoughts (docs/current/engineering/data-model.md → یادداشت ↔ فکر).
 * Part of the Repo (server/db/repo/index.ts): the methods are mixed into `Repo`, so `this` is the whole Repo and every
 * call and every transaction behaves exactly as when it was one class. See docs/current/engineering/architecture.md → «نقشهٔ پوشه‌ها».
 */
import { recordErased } from '../erasures.ts';
import { changeThought } from '../thoughtRow.ts';
import type { Repo } from './index.ts';
import { among, RepoError, Scope, newId, now, rowToNote, claimId } from './shared.ts';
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

  listNotes(this: Repo, s: Scope, ids?: string[]): Note[] {
    const some = among('id', ids);
    const earlier = this.countTextVersions(s, 'note', ids);
    return (this.db.prepare(`SELECT * FROM notes WHERE workspace_id = ? AND user_id = ?${some.sql} ORDER BY created_at DESC, id`).all(s.workspaceId, s.userId, ...some.args) as Array<Record<string, unknown>>).map(rowToNote)
      .map((n) => (earlier.has(n.id) ? { ...n, earlierTexts: earlier.get(n.id) } : n));
  },

  getNote(this: Repo, s: Scope, id: string): Note | undefined {
    const r = this.db.prepare('SELECT * FROM notes WHERE id = ? AND workspace_id = ? AND user_id = ?').get(id, s.workspaceId, s.userId) as Record<string, unknown> | undefined;
    if (!r) return undefined;
    const earlierTexts = this.countTextVersions(s, 'note', [id]).get(id);
    return { ...rowToNote(r), ...(earlierTexts ? { earlierTexts } : {}) };
  },

  /** `asNote`: she wrote it as a note («افزودن ← یادداشت», the canvas, an imported document), whatever its text looks like (§۱۱۰) */
  createNote(this: Repo, s: Scope, nodeId: string, content: string, opts: { asNote?: boolean; conversion?: { id: string; createdAt: string } } = {}): Note {
    this.assertWorkspace(s);
    this.assertRoom(s.userId, content.length * 2); // the note and the thoughts read from it
    if (nodeId) this.requireNode(s, nodeId);
    const t = now();
    const n: Note = { id: opts.conversion?.id ?? newId('note'), workspaceId: s.workspaceId, nodeId, content, asThought: !opts.asNote && writtenAsThought(content), createdAt: opts.conversion?.createdAt ?? t, updatedAt: t };
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO notes (id, user_id, workspace_id, node_id, content, created_at, updated_at, as_thought) VALUES (?,?,?,?,?,?,?,?)').run(n.id, s.userId, s.workspaceId, nodeId, content, n.createdAt, t, asColumn(n.asThought));
      if (!opts.conversion) this.syncNoteThoughts(s, n);
    })();
    return n;
  },

  /**
   * A save that changes her words keeps the ones it replaces (§۱۱۷). Marking a line changes what the line is, not what it says; a row that
   * only keeps thoughts is no note (§۱۰۶), and its thoughts have their own history. `keep: false`: an erase for good, which must leave no copy.
   */
  updateNote(this: Repo, s: Scope, id: string, content: string, opts: { keep?: boolean; convertedId?: string } = {}): Note {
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
      this.syncNoteThoughts(s, updated, { before: cur.content, convertedId: opts.convertedId });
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
    const paired = this.getThought(s, id);
    const resume = paired?.status === 'resolved' && paired.closedAs?.how === 'note' && cur.asThought === false && this.hasPairedNote(s, id);
    if (!wholeNote(cur.content, this.listThoughts(s, { includeResolved: true }).some((t) => t.id !== (resume ? id : undefined) && t.sourceNoteId === id && !t.sourceState))) throw new RepoError('invalid', 'خطی از این یادداشت خودش فکر است؛ کل متن یک فکر نمی‌شود.');
    if (paired && !resume) throw new RepoError('conflict', 'این رکورد هم‌اکنون فکر است.');
    const was = this.db.prepare("SELECT t.kind AS kind FROM thought_events e JOIN thoughts t ON t.id = e.thought_id WHERE e.event_kind = 'kept_as_note' AND e.after_value = ? AND e.workspace_id = ? AND e.user_id = ?").get(id, s.workspaceId, s.userId) as { kind: Thought['kind'] } | undefined;
    this.assertRoom(s.userId, cur.content.length);
    return this.db.transaction(() => {
      this.db.prepare('UPDATE notes SET as_thought = 1 WHERE id = ? AND workspace_id = ? AND user_id = ?').run(id, s.workspaceId, s.userId);
      if (resume) {
        const at = now();
        changeThought(this.db, s, id, { status: 'open', resolvedObjectId: null, ...(cur.nodeId ? {} : { nodeId: '' }), updatedAt: at }, [
          { event: 'reopened', before: 'resolved', after: 'open' },
          ...(!cur.nodeId && paired.nodeId ? [{ event: 'moved' as const, before: paired.nodeId, after: '' }] : []),
        ], at);
        const thought = this.reviseThought(s, id, cur.content.trim(), { nodeId: cur.nodeId }).thought;
        return { note: this.getNote(s, id)!, thought };
      }
      const note = this.updateNote(s, id, composeThought(cur.content, was?.kind ?? null), { keep: false, convertedId: id });
      if (!this.getThought(s, id)) throw new RepoError('invalid', 'این متن یک فکر نمی‌شود؛ خطی را که فکر است جدا علامت بزن.');
      // the row writes a thought in its own form (no indents, one blank line); the thought itself keeps her text as it was
      changeThought(this.db, s, id, { text: cur.content.trim() }, { quiet: 'made in this very step; these are its first words' });
      return { note, thought: this.getThought(s, id)! };
    })();
  },

  /** «واگرد» of it: the note exactly as it was, and no thought. Refused once she has done anything with the thought: that would be lost */
  undoNoteToThought(this: Repo, s: Scope, note: Note, thoughtId: string, convertedAt?: string): Note {
    const cur = this.getNote(s, note.id); const t = this.getThought(s, thoughtId);
    if (!cur || !t || (t.sourceNoteId !== cur.id && t.id !== cur.id)) throw new RepoError('not_found', 'فکر پیدا نشد.');
    const wasPaired = t.id === cur.id && this.hasPairedNote(s, t.id);
    if (wasPaired && convertedAt && t.updatedAt === convertedAt && t.status === 'open' && cur.asThought && cur.content === note.content && t.text === note.content.trim() && cur.nodeId === note.nodeId) {
      return this.keepThoughtAsNote(s, t.id).note;
    }
    const touched = t.status !== 'open' || !!t.session || t.text !== note.content.trim() || cur.content !== composeThought(note.content, t.kind)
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
    if (nodeId) this.requireNode(s, nodeId);
    this.db.transaction(() => {
      this.db.prepare('UPDATE notes SET node_id = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(nodeId, id, s.workspaceId, s.userId);
      // A backing row on the canvas is the thought's display, unlike a note that is a separate source.
      const anchored = this.listThoughts(s, { includeResolved: true }).filter((t) => t.id === id || (t.sourceNoteId === id && !t.sourceState));
      if (keepsThoughtsOnly(cur, anchored)) this.carryThoughts(s, anchored.map((t) => t.id), nodeId);
    })();
    return { ...cur, nodeId };
  },

  /** «برگرداندن»: the note comes back with its own id, text, dates and (if it had one) its place on the free canvas */
  restoreNote(this: Repo, s: Scope, n: Note & { earlier?: EarlierText; versions?: TextVersion[]; questions?: string[] }, pos?: { x?: number; y?: number }): Note {
    this.assertWorkspace(s);
    if (this.getNote(s, n.id)) return this.getNote(s, n.id)!;
    const nodeId = n.nodeId ?? '';
    if (nodeId) this.requireNode(s, nodeId);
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

  /**
   * Deleting a note: its thoughts are the user's, so by default they STAY (open ones say «یادداشت حذف شد»). With `removeThoughts`
   * the OPEN ones go too (converted ones are knowledge now and always stay).
   */
  deleteNote(this: Repo, s: Scope, id: string, opts: { removeThoughts?: boolean } = {}): { keptThoughts: number; removedThoughts: number } {
    const cur = this.getNote(s, id);
    if (cur?.asThought && this.getThought(s, id)?.status === 'open') throw new RepoError('conflict', 'این رکورد اکنون فکر است. از فهرست فکرها تغییرش بده.');
    let removed = 0, kept = 0;
    this.db.transaction(() => {
      const mine = this.db.prepare('SELECT id, status FROM thoughts WHERE workspace_id = ? AND user_id = ? AND source_note_id = ?').all(s.workspaceId, s.userId, id) as Array<{ id: string; status: string }>;
      const open = mine.filter((t) => t.status === 'open').map((t) => t.id);
      if (opts.removeThoughts) removed = this.eraseThoughts(s, open);
      const at = now();
      for (const t of mine) {
        if (opts.removeThoughts && open.includes(t.id)) continue;
        if (t.status === 'open') kept++;
        changeThought(this.db, s, t.id, { sourceState: 'note_deleted', updatedAt: at }, t.status === 'open' ? { event: 'source_note_deleted' } : { quiet: 'closed already: what it became is what matters' });
      }
      this.db.prepare("DELETE FROM canvas_view_items WHERE workspace_id = ? AND user_id = ? AND view = 'free' AND item_ref = ?").run(s.workspaceId, s.userId, `note:${id}`);
      this.db.prepare('DELETE FROM note_earlier_texts WHERE note_id = ? AND workspace_id = ? AND user_id = ?').run(id, s.workspaceId, s.userId);
      this.db.prepare("DELETE FROM text_versions WHERE owner_kind = 'note' AND owner_id = ? AND workspace_id = ? AND user_id = ?").run(id, s.workspaceId, s.userId);
      if (this.db.prepare('DELETE FROM notes WHERE id = ? AND workspace_id = ? AND user_id = ?').run(id, s.workspaceId, s.userId).changes) recordErased(this.db, s.userId, { kind: 'note', id, workspaceId: s.workspaceId });
    })();
    return { keptThoughts: kept, removedThoughts: removed };
  },
};
