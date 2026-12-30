/**
 * The same words in other places, when an item is erased for good (decisions §۱۱۸).
 *
 * One rule: what the dialog names and she ticks loses the words, and nothing else does; what keeps them is said by name. So this file
 * has the finding (`findCopies`, read by the dialog) and the cleaning of the places that are not a whole row (`cleanCopies`), side by side.
 *  · ticked from the start (`sure`): only where the item came from that place, or that place was made from the item, and the erasing takes
 *    nothing but these words. A place that merely says the same is hers to choose: an erase is never done on her behalf;
 *  · another item is never touched in what it says today. Its past (earlier versions, history, the quote of where it came from) is
 *    offered, unticked: that past is its own;
 *  · a place nobody thought of is still found: every other table of the space is read (`elsewhere`), so a new table cannot keep the
 *    words in silence.
 */
import { createHash } from 'node:crypto';
import type { ContextObject, GeneratedDeliverable, Note, ObjectSource, Thought } from '../../src/types/index.ts';
import { ERASED, anySaysRemoved, containsAny, onlySaysRemoved, saysRemoved, scrubLines, withoutRemoved, wordsOf } from '../../src/core/removal.ts';
import type { RemovedWords } from '../../src/core/removal.ts';
import { keepsThoughtsOnly, recordOf } from '../../src/core/noteRecord.ts';
import { changeObject } from './objectRow.ts';
import type { Repo, Scope } from './repo.ts';

