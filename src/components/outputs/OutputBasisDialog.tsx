/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { persianFold } from '../../core/persianFold';
import { labelOf } from '../../core/nodeTree';
import { isExpired } from '../../core/validity';
import type { ContextObject, GeneratedDeliverable, TreeNode } from '../../types';
import { Alert, Button, Checkbox, Dialog, TextField, formatNumber } from '../../ui';

/**
 * «وصل کردن»: an output that rests on no truth (a text she wrote herself, or an answer brought back without its request) can never be
 * told «به‌روز نیست», so its silence promised nothing (gate 2). She names the truths it rests on, by hand (gate 5: an explicit choice,
 * never a guess); from then on it is kept in step like any other (Context Replay reads the versions saved here).
 */
export const OutputBasisDialog: React.FC<{
  output: GeneratedDeliverable | null;
  objects: ContextObject[];
  nodes: TreeNode[];
  onClose: () => void;
  onSave: (d: GeneratedDeliverable, ids: string[]) => Promise<boolean>;
}> = ({ output, objects, nodes, onClose, onSave }) => {
  const [q, setQ] = useState('');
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
  const list = useMemo(() => {
    const now = new Date();
    const fq = persianFold(q.trim());
    return objects
      // one she already rests on stays listed (so it can be taken off) even if it has since been archived or has expired
      .filter((o) => linked.includes(o.id) || (o.status === 'Confirmed' && !o.sample && !isExpired(o, now)))
      .filter((o) => !fq || persianFold(`${o.title} ${o.content} ${labelOf(nodes, o.nodeId, '')}`).includes(fq))
      // the chosen ones stay on top while she searches on, so a choice never scrolls out of sight
      .sort((a, b) => Number(picked.includes(b.id)) - Number(picked.includes(a.id)) || a.title.localeCompare(b.title, 'fa'));
  }, [objects, nodes, q, picked, linked]);
  const shown = list.slice(0, 30);
  const close = () => { setQ(''); setPicked([]); setError(''); onClose(); };
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const save = async () => {
    if (!output || (picked.length === 0 && !editing)) return;
    setBusy(true); setError('');
    try { if (await onSave(output, picked)) close(); else setError('ثبت نشد؛ انتخابت را نگه داشتیم. دوباره امتحان کن.'); } finally { setBusy(false); }
  };
  return (
    <Dialog open={!!output} onClose={busy ? undefined : close} size="md"
      title={output ? `«${output.title}» بر پایهٔ کدام حقیقت‌هاست؟` : ''}
      activityKey="output_basis"
      description={editing ? undefined : 'از این به بعد اگر یکی از این‌ها عوض شود، این خروجی «به‌روز نیست» می‌شود.'}
      footer={<>
        <Button variant="ghost" disabled={busy} data-cancel onClick={close}>بستن</Button>
        <Button variant="primary" disabled={picked.length === 0 && !editing} loading={busy} onClick={() => void save()}>{editing ? 'ذخیره' : picked.length ? `وصل کردن (${formatNumber(picked.length)})` : 'وصل کردن'}</Button>
      </>}>
      <div className="flex flex-col gap-stack-md">
        {error && <Alert intent="danger">{error}</Alert>}
        <TextField aria-label="جستجو" placeholder="جستجو" value={q} onChange={(e) => setQ(e.target.value)} iconStart="Search" autoFocus />
        {shown.length === 0 ? <p className="body text-text-subtle">{q ? 'چیزی با این واژه‌ها نیست.' : 'هنوز حقیقتی نداری.'}</p> : (
          <ul className="flex flex-col" aria-label="حقیقت‌ها">
            {shown.map((o) => (
              <li key={o.id} className="border-b border-border-subtle py-stack-xs">
                <Checkbox label={o.title} hint={labelOf(nodes, o.nodeId, '') || undefined} checked={picked.includes(o.id)} onChange={() => toggle(o.id)} />
              </li>
            ))}
          </ul>
        )}
        {/* said at the moment it matters: only once a truth it rests on is taken off */}
        {removed > 0 && <p className="body-sm text-text-subtle" role="status">{removed === 1 ? 'تغییر این حقیقت' : 'تغییر این‌ها'} دیگر خروجی را «به‌روز نیست» نمی‌کند.</p>}
        {list.length > shown.length && <p className="body-sm text-text-subtle">{formatNumber(list.length - shown.length)} مورد دیگر؛ با جستجو پیدایش کن.</p>}
      </div>
    </Dialog>
  );
};
