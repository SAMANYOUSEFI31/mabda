/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { nowDate } from '../../core/clock';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ContextObject, ContextRelationship, TreeNode } from '../../types';
import { labelOf } from '../../core/nodeTree';
import { effectiveFor, overrideProblem, waitingExceptions } from '../../core/effectiveContext';
import { canSetAside } from '../../core/validity';
import type { EffectiveItem } from '../../core/effectiveContext';
import { formatJalaliDate } from '../../ui';
import { Alert, Button, Dialog, EmptyState, OriginBadge, ReachBadge, Select, StatusBadge, Textarea, TypeBadge } from '../../ui';
import { clearOnceSaved } from '../../core/saveFlow';

interface Props {
  nodeId: string | null;
  nodes: TreeNode[];
  objects: ContextObject[];
  relationships: ContextRelationship[];
  /** the item this was opened to set aside here (from its own form): its question is open at once */
  asideId?: string;
  onClose: () => void;
  /** `byId` (an object of THIS node) sets `targetId` (an object above) aside for this node and its sub-nodes */
  onOverride: (byId: string, targetId: string, reason: string) => Promise<boolean>;
  onRemoveOverride: (byId: string, targetId: string) => Promise<void>;
  onAddToNode: (nodeId: string) => void;
  onOpenObject: (o: ContextObject) => void;
}

/** «آنچه اینجا اثر دارد»: every rule and fact in force at a node — and why — with the one exception action. */
export const NodeEffectDialog: React.FC<Props> = (props) => (props.nodeId ? <Body {...props} nodeId={props.nodeId} /> : null);

