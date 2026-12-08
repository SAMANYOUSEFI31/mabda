/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { STRUCTURE_REASON } from '../../core/decisionOrder';
import React from 'react';
import type { FlipFlop, WaitingDecisions } from '../../core/decisionGraph';
import { Button, Card, Icon, formatNumber } from '../../ui';

interface Props {
  /** the order of decisions (decisionGraph) */
  waiting: WaitingDecisions;
  /** decision id → waiting decisions of its sub-sections (the order hint) */
  structure?: Record<string, number>;
  flips: FlipFlop[];
  titleOf: (id: string) => string;
  onOpenObject: (id: string) => void;
  /** its own title; off under a disclosure that already says it (Home: the disclosure is the panel's head) */
  heading?: boolean;
}

/** whether the order of decisions has anything to say (the panel is not drawn otherwise; «جزئیات بیشتر» counts on it) */
export const hasDecisionOrder = (waiting: WaitingDecisions, flips: FlipFlop[]): boolean => waiting.ready.length + waiting.blocked.length + waiting.concurrent.length + flips.length > 0;

/**
 * «تصمیم‌های منتظر», Home's one disclosure (named for it, decisions.md §۷۹): the ORDER of what waits (what rests on what), the one thing no other place shows. It used to
 * be «همهٔ کارها», a second copy of the page above it (the reviews, the gaps with a second answer form, the weekly review), so one
 * thing had two places and two forms; each of those now lives once: a review and a proposal in «فکر › منتظر تو», a gap in «چه چیزی
 * کم است», the weekly review in «⋯» and, when it is due, in «منتظر تو».
 */
export const AttentionPanel: React.FC<Props> = ({ waiting, structure = {}, flips, titleOf, onOpenObject, heading = true }) => {
  const names = (ids: string[]) => ids.map((id) => `«${titleOf(id)}»`).join('، ');
  if (!hasDecisionOrder(waiting, flips)) return null;

  return (
    <Card panel className="flex flex-col gap-stack-md" aria-label="تصمیم‌های منتظر">
        <div id="waiting-decisions" className="flex flex-col gap-stack-md">
          {heading && <h2 className="title-3 text-text-default">تصمیم‌های منتظر</h2>}
          {waiting.ready.length > 0 && (
            <div className="flex flex-col gap-stack-xs">
              {/* any kind can rest on another (a fact, a red line), so the group is «ready for a yes», not «ready to decide» */}
              <span className="label text-text-default">آمادهٔ تأیید</span>
              <ul className="flex flex-col gap-stack-xs">
                {waiting.ready.map((u) => (
                  <li key={u.ids[0]} className="flex flex-wrap items-center justify-between gap-inline-sm">
                    {/* «A depends_on B» = A rests on B: what is confirmed is what IT rests on. «هرچه به آن تکیه دارد» said the opposite
                        (whatever rests on it), in Home's row and here */}
                    <span className="flex flex-col gap-stack-xs"><span className="body text-text-default">{names(u.ids)}: هرچه این بر آن تکیه دارد تأیید شده است.</span>{structure[u.ids[0]] ? <span className="body-sm text-text-subtle">{STRUCTURE_REASON}</span> : null}</span>
                    <Button size="sm" variant="ghost" onClick={() => onOpenObject(u.ids[0])}>باز کردن</Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {waiting.blocked.length > 0 && (
            <div className="flex flex-col gap-stack-xs">
              <span className="label text-text-default">بلاک‌شده</span>
              <ul className="flex flex-col gap-stack-xs">
                {waiting.blocked.map((u) => (
                  // what can be done here is on the item it waits for: «باز کردن» opens that one (no dead-end row, patterns.md)
                  <li key={u.ids[0]} className="flex flex-wrap items-center justify-between gap-inline-sm">
                    <span className="body text-text-default">{names(u.ids)} منتظر تأیید {names(u.blockedBy)} است.</span>
                    {u.blockedBy[0] && <Button size="sm" variant="ghost" aria-label={`باز کردن ${names([u.blockedBy[0]])}`} onClick={() => onOpenObject(u.blockedBy[0])}>باز کردن</Button>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {waiting.concurrent.length > 0 && (
            <div className="flex flex-col gap-stack-xs">
              <span className="label text-text-default">تصمیم همزمان</span>
              <ul className="flex flex-col gap-stack-xs">
                {waiting.concurrent.map((u) => (
                  // each one of the loop opens on its own row: the sentence asks her to read them side by side, so every one of
                  // them is reachable here (only the first was). Nothing stops confirming one first, so the copy no longer says it can't
                  <li key={u.ids.join('+')} className="flex flex-col gap-stack-xs rounded-control-sm border border-border-default bg-surface-sunken p-inset-md">
                    <span className="body-sm text-text-subtle">هرکدام بر دیگری تکیه دارد؛ کنار هم بخوانشان و با هم تصمیم بگیر.{u.blockedBy.length ? ` فعلاً منتظر ${names(u.blockedBy)} هم هستند.` : ''}</span>
                    <ul className="flex flex-col gap-stack-xs">
                      {u.ids.map((id) => (
                        <li key={id} className="flex flex-wrap items-center justify-between gap-inline-sm">
                          <span className="body text-text-default">«{titleOf(id)}»</span>
                          <Button size="sm" variant="ghost" aria-label={`باز کردن «${titleOf(id)}»`} onClick={() => onOpenObject(id)}>باز کردن</Button>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {flips.length > 0 && (
            <ul className="flex flex-col gap-stack-xs" aria-label="تصمیم‌های پرتغییر">
              {flips.map((f) => (
                <li key={f.id} className="body flex flex-wrap items-start justify-between gap-inline-sm">
                  <span className="flex items-start gap-inline-xs text-text-default">
                    <span className="mb-lead"><Icon name="TriangleAlert" size="md" className="text-icon-warning" /></span>
                    {/* `times` counts replacements AND edits made with a reason (flipFlops), so it says «عوض شده», not «جایگزین شده» */}
                    <span>«{titleOf(f.id)}» {formatNumber(f.times)} بار عوض شده؛ شاید اطلاعات کم است.</span>
                  </span>
                  <span className="mb-lead"><Button size="sm" variant="ghost" aria-label={`باز کردن «${titleOf(f.id)}»`} onClick={() => onOpenObject(f.id)}>باز کردن</Button></span>
                </li>
              ))}
            </ul>
          )}
        </div>

    </Card>
  );
};
