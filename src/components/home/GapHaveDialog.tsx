/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import { persianFold } from '../../core/persianFold';
import { subtreeIds, labelOf } from '../../core/nodeTree';
import { isExpired } from '../../core/validity';
import type { ContextObject, TreeNode } from '../../types';
import { Alert, Button, Dialog, TextField, formatNumber } from '../../ui';

/**
 * «دارمش»: a slot «چه چیزی کم است» names that she already wrote under ANOTHER title. A title match is never guessed (decisions.md
 * §۷۱: «همان نام» only when the name says more than the kind), so the binding is her explicit one-tap choice (gate 5): she picks the
 * truth, and it fills exactly this slot (`slotKey`, contextEngine.findForRequired). The section's own truths come first.
 */
export const GapHaveDialog: React.FC<{
  gap: { key: string; label: string; nodeId: string } | null;
  objects: ContextObject[];
  nodes: TreeNode[];
  onClose: () => void;
  onPick: (o: ContextObject) => Promise<ContextObject | undefined>;
}> = ({ gap, objects, nodes, onClose, onPick }) => {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const list = useMemo(() => {
    if (!gap) return [];
    const now = new Date();
    const near = new Set(subtreeIds(nodes, gap.nodeId));
    const fq = persianFold(q.trim());
    return objects
      // only what the gap engine counts as an answer: a truth whose «معتبر تا» has passed is «گذشته», and picked here it left the gap open
      .filter((o) => o.status === 'Confirmed' && !o.sample && !o.assumption && !o.slotKey && !isExpired(o, now))
      .filter((o) => !fq || persianFold(`${o.title} ${o.content}`).includes(fq))
      .sort((a, b) => Number(near.has(b.nodeId)) - Number(near.has(a.nodeId)) || a.title.localeCompare(b.title, 'fa'));
  }, [gap, objects, nodes, q]);
  const shown = list.slice(0, 30);
  return (
    <Dialog open={!!gap} onClose={busy ? undefined : () => { setQ(''); setError(''); onClose(); }} activityKey="gap" personal size="md" title={gap ? `«${gap.label}» را داری؟` : ''} description="حقیقتی را که همین را می‌گوید انتخاب کن؛ از این به بعد جای خالی را پر می‌کند."
      footer={<Button variant="ghost" disabled={!!busy} data-cancel onClick={() => { setQ(''); setError(''); onClose(); }}>بستن</Button>}>
      <div className="flex flex-col gap-stack-md">
        {error && <Alert intent="danger">{error}</Alert>}
        <TextField aria-label="جستجو" placeholder="جستجو" value={q} onChange={(e) => setQ(e.target.value)} iconStart="Search" autoFocus />
        {shown.length === 0 ? <p className="body text-text-subtle">{q ? 'چیزی با این واژه‌ها نیست.' : 'هنوز حقیقتی نیست که این‌جا بنشیند.'}</p> : (
          <ul className="flex flex-col gap-stack-xs" aria-label="حقیقت‌ها">
            {shown.map((o) => (
              <li key={o.id} className="flex items-start justify-between gap-inline-md border-b border-border-subtle py-stack-sm">
                <span className="flex min-w-space-0 flex-col gap-stack-xs">
                  <span className="body text-text-default">{o.title}</span>
                  <span className="body-sm line-clamp-2 text-text-subtle">{labelOf(nodes, o.nodeId, '')}، {o.content}</span>
                </span>
                <Button size="sm" variant="secondary" className="shrink-0 whitespace-nowrap" disabled={!!busy} loading={busy === o.id} onClick={async () => { setBusy(o.id); setError(''); try { const result = await onPick(o); if (!result) { setError('ثبت نشد؛ انتخابت را نگه داشتیم. دوباره امتحان کن.'); return; } setQ(''); onClose(); } catch (e) { setError(e instanceof Error ? e.message : 'ثبت نشد؛ دوباره امتحان کن.'); } finally { setBusy(null); } }}>همین است</Button>
              </li>
            ))}
          </ul>
        )}
        {list.length > shown.length && <p className="body-sm text-text-subtle">{formatNumber(list.length - shown.length)} مورد دیگر؛ با جستجو پیدایش کن.</p>}
      </div>
    </Dialog>
  );
};
