/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useState } from 'react';
import type { TreeNode } from '../../types';
import { primarySections } from '../../core/nodeTree';
import { Button, formatNumber } from '../../ui';
import { NodePicker } from '../structure/NodePicker';

/** more than this and it is longer than what waits above it: the rest are in the whole tree, one press away */
const FEW = 6;

/** «بخش‌ها» on «خانه», only where there is no sidebar to hold their tree (decisions §۱۷۷): short, a name each, so the news under it stays near */
export const MainSections: React.FC<{ nodes: TreeNode[]; onOpen: (id: string) => void }> = ({ nodes, onOpen }) => {
  const [open, setOpen] = useState(false);
  const all = useRef<HTMLButtonElement>(null);
  const main = primarySections(nodes);
  if (main.length === 0) return null;
  return (
    <section className="flex flex-col gap-stack-xs md:hidden" aria-labelledby="home-sections" data-testid="home-sections">
      <div className="flex items-center justify-between gap-inline-sm">
        <h2 id="home-sections" className="title-3 text-text-default">بخش‌ها</h2>
        {nodes.length > Math.min(main.length, FEW) && <>
          <Button ref={all} size="sm" variant="ghost" iconStart="FolderTree" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>{`همهٔ بخش‌ها (${formatNumber(nodes.length)})`}</Button>
          <NodePicker open={open} onClose={() => setOpen(false)} anchor={all} title="به کدام بخش می‌روی؟" nodes={nodes} value="" onPick={(id) => { setOpen(false); onOpen(id); }} />
        </>}
      </div>
      <ul className="flex flex-wrap gap-inline-sm" aria-label="بخش‌های اصلی">
        {main.slice(0, FEW).map((n) => <li key={n.id}><Button personal size="sm" variant="secondary" onClick={() => onOpen(n.id)}>{n.label}</Button></li>)}
      </ul>
    </section>
  );
};
