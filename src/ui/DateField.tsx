/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useId, useRef, useState } from 'react';
import { cx } from './cx.ts';
import { IconButton } from './Button.tsx';
import { Icon } from './Icon.tsx';
import { formatJalaliDate, formatNumber } from './format.ts';
import { J_MONTHS, J_WEEKDAYS, addDays, addMonths, isoToJ, monthGrid, parseJalaliInput, readTypedDay, todayIso, weekdaySat } from './jalali.ts';
import { reveal } from './keyboard';

export interface DateFieldProps {
  label: React.ReactNode;
  /** ISO `YYYY-MM-DD`, or '' for none (the value the browser's date input used to give) */
  value: string;
  /** '' = no day: emptied, or what is typed is not a day (then the field says so and the dialog's main action waits: stopAtUnreadDate) */
  onValueChange: (iso: string) => void;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  min?: string;
  max?: string;
  /** a day is always needed here: emptying the field is not an answer, and «بدون تاریخ» is not offered */
  required?: boolean;
  className?: string;
}

const inRange = (iso: string, min?: string, max?: string) => (!min || iso >= min) && (!max || iso <= max);

/**
 * A form is not saved while a date in it stands unread (decisions §۱۰۰): takes her to the first such field on screen, with its reason
 * shown, and answers true. The Dialog asks it before its main action, so no form wires it; a disclosure asks it before folding a date away.
 */
export function stopAtUnreadDate(root: Element | null | undefined): boolean {
  const el = [...(root?.querySelectorAll<HTMLInputElement>('input[data-unread]') ?? [])].find((e) => e.getClientRects().length > 0);
  if (!el) return false;
  el.focus();
  el.dispatchEvent(new Event('invalid')); // the browser's own word for «this field stopped the form»: the field shows its reason
  reveal(el.closest('.mb-field'));
  return true;
}

/**
 * The solar date field (components.md «تقویم»): she can type («۲۰ آبان»، «۱۴۰۵/۸/۲۰»، «فردا») or pick from a Saturday-first month.
 * The browser's own picker is never used: it is Gregorian and looks like nothing else here.
 * Keys in the month: arrows a day (left is the next day, as the row reads), up/down a week, PageUp/PageDown a month, Home/End the week's ends.
 */
