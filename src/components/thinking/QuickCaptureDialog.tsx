/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ContextObject, GeneratedDeliverable, Thought, TreeNode } from '../../types';
import { Button, Checkbox, Dialog, useOwnClose } from '../../ui';
import { ThoughtKindPicker } from './ThoughtKindPicker';
import { composeThought, guessThoughtKind } from '../../core/thoughts';
import type { ThinkingKind } from '../../core/thinkingMarkers';
import { THOUGHT_WORD, relabel, thoughtLabel, truthLabel } from '../../core/typedKind';
import { defaultNodeId } from '../../core/nodeTree';
import { findExactDuplicate } from '../../core/quickCapture';
import { DuplicateNotice, kindNote } from '../shared/CaptureNotes';
import { logUi } from '../../services/activity';
import { getSlotProvider } from '../../core/suggestionSlots';
import type { SlotSuggestion } from '../../core/suggestionSlots';
import { UnsentAdds, useAddCount } from '../shared/UnsentAdds';
import { sendAdd } from '../../services/unsentAdds';
import type { Run } from '../../services/unsentAdds';
import type { TellHere } from '../../core/notStored';
import { canBeSeveral } from '../../core/addDraft';
import type { AddDraft } from '../../core/addDraft';
import { MentionTextarea } from '../shared/MentionTextarea';
import { AddKindSwitch } from '../shared/AddKindSwitch';
import { AddPlace, Resumed, useAddWays } from '../shared/AddWays';
import { changeDraft, storedWhole } from '../../services/unsentDrafts';
import { switchKind } from '../../services/addBox';
import { kindWord } from '../../core/kinds';

