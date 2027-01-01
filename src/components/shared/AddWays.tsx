/**
 * What stands under the words of «افزودن», the same for its four kinds (docs/decisions §۱۸۵): the other ways a text comes in («از فایل», «پاسخ یک
 * درخواست») and what else can be made of it («ذخیره به‌عنوان یادداشت», «جدا کردن به چند مورد»). An empty box shows the ways in; one sentence shows
 * nothing but the note; only a text of several lines, or a long one, is offered the cut. Pasting is writing: it chooses nothing.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { GeneratedDeliverable, TreeNode } from '../../types';
import { Alert, Button, IconButton, Menu, Select, useToast, formatNumber } from '../../ui';
import type { MenuItem } from '../../ui';
import { whenSaid } from '../../ui/format';
import { NodePlaceChip } from '../structure/NodePicker';
import { canBeSeveral, hasShape, leftRows, LONG_TEXT_CHARS, wordsMoved } from '../../core/addDraft';
import type { AddDraft } from '../../core/addDraft';
import { sessionSummaryPrompt } from '../../core/answerFormat';
import { PACK_MARKER_RE } from '../../core/contextPack';
import { requestAdd, setPendingDocText } from '../../core/addRequest';
import { clipWords } from '../../core/said';
import { dataApi } from '../../services/dataApi';
import { copyText } from '../../services/clipboard';
import { setWaitingAnswer, showReview, switchKind, useWaitingAnswer } from '../../services/addBox';
import { changeDraft } from '../../services/unsentDrafts';
import { useAiStatus } from '../../services/aiStatus';

export interface Packs { list: Array<{ id: string; title: string; createdAt?: string; replaces?: string }>; failed: boolean; load: () => void }
/** her requests, read only where an answer is being recorded. A list that was not read is not an empty one (§۱۳۴) */
export function usePacks(wid: string, on: boolean): Packs {
  const [list, setList] = useState<Packs['list']>([]);
  const [failed, setFailed] = useState(false);
  const load = () => { setFailed(false); dataApi.listPacks(wid).then(setList).catch(() => setFailed(true)); };
  useEffect(() => { if (on) load(); }, [wid, on]); // eslint-disable-line react-hooks/exhaustive-deps
  return { list, failed, load };
}
/** each request by its name and day; the hour only when that day has another of the same name, and the newest says so when even the minute is one */
export function packOptions(packs: Packs['list']): Array<{ value: string; label: string }> {
  const named = packs.map((p) => ({ value: p.id, at: p.createdAt ?? '', label: p.createdAt ? `${p.title}، ${whenSaid(packs.filter((x) => x.title === p.title && x.createdAt).map((x) => x.createdAt!))(p.createdAt)}` : p.title }));
  return named.map(({ value, at, label }) => {
    const twins = named.filter((x) => x.label === label);
    return { value, label: twins.length > 1 && twins.every((x) => x.at <= at) ? `${label} (تازه‌ترین)` : label };
  });
}
/** the request this text answers: the mark it carries names the exact one and wins, then the one she picked (the server reads it the same way) */
export const packOf = (d: Pick<AddDraft, 'text' | 'packId' | 'review'>): string => d.text.match(PACK_MARKER_RE)?.[1] ?? d.review?.bound?.packId ?? d.packId ?? '';
/** is this text recorded as an answer? */
export const isAnswer = (d: Pick<AddDraft, 'text' | 'packId' | 'answer' | 'review'>): boolean => !!d.answer || !!packOf(d);

/** the choice of the request, seen before anything is stored */
export const RequestField: React.FC<{ wid: string; draft: AddDraft; packs: Packs; deliverables: GeneratedDeliverable[] }> = ({ wid, draft, packs, deliverables }) => {
  const id = packOf(draft), marked = draft.text.match(PACK_MARKER_RE)?.[1];
  const known = packs.list.some((p) => p.id === id);
  const target = deliverables.find((d) => d.id === packs.list.find((p) => p.id === id)?.replaces && !d.archivedAt);
  const lost = !!marked && !known && packs.list.length > 0;
  const hint = marked && known ? 'از نشانه‌ای که در خود متن است.' : lost ? 'درخواستی که در متن آمده در این فضا نیست.' : undefined;
  return (
    <div className="flex flex-col gap-stack-xs" data-testid="request-field">
      {packs.failed
        ? <Alert intent="warning" action={<Button size="sm" variant="secondary" onClick={packs.load}>دوباره</Button>}>درخواست‌های قبلی‌ات خوانده نشد؛ فعلاً نمی‌شود یکی را انتخاب کرد.</Alert>
        : <Select label="پاسخ کدام درخواست است؟" value={known ? id : ''} disabled={!!marked && known} hint={hint}
          onChange={(e) => changeDraft(wid, draft.id, (d) => ({ ...d, answer: true, packId: e.target.value || undefined }))}
          options={[{ value: '', label: 'هیچ‌کدام' }, ...packOptions(packs.list)]} />}
      {known && <p className="body-sm text-text-subtle">{draft.kind === 'truth' ? 'نام درخواست کنار این مورد می‌ماند.' : draft.kind !== 'output' ? 'یادداشت و فکر به درخواستی وصل نمی‌مانند؛ خروجی و مبنا می‌مانند.' : target ? `جای متن خروجی «${clipWords(target.title, 40)}» می‌نشیند؛ متن قبلی می‌ماند.` : 'خروجی به همین درخواست وصل می‌شود.'}</p>}
    </div>
  );
};

