/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { nowDate } from '../../core/clock';
import React, { useEffect, useMemo, useState } from 'react';
import { isExpired } from '../../core/validity';
import type { ContextObject, GeneratedDeliverable, TreeNode } from '../../types';
import { Alert, Button, Dialog, formatNumber } from '../../ui';
import { TruthList } from '../shared/TruthList';

/**
 * «وصل کردن»: an output that rests on no truth (a text she wrote herself, or an answer brought back without its request) can never be
 * told «قدیمی», so its silence promised nothing (gate 2). She names the truths it rests on, by hand (gate 5: an explicit choice,
 * never a guess); from then on it is kept in step like any other (Context Replay reads the versions saved here).
 */
export const OutputBasisDialog: React.FC<{
  output: GeneratedDeliverable | null;
  objects: ContextObject[];
  nodes: TreeNode[];
  onClose: () => void;
  onSave: (d: GeneratedDeliverable, ids: string[]) => Promise<boolean>;
}> = ({ output, objects, nodes, onClose, onSave }) => {
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // editing: it opens on the truths it rests on now (the ones already there keep the version recorded when it was made: core/outputBasis)
  const linked = useMemo(() => output?.usedContext?.map((r) => r.id) ?? [], [output]);
  const editing = linked.length > 0;
  const removed = linked.filter((id) => !picked.includes(id)).length;
  // only when ANOTHER output is opened: a data refresh under an open dialog must not undo her ticks
  const outputId = output?.id;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setPicked(linked); }, [outputId]);
  const [error, setError] = useState('');
  // the truths she can rest it on; one she already rests on stays listed (so it can be taken off) even if it has since been archived
  // or has expired. Every one is listed, grouped by its section (TruthList): none waits behind a search
  const list = useMemo(() => {
    const now = nowDate();
    return objects.filter((o) => linked.includes(o.id) || (o.status === 'Confirmed' && !o.sample && !isExpired(o, now)));
  }, [objects, linked]);
  const close = () => { setPicked([]); setError(''); onClose(); };
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const save = async () => {
    if (!output || (picked.length === 0 && !editing)) return;
    setBusy(true); setError('');
    try { if (await onSave(output, picked)) close(); else setError('ثبت نشد؛ انتخابت را نگه داشتیم. دوباره امتحان کن.'); } finally { setBusy(false); }
  };
  return (
    <Dialog open={!!output} onClose={busy ? undefined : close} size="md"
      title={output ? `«${output.title}» بر پایهٔ کدام موردهاست؟` : ''}
      activityKey="output_basis"
      description={editing ? undefined : 'از این به بعد اگر یکی از این‌ها عوض شود، این خروجی قدیمی می‌شود.'}
      footer={<>
        <Button variant="ghost" disabled={busy} data-cancel onClick={close}>بستن</Button>
        <Button variant="primary" disabled={picked.length === 0 && !editing} loading={busy} onClick={() => void save()}>{editing ? 'ذخیره' : picked.length ? `وصل کردن (${formatNumber(picked.length)})` : 'وصل کردن'}</Button>
      </>}>
      <div className="flex flex-col gap-stack-md">
        {error && <Alert intent="danger">{error}</Alert>}
        <TruthList items={list} nodes={nodes} label="مبنا" mode="multi" selected={picked} onToggle={toggle} autoFocus empty="چیزی در مبنا نداری." />
        {/* said at the moment it matters: only once a truth it rests on is taken off */}
        {removed > 0 && <p className="body-sm text-text-subtle" role="status">{removed === 1 ? 'تغییر این مورد' : 'تغییر این‌ها'} دیگر خروجی را قدیمی نمی‌کند.</p>}
      </div>
    </Dialog>
  );
};