type Row = Record<string, unknown>;
const all = <T = Row>(repo: Repo, sql: string, ...args: unknown[]) => repo.db.prepare(sql).all(...args) as T[];
const parsed = (v: unknown): unknown => { if (typeof v !== 'string' || !/^[[{]/.test(v)) return v; try { return JSON.parse(v); } catch { return v; } };

export interface Copies {
  /** `lines` of today's text; `earlier` = how many earlier versions say it too */
  notes: Array<{ id: string; nodeLabel: string; lines: number; earlier: number; sure: boolean }>;
  /** `origin` = the living item this thought became: erasing the thought takes that item's quote of it too */
  thoughts: Array<{ id: string; nodeLabel: string; status: string; sure: boolean; origin?: string }>;
  sessions: Array<{ id: string; title: string }>;
  /** `now`: its text of today says it, so only the whole output can go; else only its earlier versions are cleaned */
  deliverables: Array<{ id: string; title: string; now: boolean; earlier: number; sure: boolean }>;
  /** other items that say it only in their past */
  items: Array<{ id: string; title: string }>;
  files: Array<{ id: string; name: string }>;
  /** places that keep it whatever she picks: another item's text of today, a template, a section's name … */
  stays: Array<{ kind: 'item' | 'template' | 'request' | 'section' | 'number' | 'record'; name?: string }>;
}

/** every text the item had: today's, its draft and each version. They all go, so all of them are looked for */
export function removedWords(repo: Repo, s: Scope, o: ContextObject): RemovedWords {
  return wordsOf([o, ...[o.draft, o.heldDraft].filter((d) => !!d), ...repo.listVersions(s, o.id)]);
}

/** the past of every other item: rows of its versions and of its history, and the quote in its source */
const versionRows = (repo: Repo, s: Scope) => all<{ object_id: string; version: number; title: string; content: string }>(repo, 'SELECT object_id, version, title, content FROM context_object_versions WHERE workspace_id = ? AND user_id = ?', s.workspaceId, s.userId);
const changeRows = (repo: Repo, s: Scope) => all<{ id: string; object_id: string; reason: string | null; before: string | null; after: string | null }>(repo, 'SELECT id, object_id, reason, before, after FROM context_changes WHERE workspace_id = ? AND user_id = ?', s.workspaceId, s.userId);
const allItems = (repo: Repo, s: Scope) => [...repo.listObjects(s), ...repo.listSampleObjects(s)];
const itemToday = (o: ContextObject) => [o.title, o.content, o.examples, o.draft, o.heldDraft, o.record];

/** tables whose words are looked for by name above, or that hold none of hers (ids, vectors, counts, sign-in) */
const NAMED = new Set(['context_objects', 'context_object_versions', 'context_changes', 'notes', 'note_earlier_texts', 'text_versions', 'thoughts', 'thought_revisions', 'thought_events', 'chat_sessions', 'deliverables', 'files', 'file_chunks',
  'intelligence_embeddings', 'activity_events', 'usage_events', 'daily_usage', 'client_errors']);
const KIND: Record<string, Copies['stays'][number]['kind']> = { templates: 'template', saved_packs: 'request', tree_nodes: 'section', metrics: 'number', measurements: 'number' };

/** `o` itself and what goes with it by its id (its monitor, its judgments, the records that point to it) is not «elsewhere» */
function elsewhere(repo: Repo, s: Scope, o: ContextObject, w: RemovedWords): Copies['stays'] {
  const out: Copies['stays'] = [];
  const own = [o.id, ...repo.listMetrics(s).filter((m) => m.objectId === o.id).map((m) => m.id),
    ...changeRows(repo, s).filter((c) => c.object_id.startsWith('metric:') && `${c.before} ${c.after}`.includes(o.id)).map((c) => c.object_id.slice('metric:'.length))];
  for (const t of repo.db.tables()) {
    const cols = repo.db.columns(t).map((c) => c.name);
    if (NAMED.has(t) || !cols.includes('workspace_id') || !cols.includes('user_id')) continue;
    for (const r of all(repo, `SELECT * FROM ${t} WHERE workspace_id = ? AND user_id = ?`, s.workspaceId, s.userId)) {
      if (own.some((id) => Object.values(r).some((v) => typeof v === 'string' && v.includes(id)))) continue;
      if (!Object.values(r).some((v) => anySaysRemoved(parsed(v), w))) continue;
      const name = [r.name, r.label].find((n): n is string => typeof n === 'string' && !!n);
      out.push({ kind: KIND[t] ?? 'record', ...(KIND[t] && name ? { name } : {}) });
    }
  }
  return out;
}

export function findCopies(repo: Repo, s: Scope, o: ContextObject): Copies {
  const w = removedWords(repo, s, o);
  const needles = [...w.names, ...w.said];
  const nodes = repo.listNodes(s);
  const labelOf = (id: string) => nodes.find((n) => n.id === id)?.label ?? 'بخش حذف‌شده';
  const items = allItems(repo, s).filter((x) => x.id !== o.id);
  const thoughts = repo.listThoughts(s, { includeResolved: true });
  const said = (text: string) => text.split(/\r?\n/).filter((l) => containsAny(l, needles));

  // the row a thought is kept in is not a note (§۱۰۶): what it says is asked about once, with its thought, and goes with it
  const isRecord = (n: Note) => keepsThoughtsOnly(n, thoughts);
  const notes = repo.listNotes(s);
  const records = new Map(notes.filter(isRecord).map((n) => [n.id, n.content]));
  const noteCopies = notes.filter((n) => !records.has(n.id)).map((n) => {
    const now = said(n.content);
    const past = repo.listTextVersions(s, 'note', n.id).map((v) => said(v.content)).filter((l) => l.length);
    return { id: n.id, nodeLabel: labelOf(n.nodeId), lines: now.length, earlier: past.length, sure: o.source?.noteId === n.id && [now, ...past].every((l) => onlySaysRemoved(l.join('\n'), w)) };
  }).filter((n) => n.lines + n.earlier > 0);

  const textsOf = (t: Thought) => [t.text, t.sourceQuote ?? '', t.session?.draft ?? '', recordOf(records.get(t.sourceNoteId ?? '') ?? '', t)?.text ?? '', ...repo.listThoughtRevisions(s, t.id).flatMap((r) => [r.beforeText, r.afterText]),
    ...(records.has(t.sourceNoteId ?? '') ? repo.listTextVersions(s, 'note', t.sourceNoteId!).map((v) => v.content) : [])];
  const thoughtCopies = thoughts.filter((t) => textsOf(t).some((x) => containsAny(x, needles))).map((t) => {
    const became = items.find((x) => x.source?.thoughtId === t.id);
    return { id: t.id, nodeLabel: labelOf(t.nodeId), status: t.status, sure: !became && (o.source?.thoughtId === t.id || t.resolvedObjectId === o.id) && onlySaysRemoved(t.text, w) && !t.session?.draft, ...(became ? { origin: became.title } : {}) };
  });

  const madeFrom = new Set(repo.listDeliverables(s).filter((d) => o.source?.outputId === d.id || [d, ...(d.previous ? [d.previous] : [])].some((x) => (x.usedContext ?? []).some((c) => c.id === o.id))).map((d) => d.id));
  const deliverables = repo.listDeliverables(s).map((d) => ({ id: d.id, title: d.title, now: containsAny(d.content, w.said) || saysRemoved(d.content, w), earlier: repo.listTextVersions(s, 'output', d.id).filter((v) => saysRemoved(v.content, w)).length }))
    .filter((d) => d.now || d.earlier).map((d) => ({ ...d, sure: !d.now && madeFrom.has(d.id) }));

  const today = items.filter((x) => anySaysRemoved(itemToday(x), w));
  const past = new Set<string>();
  for (const v of versionRows(repo, s)) if (anySaysRemoved([v.title, v.content], w)) past.add(v.object_id);
  for (const c of changeRows(repo, s)) if (anySaysRemoved([c.reason, parsed(c.before), parsed(c.after)], w)) past.add(c.object_id);
  // a quote is a copy of the thought it came from: asked about with that thought, unless the thought is gone
  for (const x of items) if (x.source && anySaysRemoved([x.source.quote, x.source.reason], w) && !thoughtCopies.some((t) => t.id === x.source!.thoughtId)) past.add(x.id);

  const files = all<{ id: string; name: string }>(repo, 'SELECT DISTINCT f.id, f.name FROM files f JOIN file_chunks c ON c.file_id = f.id WHERE f.workspace_id = ? AND f.user_id = ?', s.workspaceId, s.userId)
    .filter((f) => all<{ text: string }>(repo, 'SELECT text FROM file_chunks WHERE file_id = ? AND user_id = ?', f.id, s.userId).some((c) => containsAny(c.text, w.said) || saysRemoved(c.text, w)));

  const known = new Set(items.map((x) => x.id));
  return {
    notes: noteCopies, thoughts: thoughtCopies, deliverables, files,
    sessions: repo.listSessions(s).filter((c) => anySaysRemoved(c.messages ?? [], w)).map((c) => ({ id: c.id, title: c.title || 'گفتگو' })),
    items: items.filter((x) => past.has(x.id) && !today.includes(x)).map((x) => ({ id: x.id, title: x.title })),
    stays: [...today.map((x) => ({ kind: 'item' as const, name: x.title })), ...elsewhere(repo, s, o, w),
      // the history of a section or a number, or of something already gone, that says it
      ...([...past].some((id) => id !== o.id && !known.has(id) && !id.startsWith('metric:')) ? [{ kind: 'record' as const }] : [])],
  };
}

/**
 * What she was shown, as one mark: every place that has the words, with its text of that moment. The last press sends it back, and one that no
 * longer fits (another device wrote a line, a copy was added) erases nothing: she looks again.
 */
export function copiesMark(repo: Repo, s: Scope, o: ContextObject): string {
  const c = findCopies(repo, s, o);
  const id = (x: { id: string }) => x.id;
  const texts = [
    c, o, repo.listVersions(s, o.id),
    c.notes.map((n) => [repo.getNote(s, n.id)?.content, repo.listTextVersions(s, 'note', n.id)]),
    c.thoughts.map((t) => [repo.getThought(s, t.id), repo.listThoughtRevisions(s, t.id)]),
    c.deliverables.map((d) => [repo.getDeliverable(s, d.id), repo.listTextVersions(s, 'output', d.id)]),
    repo.listSessions(s).filter((x) => c.sessions.map(id).includes(x.id)),
    versionRows(repo, s).filter((v) => c.items.map(id).includes(v.object_id)), changeRows(repo, s).filter((v) => c.items.map(id).includes(v.object_id)),
  ];
  return createHash('sha256').update(JSON.stringify(texts)).digest('hex');
}

/** the quote an item keeps of a thought that is erased goes with it, as the dialog says beside that thought: it was a copy of it */
export function dropQuotesOf(repo: Repo, s: Scope, thoughts: string[]): void {
  for (const x of allItems(repo, s)) {
    const src = x.source;
    if (!src?.quote || !src.thoughtId || !thoughts.includes(src.thoughtId)) continue;
    const { quote: _q, ...rest } = src;
    saveSource(repo, s, x.id, rest);
  }
}
const saveSource = (repo: Repo, s: Scope, id: string, src: ObjectSource) => changeObject(repo, s, id, { source: src }, { quiet: 'the words were erased for good; a line about it would be a trace' });

/** the past of the items she ticked loses the lines that say it; their versions keep their number, and what they say today stays */
export function cleanItemPasts(repo: Repo, s: Scope, ids: string[], w: RemovedWords): number {
  const mine = new Set(allItems(repo, s).filter((o) => ids.includes(o.id) && !anySaysRemoved(itemToday(o), w)).map((o) => o.id));
  for (const v of versionRows(repo, s)) {
    if (!mine.has(v.object_id) || !anySaysRemoved([v.title, v.content], w)) continue;
    repo.db.prepare('UPDATE context_object_versions SET title = ?, content = ? WHERE object_id = ? AND version = ? AND workspace_id = ? AND user_id = ?').run(withoutRemoved(v.title, w), withoutRemoved(v.content, w), v.object_id, v.version, s.workspaceId, s.userId);
  }
  const clean = (v: string | null) => (v === null ? v : JSON.stringify(withoutRemoved(JSON.parse(v), w)));
  for (const c of changeRows(repo, s)) {
    if (!mine.has(c.object_id) || !anySaysRemoved([c.reason, parsed(c.before), parsed(c.after)], w)) continue;
    const reason = c.reason === null ? null : withoutRemoved(c.reason, w);
    repo.rewriteChanges('UPDATE context_changes SET reason = ?, before = ?, after = ? WHERE id = ? AND user_id = ?', reason === ERASED ? null : reason, clean(c.before), clean(c.after), c.id, s.userId);
  }
  for (const o of allItems(repo, s)) {
    if (!mine.has(o.id) || !o.source || !anySaysRemoved([o.source.quote, o.source.reason], w)) continue;
    const next = withoutRemoved(o.source, w);
    if (next.quote === ERASED) delete next.quote;
    if (next.reason === ERASED) delete next.reason;
    saveSource(repo, s, o.id, next);
  }
  return mine.size;
}

/** the earlier versions of the notes and outputs she ticked lose the lines that say it; one with nothing left goes */
export function cleanEarlierTexts(repo: Repo, s: Scope, picked: { notes: string[]; outputs: string[] }, w: RemovedWords): void {
  const needles = [...w.names, ...w.said];
  const scope = [s.workspaceId, s.userId];
  for (const v of all<{ id: string; owner_kind: string; owner_id: string; content: string }>(repo, 'SELECT id, owner_kind, owner_id, content FROM text_versions WHERE workspace_id = ? AND user_id = ?', ...scope)) {
    const note = v.owner_kind === 'note';
    if (!(note ? picked.notes : picked.outputs).includes(v.owner_id)) continue;
    const text = note ? scrubLines(v.content, needles).content : linesLeft(v.content, w);
    if (text === v.content) continue;
    if (text.trim()) repo.db.prepare('UPDATE text_versions SET content = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(text, v.id, ...scope);
    else repo.db.prepare('DELETE FROM text_versions WHERE id = ? AND workspace_id = ? AND user_id = ?').run(v.id, ...scope);
  }
  for (const e of all<{ note_id: string; content: string }>(repo, 'SELECT note_id, content FROM note_earlier_texts WHERE workspace_id = ? AND user_id = ?', ...scope)) {
    if (!picked.notes.includes(e.note_id)) continue;
    const text = scrubLines(e.content, needles).content;
    if (text.trim()) repo.db.prepare('UPDATE note_earlier_texts SET content = ? WHERE note_id = ? AND workspace_id = ? AND user_id = ?').run(text, e.note_id, ...scope);
    else repo.db.prepare('DELETE FROM note_earlier_texts WHERE note_id = ? AND workspace_id = ? AND user_id = ?').run(e.note_id, ...scope);
  }
  for (const d of repo.listDeliverables(s) as GeneratedDeliverable[]) {
    if (!d.previous || !picked.outputs.includes(d.id)) continue;
    const content = linesLeft(d.previous.content, w);
    if (content === d.previous.content) continue;
    const { previous, ...rest } = d;
    repo.db.prepare('UPDATE deliverables SET data = ? WHERE id = ? AND workspace_id = ? AND user_id = ?').run(JSON.stringify(content.trim() ? { ...rest, previous: { ...previous, content } } : rest), d.id, ...scope);
  }
}
const linesLeft = (text: string, w: RemovedWords): string => { const t = withoutRemoved(text, w); return t === ERASED ? '' : t; };
