/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { StaleAsset } from '../../core/impactEngine';
import { Icon, formatNumber } from '../../ui';

/** why an output is no longer up to date, every reason in its own words: beside its row, or once above the rows that share it */
export function StaleReasons({ reasons, hidden = false, covers }: { reasons: StaleAsset['reasons']; hidden?: boolean; /** how many of the outputs under it this is about, where others follow with their own */ covers?: number }) {
  const text = reasons.length > 1 ? <ul className="flex flex-col gap-stack-xs">{reasons.map((r, i) => <li key={i}>{r.message}</li>)}</ul> : reasons[0]?.message;
  if (hidden) return <div className="sr-only">این خروجی به‌روز نیست: {text}</div>;
  return (
    <div className="flex min-w-space-0 items-start gap-inline-xs body-sm text-text-default">
      <span className="mb-lead"><Icon name="TriangleAlert" size="sm" className="text-icon-warning" /></span>
      <div className="min-w-space-0"><span className="sr-only">به‌روز نیست: </span>{covers && <span className="label">این {formatNumber(covers)} خروجی: </span>}{text}</div>
    </div>
  );
}
