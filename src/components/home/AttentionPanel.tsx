/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { STRUCTURE_REASON } from '../../core/decisionOrder';
import React from 'react';
import { openUnits } from '../../core/decisionGraph';
import type { FlipFlop, WaitingDecisions } from '../../core/decisionGraph';
import { Button, Card, Icon, formatNumber } from '../../ui';

interface Props {
  /** the order of decisions (decisionGraph): what is left, in steps */
  waiting: WaitingDecisions;
  /** decision id → waiting decisions of its sub-sections (the order hint) */
  structure?: Record<string, number>;
  flips: FlipFlop[];
  titleOf: (id: string) => string;
  onOpenObject: (id: string) => void;
  /** a concurrent unit opens as one: every member side by side, settled together (ConcurrentDecisionDialog) */
  onOpenUnit: (anyMemberId: string) => void;
  /** its own title; off under a disclosure that already says it (Home: the disclosure is the panel's head) */
  heading?: boolean;
}

/** whether the order of decisions has anything to say (the panel is not drawn otherwise; «جزئیات بیشتر» counts on it) */
export const hasDecisionOrder = (waiting: WaitingDecisions, flips: FlipFlop[]): boolean => openUnits(waiting).length + flips.length > 0;

/**
 * «تصمیم‌های منتظر», Home's one disclosure (named for it, decisions.md §۷۹): the ORDER of what waits (what rests on what), the one
 * thing no other place shows. It is drawn as the order IS (decisions.md §۸۱): steps, first what can be decided now, then what waits
 * for it, then what waits for that; a concurrent unit is one item of its step (one decision with several members), opened as one.
 * The engine computed these steps all along (planDecisions); the panel used to pour them into three buckets (ready · blocked ·
 * concurrent), so a group that waited sat beside one that did not, and «1, then 4 together, then 2 together» could not be seen.
 * Numbers appear only when there is more than one step: a number says «in this order», and one step has no order to say.
 */
export const AttentionPanel: React.FC<Props> = ({ waiting, structure = {}, flips, titleOf, onOpenObject, onOpenUnit, heading = true }) => {
  const names = (ids: string[]) => ids.map((id) => `«${titleOf(id)}»`).join('، ');
  if (!hasDecisionOrder(waiting, flips)) return null;
  const stages = waiting.stages;
  const numbered = stages.length > 1;
  // «منتظر …» says what the step's header cannot: the header «بعد از n» already names what it waits for when step n is ONE item
  // and the unit waits for nothing else (the common chain); otherwise the line names the exact items
  const waitsLine = (u: WaitingDecisions['stages'][number][number], i: number) => {
    const prev = i > 0 ? stages[i - 1] : [];
    const saidByHeader = prev.length === 1 && u.blockedBy.every((id) => prev[0].ids.includes(id));
    return u.blockedBy.length > 0 && !saidByHeader ? <span className="body-sm text-text-subtle">منتظر {names(u.blockedBy)}</span> : null;
  };

  return (
    <Card panel className="flex flex-col gap-stack-md" aria-label="تصمیم‌های منتظر">
        <div id="waiting-decisions" className="flex flex-col gap-stack-md">
          {heading && <h2 className="title-3 text-text-default">تصمیم‌های منتظر</h2>}
          {stages.length > 0 && (
            <ol className="flex flex-col gap-stack-md" aria-label="ترتیب تصمیم‌ها">
              {stages.map((stage, i) => (
                <li key={i} className="flex flex-col gap-stack-xs" data-testid="decision-stage">
                  {/* any kind can rest on another (a fact, a red line), so the step says WHEN, not «ready to decide» */}
                  <span className="label text-text-default">{numbered ? `${formatNumber(i + 1)}. ` : ''}{i === 0 ? 'الان' : `بعد از ${formatNumber(i)}`}</span>
                  {/* the rail at the inline start holds a step's items together (the margin, «نقطه، متن و حاشیه») */}
                  <ul className="flex flex-col gap-stack-xs border-s border-border-subtle ps-inset-md">
                    {stage.map((u) => (
                      u.concurrent ? (
                        <li key={u.ids.join('+')} className="flex flex-wrap items-center justify-between gap-inline-sm rounded-control-sm border border-border-default bg-surface-sunken p-inset-md" data-testid="concurrent-unit">
                          <span className="flex min-w-space-0 flex-1 flex-col gap-stack-xs">
                            <span className="label-sm text-text-subtle">تصمیم همزمان</span>
                            <span className="body text-text-default">{names(u.ids)}</span>
                            {waitsLine(u, i)}
                          </span>
                          <Button size="sm" variant="ghost" aria-label={`باز کردن تصمیم همزمان ${names(u.ids)}`} onClick={() => onOpenUnit(u.ids[0])}>باز کردن</Button>
                        </li>
                      ) : (
                        <li key={u.ids[0]} className="flex flex-wrap items-center justify-between gap-inline-sm">
                          <span className="flex min-w-space-0 flex-1 flex-col gap-stack-xs">
                            <span className="body text-text-default">{names(u.ids)}</span>
                            {waitsLine(u, i)}
                            {structure[u.ids[0]] ? <span className="body-sm text-text-subtle">{STRUCTURE_REASON}</span> : null}
                          </span>
                          <Button size="sm" variant="ghost" aria-label={`باز کردن ${names(u.ids)}`} onClick={() => onOpenObject(u.ids[0])}>باز کردن</Button>
                        </li>
                      )
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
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
