/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * «افزودن» from every page (docs/decisions §۱۸۵): one draft open at a time, and the box takes the shape that draft has: a note or a thought, an item
 * of «مبنا», an output, or the review of several. Every entry (the «+», `N`, Ctrl/⌘+J, a section, a menu, «ادامهٔ کار») comes here as one event,
 * so another kind, going back, closing and opening again are all changes of the same draft. Each shape is a chunk of its own.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { QUICK_CAPTURE_EVENT, defaultSectionFor } from '../../core/quickCapture';
import { ADD_EVENT, defaultAddKind, dialogOpen, requestAdd, resumes } from '../../core/addRequest';
import type { AddRequest } from '../../core/addRequest';
import type { DraftKind } from '../../core/addDraft';
import { Button, Dialog, IconButton, formatNumber, useToast } from '../../ui';
import { NodePickerField } from '../../components/structure/NodePicker';
import { useAiStatus } from '../../services/aiStatus';
import { labelsOf } from '../../core/labels';
import { nowMs } from '../../core/clock';
import { Deferred, lazyNamed } from '../lazy';
import type { ReadyScope } from '../shared';
import { letterKeysOn } from '../../core/shortcuts';
import { useUnsentReminder } from '../../components/shared/UnsentAdds';
import { draftOf, draftsOf, dropDraft, lastDraft, startDraft, useDraft } from '../../services/unsentDrafts';
import { closeAddBox, setAddBox, useAddBox } from '../../services/addBox';
import { track } from '../../services/usage';
import { useContinuous } from '../../components/shared/continuousAdd';

const QuickCaptureDialog = lazyNamed(() => import('../../components/thinking/QuickCaptureDialog'), 'QuickCaptureDialog', { warm: true });
const NewOutputDialog = lazyNamed(() => import('../../components/outputs/NewOutputDialog'), 'NewOutputDialog', { warm: true });
const SplitReviewDialog = lazyNamed(() => import('../../components/context/SplitReviewDialog'), 'SplitReviewDialog', { warm: true });

export type QuickCaptureProps = Pick<ReadyScope, 'createSection' | 'activeTab' | 'data' | 'hereNode' | 'sectionPlace' | 'handleSaveThought' | 'handleSaveNote' | 'handleDeriveFrom' | 'handleProposeFromImport' | 'handleDraftFromImport' | 'handleUploadFile' | 'persistDeliverable' | 'setFocusAsset' | 'deliverables' | 'nodes' | 'openContext' | 'openMemory' | 'openNotes' | 'openThinkingSpace' | 'isContextModalOpen' | 'selectedContextObject' | 'setActiveTab' | 'workspaceContexts'>;

