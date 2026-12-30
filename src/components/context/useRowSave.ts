/**
 * Storing one row of the review (docs/decisions §۱۸۷). Every row goes under its own key, and it is written down as sent BEFORE it goes, so a page
 * that dies in the middle comes back knowing that this one may be stored. What the server says becomes of it is read here and nowhere else.
 */
import { useRef } from 'react';
import type { ContextObject, ContextType, DecisionRecord, GeneratedDeliverable, ObjectSource, Thought, ThoughtKind, TreeNode } from '../../types';
import type { AddDraft, ReviewRow, RowOutcome } from '../../core/addDraft';
import { NEW_SECTION, patchRow, settleRow } from '../../core/addDraft';
import type { BlockMapping } from '../../core/answerMapping';
import { contextTypeOf, isContextKind, isThoughtKind, thoughtKindOf } from '../../core/answerParser';
import { recordOfChoice } from '../../core/decisionOptions';
import { outputFrom } from '../../core/draftOutput';
import { noteText } from '../../core/importFlow';
import { titleAfter } from '../../core/knowledgeGuess';
import type { NotStored, Quiet, TellHere } from '../../core/notStored';
import { clipWords } from '../../core/said';
import { composeThought } from '../../core/thoughts';
import { stripAbout } from '../../core/thoughtAbout';
import { nowDate, nowMs } from '../../core/clock';
import { changeDraft, draftOf } from '../../services/unsentDrafts';

export interface RowHandlers {
  onSaveThought: (nodeId: string, content: string, quiet?: Quiet, act?: string) => Promise<boolean>;
  onSaveNote: (nodeId: string, content: string, quiet?: Quiet, act?: string) => Promise<boolean>;
  /** a thought that continues the thoughts the request was made from (they stay as they are) */
  onDeriveThought: (parentIds: string[], nodeId: string, kind: ThoughtKind | null, text: string, tell?: TellHere, act?: string) => Promise<boolean>;
  onSaveAsset: (asset: GeneratedDeliverable, tell?: TellHere, act?: string) => Promise<boolean>;
  /** always a proposal: she approves it in «منتظر تو» */
  onPropose: (p: { type: ContextType; title: string; content: string; nodeId: string; source: ObjectSource; record?: DecisionRecord; observedOn?: string; dependsOn?: string[] }, tell?: TellHere, act?: string) => Promise<boolean>;
  /** new words for an item that exists: a draft on it, never over it */
  onUpdateDraft: (objectId: string, p: { title: string; content: string; reason?: string }, tell?: TellHere, act?: string) => Promise<boolean>;
  onCreateSection: (label: string, parentId?: string, tell?: TellHere, act?: string) => Promise<string | null>;
}
const clip = (s: string) => clipWords(stripAbout(s), 40);
const NOT_STORED = 'ثبت نشد. دوباره امتحان کن.';
/** `halted`: what failed is the way to the server, not this row; the ones after it would fail the same */
export type Settled = 'stored' | 'unknown' | 'stays' | 'halted';

