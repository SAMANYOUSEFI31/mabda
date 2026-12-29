/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { nowDate } from '../../core/clock';
import React, { useMemo, useState } from 'react';
import { subtreeIds, labelOf } from '../../core/nodeTree';
import { isExpired } from '../../core/validity';
import type { ContextObject, TreeNode } from '../../types';
import { Alert, Button, Dialog } from '../../ui';
import { TruthList } from '../shared/TruthList';

/**
 * «دارمش»: a slot «چه چیزی کم است» names that she already wrote under ANOTHER title. A title match is never guessed (decisions
 * §۷۱: «همان نام» only when the name says more than the kind), so the binding is her explicit one-tap choice (gate 5): she picks the
 * truth, and it fills exactly this slot (`slotKey`, contextEngine.findForRequired). The section's own truths come first, as their own
 * group; every other truth is listed by its section (TruthList), none behind a search.
 */
export const GapHaveDialog: React.FC<{
  gap: { key: string; label: string; nodeId: string } | null;
  objects: ContextObject[];
  nodes: TreeNode[];
  onClose: () => void;
  onPick: (o: ContextObject) => Promise<ContextObject | undefined>;
}> = ({ gap, objects, nodes, onClose, onPick }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const { list, near } = useMemo(() => {
    if (!gap) return { list: [], near: [] as string[] };
    const now = nowDate();
    const here = new Set(subtreeIds(nodes, gap.nodeId));
    // only what the gap engine counts as an answer: a truth whose «معتبر تا» has passed is «گذشته», and picked here it left the gap open
    const all = objects.filter((o) => o.status === 'Confirmed' && !o.sample && !o.assumption && !o.slotKey && !isExpired(o, now));
    return { list: all, near: all.filter((o) => here.has(o.nodeId)).map((o) => o.id) };
  }, [gap, objects, nodes]);
  const pick = async (o: ContextObject) => {
    setBusy(o.id); setError('');
    try { const result = await onPick(o); if (!result) { setError('ثبت نشد؛ انتخابت را نگه داشتیم. دوباره امتحان کن.'); return; } onClose(); }
    catch (e) { setError(e instanceof Error ? e.message : 'ثبت نشد؛ دوباره امتحان کن.'); } finally { setBusy(null); }
  };
  return (
    <Dialog open={!!gap} onClose={busy ? undefined : () => { setError(''); onClose(); }} activityKey="gap" personal size="md" title={gap ? `«${gap.label}» را داری؟` : ''} description="موردی را که همین را می‌گوید انتخاب کن؛ از این به بعد جای خالی را پر می‌کند."
      footer={<Button variant="ghost" disabled={!!busy} data-cancel onClick={() => { setError(''); onClose(); }}>بستن</Button>}>
      <div className="flex flex-col gap-stack-md">
        {error && <Alert intent="danger">{error}</Alert>}
        {/* the section's own truths first, as their own open group (the likeliest answer, named by why); every other truth by its section */}
        <TruthList items={list} nodes={nodes} label="مبنا" mode="action" autoFocus lead={near.length ? { label: `در «${labelOf(nodes, gap?.nodeId, '')}»`, ids: near } : undefined} empty="چیزی در مبنا نیست که این‌جا بنشیند."
          action={(o) => <Button size="sm" variant="secondary" className="whitespace-nowrap" disabled={!!busy} loading={busy === o.id} aria-label={`همین است: ${o.title}`} onClick={() => void pick(list.find((x) => x.id === o.id)!)}>همین است</Button>} />
      </div>
    </Dialog>
  );
};
