/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { nowDate } from '../../core/clock';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ACTS } from '../../core/itemActions';
import type { ContextObject, ContextRelationship, TreeNode } from '../../types';
import type { ArrangeItem } from '../../services/dataApi';
import { labelOf } from '../../core/nodeTree';
import { relabel, sharedLabels } from '../../core/truthFilter';
import { Button, Card, Dialog, IconButton, PHONE, formatNumber, useMedia } from '../../ui';
import { NodePicker } from '../structure/NodePicker';
import { MoveEffectNote } from '../shared/MoveEffectNote';
import { itemsMoveEffect } from '../../core/scopeMove';
import { joinNames } from '../../core/said';
import { LabelField, useLabelDraft } from '../shared/LabelField';

export type Arrange = (items: ArrangeItem[], done: string) => Promise<boolean>;

/**
 * What can be done to several items of «مبنا» at once (decisions §۱۱۳): the two means that gather and place them, «برچسب» and «بخش».
 * Kind, state and text stay one by one: each of those is an answer about what is true, and a batch would make it a reflex.
 */
export const ArrangeBar: React.FC<{
  items: ContextObject[];
  nodes: TreeNode[];
  /** the whole space: which red lines hold where, for what a move changes */
  objects: ContextObject[];
  relationships: ContextRelationship[];
  knownLabels: string[];
  onArrange: Arrange;
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
  onClear: () => void;
}> = ({ items, nodes, objects, relationships, knownLabels, onArrange, onCreateSection, onClear }) => {
  const phone = useMedia(PHONE);
  const anchor = useRef<HTMLButtonElement>(null);
  const [moving, setMoving] = useState(false);
  const [labelling, setLabelling] = useState(false);
  const seen = new Map(items.map((o) => [o.id, o.updatedAt]));
  // a chosen section that changes nothing but the place is done at once («واگرد» takes it back); one that changes which red lines hold,
  // or who gets these items, says so first
  const [target, setTarget] = useState('');
  const known = nodes.some((n) => n.id === target);
  const effect = useMemo(() => { if (!known) return null; const e = itemsMoveEffect(items, target, objects, nodes, relationships, nowDate()); return [...e.redLines, ...e.reach]; }, [known, target, items, objects, nodes, relationships]);
  const [busy, setBusy] = useState(false);
  const move = async (nodeId: string) => {
    const going = items.filter((o) => o.nodeId !== nodeId);
    if (!going.length) return;
    const name = nodes.find((n) => n.id === nodeId)?.label;
    if (await onArrange(going.map((o) => ({ id: o.id, nodeId, expectedUpdatedAt: seen.get(o.id) })), `${formatNumber(going.length)} مورد به ${name ? `«${name}»` : 'بخش تازه'} رفت.`)) onClear();
  };
  const go = async () => { setBusy(true); try { await move(target); } finally { setBusy(false); setTarget(''); } };
  const quiet = effect?.length === 0;
  useEffect(() => { if (quiet) void go(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quiet, target]);
  return (
    <>
      <Card padding="none" className="think-bar flex items-center gap-inline-sm p-inset-sm shadow-overlay" aria-label="کار با موردهای انتخاب‌شده" data-testid="arrange-bar">
        <span className="body-sm min-w-space-0 flex-1 text-text-subtle" aria-live="polite">{formatNumber(items.length)} {phone ? 'انتخاب' : 'مورد انتخاب شده'}</span>
        <Button size="sm" variant="secondary" iconStart="TagIcon" aria-label="برچسب زدن به موردهای انتخاب‌شده" onClick={() => setLabelling(true)}>برچسب زدن</Button>
        <Button ref={anchor} size="sm" variant="secondary" iconStart="Move" aria-haspopup="dialog" aria-expanded={moving} aria-label={`${ACTS.changeSection.label} موردهای انتخاب‌شده`} onClick={() => setMoving(true)}>{ACTS.changeSection.label}</Button>
        <IconButton icon="X" label="لغو انتخاب" size="sm" onClick={onClear} />
      </Card>
      <NodePicker open={moving} onClose={() => setMoving(false)} anchor={anchor} title={`${formatNumber(items.length)} مورد به کدام بخش برود؟`} nodes={nodes} value={items.every((o) => o.nodeId === items[0]?.nodeId) ? items[0]?.nodeId ?? '' : ''} onPick={(v) => { setMoving(false); setTarget(v); }} onCreate={onCreateSection} />
      {effect && effect.length > 0 && (
        <Dialog open onClose={busy ? undefined : () => setTarget('')} size="sm" title={`${formatNumber(items.filter((o) => o.nodeId !== target).length)} مورد به «${labelOf(nodes, target, '')}»`}
          footer={<><Button variant="ghost" data-cancel disabled={busy} onClick={() => setTarget('')}>انصراف</Button><Button variant="primary" loading={busy} onClick={() => void go()}>{ACTS.changeSection.label}</Button></>}>
          <div className="flex flex-col gap-stack-md">
            <MoveEffectNote said={effect} />
            <p className="body-sm text-text-subtle">هیچ خروجی‌ای با این کار «قدیمی» نمی‌شود.</p>
          </div>
        </Dialog>
      )}
      {labelling && <LabelDialog items={items} knownLabels={knownLabels} onClose={() => setLabelling(false)} onSave={async (changes, done) => {
        if (await onArrange(changes.map((c) => ({ ...c, expectedUpdatedAt: seen.get(c.id) })), done)) { setLabelling(false); onClear(); }
      }} />}
    </>
  );
};

const LabelDialog: React.FC<{ items: ContextObject[]; knownLabels: string[]; onClose: () => void; onSave: (changes: Array<{ id: string; facets: string[] }>, done: string) => Promise<void> }> = ({ items, knownLabels, onClose, onSave }) => {
  const shared = sharedLabels(items);
  const field = useLabelDraft(shared, knownLabels);
  const some = [...new Set(items.flatMap((o) => o.facets ?? []))].filter((l) => !shared.includes(l) && !field.labels.includes(l));
  const [busy, setBusy] = useState(false);
  const { changes, full } = relabel(items, field.final());
  const save = async () => {
    setBusy(true);
    try { await onSave(changes, `برچسب ${formatNumber(changes.length)} مورد عوض شد.`); } finally { setBusy(false); }
  };
  return (
    <Dialog open onClose={busy ? undefined : onClose} dirty={changes.length > 0} size="md" title={`برچسب ${formatNumber(items.length)} مورد`}
      footer={<><Button variant="ghost" data-cancel disabled={busy} onClick={onClose}>انصراف</Button><Button variant="primary" loading={busy} disabled={!changes.length} onClick={() => void save()}>ذخیره</Button></>}>
      <div className="flex flex-col gap-stack-md">
        <LabelField value={field} alone />
        {/* what the field cannot show: a label only some of them have. It is left as it is, and said, so nobody thinks it is gone */}
        {some.length > 0 && <p className="body-sm text-text-subtle">روی بعضی هست و می‌ماند: {joinNames(some)}</p>}
        {full > 0 && <p className="body-sm text-text-subtle" role="status">{formatNumber(full)} مورد جای برچسب تازه ندارد؛ اول یکی از برچسب‌هایش را بردار.</p>}
      </div>
    </Dialog>
  );
};