export function QuickCapture(p: QuickCaptureProps) {
  const { createSection, activeTab, data, hereNode, sectionPlace, handleSaveThought, handleSaveNote, handleUploadFile, persistDeliverable, setFocusAsset, deliverables, nodes, openContext, openMemory, openNotes, openThinkingSpace, isContextModalOpen, selectedContextObject, setActiveTab, workspaceContexts } = p;
  const wid = data.workspace.id;
  const toast = useToast();
  const knownLabels = useMemo(() => labelsOf(data.objects, data.thoughts, deliverables), [data.objects, data.thoughts, deliverables]);
  const box = useAddBox();
  // a box belongs to the space it was opened in: in another space nothing of it is shown, and its draft waits there
  const mine = box?.wid === wid ? box : null;
  const draft = useDraft(wid, mine?.id);
  const shape = !mine || !draft ? null : draft.reviewing ? 'review' : draft.kind;
  useUnsentReminder(wid);
  // «ثبت پشت‌سرهم»: one preference for every kind of «افزودن» (src/components/shared/continuousAdd.ts)
  const [continuous, setContinuous] = useContinuous();
  // the section whose page she is on, or the one the list in front of her is narrowed to: what she adds shows where she stands
  const here = defaultSectionFor(hereNode, nodes);
  /** the list in front of her: a destination, or one of a section's lists */
  const page = sectionPlace?.view ?? activeTab;
  const [fileOpen, setFileOpen] = useState<{ nodeId: string } | null>(null);

  const open = (r: AddRequest) => {
    if (r.kind === 'file') { setFileOpen({ nodeId: r.nodeId || here || nodes[0]?.id || '' }); return; }
    const show = (id: string, resumed: boolean) => { const d = draftOf(wid, id); setAddBox({ wid, id, scoped: !!r.scoped || !!d?.basis, resumed }); };
    if (r.draft) { if (draftOf(wid, r.draft)) show(r.draft, false); return; }
    if (r.answer) {
      // the answer of this request she has begun with already, or a new one: never another request's words
      const was = draftsOf(wid).find((d) => d.answer && d.packId === r.packId && (d.text.trim() || d.review));
      show(was?.id ?? startDraft(wid, { kind: (r.kind as DraftKind) ?? 'output', text: '', nodeId: r.nodeId ?? hereNode ?? '', answer: true, ...(r.packId ? { packId: r.packId } : {}) }).id, !!was);
      return;
    }
    const on = resumes(r, page), was = on ? lastDraft(wid, on.kinds, on.nodeId) : undefined;
    if (was) { show(was.id, true); return; }
    const kind = (r.kind ?? defaultAddKind(page)) as DraftKind;
    // an output with no section is the whole space's (§۱۷۸); everything else opens where she stands
    show(startDraft(wid, { kind, ...(r.kind ? { kindPicked: true } : {}), text: r.text ?? '', nodeId: r.nodeId || (kind === 'output' ? hereNode ?? '' : here), ...(r.nodeId ? { nodePicked: true } : {}) }).id, false);
  };
  // the page left (signed out, another space): the box does not come back by itself; her words wait in their draft
  useEffect(() => () => setAddBox(null), []);
  // in the same moment as the page on the screen (layout effects): an effect that waits for an idle moment leaves the last page's answers
  // here, and «افزودن» pressed right after a move opened for the place she had left
  useLayoutEffect(() => {
    const onAdd = (e: Event) => { if (!dialogOpen()) open((e as CustomEvent<AddRequest>).detail); };
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyJ' && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        // another dialog is open (the page is inert): do not stack on top of it, but our own toggles closed
        if (shape === 'note' || shape === 'thought') closeAddBox(wid, mine!.id); else if (!dialogOpen()) open({});
        return;
      }
      if (e.defaultPrevented || e.code !== 'KeyN' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (dialogOpen() || !letterKeysOn()) return;
      e.preventDefault(); requestAdd({});
    };
    const onEvent = (e: Event) => { if (!dialogOpen()) open({ kind: 'thought', text: (e as CustomEvent<{ text?: string }>).detail?.text }); };
    window.addEventListener(ADD_EVENT, onAdd);
    window.addEventListener('keydown', onKey);
    window.addEventListener(QUICK_CAPTURE_EVENT, onEvent);
    return () => { window.removeEventListener(ADD_EVENT, onAdd); window.removeEventListener('keydown', onKey); window.removeEventListener(QUICK_CAPTURE_EVENT, onEvent); };
  });
  // «مبنا» has the form of its items, with everything an item can have: the draft opens in it
  const blankOpen = isContextModalOpen && !selectedContextObject;
  const wasTruth = useRef(false);
  useEffect(() => {
    if (shape === 'truth' && !wasTruth.current && !blankOpen) openContext(null, draft!.nodeId || undefined);
    wasTruth.current = shape === 'truth';
  }, [shape, mine?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const several = shape === 'review' || !!draft?.answer;
  useEffect(() => { if (several) track('dialog.import'); }, [several]);

  // the copy of a session's draft goes when its box closes: the draft itself stays in the session (§۱۸۰)
  const close = () => { if (!mine) return; closeAddBox(wid, mine.id); if (draftOf(wid, mine.id)?.basis) dropDraft(wid, mine.id); };
  const drop = () => { if (mine) dropDraft(wid, mine.id); };
  const toFile = () => { close(); openMemory('document'); };
  const seeOutput = (id: string) => { setActiveTab('assets'); setFocusAsset({ id, n: nowMs() }); };
  return (
    <>
      <Deferred when={shape === 'note' || shape === 'thought'}>
        {(shape === 'note' || shape === 'thought') && <QuickCaptureDialog key={mine!.id} wid={wid} draft={draft!} scoped={mine!.scoped} resumed={mine!.resumed} onClose={close} onDrop={drop}
          nodes={nodes} objects={workspaceContexts} thoughts={data.thoughts} deliverables={deliverables} onCreateSection={createSection}
          continuous={continuous} onContinuousChange={setContinuous} onSave={handleSaveThought} onSaveNote={handleSaveNote} onSaveInPieces={toFile} />}
      </Deferred>
      <Deferred when={shape === 'output'}>
        {shape === 'output' && <NewOutputDialog key={mine!.id} wid={wid} draft={draft!} scoped={mine!.scoped} resumed={mine!.resumed} nodes={nodes} deliverables={deliverables} knownLabels={knownLabels} onCreateSection={createSection}
          onClose={close} onDrop={drop} onSave={persistDeliverable} onSaveInPieces={toFile}
          onSaved={(d, replaced) => toast.show({ intent: 'success', message: replaced ? `خروجی «${d.title}» به‌روز شد.` : 'خروجی ثبت شد.', action: { label: 'دیدن', onClick: () => seeOutput(d.id) } })} />}
      </Deferred>
      <Deferred when={shape === 'review'}>
        {shape === 'review' && <SplitReviewDialog key={mine!.id} wid={wid} draft={draft!} nodes={nodes} objects={workspaceContexts} thoughts={data.thoughts} deliverables={deliverables} onClose={close} onDrop={drop}
          onSaveThought={handleSaveThought} onSaveNote={handleSaveNote} onDeriveThought={p.handleDeriveFrom} onSaveAsset={persistDeliverable} onPropose={p.handleProposeFromImport} onUpdateDraft={p.handleDraftFromImport} onCreateSection={createSection}
          onOpenNotes={() => openNotes()} onOpenThinking={() => openThinkingSpace()} onOpenWaiting={() => openThinkingSpace(undefined, ['waiting'])} onOpenAssets={() => setActiveTab('assets')} />}
      </Deferred>
      {fileOpen && <FileAdd nodeId={fileOpen.nodeId} nodes={nodes} onClose={() => setFileOpen(null)} onUpload={handleUploadFile} />}
    </>
  );
}

/** «فایل» side of «افزودن»: pick one or more files and where they belong; extracting knowledge from one stays in «فایل‌ها» */
function FileAdd({ nodeId, nodes, onClose, onUpload }: { nodeId: string; nodes: QuickCaptureProps['nodes']; onClose: () => void; onUpload: QuickCaptureProps['handleUploadFile'] }) {
  // several at once: the files of one section are often picked together (the system picker's own multi-select). They share the
  // place, the one thing this box asks; a file that belongs elsewhere is a second «افزودن» (the user and Gemini, 2026-12-01)
  const [files, setFiles] = useState<File[]>([]);
  const pick = useRef<HTMLInputElement>(null);
  const [node, setNode] = useState(nodeId);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const { managedEnabled } = useAiStatus(); // extracting from a file is the frozen managed AI: with it off, only «kept» is promised
  const add = async () => {
    if (!files.length) { setErr('اول یک فایل انتخاب کن.'); return; }
    setBusy(true);
    try {
      // one after another, so a failure says which file and keeps the rest of the list here to try again
      const left = [...files];
      while (left.length) {
        // eslint-disable-next-line no-await-in-loop -- each file is an act of its own: the ones already stored are not sent again
        const ok = await onUpload(left[0], node);
        if (!ok) { setFiles(left); return; }
        left.shift();
      }
      onClose();
    } finally { setBusy(false); }
  };
  const one = files.length === 1 ? files[0] : null;
  return (
    <Dialog open onClose={onClose} size="md" activityKey="file_add" title="افزودن فایل" description={managedEnabled ? 'کنار این بخش می‌ماند؛ برای بیرون کشیدن مورد: «فایل‌ها».' : 'کنار این بخش می‌ماند.'} dirty={files.length > 0}
      footer={<><Button variant="ghost" data-cancel onClick={onClose}>انصراف</Button><Button variant="primary" loading={busy} disabled={!files.length} onClick={add}>{files.length > 1 ? `افزودن ${formatNumber(files.length)} فایل` : 'افزودن فایل'}</Button></>}>
      <div className="flex flex-col gap-stack-md">
        {/* the browser's own picker says «No file chosen» in English: a Persian row instead, the real input stays for the keyboard */}
        <div className="flex flex-col gap-stack-xs">
          <span id="file-add-label" className="label text-text-default">کدام فایل؟</span>
          <div className="flex flex-wrap items-center gap-inline-md">
            <Button type="button" variant="secondary" iconStart="Upload" aria-describedby="file-add-name" onClick={() => pick.current?.click()}>{files.length ? 'فایل دیگر' : 'انتخاب فایل'}</Button>
            {files.length <= 1 && <span id="file-add-name" className={one ? 'body text-text-default min-w-space-0 break-all' : 'body text-text-subtle'}>{one ? one.name : 'فایلی انتخاب نشده'}</span>}
          </div>
          {files.length > 1 && (
            <ul id="file-add-name" className="flex flex-col gap-stack-xs" aria-label="فایل‌های انتخاب‌شده">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-inline-sm">
                  <span className="body min-w-space-0 break-all text-text-default">{f.name}</span>
                  <IconButton icon="X" label={`برداشتن «${f.name}»`} onClick={() => setFiles((l) => l.filter((_, j) => j !== i))} />
                </li>
              ))}
            </ul>
          )}
          {/* «فایل دیگر» adds to the list (a second pick from another folder), never replaces what she already chose */}
          <input ref={pick} type="file" multiple accept=".txt,.md,.pdf,.docx" className="sr-only" tabIndex={-1} aria-labelledby="file-add-label" onChange={(e) => { const picked = Array.from(e.target.files ?? []); setFiles((l) => [...l, ...picked.filter((p) => !l.some((x) => x.name === p.name && x.size === p.size))]); e.target.value = ''; setErr(''); }} />
          {err && <span className="body-sm text-text-danger" role="alert">{err}</span>}
        </div>
        <NodePickerField label={files.length > 1 ? 'کجا بروند؟' : 'کجا برود؟'} nodes={nodes} value={node} onChange={setNode} />
      </div>
    </Dialog>
  );
}
