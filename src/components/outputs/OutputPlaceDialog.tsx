/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import type { TreeNode } from '../../types';
import type { OutputPlace } from '../../core/outputPlace';
import { labelOf } from '../../core/nodeTree';
import { sameLabels } from '../../core/labels';
import { Alert, Button, Dialog } from '../../ui';
import { NodePickerField } from '../structure/NodePicker';
import { LabelField, useLabelDraft } from '../shared/LabelField';

export function OutputSectionsField({ nodes, nodeIds, onChange, onCreate, hint }: {
  nodes: TreeNode[];
  nodeIds: string[];
  onChange: (ids: string[]) => void;
  onCreate?: (label: string, parentId?: string) => Promise<string | null>;
  hint?: string;
}) {
  return (
    <div className="flex flex-col gap-stack-xs" role="group" aria-label="بخش‌ها">
      <NodePickerField label="بخش" nodes={nodes} value="" placeholder="افزودن بخش" disabledIds={new Set(nodeIds)} disabledReason="همین حالا این‌جاست" hint={hint} onCreate={onCreate}
        onChange={(v) => { if (v && !nodeIds.includes(v)) onChange([...nodeIds, v]); }} />
      {nodeIds.length > 0 && <div className="flex flex-wrap gap-inline-xs">{nodeIds.map((x) => <Button personal key={x} type="button" size="sm" variant="secondary" iconEnd="X" aria-label={`برداشتن از ${labelOf(nodes, x, x)}`} onClick={() => onChange(nodeIds.filter((y) => y !== x))}>{labelOf(nodes, x, x)}</Button>)}</div>}
    </div>
  );
}

/** «بخش و برچسب» of one output (decisions §۱۰۵): it opens on what the records say; what she changes here is hers from then on */
export const OutputPlaceDialog: React.FC<{
  title: string;
  place: OutputPlace;
  nodes: TreeNode[];
  knownLabels: string[];
  onClose: () => void;
  onSave: (choice: { nodeIds: string[]; facets: string[] }) => Promise<boolean>;
}> = ({ title, place, nodes, knownLabels, onClose, onSave }) => {
  const [nodeIds, setNodeIds] = useState(place.nodeIds);
  const labels = useLabelDraft(place.facets, knownLabels);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dirty = !sameLabels(nodeIds, place.nodeIds) || !sameLabels(labels.final(), place.facets);
  const save = async () => {
    setBusy(true); setError('');
    try { if (await onSave({ nodeIds, facets: labels.final() })) onClose(); else setError('ثبت نشد؛ انتخابت را نگه داشتیم. دوباره امتحان کن.'); } finally { setBusy(false); }
  };
  return (
    <Dialog open onClose={busy ? undefined : onClose} dirty={dirty} size="md" title="بخش و برچسب" description={`«${title}»`}
      footer={<><Button variant="ghost" data-cancel disabled={busy} onClick={onClose}>انصراف</Button><Button variant="primary" loading={busy} disabled={!dirty} onClick={() => void save()}>ذخیره</Button></>}>
      <div className="flex flex-col gap-stack-lg">
        {error && <Alert intent="danger">{error}</Alert>}
        <OutputSectionsField nodes={nodes} nodeIds={nodeIds} onChange={setNodeIds}
          hint={place.kind === 'whole' && !nodeIds.length ? 'این خروجی از کل فضا ساخته شده. اگر مال یک بخش است، انتخابش کن.' : undefined} />
        <LabelField value={labels} />
      </div>
    </Dialog>
  );
};