/** where it goes, beside the button that stores it: on a phone with its keyboard up it is still in sight (§۱۸۹) */
export const AddPlace: React.FC<{ nodes: TreeNode[]; value: string; onChange: (id: string) => void; onCreate?: (label: string, parentId?: string) => Promise<string | null>; marks?: Record<string, string>; none?: string }> = ({ nodes, value, onChange, onCreate, marks, none }) => (
  <NodePlaceChip prefix="در: " nodes={nodes} value={value} onChange={onChange} onCreate={onCreate} marks={marks} extra={none ? [{ value: '', label: none }] : undefined} />
);

/** the place where it has to be said (what is confirmed is never «بی‌بخش», §۱۹۰): a press without one says so here, and `askPlace` takes her to it */
export const AskedPlace: React.FC<React.ComponentProps<typeof AddPlace> & { id: string; missing: boolean }> = ({ id, missing, ...place }) => (
  <span id={id} className="flex flex-wrap items-center gap-inline-xs">
    <AddPlace {...place} />
    {missing && <span role="alert" className="body-sm text-text-danger">{place.nodes.length ? 'بخشش را انتخاب کن.' : 'اول یک بخش برایش بساز.'}</span>}
  </span>
);
export const askPlace = (id: string) => document.getElementById(id)?.querySelector('button')?.focus();

/** she goes on with words kept from before: said, with the way to a new one that leaves these where they are */
export const Resumed: React.FC<{ on: boolean; onLeave: () => void }> = ({ on, onLeave }) => (on ? (
  <p className="body-sm flex flex-wrap items-center gap-inline-xs text-text-subtle" data-testid="resumed">
    <span>ادامهٔ نوشتهٔ قبلی</span>
    <Button type="button" size="sm" variant="ghost" onClick={() => { onLeave(); setTimeout(() => requestAdd({ fresh: true }), 0); }}>نوشتهٔ تازه</Button>
  </p>
) : null);

