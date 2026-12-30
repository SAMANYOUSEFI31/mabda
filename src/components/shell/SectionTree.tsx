/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import type { TreeNode } from '../../types';
import { ancestorIds, childrenOf, primarySections } from '../../core/nodeTree';
import { IconButton, NavItem } from '../../ui';

interface Props {
  nodes: TreeNode[];
  /** the section whose page she is on */
  current?: string;
  onOpen: (id: string) => void;
}

/**
 * The sections of the space in the open sidebar (decisions §۱۷۷): the main ones, each opening its own page, with the way to the one
 * she is on unfolded. A name goes there, the chevron only unfolds: two acts, two targets. Not a destination of its own: it stands
 * under its own small heading, after the five.
 */
export const SectionTree: React.FC<Props> = ({ nodes, current, onOpen }) => {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(current ? ancestorIds(nodes, current) : []));
  // the way to where she is is always in sight; what she unfolded herself stays
  useEffect(() => { if (current) setOpen((s) => { const up = ancestorIds(nodes, current).filter((id) => !s.has(id)); return up.length ? new Set([...s, ...up]) : s; }); }, [current, nodes]);
  const main = primarySections(nodes);
  if (main.length === 0) return null;
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const list = (items: TreeNode[], nested: boolean): React.ReactNode => (
    <ul className={nested ? 'mb-sectree__sub' : 'flex flex-col'}>
      {items.map((n) => {
        const kids = childrenOf(nodes, n.id), unfolded = open.has(n.id);
        return (
          <li key={n.id}>
            <div className="mb-sectree__row">
              <NavItem personal nested label={n.label} selected={n.id === current} onClick={() => onOpen(n.id)} />
              {kids.length > 0 && <IconButton size="sm" variant="ghost" icon={unfolded ? 'ChevronUp' : 'ChevronDown'} label={`زیربخش‌های ${n.label}`} aria-expanded={unfolded} onClick={() => toggle(n.id)} />}
            </div>
            {kids.length > 0 && unfolded && list(kids, true)}
          </li>
        );
      })}
    </ul>
  );
  return (
    <nav aria-labelledby="section-tree" className="flex flex-col gap-stack-xs" data-testid="section-tree">
      <h2 id="section-tree" className="caption px-inset-md text-text-subtle">بخش‌ها</h2>
      {list(main, false)}
    </nav>
  );
};
