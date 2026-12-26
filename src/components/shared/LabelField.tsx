/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Button, TextField } from '../../ui';
import { LABELS_PER_ITEM, addLabel, labelMatches } from '../../core/labels';

export interface LabelDraft {
  labels: string[];
  draft: string;
  setLabels: React.Dispatch<React.SetStateAction<string[]>>;
  setDraft: (v: string) => void;
  /** what to save: a word typed and not yet entered counts too (she pressed «ذخیره», not Enter) */
  final: () => string[];
  known: string[];
}

export function useLabelDraft(initial: string[] | undefined, known: string[]): LabelDraft {
  const [labels, setLabels] = useState<string[]>(initial ?? []);
  const [draft, setDraft] = useState('');
  return { labels, draft, setLabels, setDraft, final: () => addLabel(labels, draft, known), known };
}

/**
 * «برچسب» (decisions §۱۰۴): one field, the same on an item of «مبنا», a thought and an output. The labels she already uses are offered
 * under it, so the second use of a word is a tap and not a second spelling.
 */
export const LabelField: React.FC<{ value: LabelDraft }> = ({ value }) => {
  const { labels, draft, setLabels, setDraft, known } = value;
  const add = (raw: string) => { setLabels((l) => addLabel(l, raw, known)); setDraft(''); };
  const offered = labels.length < LABELS_PER_ITEM ? known.filter((f) => !labels.includes(f) && labelMatches(f, draft)) : [];
  return (
    <div className="flex flex-col gap-stack-xs" role="group" aria-label="برچسب‌ها" data-testid="label-field">
      <TextField label="برچسب (اختیاری)" personal value={draft} onChange={(e) => setDraft(e.target.value)} disabled={labels.length >= LABELS_PER_ITEM}
        onKeyDown={(e) => { if (draft.trim() && (e.key === 'Enter' || e.key === ',' || e.key === '،') && !e.ctrlKey && !e.metaKey) { e.preventDefault(); add(draft); } }}
        hint="چیزهایی را که در چند بخش پخش‌اند زیر یک نام جمع می‌کند، مثل «نوروز». بعد از هر برچسب Enter بزن." />
      {labels.length > 0 && <div className="flex flex-wrap gap-inline-xs">{labels.map((f) => <Button personal key={f} type="button" size="sm" variant="secondary" iconEnd="X" aria-label={`برداشتن برچسب ${f}`} onClick={() => setLabels((l) => l.filter((x) => x !== f))}>{f}</Button>)}</div>}
      {offered.length > 0 && <div className="flex flex-wrap items-center gap-inline-xs"><span className="caption text-text-subtle">برچسب‌هایی که داری:</span>{offered.map((f) => <Button personal key={f} type="button" size="sm" variant="ghost" onClick={() => add(f)}>{f}</Button>)}</div>}
    </div>
  );
};
