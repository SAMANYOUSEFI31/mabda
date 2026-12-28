/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, Dialog, PHONE, Popover, Tag, formatNumber, useMedia } from '../../ui';

/**
 * The ONE way a list of a page is narrowed («فکر», «خروجی‌ها», «مبنا»; decisions §۱۰۵، §۱۱۳): one control in the page's title row, «فیلترها (n)», and what
 * is on stays above the list as chips. The list owns the filters, the head owns the row, so the button is put in the head's slot
 * (`slotId`, a `PageHead` tool). The same fields open in the place that fits the device: a phone gets a sheet with «نمایش N مورد» (iOS
 * Mail, Android Gmail, Divar); a tablet or a computer gets a panel held against the button (Gmail, Linear), so the list stays in view.
 */
export const ListFilters: React.FC<{
  slotId: string;
  /** what is filtered: «فیلتر فکرها» */
  title: string;
  /** how many filters are on */
  active: number;
  /** how many rows the list shows now; absent where the view is a drawing, not a list of rows */
  shown?: number;
  onClear: () => void;
  testId: string;
  children: React.ReactNode;
}> = ({ slotId, title, active, shown, onClear, testId, children }) => {
  const phone = useMedia(PHONE);
  const [open, setOpen] = useState(false);
  // the slot is there once the head is on screen
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { setSlot(document.getElementById(slotId)); }, [slotId]);
  const label = active ? `فیلترها (${formatNumber(active)})` : 'فیلترها';
  const button = { size: 'sm', variant: active ? 'secondary' : 'ghost', iconStart: 'Filter', 'data-testid': `${testId}-filter-button` } as const;
  return (
    <>
      {slot && createPortal(phone
        ? <Button {...button} aria-haspopup="dialog" onClick={() => setOpen(true)}>{label}</Button>
        : <Popover label={title} align="end" trigger={<Button {...button}>{label}</Button>}>
            <div className="flex w-overlay-xs max-w-full flex-col gap-stack-lg p-inset-lg">{children}
              <div className="flex items-center justify-between gap-inline-sm border-t border-border-subtle pt-inset-sm">
                <span className="body-sm text-text-subtle" aria-live="polite">{shown === undefined ? '' : `${formatNumber(shown)} مورد`}</span>
                {active > 0 && <Button size="sm" variant="ghost" onClick={onClear}>پاک کردن فیلترها</Button>}
              </div>
            </div>
          </Popover>, slot)}
      {phone && <Dialog open={open} onClose={() => setOpen(false)} side size="md" title="فیلترها"
        footer={<><Button variant="primary" onClick={() => setOpen(false)}>{shown === undefined ? 'دیدن نما' : `نمایش ${formatNumber(shown)} مورد`}</Button>{active > 0 && <Button variant="ghost" onClick={onClear}>پاک کردن فیلترها</Button>}</>}>
        {children}
      </Dialog>}
    </>
  );
};

/**
 * What is on, in sight above the list it narrows, each removable on its own (Material filter chips, Gmail's search chips): a count on
 * the button alone would leave the rows that are hidden looking gone (Nielsen 1).
 */
export const ActiveFilters: React.FC<{ chips: Array<{ id: string; label: string; onRemove: () => void }>; onClear: () => void; testId: string; /** a label is on: everything that carries it, from every page, as one text (§۱۳۳) */ onRead?: () => void }> = ({ chips, onClear, testId, onRead }) => chips.length === 0 ? null : (
  <div className="flex flex-wrap items-center gap-inline-xs" role="group" aria-label="فیلترهای فعال" data-testid={`${testId}-active-filters`}>
    {chips.map((c) => <Tag key={c.id} onRemove={c.onRemove} removeLabel="برداشتن فیلتر">{c.label}</Tag>)}
    {chips.length > 1 && <Button size="sm" variant="ghost" onClick={onClear}>پاک کردن فیلترها</Button>}
    {onRead && <Button size="sm" variant="ghost" iconStart="BookOpenText" onClick={onRead}>خواندن با هم</Button>}
  </div>
);
