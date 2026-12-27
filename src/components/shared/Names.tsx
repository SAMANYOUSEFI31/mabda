/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { formatNumber } from '../../ui';
import { joinNames, listNames } from '../../core/said';
import type { Said } from '../../core/said';

/**
 * Names said inside a sentence («در ۵ خروجی: «الف»، «ب»، «ج» و ۲ مورد دیگر»). A sentence names a few, so it stays a sentence; the
 * rest are never only counted: «و N مورد دیگر» is the way to them, and one tap says them all in place (§۷۸: a count with no way
 * to its items made her guess a word to search for). For a list of rows, show the rows (or a «نمایش بیشتر» that adds them).
 * `list`: a quiet list, not a sentence (the facts beside an item): bare names with commas only, «الف، ب، و ۲ مورد دیگر» (§۱۱۱).
 * `noun`: what the names are when they are not items of «مبنا» («۲ بخش دیگر»).
 */
export const Names: React.FC<{ names: string[]; first?: number; list?: boolean; noun?: string }> = ({ names, first = 3, list = false, noun = 'مورد' }) => {
  const [all, setAll] = useState(false);
  const shown = all || names.length <= first + 1 ? names : names.slice(0, first);
  const rest = names.length - shown.length;
  if (rest === 0) return <>{list ? listNames(shown) : joinNames(shown)}</>;
  return (
    <>
      {list ? `${listNames(shown)}، و ` : `${shown.map((n) => joinNames([n])).join('، ')} و `}<button type="button" className="mb-link" aria-expanded={false} onClick={() => setAll(true)}>{formatNumber(rest)} {noun} دیگر</button>
    </>
  );
};

/** a sentence of the engines (core/said.ts) on screen: its names through `Names` */
export const SaidText: React.FC<{ said: Said }> = ({ said }) => (
  <>{said.map((p, i) => (typeof p === 'string' ? <React.Fragment key={i}>{p}</React.Fragment> : <Names key={i} names={p.names} />))}</>
);
