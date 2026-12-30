/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useId, useMemo, useState } from 'react';
import type { StaleReason } from '../../core/impactEngine';
import { staleTexts } from '../../core/staleTexts';
import type { StaleTexts } from '../../core/staleTexts';
import type { ContextChange, ContextObject, GeneratedDeliverable } from '../../types';
import { Button } from '../../ui';
import { BeforeAfter } from '../shared/BeforeAfter';

/** one change behind a «قدیمی» output in words: the text it was made from, and the one of today when there is one */
export const ChangedText: React.FC<{ texts: StaleTexts }> = ({ texts }) => texts.now === undefined
  ? <p dir="auto" className="body whitespace-pre-wrap break-words border-s border-border-default ps-inset-md text-text-default">{texts.was}</p>
  : <BeforeAfter before={texts.was} after={texts.now} labels={['قبلاً', 'حالا']} />;

/**
 * «چه عوض شده؟» under the reasons of a «قدیمی» output (decisions §۱۲۴): «هنوز درست است» is a judgement about a change, so the change can be
 * read where that button stands, as an item of «مبنا» has it (ReviewEvidence). Closed at first: one output can rest on many changes. With no
 * known text there is nothing to open, and no button promises it.
 */
export const StaleWords: React.FC<{ output: GeneratedDeliverable; reasons: StaleReason[]; objects: ContextObject[]; changes?: ContextChange[]; /** it was open when she left the page */ opened?: boolean; onOpened?: (open: boolean) => void }> = ({ output, reasons, objects, changes = [], opened = false, onOpened }) => {
  const [open, setOpen] = useState(opened);
  const id = useId();
  // two reasons can come from one change (an item, and another that rests on it): its words are shown once
  const texts = useMemo(() => {
    const all = reasons.flatMap((r) => { const t = staleTexts(r, output, objects, changes); return t ? [t] : []; });
    return all.filter((t, i) => all.findIndex((x) => x.title === t.title && x.was === t.was && x.now === t.now) === i);
  }, [output, reasons, objects, changes]);
  if (texts.length === 0) return null;
  return (
    <div className="flex flex-col gap-stack-xs" data-testid="stale-words">
      <div><Button size="sm" variant="ghost" className="-ms-inset-md" iconStart={open ? 'ChevronUp' : 'ChevronDown'} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => { setOpen(!open); onOpened?.(!open); }}>چه عوض شده؟</Button></div>
      {open && <div id={id} className="flex flex-col gap-stack-xs">
        {texts.map((t, i) => (
          <div key={i} className="flex flex-col gap-stack-xs rounded-control-sm border border-border-subtle bg-surface-sunken p-inset-md">
            <p className="label text-text-default">«{t.title}»</p>
            <ChangedText texts={t} />
          </div>
        ))}
      </div>}
    </div>
  );
};
