/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import type { TreeNode } from '../../types';
import { ACTS } from '../../core/itemActions';
import { Button, Dialog } from '../../ui';
import { MoveEffectNote } from './MoveEffectNote';
import type { Said } from '../../core/said';
import { NodePickerField } from '../structure/NodePicker';
import { clearOnceSaved } from '../../core/saveFlow';

/** «تغییر بخش…» of one thing (a thought, a note, a card): the same window wherever its «⋯» is (§۱۲۶). Several items at once: ArrangeBar */
export const ChangeSectionDialog: React.FC<{
  nodes: TreeNode[];
  /** where it is now */
  from: string;
  description?: string;
  /** what else the move changes (which red lines hold), said before she presses */
  effectOf?: (nodeId: string) => Said[];
  onClose: () => void;
  /** false: not moved (said in a message); the choice stays, so she can press again */
  onMove: (nodeId: string) => Promise<boolean>;
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
}> = ({ nodes, from, description, effectOf, onClose, onMove, onCreateSection }) => {
  const [to, setTo] = useState(from);
  const [busy, setBusy] = useState(false);
  const same = !to || to === from;
  const go = async () => { setBusy(true); try { await clearOnceSaved(() => onMove(to), onClose); } finally { setBusy(false); } };
  return (
    <Dialog open onClose={busy ? undefined : onClose} size="sm" title={ACTS.changeSection.label} description={description}
      footer={<><Button variant="ghost" data-cancel disabled={busy} onClick={onClose}>انصراف</Button><Button variant="primary" disabled={same} loading={busy} onClick={() => void go()}>{ACTS.changeSection.label}</Button></>}>
      <div className="flex flex-col gap-stack-md">
      <NodePickerField label="بخش" hint={same ? 'همین حالا در این بخش است؛ بخش دیگری انتخاب کن.' : undefined} nodes={nodes} value={to} onChange={setTo} onCreate={onCreateSection} />
      {effectOf && !same && nodes.some((n) => n.id === to) && <MoveEffectNote said={effectOf(to)} />}
      </div>
    </Dialog>
  );
};
