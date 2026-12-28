/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { labelOf } from '../../core/nodeTree';
import { ACTS } from '../../core/itemActions';
import type { ContextChange, ContextObject, ContextRelationship, GeneratedDeliverable, TreeNode } from '../../types';
import type { Scene, SceneEdge, SceneItem } from '../../core/canvasScene';
import { cardEditText, EDGE_ABOUT, LAYOUT_ABOUT, LAYOUT_FA } from '../../core/canvasScene';
import { LOD_FA } from '../../core/canvasLod';
import type { Lod } from '../../core/canvasLod';
import { aboutSentence, influenceOf, influenceSummary } from '../../core/influence';
import { Badge, Button, StatusBadge, TextBody, TypeBadge, formatNumber, Caution } from '../../ui';
import { withoutMarkers } from '../../core/thinkingMarkers';
import { noteTag } from './CanvasItemCard';
import { Closed as DetailSection, InfluencePanel } from '../knowledge/InfluencePanel';
import { isExample, provenanceOf } from '../../core/provenance';
import type { Note } from '../../types';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { ProvenanceList } from '../knowledge/ProvenanceList';
import { EDGE_STYLE } from './CanvasEdges';
import { ReviewEvidence } from '../knowledge/ReviewEvidence';
import type { ReviewNeed } from '../../core/decisionGraph';

interface Props {
  scene: Scene;
  selection: string[];
  selectedEdge: SceneEdge | null;
  objects: ContextObject[];
  nodes: TreeNode[];
  relationships: ContextRelationship[];
  deliverables: GeneratedDeliverable[];
  lod: Lod;
  now: Date;
  /** actions (the keyboard / touch equivalents of dragging) */
  canMoveStatus: boolean;
  onOpenObject: (o: ContextObject) => void;
  onOpenAssets: () => void;
  onConnect: (objectId: string) => void;
  onChangeSection: (objectId: string) => void;
  onAcceptReview: (objectId: string) => Promise<void>;
  reviewNeeds?: Map<string, ReviewNeed>;
  changes?: ContextChange[];
  onPlace?: (objectId: string) => void;
  onUnplace?: (objectId: string) => void;
  onClear: () => void;
  onSelect: (id: string) => void;
  placed: boolean;
  /** for «منشأ» */
  notes?: Note[];
  thoughts?: NoteThinkingItem[];
  /** «دور این مورد» (the truth canvas) */
  onLineage?: (objectId: string) => void;
  onOpenNote?: (noteId: string, nodeId: string) => void;
  /** thinking canvas, several cards picked: «ساخت بخش از این موارد» (UX-STR-01) */
  onMakeSection?: () => void;
}

const LEGEND: Array<{ kind: SceneEdge['kind']; what: string }> = [
  { kind: 'dependency', what: 'وابسته به' },
  { kind: 'lineage', what: 'ساخته‌شده از' },
  { kind: 'supersedes', what: 'جایگزین کرد' },
];

