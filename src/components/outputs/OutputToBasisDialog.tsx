/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import type { ContextObject, GeneratedDeliverable } from '../../types';
import { madeFromParts, partsOf } from '../../core/outputParts';
import { markdownPlain } from '../../core/markdownPlain';
import { Button, Checkbox, Dialog, Icon, Markdown, formatNumber } from '../../ui';

/**
 * «به مبنا…» of an output (decisions §۱۱۶): which piece of it do others have to go by? The pieces stand in the order and under the headings of the
 * text. Nothing is picked for her and nothing is saved here: «ادامه» opens the form of «مبنا» with the picked words in it.
 */
export const OutputToBasisDialog: React.FC<{
  output: GeneratedDeliverable;
  objects: ContextObject[];
  onClose: () => void;
  onNext: (picked: ReadonlySet<number>) => void;
  onOpenObject: (o: ContextObject) => void;
}> = ({ output, objects, onClose, onNext, onOpenObject }) => {
  const parts = useMemo(() => partsOf(output.content), [output.content]);
  const made = useMemo(() => madeFromParts(output.id, objects), [output.id, objects]);
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const free = parts.flatMap((p, i) => (made.has(p.key) ? [] : [i]));
  const all = free.length > 0 && picked.size === free.length;
  const toggle = (i: number, on: boolean) => setPicked((cur) => { const n = new Set(cur); if (on) n.add(i); else n.delete(i); return n; });
  return (
    <Dialog open onClose={onClose} size="lg" title="چه چیزی به مبنا برود؟"
      description="آنچه بقیهٔ کارها باید با آن بخوانند، مثل برنامه یا قولی که قطعی کرده‌ای. متن خروجی همان که هست می‌ماند."
      footer={<><Button variant="ghost" data-cancel onClick={onClose}>انصراف</Button><Button variant="primary" disabled={!picked.size} onClick={() => onNext(picked)}>ادامه</Button></>}>
      <div className="flex flex-col gap-stack-md" data-testid="output-parts">
        {free.length > 1 && <Checkbox label={free.length === parts.length ? 'همهٔ متن' : `همهٔ ${formatNumber(free.length)} تکهٔ مانده`} checked={all} indeterminate={!all && picked.size > 0} onChange={() => setPicked(all ? new Set() : new Set(free))} />}
        <div className="flex flex-col gap-stack-md border-t border-border-subtle pt-inset-md">
          {parts.map((p, i) => {
            const there = made.get(p.key);
            const words = p.kind === 'table' ? <Markdown variant="output">{p.markdown}</Markdown> : <span className="whitespace-pre-wrap">{markdownPlain(p.markdown)}</span>;
            return (
              <React.Fragment key={i}>
                {p.heading && p.heading !== parts[i - 1]?.heading && <h3 className="headline text-text-default">{p.heading}</h3>}
                {there
                  ? <div className="flex items-start gap-inline-sm"><span className="mb-lead text-icon-subtle"><Icon name="BookOpen" size="md" /></span><div className="body min-w-space-0 flex-1 text-text-subtle">{words}</div><Button size="sm" variant="ghost" onClick={() => onOpenObject(there)}>در مبنا</Button></div>
                  // a table has its own scroll and its own names: it stands under its box, not inside the label that covers the words
                  : p.kind === 'table'
                    ? <div className="flex flex-col gap-stack-xs"><Checkbox label="این جدول" aria-label={p.heading ? `جدول ${p.heading}` : 'این جدول'} checked={picked.has(i)} onChange={(e) => toggle(i, e.target.checked)} />{words}</div>
                    : <Checkbox label={words} checked={picked.has(i)} onChange={(e) => toggle(i, e.target.checked)} />}
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </Dialog>
  );
};