const Body: React.FC<Props & { nodeId: string }> = ({ nodeId, asideId, nodes, objects, relationships, onClose, onOverride, onRemoveOverride, onAddToNode, onOpenObject }) => {
  const node = nodes.find((n) => n.id === nodeId);
  const label = (id: string) => labelOf(nodes, id, id);
  const title = (id: string) => objects.find((o) => o.id === id)?.title ?? id;
  const items = useMemo(() => effectiveFor(nodeId, objects, nodes, relationships, nowDate()), [nodeId, objects, nodes, relationships]);
  const mine = objects.filter((o) => o.nodeId === nodeId && canSetAside(o, nowDate())); // a proposal sets nothing aside until it is approved
  const asked = asideId ? items.find((i) => i.object.id === asideId) : undefined;
  const waitingBy = (targetId: string) => objects.find((o) => o.nodeId === nodeId && waitingExceptions(o, objects, nodes, relationships).some((t) => t.id === targetId));
  const [setAside, setSetAside] = useState<EffectiveItem | null>(null);
  const [by, setBy] = useState('');
  const panel = useRef<HTMLDivElement>(null);
  // the question opens under its own item, and the page goes to it (it used to open at the foot of the list, out of sight)
  useEffect(() => { panel.current?.scrollIntoView({ block: 'center' }); if (setAside) panel.current?.querySelector<HTMLElement>('select')?.focus({ preventScroll: true }); }, [setAside]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canSetAside_ = (i: EffectiveItem) => i.origin !== 'own' && (i.origin === 'inherited' || i.origin === 'global') && mine.some((m) => !overrideProblem(m, i.object, nodes));

  const start = (i: EffectiveItem) => { setSetAside(i); setBy(mine.find((m) => !overrideProblem(m, i.object, nodes))?.id ?? ''); setReason(''); setError(''); };
  useEffect(() => { if (asked && canSetAside_(asked)) start(asked); /* once, as it opens */ }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    if (!setAside || !by || !reason.trim()) return;
    setBusy(true); setError('');
    try { await clearOnceSaved(() => onOverride(by, setAside.object.id, reason.trim()), () => { setSetAside(null); setReason(''); }); }
    catch (e) { setError(e instanceof Error ? e.message : 'انجام نشد؛ دوباره.'); }
    finally { setBusy(false); }
  };
  const sections: Array<{ title: string; list: EffectiveItem[] }> = [
    { title: 'در این بخش اثر دارند', list: items.filter((i) => i.origin === 'own' || i.origin === 'inherited' || i.origin === 'global') },
    { title: 'اینجا اثر ندارند', list: items.filter((i) => i.origin === 'overridden' || i.origin === 'expired') },
  ];
  return (
    <Dialog activityKey="effect" open onClose={onClose} size="lg" title={`آنچه در «${node?.label ?? nodeId}» اثر دارد`} description="هر خروجی که از این بخش بسازی همین‌ها را به کار می‌برد." footer={<Button variant="secondary" data-cancel onClick={onClose}>بستن</Button>}>
      <div className="flex flex-col gap-stack-lg">
        {items.length === 0 && <EmptyState title="هیچ خط قرمز یا موردی روی این بخش اثر ندارد" />}
        {asked && mine.length === 0 && (asked.origin === 'inherited' || asked.origin === 'global') && (
          <div className="flex flex-col items-start gap-stack-sm rounded-control border border-border-selected p-inset-lg" data-testid="aside-needs-item">
            <p className="body text-text-default">«{asked.object.title}» این‌جا کنار می‌رود به‌خاطر چیزی که در «{node?.label}» برقرار است. اول آن را بنویس؛ بعد برمی‌گردی همین‌جا.</p>
            <Button size="sm" variant="secondary" iconStart="Plus" onClick={() => onAddToNode(nodeId)}>افزودن تصمیم</Button>
          </div>
        )}
        {sections.filter((s) => s.list.length > 0).map((sec) => (
          <section key={sec.title} className="flex flex-col gap-stack-sm" aria-label={sec.title}>
            <h3 className="title-3 text-text-default">{sec.title}</h3>
            {sec.list.map((i) => (
              <div key={i.object.id} className="flex flex-col gap-stack-xs rounded-control border border-border-default p-inset-lg">
                <div className="flex flex-wrap items-center justify-between gap-inline-sm">
                  <button type="button" className="label text-start text-text-default underline-offset-2 hover:underline" onClick={() => onOpenObject(i.object)}>{i.object.title}</button>
                  <span className="flex flex-wrap items-center gap-inline-xs">{/* «مال این بخش» only of what is registered here; the line under it names the other place */}{(i.origin !== 'own' || i.fromNodeId === nodeId) && <OriginBadge value={i.origin} />}<TypeBadge value={i.object.type} /><ReachBadge object={i.object} /><StatusBadge value={i.object.status} /></span>
                </div>
                <p className="body-sm text-text-subtle">
                  {i.fromNodeId === nodeId ? 'ثبت‌شده در همین بخش.' : `از «${label(i.fromNodeId)}»${i.origin === 'global' ? ' (همه‌جا)' : ''}.`}
                  {i.origin === 'overridden' && i.overriddenBy ? ` کنار گذاشته شد با «${title(i.overriddenBy)}».` : ''}
                  {i.origin === 'expired' && i.object.validUntil ? ` تا ${formatJalaliDate(i.object.validUntil)} معتبر بود.` : ''}
                  {i.origin !== 'expired' && i.object.validUntil ? ` معتبر تا ${formatJalaliDate(i.object.validUntil)}.` : ''}
                </p>
                <p className="body line-clamp-2 text-text-default">{i.object.content}</p>
                {canSetAside_(i) && setAside?.object.id !== i.object.id && <div><Button size="sm" variant="secondary" iconStart="Minus" onClick={() => start(i)}>کنار گذاشتن</Button></div>}
                {(i.origin === 'inherited' || i.origin === 'global') && mine.length === 0 && i.object.id !== asideId && <p className="caption text-text-subtle">برای کنار گذاشتنش اول در همین بخش یک تصمیم ثبت کن.</p>}
                {(() => { const w = i.origin === 'overridden' ? undefined : waitingBy(i.object.id); return w ? <p className="body-sm text-text-subtle">با تأیید پیشنهاد «{w.title}» این‌جا کنار می‌رود.</p> : null; })()}
                {setAside?.object.id === i.object.id && (
                  <div ref={panel} className="flex flex-col gap-stack-sm rounded-control border border-border-selected p-inset-lg" role="group" aria-label="کنار گذاشتن برای این بخش">
                    <p className="label text-text-default">«{setAside.object.title}» برای «{node?.label}» و زیربخش‌هایش کنار می‌رود. جای دیگر همچنان اثر دارد.</p>
                    <Select label="با کدام مورد این بخش؟" value={by} onChange={(e) => setBy(e.target.value)} options={mine.filter((m) => !overrideProblem(m, setAside.object, nodes)).map((m) => ({ value: m.id, label: m.title }))} />
                    <Textarea label="دلیل (لازم)" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />
                    {error && <Alert intent="danger">{error}</Alert>}
                    <div className="flex flex-wrap gap-inline-sm"><Button variant="secondary" loading={busy} disabled={!by || !reason.trim()} onClick={submit}>کنار گذاشتن</Button><Button variant="ghost" data-cancel onClick={() => setSetAside(null)}>انصراف</Button></div>
                  </div>
                )}
                {i.origin === 'overridden' && i.overriddenBy && <div><Button size="sm" variant="ghost" onClick={() => onRemoveOverride(i.overriddenBy!, i.object.id)}>برگرداندن</Button></div>}
              </div>
            ))}
          </section>
        ))}
        {mine.length === 0 && !asked && <div><Button size="sm" variant="ghost" iconStart="Plus" onClick={() => onAddToNode(nodeId)}>افزودن تصمیم</Button></div>}
      </div>
    </Dialog>
  );
};
