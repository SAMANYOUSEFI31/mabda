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
export const SectionScope: React.FC<{ nodes: TreeNode[]; nodeId?: string; own?: boolean; unsectioned?: boolean; onNodeChange: (id: string | undefined) => void; onOwnChange?: (own: boolean) => void }> = ({ nodes, nodeId, own, unsectioned, onNodeChange, onOwnChange }) => (
  <>
    <NodePickerField label="کدام بخش؟" nodes={nodes} value={nodeId === '' ? '\u0000none' : nodeId ?? ''} onChange={(v) => onNodeChange(v === '\u0000none' ? '' : v || undefined)} extra={[{ value: '', label: 'همهٔ بخش‌ها' }, ...(unsectioned || nodeId === '' ? [{ value: '\u0000none', label: 'بی‌بخش' }] : [])]} />
    {hasSubs(nodes, nodeId) && onOwnChange && <Checkbox label="با زیربخش‌ها" checked={!own} onChange={(e) => onOwnChange(!e.target.checked)} />}
  </>
);
