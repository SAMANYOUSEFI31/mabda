/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef } from 'react';
import type { ContextObject, TreeNode } from '../../types';
import { LIMITS, restsOnLimitMessage } from '../../core/limits';
import { Checkbox } from '../../ui';
import { reveal } from '../../ui/keyboard';
import { TruthList } from '../shared/TruthList';

/** as many as are read at one look. More is a search, not a look: the first few of a long list would read as the likely ones */
const AT_A_LOOK = 6;

interface Props {
  items: ContextObject[];
  nodes: TreeNode[];
  picked: string[];
  onChange: (ids: string[]) => void;
  /** where the list comes from, in one sentence */
  from?: string;
  /** opened by a press: the reader lands on the question */
  focus?: boolean;
}

/**
 * An item taken out of an output, or out of an answer, may rest on what that text was made from (decisions §۱۱۶). The record says which
 * those are; whether this item rests on each is hers to say, so nothing is ticked and leaving it so is an answer too.
 */
export const BasisOffer: React.FC<Props> = ({ items, nodes, picked, onChange, from = 'آن خروجی از این‌ها ساخته شده بود.', focus = false }) => {
  const box = useRef<HTMLFieldSetElement>(null);
  // it opens under the pressed line: on a phone its choices would start below the edge, so the sheet's own scroll brings them in
  useEffect(() => { if (focus) { box.current?.focus({ preventScroll: true }); reveal(box.current); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const full = picked.length >= LIMITS.restsOn;
  const toggle = (id: string) => { if (picked.includes(id)) onChange(picked.filter((x) => x !== id)); else if (!full) onChange([...picked, id]); };
  return (
    <fieldset ref={box} tabIndex={-1} className="flex min-w-space-0 flex-col gap-stack-sm" data-testid="basis-offer">
      <legend className="label mb-stack-xs text-text-default">به کدام وابسته است؟</legend>
      <p className="body-sm text-text-subtle">{from} هر کدام را بزنی، با عوض شدنش خبردار می‌شوی که این را هم دوباره ببینی.</p>
      {items.length <= AT_A_LOOK
        ? items.map((o) => <Checkbox key={o.id} label={o.title} checked={picked.includes(o.id)} onChange={() => toggle(o.id)} />)
        : <TruthList bounded items={items} nodes={nodes} label="به کدام وابسته است؟" mode="multi" selected={picked} onToggle={toggle} empty="موردی نیست." />}
      {full && <p className="body-sm text-text-default" role="status">{restsOnLimitMessage()}</p>}
    </fieldset>
  );
};
