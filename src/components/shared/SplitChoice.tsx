/**
 * «چطور جدا شود؟»: the one visible answer to how a text of several lines becomes items (src/core/typedKind.ts). The return key
 * always writes a new line; this control, not a hidden mode, decides what a line means. Shown only when there are two or more lines.
 */
import React from 'react';
import { SegmentedControl } from '../../ui';
import { hasParagraphs } from '../../core/typedKind';
import type { SplitMode } from '../../core/typedKind';

const WORDS = {
  thought: { gap: 'بین فکرها یک خط خالی بگذار (دو بار خط تازه)؛ خط‌های بی‌فاصله در یک فکر می‌مانند.' },
  knowledge: { gap: 'بین دانش‌ها یک خط خالی بگذار (دو بار خط تازه)؛ خط‌های بی‌فاصله در یک دانش می‌مانند.' },
} as const;

export const SplitChoice: React.FC<{ value: SplitMode; onChange: (m: SplitMode) => void; text: string; unit: keyof typeof WORDS; /** «چند دانش» is always several: no «یک» */ withOne?: boolean }> = ({ value, onChange, text, unit, withOne = true }) => (
  <div className="flex flex-col gap-stack-xs" data-testid="split-choice">
    <SegmentedControl
      label="چطور جدا شود؟" fullWidth="phone" value={value} onChange={(v) => onChange(v as SplitMode)}
      items={[...(withOne ? [{ id: 'one', label: unit === 'thought' ? 'یک فکر' : 'یک دانش' }] : []), { id: 'line', label: unit === 'thought' ? 'هر خط یک فکر' : 'هر خط یک دانش' }, { id: 'paragraph', label: unit === 'thought' ? 'هر بند یک فکر' : 'هر بند یک دانش' }]}
    />
    {/* what «بند» means, said where it is chosen: the blank line is the separator any keyboard types with no extra button */}
    {value === 'paragraph' && !hasParagraphs(text) && <p className="body-sm text-text-subtle">{WORDS[unit].gap}</p>}
  </div>
);
