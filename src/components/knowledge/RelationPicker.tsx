/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import type { ContextObject, TreeNode } from '../../types';
import { Button, formatNumber } from '../../ui';
import { TruthList } from '../shared/TruthList';

interface Props {
  label: string;
  hint: string;
  options: Pick<ContextObject, 'id' | 'title' | 'content' | 'nodeId'>[];
  nodes: TreeNode[];
  selected: string[];
  onChange: (ids: string[]) => void;
  titleOf: (id: string) => string;
}

/**
 * Other pieces of knowledge this one rests on / affects. The chosen ones are chips (tap to remove); «افزودن» opens the list every
 * choice of knowledge uses (TruthList, bounded inside the form): two pickers must not fill the dialog, so it opens on her tap, and
 * then nothing is hidden behind a typed word (it listed only five matches of a search).
 */
export const RelationPicker: React.FC<Props> = ({ label, hint, options, nodes, selected, onChange, titleOf }) => {
  const [open, setOpen] = useState(false);
  // it opens at the foot of a long form: what she just asked for is brought into sight, not left under the form's buttons
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) list.current?.scrollIntoView({ block: 'nearest' }); }, [open]);
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  return (
    <div className="flex flex-col gap-stack-xs" role="group" aria-label={label}>
      <span className="label text-text-default">{label}{selected.length ? ` (${formatNumber(selected.length)})` : ''}</span>
      <p className="body-sm text-text-subtle">{hint}</p>
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-inline-xs">
          {selected.map((id) => <Button personal key={id} type="button" size="sm" variant="secondary" iconEnd="X" aria-label={`برداشتن ${titleOf(id)}`} onClick={() => onChange(selected.filter((x) => x !== id))}>{titleOf(id)}</Button>)}
        </div>
      )}
      <div><Button type="button" size="sm" variant="ghost" iconStart={open ? 'ChevronUp' : 'Plus'} aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'بستن فهرست' : 'افزودن'}</Button></div>
      {open && <div ref={list}><TruthList bounded autoFocus items={options} nodes={nodes} label={label} mode="multi" selected={selected} onToggle={toggle} empty="موردی نیست." /></div>}
    </div>
  );
};
