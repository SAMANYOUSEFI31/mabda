/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ThoughtKindPicker } from './ThoughtKindPicker';
import React, { useEffect, useState } from 'react';
import type { ContextObject, Thought, TreeNode } from '../../types';
import { DuplicateNotice, kindNote } from '../shared/CaptureNotes';
import { logUi } from '../../services/activity';
import { composeThought, guessThoughtKind } from '../../core/thoughts';
import type { ThinkingKind } from '../../core/thinkingMarkers';
import { Button, Checkbox, Dialog, formatNumber, useOwnClose } from '../../ui';
import { NodePickerField } from '../structure/NodePicker';
import { composeThoughtBatch, parseThoughtBatch } from '../../core/thoughtBatch';
import { THOUGHT_WORD, defaultSplit, hasSeveralLines, relabel, thoughtLabel } from '../../core/typedKind';
import type { SplitMode } from '../../core/typedKind';
import { SplitChoice } from '../shared/SplitChoice';
import { insertSoftBreak } from '../../core/batchLines';
import { NO_ROW_EDITS, ThoughtBatchRows, pickedRows } from './ThoughtBatchRows';
import type { ThoughtRowEdits } from './ThoughtBatchRows';
import { useContinuous } from '../shared/continuousAdd';
import type { NotePayload } from '../../core/thoughtBatch';
import { UnsentAdds, useAddCount } from '../shared/UnsentAdds';
import { sendAdd } from '../../services/unsentAdds';
import type { TellHere } from '../../core/notStored';
import { MentionTextarea } from '../shared/MentionTextarea';
import { AboutPicker } from './AboutPicker';
import { aboutToken } from '../../core/thoughtAbout';
import type { AboutTarget } from '../../core/thoughtAbout';

interface Props {
  wid: string;
  open: boolean;
  onClose: () => void;
  nodes: TreeNode[];
  objects: ContextObject[];
  /** the open thoughts: the same thought already written is said (the same check as «افزودن ← فکر») */
  thoughts?: Thought[];
  /** the node it is opened from (a node page): chosen for her; empty = no particular place */
  nodeId?: string;
  initialKind?: ThinkingKind;
  /** text to start with (search «افزودن به‌عنوان فکر») */
  initialText?: string;
  initialAbout?: AboutTarget[];
  onSave: (nodeId: string, content: string, quiet?: TellHere) => Promise<unknown>;
  /** several thoughts at once: one note per section */
  onSaveMany?: (notes: NotePayload[], count: number, quiet?: TellHere) => Promise<unknown>;
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
}

/**
 * «فکر تازه»: one box, four chips (ایده by default; a text that ends with «؟» becomes a سؤال by itself, and she can change it).
 * No bracket to learn: the marker is written FOR her. A Thought is never Knowledge; it reaches AI only when explicitly selected for a request.
 */
