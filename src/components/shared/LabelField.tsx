/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Button, TextField } from '../../ui';
import { LABELS_PER_ITEM, addLabel, cleanLabel, labelMatches } from '../../core/labels';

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
 * «برچسب» (decisions §۱۰۵): one field, the same on an item of «مبنا», a thought and an output. The labels she already uses are offered
 * under it, so the second use of a word is a tap and not a second spelling.
 */
export const LabelField: React.FC<{ value: LabelDraft; /** labelling is all this form does: nothing here is «اختیاری» */ alone?: boolean }> = ({ value, alone }) => {
  const { labels, draft, setLabels, setDraft, known } = value;
  const add = (raw: string) => { setLabels((l) => addLabel(l, raw, known)); setDraft(''); };
  // a comma ends a label however it came: a phone keyboard often reports no key for it, and a pasted list has several
  const type = (v: string) => {
    const parts = v.split(/[,،\n]/);
    const rest = parts.pop() ?? '';
    if (parts.length) setLabels((l) => parts.reduce((acc, x) => addLabel(acc, x, known), l));
    setDraft(rest);
  };
  const offered = labels.length < LABELS_PER_ITEM ? known.filter((f) => !labels.includes(f) && labelMatches(f, draft)) : [];
  return (
    <div className="flex flex-col gap-stack-xs" role="group" aria-label="برچسب‌ها" data-testid="label-field">
      <TextField label={alone ? 'برچسب' : 'برچسب (اختیاری)'} personal value={draft} onChange={(e) => type(e.target.value)} disabled={labels.length >= LABELS_PER_ITEM}
        onKeyDown={(e) => { if (draft.trim() && e.key === 'Enter' && !e.nativeEvent.isComposing && !e.ctrlKey && !e.metaKey) { e.preventDefault(); add(draft); } }}
        hint="چیزهایی را که در چند بخش پخش‌اند زیر یک نام جمع می‌کند، مثل «نوروز»." />
      {/* the way to a second label that needs no key named: it is there while something is typed. «ذخیره» alone keeps the typed word too (`final`) */}
      {draft.trim() && <div><Button personal type="button" size="sm" variant="secondary" iconStart="Plus" data-testid="label-add" onClick={() => add(draft)}>{`افزودن «${cleanLabel(draft)}»`}</Button></div>}
      {labels.length > 0 && <div className="flex flex-wrap gap-inline-xs">{labels.map((f) => <Button personal key={f} type="button" size="sm" variant="secondary" iconEnd="X" aria-label={`برداشتن برچسب ${f}`} onClick={() => setLabels((l) => l.filter((x) => x !== f))}>{f}</Button>)}</div>}
      {offered.length > 0 && <div className="flex flex-wrap items-center gap-inline-xs"><span className="caption text-text-subtle">برچسب‌هایی که داری:</span>{offered.map((f) => <Button personal key={f} type="button" size="sm" variant="ghost" onClick={() => add(f)}>{f}</Button>)}</div>}
    </div>
  );
};
