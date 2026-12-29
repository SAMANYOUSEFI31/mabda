/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useState } from 'react';
import type { TreeNode } from '../../types';
import { primarySections } from '../../core/nodeTree';
import { Button, List, ListItem, formatNumber } from '../../ui';
import { NodePicker } from '../structure/NodePicker';

/** more than this and the list is longer than what waits above it: the rest are in the whole tree, one press away */
const FEW = 5;

/** «بخش‌ها» on «خانه», only where there is no sidebar to hold their tree (decisions §۱۷۷) */
export const MainSections: React.FC<{ nodes: TreeNode[]; onOpen: (id: string) => void }> = ({ nodes, onOpen }) => {
  const [open, setOpen] = useState(false);
  const all = useRef<HTMLButtonElement>(null);
  const main = primarySections(nodes);
  if (main.length === 0) return null;
  return (
    <section className="flex flex-col gap-stack-xs md:hidden" aria-labelledby="home-sections" data-testid="home-sections">
      <h2 id="home-sections" className="title-3 text-text-default">بخش‌ها</h2>
      <List label="بخش‌های اصلی">
        {main.slice(0, FEW).map((n) => <ListItem key={n.id} title={n.label} chevron onClick={() => onOpen(n.id)} />)}
      </List>
      {nodes.length > Math.min(main.length, FEW) && (
        <div>
          <Button ref={all} size="sm" variant="ghost" className="-ms-inset-md" iconStart="FolderTree" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>{`همهٔ بخش‌ها (${formatNumber(nodes.length)})`}</Button>
          <NodePicker open={open} onClose={() => setOpen(false)} anchor={all} title="به کدام بخش می‌روی؟" nodes={nodes} value="" onPick={(id) => { setOpen(false); onOpen(id); }} />
        </div>
      )}
    </section>
  );
};
