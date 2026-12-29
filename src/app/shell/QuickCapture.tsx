/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * «ثبت سریع» from every page: a shortcut (Ctrl/⌘+J), an always-reachable button on phones, and an event
 * (`requestQuickCapture()` in src/core/quickCapture.ts) for anything else that wants to open it (e.g. the command palette).
 * The dialog is a separate chunk, loaded the first time it opens. Saving goes through the existing thought path (useNotes).
 */

import { partsInView } from '../../core/thinkingParts';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { QUICK_CAPTURE_EVENT, defaultSectionFor } from '../../core/quickCapture';
import { ADD_EVENT, defaultAddKind, dialogOpen, opensAsNote, importableFile, markAddSwitchable, requestAdd, setPendingAddText, setPendingImportFile } from '../../core/addRequest';
import type { AddRequest } from '../../core/addRequest';
import { AddKindSwitch, switchAdd } from '../../components/shared/AddKindSwitch';
import { Button, Dialog, IconButton, formatNumber } from '../../ui';
import { NodePickerField } from '../../components/structure/NodePicker';
import { useAiStatus } from '../../services/aiStatus';
import { registerPaletteCommand } from '../../core/globalSearch';
import { Deferred, lazyNamed } from '../lazy';
import type { ReadyScope } from '../shared';
import { letterKeysOn } from '../../core/shortcuts';
import { useUnsentReminder } from '../../components/shared/UnsentAdds';
import { useContinuous } from '../../components/shared/continuousAdd';

const QuickCaptureDialog = lazyNamed(() => import('../../components/thinking/QuickCaptureDialog'), 'QuickCaptureDialog', { warm: true });

// one unsent draft PER SPACE: a thought begun in one space must never show up (or be saved) in another
// («quickNote»: the tick under those words, so a refresh does not turn minutes into an open thought. «noteDraft»: the separate note box
// of a page open since before §۱۴۴; its words are taken into this box, ticked, never left behind)
type DraftOf = 'quickDraft' | 'quickNote' | 'noteDraft';
const draftKey = (of: DraftOf, wid: string) => `mabda.${of}.${wid}`;
const readDraft = (of: DraftOf, wid: string): string => { try { return sessionStorage.getItem(draftKey(of, wid)) ?? ''; } catch { return ''; } };
const writeDraft = (of: DraftOf, wid: string, text: string) => { try { if (text) sessionStorage.setItem(draftKey(of, wid), text); else sessionStorage.removeItem(draftKey(of, wid)); } catch { /* optional */ } };

/** the unsent text survives a refresh (sessionStorage: it goes with the tab, so it never lingers on a shared device), and belongs
 *  to the space it was typed in: switching spaces shows that space's own draft (or none) */
function useDraft(of: DraftOf, wid: string): [string, (next: string | ((t: string) => string)) => void] {
  const [draft, setDraft] = useState(() => ({ wid, text: readDraft(of, wid) }));
  useEffect(() => { writeDraft(of, draft.wid, draft.text); }, [of, draft]);
  // another space: its own draft
  useEffect(() => { setDraft((d) => (d.wid === wid ? d : { wid, text: readDraft(of, wid) })); }, [of, wid]);
  const setText = (next: string | ((t: string) => string)) => setDraft((d) => {
    const cur = d.wid === wid ? d.text : readDraft(of, wid);
    return { wid, text: typeof next === 'function' ? next(cur) : next };
  });
  return [draft.wid === wid ? draft.text : readDraft(of, wid), setText];
}

export type QuickCaptureProps = Pick<ReadyScope, 'createSection' | 'activeTab' | 'data' | 'focusNodeId' | 'handleSaveThought' | 'handleSaveThoughts' | 'handleSaveNote' | 'handleUploadFile' | 'nodes' | 'openContext' | 'setActiveTab' | 'setIsImportOpen' | 'workspaceContexts' | 'thinkingView' | 'thinkingBeside' | 'spaceNode'>;


