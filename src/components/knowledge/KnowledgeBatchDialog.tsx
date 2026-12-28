/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import type { ContextType, TreeNode } from '../../types';
import { parseKnowledgeBatch } from '../../core/knowledgeBatch';
import type { KnowledgeLine } from '../../core/knowledgeBatch';
import { hasSeveralLines } from '../../core/typedKind';
import type { SplitMode } from '../../core/typedKind';
import { SplitChoice } from '../shared/SplitChoice';
import { insertSoftBreak, joinToPrevious, splitFromPrevious, canSplit } from '../../core/batchLines';
import { TYPE_CHIP_FA } from '../../core/knowledgeGuess';
import { NodePickerField, NodePlaceChip } from '../structure/NodePicker';
import { Button, DateField, Dialog, IconButton, SegmentedControl, Textarea, formatNumber } from '../../ui';
import { KIND_ORDER, kindWord } from '../../core/kinds';
import { todayIso } from '../../core/tehranDate';
import { clearOnceSaved } from '../../core/saveFlow';

const NO_SECTION = [{ value: '', label: 'بدون بخش مشخص' }];

export interface BatchProposal { type: ContextType; title: string; content: string; nodeId: string; observedOn?: string }

const TYPES: ContextType[] = KIND_ORDER;

/** the choices of «چند دانش با هم» over a text that lives in the caller (so it is never lost when the mode or the dialog changes) */
export function useKnowledgeBatch(text: string, startNode = '') {
  const [node, setNode] = useState(startNode);
  const [kind, setKind] = useState<Record<number, ContextType>>({});
  const [lineNode, setLineNode] = useState<Record<number, string>>({});
  const [day, setDay] = useState<Record<number, string>>({});
  const [dropped, setDropped] = useState<Set<number>>(new Set());
  const [mode, setMode] = useState<SplitMode>('line');
  const lines: KnowledgeLine[] = parseKnowledgeBatch(text, mode).filter((l) => !dropped.has(l.id));
  const proposals = (): BatchProposal[] => lines.map((l) => { const type = kind[l.id] ?? l.type; return { type, title: l.title, content: l.content, nodeId: lineNode[l.id] ?? node, ...(type === 'Observation' ? { observedOn: day[l.id] ?? todayIso() } : {}) }; });
  const reset = (n = '') => { setMode('line'); setNode(n); setKind({}); setLineNode({}); setDay({}); setDropped(new Set()); };
  return { node, setNode, kind, setKind, lineNode, setLineNode, day, setDay, dropped, setDropped, mode, setMode, lines, proposals, reset };
}
export type KnowledgeBatchState = ReturnType<typeof useKnowledgeBatch>;

/**
 * The body of «چند دانش با هم»: one box, how it is cut, a section for all, and a row per item (kind, section, «برداشتن»). Used in
 * its own dialog and, in place, inside «افزودن ← حقیقت» (ContextDetailModal), where the text she already wrote stays in the box.
 */
