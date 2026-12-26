/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Button, formatNumber } from '../../ui';

/** the one sentence of each tab, after its number */
export const ATTENTION_FA = { outputs: 'خروجی به‌روز نیست', assumptions: 'فرض وقت بازبینی دارد', truth: 'مورد یک نگاه می‌خواهد' } as const;

/**
 * What needs her IN THIS TAB, said once above the tab's own list (decisions §۱۰۹): «۲ خروجی به‌روز نیست», «۱ فرض وقت بازبینی دارد»,
 * «۳ مورد یک نگاه می‌خواهد». Pressed, the list keeps only those; each is then acted on in its own row, with what the tab knows about it.
 * It is a filter of the same list, not Home's queue brought here: no reason, no action and no second copy of a row.
 * `detail` = what the number is made of, where one word covers several states or some of it is answered elsewhere.
 * Nothing to look at, no line at all (gate 2: no «۰», no «همه‌چیز مرتب است»). While it is on it reads as a filter, with its own way out.
 */
export const AttentionFilter: React.FC<{ of: keyof typeof ATTENTION_FA; count: number; on: boolean; onToggle: () => void; testId: string; detail?: string }> = ({ of, count, on, onToggle, testId, detail }) => count === 0 ? null : (
  <div className="flex flex-wrap items-center gap-x-inline-md gap-y-stack-xs">
    <Button size="sm" variant={on ? 'secondary' : 'ghost'} className={on ? undefined : '-ms-inset-md'} iconStart="TriangleAlert" iconEnd={on ? 'X' : undefined} aria-pressed={on} data-testid={testId} onClick={onToggle}>{`${formatNumber(count)} ${ATTENTION_FA[of]}`}</Button>
    {detail && <span className="body-sm text-text-subtle" data-testid={`${testId}-detail`}>{detail}</span>}
  </div>
);