interface Props {
  wid: string;
  /** what she is writing: it is kept by itself, so closing with Esc never loses it (src/services/unsentDrafts.ts) */
  draft: AddDraft;
  scoped: boolean;
  resumed: boolean;
  onClose: () => void;
  /** thrown away */
  onDrop: () => void;
  nodes: TreeNode[];
  objects: ContextObject[];
  thoughts: Thought[];
  deliverables: GeneratedDeliverable[];
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
  continuous: boolean;
  onContinuousChange: (on: boolean) => void;
  onSaveNote: (nodeId: string, content: string, quiet?: TellHere) => Promise<boolean>;
  /** the SAME save path as «فکر تازه» (useNotes); both return false when saving failed, so the draft is kept */
  onSave: (nodeId: string, content: string, quiet?: TellHere) => Promise<boolean>;
  onSaveInPieces: () => void;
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
 * «یادداشت» and «فکر» of «افزودن»: one box, from anywhere, for ONE of them. No place needed: with no section chosen it goes to the default one.
 * It saves through the same path as «فکر تازه»; there is no second way to store anything. Several from one text are made in the review
 * (SplitReviewDialog), only when she asks (§۱۸۵). Enter: new line · Ctrl/⌘+Enter: save.
 */
export const QuickCaptureDialog: React.FC<Props> = ({ wid, draft, scoped, resumed, onClose, onDrop, nodes, objects, thoughts, deliverables, onCreateSection, continuous, onContinuousChange, onSaveNote, onSave, onSaveInPieces }) => {
  const { text, nodeId: node } = draft, note = draft.kind === 'note', open = true;
  const set = (patch: Partial<AddDraft>) => changeDraft(wid, draft.id, patch);
  const write = (t: string | ((now: string) => string)) => changeDraft(wid, draft.id, (d) => ({ ...d, text: typeof t === 'function' ? t(d.text) : t }));
  const onNodeChange = (nodeId: string) => set({ nodeId, nodePicked: true });
  // the kind is read from the text only where it is provable (؟ → سؤال), otherwise none (§۸۴), and SHOWN: she sees it and can change it.
  // One she chose herself stays with the draft
  const [kind, setKind] = useState<ThinkingKind | null>(draft.thoughtKind ?? null);
  const kindTouched = draft.thoughtKind !== undefined;
  // «فرض: …» at the start says the kind by typing (typedKind.ts); it wins over the «؟» guess, and her own tap wins over both
  const typed = thoughtLabel(text);
  const truthTyped = typed ? null : truthLabel(text);
  useEffect(() => { if (!kindTouched) setKind(typed?.label.kind ?? (canBeSeveral(text) ? null : guessThoughtKind(text))); }, [text, kindTouched]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!text.trim() && draft.thoughtKind !== undefined) changeDraft(wid, draft.id, { thoughtKind: undefined }); }, [text, draft.thoughtKind, wid, draft.id]);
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
  // gesture, and a timer lost it (a blue ring, no keyboard, a second tap). The later try stays for a box that was not there yet.
  // Not for an answer: she is about to paste, or to look which request it is for
  const quietly = useRef(!!draft.answer);
  useEffect(() => {
    setSaved(0); opening.current = {};
    if (quietly.current) return;
    const ta = box.current?.querySelector('textarea');
    ta?.focus();
    if (ta && document.activeElement === ta) return;
    const t = setTimeout(focusBox, 30); return () => clearTimeout(t);
  }, []);

  // there is no «no place» in the data: a thought with no section chosen lands in the default section (the first one). The list says so
  // by name instead of promising a «تازه‌ها» that does not exist (docs/decisions §۷)
  const fallback = defaultNodeId(nodes);
  const shownNode = node || fallback;
  const exact = useMemo(() => (open && !note ? findExactDuplicate(text, thoughts, objects) : null), [open, note, text, thoughts, objects]);
  // with the intelligence layer off the slot is silent; the deterministic «same words» check speaks (DuplicateNotice)
  const slotDup = useSlot('duplicate', text, node, open && !note && !exact);
  const place = useSlot('place', text, node, open && !node);
  const placeNode = place?.targetId && nodes.some((n) => n.id === place.targetId) ? place : null;

  const ownClose = useOwnClose(onClose, open);
  /** «ثبت پشت‌سرهم»: the box is hers again at once (§۱۷۱) */
  const sendOn = (run: Run, asNote: boolean) => {
    const from = opening.current;
    void sendAdd({ wid, kind: asNote ? 'note' : 'thought', nodeId: asNote ? shownNode : node, text }, run, () => { if (opening.current === from) setSaved((s) => s + 1); });
    savedInOpen.current = true;
    storedWhole(wid, draft.id, text, true);
    box.current?.querySelector('textarea')?.focus(); // in the same task as the tap: a phone keeps its keyboard
  };
  const save = async (asNote = note) => {
    if (!text.trim() || busy) return;
    // the label is a command, not content: «فرض: الف» is saved as the assumption «الف»
    const content = asNote ? text.trim() : composeThought(typed ? typed.rest : text, kind);
    if (!content) return;
    const run = (quiet?: TellHere) => (asNote ? onSaveNote(shownNode, content, quiet) : onSave(node, content, quiet));
    // quiet only while the dialog stays open and its footer says it; closing, the toast says where it went (§۴۸)
    if (continuous) { sendOn(run, asNote); return; }
    setBusy(true); const close = ownClose();
    try {
      if (!(await run())) return; // the error toast («دوباره») is already shown and the draft stays
      savedInOpen.current = true;
      setSaved((n) => n + 1);
      storedWhole(wid, draft.id, text); // left meanwhile and written on: those words are not stored yet, and stay
      close();
    } finally { setBusy(false); }
  };

  const ways = useAddWays({ wid, draft, text, onText: write, nodes, deliverables, busy, onKeepNote: note ? undefined : () => void save(true), onSaveInPieces });
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  return (
    <Dialog activityKey="capture"
      open onClose={handleClose} size="md" title={!scoped ? 'افزودن' : note ? 'افزودن یادداشت' : 'افزودن فکر'} steady
      // the counterpart of «مبنا»'s line under the same switch: what belongs here, in her words (content.md rule 13)
      description={note ? 'همان‌طور که هست می‌ماند و جایی فرستاده نمی‌شود.' : !scoped ? 'هر چه هنوز قطعی نیست.' : undefined}
      // × / Esc with words in the box asks first; «دور ریختن» empties it
      dirty={!!text.trim()} keeps onDiscard={onDrop}
      // where it goes and «باز بماند» sit by the button they change: never below the fold of the body, nor behind a phone's keyboard (§۱۸۹)
      footer={<><Button variant="ghost" data-cancel className="hidden md:inline-flex" onClick={handleClose}>{saved > 0 ? 'تمام' : 'انصراف'}</Button><Button variant="primary" loading={busy} disabled={!text.trim()} onClick={() => void save()} title={touch ? undefined : 'Ctrl/⌘+Enter'}>{note ? 'افزودن یادداشت' : 'افزودن فکر'}</Button>
        <div className="mb-dialog__foot-row flex flex-wrap items-center justify-between gap-inline-sm">
          <AddPlace nodes={nodes} value={shownNode} onChange={onNodeChange} onCreate={onCreateSection} marks={fallback ? { [fallback]: 'پیش‌فرض' } : undefined} />
          {/* the proof of a save sits in the footer, which is always on screen: in the body it fell below a phone's fold (§۴۸) */}
          <span className="flex flex-wrap items-center gap-inline-sm"><span className="body-sm text-text-subtle" role="status">{savedText}</span><Checkbox label="ثبت پشت‌سرهم" checked={continuous} onChange={(e) => onContinuousChange(e.target.checked)} /></span>
        </div></>}
    >
      <div className="flex flex-col gap-stack-md">
        {!scoped && <AddKindSwitch wid={wid} draft={draft} />}
        <Resumed on={resumed && !!text.trim()} onLeave={onClose} />
        <div ref={box} className="flex flex-col gap-stack-xs">
          <MentionTextarea
            label={note ? 'متن یادداشت' : 'چه چیزی به ذهنت رسید؟'} rows={4} grow structure={note ? 'lists' : undefined} value={text} onValueChange={write} objects={objects} pasteShape="box"
            placeholder={note ? 'بنویس یا بچسبان' : 'هر طولی، هر شکلی'}
            // under the words and what helps to write them, above what it decides about them; the box grows only into
            // the free room and then scrolls inside, so a long paste never pushes it away
            under={ways.row}
          />
        </div>
        {ways.below}
        {/* the box holds both kinds, so both wait here; words taken back come with their own kind */}
        <UnsentAdds wid={wid} onEdit={text.trim() ? undefined : (t, was) => { switchKind(wid, draft.id, was); write(t); focusBox(); }} />
        {!note && (
          <div className="flex flex-col gap-stack-xs">
            {/* the kind is optional (§۸۴): toggle chips, none on = a thought with no kind (ThoughtKindPicker) */}
            <ThoughtKindPicker value={kind} onChange={(v) => {
              // a label she typed follows her tap («فرض:» → «سؤال:», or gone when she clears it): the box and the chips never say two
              // kinds. The label now says the kind, so it stays «read from the text» (typedKind.ts relabel)
              if (typed || truthTyped) { write(relabel(text, v ? THOUGHT_WORD[v] : null)); setKind(v); return; }
              setKind(v); set({ thoughtKind: v });
            }} />
            {!kindTouched && text.trim() && !(truthTyped && !scoped) && kindNote(text, kind, typed?.word) && <p className="body-sm text-text-subtle" data-testid="typed-kind-note">{kindNote(text, kind, typed?.word)}</p>}
            {/* «تصمیم: …» here: that kind is a truth, not a thought. Said once, with the move; never switched for her */}
            {truthTyped && !scoped && (
              <p className="body-sm flex flex-wrap items-center gap-inline-xs text-text-subtle" data-testid="typed-truth-note">
                <span>«{truthTyped.word}» برای مبناست، نه فکر.</span>
                <Button type="button" size="sm" variant="secondary" onClick={() => switchKind(wid, draft.id, 'truth')}>افزودن به‌عنوان {kindWord(truthTyped.label.kind)}</Button>
              </p>
            )}
          </div>
        )}
        {placeNode && (
          <div className="flex flex-wrap items-center gap-inline-sm" data-testid="quick-capture-place">
            <span className="body-sm text-text-subtle">جای پیشنهادی: {placeNode.label}</span>
            <Button type="button" size="sm" variant="secondary" onClick={() => onNodeChange(placeNode.targetId!)}>همین‌جا</Button>
          </div>
        )}
        <DuplicateNotice text={typed ? typed.rest : text} thoughts={thoughts} objects={objects} enabled={!note} extra={slotDup} />
      </div>
    </Dialog>
  );
};
