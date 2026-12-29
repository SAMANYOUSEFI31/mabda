/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ContextObject, Thought, ThoughtKind, TreeNode } from '../../types';
import { Button, Checkbox, Dialog, formatNumber, useOwnClose } from '../../ui';
import { NodePickerField } from '../structure/NodePicker';
import { ThoughtKindPicker } from './ThoughtKindPicker';
import { THINKING_FA, THOUGHT_KINDS, composeThought, guessThoughtKind } from '../../core/thoughts';
import type { ThinkingKind } from '../../core/thinkingMarkers';
import { composeThoughtBatch, parseThoughtBatch } from '../../core/thoughtBatch';
import { insertSoftBreak } from '../../core/batchLines';
import { THOUGHT_WORD, defaultSplit, hasSeveralLines, relabel, thoughtLabel, truthLabel } from '../../core/typedKind';
import type { SplitMode } from '../../core/typedKind';
import { SplitChoice } from '../shared/SplitChoice';
import { TYPE_CHIP_FA } from '../../core/knowledgeGuess';
import { looksStructured } from '../../core/answerStructure';
import { defaultNodeId } from '../../core/nodeTree';
import { findExactDuplicate } from '../../core/quickCapture';
import { DuplicateNotice, kindNote } from '../shared/CaptureNotes';
import { logUi } from '../../services/activity';
import { getSlotProvider } from '../../core/suggestionSlots';
import type { SlotSuggestion } from '../../core/suggestionSlots';
import type { NotePayload } from '../../core/thoughtBatch';
import { UnsentAdds, useAddCount } from '../shared/UnsentAdds';
import { sendAdd } from '../../services/unsentAdds';
import type { Run } from '../../services/unsentAdds';
import type { TellHere } from '../../core/notStored';
import { MentionTextarea } from '../shared/MentionTextarea';
import { NO_ROW_EDITS, ThoughtBatchRows, pickedRows } from './ThoughtBatchRows';
import type { ThoughtRowEdits } from './ThoughtBatchRows';
import { kindWord } from '../../core/kinds';

interface Props {
  wid: string;
  open: boolean;
  onClose: () => void;
  nodes: TreeNode[];
  objects: ContextObject[];
  thoughts: Thought[];
  /** the draft lives in the caller: closing with Esc never loses what she typed */
  text: string;
  onTextChange: (text: string | ((now: string) => string)) => void;
  /** the section she is in right now ('' = none): the default place */
  node: string;
  onNodeChange: (id: string) => void;
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
  continuous: boolean;
  onContinuousChange: (on: boolean) => void;
  /** «یادداشت است؛ فقط نگهش دار» (decisions §۱۴۴): the same words, kept as they are. Held by the caller, with the draft */
  note: boolean;
  onNoteChange: (note: boolean) => void;
  onSaveNote: (nodeId: string, content: string, quiet?: TellHere) => Promise<boolean>;
  /** the SAME save path as «فکر تازه» (useNotes); both return false when saving failed, so the draft is kept */
  onSave: (nodeId: string, content: string, quiet?: TellHere) => Promise<boolean>;
  onSaveMany: (notes: NotePayload[], count: number, quiet?: TellHere) => Promise<boolean>;
  /** «فکر · حقیقت · فایل» at the top (patterns.md §۳) */
  switcher?: React.ReactNode;
  /** the same move as the switcher's «حقیقت», for «تصمیم: …» typed here (absent where the box is locked to «فکر») */
  onWriteAsTruth?: (text: string) => void;
  /** the switcher's «پاسخ ابزار», for a pasted text that has an answer's shape (headings, lists, a table) */
  onUseAnswer?: (text: string) => void;
}

