/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useState } from 'react';
import type { TreeNode } from '../../types';
import { abbreviate, pathTo } from '../../core/nodeFocus';
import { Button, Icon, IconButton, Menu } from '../../ui';
import { NodePicker } from '../structure/NodePicker';

/** the way down to the section, above its title: «بخش‌ها» opens the whole tree (the one door to it on a phone), then every level above, one
 *  tap each; a long path keeps its ends and puts the middle in a menu. The section itself is the page's title, so it is not said twice */
export const SectionCrumbs: React.FC<{ nodes: TreeNode[]; nodeId: string; onOpen: (id: string) => void }> = ({ nodes, nodeId, onOpen }) => {
  const [open, setOpen] = useState(false);
  const all = useRef<HTMLButtonElement>(null);
  const { shown, hidden } = abbreviate(pathTo(nodes, nodeId).slice(0, -1), 1);
  const next = <Icon name="ChevronLeft" size="sm" className="mb-flip text-icon-subtle" />;
  return (
    <nav aria-label="مسیر بخش" className="-ms-inset-md" data-testid="section-crumbs">
      <ol className="flex flex-wrap items-center">
        <li>
          <Button ref={all} size="sm" variant="ghost" iconStart="FolderTree" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>بخش‌ها</Button>
          <NodePicker open={open} onClose={() => setOpen(false)} anchor={all} title="به کدام بخش می‌روی؟" nodes={nodes} value={nodeId} onPick={(id) => { setOpen(false); onOpen(id); }} />
        </li>
        {shown.map((c, i) => (
          <React.Fragment key={c.id}>
            {i === 1 && hidden.length > 0 && <li className="flex items-center">{next}<Menu label="بخش‌های میانی مسیر" trigger={<IconButton icon="Ellipsis" label="بخش‌های میانی مسیر" size="sm" variant="ghost" />} items={hidden.map((h) => ({ label: h.label, onSelect: () => onOpen(h.id) }))} /></li>}
            <li className="flex items-center">{next}<Button personal size="sm" variant="ghost" onClick={() => onOpen(c.id)}>{c.label}</Button></li>
          </React.Fragment>
        ))}
      </ol>
    </nav>
  );
};