export function QuickCapture({ createSection, activeTab, data, focusNodeId, handleSaveThought, handleSaveThoughts, handleSaveNote, handleUploadFile, nodes, openContext, setActiveTab, setIsImportOpen, workspaceContexts, thinkingView, thinkingBeside, spaceNode }: QuickCaptureProps) {
  const [open, setOpen] = useState(false);
  const wid = data.workspace.id;
  const [text, setText] = useDraft('quickDraft', wid);
  const [noteMark, setNoteMark] = useDraft('quickNote', wid);
  const note = noteMark === '1';
  const setNote = (on: boolean) => setNoteMark(on ? '1' : '');
  const [node, setNode] = useState('');
  useUnsentReminder(wid);
  // another space: its own place too. A dialog opened while the space was still loading stays open (closing what she just opened
  // would lose her place); it takes the new space's draft and place
  // … and only then: a refreshed tree or a section opened behind the dialog does not move the place she picked in it
  useEffect(() => { setNode(defaultSectionFor(focusNodeId, nodes)); }, [wid]); // eslint-disable-line react-hooks/exhaustive-deps
  // «ثبت پشت‌سرهم»: one preference for every kind of «افزودن» (src/components/shared/continuousAdd.ts)
  const [continuous, setContinuous] = useContinuous();
  /** opened from a scoped «+ فکر» (the thinking page): locked to «فکر», no switch */
  const [scoped, setScoped] = useState(false);
  // the section «فکر» is narrowed to is where she is, as the chosen section of «مبنا» is: what she adds shows in the list in front of her
  const inThinking = activeTab === 'thinking';
  const inSight = partsInView(thinkingView, thinkingBeside);
  const here = (inThinking && spaceNode) || defaultSectionFor(focusNodeId, nodes);
  /** the tick she had set when she left for another kind: it comes back with the words */
  const left = useRef<boolean | null>(null);

  /** opening picks the place from where she is NOW; an unsent draft is kept (Esc never loses it) */
  const show = (prefill?: string, isScoped = false, asked?: 'note' | 'thought', switched = false) => {
    setNode(here);
    setScoped(isScoped);
    const old = text.trim() ? '' : readDraft('noteDraft', wid);
    if (old.trim()) { setText(old); writeDraft('noteDraft', wid, ''); }
    const back = switched ? left.current : null; // said by the request, not read from the mark on <html>: that one is for the motion, and its own timer takes it away
    left.current = null;
    setNote(opensAsNote({ asked, draft: back ?? (old.trim() ? true : text.trim() ? note : undefined), notesInView: inThinking && inSight.notes && !inSight.thoughts }));
    if (prefill?.trim()) setText((t) => (t.trim() ? `${t}\n${prefill}` : prefill));
    setOpen(true);
  };
  // «افزودن» (patterns.md §۳): one event for every entry; `N` opens it with the kind that fits this page
  const [fileOpen, setFileOpen] = useState<{ nodeId: string; scoped: boolean } | null>(null);
  const tab = useRef(activeTab); tab.current = activeTab;
  // in the same moment as the page on the screen (layout effects): an effect that waits for an idle moment leaves the last page's answers
  // here, and «افزودن» pressed right after a move opened for the place she had left
  useLayoutEffect(() => {
    const onAdd = (e: Event) => {
      if (dialogOpen()) return;
      const r = (e as CustomEvent<AddRequest>).detail;
      if (r.kind === 'thought' || r.kind === 'note') { show(r.text, !!r.scoped, r.kind === 'note' ? 'note' : r.named ? 'thought' : undefined, !!r.switched); if (r.nodeId) setNode(r.nodeId); }
      else if (r.kind === 'truth') { setPendingAddText(r.text ?? ''); markAddSwitchable(!r.scoped); openContext(null, r.nodeId || undefined); }
      else if (r.kind === 'answer') { setPendingAddText(r.text ?? ''); markAddSwitchable(!r.scoped); setIsImportOpen(true); }
      else setFileOpen({ nodeId: r.nodeId || here || nodes[0]?.id || '', scoped: !!r.scoped });
    };
    const onN = (e: KeyboardEvent) => {
      if (e.code !== 'KeyN' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (dialogOpen() || !letterKeysOn()) return;
      e.preventDefault(); requestAdd({ kind: defaultAddKind(tab.current) });
    };
    window.addEventListener(ADD_EVENT, onAdd);
    window.addEventListener('keydown', onN);
    return () => { window.removeEventListener(ADD_EVENT, onAdd); window.removeEventListener('keydown', onN); };
  });
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.code !== 'KeyJ') return;
      e.preventDefault();
      // another dialog is open (the page is inert): do not stack on top of it, but our own toggles closed
      if (!open && dialogOpen()) return;
      if (open) setOpen(false); else show();
    };
    const onEvent = (e: Event) => { if (!dialogOpen()) show((e as CustomEvent<{ text?: string }>).detail?.text); };
    window.addEventListener('keydown', onKey);
    window.addEventListener(QUICK_CAPTURE_EVENT, onEvent);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener(QUICK_CAPTURE_EVENT, onEvent); };
  });

  return (
    <>
      <Deferred when={open}>
        <QuickCaptureDialog
          wid={wid} open={open} onClose={() => setOpen(false)} nodes={nodes} objects={workspaceContexts} thoughts={data.thoughts}
          text={text} onTextChange={setText} node={node} onNodeChange={setNode}
          continuous={continuous} onContinuousChange={setContinuous}
          note={note} onNoteChange={setNote} onSaveNote={handleSaveNote}
          onSave={handleSaveThought} onSaveMany={handleSaveThoughts} onCreateSection={createSection}
          onWriteAsTruth={scoped ? undefined : (t) => switchAdd('thought', 'truth', t, node, () => { setOpen(false); setText(''); })}
          onUseAnswer={scoped ? undefined : (t) => switchAdd('thought', 'answer', t, node, () => { setOpen(false); setText(''); })}
          switcher={scoped ? undefined : <AddKindSwitch value="thought" text={text} nodeId={node} onLeave={() => { left.current = note; setOpen(false); setText(''); /* the words travel with the switch (carryAddText), also across «فایل» */ }} />}
        />
      </Deferred>
      {fileOpen && <FileAdd nodeId={fileOpen.nodeId} scoped={fileOpen.scoped} nodes={nodes} onClose={() => setFileOpen(null)} onUpload={handleUploadFile} onImportInstead={(f) => { setFileOpen(null); setPendingImportFile(f); setIsImportOpen(true); }} />}
    </>
  );
}

