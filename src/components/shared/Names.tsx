/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { formatNumber } from '../../ui';
import { joinNames } from '../../core/said';
import type { Said } from '../../core/said';

/**
 * Names said inside a sentence («در ۵ خروجی: «الف»، «ب»، «ج» و ۲ مورد دیگر»). A sentence names a few, so it stays a sentence; the
 * rest are never only counted: «و N مورد دیگر» is the way to them, and one tap says them all in place (§۷۸: a count with no way
 * to its items made her guess a word to search for). For a list of rows, show the rows (or a «نمایش بیشتر» that adds them).
 */
export const Names: React.FC<{ names: string[]; first?: number; quote?: boolean }> = ({ names, first = 3, quote = true }) => {
  const [all, setAll] = useState(false);
  const q = (n: string) => (quote ? `«${n}»` : n);
  const shown = all || names.length <= first + 1 ? names : names.slice(0, first);
  const rest = names.length - shown.length;
  if (rest === 0) return <>{joinNames(shown, quote)}</>;
  return (
    <>
      {shown.map(q).join('، ')}
      {' و '}<button type="button" className="mb-link" aria-expanded={false} onClick={() => setAll(true)}>{formatNumber(rest)} مورد دیگر</button>
    </>
  );
};

/** a sentence of the engines (core/said.ts) on screen: its names through `Names` */
export const SaidText: React.FC<{ said: Said }> = ({ said }) => (
  <>{said.map((p, i) => (typeof p === 'string' ? <React.Fragment key={i}>{p}</React.Fragment> : <Names key={i} names={p.names} />))}</>
);
