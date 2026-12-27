/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { ContextObject, ContextStatus, ContextType } from '../../types';
import { filterOn, truthFilterChoices } from '../../core/truthFilter';
import type { TruthFilter } from '../../core/truthFilter';
import { CONTEXT_STATUS_OPTIONS, CONTEXT_TYPE_OPTIONS, Select, formatNumber } from '../../ui';
import { ActiveFilters, ListFilters } from '../shared/ListFilters';

export const TRUTH_FILTER_SLOT = 'truth-filter-slot';
const TYPES = CONTEXT_TYPE_OPTIONS.map((o) => o.value), STATES = CONTEXT_STATUS_OPTIONS.map((o) => o.value);
const typeFa = (t: ContextType) => CONTEXT_TYPE_OPTIONS.find((o) => o.value === t)!.label;
const stateFa = (s: ContextStatus) => CONTEXT_STATUS_OPTIONS.find((o) => o.value === s)!.label;

/** the filter in words, the same on the chips, on the map and at the head of a narrowed document */
export const filterWords = (f: TruthFilter): string[] => [
  ...(f.label ? [`برچسب: ${f.label}`] : []), ...(f.type ? [`نوع: ${typeFa(f.type)}`] : []), ...(f.state ? [`وضعیت: ${stateFa(f.state)}`] : []),
];

/**
 * «فیلترها» of «مبنا» (decisions §۱۱۳): the same control, chips and shape as «فکر» and «خروجی‌ها», one for the four views. It was the
 * table's own three selects, forgotten on the way to «سند», so a label could gather things in a table and nowhere they are read.
 * Nothing to tell apart (one item, one kind, no label) = no control.
 */
export const TruthFilters: React.FC<{
  /** what the view could show, before narrowing */
  objects: ContextObject[];
  reviews?: { has: (id: string) => boolean };
  value: TruthFilter;
  onChange: (f: TruthFilter) => void;
  /** how many the view shows now; the map draws by its own options, so it gives no number */
  shown?: number;
  onRead: (label: string) => void;
}> = ({ objects, reviews, value, onChange, shown, onRead }) => {
  const c = truthFilterChoices(objects, value, reviews, { types: TYPES, states: STATES });
  const on = filterOn(value);
  if (!on && (objects.length < 2 || !(c.types.length || c.states.length || c.labels.length))) return null;
  const clear = () => onChange({});
  const set = (key: keyof TruthFilter) => (e: React.ChangeEvent<HTMLSelectElement>) => onChange({ ...value, [key]: e.target.value || undefined });
  const options = <T extends string>(all: string, choices: Array<{ value: T; count: number }>, name: (v: T) => string) =>
    [{ value: '', label: all }, ...choices.map((x) => ({ value: x.value, label: `${name(x.value)} (${formatNumber(x.count)})` }))];
  const chips = (['label', 'type', 'state'] as const).filter((k) => value[k]).map((k) => ({ id: k, label: filterWords({ [k]: value[k] })[0], onRemove: () => onChange({ ...value, [k]: undefined }) }));
  return (
    <>
      <ListFilters slotId={TRUTH_FILTER_SLOT} title="فیلتر مبنا" active={on} shown={shown} onClear={clear} testId="truth">
        <div className="flex flex-col gap-stack-lg">
          {c.labels.length > 0 && <Select label="کدام برچسب؟" value={value.label ?? ''} onChange={set('label')} options={options('همهٔ برچسب‌ها', c.labels, (v) => v)} />}
          {c.types.length > 0 && <Select label="کدام نوع؟" value={value.type ?? ''} onChange={set('type')} options={options('همهٔ نوع‌ها', c.types, typeFa)} />}
          {c.states.length > 0 && <Select label="کدام وضعیت؟" value={value.state ?? ''} onChange={set('state')} options={options('همهٔ وضعیت‌ها', c.states, stateFa)} />}
        </div>
      </ListFilters>
      <ActiveFilters chips={chips} onClear={clear} testId="truth" onRead={value.label ? () => onRead(value.label!) : undefined} />
    </>
  );
};