/** «فایل» side of «افزودن»: pick one or more files and where they belong; extracting knowledge from one stays in «فایل‌ها» */
function FileAdd({ nodeId, scoped, nodes, onClose, onUpload, onImportInstead }: { nodeId: string; scoped: boolean; nodes: QuickCaptureProps['nodes']; onClose: () => void; onUpload: QuickCaptureProps['handleUploadFile']; onImportInstead: (f: File) => void }) {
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
    <Dialog open onClose={onClose} size="md" activityKey="file_add" title={scoped ? 'افزودن فایل' : 'افزودن'} description={scoped ? (managedEnabled ? 'کنار این بخش می‌ماند؛ برای بیرون کشیدن مورد: «فایل‌ها».' : 'کنار این بخش می‌ماند.') : undefined} dirty={files.length > 0} steady={!scoped}
      footer={<><Button variant="ghost" data-cancel onClick={onClose}>انصراف</Button><Button variant="primary" loading={busy} disabled={!files.length} onClick={add}>{files.length > 1 ? `افزودن ${formatNumber(files.length)} فایل` : 'افزودن فایل'}</Button></>}>
      <div className="flex flex-col gap-stack-md">
        {!scoped && <AddKindSwitch value="file" nodeId={node} onLeave={onClose} />}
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
        {/* the other door for the same file (decisions §۶): keeping it as a source here, or breaking its text into notes there.
            Said only for ONE readable file, so the plain «keep these files» path stays one step */}
        {one && importableFile(one.name) && (
          <div className="flex flex-wrap items-center gap-inline-xs">
            <span className="body-sm text-text-subtle">متنش جدا شود و به فکر یا پیشنهاد برود؟</span>
            <Button size="sm" variant="ghost" iconStart="FolderInput" onClick={() => onImportInstead(one)}>وارد کردن متن</Button>
          </div>
        )}
        <NodePickerField label={files.length > 1 ? 'کجا بروند؟' : 'کجا برود؟'} nodes={nodes} value={node} onChange={setNode} />
      </div>
    </Dialog>
  );
}
