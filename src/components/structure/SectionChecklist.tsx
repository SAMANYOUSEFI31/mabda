/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { SectionPath } from '../../ui/SectionPath';
import React, { useId, useMemo, useState } from 'react';
import type { TreeNode } from '../../types';
import { flatten, parentChain } from '../../core/nodeTree';
import { findsAll } from '../../core/persianFold';
import { Checkbox, EmptyState, TextField } from '../../ui';

/** the same length NodePicker shows a search from: a tree this short is read at a glance */
const SEARCH_FROM = 8;

/**
 * Several sections ticked in a tree (a request's «دربارهٔ کجا؟», a saved request's sections): the many-pick twin of NodePicker, by the
 * picker rule by role (patterns.md §11, a section is picked in the tree). One list for both dialogs, so both get what the single
 * picker has: past seven sections a search that reads each section's whole path (a parent's name finds what is under it, the path
 * is shown under a match), and a section covered by a ticked parent says so. While searching, the tree's indent gives way to the path.
 */
export const SectionChecklist: React.FC<{
  nodes: TreeNode[];
  /** ticked directly */
  picked: string[];
  /** ticked through a picked parent («با بخش بالاتر») */
  covered: Set<string>;
  onToggle: (id: string, on: boolean) => void;
  testId?: string;
}> = ({ nodes, picked, covered, onToggle, testId }) => {
  const id = useId();
  const [q, setQ] = useState('');
  const flat = useMemo(() => flatten(nodes), [nodes]);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const pathOf = (n: TreeNode) => parentChain(byId, n).reverse().map((p) => p.label);
  const searching = flat.length >= SEARCH_FROM && q.trim() !== '';
  const rows = searching ? flat.filter(({ node }) => findsAll(`${pathOf(node).join(' ')} ${node.label} ${node.description ?? ''}`, q)) : flat;
  return (
    <div className="flex flex-col gap-stack-xs">
      {flat.length >= SEARCH_FROM && <TextField id={`${id}-q`} label="جستجوی بخش" iconStart="Search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="نام بخش" autoComplete="off" />}
      <div className="flex max-h-overlay-xs flex-col overflow-y-auto rounded-control border border-border-default p-inset-sm" data-testid={testId}>
        {rows.length === 0 && <EmptyState kind="filtered" title="بخشی با این نام نیست" />}
        {rows.map(({ node: n, depth }) => {
          const direct = picked.includes(n.id);
          const viaParent = covered.has(n.id);
          const path = searching ? pathOf(n) : [];
          return (
            // one equal, clearly visible step per level (capped at 4 steps on narrow viewports, matching NodePicker)
            <div key={n.id} className="flex items-center justify-between gap-inline-xs" style={depth && !searching ? { paddingInlineStart: `calc(var(--space-4) * ${Math.min(depth, 4)})` } : undefined}>
              <Checkbox label={n.label} hint={path.length > 0 ? <SectionPath wrap path={path} /> : undefined} checked={direct || viaParent} disabled={viaParent} onChange={(e) => onToggle(n.id, e.target.checked)} />
              {viaParent && <span className="caption text-text-subtle">با بخش بالاتر</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
};