export const KnowledgeBatchBody: React.FC<{ text: string; onText: (t: string) => void; nodes: TreeNode[]; state: KnowledgeBatchState; truths?: boolean; onCreateSection?: (label: string, parentId?: string) => Promise<string | null> }> = ({ text, onText, nodes, state, truths, onCreateSection }) => {
  const { node, setNode, kind, setKind, lineNode, setLineNode, day, setDay, setDropped, mode, setMode, lines } = state;
  const box = React.useRef<HTMLDivElement>(null);
  /** a new line INSIDE the same piece of knowledge (Shift+Enter; the button is for a phone) */
  const softBreak = () => {
    const ta = box.current?.querySelector('textarea');
    const at = ta ? ta.selectionStart : text.length;
    const r = insertSoftBreak(text, at, ta ? ta.selectionEnd : at);
    onText(r.value); setDropped(new Set());
    requestAnimationFrame(() => { const t = box.current?.querySelector('textarea'); if (t) { t.focus(); t.setSelectionRange(r.caret, r.caret); } });
  };
  return (
    <div className="flex flex-col gap-stack-md" onKeyDown={(e) => { if (e.key === 'Enter' && e.shiftKey && mode === 'line' && !e.nativeEvent.isComposing && box.current?.contains(e.target as Node)) { e.preventDefault(); softBreak(); } }}>
      <div ref={box} className="flex flex-col gap-stack-xs">
        <Textarea label={truths ? 'موردها را بنویس یا بچسبان' : 'موردها را بنویس یا بچسبان'} rows={5} value={text} onChange={(e) => { onText(e.target.value); setDropped(new Set()); }} placeholder={'لحن ما گرم و محترمانه است\nخط قرمز: تخفیف بیش از ۲۰٪ مجاز نیست'} hint="نوع با «تصمیم: …»، «خط قرمز: …»" />
      </div>
      {hasSeveralLines(text) && <SplitChoice value={mode} onChange={(m) => { setMode(m); setDropped(new Set()); }} text={text} unit="knowledge" withOne={false} />}
      <NodePickerField label="کجا بروند؟" nodes={nodes} value={node} onChange={setNode} extra={NO_SECTION} onCreate={onCreateSection} />
      {lines.length > 0 && (
        <div className="flex flex-col gap-stack-sm" data-testid="knowledge-batch-preview">
          <p className="sr-only" aria-live="polite">{formatNumber(lines.length)} پیشنهاد</p>
          <ul className="flex flex-col gap-stack-sm">
            {lines.map((l) => (
              <li key={l.id} className="flex flex-col gap-stack-xs rounded-control border border-border-default bg-surface-raised p-inset-sm">
                <div className="flex items-start justify-between gap-inline-sm">
                  <p className="body min-w-space-0 flex-1 whitespace-pre-wrap text-text-default">{l.content}</p>
                  <IconButton icon="X" label={`برداشتن «${l.title}»`} onClick={() => setDropped((d) => new Set(d).add(l.id))} />
                </div>
                <div className="flex flex-wrap gap-inline-xs">
                  {mode === 'line' && l.id > 0 && <Button type="button" size="sm" variant="ghost" iconStart="ArrowRight" onClick={() => onText(joinToPrevious(text, l.id))}>چسباندن به قبلی</Button>}
                  {mode === 'line' && l.rest.length > 0 && canSplit(text, l.rest[l.rest.length - 1]) && <Button type="button" size="sm" variant="ghost" onClick={() => onText(splitFromPrevious(text, l.rest[l.rest.length - 1]))}>جدا کردن خط آخر</Button>}
                </div>
                <SegmentedControl label="نوع" value={kind[l.id] ?? l.type} onChange={(v) => setKind((m) => ({ ...m, [l.id]: v as ContextType }))} items={TYPES.map((t) => ({ id: t, label: kindWord(t) }))} />
                {/* words never set a kind (knowledgeGuess.ts): asked, with the words said back, one tap answers */}
                {l.ask && !kind[l.id] && (
                  <p className="body-sm flex flex-wrap items-center gap-inline-xs text-text-subtle" data-testid="kind-ask">
                    <span>«{l.ask.word}»؛ {kindWord(l.ask.type)} است؟</span>
                    <Button type="button" size="sm" variant="secondary" onClick={() => setKind((m) => ({ ...m, [l.id]: l.ask!.type }))}>{kindWord(l.ask.type)}</Button>
                  </p>
                )}
                {/* the day is seen, never set in silence: the same field and default as the single form */}
                {(kind[l.id] ?? l.type) === 'Observation' && <DateField label="کی؟" value={day[l.id] ?? todayIso()} max={todayIso()} required onValueChange={(v) => setDay((m) => ({ ...m, [l.id]: v }))} hint="روزی که این اتفاق افتاد یا دیده شد." />}
                {/* the row goes where «کجا بروند؟» says until she changes this one row: a chip, not a second field (ThoughtBatchRows) */}
                <NodePlaceChip nodes={nodes} value={lineNode[l.id] ?? node} onChange={(v) => setLineNode((m) => ({ ...m, [l.id]: v }))} extra={NO_SECTION} onCreate={onCreateSection} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

interface Props {
  open: boolean;
  onClose: () => void;
  nodes: TreeNode[];
  defaultNodeId?: string;
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
  /** false: not all of them were stored; the text stays */
  onPropose: (items: BatchProposal[]) => Promise<boolean>;
}

/** «چند دانش با هم» without an AI, on its own (the palette): paste lines → look (type and section per line) → confirm. Everything lands as a proposal. */
export const KnowledgeBatchDialog: React.FC<Props> = ({ open, onClose, nodes, defaultNodeId = '', onCreateSection, onPropose }) => {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const batch = useKnowledgeBatch(text, defaultNodeId);
  useEffect(() => { if (open) { setText(''); batch.reset(defaultNodeId); } }, [open, defaultNodeId]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    if (!batch.lines.length || busy) return;
    setBusy(true);
    try { await clearOnceSaved(() => onPropose(batch.proposals()), () => { setText(''); onClose(); }); } finally { setBusy(false); }
  };
  return (
    <Dialog
      open={open} onClose={busy ? undefined : onClose} dirty={Boolean(text.trim())} onDiscard={() => { setText(''); batch.reset(defaultNodeId); }} size="lg" activityKey="batch" title="چند مورد با هم"
      footer={<><Button variant="ghost" data-cancel disabled={busy} onClick={onClose}>انصراف</Button><Button variant="primary" loading={busy} disabled={!batch.lines.length} onClick={save}>{batch.lines.length ? `افزودن ${formatNumber(batch.lines.length)} پیشنهاد` : 'افزودن پیشنهادها'}</Button></>}
    >
      {/* Ctrl/⌘+Enter presses the one button, as in every «افزودن» */}
      <div>
        <KnowledgeBatchBody text={text} onText={setText} nodes={nodes} state={batch} onCreateSection={onCreateSection} />
      </div>
    </Dialog>
  );
};
