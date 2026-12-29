/**
 * «نسخه‌های قبلی» of a note or an output: what its text said before each save that changed it (decisions §۱۱۷).
 *
 * One rule for both: every text stays once, and never the one it has now. So a save puts the text it replaces in, and takes the text
 * it brings (one she had before) out; bringing an earlier text back is that same save, and has the same way back.
 * Two older places of an earlier text are read here as versions and never moved: `previous` on an output's own record (§۱۰۴) and
 * `note_earlier_texts` (§۹۶). «مبنا» and thoughts keep their own versions (context_object_versions, thought_revisions).
 * Part of the Repo (server/db/repo/index.ts): the methods are mixed into `Repo`, so `this` is the whole Repo.
 */
import { recordErased } from '../erasures.ts';
import type { Repo } from './index.ts';
import { among, RepoError, newId, now } from './shared.ts';
import type { Scope } from './shared.ts';
import type { EarlierOutputText, GeneratedDeliverable, TextOwner, TextVersion } from '../../../src/types/index.ts';
import { textMadeAt } from '../../../src/core/outputText.ts';
import { notGoingBy } from '../../../src/core/outputTaken.ts';

interface Row { id: string; content: string; data: string | null; written_at: string; kept_at: string }

const ownerOf = (v: string): TextOwner => { if (v === 'note' || v === 'output') return v; throw new RepoError('invalid', 'این نوشته نسخه ندارد.'); };
export const outputVersion = ({ content, ...output }: EarlierOutputText): Pick<TextVersion, 'content' | 'at' | 'output'> => ({ content, output, at: output.editedAt ?? textMadeAt({ ...output, rebuildCount: 1 }) });

