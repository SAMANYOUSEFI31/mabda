/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import type { ContextObject, Thought, TreeNode } from '../../types';
import { DuplicateNotice, kindNote } from '../shared/CaptureNotes';
import { composeThought, guessThoughtKind, THINKING_FA, THOUGHT_KINDS } from '../../core/thoughts';
import type { ThinkingKind } from '../../core/thinkingMarkers';
import { Button, Dialog, IconButton, SegmentedControl, formatNumber } from '../../ui';
import { NodePickerField } from '../structure/NodePicker';
import { composeThoughtBatch, parseThoughtBatch } from '../../core/thoughtBatch';
import { THOUGHT_WORD, defaultSplit, hasSeveralLines, relabel, thoughtLabel } from '../../core/typedKind';
import type { SplitMode } from '../../core/typedKind';
import { SplitChoice } from '../shared/SplitChoice';
import { insertSoftBreak, joinToPrevious, splitFromPrevious } from '../../core/batchLines';
import type { NotePayload } from '../../core/thoughtBatch';
import { MentionTextarea } from '../shared/MentionTextarea';
import { AboutPicker } from './AboutPicker';
import { aboutToken } from '../../core/thoughtAbout';
import type { AboutTarget } from '../../core/thoughtAbout';

interface Props {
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
  onSave: (nodeId: string, content: string) => Promise<unknown>;
  /** several thoughts at once: one note per section */
  onSaveMany?: (notes: NotePayload[], count: number) => Promise<unknown>;
}

/**
 * «فکر تازه»: one box, four chips (ایده by default; a text that ends with «؟» becomes a سؤال by itself, and she can change it).
 * No bracket to learn: the marker is written FOR her. A Thought is never Knowledge; it reaches AI only when explicitly selected for a request.
 */
