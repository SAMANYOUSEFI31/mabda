/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { TreeNode } from '../../types';
import { hasSubs } from '../../core/place';
import { Checkbox } from '../../ui';
import { NodePickerField } from '../structure/NodePicker';

/** «کدام بخش؟» of a list of the whole space: her own choice there, for the time she is on that page */
export const SectionScope: React.FC<{ nodes: TreeNode[]; nodeId?: string; own?: boolean; onNodeChange: (id: string | undefined) => void; onOwnChange?: (own: boolean) => void }> = ({ nodes, nodeId, own, onNodeChange, onOwnChange }) => (
  <>
    <NodePickerField label="کدام بخش؟" nodes={nodes} value={nodeId ?? ''} onChange={(v) => onNodeChange(v || undefined)} extra={[{ value: '', label: 'همهٔ بخش‌ها' }]} />
    {hasSubs(nodes, nodeId) && onOwnChange && <Checkbox label="با زیربخش‌ها" checked={!own} onChange={(e) => onOwnChange(!e.target.checked)} />}
  </>
);