/** a connection point of the intelligence layer: nothing at all (no space, no placeholder) while it has no provider or no answer */
function useSlot(slot: 'place' | 'duplicate', text: string, node: string, enabled: boolean): SlotSuggestion | null {
  const [hit, setHit] = useState<SlotSuggestion | null>(null);
  useEffect(() => {
    const provider = getSlotProvider(slot);
    if (!provider || !enabled || text.trim().length < 3) { setHit(null); return; }
    let live = true;
    const t = setTimeout(() => { provider({ text, nodeId: node || undefined }).then((r) => { if (live) setHit(r[0] ?? null); }).catch(() => { if (live) setHit(null); }); }, 500);
    return () => { live = false; clearTimeout(t); };
  }, [slot, text, node, enabled]);
  return hit;
}

/**
 * «ثبت سریع»: one box, from anywhere. No place needed: with no section chosen the thought lands in «تازه‌ها» and gets its place later.
 * It saves through the same path as «فکر تازه» (a note with a marker → a Thought); there is no second way to store anything.
 * Enter: new line · Shift+Enter: a line inside the same thought (matters when «هر خط یک فکر») · Ctrl/⌘+Enter: save.
 */
export const QuickCaptureDialog: React.FC<Props> = ({ wid, open, onClose, nodes, objects, thoughts, text, onTextChange, node, onNodeChange, onCreateSection, continuous, onContinuousChange, note, onNoteChange, onSaveNote, onSave, onSaveMany, switcher, onWriteAsTruth, onUseAnswer }) => {
  // how several lines become thoughts: a visible choice (typedKind.ts), preset from explicit signs only; null = follow that preset
  const [mode, setMode] = useState<SplitMode | null>(null);
  // several thoughts: her changes per row (kind, place, removed), the same rows as a section's «افزودن فکر» (ThoughtBatchRows)
  const [edits, setEdits] = useState<ThoughtRowEdits>(NO_ROW_EDITS);
  const write = (t: string) => { onTextChange(t); if (edits.dropped.size) setEdits((e) => ({ ...e, dropped: new Set() })); };
  // the kind is read from the text only where it is provable (؟ → سؤال), otherwise none (§۸۴), and SHOWN, like the type of new knowledge: she sees it and can change it
  const [kind, setKind] = useState<ThinkingKind | null>(null);
  const [kindTouched, setKindTouched] = useState(false);
  // «فرض: …» at the start says the kind by typing (typedKind.ts); it wins over the «؟» guess, and her own tap wins over both
  const typed = thoughtLabel(text);
  const truthTyped = typed ? null : truthLabel(text);
  useEffect(() => { if (!kindTouched) setKind(typed?.label.kind ?? guessThoughtKind(text)); }, [text, kindTouched]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open && !text.trim()) setKindTouched(false); }, [open, text]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(0);
  const savedText = useAddCount({ wid }, saved);
  const opening = useRef({}); // «N مورد ثبت شد» counts what this opening sent
  const savedInOpen = useRef(false);
  const hadTextOnOpenClose = useRef(false);
  hadTextOnOpenClose.current = Boolean(text.trim());
  useEffect(() => { if (open) savedInOpen.current = false; }, [open]);
  const handleClose = () => {
    if (!savedInOpen.current) logUi('capture_abandoned', { source: 'quick', hadText: hadTextOnOpenClose.current });
    onClose();
  };
  const box = useRef<HTMLDivElement>(null);
  const focusBox = () => requestAnimationFrame(() => box.current?.querySelector('textarea')?.focus());
  // focused in the same task as the tap that opened it where it can be: iOS raises the keyboard only for a focus inside the
  // gesture, and a timer lost it (a blue ring, no keyboard, a second tap). The later try stays for a box that was not there yet
  useEffect(() => {
    if (!open) return;
    setSaved(0); opening.current = {};
    const ta = box.current?.querySelector('textarea');
    ta?.focus();
    if (ta && document.activeElement === ta) return;
    const t = setTimeout(focusBox, 30); return () => clearTimeout(t);
  }, [open]);

  const several = hasSeveralLines(text);
  // a pasted answer (headings, lists, a table) is cut along its own shape in «پاسخ ابزار»; offered once, never moved for her
  const structured = useMemo(() => !!onUseAnswer && open && !note && looksStructured(text), [onUseAnswer, open, note, text]);
  // ticked, the text is one thing with no kind; what she chose before stays in `mode`, `kind` and `edits`, and is back when she unticks
  const splitMode: SplitMode = several && !note ? (mode ?? defaultSplit(text)) : 'one';
  const split = splitMode !== 'one';
  const lines = split ? parseThoughtBatch(text, 'idea', splitMode) : [];
  // there is no «no place» in the data: a thought with no section chosen lands in the default section (the first one). The list says so
  // by name instead of promising a «تازه‌ها» that does not exist (docs/decisions §۷)
  const fallback = defaultNodeId(nodes);
  const shownNode = node || fallback;
  const rows = split ? pickedRows(lines, edits, shownNode) : [];
  const count = split ? rows.length : 1;
  const exact = useMemo(() => (open && !note ? findExactDuplicate(text, thoughts, objects) : null), [open, note, text, thoughts, objects]);
  // with the intelligence layer off the slot is silent; the deterministic «same words» check speaks (DuplicateNotice)
  const slotDup = useSlot('duplicate', text, node, open && !note && !exact);
  const place = useSlot('place', text, node, open && !node);
  const placeNode = place?.targetId && nodes.some((n) => n.id === place.targetId) ? place : null;

  const softBreak = () => {
    const ta = box.current?.querySelector('textarea');
    const at = ta ? ta.selectionStart : text.length;
    const r = insertSoftBreak(text, at, ta ? ta.selectionEnd : at);
    onTextChange(r.value);
    requestAnimationFrame(() => { const t = box.current?.querySelector('textarea'); if (t) { t.focus(); t.setSelectionRange(r.caret, r.caret); } });
  };

  const ownClose = useOwnClose(onClose, open);
  /** «ثبت پشت‌سرهم»: the box is hers again at once (§۱۷۱) */
  const sendOn = (run: Run) => {
    const from = opening.current, n = count;
    void sendAdd({ wid, kind: note ? 'note' : 'thought', nodeId: note ? shownNode : node, text }, run, () => { if (opening.current === from) setSaved((s) => s + n); });
    savedInOpen.current = true;
    onTextChange(''); setMode(null); setEdits(NO_ROW_EDITS); setKindTouched(false);
    box.current?.querySelector('textarea')?.focus(); // in the same task as the tap: a phone keeps its keyboard
  };
  const save = async () => {
    if (!text.trim() || busy) return;
    const notes = split ? composeThoughtBatch(rows) : null;
    // the label is a command, not content: «فرض: الف» is saved as the assumption «الف»
    const content = notes ? '' : note ? text.trim() : composeThought(typed ? typed.rest : text, kind);
    if (notes ? !notes.length : !content) return;
    const run = (quiet?: TellHere) => (notes ? onSaveMany(notes, count, quiet) : note ? onSaveNote(shownNode, content, quiet) : onSave(node, content, quiet));
    // quiet only while the dialog stays open and its footer says it; closing, the toast says where it went (§۴۸)
    if (continuous) { sendOn(run); return; }
    setBusy(true); const close = ownClose();
    try {
      if (!(await run())) return; // the error toast («دوباره») is already shown and the draft stays
      savedInOpen.current = true;
      setSaved((n) => n + count);
      onTextChange((now) => (now === text ? '' : now)); // left meanwhile and written on: those words are not stored yet
      setMode(null);
      setEdits(NO_ROW_EDITS);
      setKindTouched(false);
      close();
    } finally { setBusy(false); }
  };

  const setAs = (next: boolean) => { if (next === note) return; logUi('feature', { key: 'action.add-switch', from: note ? 'note' : 'thought', to: next ? 'note' : 'thought' }); onNoteChange(next); };
  // a tick, not a second «فکر / یادداشت» switch (§۱۴۴): it names what it does, stays off unless meant, and «فکر» is not said twice.
  // The press leaves the focus in the box, so a phone's keyboard does not drop and come back
  const keepTick = (
    <div onMouseDown={(e) => e.preventDefault()}>
      <Checkbox label="یادداشت است؛ فقط نگهش دار" checked={note} onChange={(e) => setAs(e.target.checked)} />
    </div>
  );
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  return (
    <Dialog activityKey="capture"
      open={open} onClose={handleClose} size="md" title={note ? 'افزودن یادداشت' : switcher ? 'افزودن' : 'افزودن فکر'} steady={!!switcher}
      // the counterpart of «حقیقت»'s line under the same switch: what belongs here, in her words (content.md rule 13)
      description={note ? 'همان‌طور که هست می‌ماند و جایی فرستاده نمی‌شود.' : switcher ? 'هر چه هنوز قطعی نیست.' : undefined}
      // × / Esc with words in the box asks first; «دور ریختن» empties it (the draft lives in the caller, so «ادامه» loses nothing)
      dirty={!!text.trim()} onDiscard={() => { onTextChange(''); setMode(null); setEdits(NO_ROW_EDITS); }}
      // «باز بماند» sits by the button it changes (like «Create more» beside «Create»): never below the fold of the body
      footer={<><Button variant="ghost" data-cancel onClick={handleClose}>{saved > 0 ? 'تمام' : 'انصراف'}</Button><Button variant="primary" loading={busy} disabled={!text.trim() || (split && rows.length === 0)} onClick={save} title={touch ? undefined : 'Ctrl/⌘+Enter'}>{note ? 'افزودن یادداشت' : count > 1 ? `افزودن ${formatNumber(count)} فکر` : 'افزودن فکر'}</Button>
        <div className="flex flex-wrap items-center gap-inline-sm md:order-first md:me-auto"><Checkbox label="ثبت پشت‌سرهم" checked={continuous} onChange={(e) => onContinuousChange(e.target.checked)} />
          {/* the proof of a save sits in the footer, which is always on screen: in the body it fell below a phone's fold (§۴۸) */}
          <span className="body-sm text-text-subtle" role="status">{savedText}</span></div></>}
    >
      <div className="flex flex-col gap-stack-md" onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
        // only where a line IS a thought: Shift+Enter keeps writing the same one (a keyboard nicety; «هر بند» does it on any device)
        if (e.shiftKey && splitMode === 'line' && box.current?.contains(e.target as Node)) { e.preventDefault(); softBreak(); }
      }}>
        {switcher}
        <div ref={box} className="flex flex-col gap-stack-xs">
          <MentionTextarea
            label={note ? 'متن یادداشت' : 'چه چیزی به ذهنت رسید؟'} rows={4} structure={note ? 'lists' : undefined} value={text} onValueChange={write} objects={objects} pasteShape="box"
            placeholder={note ? 'بنویس یا بچسبان' : 'هر طولی، هر شکلی'}
            // under the words and what helps to write them, above what it decides about them; the box keeps its height and scrolls inside,
            // so a long paste never pushes it away
            under={keepTick}
            // a keyboard hint only where there is a keyboard; Persian first so the line reads in order (Latin keys sit at the end of each part)
            // what can be typed is taught once, by example, where it is typed; keys only where there is a keyboard
            // a hint only for what the design cannot show: the typed kind (hidden until taught) and, where a line is a thought, how
            // to break a line inside one. Ctrl/⌘+Enter lives on the button it presses (its tooltip and aria-keyshortcuts)
            // the typed kind («فرض: …») still works, but is not taught here: the optional kind chips right below are the one way shown
            // on the screen for free writing (§۸۴); the typed form is a shortcut, listed with the others («میان‌برهای صفحه‌کلید»)
            hint={several && !touch && splitMode === 'line' ? 'Shift+Enter: خط در همین فکر' : undefined}
          />
        </div>
        {note && <p className="body-sm text-text-subtle">هر خطش بعداً می‌تواند فکر شود.</p>}
        {/* the box holds both kinds, so both wait here; words taken back come with their own tick */}
        <UnsentAdds wid={wid} onEdit={text.trim() ? undefined : (t, was) => { onNoteChange(was === 'note'); write(t); focusBox(); }} />
        {structured && (
          <p className="body-sm flex flex-wrap items-center gap-inline-xs text-text-subtle" data-testid="smart-paste-note">
            <span>تیتر یا جدول دارد.</span>
            <Button type="button" size="sm" variant="secondary" iconStart="FolderInput" onClick={() => onUseAnswer!(text)}>بخش‌بندی متن</Button>
          </p>
        )}
        {several && !note && <SplitChoice value={splitMode} onChange={(m) => { setMode(m); setEdits((e) => ({ ...e, dropped: new Set() })); }} text={text} unit="thought" />}
        {/* the shared place first, then the rows: each row goes there until she changes that one row */}
        {split && lines.length > 0 && <NodePickerField label="کجا بروند؟" nodes={nodes} value={shownNode} onChange={onNodeChange} onCreate={onCreateSection} marks={fallback ? { [fallback]: 'پیش‌فرض' } : undefined} />}
        {split && lines.length > 0 && <ThoughtBatchRows lines={lines} edits={edits} onEdits={setEdits} sharedNode={shownNode} nodes={nodes} mode={splitMode} text={text} onText={write} />}
        {!split && !note && (
          <div className="flex flex-col gap-stack-xs">
            {/* the kind is optional (§۸۴): toggle chips, none on = a thought with no kind (ThoughtKindPicker) */}
            <ThoughtKindPicker value={kind} onChange={(v) => {
              // a label she typed follows her tap («فرض:» → «سؤال:», or gone when she clears it): the box and the chips never say two
              // kinds. The label now says the kind, so it stays «read from the text» (typedKind.ts relabel)
              if (typed || truthTyped) { onTextChange(relabel(text, v ? THOUGHT_WORD[v] : null)); setKind(v); return; }
              setKind(v); setKindTouched(true);
            }} />
            {!kindTouched && text.trim() && !(truthTyped && onWriteAsTruth) && kindNote(text, kind, typed?.word) && <p className="body-sm text-text-subtle" data-testid="typed-kind-note">{kindNote(text, kind, typed?.word)}</p>}
            {/* «تصمیم: …» here: that kind is a truth, not a thought. Said once, with the move; never switched for her */}
            {truthTyped && onWriteAsTruth && (
              <p className="body-sm flex flex-wrap items-center gap-inline-xs text-text-subtle" data-testid="typed-truth-note">
                <span>«{truthTyped.word}» برای مبناست، نه فکر.</span>
                <Button type="button" size="sm" variant="secondary" onClick={() => onWriteAsTruth(text)}>افزودن به‌عنوان {kindWord(truthTyped.label.kind)}</Button>
              </p>
            )}
          </div>
        )}
        {/* the field already shows where it goes (the default is marked in the list): no sentence repeating it under the field */}
        {!split && <NodePickerField label="کجا برود؟" nodes={nodes} value={shownNode} onChange={onNodeChange} onCreate={onCreateSection} marks={fallback ? { [fallback]: 'پیش‌فرض' } : undefined} />}
        {placeNode && (
          <div className="flex flex-wrap items-center gap-inline-sm" data-testid="quick-capture-place">
            <span className="body-sm text-text-subtle">جای پیشنهادی: {placeNode.label}</span>
            <Button type="button" size="sm" variant="secondary" onClick={() => onNodeChange(placeNode.targetId!)}>همین‌جا</Button>
          </div>
        )}
        <DuplicateNotice text={typed ? typed.rest : text} thoughts={thoughts} objects={objects} enabled={open && !split && !note} extra={slotDup} />
      </div>
    </Dialog>
  );
};