export const ThoughtDialog: React.FC<Props> = ({ open, onClose, nodes, objects, thoughts = [], nodeId = '', initialKind, initialAbout, initialText, onSave, onSaveMany }) => {
  const [text, setText] = useState('');
  const [kind, setKind] = useState<ThinkingKind>('idea');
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
    setText(r.value); setDropped(new Set());
    requestAnimationFrame(() => { const t = box.current?.querySelector('textarea'); if (t) { t.focus(); t.setSelectionRange(r.caret, r.caret); } });
  };
  const tokens = about.map((t) => aboutToken(t.label)).join(' ');
  // batch preview: the default kind for lines no rule decided, and per-line changes (kept by the line's position in the text)
  const [defKind, setDefKind] = useState<ThinkingKind>('idea');
  const [lineKind, setLineKind] = useState<Record<number, ThinkingKind>>({});
  const [lineNode, setLineNode] = useState<Record<number, string>>({});
  const [dropped, setDropped] = useState<Set<number>>(new Set());
  const [mode, setMode] = useState<SplitMode | null>(null);
  useEffect(() => { if (open) { setMode(null); setText(initialText ?? ''); setKind(initialKind ?? 'idea'); setTouched(!!initialKind); setNode(nodeId); setDefKind('idea'); setAbout(initialAbout ?? []); setLineKind({}); setLineNode({}); setDropped(new Set()); } }, [open, nodeId, initialKind, initialAbout, initialText]);
  // several lines are never split out of sight: a visible choice, preset from explicit signs only (typedKind.ts)
  const several = !!onSaveMany && hasSeveralLines(text);
  const splitMode: SplitMode = several ? (mode ?? defaultSplit(text)) : 'one';
  const parsed = splitMode !== 'one' ? parseThoughtBatch(text, defKind, splitMode) : [];
  const batch = parsed.length > 1;
  const lines = batch ? parsed.filter((l) => !dropped.has(l.id)) : [];
  // «فرض: …» says the kind by typing; a kind she chose (or the box was opened with) still wins
  const typed = thoughtLabel(text);
  // a kind given on opening (initialKind) is chosen: this effect runs in the same commit as the opening one, before `touched` is true, and used to overwrite it with the guess from the still-empty text
  useEffect(() => { if (!touched) setKind(typed?.label.kind ?? (initialKind || guessThoughtKind(text))); }, [text, touched, initialKind]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (batch && onSaveMany) {
      const notes = composeThoughtBatch(lines.map((l) => ({ text: `${l.text} ${tokens}`.trim(), kind: lineKind[l.id] ?? l.kind, nodeId: lineNode[l.id] ?? node })));
      if (!notes.length) return;
      setBusy(true);
      try { await onSaveMany(notes, lines.length); onClose(); } finally { setBusy(false); }
      return;
    }
    const own = typed ? typed.rest : text;
    const content = composeThought(tokens ? `${own.trim()} ${tokens}` : own, kind);
    if (!content) return;
    setBusy(true);
    try { await onSave(node, content); onClose(); } finally { setBusy(false); }
  };
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  return (
    <Dialog
      open={open} onClose={onClose} size="md" title="افزودن فکر" description="هرچه هنوز از آن مطمئن نیستی: ایده، سؤال، فرض یا تصمیمی که هنوز نگرفته‌ای."
      footer={<><Button variant="ghost" data-cancel onClick={onClose}>انصراف</Button><Button variant="primary" loading={busy} disabled={!text.trim() || (batch && lines.length === 0)} onClick={save}>{batch ? `ذخیرهٔ ${formatNumber(lines.length)} فکر` : 'ذخیره'}</Button></>}
    >
      <div className="flex flex-col gap-stack-md" onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
        if (e.ctrlKey || e.metaKey) { e.preventDefault(); void save(); return; }
        if (e.shiftKey && splitMode === 'line' && box.current?.contains(e.target as Node)) { e.preventDefault(); softBreak(); }
      }}>
        <div ref={box} className="flex flex-col gap-stack-xs">
        <MentionTextarea label="فکرت را بنویس" rows={batch ? 4 : 3} value={text} onValueChange={(v) => { setText(v); setDropped(new Set()); }} objects={objects} placeholder="مثلاً: آیا این کار تا آخر ماه تمام می‌شود؟" hint={touch ? (typed ? undefined : 'نوع را با نوشتن هم می‌شود گفت: «فرض: …»، «سؤال: …»') : `${typed ? '' : 'نوع را با نوشتن هم می‌شود گفت: «فرض: …»، «سؤال: …». '}${splitMode === 'line' ? 'خط تازه در همین فکر با Shift+Enter، ' : ''}ذخیره با Ctrl/⌘+Enter`} />
        </div>
        {several && <SplitChoice value={splitMode} onChange={(m) => { setMode(m); setDropped(new Set()); }} text={text} unit="thought" />}
        {!batch && <SegmentedControl label="این یک…" value={kind} onChange={(v) => { if (typed) { setText(relabel(text, THOUGHT_WORD[v as ThinkingKind])); setKind(v as ThinkingKind); return; } setKind(v as ThinkingKind); setTouched(true); }} items={THOUGHT_KINDS.map((k) => ({ id: k, label: THINKING_FA[k] }))} />}
        {!batch && !touched && text.trim() && kindNote(text, kind, typed?.word) && <p className="body-sm text-text-subtle" data-testid="typed-kind-note">{kindNote(text, kind, typed?.word)}</p>}
        {batch && <SegmentedControl label="نوع خط‌هایی که نوعشان معلوم نیست" value={defKind} onChange={(v) => setDefKind(v as ThinkingKind)} items={THOUGHT_KINDS.map((k) => ({ id: k, label: THINKING_FA[k] }))} />}
        <NodePickerField label={batch ? 'کجا بروند؟' : 'کجا برود؟'} nodes={nodes} value={node} onChange={setNode} extra={[{ value: '', label: 'بدون بخش مشخص' }]} />
        <AboutPicker objects={objects} nodes={nodes} value={about} onChange={setAbout} />
        <DuplicateNotice text={typed ? typed.rest : text} thoughts={thoughts} objects={objects} enabled={open && !batch} />
        {batch && (
          <div className="flex flex-col gap-stack-sm" data-testid="thought-batch-preview">
            <p className="body-sm text-text-subtle" aria-live="polite">{formatNumber(lines.length)} فکر پیدا شد. نوع هر خط را می‌توانی عوض کنی یا خطی را برداری؛ چیزی ذخیره نشده است.</p>
            <ul className="flex flex-col gap-stack-sm">
              {lines.map((l) => (
                <li key={l.id} className="flex flex-col gap-stack-xs rounded-control border border-border-default bg-surface-raised p-inset-sm">
                  <div className="flex items-start justify-between gap-inline-sm">
                    <p className="body min-w-space-0 flex-1 whitespace-pre-wrap text-text-default">{l.text}</p>
                    <IconButton icon="X" label={`برداشتن «${l.text.slice(0, 30)}»`} onClick={() => setDropped((d) => new Set(d).add(l.id))} />
                  </div>
                  <div className="flex flex-wrap gap-inline-xs">
                    {splitMode === 'line' && l.id > 0 && <Button type="button" size="sm" variant="ghost" iconStart="ArrowRight" onClick={() => setText((t) => joinToPrevious(t, l.id))}>به قبلی بچسبان</Button>}
                    {splitMode === 'line' && l.rest.length > 0 && <Button type="button" size="sm" variant="ghost" onClick={() => setText((t) => splitFromPrevious(t, l.rest[l.rest.length - 1]))}>خط آخر را جدا کن</Button>}
                  </div>
                  <SegmentedControl label="نوع" value={lineKind[l.id] ?? l.kind} onChange={(v) => setLineKind((m) => ({ ...m, [l.id]: v as ThinkingKind }))} items={THOUGHT_KINDS.map((k) => ({ id: k, label: THINKING_FA[k] }))} />
                  <NodePickerField label="کجا برود؟" nodes={nodes} value={lineNode[l.id] ?? node} onChange={(v) => setLineNode((m) => ({ ...m, [l.id]: v }))} extra={[{ value: '', label: 'بدون بخش مشخص' }]} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Dialog>
  );
};
