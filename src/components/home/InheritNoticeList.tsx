/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { inheritSentence } from '../../core/inheritNotice';
import type { InheritNotice } from '../../core/inheritNotice';
import { Button, Icon, formatNumber } from '../../ui';
import { joinNames } from '../../core/said';

interface Props {
  notices: InheritNotice[];
  /** «دیدم»: closes it (kept on this device only) */
  onSeen: (key: string) => void;
  /** go into a section (its sub-sections and their approved knowledge are listed there) */
  onOpenSection: (nodeId: string) => void;
  onOpenObject: (id: string) => void;
  /** how many to show at once (the rest are counted) */
  max?: number;
}

/**
 * The calm «این تغییر در N زیربخش هم حاکم است» news. Deliberately quiet: no warning colour, no counter anywhere, no status change —
 * it is a hint from the tree, not a verdict. One tap on «دیدم» closes it.
 */
export const InheritNoticeList: React.FC<Props> = ({ notices, onSeen, onOpenSection, onOpenObject, max = 3 }) => {
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  if (!notices.length) return null;
  const shown = all ? notices : notices.slice(0, max);
  return (
    // one section head and one row grammar on Home (§۷۶): the same title as «منتظر تو» and «نگه‌داری», hairline rows, quiet text
    // actions in the infinitive. It is still news, not a task: no counter, no warning colour, and «دیدم» closes it
    <section className="flex flex-col" aria-labelledby="home-inherit" data-testid="inherit-notices">
      <h2 id="home-inherit" className="title-3 text-text-default">به زیربخش‌ها هم رسید</h2>
      <ul className="flex flex-col divide-y divide-border-subtle">
        {shown.map((n) => (
          <li key={n.key} className="flex flex-col gap-stack-xs py-stack-sm">
            {/* sign and actions level with the sentence's first line (layout.md «تراز»): centred on a two-line block, the icon sat
                between the lines (the user, 2026-12-02) */}
            <div className="body flex flex-wrap items-start justify-between gap-inline-sm">
              <span className="flex w-full items-start gap-inline-xs text-text-default sm:w-auto sm:min-w-space-0 sm:flex-1">
                <span className="mb-lead text-icon-subtle"><Icon name="FolderTree" size="md" /></span>
                <span>{inheritSentence(n, formatNumber)}{n.everywhere ? ' (خط قرمز است و به جاهای دیگر هم می‌رسد.)' : ''}</span>
              </span>
              <span className="mb-lead flex gap-inline-xs">
                <Button size="sm" variant="ghost" aria-expanded={open === n.key} onClick={() => setOpen(open === n.key ? null : n.key)}>{open === n.key ? 'بستن' : 'دیدن جاها'}</Button>
                <Button size="sm" variant="ghost" onClick={() => onSeen(n.key)}>دیدم</Button>
              </span>
            </div>
            {open === n.key && (
              <ul className="flex flex-col gap-stack-xs ps-inset-lg">
                {n.subNodes.map((s) => (
                  <li key={s.nodeId} className="flex flex-col gap-stack-xs">
                    <span className="flex flex-wrap items-center justify-between gap-inline-sm">
                      <span className="body-sm text-text-default">«{s.label}»</span>
                      <Button size="sm" variant="ghost" onClick={() => onOpenSection(s.nodeId)}>باز کردن</Button>
                    </span>
                    {s.overlapping.length > 0 && (
                      <ul className="flex flex-col gap-stack-xs ps-inset-md">
                        {s.overlapping.map((o) => (
                          <li key={o.id} className="body-sm flex flex-wrap items-center justify-between gap-inline-sm text-text-subtle">
                            <span>«{o.title}»؛ {joinNames(o.words)} در هر دو</span>
                            <Button size="sm" variant="ghost" onClick={() => onOpenObject(o.id)}>باز کردن</Button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {/* the rest open here, in place (the same as every list on Home); sending her to the weekly review for news she can already
          see was a detour (decisions §۴۹) */}
      {notices.length > max && (
        <div><Button size="sm" variant="ghost" className="-ms-inset-md" iconEnd={all ? 'ChevronUp' : 'ChevronDown'} aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? 'کمتر' : `${formatNumber(notices.length - max)} خبر دیگر`}</Button></div>
      )}
    </section>
  );
};
