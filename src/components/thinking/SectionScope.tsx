/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { TreeNode } from '../../types';
import { labelOf } from '../../core/nodeTree';
import { Checkbox } from '../../ui';
import { NodePickerField } from '../structure/NodePicker';

const hasSubs = (nodes: TreeNode[], id?: string) => !!id && nodes.some((n) => n.parentId === id);

/** the section filter in words. It says its reach when the section has sub-sections: «فقط X» or «X و زیربخش‌ها» (a count that opened «فقط همین
 *  بخش» and a menu's «فکر کردن» that opened the whole branch must not look the same) */
export const scopeWords = (nodes: TreeNode[], id: string, own?: boolean): string => {
  const name = labelOf(nodes, id, '');
  return hasSubs(nodes, id) ? (own ? `فقط ${name}` : `${name} و زیربخش‌ها`) : name;
};

/** «کدام بخش؟» of the filters of «فکر»: one choice for the thoughts and for the notes */
export const SectionScope: React.FC<{ nodes: TreeNode[]; nodeId?: string; own?: boolean; onNodeChange: (id: string | undefined) => void; onOwnChange?: (own: boolean) => void }> = ({ nodes, nodeId, own, onNodeChange, onOwnChange }) => (
  <>
    <NodePickerField label="کدام بخش؟" nodes={nodes} value={nodeId ?? ''} onChange={(v) => onNodeChange(v || undefined)} extra={[{ value: '', label: 'همهٔ بخش‌ها' }]} />
    {hasSubs(nodes, nodeId) && onOwnChange && <Checkbox label="با زیربخش‌ها" checked={!own} onChange={(e) => onOwnChange(!e.target.checked)} />}
  </>
);
