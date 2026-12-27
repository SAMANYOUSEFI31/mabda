import { nowIso } from './clock.ts';
import type { ContextObject, EarlierOutputText, GeneratedDeliverable, Thought, TreeNode, Workspace } from '../../src/types/index.ts';
import { containsAny, needlesOf, nodeRemovalPlan, scrubLines } from '../../src/core/removal.ts';
import type { NodeRemovalPlan, RemovalMode } from '../../src/core/removal.ts';
import { keepsThoughtsOnly, recordOf } from '../../src/core/noteRecord.ts';
import { defaultNodeId } from '../../src/core/nodeTree.ts';
import { pairKey } from '../../src/core/contradictionCandidates.ts';
import { LIMITS, objectLimitMessage, workspaceLimitMessage } from '../../src/core/limits.ts';
import { builtFrom } from '../../src/core/outputTaken.ts';
import { untieFromOutput } from './outputTie.ts';
import { RepoError, newId } from './repo.ts';
import type { Repo, Scope } from './repo.ts';

/**
 * Archive, delete, permanent delete, undo (docs/current/product/removal.md). Everything here is one transaction and says what it did.
 *  · archive  — the thing is hidden, history stays, it comes back with «برگردان»
 *  · delete   — a small, throwaway thing; the CLIENT keeps a copy for «برگرداندن» (notes, packs, templates, sessions); a node
 *               delete is stored as a removal batch that the server can undo
 *  · permanent delete — only from the archive; no trace of the text in any table (see `purgeObject`)
 */

const now = () => nowIso();
/** after an erase for good: the write-ahead log is folded into the file and emptied, so the old pages do not linger in it */
const flushErased = (repo: Repo, tables?: string[]) => repo.db.flushErased(tables);
const rows = <T = Record<string, unknown>>(repo: Repo, sql: string, ...args: unknown[]) => repo.db.prepare(sql).all(...args) as T[];

// ───────────────────────────── permanent delete of one piece of knowledge ─────────────────────────────

export interface PurgeImpact {
  title: string;
  status: string;
  versions: number;
  changes: number;
  relationships: number;
  /** «پایش»: the number is part of the truth (§۴۲), so its monitor (its name was the truth's title) and every number go with it */
  monitor: { numbers: number } | null;
  /** outputs built from it: they keep their own text; its name will show as «حذف‌شده» */
  usedIn: Array<{ id: string; title: string }>;
  /** pointers to this knowledge that become «منبع حذف‌شده» (they are never erased: the thoughts were only ABOUT it or became it) */
  pointers: { thoughtsAbout: number; thoughtsConverted: number };
  /** other places that say the same words — she picks which to clean (files cannot be edited: they are listed so she knows) */
  copies: {
    notes: Array<{ id: string; nodeLabel: string; lines: number }>;
    /** thoughts that say the same words (as text, an earlier wording, or where they came from) — she picks which to erase */
    thoughts: Array<{ id: string; nodeLabel: string; status: string }>;
    sessions: Array<{ id: string; title: string }>;
    deliverables: Array<{ id: string; title: string }>;
    files: Array<{ id: string; name: string }>;
  };
}

export function purgeImpact(repo: Repo, s: Scope, id: string): PurgeImpact {
  const o = repo.getObjectAny(s, id);
  if (!o) throw new RepoError('not_found', 'مورد پیدا نشد.');
  const needles = needlesOf(o);
  const nodes = repo.listNodes(s);
  const count = (sql: string, ...a: unknown[]) => (repo.db.prepare(sql).get(...a) as { n: number }).n;
  const deliverables = repo.listDeliverables(s);
  // the row a thought is kept in is not a note (§۱۰۶): what it says is asked about once, with its thought, and goes with it
  const allThoughts = repo.listThoughts(s, { includeResolved: true });
  const records = new Map(repo.listNotes(s).filter((n) => keepsThoughtsOnly(n, allThoughts)).map((n) => [n.id, n.content]));
  const noteCopies = repo.listNotes(s).filter((n) => !records.has(n.id) && containsAny(n.content, needles)).map((n) => ({ id: n.id, nodeLabel: nodes.find((x) => x.id === n.nodeId)?.label ?? 'بخش حذف‌شده', lines: n.content.split(/\r?\n/).filter((l) => containsAny(l, needles)).length }));
  const fileCopies = rows<{ id: string; name: string }>(repo, 'SELECT DISTINCT f.id, f.name FROM files f JOIN file_chunks c ON c.file_id = f.id WHERE f.workspace_id = ? AND f.user_id = ?', s.workspaceId, s.userId)
    .filter((f) => rows<{ text: string }>(repo, 'SELECT text FROM file_chunks WHERE file_id = ? AND user_id = ?', f.id, s.userId).some((c) => containsAny(c.text, needles)));
  const thoughtText = (t: Thought) => [t.text, t.sourceQuote ?? '', recordOf(records.get(t.sourceNoteId ?? '') ?? '', t)?.text ?? '', ...repo.listThoughtRevisions(s, t.id).flatMap((r) => [r.beforeText, r.afterText])].join(' / ');
  const thoughtCopies = allThoughts.filter((t) => containsAny(thoughtText(t), needles))
    .map((t) => ({ id: t.id, nodeLabel: nodes.find((x) => x.id === t.nodeId)?.label ?? 'بخش حذف‌شده', status: t.status }));
  return {
    title: o.title, status: o.status,
    pointers: {
      thoughtsAbout: count("SELECT COUNT(DISTINCT thought_id) AS n FROM thought_about WHERE target_kind = 'object' AND target_id = ? AND workspace_id = ? AND user_id = ?", id, s.workspaceId, s.userId),
      thoughtsConverted: count('SELECT COUNT(*) AS n FROM thoughts WHERE resolved_object_id = ? AND workspace_id = ? AND user_id = ?', id, s.workspaceId, s.userId),
    },
    versions: count('SELECT COUNT(*) AS n FROM context_object_versions WHERE object_id = ? AND workspace_id = ? AND user_id = ?', id, s.workspaceId, s.userId),
    changes: count('SELECT COUNT(*) AS n FROM context_changes WHERE object_id = ? AND workspace_id = ? AND user_id = ?', id, s.workspaceId, s.userId),
    relationships: count('SELECT COUNT(*) AS n FROM context_relationships WHERE workspace_id = ? AND user_id = ? AND (source_id = ? OR target_id = ?)', s.workspaceId, s.userId, id, id),
    monitor: (() => {
      const ms = rows<{ id: string }>(repo, 'SELECT id FROM metrics WHERE object_id = ? AND workspace_id = ? AND user_id = ?', id, s.workspaceId, s.userId);
      return ms.length ? { numbers: ms.reduce((n, m) => n + count('SELECT COUNT(*) AS n FROM measurements WHERE metric_id = ? AND workspace_id = ? AND user_id = ?', m.id, s.workspaceId, s.userId), 0) } : null;
    })(),
    usedIn: deliverables.filter((d) => builtFrom(d.usedContext).some((u) => u.id === id)).map((d) => ({ id: d.id, title: d.title })),
    copies: {
      notes: noteCopies,
      thoughts: thoughtCopies,
      sessions: repo.listSessions(s).filter((c) => containsAny(JSON.stringify(c.messages ?? []), needles)).map((c) => ({ id: c.id, title: c.title || 'گفتگو' })),
      deliverables: deliverables.filter((d) => containsAny(d.content, needles)).map((d) => ({ id: d.id, title: d.title })),
      files: fileCopies,
    },
  };
}

