/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import type { TreeNode } from '../../types';
import { childrenOf, primarySections } from '../../core/nodeTree';
import { Button, EmptyState, formatNumber } from '../../ui';

/** more main sections than this wait behind one button, so the page's own words stay in view */
const FIRST = 8;

interface Props {
  nodes: TreeNode[];
  /** the section the page is limited to: its own sub-sections are the places to start in */
  focusNodeId?: string | null;
  /** opens «افزودن» for the basis, in that section when one is given */
  onAdd: (nodeId?: string) => void;
}

/**
 * «مبنا» with no item, in the views that are drawn from ITEMS («نمای کلی»: cards and lines, «جدول»: rows). A section is neither, so
 * it is not drawn as an empty row; but it is real (a template or she made it), so it is offered here as a place to start
 * (decisions §۱۰۰). The views that are drawn from sections («ساختار», «سند») show the sections themselves and never this,
 * unless there is one section only: then there is no shape to show or to choose from.
 */
export const BasisEmpty: React.FC<Props> = ({ nodes, focusNodeId, onAdd }) => {
  const [all, setAll] = useState(false);
  const places = focusNodeId ? childrenOf(nodes, focusNodeId) : primarySections(nodes);
  const shown = all ? places : places.slice(0, FIRST);
  const action = places.length > 1 ? (
    <span className="flex flex-col items-start gap-stack-xs" role="group" aria-label="از یک بخش شروع کن" data-testid="basis-starts">
      <span className="body-sm text-text-subtle">از یک بخش شروع کن:</span>
      <span className="flex flex-wrap gap-inline-xs">
        {shown.map((n) => <Button personal key={n.id} size="sm" variant="secondary" onClick={() => onAdd(n.id)}>{n.label}</Button>)}
        {shown.length < places.length && <Button size="sm" variant="ghost" onClick={() => setAll(true)}>{formatNumber(places.length - shown.length)} بخش دیگر</Button>}
      </span>
    </span>
  ) : <Button variant="secondary" iconStart="Plus" onClick={() => onAdd(focusNodeId ?? undefined)}>افزودن</Button>;
  // one section that is empty is a part of the place, not the place: it has the words and the step, no picture (figures.md)
  if (focusNodeId) return <EmptyState title="در این بخش چیزی نیست" action={action} />;
  return <EmptyState figure="basis" title="چیزی این‌جا نیست" description="هرچه از آن مطمئنی را با «افزودن» بنویس، یا فکری را با «به مبنا» بیاور." action={action} />;
};
