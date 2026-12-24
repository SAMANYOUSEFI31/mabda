/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Tag } from '../../ui';
import { THINKING_FA, THOUGHT_KINDS } from '../../core/thoughts';
import type { ThinkingKind } from '../../core/thinkingMarkers';

/**
 * A thought's kind, which is OPTIONAL (decisions.md §۸۴): free writing is a thought with no kind, and she gives it one when she
 * wants. An optional single choice is a row of toggle chips, where none selected is a real answer and pressing the selected one
 * clears it (Material filter chips, Apple's toggle buttons). A segmented control always has one segment on, so it had to call
 * every untyped line «ایده», which claimed what she never said.
 */
export function ThoughtKindPicker({ value, onChange, label = 'نوع (اختیاری)' }: { value: ThinkingKind | null; onChange: (kind: ThinkingKind | null) => void; label?: string }) {
  return (
    <div className="flex flex-col gap-stack-xs" role="group" aria-label={label} data-testid="thought-kind">
      <span className="label text-text-default">{label}</span>
      <span className="flex flex-wrap gap-inline-xs">
        {THOUGHT_KINDS.map((k) => (
          <Tag key={k} selected={value === k} onToggle={(on) => onChange(on ? k : null)}>{THINKING_FA[k]}</Tag>
        ))}
      </span>
    </div>
  );
}
