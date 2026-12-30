/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import type { SessionSource, TreeNode } from '../../types';
import { LIMITS, sessionSourcesLimitMessage } from '../../core/limits';
import { sourceKey } from '../../core/workSession';
import { Alert, Button, Dialog, SegmentedControl } from '../../ui';
import { TruthList } from '../shared/TruthList';

export type SourceKind = SessionSource['kind'];
export interface SourceOption { id: string; title: string; content: string; nodeId: string; version?: number }
const KINDS: Array<{ id: SourceKind; label: string; empty: string }> = [
  { id: 'object', label: 'مبنا', empty: 'مورد تأییدشده‌ای در مبنا نیست.' },
  { id: 'note', label: 'یادداشت', empty: 'یادداشتی نیست.' },
  { id: 'thought', label: 'فکر', empty: 'فکر باز دیگری نیست.' },
  { id: 'asset', label: 'خروجی', empty: 'خروجی‌ای نیست.' },
];

/**
 * What stands beside the thought: hers to pick, from the whole space. The section the thought lives in is what she sees first, never what is
 * chosen for her. Ticks hold across the four kinds; one that was there and is gone since is not listed here, and stays until she removes it
 * from its own row.
 */
export const SourcePicker: React.FC<{
  nodes: TreeNode[];
  options: Record<SourceKind, SourceOption[]>;
  sources: SessionSource[];
  /** the section the thought lives in with its sub-sections, and its name */
  near: { label: string; nodeIds: ReadonlySet<string> };
  onClose: () => void;
  onPick: (sources: SessionSource[]) => void;
}> = ({ nodes, options, sources, near, onClose, onPick }) => {
  const [kind, setKind] = useState<SourceKind>('object');
  const [picked, setPicked] = useState(sources);
  const now = KINDS.find((k) => k.id === kind)!;
  const chosen = useMemo(() => new Set(picked.map(sourceKey)), [picked]);
  const flip = (id: string) => setPicked((l) => {
    if (l.some((s) => s.kind === kind && s.id === id)) return l.filter((s) => !(s.kind === kind && s.id === id));
    // taken off and ticked again here: the version she had comes back, not today's
    const had = sources.find((s) => s.kind === kind && s.id === id);
    const o = options[kind].find((x) => x.id === id);
    return o ? [...l, had ?? (kind === 'object' ? { kind, id, version: o.version ?? 1 } : { kind, id })] : l;
  });
  const lead = useMemo(() => ({ label: `در «${near.label}»`, ids: options[kind].filter((o) => near.nodeIds.has(o.nodeId)).map((o) => o.id) }), [near, options, kind]);
  const over = picked.length > LIMITS.sessionSources;
  const changed = picked.map(sourceKey).sort().join() !== sources.map(sourceKey).sort().join();
  return (
    <Dialog open onClose={onClose} size="lg" activityKey="session_sources" title="انتخاب منبع‌ها" description="هر چه می‌خواهی کنار این فکر جلوی چشمت باشد. جای خودشان عوض نمی‌شود." dirty={changed}
      footer={<><Button variant="ghost" data-cancel onClick={onClose}>انصراف</Button><Button variant="primary" disabled={over || !changed} onClick={() => { onPick(picked); onClose(); }}>ذخیرهٔ انتخاب</Button></>}>
      <div className="flex flex-col gap-stack-md">
        <SegmentedControl label="از کجا؟" fullWidth="phone" value={kind} onChange={(v) => setKind(v as SourceKind)} items={KINDS.map((k) => ({ id: k.id, label: k.label }))} />
        {over && <Alert intent="warning">{sessionSourcesLimitMessage()}</Alert>}
        <TruthList key={kind} mode="multi" items={options[kind]} nodes={nodes} label={now.label} empty={now.empty} ownLines={kind !== 'object'} lead={lead.ids.length ? lead : undefined}
          selected={options[kind].filter((o) => chosen.has(`${kind}:${o.id}`)).map((o) => o.id)} onToggle={flip} />
      </div>
    </Dialog>
  );
};
