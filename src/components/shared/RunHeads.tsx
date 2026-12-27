/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { RunPlace } from '../../core/decisionOrder';
import { cx, formatNumber } from '../../ui';
import { Facts } from './Facts';

/** the rule that holds the items of one run together: what stands outside it is not part of its order */
export const inRun = (place: RunPlace | undefined) => (place ? 'mb-run' : undefined);

const ELSEWHERE = 'منتظر چیزی بیرون از این فهرست';
const stepSays = (p: RunPlace): string => ({ nothing: 'اول', before: `بعد از ${formatNumber(p.step - 1)}`, elsewhere: ELSEWHERE, either: `بعد از ${formatNumber(p.step - 1)}، یا ${ELSEWHERE}` })[p.after];

interface Props {
  place?: RunPlace;
  /** the sections its items are in, said when they are several: one order can go through many sections */
  sections: string[];
}

/**
 * An order of decisions, said where they are decided, the same on Home and in «فکر» (decisions §۱۱۴). Several orders can stand in one
 * list, so each says it is one («این ۴ مورد ترتیب دارند»), counts its own steps from 1, and is held by one line at its side. Rendered
 * before the item that starts a run or a step; nothing for an item no other one here is tied to.
 */
export const RunHeads: React.FC<Props> = ({ place, sections }) => {
  if (!place) return null;
  const names = [...new Set(sections.filter(Boolean))];
  return (
    <>
      {place.startsRun && (
        <li className="flex flex-col gap-stack-xxs pt-stack-md" data-testid="decision-run">
          <span className="label text-text-default">این {formatNumber(place.size)} مورد ترتیب دارند</span>
          {names.length > 1 && <Facts sections={names} />}
        </li>
      )}
      {place.startsStep && (
        <li className={cx(inRun(place), 'label-sm pt-stack-xs text-text-subtle')} data-testid="decision-stage">
          {`${formatNumber(place.step)}. ${stepSays(place)}`}
        </li>
      )}
    </>
  );
};