export interface Ways { /** the row right under the words */ row: React.ReactNode; /** what one of them brought: the request, a file that was not read, what the text holds */ below: React.ReactNode; answer: boolean; packs: Packs }
export function useAddWays({ wid, draft, text, onText, nodes, deliverables, onLeave, onKeepNote, onSaveInPieces, busy = false }: {
  wid: string; draft: AddDraft; text: string; onText: (change: (now: string) => string) => void; nodes: TreeNode[]; deliverables: GeneratedDeliverable[];
  /** this box goes away: the draft takes another shape */
  onLeave?: () => void;
  onKeepNote?: () => void;
  onSaveInPieces?: () => void;
  busy?: boolean;
}): Ways {
  const toast = useToast();
  const { managedEnabled } = useAiStatus();
  const pick = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [trouble, setTrouble] = useState<{ message: string; suggestAi: boolean } | null>(null);
  const [added, setAdded] = useState('');
  const answer = isAnswer(draft);
  const packs = usePacks(wid, answer);
  const words = !!text.trim();
  const waits = useWaitingAnswer()?.wid === wid;
  useEffect(() => { if (!words) { setAdded(''); if (draft.file) changeDraft(wid, draft.id, { file: undefined }); } }, [words, wid, draft.id, draft.file]);

  const read = async (f: File) => {
    setTrouble(null); setReading(true);
    try {
      const { readLocalFile } = await import('../../services/localFileReader');
      const extracted = await readLocalFile(f, wid);
      let empty = true;
      // under the words that are there by now, never over them. The file is named as where the text is from only when all of it is
      onText((now) => { empty = !now.trim(); return empty ? extracted : `${now.trimEnd()}\n\n${extracted}`; });
      if (!words && empty) changeDraft(wid, draft.id, { file: f.name });
      setAdded(words ? `متن «${f.name}» زیر نوشته‌ات آمد.` : '');
    } catch (e) {
      setTrouble({ message: e instanceof Error && e.message ? e.message : 'فایل خوانده نشد.', suggestAi: !!(e as { suggestAi?: boolean } | null)?.suggestAi });
    } finally { setReading(false); }
  };
  const copySummary = async (source: 'chat' | 'file') => {
    const ok = await copyText(sessionSummaryPrompt(nodes, source));
    toast.show(ok ? { intent: 'success', message: source === 'file' ? 'دستور کپی شد؛ با فایل به ابزارت بده و جواب را همین‌جا بچسبان.' : 'دستور کپی شد؛ آخر گفتگو بفرستش و جواب را همین‌جا بچسبان.' } : { intent: 'danger', message: 'کپی نشد؛ مرورگر اجازه نداد. دوباره امتحان کن.' });
  };
  const asAnswer = () => {
    changeDraft(wid, draft.id, { answer: true });
    if (waits) setWaitingAnswer(null); // this is the answer it waited for, or she says which one here
    // the answer to a request is the output she asked for (§۹۸), unless she has said what it is
    if (!draft.kindPicked && draft.kind !== 'output') { switchKind(wid, draft.id, 'output', false); onLeave?.(); }
  };
  const review = () => { showReview(wid, draft.id, true); onLeave?.(); };

  const rows = leftRows(draft).length, moved = wordsMoved(draft);
  const several = rows > 0 || canBeSeveral(text);
  const shaped = useMemo(() => several && hasShape(text), [several, text]);
  const fileWay = { label: 'از فایل', icon: 'Upload' as const, onSelect: () => pick.current?.click() };
  const answerWay = { label: 'پاسخ یک درخواست', icon: 'FolderInput' as const, onSelect: asAnswer };
  const more: MenuItem[] = [
    ...(words ? [fileWay, ...(answer || waits ? [] : [answerWay])] : []),
    ...(managedEnabled ? [{ label: 'نگه داشتن خود یک فایل', icon: 'Upload' as const, onSelect: () => { onLeave?.(); setTimeout(() => requestAdd({ kind: 'file', nodeId: draft.nodeId || undefined, scoped: true }), 0); } }] : []),
    ...(onSaveInPieces && text.trim().length >= LONG_TEXT_CHARS ? [{ label: 'نگه داشتن در چند یادداشت', icon: 'StickyNote' as const, onSelect: () => { setPendingDocText(text, draft.file ?? ''); onSaveInPieces(); } }] : []),
    { label: 'کپی دستور جمع‌بندی یک گفتگو', icon: 'Copy' as const, onSelect: () => void copySummary('chat') },
  ];
  const row = (
    <span className="flex flex-wrap items-center gap-inline-xs" data-testid="add-ways">
      <input ref={pick} type="file" accept=".txt,.md,.docx,.doc,.pdf,image/*" className="sr-only" tabIndex={-1} aria-label="انتخاب فایل" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f); }} />
      {words && onKeepNote && <Button type="button" size="sm" variant="ghost" iconStart="StickyNote" disabled={busy} onClick={onKeepNote}>ذخیره به‌عنوان یادداشت</Button>}
      {!words && <Button type="button" size="sm" variant="ghost" iconStart="Upload" loading={reading} onClick={fileWay.onSelect}>از فایل</Button>}
      {(!words || waits) && !answer && <Button type="button" size="sm" variant="ghost" iconStart="FolderInput" onClick={asAnswer}>پاسخ یک درخواست</Button>}
      {/* «⋯» never falls alone to a line of its own */}
      <span className="inline-flex items-center gap-inline-xs">
        {(words || rows > 0) && several && <Button type="button" size="sm" variant={shaped || rows ? 'secondary' : 'ghost'} iconStart="Split" disabled={busy} onClick={review}>{rows ? 'برگشت به مرور' : 'جدا کردن به چند مورد'}</Button>}
        <Menu label="راه‌های دیگر" align="end" trigger={<IconButton icon="Ellipsis" label="راه‌های دیگر" size="sm" disabled={reading} />} items={more} />
      </span>
    </span>
  );
  const below = (trouble || added || draft.file || answer || rows > 0) ? (
    <div className="flex flex-col gap-stack-sm">
      {trouble && (
        <Alert intent="warning" action={trouble.suggestAi ? <Button type="button" size="sm" variant="secondary" iconStart="Copy" onClick={() => void copySummary('file')}>کپی دستور</Button> : undefined}>
          {trouble.suggestAi ? `${trouble.message} فایل را با این دستور به ابزار هوش مصنوعی خودت بده و جوابش را این‌جا بچسبان.` : trouble.message}
        </Alert>
      )}
      {(added || (draft.file && words)) && <p className="body-sm text-text-subtle" role="status">{added || `متن فایل «${draft.file}»`}</p>}
      {rows > 0 && <p className="body-sm text-text-subtle">{formatNumber(rows)} مورد در مرور مانده.{moved && ' متن را بعد از جدا کردن عوض کرده‌ای؛ مرور همان است که چیدی.'}</p>}
      {answer && <RequestField wid={wid} draft={draft} packs={packs} deliverables={deliverables} />}
    </div>
  ) : null;
  return { row, below, answer, packs };
}
