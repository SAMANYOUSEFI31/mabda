/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import type { ContextObject } from '../../types';
import { Button, Checkbox, formatNumber } from '../../ui';
import { reveal } from '../../ui/keyboard';

/** how many are on screen before «N مورد دیگر»: a request for the whole space has dozens behind it */
const FIRST = 5;
/** the server's cap on what one item rests on */
const MOST = 20;

/**
 * An item taken out of an output may rest on what the output was made from (decisions §۱۱۶). The record says which those are; whether this
 * piece rests on each is hers to say, so every box is empty and leaving them empty is an answer too.
 */
export const BasisOffer: React.FC<{ items: ContextObject[]; picked: string[]; onChange: (ids: string[]) => void; /** where the list comes from, in one sentence */ from?: string; /** opened by a press: the reader lands on the question */ focus?: boolean }> = ({ items, picked, onChange, from = 'آن خروجی از این‌ها ساخته شده بود.', focus = false }) => {
  const box = useRef<HTMLFieldSetElement>(null);
  // it opens under the pressed line: on a phone its choices would start below the edge, so the sheet's own scroll brings them in
  useEffect(() => { if (focus) { box.current?.focus({ preventScroll: true }); reveal(box.current); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [all, setAll] = useState(items.length <= FIRST + 1);
  const shown = all ? items : items.slice(0, FIRST);
  return (
    <fieldset ref={box} tabIndex={-1} className="flex flex-col gap-stack-sm" data-testid="basis-offer">
      <legend className="label mb-stack-xs text-text-default">به کدام وابسته است؟</legend>
      <p className="body-sm text-text-subtle">{from} هر کدام را بزنی، با عوض شدنش خبردار می‌شوی که این را هم دوباره ببینی.</p>
      {shown.map((o) => (
        <Checkbox key={o.id} label={o.title} checked={picked.includes(o.id)} disabled={!picked.includes(o.id) && picked.length >= MOST}
          onChange={(e) => onChange(e.target.checked ? [...picked, o.id] : picked.filter((x) => x !== o.id))} />
      ))}
      {!all && <div><Button type="button" size="sm" variant="ghost" iconStart="ChevronDown" onClick={() => setAll(true)}>{formatNumber(items.length - FIRST)} مورد دیگر</Button></div>}
    </fieldset>
  );
};
