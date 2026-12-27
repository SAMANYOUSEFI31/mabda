/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useId, useState } from 'react';
import { Icon, Nuqta } from '../../ui';
import type { NuqtaState } from '../../ui';

/**
 * One history, newest first (decisions §۱۲۰). Its line is the list's own edge, so it runs unbroken however many rows there are or
 * how far one is opened. (`.mb-run` of §۱۱۴ draws its line per row, because there only some rows of a list belong to the order.)
 */
export const Timeline: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <ol className="flex flex-col border-s border-border-default ps-inset-sm" aria-label={label}>{children}</ol>
);

interface RowProps {
  title: React.ReactNode;
  /** when, already in words (`whenSaid`) */
  when: string;
  state?: NuqtaState;
  /** one short line that stays in view: only where the event led (what a thought became), never a text */
  led?: React.ReactNode;
  /** the detail, asked for with a press; none: the row is only its line */
  children?: React.ReactNode;
}

/** one event, one line; the texts and the way back are inside it */
export const TimelineRow: React.FC<RowProps> = ({ title, when, state, led, children }) => {
  const [open, setOpen] = useState(false);
  const id = useId();
  const line = (
    <>
      <span className="body inline-flex min-w-space-0 flex-1 items-start gap-inline-xs text-text-default">{state && <span className="mb-lead"><Nuqta state={state} size="sm" /></span>}<span className="min-w-space-0 break-words">{title}</span></span>
      <span className="body-sm shrink-0 text-text-subtle">{when}</span>
      {/* the place of the chevron is kept on a row without one, so the dates stand under each other */}
      {children ? <Icon name={open ? 'ChevronUp' : 'ChevronDown'} size="sm" className="shrink-0 text-icon-subtle" /> : <span aria-hidden="true" className="w-space-4 shrink-0" />}
    </>
  );
  const row = 'flex min-h-touch w-full items-center gap-inline-sm px-inset-sm text-start';
  return (
    <li className="flex flex-col">
      {children
        ? <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)} className={`${row} rounded-control-sm hover:bg-bg-neutral-subtle`}>{line}</button>
        : <div className={row}>{line}</div>}
      {led && <div className="px-inset-sm pb-inset-xs">{led}</div>}
      {children && open && <div id={id} className="flex flex-col gap-stack-xs px-inset-sm pb-inset-sm pt-inset-xs">{children}</div>}
    </li>
  );
};