export const textVersionsMethods = {
  /** the text a save replaces goes in; the text it brings goes out of the list (it is the one of today again) */
  keepTextVersion(this: Repo, s: Scope, owner: TextOwner, ownerId: string, was: Pick<TextVersion, 'content' | 'at' | 'output'>, nowText: string): void {
    const drop = this.db.prepare('DELETE FROM text_versions WHERE owner_kind = ? AND owner_id = ? AND content = ? AND workspace_id = ? AND user_id = ?');
    drop.run(owner, ownerId, nowText, s.workspaceId, s.userId);
    if (owner === 'note') this.db.prepare('DELETE FROM note_earlier_texts WHERE note_id = ? AND content = ? AND workspace_id = ? AND user_id = ?').run(ownerId, nowText, s.workspaceId, s.userId);
    if (!was.content.trim() || was.content === nowText) return;
    drop.run(owner, ownerId, was.content, s.workspaceId, s.userId);
    this.insertTextVersions(s, owner, ownerId, [was]);
  },

  insertTextVersions(this: Repo, s: Scope, owner: TextOwner, ownerId: string, list: Array<Pick<TextVersion, 'content' | 'at' | 'output'>>): void {
    const ins = this.db.prepare('INSERT INTO text_versions (id, user_id, workspace_id, owner_kind, owner_id, content, data, written_at, kept_at) VALUES (?,?,?,?,?,?,?,?,?)');
    const at = now();
    for (const v of list) ins.run(newId('txt'), s.userId, s.workspaceId, owner, ownerId, v.content, v.output ? JSON.stringify(v.output) : null, v.at, at);
  },

  /** an item taken out of an earlier text of this output, and taken back (outputTie.ts) */
  untieTextVersions(this: Repo, s: Scope, outputId: string, itemId: string): void {
    for (const v of this.listTextVersions(s, 'output', outputId)) {
      if (!v.output?.usedContext.some((u) => u.id === itemId && u.takenAt)) continue;
      this.db.prepare('UPDATE text_versions SET data = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(JSON.stringify(notGoingBy(v.output, itemId)), v.id, s.workspaceId, s.userId);
    }
  },

  /** the versions of one text, newest first by the day each was written */
  listTextVersions(this: Repo, s: Scope, kind: string, ownerId: string): TextVersion[] {
    const owner = ownerOf(kind);
    const out: TextVersion[] = (this.db.prepare('SELECT id, content, data, written_at, kept_at FROM text_versions WHERE owner_kind = ? AND owner_id = ? AND workspace_id = ? AND user_id = ? ORDER BY kept_at DESC, id').all(owner, ownerId, s.workspaceId, s.userId) as Row[])
      .map((r) => ({ id: r.id, at: r.written_at, content: r.content, ...(r.data ? { output: JSON.parse(r.data) as TextVersion['output'] } : {}) }));
    if (owner === 'output') { const p = this.getDeliverable(s, ownerId)?.previous; if (p) out.push({ id: 'previous', ...outputVersion(p) }); }
    else { const e = this.earlierTextOf(s, ownerId); if (e) out.push({ id: 'rescued', at: e.backupDay, content: e.content }); }
    return out.sort((a, b) => b.at.localeCompare(a.at));
  },

  /** how many versions each text of the space has: all that the space loads of them; the texts come when she opens the list */
  countTextVersions(this: Repo, s: Scope, owner: TextOwner, ids?: string[]): Map<string, number> {
    const some = among('owner_id', ids), notes = among('note_id', ids);
    const n = new Map((this.db.prepare(`SELECT owner_id, COUNT(*) AS n FROM text_versions WHERE owner_kind = ? AND workspace_id = ? AND user_id = ?${some.sql} GROUP BY owner_id`).all(owner, s.workspaceId, s.userId, ...some.args) as Array<{ owner_id: string; n: number }>).map((r) => [r.owner_id, Number(r.n)]));
    if (owner === 'note') for (const r of this.db.prepare(`SELECT note_id FROM note_earlier_texts WHERE workspace_id = ? AND user_id = ?${notes.sql}`).all(s.workspaceId, s.userId, ...notes.args) as Array<{ note_id: string }>) n.set(r.note_id, (n.get(r.note_id) ?? 0) + 1);
    return n;
  },

  /** «پاک کردن نسخه‌ها»: all of one text's; handed back, so «واگرد» puts them back */
  clearTextVersions(this: Repo, s: Scope, kind: string, ownerId: string): TextVersion[] {
    const owner = ownerOf(kind);
    return this.db.transaction(() => {
      const gone = this.listTextVersions(s, owner, ownerId);
      if (gone.length) recordErased(this.db, s.userId, { kind: 'versions', id: `${owner}:${ownerId}`, workspaceId: s.workspaceId });
      this.db.prepare('DELETE FROM text_versions WHERE owner_kind = ? AND owner_id = ? AND workspace_id = ? AND user_id = ?').run(owner, ownerId, s.workspaceId, s.userId);
      if (owner === 'note') this.db.prepare('DELETE FROM note_earlier_texts WHERE note_id = ? AND workspace_id = ? AND user_id = ?').run(ownerId, s.workspaceId, s.userId);
      else {
        const d = this.getDeliverable(s, ownerId);
        if (d?.previous) { const { previous: _p, ...rest } = d; this.db.prepare('UPDATE deliverables SET data = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(JSON.stringify(rest), ownerId, s.workspaceId, s.userId); }
      }
      return gone;
    })();
  },

  /** the way back of a delete or of «پاک کردن نسخه‌ها»: only texts the list does not have */
  putTextVersionsBack(this: Repo, s: Scope, kind: string, ownerId: string, list: unknown): void {
    const owner = ownerOf(kind);
    const text = owner === 'note' ? this.getNote(s, ownerId)?.content : this.getDeliverable(s, ownerId)?.content;
    if (text === undefined) throw new RepoError('not_found', owner === 'note' ? 'یادداشت پیدا نشد.' : 'خروجی پیدا نشد.');
    const have = new Set([text, ...this.listTextVersions(s, owner, ownerId).map((v) => v.content)]);
    const back = (Array.isArray(list) ? list as TextVersion[] : [])
      .filter((v) => typeof v?.content === 'string' && !!v.content.trim() && typeof v.at === 'string' && !have.has(v.content) && !!have.add(v.content))
      .map((v) => ({ content: v.content, at: v.at, ...(owner === 'output' ? { output: { ...v.output, usedContext: Array.isArray(v.output?.usedContext) ? v.output.usedContext : [], createdAt: String(v.output?.createdAt ?? v.at) } } : {}) }));
    this.assertRoom(s.userId, back.reduce((n, v) => n + v.content.length, 0));
    this.db.transaction(() => this.insertTextVersions(s, owner, ownerId, back))();
  },

  /** `earlierTexts` is counted on every read; a copy of it stored with an output never counts */
  withVersionCount(this: Repo, d: GeneratedDeliverable, counts: Map<string, number>): GeneratedDeliverable {
    const { earlierTexts: _stored, ...rest } = d;
    const n = (counts.get(d.id) ?? 0) + (d.previous ? 1 : 0);
    return n ? { ...rest, earlierTexts: n } : rest;
  },
};
