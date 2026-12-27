/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import type { ContextChange, ContextObject } from '../../types';
import { ACTOR_FA, CHANGE_KIND_FA, basisChanges } from '../../core/changeLog';
import { useListReturn } from '../shared/useListReturn';
import { tehranDay } from '../../core/tehranDate';
import { Button, Dialog, ListItem, formatJalaliDate, formatNumber } from '../../ui';

interface Props {
  open: boolean;
  /** she is back from an item opened here: the list is as she left it (§۱۱۴) */
  returned?: boolean;
  onClose: () => void;
  changes: ContextChange[];
  objects: ContextObject[];
  onOpenObject: (o: ContextObject) => void;
  /** the net difference between two moments, another question than «what happened»: one step away from here */
  onCompare?: () => void;
}
const PAGE = 40;

/**
 * «تغییرهای مبنا» (decisions §۱۰۹): the list Home's «آخرین تغییرهای مبنا» is the first lines of, newest first, by day; each line opens its item,
 * where the before and after of every step are, and closing the item comes back here, to that line (§۱۱۴). «مقایسهٔ مبنا» answers another question (what the truth said then against now: ten edits
 * of one text are one difference, an edit taken back is none), so it is offered here by its own name, not in place of this list.
 */
export const ChangesDialog: React.FC<Props> = ({ open, returned = false, onClose, changes, objects, onOpenObject, onCompare }) => {
  const [shown, setShown] = useState(PAGE);
  useEffect(() => { if (open && !returned) setShown(PAGE); }, [open, returned]);
  const { host, leave } = useListReturn(open, returned);
  const rows = useMemo(() => {
    const byId = new Map(objects.map((o) => [o.id, o]));
    return basisChanges(changes, objects).map((c) => ({ c, o: byId.get(c.objectId)! }));
  }, [changes, objects]);
  const days = useMemo(() => {
    const out: Array<{ day: string; rows: typeof rows }> = [];
    for (const r of rows.slice(0, shown)) { const day = tehranDay(r.c.at); const last = out[out.length - 1]; if (last?.day === day) last.rows.push(r); else out.push({ day, rows: [r] }); }
    return out;
  }, [rows, shown]);
  return (
    <Dialog open={open} onClose={onClose} side size="md" activityKey="changes" title="تغییرهای مبنا"
      // her other edits are not missing: nothing rests on them, so they are kept with the thing itself (glossary, §۱۲۴)
      description="متن‌های قبلی فکر، یادداشت و خروجی این‌جا نیست؛ در «⋯» خودشان است."
      footer={<><Button variant="ghost" data-cancel onClick={onClose}>بستن</Button>{onCompare && <Button variant="secondary" iconStart="GitCompareArrows" onClick={() => { leave(); onCompare(); }}>مقایسهٔ مبنا</Button>}</>}>
      <div ref={host} className="flex flex-col gap-stack-lg" data-testid="all-changes">
        {rows.length === 0 && <p className="body-sm text-text-subtle">هنوز چیزی در مبنا عوض نشده است.</p>}
        {days.map((d) => (
          <section key={d.day} className="flex flex-col gap-stack-xs" aria-labelledby={`changes-${d.day}`}>
            <h3 id={`changes-${d.day}`} className="label text-text-subtle">{formatJalaliDate(d.day)}</h3>
            <ul className="flex flex-col">
              {d.rows.map(({ c, o }) => (
                <ListItem key={c.id} title={o.title} description={[CHANGE_KIND_FA[c.kind], c.actor === 'user' ? '' : ACTOR_FA[c.actor], c.reason?.trim()].filter(Boolean).join('، ')} chevron onClick={() => { leave(); onClose(); onOpenObject(o); }} />
              ))}
            </ul>
          </section>
        ))}
        {rows.length > shown && <div><Button size="sm" variant="ghost" className="-ms-inset-md" iconEnd="ChevronDown" onClick={() => setShown((n) => n + PAGE)}>{`قدیمی‌ترها (${formatNumber(rows.length - shown)})`}</Button></div>}
      </div>
    </Dialog>
  );
};