export function useRowSave({ wid, draftId, nodes, objects, thoughts, target, on }: { wid: string; draftId: string; nodes: TreeNode[]; objects: ContextObject[]; thoughts: Thought[]; target?: GeneratedDeliverable; on: RowHandlers }) {
  const now = useRef({ nodes, objects, thoughts, target, on });
  now.current = { nodes, objects, thoughts, target, on };
  const change = (f: (d: AddDraft) => AddDraft) => changeDraft(wid, draftId, f);
  const says = (id: string, why: string): Settled => { change((d) => patchRow(d, id, { why })); return 'stays'; };

  const noWay = useRef(false);

  /** the section a row goes to, made once whatever number of rows go to it: its real id is written into all of them (§۱۸۷) */
  const sectionOf = async (row: ReviewRow): Promise<string | null> => {
    const c = row.choice!;
    if (c.nodeId !== NEW_SECTION) return c.nodeId;
    const label = (c.newLabel ?? '').trim();
    if (!label) { says(row.id, 'نام بخش تازه را بنویس یا بخشی از فهرست انتخاب کن.'); return null; }
    let said: NotStored | undefined;
    // one that is there by this name in this place is that section: a second one beside it is never what she means
    const there = now.current.nodes.find((n) => n.label.trim() === label && (n.parentId || undefined) === (c.parentId || undefined))?.id;
    const key = `${draftId}-s-${[...`${c.parentId ?? ''}|${label}`].reduce((h, x) => (Math.imul(h, 31) + x.codePointAt(0)!) >>> 0, 7).toString(36)}`;
    const id = there ?? await now.current.on.onCreateSection(label, c.parentId, (n) => { said = n; }, key);
    if (!id) { noWay.current = !!said?.way; says(row.id, said?.outcome === 'stored' ? `بخش «${label}» ساخته شده؛ از فهرست انتخابش کن.` : said?.why ?? `بخش «${label}» ساخته نشد. دوباره امتحان کن.`); return null; }
    change((d) => (d.review ? { ...d, review: { ...d.review, rows: d.review.rows.map((r) => (r.choice?.nodeId === NEW_SECTION && r.choice.newLabel?.trim() === label && r.choice.parentId === c.parentId ? { ...r, choice: { ...r.choice, nodeId: id, newLabel: undefined, parentId: undefined } } : r)) } } : d));
    return id;
  };

  /** sends it as it stands. Nothing is changed in a row that was sent before and is still unknown: it goes again as the very same act */
  const store = async (id: string, m: BlockMapping | undefined): Promise<Settled> => {
    const d = draftOf(wid, draftId), row = d?.review?.rows.find((r) => r.id === id);
    if (!d?.review || !row || row.done || row.removed) return 'stays';
    if (!row.markdown.trim()) return says(id, 'متنی ندارد؛ چیزی بنویس یا کنارش بگذار.');
    const { bound } = d.review, c = row.choice, { on: act } = now.current;
    const openThought = (t?: string) => (t ? now.current.thoughts.find((x) => x.id === t && x.status === 'open') : undefined);
    const at = nowDate().toISOString();
    const origin = (thoughtId?: string): ObjectSource => ({ ...(bound?.packId ? { kind: 'paste' as const, label: bound.packTitle ?? undefined } : d.file ? { kind: 'file' as const, label: d.file } : { kind: 'user' as const }), at, ...(thoughtId ? { thoughtId } : {}) });
    let send: (tell: TellHere) => Promise<boolean>, done: string, outcome: RowOutcome, replaces = false;

    if (row.kind === 'asset') {
      const to = !d.review.replaced ? now.current.target : undefined;
      replaces = !!to;
      const made = outputFrom({ id: `del_${row.id}`, wid, title: row.title, content: row.markdown, nodeId: c?.nodeId, file: d.file, at }, bound, to);
      send = (tell) => act.onSaveAsset(made, tell, row.id);
      done = to ? `خروجی «${clip(to.title)}» به‌روز شد` : 'در خروجی‌ها ثبت شد'; outcome = 'output';
    } else {
      if (!c || !m) return 'stays';
      if (c.action === 'ignore' || c.action === 'duplicate') { change((x) => settleRow(x, id, { done: c.action === 'duplicate' ? 'تکراری بود؛ ثبت نشد' : 'ثبت نشد، چون خواستی', outcome: 'skipped' })); return 'stored'; }
      if (c.action === 'update') {
        const tid = c.pick ? c.targetId : m.targetId, there = now.current.objects.find((o) => o.id === tid);
        if (!tid) return says(id, 'موردی را که باید به‌روز شود انتخاب کن.');
        if (!there || there.status !== 'Confirmed') return says(id, 'موردی که باید به‌روز شود دیگر تأییدشده نیست؛ «تازه» را انتخاب کن.');
        send = (tell) => act.onUpdateDraft(tid, { title: row.titleEdited ? row.title : titleAfter(there.title, there.content, m.body), content: m.body, ...(bound?.packTitle ? { reason: `برای درخواست «${bound.packTitle}»` } : {}) }, tell, row.id);
        done = `پیش‌نویس روی «${clip(there.title)}»؛ در «خانه» منتظر توست`; outcome = 'waiting';
      } else {
        if (row.kind === 'observation' && !c.observedOn) return says(id, 'روز این مشاهده را بگو: کی رخ داد یا دیده شد؟');
        const nodeId = await sectionOf(row);
        if (nodeId === null) return noWay.current ? 'halted' : 'stays';
        const words = noteText({ title: row.title, markdown: row.kind === 'note' ? row.markdown : m.body }).trim();
        if (row.kind === 'note') { send = (tell) => act.onSaveNote(nodeId, words, tell, row.id); done = 'یادداشت شد'; outcome = 'note'; }
        else if (isThoughtKind(row.kind)) {
          const kind = thoughtKindOf(row.kind), parents = (m.parentIds ?? []).filter((p) => openThought(p)), home = nodeId || openThought(parents[0])?.nodeId || '';
          send = (tell) => (parents.length && home ? act.onDeriveThought(parents, home, kind, words, tell, row.id) : act.onSaveThought(nodeId, composeThought(words, kind), tell, row.id));
          done = 'به «فکر» رفت'; outcome = 'thought';
        } else if (isContextKind(row.kind)) {
          const closes = c.closes ? openThought(m.thoughtId) : undefined;
          const record = row.kind === 'decision' && (m.rejected?.length || closes) ? recordOfChoice(stripAbout(closes?.text ?? ''), row.title, m.rejected ?? []) : undefined;
          const type = contextTypeOf(row.kind);
          send = (tell) => act.onPropose({ type, title: row.title, content: m.body, nodeId, source: origin(closes?.id), ...(record ? { record } : {}), ...(row.kind === 'observation' ? { observedOn: c.observedOn } : c.dependsOn?.length ? { dependsOn: c.dependsOn } : {}) }, tell, row.id);
          done = closes ? `پیشنهاد شد و فکر «${clip(closes.text)}» با آن بسته شد` : 'پیشنهاد مبنا شد؛ منتظر تأیید توست'; outcome = 'waiting';
        } else return 'stays';
      }
    }

    change((x) => patchRow(x, id, { unknownSince: row.unknownSince ?? nowMs(), sending: true, why: undefined }));
    let said: NotStored | undefined, ok = false;
    try { ok = await send((n) => { said = n; }); } catch { said = { outcome: 'unknown', why: '' }; }
    if (ok || said?.outcome === 'stored') {
      change((x) => { const n = settleRow(x, id, { done, outcome }); return replaces && n.review ? { ...n, review: { ...n.review, replaced: true } } : n; });
      return 'stored';
    }
    if (said?.outcome === 'unknown') { change((x) => settleRow(x, id, { unknownSince: row.unknownSince ?? nowMs() })); return 'unknown'; }
    change((x) => settleRow(x, id, { why: said?.why || NOT_STORED }));
    return said?.way ? 'halted' : 'stays';
  };
  return store;
}