/** «what is this, and why is it here»: the side panel says in words what the picture says in shapes (also the screen-reader path) */
export const CanvasInspector: React.FC<Props> = (p) => {
  const { scene } = p;
  const byId = new Map(scene.items.map((i) => [i.id, i]));
  const item = p.selection.length === 1 ? byId.get(p.selection[0]) : undefined;
  const nodeLabel = (id?: string) => labelOf(p.nodes, id, '');
  const titleOf = (id: string) => byId.get(id)?.label ?? id;

  if (p.selectedEdge) {
    const e = p.selectedEdge;
    return (
      <div className="flex flex-col gap-stack-sm" data-testid="inspector-edge">
        <span className="label-sm text-text-subtle">خط</span>
        <h3 className="title-3 text-text-default">{e.label}</h3>
        <p className="body text-text-default">«{titleOf(e.influencer)}» ← «{titleOf(e.influenced)}»</p>
        <p className="body-sm text-text-subtle">{EDGE_ABOUT[e.kind]}</p>
        {e.redundant && <p className="body-sm text-text-default" data-testid="edge-redundant">اضافه است: از راه کارت‌های دیگر هم وصل است.</p>}
        {e.count > 1 && <p className="body-sm text-text-subtle">{formatNumber(e.count)} رابطه در این خط.</p>}
        <div className="flex gap-inline-xs"><Button size="sm" variant="ghost" onClick={p.onClear}>بستن</Button></div>
      </div>
    );
  }
  if (p.selection.length > 1) {
    return (
      <div className="flex flex-col gap-stack-sm" data-testid="inspector-multi">
        <h3 className="title-3 text-text-default">{formatNumber(p.selection.length)} مورد انتخاب شده</h3>
        <ul className="flex max-h-overlay-xs flex-col gap-stack-xs overflow-y-auto overscroll-contain">{p.selection.map((id) => <li key={id}><button type="button" className="body-sm text-start text-text-default underline-offset-2 hover:underline" onClick={() => p.onSelect(id)}>{titleOf(id)}</button></li>)}</ul>
        <div className="flex flex-wrap gap-inline-xs">
          {p.onMakeSection && <Button size="sm" variant="secondary" iconStart="FolderPlus" onClick={p.onMakeSection}>{ACTS.makeSection.label}</Button>}
          <Button size="sm" variant="ghost" onClick={p.onClear}>لغو انتخاب</Button>
        </div>
      </div>
    );
  }
  if (!item) {
    const about = LAYOUT_ABOUT[scene.layout];
    return (
      <div className="flex flex-col gap-stack-md" data-testid="inspector-empty">
        <div className="flex flex-col gap-stack-xs">
          <span className="label-sm text-text-subtle">چیدمان «{LAYOUT_FA[scene.layout]}»</span>
          <h3 className="title-3 text-text-default">{about.question}</h3>
          <p className="body-sm text-text-subtle">{about.what}</p>
        </div>
        {/* choosing several cards was only in the «؟» shortcuts (decisions §۴۹): said once here, where the result appears */}
        {scene.layout === 'free' && <p className="body-sm text-text-subtle" data-testid="inspector-multi-hint">چند کارت با هم: Shift + کلیک (لمس: نگه دار، «افزودن به انتخاب»).</p>}
        <p className="body-sm text-text-default">{formatNumber(scene.summary.objects)} مورد{scene.summary.assets ? `، ${formatNumber(scene.summary.assets)} خروجی` : ''}{scene.summary.thoughts ? `، ${formatNumber(scene.summary.thoughts)} فکر` : ''}{scene.summary.notes ? `، ${formatNumber(scene.summary.notes)} یادداشت` : ''}، نمای {LOD_FA[p.lod]}</p>
        {scene.edges.length > 0 && (
          <ul className="flex flex-col gap-stack-xs" aria-label="راهنمای خط‌ها">
            {LEGEND.filter((l) => scene.edges.some((e) => e.kind === l.kind)).map((l) => (
              <li key={l.kind} className="body-sm flex items-start gap-inline-sm text-text-default">
                <svg width="40" height="12" aria-hidden="true" className="mt-stack-xs shrink-0"><line x1="1" y1="6" x2="30" y2="6" className={EDGE_STYLE[l.kind].stroke} strokeWidth={2} strokeDasharray={EDGE_STYLE[l.kind].dash} /><path d="M 28 1 L 39 6 L 28 11 z" className={EDGE_STYLE[l.kind].fill} /></svg>
                <span><b>{l.what}</b> — {EDGE_ABOUT[l.kind]}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  const o = item.objectId ? p.objects.find((x) => x.id === item.objectId) : undefined;
  if (item.kind === 'object' && o) {
    const inf = influenceOf(o.id, p.objects, p.nodes, p.relationships, p.deliverables, p.now);
    const sum = inf ? influenceSummary(inf, formatNumber) : undefined;
    const connectBtn = <Button size="sm" variant="secondary" iconStart={ACTS.connect.icon} onClick={() => p.onConnect(o.id)}>{ACTS.connect.label}</Button>;
    return (
      <div key={o.id} className="flex flex-col gap-stack-sm" data-testid="inspector-object">
        <h3 className="title-3 text-text-default">{o.title}</h3>
        <p className="body text-text-default" data-testid="inspector-about">{aboutSentence(o, nodeLabel(o.nodeId), { review: item.review, expired: item.expired })}</p>
        {sum && <p className="body-sm text-text-subtle" data-testid="inspector-summary">{sum.sentence}</p>}
        {/* a «قدیمی» card: the evidence beside the answer, the same block as «فکر› قدیمی‌ها» and the form */}
        {item.review && p.reviewNeeds?.get(o.id) && <ReviewEvidence need={p.reviewNeeds.get(o.id)!} objects={p.objects} changes={p.changes ?? []} titleOf={(id) => p.objects.find((x) => x.id === id)?.title ?? id} />}
        {/* at most two actions in the first view; everything else is one click away under «بیشتر» */}
        <div className="flex flex-wrap gap-inline-xs" data-testid="inspector-actions">
          {item.review ? <Button size="sm" variant="secondary" iconStart="Check" onClick={() => void p.onAcceptReview(o.id)}>هنوز درست است</Button> : p.onLineage ? <Button size="sm" variant="secondary" iconStart="Focus" onClick={() => p.onLineage!(o.id)}>{ACTS.around.label}</Button> : connectBtn}
          <Button size="sm" variant="secondary" onClick={() => p.onOpenObject(o)}>{ACTS.open.label}</Button>
        </div>
        {inf && <InfluencePanel compact influence={inf} nodes={p.nodes} onOpenObject={p.onOpenObject} onOpenAssets={p.onOpenAssets} />}
        <DetailSection title="منشأ" count={0}>
          <ProvenanceList
            provenance={provenanceOf({ objectId: o.id, example: isExample(o), objects: p.objects, relationships: p.relationships, notes: p.notes ?? [], deliverables: p.deliverables })}
            onOpen={(l) => { const t = l.target; if (!t) return; if (t.type === 'object') { const it = scene.items.find((i) => i.objectId === t.objectId); if (it) p.onSelect(it.id); else { const ob = p.objects.find((x) => x.id === t.objectId); if (ob) p.onOpenObject(ob); } } else if (t.type === 'note') p.onOpenNote?.(t.noteId, t.nodeId); else p.onOpenAssets(); }}
          />
        </DetailSection>
        <DetailSection title="بیشتر" count={0}>
          <TextBody text={o.content.length > 600 && !o.content.includes('|') ? `${o.content.slice(0, 600)}…` : o.content} />
          <div className="flex flex-wrap items-center gap-inline-xs"><TypeBadge value={o.type} /><StatusBadge value={o.status} />{item.expired && <Badge intent="neutral" icon={false}>اعتبارش گذشته</Badge>}</div>
          <div className="flex flex-wrap gap-inline-xs">
            {(item.review || p.onLineage) && connectBtn}
            <Button size="sm" variant="secondary" iconStart={ACTS.changeSection.icon} onClick={() => p.onChangeSection(o.id)}>{ACTS.changeSection.label}</Button>
            {item.review && p.onLineage && <Button size="sm" variant="secondary" iconStart="Focus" onClick={() => p.onLineage!(o.id)}>{ACTS.around.label}</Button>}
            {p.placed && p.onUnplace ? <Button size="sm" variant="ghost" onClick={() => p.onUnplace!(o.id)}>{ACTS.offBoard.label}</Button> : p.onPlace && scene.layout !== 'free' ? <Button size="sm" variant="ghost" onClick={() => p.onPlace!(o.id)}>{ACTS.onBoard.label}</Button> : null}
          </div>
        </DetailSection>
      </div>
    );
  }
  if (item.kind === 'node') return (
    <div className="flex flex-col gap-stack-sm"><span className="label-sm text-text-subtle">بخش</span><h3 className="title-3 text-text-default">{item.label}</h3><p className="body-sm text-text-subtle">{formatNumber(item.count ?? 0)} مورد</p></div>
  );
  if (item.kind === 'note') {
    const cleanNote = withoutMarkers(cardEditText(item, p.notes ?? [])).split('\n').map((l) => l.replace(/\\[ \t]*$/, '')).join('\n').trim();
    return (
      <div className="flex flex-col gap-stack-sm">
        <span className="label-sm text-text-subtle">{noteTag(item)}</span>
        <TextBody text={cleanNote} />
        <p className="body-sm text-text-subtle">تا به مبنا نرود، پایهٔ خروجی نیست.</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-stack-sm"><span className="label-sm text-text-subtle">{item.kind === 'assets' ? 'خروجی‌ها' : 'خروجی'}</span><h3 className="title-3 text-text-default">{item.label}</h3>{item.review && <Caution>قدیمی</Caution>}<p className="body-sm text-text-subtle">{item.kind === 'assets' ? `${formatNumber(item.count ?? 0)} خروجی` : 'مبنا عوض شود، قدیمی می‌شود.'}</p><div><Button size="sm" variant="secondary" onClick={p.onOpenAssets}>{ACTS.open.label}</Button></div></div>
  );
};
