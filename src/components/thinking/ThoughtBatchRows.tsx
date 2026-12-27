/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ThoughtKindPicker } from './ThoughtKindPicker';
import React from 'react';
import type { TreeNode } from '../../types';
import type { ThinkingKind } from '../../core/thinkingMarkers';
import type { BatchLine } from '../../core/thoughtBatch';
import type { SplitMode } from '../../core/typedKind';
import { THINKING_FA, THOUGHT_KINDS } from '../../core/thoughts';
import { joinToPrevious, splitFromPrevious, canSplit } from '../../core/batchLines';
import { clipWords } from '../../core/said';
import { Button, IconButton, SegmentedControl, formatNumber } from '../../ui';
import { NodePlaceChip } from '../structure/NodePicker';
import type { NodePickerOption } from '../structure/NodePicker';

/** what she changed per row, kept by the row's source line (BatchLine.id) */
export interface ThoughtRowEdits {
  /** a row's own kind; null = she cleared it (no kind), absent = the kind the rules read */
  kind: Record<number, ThinkingKind | null>;
  node: Record<number, string>;
  dropped: Set<number>;
}
export const NO_ROW_EDITS: ThoughtRowEdits = { kind: {}, node: {}, dropped: new Set() };

/** the rows that are saved, with her changes applied: the one place both thought dialogs read them from */
export const pickedRows = (lines: BatchLine[], edits: ThoughtRowEdits, sharedNode: string) => lines
  .filter((l) => !edits.dropped.has(l.id))
  .map((l) => ({ id: l.id, text: l.text, kind: l.id in edits.kind ? edits.kind[l.id] : l.kind, nodeId: edits.node[l.id] ?? sharedNode }));

/**
 * Several thoughts at once, ONE shape in every «افزودن فکر» (the global «افزودن ← فکر» and a section's «افزودن فکر»; the same shape
 * as «چند حقیقت»): a row per thought with its text, «برداشتن», its kind, and its place. The place is the shared «کجا بروند؟» above
 * the list until she changes one row (a small chip, not a second field under every row).
 */
export function ThoughtBatchRows({ lines, edits, onEdits, sharedNode, nodes, extra, mode, text, onText, onCreateSection }: {
  lines: BatchLine[]; edits: ThoughtRowEdits; onEdits: (e: ThoughtRowEdits) => void; sharedNode: string; nodes: TreeNode[]; extra?: NodePickerOption[];
  mode: SplitMode; text: string; onText: (t: string) => void; onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
}) {
  const shown = lines.filter((l) => !edits.dropped.has(l.id));
  return (
    <div className="flex flex-col gap-stack-sm" data-testid="thought-batch-preview">
      <p className="sr-only" aria-live="polite">{formatNumber(shown.length)} فکر</p>
      <ul className="flex flex-col gap-stack-sm" aria-label="فکرهایی که ثبت می‌شوند">
        {shown.map((l) => (
          <li key={l.id} className="flex flex-col gap-stack-xs rounded-control border border-border-default bg-surface-raised p-inset-sm">
            <div className="flex items-start justify-between gap-inline-sm">
              <p className="body min-w-space-0 flex-1 whitespace-pre-wrap text-text-default">{l.text}</p>
              <IconButton icon="X" label={`برداشتن «${clipWords(l.text, 80)}»`} onClick={() => onEdits({ ...edits, dropped: new Set(edits.dropped).add(l.id) })} />
            </div>
            {mode === 'line' && (l.id > 0 || l.rest.length > 0) && (
              <div className="flex flex-wrap gap-inline-xs">
                {l.id > 0 && <Button type="button" size="sm" variant="ghost" iconStart="ArrowRight" onClick={() => onText(joinToPrevious(text, l.id))}>چسباندن به قبلی</Button>}
                {l.rest.length > 0 && canSplit(text, l.rest[l.rest.length - 1]) && <Button type="button" size="sm" variant="ghost" onClick={() => onText(splitFromPrevious(text, l.rest[l.rest.length - 1]))}>جدا کردن خط آخر</Button>}
              </div>
            )}
            <ThoughtKindPicker label="نوع" value={l.id in edits.kind ? edits.kind[l.id] : l.kind} onChange={(v) => onEdits({ ...edits, kind: { ...edits.kind, [l.id]: v } })} />
            <NodePlaceChip nodes={nodes} value={edits.node[l.id] ?? sharedNode} extra={extra} onCreate={onCreateSection} onChange={(v) => onEdits({ ...edits, node: { ...edits.node, [l.id]: v } })} />
          </li>
        ))}
      </ul>
    </div>
  );
}