export function DateField({ label, value, onValueChange, hint, error, min, max, required, className }: DateFieldProps) {
  const id = useId();
  const [text, setText] = useState<string | null>(null); // null = not being typed: show the formatted value
  const [left, setLeft] = useState(false); // the reason shows once she leaves the field, not at every letter
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(value || todayIso());
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const today = todayIso();

  useEffect(() => {
    if (!open) return;
    // closes on the outside CLICK, not on pointerdown: the month sits in the flow, so closing it at pointerdown moved whatever was
    // below it (the second date field's calendar button on a phone) out from under the finger, and that click opened nothing
    const onOut = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('click', onOut);
    return () => document.removeEventListener('click', onOut);
  }, [open]);
  useEffect(() => { if (open) requestAnimationFrame(() => grid.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus({ preventScroll: true })); }, [open, cursor]);
  // in the flow: bring the whole month into view once, when it opens
  useEffect(() => { if (open) requestAnimationFrame(() => reveal(grid.current?.closest('.mb-cal'))); }, [open]);

  // a day that is needed and not there stops the form too; before she has touched the field nothing is said
  const read = text === null && !(required && !value) ? null : readTypedDay(text ?? '', { today, min, max, required });
  const unread = read && 'unread' in read ? read.unread : undefined;
  // heard at every letter, so a key that saves the form (Ctrl/⌘+Enter) never saves the day from before the typing
  const type = (raw: string) => { setText(raw); setLeft(false); const r = readTypedDay(raw, { today, min, max, required }); onValueChange('iso' in r ? r.iso : ''); };
  // a day set from outside (a shortcut button beside the field) replaces what stood here unread
  useEffect(() => { if (text !== null && value && !(read && 'iso' in read && read.iso === value)) setText(null); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  // a day that was read turns into its full form; what was not read stays as she wrote it
  const leave = () => { if (text === null) return; if (unread) setLeft(true); else setText(null); };
  const pick = (iso: string) => { if (!inRange(iso, min, max)) return; onValueChange(iso); setText(null); setOpen(false); btn.current?.focus(); };
  const show = () => { setCursor(value || today); setOpen((o) => !o); };

  const j = isoToJ(cursor)!;
  const weeks = monthGrid(j.jy, j.jm);
  const move = (e: React.KeyboardEvent) => {
    const k = e.key;
    const to = k === 'ArrowLeft' ? addDays(cursor, 1) : k === 'ArrowRight' ? addDays(cursor, -1)
      : k === 'ArrowDown' ? addDays(cursor, 7) : k === 'ArrowUp' ? addDays(cursor, -7)
      : k === 'PageDown' ? addMonths(cursor, 1) : k === 'PageUp' ? addMonths(cursor, -1)
      : k === 'Home' ? addDays(cursor, -weekdaySat(cursor)) : k === 'End' ? addDays(cursor, 6 - weekdaySat(cursor)) : null;
    if (to) { e.preventDefault(); setCursor(to); return; }
    if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); btn.current?.focus(); }
  };
  const back = !!max && max <= today;
  const quick: Array<[string, string]> = back
    ? [['امروز', today], ['دیروز', addDays(today, -1)], ['پریروز', addDays(today, -2)]]
    : [['امروز', today], ['فردا', addDays(today, 1)], ['شنبه', parseJalaliInput('شنبه', today)!]];
  const shown = text ?? (value ? formatJalaliDate(`${value}T12:00:00Z`) : '');
  const err = (left ? unread : undefined) ?? (unread ? undefined : error);

  return (
    <div className={cx('mb-field', err && 'is-invalid', className)} ref={root}>
      <label htmlFor={id} className="mb-field__label label">{label}</label>
      <span className="mb-datefield">
        <input
          id={id} type="text" inputMode="text" autoComplete="off" value={shown} placeholder="مثلاً ۲۰ آبان"
          aria-invalid={err ? true : undefined} aria-describedby={err ? `${id}-err` : hint ? `${id}-hint` : undefined}
          className="mb-field__input body"
          data-unread={unread ? '' : undefined} aria-required={required || undefined}
          onChange={(e) => type(e.target.value)}
          onBlur={leave} onInvalid={() => setLeft(true)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && text !== null) { e.preventDefault(); leave(); } }}
        />
        <IconButton ref={btn} icon="CalendarDays" label="تقویم" variant="ghost" aria-expanded={open} aria-haspopup="dialog" onClick={show} />
      </span>
      {open && (
        <div role="dialog" aria-label={`تقویم ${J_MONTHS[j.jm - 1]} ${formatNumber(j.jy).replace(/٬/g, '')}`} className="mb-popover__panel mb-cal" onKeyDown={move}>
          <div className="mb-cal__head">
            <IconButton icon="ChevronRight" label="ماه قبل" size="sm" variant="ghost" onClick={() => setCursor(addMonths(cursor, -1))} />
            <span className="label" aria-live="polite">{J_MONTHS[j.jm - 1]} {formatNumber(j.jy).replace(/٬/g, '')}</span>
            <IconButton icon="ChevronLeft" label="ماه بعد" size="sm" variant="ghost" onClick={() => setCursor(addMonths(cursor, 1))} />
          </div>
          <div role="grid" ref={grid} className="mb-cal__grid">
            <div role="row" className="mb-cal__row">
              {J_WEEKDAYS.map((w, i) => <span key={w} role="columnheader" aria-label={w} className={cx('mb-cal__wd caption', i === 6 && 'is-friday')}>{w.slice(0, 1)}</span>)}
            </div>
            {weeks.map((w, wi) => (
              <div role="row" key={wi} className="mb-cal__row">
                {w.map((iso, di) => iso ? (
                  <span role="gridcell" key={iso} aria-selected={iso === value}>
                    <button
                      type="button" tabIndex={iso === cursor ? 0 : -1} disabled={!inRange(iso, min, max)}
                      aria-label={formatJalaliDate(`${iso}T12:00:00Z`)} aria-current={iso === today ? 'date' : undefined}
                      className={cx('mb-cal__day body-sm', di === 6 && 'is-friday', iso === today && 'is-today', iso === value && 'is-selected')}
                      onClick={() => pick(iso)}
                    >{formatNumber(isoToJ(iso)!.jd)}</button>
                  </span>
                ) : <span role="gridcell" key={`e${di}`} />)}
              </div>
            ))}
          </div>
          <div className="mb-cal__foot">
            {quick.map(([l, iso]) => (
              <button key={l} type="button" className="mb-cal__quick body-sm" disabled={!inRange(iso, min, max)} onClick={() => pick(iso)}>{l}</button>
            ))}
            {value && !required && <button type="button" className="mb-cal__quick body-sm" onClick={() => { onValueChange(''); setText(null); setOpen(false); btn.current?.focus(); }}><Icon name="X" size="sm" />بدون تاریخ</button>}
          </div>
        </div>
      )}
      <div className="mb-field__foot">
        {err ? <span id={`${id}-err`} className="mb-field__error body-sm"><Icon name="OctagonAlert" size="sm" />{err}</span>
          : hint ? <span id={`${id}-hint`} className="mb-field__hint body-sm">{hint}</span> : <span />}
      </div>
    </div>
  );
}
