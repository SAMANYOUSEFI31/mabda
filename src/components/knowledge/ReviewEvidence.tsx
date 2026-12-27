/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { ContextChange, ContextObject } from '../../types';
import { dependencyChange, reviewReason } from '../../core/decisionGraph';
import type { ReviewNeed } from '../../core/decisionGraph';
import { BeforeAfter } from '../shared/BeforeAfter';

interface Props {
  need: ReviewNeed;
  /** every object, replaced ones too (what replaced a dependency is read from here) */
  objects: ContextObject[];
  changes: Array<Pick<ContextChange, 'objectId' | 'kind' | 'at' | 'after'> & { before?: ContextChange['before'] }>;
  titleOf: (id: string) => string;
}

/**
 * Why a truth is «قدیمی», from the evidence only (decisionGraph.needsReview / dependencyChange), the same in «فکر › قدیمی‌ها» and
 * in the truth's own form. Each changed dependency is ONE inset block: the sentence that names it and that this rests on it, and
 * under it that dependency's own before/after. The block is set off from the card (sunken, its own edge) so the difference reads as
 * the other item's change, never as a new text for this one (that is «پیش‌نویس‌ها», a draft of THIS item, which shows its diff bare).
 * A mark with no dependency (older data) says only the reason it was given, or that it was marked.
 */
export const ReviewEvidence: React.FC<Props> = ({ need, objects, changes, titleOf }) => {
  const deps = [...new Set(need.changedDependencies.map((d) => d.id))];
  if (!deps.length) return <p className="body-sm text-text-default">{reviewReason(need, titleOf)}</p>;
  return (
    <div className="flex flex-col gap-stack-xs">
      {deps.map((id) => {
        const c = need.baseline ? dependencyChange(id, need.baseline, changes, objects) : undefined;
        const one: ReviewNeed = { ...need, changedDependencies: need.changedDependencies.filter((d) => d.id === id), marked: undefined };
        return (
          <div key={id} className="flex flex-col gap-stack-xs rounded-control-sm border border-border-subtle bg-surface-sunken p-inset-md" data-testid="review-change">
            <p className="body-sm text-text-default">{reviewReason(one, titleOf)}</p>
            {/* a change that already happened to ANOTHER item: «قبلاً / حالا», never «بعد» (beside «هنوز درست است» it read as "after you press") */}
            {c && <BeforeAfter before={c.before} after={c.after} labels={['قبلاً', 'حالا']} />}
          </div>
        );
      })}
      {need.marked?.reason && <p className="body-sm text-text-subtle">{need.marked.reason}</p>}
    </div>
  );
};