export const ThoughtDialog: React.FC<Props> = ({ wid, open, onClose, nodes, objects, thoughts = [], nodeId = '', initialKind, initialAbout, initialText, onSave, onSaveMany, onCreateSection }) => {
  const [text, setText] = useState('');
  const [kind, setKind] = useState<ThinkingKind | null>(null);
  const [touched, setTouched] = useState(false);
  const [node, setNode] = useState(nodeId);
  const [busy, setBusy] = useState(false);
  const [about, setAbout] = useState<AboutTarget[]>([]);
  const box = React.useRef<HTMLDivElement>(null);
  /** a new line INSIDE the same thought (Shift+Enter; the button is for a phone keyboard, which has no Shift+Enter) */
  const softBreak = () => {
    const ta = box.current?.querySelector('textarea');
    const at = ta ? ta.selectionStart : text.length;
    const r = insertSoftBreak(text, at, ta ? ta.selectionEnd : at);
    setText(r.value); clearDropped();
    requestAnimationFrame(() => { const t = box.current?.querySelector('textarea'); if (t) { t.focus(); t.setSelectionRange(r.caret, r.caret); } });
  };
  const tokens = about.map((t) => aboutToken(t.label)).join(' ');
  // batch preview: the default kind for lines no rule decided, and per-line changes (kept by the line's position in the text)
  const [defKind, setDefKind] = useState<ThinkingKind | null>(null);
  const [edits, setEdits] = useState<ThoughtRowEdits>(NO_ROW_EDITS);
  const clearDropped = () => setEdits((e) => (e.dropped.size ? { ...e, dropped: new Set() } : e));
  const [mode, setMode] = useState<SplitMode | null>(null);
  // «ثبت پشت‌سرهم»: the same preference as every other «افزودن» (continuousAdd.ts); the count of what was saved sits by it
  const [continuous, setContinuous] = useContinuous();
  const [saved, setSaved] = useState(0);
  const savedText = useAddCount({ wid, kind: 'thought' }, saved);
  const opening = React.useRef({}); // «N مورد ثبت شد» counts what this opening sent
  const savedInOpen = React.useRef(false);
  const hadText = React.useRef(false);
  hadText.current = Boolean(text.trim() && text !== (initialText ?? ''));
  useEffect(() => { if (open) { savedInOpen.current = false; opening.current = {}; } }, [open]);
  const handleClose = () => {
    if (!savedInOpen.current) logUi('capture_abandoned', { source: 'thought', hadText: hadText.current });
    onClose();
  };
  const fresh = () => { setMode(null); setText(''); setKind(initialKind ?? 'idea'); setTouched(!!initialKind); setDefKind('idea'); setEdits(NO_ROW_EDITS); };
  useEffect(() => { if (open) { setMode(null); setText(initialText ?? ''); setKind(initialKind ?? 'idea'); setTouched(!!initialKind); setNode(nodeId); setDefKind('idea'); setAbout(initialAbout ?? []); setEdits(NO_ROW_EDITS); setSaved(0); } }, [open, nodeId, initialKind, initialAbout, initialText]);
  // several lines are never split out of sight: a visible choice, preset from explicit signs only (typedKind.ts)
  const several = !!onSaveMany && hasSeveralLines(text);
  const splitMode: SplitMode = several ? (mode ?? defaultSplit(text)) : 'one';
  const parsed = splitMode !== 'one' ? parseThoughtBatch(text, defKind, splitMode) : [];
  const batch = parsed.length > 1;
  const rows = batch ? pickedRows(parsed, edits, node) : [];
  // «فرض: …» says the kind by typing; a kind she chose (or the box was opened with) still wins
  const typed = thoughtLabel(text);
  // a kind given on opening (initialKind) is chosen: this effect runs in the same commit as the opening one, before `touched` is true, and used to overwrite it with the guess from the still-empty text
  useEffect(() => { if (!touched) setKind(typed?.label.kind ?? (initialKind || guessThoughtKind(text))); }, [text, touched, initialKind]); // eslint-disable-line react-hooks/exhaustive-deps

  const ownClose = useOwnClose(onClose, open);
  const save = async () => {
    if (busy) return; // a second Ctrl/⌘+Enter while saving: the button is disabled then, the shortcut must be too
    const n = batch && onSaveMany ? rows.length : 1;
    const notes = batch && onSaveMany ? composeThoughtBatch(rows.map((r) => ({ ...r, text: `${r.text} ${tokens}`.trim() }))) : null;
    const own = typed ? typed.rest : text;
    const content = notes ? '' : composeThought(tokens ? `${own.trim()} ${tokens}` : own, kind);
    if (notes ? !notes.length : !content) return;
    const run = async (quiet?: TellHere) => (await (notes ? onSaveMany!(notes, n, quiet) : onSave(node, content, quiet))) !== false;
    // «ثبت پشت‌سرهم»: an empty box for the next one at once (§۱۷۱), in the same place and about the same things
    if (continuous) {
      const from = opening.current; savedInOpen.current = true;
      void sendAdd({ wid, kind: 'thought', nodeId: node, text }, run, () => { if (opening.current === from) setSaved((c) => c + n); });
      fresh(); box.current?.querySelector('textarea')?.focus();
      return;
    }
    const close = ownClose();
    setBusy(true);
    try { if (await run()) { savedInOpen.current = true; close(); } } finally { setBusy(false); }
  };
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  return (
    <Dialog
      open={open} onClose={handleClose} size="md" activityKey="capture" title="افزودن فکر"
      // × / Esc with words she wrote asks first, like every other «افزودن» (it closed and lost them)
      dirty={!!text.trim() && text !== (initialText ?? '')}
      footer={<><Button variant="ghost" data-cancel onClick={handleClose}>{saved > 0 ? 'تمام' : 'انصراف'}</Button><Button variant="primary" loading={busy} disabled={!text.trim() || (batch && rows.length === 0)} onClick={save} title={touch ? undefined : 'Ctrl/⌘+Enter'}>{batch ? `افزودن ${formatNumber(rows.length)} فکر` : 'افزودن فکر'}</Button>
        <div className="flex flex-wrap items-center gap-inline-sm md:order-first md:me-auto"><Checkbox label="ثبت پشت‌سرهم" checked={continuous} onChange={(e) => setContinuous(e.target.checked)} />
          <span className="body-sm text-text-subtle" role="status">{savedText}</span></div></>}
    >
      <div className="flex flex-col gap-stack-md" onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
        if (e.shiftKey && splitMode === 'line' && box.current?.contains(e.target as Node)) { e.preventDefault(); softBreak(); }
      }}>
        <div ref={box} className="flex flex-col gap-stack-xs">
        <MentionTextarea label="فکرت را بنویس" pasteShape="box" rows={batch ? 4 : 3} value={text} onValueChange={(v) => { setText(v); clearDropped(); }} objects={objects} placeholder="مثلاً: آیا این کار تا آخر ماه تمام می‌شود؟" hint={several && !touch && splitMode === 'line' ? 'Shift+Enter: خط در همین فکر' : undefined} />
        </div>
        <UnsentAdds wid={wid} kind="thought" onEdit={text.trim() ? undefined : setText} />
        {several && <SplitChoice value={splitMode} onChange={(m) => { setMode(m); clearDropped(); }} text={text} unit="thought" />}
        {!batch && <ThoughtKindPicker value={kind} onChange={(v) => { if (typed) { setText(relabel(text, v ? THOUGHT_WORD[v] : null)); setKind(v); return; } setKind(v); setTouched(true); }} />}
        {!batch && !touched && text.trim() && kindNote(text, kind, typed?.word) && <p className="body-sm text-text-subtle" data-testid="typed-kind-note">{kindNote(text, kind, typed?.word)}</p>}
        {batch && <ThoughtKindPicker label="نوع بقیه (اختیاری)" value={defKind} onChange={setDefKind} />}
        <NodePickerField label={batch ? 'کجا بروند؟' : 'کجا برود؟'} nodes={nodes} value={node} onChange={setNode} extra={[{ value: '', label: 'بدون بخش مشخص' }]} onCreate={onCreateSection} />
        <AboutPicker objects={objects} nodes={nodes} value={about} onChange={setAbout} />
        <DuplicateNotice text={typed ? typed.rest : text} thoughts={thoughts} objects={objects} enabled={open && !batch} />
        {batch && <ThoughtBatchRows lines={parsed} edits={edits} onEdits={setEdits} sharedNode={node} nodes={nodes} extra={[{ value: '', label: 'بدون بخش مشخص' }]} mode={splitMode} text={text} onText={(t) => { setText(t); clearDropped(); }} onCreateSection={onCreateSection} />}
      </div>
    </Dialog>
  );
};