/**
 * The knowledge is erased from EVERY table that could hold its words: the row, every version, every change (before / after /
 * reason), its relations, its canvas place, the judgments about it, its mention in recorded packs; the copies she picked (a note's
 * lines, a saved chat, an output) are cleaned too. What stays is one record WITHOUT content: «یک مورد حذف دائمی شد».
 * Only knowledge that is already out of the way (archived or superseded) can be erased: nobody erases the truth by one click.
 */
/**
 * «واگرد» of «به حقیقت» (decisions §۶۴): the truth she just made from one thought or note is taken back as if never made, and the
 * thought it came from is open again. Only while it is exactly as made (version 1, still Confirmed, nothing built on it, no output
 * using it); after that it is ordinary knowledge and leaves by «بایگانی» like any other.
 */
export function undoCreate(repo: Repo, s: Scope, id: string, linked: readonly string[] = []): void {
  const o = repo.getObject(s, id);
  if (!o) throw new RepoError('not_found', 'مورد پیدا نشد.');
  // the relations its thought had, carried over when it was made (§۱۱۴), are not something that happened since: they go with it, and the
  // thought has its own again once it is open
  const thought0 = o.source?.thoughtId;
  const all = rows<{ source_id: string; target_id: string; type: string }>(repo, 'SELECT source_id, target_id, type FROM context_relationships WHERE workspace_id = ? AND user_id = ?', s.workspaceId, s.userId);
  const had = new Set(all.map((r) => `${r.type}:${r.source_id}>${r.target_id}`));
  const carried = (r: { source_id: string; target_id: string; type: string }) => !!thought0 && had.has(`${r.type}:${r.source_id === id ? thought0 : r.source_id}>${r.target_id === id ? thought0 : r.target_id}`);
  // the form that made it wrote these links with it («وابسته به», «روی چه اثر دارد»): the same act, so not something since (§۱۱۶)
  const withIt = (r: { source_id: string; target_id: string; type: string }) => r.type === 'depends_on' && linked.includes(r.source_id === id ? r.target_id : r.source_id);
  const busy = o.version !== 1 || o.status !== 'Confirmed' || o.provenance === 'Imported'
    || all.some((r) => (r.source_id === id || r.target_id === id) && !carried(r) && !withIt(r))
    || repo.listDeliverables(s).some((d) => builtFrom(d.usedContext).some((u) => u.id === id))
    || !!repo.db.prepare('SELECT 1 FROM metrics WHERE object_id = ? AND workspace_id = ? AND user_id = ?').get(id, s.workspaceId, s.userId);
  if (busy) throw new RepoError('invalid', 'از آن موقع تغییر کرده یا به کار رفته؛ اگر نمی‌خواهی‌اش، بایگانی‌اش کن.');
  const thoughtId = o.source?.thoughtId;
  if (thoughtId) { const t = repo.getThought(s, thoughtId); if (t && t.status !== 'open' && t.resolvedObjectId === id) repo.reopenThought(s, thoughtId); }
  // the output it was taken from went by it since that same act (§۱۱۶)
  untieFromOutput(repo, s, o);
  repo.db.prepare("UPDATE context_objects SET status = 'Archived' WHERE id = ? AND workspace_id = ? AND user_id = ?").run(id, s.workspaceId, s.userId);
  purgeObject(repo, s, id, {}, { undo: true });
}

