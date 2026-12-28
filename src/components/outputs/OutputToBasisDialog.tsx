/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import type { ContextObject, GeneratedDeliverable } from '../../types';
import { madeFromParts, partsOf } from '../../core/outputParts';
import { rowCells } from '../../core/tableRow';
import type { OutputPart } from '../../core/outputParts';
import { markdownPlain } from '../../core/markdownPlain';
import { Button, Checkbox, Dialog, Icon, formatNumber } from '../../ui';

/** one row of a table, read on its own: each cell with the name of its column, so it needs no table around it on a phone */
const Row: React.FC<{ part: OutputPart }> = ({ part }) => (
  <span className="flex flex-wrap gap-x-inline-md">
    {rowCells(part.markdown).map((c, i) => (c ? <span key={i}>{part.table!.columns[i] && <span className="text-text-subtle">{markdownPlain(part.table!.columns[i])}: </span>}{markdownPlain(c)}</span> : null))}
  </span>
);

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
  const toggle = (ids: number[], on: boolean) => setPicked((cur) => { const n = new Set(cur); for (const i of ids) if (on) n.add(i); else n.delete(i); return n; });
  return (
    <Dialog open onClose={onClose} size="lg" title="چه چیزی به مبنا برود؟"
      description="آنچه بقیهٔ کارها باید با آن بخوانند، مثل برنامه یا قولی که قطعی کرده‌ای. متن خروجی همان که هست می‌ماند؛ اگر آن مورد عوض شود، این خروجی قدیمی می‌شود."
      footer={<><Button variant="ghost" data-cancel onClick={onClose}>انصراف</Button><Button variant="primary" disabled={!picked.size} onClick={() => onNext(picked)}>ادامه</Button>{picked.size > 1 && <p className="mb-dialog__foot-row body-sm text-text-default" role="status">{`${formatNumber(picked.size)} تکه با هم یک مورد می‌شوند. هر تکه‌ای که شاید جدا عوض شود، جدا ببر.`}</p>}</>}>
      <div className="flex flex-col gap-stack-md" data-testid="output-parts">
        {free.length > 1 && <Checkbox label={free.length === parts.length ? 'همهٔ متن' : `همهٔ ${formatNumber(free.length)} تکهٔ مانده`} checked={all} indeterminate={!all && picked.size > 0} onChange={() => setPicked(all ? new Set() : new Set(free))} />}
        <div className="flex flex-col gap-stack-md border-t border-border-subtle pt-inset-md">
          {parts.map((p, i) => {
            const there = made.get(p.key);
            const first = p.table && parts[i - 1]?.table?.n !== p.table.n;
            const rows = p.table ? free.filter((k) => parts[k].table?.n === p.table!.n) : [];
            const words = p.table ? <Row part={p} /> : <span className="whitespace-pre-wrap">{markdownPlain(p.markdown)}</span>;
            return (
              <React.Fragment key={i}>
                {p.heading && p.heading !== parts[i - 1]?.heading && <h3 className="headline text-text-default">{p.heading}</h3>}
                {/* the whole table in one press; its rows follow, each on its own */}
                {first && rows.length > 1 && <Checkbox label={`همهٔ ${formatNumber(rows.length)} سطر`} checked={rows.every((k) => picked.has(k))} indeterminate={rows.some((k) => picked.has(k)) && !rows.every((k) => picked.has(k))}
                  onChange={() => toggle(rows, !rows.every((k) => picked.has(k)))} />}
                {there
                  ? <div className="flex items-start gap-inline-sm"><span className="mb-lead text-icon-subtle"><Icon name="BookOpen" size="md" /></span><div className="body min-w-space-0 flex-1 text-text-subtle">{words}</div><Button size="sm" variant="ghost" onClick={() => onOpenObject(there)}>در مبنا</Button></div>
                  : <Checkbox label={words} checked={picked.has(i)} onChange={(e) => toggle([i], e.target.checked)} />}
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </Dialog>
  );
};
