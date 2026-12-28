/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { isStale } from '../../core/contextStatus';
import React from 'react';
import type { EffectiveItem } from '../../core/effectiveContext';
import type { TreeNode } from '../../types';
import { labelOf } from '../../core/nodeTree';
import { Badge, formatNumber } from '../../ui';
import { ClosedSection } from './ClosedSection';

/** as many as are read at a glance beside what she writes; the rest are one tap away, with their number */
const SEEN = 3;

const Line: React.FC<{ item: EffectiveItem; nodes: TreeNode[]; reason?: string }> = ({ item, nodes, reason }) => (
  <li className="flex flex-col">
    <span className="body-sm text-text-default">{item.object.content.trim() || item.object.title}</span>
    <span className="label-sm text-text-subtle">{[item.origin === 'global' ? 'همه‌جا' : labelOf(nodes, item.fromNodeId, ''), isStale(item.object) ? 'قدیمی' : ''].filter(Boolean).join('، ')}</span>
    {reason && <span className="flex flex-col items-start gap-stack-xs pt-inset-xs" data-testid="red-line-broken"><Badge intent="warning" icon="TriangleAlert">تناقض</Badge><span className="body-sm text-text-default">{reason}</span></span>}
  </li>
);

/**
 * The red lines that apply where she is writing or approving (decisions §۹۵): shown for HER to judge. It never says that nothing
 * is broken; with no red line there is nothing to show. `open`: a decision being made shows them; elsewhere one closed row.
 */
export const GoverningRedLines: React.FC<{ lines: EffectiveItem[]; nodes: TreeNode[]; open?: boolean; broken?: Array<{ constraint: { id: string }; reason: string }> }> = ({ lines, nodes, open = false, broken = [] }) => {
  if (!lines.length) return null;
  const reasonOf = (id: string) => broken.find((b) => b.constraint.id === id)?.reason;
  const ordered = [...lines].sort((a, b) => Number(!!reasonOf(b.object.id)) - Number(!!reasonOf(a.object.id)));
  const list = (items: EffectiveItem[]) => <ul className="flex flex-col gap-stack-sm">{items.map((i) => <Line key={i.object.id} item={i} nodes={nodes} reason={reasonOf(i.object.id)} />)}</ul>;
  const title = 'خط قرمزهای این‌جا';
  const shown = open ? Math.max(SEEN, broken.length) : broken.length;
  if (!shown) return <div data-testid="governing-red-lines"><ClosedSection title={title} count={lines.length}>{list(ordered)}</ClosedSection></div>;
  return (
    <section className="flex flex-col gap-stack-sm rounded-control-sm border border-border-subtle bg-surface-sunken p-inset-md" aria-label={title} data-testid="governing-red-lines">
      <h4 className="label text-text-default">{title} ({formatNumber(lines.length)})</h4>
      {list(ordered.slice(0, shown))}
      {ordered.length > shown && <ClosedSection title="بقیه" count={ordered.length - shown}>{list(ordered.slice(shown))}</ClosedSection>}
    </section>
  );
};