export function purgeObject(repo: Repo, s: Scope, id: string, copies: { notes?: string[]; thoughts?: string[]; sessions?: string[]; deliverables?: string[] } = {}, opts: { undo?: boolean } = {}): { purged: string; scrubbed: { notes: number; thoughts: number; sessions: number; deliverables: number } } {
  const o = repo.getObjectAny(s, id);
  if (!o) throw new RepoError('not_found', 'مورد پیدا نشد.');
  if (o.status !== 'Archived' && o.status !== 'Superseded') throw new RepoError('forbidden', 'حذف دائمی فقط از بایگانی ممکن است؛ اول بایگانی کن.');
  // «واگرد» of something just made erases that thing and the pointers to it. The same words elsewhere were there before it and are not its
  // own: with no words to look for, no other text is touched
  const needles = opts.undo ? [] : needlesOf(o);
  const out = { notes: 0, thoughts: 0, sessions: 0, deliverables: 0 };
  repo.db.transaction(() => {
    const w = s.workspaceId, u = s.userId;
    repo.db.prepare('DELETE FROM context_object_versions WHERE object_id = ? AND workspace_id = ? AND user_id = ?').run(id, w, u);
    repo.db.prepare('DELETE FROM context_changes WHERE object_id = ? AND workspace_id = ? AND user_id = ?').run(id, w, u);
    // a monitor that once watched THIS truth (by id: it moved on when the truth was replaced, or was left unlinked) still says
    // this truth's title and id in the history written while it watched it. Related by id only, never by an equal title: another
    // truth or a free number that happens to share the name is someone else's and stays as it is.
    const scrubValue = (v: unknown): unknown => (v === o.title ? 'حذف‌شده' : v === id ? null : Array.isArray(v) ? v.map(scrubValue) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrubValue(x)])) : v);
    const parse = (v: string | null): Record<string, unknown> => { try { return v ? (JSON.parse(v) as Record<string, unknown>) : {}; } catch { return {}; } };
    const history = rows<{ id: string; object_id: string; before: string | null; after: string | null }>(repo, "SELECT id, object_id, before, after FROM context_changes WHERE workspace_id = ? AND user_id = ? AND object_id LIKE 'metric:%' ORDER BY at, id", w, u);
    const byMetric = new Map<string, typeof history>();
    for (const c of history) byMetric.set(c.object_id, [...(byMetric.get(c.object_id) ?? []), c]);
    for (const [ref, cs] of byMetric) {
      let watching = false;
      const touched: typeof history = [];
      for (const c of cs) {
        const b = parse(c.before), a = parse(c.after);
        const touches = b.objectId === id || a.objectId === id || a.monitors === id;
        if (a.monitors === id) watching = true;
        if (touches || watching) touched.push(c);
        if ('objectId' in a) watching = a.objectId === id;
      }
      if (!touched.length) continue;
      for (const c of touched) {
        const fix = (v: string | null) => (v === null ? v : JSON.stringify(scrubValue(JSON.parse(v))));
        const b = fix(c.before), a = fix(c.after);
        if (b !== c.before || a !== c.after) repo.db.prepare('UPDATE context_changes SET before = ?, after = ? WHERE id = ? AND user_id = ?').run(b, a, c.id, u);
      }
      // a monitor left without a truth kept this truth's title as its name; one that moved on carries its new truth's title
      repo.db.prepare("UPDATE metrics SET name = 'عدد بی‌نام' WHERE id = ? AND workspace_id = ? AND user_id = ? AND name = ? AND object_id IS NULL").run(ref.slice('metric:'.length), w, u, o.title);
    }
    // its monitor (live or stopped): the monitor's name was this truth's title and its Change rows carry it; the numbers belong to it
    for (const m of rows<{ id: string }>(repo, 'SELECT id FROM metrics WHERE object_id = ? AND workspace_id = ? AND user_id = ?', id, s.workspaceId, s.userId)) {
      repo.db.prepare('DELETE FROM measurements WHERE metric_id = ? AND workspace_id = ? AND user_id = ?').run(m.id, w, u);
      repo.db.prepare('DELETE FROM context_changes WHERE object_id = ? AND workspace_id = ? AND user_id = ?').run(`metric:${m.id}`, w, u);
      repo.db.prepare('DELETE FROM metrics WHERE id = ? AND workspace_id = ? AND user_id = ?').run(m.id, w, u);
    }
    repo.db.prepare('DELETE FROM context_relationships WHERE workspace_id = ? AND user_id = ? AND (source_id = ? OR target_id = ?)').run(w, u, id, id);
    repo.db.prepare('DELETE FROM canvas_view_items WHERE workspace_id = ? AND user_id = ? AND item_ref = ?').run(w, u, `obj:${id}`);
    repo.db.prepare('DELETE FROM context_judgments WHERE object_id = ? AND workspace_id = ? AND user_id = ?').run(id, w, u);
    repo.db.prepare('DELETE FROM contradiction_judgments WHERE workspace_id = ? AND user_id = ? AND (a_id = ? OR b_id = ?)').run(w, u, id, id);
    repo.db.prepare('UPDATE context_objects SET superseded_by_id = NULL WHERE workspace_id = ? AND user_id = ? AND superseded_by_id = ?').run(w, u, id);
    // recorded packs keep only «which things were in it»: the id goes
    for (const p of rows<{ id: string; refs: string }>(repo, 'SELECT id, refs FROM context_packs WHERE workspace_id = ? AND user_id = ?', w, u)) {
      const refs = (JSON.parse(p.refs) as Array<{ id: string }>);
      if (refs.some((r) => r.id === id)) repo.db.prepare('UPDATE context_packs SET refs = ? WHERE id = ? AND user_id = ?').run(JSON.stringify(refs.filter((r) => r.id !== id)), p.id, u);
    }
    // an output keeps its own text; only the pointer to the erased source goes (an id is still a trace), and the card says «N منبع حذف‌شده»
    for (const d of repo.listDeliverables(s) as Array<GeneratedDeliverable & { removedSources?: number }>) {
      if (!(d.usedContext ?? []).some((u) => u.id === id)) continue;
      const kept = d.usedContext.filter((u) => u.id !== id);
      repo.db.prepare('UPDATE deliverables SET data = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(JSON.stringify({ ...d, usedContext: kept, removedSources: (d.removedSources ?? 0) + builtFrom(d.usedContext).filter((u) => u.id === id).length }), d.id, w, u);
    }
    // the text an output had before (§۱۰۴) is not in the list she chose from: it goes when it has these words, else only its pointer goes
    for (const d of repo.listDeliverables(s)) {
      if (!d.previous) continue;
      const { previous, ...rest } = d;
      const points = previous.usedContext.some((x) => x.id === id);
      if (!points && !containsAny(previous.content, needles)) continue;
      const next = containsAny(previous.content, needles) ? rest : { ...rest, previous: { ...previous, usedContext: previous.usedContext.filter((x) => x.id !== id) } };
      repo.db.prepare('UPDATE deliverables SET data = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(JSON.stringify(next), d.id, w, u);
    }
    // «نسخه‌های قبلی» (§۱۱۷) are not in the list she chose from either: a note's lose the lines that say it, an output's go whole when they
    // say it and lose the pointer when they only rested on it. Always: she erased the words, and nothing on the screen shows these copies.
    // «واگرد» of an item just made erases no words of hers: only the pointer goes
    for (const x of rows<{ id: string; owner_kind: string; content: string; data: string | null }>(repo, 'SELECT id, owner_kind, content, data FROM text_versions WHERE workspace_id = ? AND user_id = ?', w, u)) {
      const text = opts.undo ? x.content : x.owner_kind === 'note' ? scrubLines(x.content, needles).content : containsAny(x.content, needles) ? '' : x.content;
      const rested = x.data ? JSON.parse(x.data) as Partial<EarlierOutputText> : undefined;
      const points = rested?.usedContext?.some((c) => c.id === id) || rested?.stillRight?.some((k) => k.ids.includes(id));
      const data = points ? JSON.stringify({ ...rested, usedContext: rested?.usedContext?.filter((c) => c.id !== id), stillRight: rested?.stillRight?.filter((k) => !k.ids.includes(id)) }) : x.data;
      if (!text.trim()) repo.db.prepare('DELETE FROM text_versions WHERE id = ? AND workspace_id = ? AND user_id = ?').run(x.id, w, u);
      else if (text !== x.content || data !== x.data) repo.db.prepare('UPDATE text_versions SET content = ?, data = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(text, data, x.id, w, u);
    }
    // «هنوز درست است» names the changes it was said about by their ids: an erased one's goes too (an id is still a trace)
    for (const d of repo.listDeliverables(s)) {
      if (!d.stillRight?.some((k) => k.ids.includes(id))) continue;
      repo.db.prepare('UPDATE deliverables SET data = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(JSON.stringify({ ...d, stillRight: d.stillRight.filter((k) => !k.ids.includes(id)) }), d.id, w, u);
    }
    // thoughts that were only ABOUT this knowledge, or became it, are not erased: the pointer goes and they say «منبع حذف‌شده»
    repo.db.prepare("DELETE FROM thought_about WHERE workspace_id = ? AND user_id = ? AND target_kind = 'object' AND target_id = ?").run(w, u, id);
    repo.db.prepare('UPDATE thoughts SET resolved_object_id = NULL, resolved_removed = 1 WHERE workspace_id = ? AND user_id = ? AND resolved_object_id = ?').run(w, u, id);
    for (const ev of rows<{ id: string; event_kind: string; before_value: string | null; after_value: string | null }>(repo, "SELECT id, event_kind, before_value, after_value FROM thought_events WHERE workspace_id = ? AND user_id = ? AND event_kind IN ('resolved','about_updated')", w, u)) {
      const clean = (v: string | null): string | null => {
        if (v === null) return v;
        if (ev.event_kind === 'resolved') return v === id ? null : v;
        try { return JSON.stringify((JSON.parse(v) as Array<{ kind: string; id: string }>).filter((t) => !(t.kind === 'object' && t.id === id))); } catch { return v; }
      };
      const b = clean(ev.before_value), a = clean(ev.after_value);
      if (b !== ev.before_value || a !== ev.after_value) repo.db.prepare('UPDATE thought_events SET before_value = ?, after_value = ? WHERE id = ? AND user_id = ?').run(b, a, ev.id, u);
    }
    // the thoughts she chose to erase (their text, every revision, every event) — erased from every thought table
    const chosen = (copies.thoughts ?? []).filter((tid) => !!repo.getThought(s, tid));
    // and the words as she first wrote them, kept in the thought's own row: left behind, they would come back to sight as a «note»
    const all = repo.listThoughts(s, { includeResolved: true });
    const kept = new Map<string, string>();
    for (const t of all.filter((x) => chosen.includes(x.id) && !!x.sourceNoteId).sort((a, b) => (b.sourceLine ?? 0) - (a.sourceLine ?? 0))) { // from the last line up: the lines above keep their number
      const note = repo.getNote(s, t.sourceNoteId!);
      if (!note || !keepsThoughtsOnly(note, all)) continue;
      const rec = recordOf(kept.get(note.id) ?? note.content, t);
      if (rec) kept.set(note.id, rec.rest);
    }
    out.thoughts = repo.eraseThoughts(s, chosen);
    for (const [nid, rest] of kept) { if (rest.trim()) repo.updateNote(s, nid, rest, { keep: false }); else repo.deleteNote(s, nid); }
    // a note's text from before the canvas cut it (§۹۶) is not in the list she chose from: it goes when it has these words, unless the
    // note itself shows them today and she let that copy stay
    for (const e of rows<{ note_id: string; content: string }>(repo, 'SELECT note_id, content FROM note_earlier_texts WHERE workspace_id = ? AND user_id = ?', w, u)) {
      const kept = !(copies.notes ?? []).includes(e.note_id) && containsAny(repo.getNote(s, e.note_id)?.content ?? '', needles);
      if (containsAny(e.content, needles) && !kept) repo.db.prepare('DELETE FROM note_earlier_texts WHERE note_id = ? AND workspace_id = ? AND user_id = ?').run(e.note_id, w, u);
    }
    // the copies she chose
    for (const nid of copies.notes ?? []) {
      const n = repo.getNote(s, nid);
      if (!n) continue;
      const cleaned = scrubLines(n.content, needles);
      if (cleaned.removed === 0) continue;
      if (!cleaned.content.trim()) repo.deleteNote(s, nid); else repo.updateNote(s, nid, cleaned.content, { keep: false });
      out.notes += 1;
    }
    // a version whose lines went may now be the text of today
    repo.db.prepare("DELETE FROM text_versions WHERE owner_kind = 'note' AND workspace_id = ? AND user_id = ? AND EXISTS (SELECT 1 FROM notes n WHERE n.id = text_versions.owner_id AND n.user_id = text_versions.user_id AND n.content = text_versions.content)").run(w, u);
    for (const sid of copies.sessions ?? []) { if (repo.listSessions(s).some((c) => c.id === sid)) { repo.deleteSession(s, sid); out.sessions += 1; } }
    for (const did of copies.deliverables ?? []) { if (repo.getDeliverable(s, did)) { deleteDeliverable(repo, s, did); out.deliverables += 1; } }
    // scrub removal_batches: a keep-batch holds the winner's title and both ids; a node-batch holds object ids
    for (const rb of rows<{ id: string; kind: string; label: string; payload: string }>(repo, 'SELECT id, kind, label, payload FROM removal_batches WHERE workspace_id = ? AND user_id = ?', w, u)) {
      if (rb.kind === 'keep') {
        let hit = containsAny(rb.label, needles);
        if (!hit) {
          try {
            const p = JSON.parse(rb.payload) as Partial<KeepBatch>;
            hit = p.aId === id || p.bId === id || p.loserId === id || p.winnerId === id || (p.metrics ?? []).some((m) => m.objectId === id || containsAny(m.name ?? '', needles));
          } catch { hit = rb.payload.includes(id); }
        }
        if (hit) repo.db.prepare('DELETE FROM removal_batches WHERE id = ? AND workspace_id = ? AND user_id = ?').run(rb.id, w, u);
      } else if (rb.kind === 'node') {
        try {
          const p = JSON.parse(rb.payload) as Partial<NodeBatch>;
          let changed = false;
          if (p.objects && id in p.objects) { delete p.objects[id]; changed = true; }
          if (p.archived && id in p.archived) { delete p.archived[id]; changed = true; }
          if (changed) repo.db.prepare('UPDATE removal_batches SET payload = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(JSON.stringify(p), rb.id, w, u);
        } catch { /* unreadable legacy batch */ }
      }
    }
    repo.db.prepare('DELETE FROM context_objects WHERE id = ? AND workspace_id = ? AND user_id = ?').run(id, w, u);
    // the only thing left: a record that says nothing about the content
    // «واگرد» of something just made leaves nothing to tell: it was never there
    if (!opts.undo) repo.recordChange(s, { objectId: id, fromVersion: 0, toVersion: 0, kind: 'purged', meta: { actor: 'user', reason: 'یک مورد حذف دائمی شد' } });
  })();
  flushErased(repo);
  return { purged: id, scrubbed: out };
}

/**
 * Where knowledge goes back to: its own section if it still lives; else the nearest section above it that still lives
 * (the parents are read from the removal records); only when nothing is known, the first section.
 */
export function restoreTarget(repo: Repo, s: Scope, nodeId: string): string {
  const nodes = repo.listNodes(s);
  const live = new Set(nodes.map((n) => n.id));
  if (live.has(nodeId)) return nodeId;
  const parentOf = new Map<string, string | undefined>();
  for (const r of rows<{ payload: string }>(repo, "SELECT payload FROM removal_batches WHERE workspace_id = ? AND user_id = ? AND kind = 'node' ORDER BY created_at DESC", s.workspaceId, s.userId)) {
    try { for (const n of (JSON.parse(r.payload) as NodeBatch).nodes ?? []) if (!parentOf.has(n.id)) parentOf.set(n.id, n.parentId); } catch { /* an unreadable old record says nothing */ }
  }
  const seen = new Set<string>();
  let cur: string | undefined = nodeId;
  while (cur && !live.has(cur) && !seen.has(cur)) { seen.add(cur); cur = parentOf.get(cur); }
  return cur && live.has(cur) ? cur : defaultNodeId(nodes);
}

/**
 * The status archived knowledge comes back with, on EVERY way back («برگردان», the undo of a section removal): the one it had
 * (default: confirmed), unless a newer truth now holds the same slot; then it comes back as a suggestion, since two truths for one
 * slot is not a restore, it is a contradiction.
 */
function comeBackStatus(repo: Repo, s: Scope, o: ContextObject, had: string | undefined): { status: ContextObject['status']; slotTaken: boolean } {
  let status = (['Confirmed', 'Proposed', 'Needs Review'].includes(had ?? '') ? had : 'Confirmed') as ContextObject['status'];
  const slotTaken = !!o.slotKey && repo.listObjects(s).some((x) => x.id !== o.id && x.slotKey === o.slotKey && (x.status === 'Confirmed' || x.status === 'Needs Review'));
  if (slotTaken && status !== 'Proposed') status = 'Proposed';
  return { status, slotTaken };
}

/** the replacement still in force at the end of `o`'s supersede chain (v1 → v2 → v3: v3), if any; a cycle or a gone link ends it */
export function liveReplacement(repo: Repo, s: Scope, o: ContextObject): ContextObject | undefined {
  const seen = new Set<string>([o.id]);
  let next = o.supersededById ? repo.getObjectAny(s, o.supersededById) : undefined;
  while (next && !seen.has(next.id)) {
    if (next.status === 'Confirmed' || next.status === 'Needs Review') return next;
    if (next.status !== 'Superseded' || !next.supersededById) return undefined;
    seen.add(next.id);
    next = repo.getObjectAny(s, next.supersededById);
  }
  return undefined;
}

/** «برگردان» of `o` is a revert of `rep` (the truth in force at the end of its chain): `o` is an older version of it, not the side
 *  she set aside in a contradiction («کدام بماند» leaves a `kept:` judgment for the pair), and `rep` can carry a draft */
export function revertsTo(repo: Repo, s: Scope, o: ContextObject, rep: ContextObject): boolean {
  if (rep.status !== 'Confirmed' || rep.sample || !o.supersededById) return false;
  return !repo.db.prepare("SELECT 1 FROM contradiction_judgments WHERE workspace_id = ? AND user_id = ? AND pair_key = ? AND resolution LIKE 'kept:%'").get(s.workspaceId, s.userId, pairKey(o.id, o.supersededById));
}

/**
 * «برگردان»: the knowledge comes back with the status it had before it was archived (default: confirmed); into its section if that
 * still exists, else into the place she picked (or the nearest living section above it). If a newer truth now holds the same slot,
 * it comes back as a suggestion: two truths for one slot is not a restore, it is a contradiction.
 */
export function restoreObject(repo: Repo, s: Scope, id: string, nodeId?: string) {
  const o = repo.getObjectAny(s, id);
  if (!o) throw new RepoError('not_found', 'مورد پیدا نشد.');
  if (o.status !== 'Archived' && o.status !== 'Superseded') throw new RepoError('invalid', 'فقط مورد بایگانی‌شده برمی‌گردد.');
  const nodes = repo.listNodes(s);
  const before = repo.listChanges(s, { objectId: id })
    .filter((c) => c.kind === 'archived' || c.kind === 'superseded' || c.kind === 'status_changed' || c.kind === 'proposal_rejected' || c.kind === 'contradiction_resolved')
    .map((c) => (c.before?.status as string | undefined))
    .filter((st): st is string => !!st && st !== 'Archived' && st !== 'Superseded')
    .pop();
  const rep = o.status === 'Superseded' ? liveReplacement(repo, s, o) : undefined;
  // an older version of a truth still in force: «برگردان» is a revert, so it becomes a DRAFT on that truth (one thing, one truth,
  // one line of versions; the draft shows the difference and waits for her approval, like any edit) — never a second truth
  // (only a version: the side she set aside in a contradiction («کدام بماند») is another claim, not an older text of this one — it
  // comes back as a suggestion to be weighed again, below)
  if (rep && revertsTo(repo, s, o, rep)) {
    if (rep.draft) throw new RepoError('conflict', `روی «${rep.title}» پیش‌نویسی منتظر است؛ اول آن را تأیید یا رد کن.`);
    const r = repo.updateObject(s, rep.id, { title: o.title, content: o.content, asDraft: true }, { actor: 'user', reason: `برگرداندن نسخهٔ قبلی از بایگانی` });
    return { ...r, as: 'draft' as const };
  }
  // anything else comes back as an item of its own, so it needs room under the cap
  if (!o.sample && repo.objectSlots(s) <= 0) throw new RepoError('forbidden', objectLimitMessage());
  const repActive = !!rep;
  const { status: baseStatus, slotTaken } = comeBackStatus(repo, s, o, before);
  const status: ContextObject['status'] = repActive ? 'Proposed' : baseStatus;
  const target = nodeId && nodes.some((n) => n.id === nodeId) ? nodeId : restoreTarget(repo, s, o.nodeId);
  const reason = repActive
    ? 'از بایگانی (جایگزین‌شده) به‌عنوان پیشنهاد برگشت تا با نسخهٔ فعلی بررسی شود'
    : slotTaken
      ? 'از بایگانی برگشت؛ چون دانش تازه‌تری همین جا را گرفته، پیشنهاد شد'
      : 'از بایگانی برگشت';
  return repo.db.transaction(() => {
    if (o.status === 'Superseded') {
      repo.db.prepare('UPDATE context_objects SET superseded_by_id = NULL WHERE id = ? AND workspace_id = ? AND user_id = ?').run(id, s.workspaceId, s.userId);
      repo.db.prepare("DELETE FROM context_relationships WHERE workspace_id = ? AND user_id = ? AND target_id = ? AND type = 'supersedes'").run(s.workspaceId, s.userId, id);
      if (o.supersededById) {
        // forgetting the «kept:...» resolution lets the contradiction detector honestly re-evaluate this pair if she confirms it again
        repo.db.prepare("DELETE FROM contradiction_judgments WHERE workspace_id = ? AND user_id = ? AND pair_key = ? AND resolution LIKE 'kept:%'").run(s.workspaceId, s.userId, pairKey(id, o.supersededById));
      }
    }
    const r = repo.updateObject(s, id, { status, ...(target !== o.nodeId ? { nodeId: target } : {}) }, { actor: 'user', reason });
    return { ...r, as: (status === 'Proposed' ? 'proposal' : 'truth') as 'proposal' | 'truth' | 'draft' };
  })();
}

/** everything that is out of the way, for the «بایگانی» dialog (archived and superseded knowledge) */
export const archivedObjects = (repo: Repo, s: Scope): ContextObject[] => repo.listObjects(s).filter((o) => o.status === 'Archived' || o.status === 'Superseded');

// ───────────────────────────── nodes: delete with a plan, undo ─────────────────────────────

interface NodeBatch {
  mode: RemovalMode;
  rootId: string;
  target?: string;
  nodes: Array<{ id: string; parentId?: string; label: string; description: string; order: number }>;
  /** content that moved out of the branch: id → the node it was in */
  objects: Record<string, string>;
  notes: Record<string, string>;
  /** Thoughts moved with their node; undo tolerates this field being absent in older batches. */
  thoughts: Record<string, string>;
  files: Record<string, string>;
  /** archived knowledge: id → the status it had */
  archived: Record<string, string>;
  /** direct children that were reparented (move mode): id → previous parent & order */
  children: Array<{ id: string; parentId?: string; order: number }>;
  samples: Array<Record<string, unknown>>;
  /** «بخش‌های دیگر» (§۸۷): items that were also in a removed section → the sections they were also in before; older batches lack it */
  alsoIn?: Record<string, string[]>;
}

export function planNodeRemoval(repo: Repo, s: Scope, id: string, o: { mode?: RemovalMode; transferTo?: string }): NodeRemovalPlan {
  return nodeRemovalPlan({ nodes: repo.listNodes(s), objects: [...repo.listObjects(s), ...repo.listSampleObjects(s)], notes: repo.listNotes(s), thoughts: repo.listThoughts(s, { includeResolved: true }), files: repo.listFiles(s), relationships: repo.listRelationships(s), id, mode: o.mode, transferTo: o.transferTo });
}

export function removeNode(repo: Repo, s: Scope, id: string, o: { mode?: RemovalMode; transferTo?: string }): { nodes: TreeNode[]; removal: { id: string; label: string }; plan: NodeRemovalPlan } {
  const mode = o.mode ?? 'move';
  const plan = planNodeRemoval(repo, s, id, o);
  if (!plan.ok) throw new RepoError('invalid', plan.reason ?? 'حذف ممکن نیست.');
  // the plan may SUGGEST a target (its default is the parent — what the dialog preselects); doing it still needs one to be named
  const needsPlace = mode === 'move' ? plan.counts.objects + plan.counts.notes + plan.counts.thoughts + plan.counts.files + plan.counts.children > 0 : plan.counts.notes + plan.counts.thoughts + plan.counts.files > 0;
  if (needsPlace && !o.transferTo) throw new RepoError('invalid', 'این بخش خالی نیست؛ محتوایش را به بخش دیگری ببر.');
  const allNodes = repo.listNodes(s);
  const here = allNodes.find((n) => n.id === id)!;
  const branch = new Set(plan.removed);
  const batch: NodeBatch = {
    mode, rootId: id, ...(plan.target ? { target: plan.target } : {}),
    nodes: allNodes.filter((n) => branch.has(n.id)).map((n) => ({ id: n.id, ...(n.parentId ? { parentId: n.parentId } : {}), label: n.label, description: n.description, order: n.order ?? 0 })),
    objects: {}, notes: {}, thoughts: {}, files: {}, archived: {}, children: [], samples: [],
  };
  const objects = repo.listObjects(s), notes = repo.listNotes(s), thoughts = repo.listThoughts(s, { includeResolved: true }), files = repo.listFiles(s);
  const ownNodes = mode === 'archive' ? branch : new Set([id]);
  return repo.db.transaction(() => {
    // «بخش‌های دیگر» (decisions §۸۷): a removed section is no longer one of an item's other places. Never silent (a Change on the item)
    // and never moved to the target (that would be a claim she did not make); «برگرداندن» brings it back
    const gone = mode === 'archive' ? branch : new Set([id]);
    for (const x of objects.filter((x) => x.alsoIn?.some((p) => gone.has(p)))) {
      batch.alsoIn = { ...batch.alsoIn, [x.id]: x.alsoIn! };
      const left = x.alsoIn!.filter((p) => !gone.has(p));
      repo.db.prepare('UPDATE context_objects SET also_in = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(left.length ? JSON.stringify(left) : null, x.id, s.workspaceId, s.userId);
      repo.recordChange(s, { objectId: x.id, fromVersion: x.version, toVersion: x.version, kind: 'edited', meta: { actor: 'user', reason: `بخش «${here.label}» حذف شد` }, before: { alsoIn: x.alsoIn }, after: { alsoIn: left } });
    }
    if (mode === 'move') {
      for (const x of objects.filter((x) => x.nodeId === id)) batch.objects[x.id] = id;
      for (const x of notes.filter((x) => x.nodeId === id)) batch.notes[x.id] = id;
      for (const x of thoughts.filter((x) => x.nodeId === id)) batch.thoughts[x.id] = id;
      for (const x of files.filter((x) => x.nodeId === id)) batch.files[x.id] = id;
      batch.children = allNodes.filter((n) => n.parentId === id).map((n) => ({ id: n.id, ...(n.parentId ? { parentId: n.parentId } : {}), order: n.order ?? 0 }));
      // the existing safe delete does the moving and the Changes (knowledge moved, node deleted)
      repo.deleteNode(s, id, plan.target && (Object.keys(batch.objects).length + Object.keys(batch.notes).length + Object.keys(batch.thoughts).length + Object.keys(batch.files).length + batch.children.length > 0) ? plan.target : undefined);
    } else {
      for (const x of objects.filter((x) => ownNodes.has(x.nodeId) && x.status !== 'Archived' && x.status !== 'Superseded')) {
        batch.archived[x.id] = x.status;
        repo.updateObject(s, x.id, { status: 'Archived' }, { actor: 'user', reason: `بخش «${here.label}» با زیربخش‌هایش بایگانی شد` });
      }
      for (const x of notes.filter((x) => ownNodes.has(x.nodeId))) { batch.notes[x.id] = x.nodeId; repo.db.prepare('UPDATE notes SET node_id = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(plan.target, x.id, s.workspaceId, s.userId); }
      for (const x of thoughts.filter((x) => ownNodes.has(x.nodeId))) { batch.thoughts[x.id] = x.nodeId; repo.db.prepare('UPDATE thoughts SET node_id = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(plan.target, x.id, s.workspaceId, s.userId); }
      if (plan.target) repo.logThoughtMoves(s, Object.entries(batch.thoughts).map(([tid, from]) => ({ id: tid, from, to: plan.target! })));
      for (const x of files.filter((x) => x.nodeId && ownNodes.has(x.nodeId))) { batch.files[x.id] = x.nodeId!; repo.db.prepare('UPDATE files SET node_id = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(plan.target, x.id, s.workspaceId, s.userId); }
      for (const smp of repo.listSampleObjects(s).filter((x) => ownNodes.has(x.nodeId))) { batch.samples.push(smp as unknown as Record<string, unknown>); }
      repo.deleteSamples(s, [...ownNodes]);
      // the branch's sections go, deepest first (its knowledge stays, archived, with the section it was in)
      repo.recordChange(s, { objectId: `node:${id}`, fromVersion: 0, toVersion: 0, kind: 'node_deleted', meta: { actor: 'user', reason: `بخش «${here.label}» با ${batch.nodes.length - 1} زیربخشش بایگانی شد؛ ${Object.keys(batch.archived).length} دانش بایگانی شد.` } });
      for (const n of [...batch.nodes].reverse()) repo.db.prepare('DELETE FROM tree_nodes WHERE workspace_id = ? AND user_id = ? AND id = ?').run(s.workspaceId, s.userId, n.id);
    }
    const removalId = newId('rm');
    const label = mode === 'archive' ? `«${here.label}» با زیربخش‌هایش بایگانی شد` : `«${here.label}» حذف شد`;
    repo.db.prepare('INSERT INTO removal_batches (id, user_id, workspace_id, kind, label, payload, created_at) VALUES (?,?,?,?,?,?,?)').run(removalId, s.userId, s.workspaceId, 'node', label, JSON.stringify(batch), now());
    return { nodes: repo.listNodes(s), removal: { id: removalId, label }, plan };
  })();
}

export function listRemovals(repo: Repo, s: Scope): Array<{ id: string; kind: string; label: string; createdAt: string }> {
  return rows<{ id: string; kind: string; label: string; created_at: string }>(repo, "SELECT id, kind, label, created_at FROM removal_batches WHERE workspace_id = ? AND user_id = ? AND kind = 'node' AND undone_at IS NULL ORDER BY created_at DESC, id LIMIT 50", s.workspaceId, s.userId)
    .map((r) => ({ id: r.id, kind: r.kind, label: r.label, createdAt: r.created_at }));
}

/** dismiss a node removal from the archive list permanently while keeping parent lineage for `restoreTarget` */
export function dismissRemoval(repo: Repo, s: Scope, batchId: string): void {
  const row = repo.db.prepare("SELECT undone_at FROM removal_batches WHERE id = ? AND workspace_id = ? AND user_id = ? AND kind = 'node'").get(batchId, s.workspaceId, s.userId) as { undone_at: string | null } | undefined;
  if (!row) throw new RepoError('not_found', 'این حذف پیدا نشد.');
  if (row.undone_at) throw new RepoError('invalid', 'این مورد دیگر در فهرست نیست.');
  // what «پاک کردن» says is what happens: the record is cleared down to the section ids and parents `restoreTarget` still needs
  // (where a later restore lands); its name, the sections' names and texts and the sample copies do not stay
  const row2 = repo.db.prepare('SELECT payload FROM removal_batches WHERE id = ? AND workspace_id = ? AND user_id = ?').get(batchId, s.workspaceId, s.userId) as { payload: string };
  let lineage: Pick<NodeBatch, 'nodes'> = { nodes: [] };
  try { lineage = { nodes: ((JSON.parse(row2.payload) as NodeBatch).nodes ?? []).map((n) => ({ id: n.id, parentId: n.parentId, label: '', description: '', order: 0 })) }; } catch { /* an unreadable old record keeps nothing */ }
  repo.db.prepare("UPDATE removal_batches SET undone_at = ?, label = '', payload = ? WHERE id = ? AND workspace_id = ? AND user_id = ?").run(`dismissed:${now()}`, JSON.stringify(lineage), batchId, s.workspaceId, s.userId);
}

/** «برگرداندن»: the sections, moved Material/Thoughts and archived knowledge come back exactly as they were */
export function undoRemoval(repo: Repo, s: Scope, batchId: string): { nodes: TreeNode[] } {
  const row = repo.db.prepare('SELECT * FROM removal_batches WHERE id = ? AND workspace_id = ? AND user_id = ?').get(batchId, s.workspaceId, s.userId) as { payload: string; undone_at: string | null; label: string } | undefined;
  if (!row) throw new RepoError('not_found', 'این حذف پیدا نشد.');
  if (row.undone_at) throw new RepoError('invalid', row.undone_at.startsWith('dismissed:') ? 'این حذف از فهرست بایگانی کنار گذاشته شده و دیگر برنمی‌گردد.' : 'این حذف قبلاً برگردانده شده.');
  const b = JSON.parse(row.payload) as NodeBatch;
  return repo.db.transaction(() => {
    const have = new Set(repo.listNodes(s).map((n) => n.id));
    if (b.nodes.some((n) => have.has(n.id))) throw new RepoError('invalid', 'بخشی با همین شناسه از نو ساخته شده؛ برگرداندن ممکن نیست.');
    const ins = repo.db.prepare('INSERT INTO tree_nodes (id, user_id, workspace_id, parent_id, label, description, is_system, ord) VALUES (?,?,?,?,?,?,0,?)');
    const exists = (id?: string) => !!id && (have.has(id) || b.nodes.some((n) => n.id === id));
    for (const n of b.nodes) ins.run(n.id, s.userId, s.workspaceId, exists(n.parentId) ? n.parentId : null, n.label, n.description, n.order);
    // only what is still where the removal put it comes back: a later move of hers is a newer decision than this undo
    const back = (table: 'context_objects' | 'notes' | 'thoughts' | 'files', map: Record<string, string>): string[] => {
      if (!b.target) return [];
      const moved: string[] = [];
      for (const [id, nodeId] of Object.entries(map)) if (repo.db.prepare(`UPDATE ${table} SET node_id = ? WHERE id = ? AND workspace_id = ? AND user_id = ? AND node_id = ?`).run(nodeId, id, s.workspaceId, s.userId, b.target).changes) moved.push(id);
      return moved;
    };
    // what moves back is written down like any other move: knowledge gets its Change, a thought its «moved» event
    for (const id of back('context_objects', b.mode === 'move' ? b.objects : {})) {
      const o = repo.getObjectAny(s, id);
      if (o) repo.recordChange(s, { objectId: id, fromVersion: o.version, toVersion: o.version, kind: 'edited', meta: { actor: 'user', reason: `${row.label} — برگردانده شد.` }, before: { nodeId: b.target }, after: { nodeId: b.objects[id] } });
    }
    back('notes', b.notes);
    repo.logThoughtMoves(s, back('thoughts', b.thoughts ?? {}).map((id) => ({ id, from: b.target!, to: b.thoughts[id] })));
    back('files', b.files);
    // a child section goes back under the removed one only if it is still where the removal put it (a later move of hers is newer)
    for (const c of b.children) repo.db.prepare('UPDATE tree_nodes SET parent_id = ?, ord = ? WHERE workspace_id = ? AND user_id = ? AND id = ? AND parent_id = ?').run(c.parentId ?? null, c.order, s.workspaceId, s.userId, c.id, b.target ?? '');
    const toRestore = Object.entries(b.archived)
      .map(([oid, status]) => ({ oid, status, cur: repo.getObjectAny(s, oid) }))
      .filter((x): x is { oid: string; status: string; cur: ContextObject } => !!x.cur && x.cur.status === 'Archived');
    const nonSampleCount = toRestore.filter((x) => !x.cur.sample).length;
    if (nonSampleCount > 0 && nonSampleCount > repo.objectSlots(s)) throw new RepoError('forbidden', objectLimitMessage());
    for (const { oid, status, cur } of toRestore) {
      // the same way back as «برگردان»: a newer truth on the same slot makes it a suggestion, never a second truth
      const r = comeBackStatus(repo, s, cur, status);
      repo.updateObject(s, oid, { status: r.status }, { actor: 'user', reason: r.slotTaken ? 'حذف بخش برگردانده شد؛ چون دانش تازه‌تری همین جا را گرفته، پیشنهاد شد' : 'حذف بخش برگردانده شد' });
    }
    for (const smp of b.samples) repo.createSample(s, smp as never);
    // «بخش‌های دیگر» comes back for the sections that are back; a place she added since stays, her home is never an «also»
    const live = new Set(repo.listNodes(s).map((n) => n.id));
    for (const [oid, before] of Object.entries(b.alsoIn ?? {})) {
      const cur = repo.getObjectAny(s, oid);
      if (!cur) continue;
      const next = [...new Set([...(cur.alsoIn ?? []), ...before])].filter((p) => p !== cur.nodeId && live.has(p));
      if (next.length === (cur.alsoIn ?? []).length) continue;
      repo.db.prepare('UPDATE context_objects SET also_in = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(JSON.stringify(next), oid, s.workspaceId, s.userId);
      repo.recordChange(s, { objectId: oid, fromVersion: cur.version, toVersion: cur.version, kind: 'edited', meta: { actor: 'user', reason: `${row.label} — برگردانده شد.` }, before: { alsoIn: cur.alsoIn ?? [] }, after: { alsoIn: next } });
    }
    repo.recordChange(s, { objectId: `node:${b.rootId}`, fromVersion: 0, toVersion: 0, kind: 'node_restored', meta: { actor: 'user', reason: `${row.label} — برگردانده شد.` } });
    repo.db.prepare('UPDATE removal_batches SET undone_at = ? WHERE id = ? AND user_id = ?').run(now(), batchId, s.userId);
    return { nodes: repo.listNodes(s) };
  })();
}

// ───────────────────────────── outputs (deliverables) ─────────────────────────────

const patchDeliverable = (repo: Repo, s: Scope, id: string, fn: (d: GeneratedDeliverable & { archivedAt?: string }) => GeneratedDeliverable & { archivedAt?: string }) => {
  const d = repo.getDeliverable(s, id) as (GeneratedDeliverable & { archivedAt?: string }) | undefined;
  if (!d) throw new RepoError('not_found', 'خروجی پیدا نشد.');
  const next = fn(d);
  repo.db.prepare('UPDATE deliverables SET data = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(JSON.stringify(next), id, s.workspaceId, s.userId);
  return next;
};
export const archiveDeliverable = (repo: Repo, s: Scope, id: string) => patchDeliverable(repo, s, id, (d) => ({ ...d, archivedAt: now() }));
export const restoreDeliverable = (repo: Repo, s: Scope, id: string) => patchDeliverable(repo, s, id, ({ archivedAt: _a, ...d }) => d);
/** an output is throwaway: it goes. Knowledge that came from it keeps its own source label; its history lines stay */
export function deleteDeliverable(repo: Repo, s: Scope, id: string) {
  if (!repo.getDeliverable(s, id)) throw new RepoError('not_found', 'خروجی پیدا نشد.');
  const versions = repo.listTextVersions(s, 'output', id);
  repo.db.prepare("DELETE FROM text_versions WHERE owner_kind = 'output' AND owner_id = ? AND workspace_id = ? AND user_id = ?").run(id, s.workspaceId, s.userId);
  repo.db.prepare('DELETE FROM deliverables WHERE id = ? AND workspace_id = ? AND user_id = ?').run(id, s.workspaceId, s.userId);
  repo.db.prepare("DELETE FROM canvas_view_items WHERE workspace_id = ? AND user_id = ? AND item_ref = ?").run(s.workspaceId, s.userId, `asset:${id}`);
  return versions;
}

// ───────────────────────────── workspaces and the whole account ─────────────────────────────

/** every table that has a column — found in the schema itself, so a table added tomorrow is covered without anyone remembering */
const tablesWith = (repo: Repo, column: string): string[] => repo.db.tables()
  .filter((t) => t !== 'schema_migrations' && repo.db.columns(t).some((c) => c.name === column));

export function archiveWorkspace(repo: Repo, userId: string, id: string, archive: boolean): Workspace {
  const ws = repo.getWorkspace(userId, id);
  if (!ws) throw new RepoError('not_found', 'فضا پیدا نشد.');
  if (!archive && ws.archivedAt && !ws.isDemo) {
    const active = repo.listWorkspaces(userId).filter((w) => !w.isDemo && !w.archivedAt).length;
    if (active >= LIMITS.workspaces) throw new RepoError('forbidden', workspaceLimitMessage());
  }
  const next: Workspace = archive ? { ...ws, archivedAt: now() } : { ...ws, archivedAt: undefined };
  if (!archive) delete next.archivedAt;
  repo.db.prepare('UPDATE workspaces SET data = ? WHERE id = ? AND user_id = ?').run(JSON.stringify(next), id, userId);
  return next;
}

/** a workspace and every row that belongs to it, in every table (the schema decides which) */
export function deleteWorkspace(repo: Repo, userId: string, id: string): { removed: number } {
  if (!repo.getWorkspace(userId, id)) throw new RepoError('not_found', 'فضا پیدا نشد.');
  let removed = 0;
  repo.db.transaction(() => {
    for (const t of tablesWith(repo, 'workspace_id')) removed += repo.db.prepare(`DELETE FROM ${t} WHERE workspace_id = ? AND user_id = ?`).run(id, userId).changes;
    for (const t of tablesWith(repo, 'file_id')) { // chunks carry the workspace too, but be sure no orphan text is left
      if (t === 'file_chunks') repo.db.prepare('DELETE FROM file_chunks WHERE file_id NOT IN (SELECT id FROM files)').run();
    }
  })();
  flushErased(repo);
  return { removed };
}

/** «حذف همهٔ داده‌ها»: every row of this user in every table. The install itself (schema, other users) is not touched. */
export function wipeUser(repo: Repo, userId: string): { removed: number } {
  let removed = 0;
  repo.db.transaction(() => {
    for (const t of tablesWith(repo, 'user_id')) removed += repo.db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(userId).changes;
    repo.db.prepare('DELETE FROM file_chunks WHERE file_id NOT IN (SELECT id FROM files)').run();
    // an empty install must stay empty: no seed workspace comes back by itself
    repo.markImported(userId, 'wiped');
  })();
  flushErased(repo);
  return { removed };
}

// ───────────────────────────── contradiction «نگه داشتن این»: one tap, «واگرد» ─────────────────────────────

interface KeepBatch {
  aId: string; bId: string; loserId: string; winnerId: string;
  loserStatus: ContextObject['status']; winnerStatus: ContextObject['status'];
  /** the edges the keep made (supersedes, carried depends_on / overrides): removed by the undo */
  rels: string[];
  /** monitors that followed the kept one (carryMonitor): put back on the claim they were on */
  metrics: Array<{ id: string; objectId: string | null; name: string }>;
  /** the verdict the pair had before (a semantic judgement), or none (a pair the rules found) */
  judgment: { conflict: boolean; reason: string } | null;
}

/**
 * «نگه داشتن این» between two truths: the other becomes «جایگزین‌شده» (never deleted). Everything the step changes is written
 * down as it happens (statuses, new edges, moved monitors, the pair's verdict), so «واگرد» undoes exactly that and nothing else,
 * like a node removal. A pair with an assumption is not kept here: that is the assumption's review («درست بود»/«غلط بود»).
 */
export function keepOne(repo: Repo, s: Scope, a: ContextObject, b: ContextObject, keepId: string, meta: Parameters<Repo['supersedeBy']>[3]) {
  const loser = keepId === a.id ? b : a, winner = keepId === a.id ? a : b;
  const key = pairKey(a.id, b.id);
  const had = repo.listPairJudgments(s).find((j) => j.key === key);
  const relsBefore = new Set(repo.listRelationships(s).map((r) => r.id));
  const metrics = rows<{ id: string; object_id: string | null; name: string }>(repo, 'SELECT id, object_id, name FROM metrics WHERE workspace_id = ? AND user_id = ? AND archived = 0 AND object_id IN (?, ?)', s.workspaceId, s.userId, a.id, b.id)
    .map((m) => ({ id: m.id, objectId: m.object_id, name: m.name }));
  return repo.db.transaction(() => {
    const r = repo.supersedeBy(s, loser.id, winner.id, meta);
    repo.savePairJudgment(s, a, b, { conflict: true, reason: 'حل‌شده توسط کاربر', resolution: `kept:${keepId}` });
    const batch: KeepBatch = {
      aId: a.id, bId: b.id, loserId: loser.id, winnerId: winner.id, loserStatus: loser.status, winnerStatus: winner.status,
      rels: repo.listRelationships(s).filter((x) => !relsBefore.has(x.id)).map((x) => x.id), metrics,
      judgment: had && !had.resolution ? { conflict: had.conflict, reason: had.reason } : null,
    };
    const undoId = newId('rm');
    repo.db.prepare('INSERT INTO removal_batches (id, user_id, workspace_id, kind, label, payload, created_at) VALUES (?,?,?,?,?,?,?)').run(undoId, s.userId, s.workspaceId, 'keep', `«${winner.title}» نگه داشته شد`, JSON.stringify(batch), now());
    return { impact: r.impact, undoId };
  })();
}

/** «واگرد» of keepOne: both claims as they were and the pair open again. Refused when the step was built on since (the kept one
 *  replaced or archived, the other one brought back another way): then «واگرد» would rewrite a newer decision of hers */
export function undoKeep(repo: Repo, s: Scope, undoId: string) {
  const row = repo.db.prepare("SELECT * FROM removal_batches WHERE id = ? AND workspace_id = ? AND user_id = ? AND kind = 'keep'").get(undoId, s.workspaceId, s.userId) as { payload: string; undone_at: string | null } | undefined;
  if (!row) throw new RepoError('not_found', 'این کار پیدا نشد.');
  if (row.undone_at) throw new RepoError('invalid', 'این کار قبلاً برگردانده شده.');
  const b = JSON.parse(row.payload) as KeepBatch;
  const loser = repo.getObject(s, b.loserId), winner = repo.getObject(s, b.winnerId);
  if (!loser || !winner || loser.status !== 'Superseded' || loser.supersededById !== b.winnerId || winner.status !== 'Confirmed') {
    throw new RepoError('invalid', 'از آن وقت یکی از این دو عوض شده؛ از «بایگانی» برش گردان.');
  }
  return repo.withImpact(s, () => repo.db.transaction(() => {
    const t = now();
    const meta = { actor: 'user' as const, reason: 'واگرد نگه داشتن در تناقض' };
    repo.db.prepare('UPDATE context_objects SET status = ?, superseded_by_id = NULL, updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(b.loserStatus, t, loser.id, s.workspaceId, s.userId);
    repo.recordChange(s, { objectId: loser.id, fromVersion: loser.version, toVersion: loser.version, kind: 'contradiction_resolved', meta, before: { status: 'Superseded', supersededById: winner.id }, after: { status: b.loserStatus } });
    if (b.winnerStatus !== 'Confirmed') {
      repo.db.prepare('UPDATE context_objects SET status = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(b.winnerStatus, t, winner.id, s.workspaceId, s.userId);
      repo.recordChange(s, { objectId: winner.id, fromVersion: winner.version, toVersion: winner.version, kind: 'status_changed', meta, before: { status: 'Confirmed' }, after: { status: b.winnerStatus } });
    }
    const del = repo.db.prepare('DELETE FROM context_relationships WHERE id = ? AND workspace_id = ? AND user_id = ?');
    for (const id of b.rels) del.run(id, s.workspaceId, s.userId);
    // a monitor goes back only if it is still where the keep put it (a later link of hers is newer than this undo)
    for (const m of b.metrics) {
      if (m.objectId !== b.loserId) continue;
      const cur = repo.getMetric(s, m.id);
      if (!cur || cur.archived || !(cur.objectId === b.winnerId || !cur.objectId)) continue;
      repo.db.prepare('UPDATE metrics SET object_id = ?, name = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(m.objectId, m.name, t, m.id, s.workspaceId, s.userId);
      repo.recordChange(s, { objectId: `metric:${m.id}`, fromVersion: 1, toVersion: 1, kind: 'metric_edited', meta, before: { objectId: cur.objectId ?? null }, after: { objectId: m.objectId } });
    }
    const x = repo.getObject(s, b.aId)!, y = repo.getObject(s, b.bId)!;
    if (b.judgment) repo.savePairJudgment(s, x, y, b.judgment);
    else repo.deletePairJudgment(s, b.aId, b.bId);
    repo.db.prepare('UPDATE removal_batches SET undone_at = ? WHERE id = ? AND user_id = ?').run(t, undoId, s.userId);
  })()).impact;
}
