/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * «وصل کردن» from «منتظر تو»: a number made before monitoring moved onto truths goes onto a truth the person already has (the
 * ones whose title is like the number's name first), or onto a new truth with its name. Mabda never picks for her (audit, PR #91:
 * opening only a new truth duplicated «موجودی صندوق اضطراری» in the life sample).
 */

import React, { useMemo, useState } from 'react';
import type { ContextObject, Metric } from '../../types';
import { linkCandidates, linkDefault } from '../../core/metrics';
import type { TreeNode } from '../../types';
import { Button, Dialog } from '../../ui';
import { TruthList } from '../shared/TruthList';

interface Props {
  metric: Metric | null;
  metrics: Metric[];
  objects: ContextObject[];
  nodes: TreeNode[];
  onClose: () => void;
  /** onto an existing truth (with every number) */
  onLink: (metricId: string, objectId: string) => Promise<void>;
  /** a new truth with the number's name, carrying its history; she writes and saves it */
  onNew: (metricId: string) => void;
}

export const LinkMetricDialog: React.FC<Props> = ({ metric, metrics, objects, nodes, onClose, onLink, onNew }) => {
  const candidates = useMemo(() => (metric ? linkCandidates(metric, metrics, objects) : []), [metric, metrics, objects]);
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);
  // nothing is chosen for her on a guess: only a truth named exactly like the number is ready (linkDefault)
  const value = picked || (metric ? linkDefault(metric, candidates) : '');
  if (!metric) return null;
  const like = candidates.filter((c) => c.like);
  return (
    <Dialog
      open={!!metric}
      onClose={onClose}
      size="md"
      title={`وصل کردن «${metric.name}»`}
      description="عددهایش با همهٔ تاریخچه به حقیقتی که انتخاب کنی وصل می‌شوند."
      footer={(
        <>
          {candidates.length > 0 && <Button variant="primary" disabled={!value} loading={busy} onClick={() => { setBusy(true); void onLink(metric.id, value).finally(() => setBusy(false)); }} data-testid="link-metric-existing">وصل کردن</Button>}
          {/* with nothing to pick, the new truth is the one step of this view */}
          <Button variant={candidates.length > 0 ? 'ghost' : 'primary'} onClick={() => onNew(metric.id)} data-testid="link-metric-new">حقیقت تازه</Button>
        </>
      )}
    >
      {candidates.length > 0 ? (
        // one truth, found by name or by its section, the ones named like the number first (as their own group, said why):
        // the same list as every other choice of a truth (TruthList), not a dropdown of every title
        <TruthList items={candidates.map((c) => c.object)} nodes={nodes} label="کدام حقیقت؟" mode="single" selected={value ? [value] : []} onToggle={setPicked} autoFocus
          lead={like.length ? { label: 'نامشان شبیه این عدد است', ids: like.map((c) => c.object.id) } : undefined} empty="" />
      ) : <p className="body text-text-subtle">هنوز واقعیتی بدون پایش نداری؛ حقیقت تازه‌ای با همین نام بساز.</p>}
    </Dialog>
  );
};
