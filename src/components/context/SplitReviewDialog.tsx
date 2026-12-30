/**
 * «مرور چندموردی» of «افزودن» (docs/decisions §۱۸۶): one text as several rows, in its own order. She cuts, joins, says what each one is and
 * where it goes, and stores them with one press. It opens only on her own ask, over the same draft as the one box: going back, closing,
 * a refresh or an error leaves every row as she put it. A row that is stored leaves the text, so it can never be made a second time.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ContextObject, GeneratedDeliverable, Thought, TreeNode } from '../../types';
import { Alert, Badge, Button, Dialog, Icon, SegmentedControl, Select, formatNumber } from '../../ui';
import { arrange, cutAgain, firstCut, hasShape, isOpen, leftRows, mergeRows, NEW_SECTION, settleRow, wordsMoved } from '../../core/addDraft';
import type { AddDraft, BoundRequest, CutMode, ReviewRow, RowChoice } from '../../core/addDraft';
import { isThoughtKind } from '../../core/answerParser';
import type { ParsedKind } from '../../core/answerParser';
import { thoughtsOfMarker } from '../../core/answerFormat';
import { mapAnswer } from '../../core/answerMapping';
import type { BlockMapping } from '../../core/answerMapping';
import { splitBlock } from '../../core/answerStructure';
import { clientId } from '../../core/ids';
import { isBlockActionable, outputLands, splitLines } from '../../core/importFlow';
import { importTextLimitMessage, LIMITS } from '../../core/limits';
import { defaultNodeId, labelOf } from '../../core/nodeTree';
import { inForceOf } from '../../core/outputParts';
import { clipWords } from '../../core/said';
import { dataApi, DataApiError } from '../../services/dataApi';
import { logUi } from '../../services/activity';
import { showReview } from '../../services/addBox';
import { changeDraft, draftOf } from '../../services/unsentDrafts';
import { reveal } from '../../ui/keyboard';
import { NodePlaceChip } from '../structure/NodePicker';
import { packOf } from '../shared/AddWays';
import { KIND_OPTIONS, kindName, ReviewRowItem, rowWords } from './ReviewRowItem';
import type { RowActs } from './ReviewRowItem';
import { useRowSave } from './useRowSave';
import type { RowHandlers } from './useRowSave';

interface Props extends RowHandlers {
  wid: string; draft: AddDraft; nodes: TreeNode[]; objects: ContextObject[]; thoughts: Thought[]; deliverables: GeneratedDeliverable[];
  onClose: () => void; onDrop: () => void;
  onOpenNotes: () => void; onOpenThinking: () => void; onOpenWaiting: () => void; onOpenAssets: () => void;
}
const MODE: Record<CutMode, string> = { paragraph: 'هر بند یک مورد', line: 'هر خط یک مورد', shape: 'تیترها و جدول‌ها' };
const TAKEN_BACK = { merge: 'برگرداندن ادغام', kind: 'برگرداندن نوع قبلی', place: 'برگرداندن جای قبلی' } as const;
const newId = () => clientId('row');
const CAN = { hasSaveThought: true, hasSaveNote: true, hasUpdateDraft: true };
const count = (rows: ReviewRow[]): string => {
  const of = (f: (r: ReviewRow) => boolean) => rows.filter(f).length;
  const said: Array<[number, string]> = [[of((r) => r.kind === 'note'), 'یادداشت'], [of((r) => isThoughtKind(r.kind)), 'فکر'], [of((r) => r.kind === 'asset'), 'خروجی'],
    [of((r) => r.kind !== 'note' && r.kind !== 'asset' && !isThoughtKind(r.kind) && r.choice?.action !== 'update'), 'پیشنهاد برای مبنا'], [of((r) => r.choice?.action === 'update'), 'متن تازه برای موردی که هست']];
  return said.filter(([n]) => n).map(([n, w]) => `${formatNumber(n)} ${w}`).join('، ');
};
const placeKey = (c?: RowChoice) => (c?.nodeId === NEW_SECTION ? `+${c.parentId ?? ''}|${c.newLabel ?? ''}` : c?.nodeId ?? '');

export const SplitReviewDialog: React.FC<Props> = ({ wid, draft, nodes, objects, thoughts, deliverables, onClose, onDrop, onOpenNotes, onOpenThinking, onOpenWaiting, onOpenAssets, ...on }) => {
  const id = draft.id, review = draft.review, rows = useMemo(() => review?.rows ?? [], [review?.rows]);
  const change = (f: (d: AddDraft) => AddDraft) => changeDraft(wid, id, f);
  const [cutting, setCutting] = useState(false);
  const [trouble, setTrouble] = useState<{ why: string; mode: CutMode } | null>(null);
  /** a cut she asked for that would take the rows she has arranged */
  const [asked, setAsked] = useState<CutMode | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [news, setNews] = useState<{ stored: number; waiting: number } | null>(null);
  const [undo, setUndo] = useState<{ rows: ReviewRow[]; of: keyof typeof TAKEN_BACK } | null>(null);
  const [joining, setJoining] = useState<string | null>(null);
  const [differ, setDiffer] = useState<{ from: string; into: string; kind: ParsedKind; place: string } | null>(null);
  const busy = cutting || !!saving;

  // ---- cutting the text into rows: only on her ask, and never over rows she has arranged without saying so
  const cut = async (mode: CutMode) => {
    const now = draftOf(wid, id);
    if (!now) return;
    if (now.text.trim().length > LIMITS.importTextChars) { logUi('validation_error', { form: 'import_answer', field: 'text_limit' }); setTrouble({ why: importTextLimitMessage(), mode }); return; }
    setAsked(null); setUndo(null); setNews(null); setTrouble(null); setDiffer(null); setJoining(null);
    let bound: BoundRequest | undefined;
    // the server is asked only for what it knows: which request this answers, and what that request carried
    if (packOf(now)) {
      setCutting(true);
      try {
        const { blocks: _b, method: _m, ...r } = await dataApi.parseImport(wid, { text: now.text, packId: packOf(now) });
        const from = thoughtsOfMarker(now.text);
        bound = { ...r, ...(from.length ? { fromThoughts: from } : {}) };
      } catch (e) { setTrouble({ why: e instanceof DataApiError ? e.message : 'خوانده نشد. دوباره امتحان کن.', mode }); return; } finally { setCutting(false); }
    }
    change((d) => cutAgain(d, mode, newId, undefined, bound));
  };
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    if (!draft.review?.rows.length) void cut(firstCut(draft.text));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const recut = (mode: CutMode) => { if (review?.touched && rows.some(isOpen)) setAsked(mode); else void cut(mode); };

  // ---- what each row is offered: explicit marks first, then rules among what the request carried (core/answerMapping.ts)
  // the thoughts as they were when it opened: closing one with a row must not re-map the others under her hands
  const [thoughtsThen] = useState(thoughts);
  const live = rows.filter((r) => !r.done && !r.removed);
  const words = live.map((r) => `${r.id}:${r.kind}:${r.title}\u0000${r.markdown}`).join('|');
  const bound = review?.bound;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only their words decide it
  const maps = useMemo(() => mapAnswer(live, { objects, nodes, pack: bound?.packId ? bound.usedContext : null, thoughts: thoughtsThen, fromThoughts: bound?.fromThoughts ?? [] }), [words, objects, nodes, bound, thoughtsThen]);
  const choiceOf = (r: ReviewRow, m?: BlockMapping): RowChoice => {
    if (r.choice?.kind === r.kind) return r.choice;
    // the place she gave this row stays when its kind changes; else what the text says outright, else the place of this whole text
    const place = r.choice ? { nodeId: r.choice.nodeId, newLabel: r.choice.newLabel, parentId: r.choice.parentId }
      : r.kind === 'asset' ? { nodeId: bound?.packId ? '' : draft.nodeId }
        : m?.newSection ? { nodeId: NEW_SECTION, newLabel: m.newSection.label, parentId: m.newSection.parentId } : { nodeId: m?.nodeId || draft.nodeId };
    return { kind: r.kind, action: r.kind === 'asset' ? 'new' : m?.action ?? 'new', ...place, ...(m?.closesThought ? { closes: true } : {}), ...(r.choice?.dependsOn ? { asksBasis: true, dependsOn: r.choice.dependsOn } : {}) };
  };
  useEffect(() => {
    if (!live.some((r) => r.choice?.kind !== r.kind)) return;
    change((d) => (d.review ? { ...d, review: { ...d.review, rows: d.review.rows.map((r) => (r.done || r.removed || r.choice?.kind === r.kind || !maps.has(r.id) ? r : { ...r, choice: choiceOf(r, maps.get(r.id)) })) } } : d));
  }, [maps, live]); // eslint-disable-line react-hooks/exhaustive-deps

  const target = !review?.replaced && bound?.packReplaces ? deliverables.find((d) => d.id === bound.packReplaces && !d.archivedAt) : undefined;
  const all = live.filter(isOpen), sameKind = all.every((r) => r.kind === all[0].kind);
  const firstOutput = live.find((r) => r.kind === 'asset')?.id;
  const truths = useMemo(() => objects.filter((o) => o.status === 'Confirmed').sort((a, b) => labelOf(nodes, a.nodeId, '').localeCompare(labelOf(nodes, b.nodeId, ''), 'fa') || a.title.localeCompare(b.title, 'fa')), [objects, nodes]);
  const carried = useMemo(() => inForceOf(bound?.usedContext ?? [], objects), [bound, objects]);

  // ---- arranging
  const put = (f: (r: ReviewRow[]) => ReviewRow[]) => { setNews(null); setUndo(null); change((d) => arrange(d, f)); };
  /** the pieces of a row, each with a key of its own, in the kind and place the row had */
  const inPlaceOf = (rowId: string, parts: ReviewRow[]) => put((l) => l.flatMap((r) => (r.id !== rowId ? [r] : parts.map((p) => ({ ...p, id: newId(), kind: r.kind, kindGuessed: false, why: undefined, removed: undefined, titleEdited: undefined, ...(r.choice ? { choice: { kind: r.kind, action: 'new' as const, nodeId: r.choice.nodeId, newLabel: r.choice.newLabel, parentId: r.choice.parentId } } : {}) })))));
  const merge = (from: string, into: string, as?: { kind: ParsedKind; place: string }) => {
    const l = draftOf(wid, id)?.review?.rows ?? [], a = l.find((r) => r.id === from), b = l.find((r) => r.id === into);
    if (!a?.choice || !b?.choice) return;
    if (!as && (a.kind !== b.kind || placeKey(a.choice) !== placeKey(b.choice))) { setJoining(null); setDiffer({ from, into, kind: b.kind, place: into }); return; }
    const place = (as?.place === from ? a : b).choice!, same = a.choice.action === b.choice.action && a.choice.targetId === b.choice.targetId && a.choice.action !== 'update';
    const rests = [...new Set([...(a.choice.dependsOn ?? []), ...(b.choice.dependsOn ?? [])])];
    const day = a.choice.observedOn === b.choice.observedOn ? a.choice.observedOn : undefined; // two different days: hers to say again
    const kind = as?.kind ?? b.kind;
    put((x) => mergeRows(x, from, into, { kind, choice: { kind, action: same && a.choice!.action !== 'new' ? a.choice!.action : 'new', nodeId: place.nodeId, newLabel: place.newLabel, parentId: place.parentId, ...(day ? { observedOn: day } : {}), ...(rests.length ? { asksBasis: true, dependsOn: rests } : {}) } }));
    setUndo({ rows: l, of: 'merge' }); setDiffer(null); setJoining(null);
  };
  /** one kind or one place for every row still open; a row that is different is then changed alone. It can be taken back whole */
  const setAll = (of: 'kind' | 'place', f: (r: ReviewRow) => ReviewRow) => { const was = draftOf(wid, id)?.review?.rows ?? []; put((l) => l.map((r) => (isOpen(r) ? { ...f(r), why: undefined } : r))); setUndo({ rows: was, of }); };
  const store = useRowSave({ wid, draftId: id, nodes, objects, thoughts, target, on });
  const refs = useRef(new Map<string, HTMLElement>());
  const showFirstLeft = () => requestAnimationFrame(() => {
    const l = draftOf(wid, id)?.review?.rows ?? [], first = l.find((r) => !r.done && !r.removed && (r.why || r.unknownSince !== undefined)), el = first && refs.current.get(first.id);
    if (el) { reveal(el); el.focus({ preventScroll: true }); }
  });
  /** one after another; a row that was refused leaves the others to go on; a lost answer or no way to the server stops them */
  const send = async (ids: string[]) => {
    if (busy) return;
    setUndo(null); setNews(null); setDiffer(null); setJoining(null); setAsked(null);
    let stored = 0;
    try {
      for (const rowId of ids) {
        setSaving(rowId);
        // eslint-disable-next-line no-await-in-loop -- each row is an act of its own and shows its own result
        const now = await store(rowId, maps.get(rowId));
        if (now === 'stored') stored++;
        if (now === 'unknown' || now === 'halted') break;
      }
    } finally { setSaving(null); }
    // nothing waits but what she already has: that is settled too, so nothing of this text is left behind
    const after = () => leftRows(draftOf(wid, id) ?? draft);
    if (ids.length > 1 || after().length) { const l = after(); if (l.length && l.every((r) => isOpen(r) && (r.choice?.action === 'duplicate' || r.choice?.action === 'ignore'))) for (const r of l) await store(r.id, maps.get(r.id)); } // eslint-disable-line no-await-in-loop
    const left = after().length;
    setNews({ stored, waiting: left });
    if (left) showFirstLeft();
  };
  const acts: RowActs = {
    change: (rowId, patch) => put((l) => l.map((r) => (r.id === rowId ? { ...r, ...patch } : r))),
    cut: inPlaceOf,
    split: (r) => { const parts = splitBlock(r) ?? splitLines({ ...r, kind: 'thought' }); if (parts) inPlaceOf(r.id, parts); },
    mergeWith: (rowId) => { setDiffer(null); setJoining(rowId); },
    store: (rowId) => void send([rowId]),
    known: (rowId, stored) => change((d) => settleRow(d, rowId, stored ? { done: 'ثبت شده بود', outcome: 'skipped' } : { why: 'ثبت نشده بود؛ حالا می‌توانی دوباره بفرستی.' })),
  };

  const ready = live.filter((r) => r.unknownSince === undefined && (r.choice?.action !== 'update' || r.choice.pick || !!maps.get(r.id)?.targetId ? isBlockActionable(r, maps.get(r.id), r.choice?.pick ? { ...r.choice, targetId: r.choice.targetId ?? '?' } : r.choice, CAN) : true));
  const placeOf = (r: ReviewRow) => (r.kind === 'asset' ? r.choice?.nodeId ?? '' : r.choice?.nodeId || defaultNodeId(nodes));
  const placed = all.filter((r) => r.choice?.action === 'new' && !(target && r.id === firstOutput)), samePlace = placed.every((r) => r.choice!.nodeId !== NEW_SECTION && placeOf(r) === placeOf(placed[0]));
  const doneRows = rows.filter((r) => r.done), aside = rows.filter((r) => r.removed && !r.done);
  const skipped = live.filter((r) => r.choice?.action === 'duplicate' || r.choice?.action === 'ignore').length;
  const allDone = rows.length > 0 && live.length === 0 && doneRows.length > 0;
  const went = new Set(doneRows.map((r) => r.outcome));
  const moved = wordsMoved(draft) && !!draft.text.trim();
  const modes: CutMode[] = ['paragraph', 'line', ...(hasShape(draft.text) || review?.mode === 'shape' ? ['shape' as const] : [])];
  const back = () => showReview(wid, id, false);
  const rowOf = (rowId: string) => rows.find((r) => r.id === rowId);
  const placeName = (c?: RowChoice) => (c?.nodeId === NEW_SECTION ? `بخش تازه: «${c.newLabel}»` : c?.nodeId ? labelOf(nodes, c.nodeId, '') : labelOf(nodes, defaultNodeId(nodes), 'بخش پیش‌فرض'));
  const see = went.has('waiting') ? { label: 'مرور در «خانه»', go: onOpenWaiting } : went.has('thought') ? { label: 'دیدن فکرها', go: onOpenThinking } : went.has('note') ? { label: 'دیدن یادداشت‌ها', go: onOpenNotes } : went.has('output') ? { label: 'دیدن خروجی‌ها', go: onOpenAssets } : null;

  /** two rows that are not of one kind or place: she says which, neither wins by itself (§۱۸۶) */
  const mergeAsk = () => {
    const a = rowOf(differ!.from), b = rowOf(differ!.into);
    if (!a || !b) return null;
    const samePlace = placeKey(a.choice) === placeKey(b.choice);
    return (
      <div className="my-stack-sm flex flex-col gap-stack-sm rounded-control-sm border border-border-selected p-inset-md" role="group" aria-label="ادغام دو مورد" data-testid="merge-ask">
        <p className="body text-text-default">{a.kind !== b.kind && !samePlace ? 'نوع و جای این دو یکی نیست. مورد یکی‌شده چه باشد و کجا برود؟' : a.kind !== b.kind ? 'نوع این دو یکی نیست. مورد یکی‌شده چه باشد؟' : 'جای این دو یکی نیست. مورد یکی‌شده کجا برود؟'}</p>
        <div className="flex flex-wrap items-end gap-inline-sm">
          {a.kind !== b.kind && <span><Select label="چیست؟" size="sm" value={differ!.kind} onChange={(e) => setDiffer({ ...differ!, kind: e.target.value as ParsedKind })} options={KIND_OPTIONS.filter((o) => o.value === a.kind || o.value === b.kind).map(({ value }) => ({ value, label: kindName(value) }))} /></span>}
          {!samePlace && <span><Select label="کجا؟" size="sm" personal value={differ!.place} onChange={(e) => setDiffer({ ...differ!, place: e.target.value })} options={[b, a].map((r) => ({ value: r.id, label: placeName(r.choice) }))} /></span>}
          <Button size="sm" variant="secondary" iconStart="Combine" onClick={() => merge(differ!.from, differ!.into, differ!)}>ادغام</Button>
          <Button size="sm" variant="ghost" onClick={() => setDiffer(null)}>انصراف</Button>
        </div>
      </div>
    );
  };

  const list: React.ReactNode[] = [];
  let askedHere = false;
  let before: ReviewRow | undefined; // the open row right above, for the border between the two
  live.forEach((r) => {
    const m = maps.get(r.id);
    const between = before && isOpen(before) && isOpen(r) ? before : undefined;
    if (before) {
      const asks = !!between && !!differ && [r.id, between.id].includes(differ.from) && [r.id, between.id].includes(differ.into);
      if (asks) askedHere = true;
      list.push(
        <li key={`b-${r.id}`} data-testid="row-border">
          {!asks && <span className="flex items-center gap-inline-sm"><span aria-hidden className="flex-1 border-t border-border-subtle" />{between && <><Button size="sm" variant="ghost" iconStart="Combine" disabled={busy} aria-label={`ادغام با قبلی: «${clipWords(rowWords(r), 30)}»`} onClick={() => merge(r.id, between.id)}>ادغام با قبلی</Button><span aria-hidden className="flex-1 border-t border-border-subtle" /></>}</span>}
          {asks && mergeAsk()}
        </li>,
      );
    }
    before = r;
    if (joining && isOpen(r)) {
      list.push(
        <li key={r.id} className="flex items-center justify-between gap-inline-sm py-inset-sm" data-testid="answer-block">
          <span className="body min-w-space-0 text-text-default">{clipWords(rowWords(r), 90)}</span>
          {r.id === joining ? <Badge intent="neutral" icon={false}>همین مورد</Badge> : <Button size="sm" variant="secondary" iconStart="Combine" aria-label={`اینجا: ادغام با «${clipWords(rowWords(r), 40)}»`} onClick={() => merge(joining, r.id)}>اینجا</Button>}
        </li>,
      );
      return;
    }
    list.push(<ReviewRowItem key={r.id} row={r} mapping={m} choice={r.choice} nodes={nodes} objects={objects} thoughts={thoughtsThen} truths={truths} carried={carried} replaces={r.id === firstOutput ? target?.title : undefined}
      lands={bound?.packId ? outputLands(bound.usedContext.length) : 'خروجی مستقل؛ بعداً هم می‌توانی به موردی از مبنا وصلش کنی.'} busy={busy} saving={saving === r.id} alone={live.length === 1} canMergeFar={live.filter(isOpen).length > 2} acts={acts} onCreateSection={on.onCreateSection}
      innerRef={(el) => { if (el) refs.current.set(r.id, el); else refs.current.delete(r.id); }} />);
  });
  return (
    <Dialog open steady activityKey="import" size="xl" title="مرور چندموردی"
      onClose={busy ? undefined : onClose} dirty={live.length > 0 || !!draft.text.trim()} keeps onDiscard={onDrop}
      description={bound?.packId ? `پاسخ درخواست «${bound.packTitle ?? ''}»` : draft.file ? `متن فایل «${draft.file}»` : undefined}
      footer={(<>
        {allDone ? (<>
          {moved && <Button variant="ghost" onClick={back}>برگشت به بقیهٔ متن</Button>}
          {see && <Button variant="secondary" iconEnd="ChevronLeft" onClick={() => { onClose(); see.go(); }}>{see.label}</Button>}
          <Button variant="primary" onClick={onClose}>تمام</Button>
        </>) : (<>
          <Button variant="ghost" iconStart="ChevronRight" disabled={busy} onClick={back}>برگشت به متن</Button>
          {(ready.length > 0 || saving) && <Button variant="primary" loading={!!saving} disabled={busy} onClick={() => void send(ready.map((r) => r.id))}>ثبت {formatNumber(ready.length)} مورد</Button>}
          {/* only what she already has remains; nothing to store, and this text is settled */}
          {!ready.length && !busy && live.length > 0 && live.every(isOpen) && <Button variant="primary" onClick={() => void send([])}>تمام</Button>}
          {(ready.length > 0 || news) && <p className="mb-dialog__foot-row body-sm text-text-subtle" role="status" data-testid="review-count">{news && !saving && news.waiting > 0 ? `${news.stored ? `${formatNumber(news.stored)} مورد ثبت شد؛ ` : ''}${formatNumber(news.waiting)} مورد مانده.` : count(ready)}</p>}
        </>)}
      </>)}>
      <div className="flex flex-col gap-stack-md">
        {!allDone && rows.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-inline-sm">
            <SegmentedControl label="هر مورد کجا تمام شود؟" fullWidth="phone" value={asked ?? review!.mode} items={modes.map((m) => ({ id: m, label: MODE[m] }))} onChange={(m) => { if (!busy && m !== review!.mode) recut(m as CutMode); else setAsked(null); }} />
            {all.length > 1 && !joining ? (
              <span className="flex flex-wrap items-center gap-inline-sm" role="group" aria-label="برای همهٔ موردها" data-testid="for-all">
                <span className="body-sm text-text-subtle">همهٔ {formatNumber(all.length)} مورد</span>
                <span><Select label={<span className="sr-only">نوع همه</span>} size="sm" disabled={busy} value={sameKind ? all[0].kind : ''} options={[...(sameKind ? [] : [{ value: '', label: 'چند نوع', disabled: true }]), ...KIND_OPTIONS]}
                  onChange={(e) => setAll('kind', (r) => ({ ...r, kind: e.target.value as ParsedKind, kindGuessed: false }))} /></span>
                {placed.length > 0 && <NodePlaceChip prefix="در: " label="همه کجا بروند؟" nodes={nodes} value={samePlace ? placeOf(placed[0]) : ''} shown={samePlace ? undefined : 'چند جا'} onCreate={on.onCreateSection}
                  extra={placed.every((r) => r.kind === 'asset') ? [{ value: '', label: 'کل فضا' }] : []}
                  onChange={(v) => setAll('place', (r) => (r.choice?.action === 'new' ? { ...r, choice: { ...r.choice, nodeId: v, newLabel: undefined, parentId: undefined } } : r))} />}
              </span>
            ) : <span className="body-sm text-text-subtle">{formatNumber(live.length)} مورد</span>}
          </div>
        )}
        {asked && (
          <Alert intent="warning" action={<span className="flex flex-wrap gap-inline-xs"><Button size="sm" variant="secondary" onClick={() => void cut(asked)}>جدا کردن دوباره</Button><Button size="sm" variant="ghost" onClick={() => setAsked(null)}>همین بماند</Button></span>}>
            جدا کردن دوباره، موردهایی را که چیده‌ای با موردهای تازه از خود متن عوض می‌کند.
          </Alert>
        )}
        {trouble && <Alert intent="danger" action={<Button size="sm" variant="secondary" loading={cutting} onClick={() => void cut(trouble.mode)}>دوباره</Button>}>{trouble.why}</Alert>}
        {cutting && !rows.length && <p className="body text-text-subtle" role="status">جدا کردن متن…</p>}
        {moved && !allDone && !asked && rows.length > 0 && (
          <Alert intent="info" action={<Button size="sm" variant="secondary" disabled={busy} onClick={() => setAsked(review!.mode)}>جدا کردن دوباره</Button>}>متن را بعد از جدا کردن عوض کرده‌ای؛ این موردها از متن قبلی‌اند.</Alert>
        )}
        {bound?.warning && <Alert intent="warning">{bound.warning}</Alert>}
        {bound?.packUnknown && <Alert intent="info">درخواست این متن در این فضا پیدا نشد؛ پس معلوم نیست از کدام موردها ساخته شده.</Alert>}
        {joining && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-inline-sm rounded-control-sm border border-border-selected p-inset-md" data-testid="merge-pick">
            <p className="body-sm text-text-default">«{clipWords(rowWords(rowOf(joining)!), 40)}» با کدام مورد یکی شود؟</p>
            <Button size="sm" variant="ghost" onClick={() => setJoining(null)}>انصراف</Button>
          </div>
        )}
        {differ && !askedHere && mergeAsk()}
        {(undo || aside.length > 0) && (
          <div className="flex flex-wrap items-center gap-inline-sm">
            {undo && <Button size="sm" variant="ghost" iconStart="Undo2" onClick={() => { const was = undo.rows; setUndo(null); change((d) => arrange(d, () => was)); }}>{TAKEN_BACK[undo.of]}</Button>}
            {aside.length > 0 && <Button size="sm" variant="ghost" iconStart="Undo2" onClick={() => put((l) => l.map((r) => (r.removed ? { ...r, removed: undefined } : r)))}>برگرداندن {formatNumber(aside.length)} مورد کنارگذاشته</Button>}
          </div>
        )}
        {skipped > 0 && !allDone && <p className="body-sm text-text-subtle">{formatNumber(skipped)} مورد تکراری ثبت نمی‌شود.</p>}
        {list.length > 0 && <ol className="flex flex-col">{list}</ol>}
        {doneRows.length > 0 && (
          <section className="flex flex-col gap-stack-xs" aria-label="ثبت‌شده‌ها" data-testid="stored-rows">
            <h3 className="label text-text-default">ثبت‌شده‌ها</h3>
            <ul className="flex flex-col gap-stack-sm">{doneRows.map((r) => (
              <li key={r.id} className="flex items-start gap-inline-sm"><span className="mb-lead"><Icon name={r.outcome === 'skipped' ? 'Minus' : 'Check'} size="sm" /></span>
                <span className="flex min-w-space-0 flex-col"><span className="body text-text-default">{clipWords(rowWords(r), 90)}</span><span className="body-sm text-text-subtle">{r.done}</span></span></li>
            ))}</ul>
          </section>
        )}
      </div>
    </Dialog>
  );
};
