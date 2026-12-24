/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from 'react';
import type { ContextChange, ContextObject, ContextRelationship, Contradiction, Note, ThoughtKind, TreeNode } from '../../types';
import { STRUCTURE_REASON } from '../../core/decisionOrder';
import type { ReviewNeed } from '../../core/decisionGraph';
import { thinkingSpace } from '../../core/thinkingSpace';
import { labelOf } from '../../core/nodeTree';
import { contradictionGroups } from '../../core/contradictionGroups';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import type { AboutTarget } from '../../core/thoughtAbout';
import { Button, Card, EmptyState, InfoTip, Menu, Tag, TYPE_META, formatNumber, sampleMark } from '../../ui';
import { ReviewEvidence } from '../knowledge/ReviewEvidence';
import { BeforeAfter } from '../shared/BeforeAfter';
import { ProposalInbox } from '../knowledge/ProposalInbox';
import { ThinkingList } from '../thinking/ThinkingList';
import type { AssumptionHandlers } from '../thinking/AssumptionActions';

type ProposalProps = React.ComponentProps<typeof ProposalInbox>;

export interface WaitingDecisionsProps {
  objects: ContextObject[];
  notes: Pick<Note, 'id' | 'nodeId' | 'content'>[];
  thoughts?: NoteThinkingItem[];
  nodes: TreeNode[];
  relationships?: ContextRelationship[];
  contradictions?: Contradiction[];
  renderContradictions?: (shown: Contradiction[]) => React.ReactNode;
  /** THE «قدیمی» with its reason (decisionGraph.needsReview) */
  reviews?: Map<string, ReviewNeed>;
  changes?: ContextChange[];
  allObjects?: ContextObject[];
  workspaceId?: string;
  /** opened from a section's counter: that section (and below, unless `own`) */
  nodeId?: string;
  own?: boolean;
  onClearScope?: () => void;
  onOpenObject: (o: ContextObject) => void;
  onAcceptReview?: (id: string) => void;
  onApproveDraft: (id: string) => Promise<unknown>;
  onRejectDraft: (id: string) => Promise<void>;
  onToKnowledge: (item: NoteThinkingItem, type: ContextObject['type']) => Promise<void>;
  onReviseThought?: (item: NoteThinkingItem, text: string, kind: ThoughtKind, about?: AboutTarget[], nodeId?: string) => Promise<boolean>;
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
  assumption?: AssumptionHandlers;
  proposals: Omit<ProposalProps, 'objects' | 'nodes' | 'keepOrder' | 'hints'>;
  onPreviewTruth?: () => void;
  onCompareIfApproved?: () => void;
}

/** how many decisions wait in this scope, counted the way the heading counts them (a contradiction once per thing that disagrees) */
export function waitingTotal(view: ReturnType<typeof thinkingSpace>): number {
  return view.waiting.length + contradictionGroups(view.contradictions).length + view.due.length;
}

/**
 * «منتظر تو» (decisions.md §۸۳): every decision that waits for her, decided HERE, on Home, and nowhere else. A contradiction, a
 * due assumption, a rewrite of a truth, a suggestion that came from outside and a truth gone «قدیمی» are not her open thoughts: they
 * are an inbox. «فکر» keeps only her own thoughts, so thinking is never mixed with upkeep alarms, and the first page she opens answers
 * «what needs me now» with the means to answer it (low floor: no second place to learn).
 */
export const WaitingDecisions: React.FC<WaitingDecisionsProps> = (p) => {
  const view = useMemo(
    () => thinkingSpace({ objects: p.objects, notes: p.notes, thoughts: p.thoughts, nodes: p.nodes, relationships: p.relationships, contradictions: p.contradictions, reviews: p.reviews }, { kinds: ['waiting'], nodeId: p.nodeId, own: p.own }),
    [p.objects, p.notes, p.thoughts, p.nodes, p.relationships, p.contradictions, p.reviews, p.nodeId, p.own],
  );
  const nodeLabel = (id: string) => labelOf(p.nodes, id, '');
  const hasSubs = !!p.nodeId && p.nodes.some((n) => n.parentId === p.nodeId);
  const scopeLabel = (id: string) => (hasSubs ? (p.own ? `فقط ${nodeLabel(id)}` : `${nodeLabel(id)} و زیربخش‌ها`) : nodeLabel(id));
  const proposalsHere = view.waiting.filter((w) => w.type === 'proposal').map((w) => w.object);
  const reviews = view.waiting.filter((w) => w.type === 'review').map((w) => w.object);
  const drafts = view.waiting.filter((w) => w.type === 'draft').map((w) => w.object);
  /** one line under an item whose sub-sections have waiting items too: a hint about the ORDER, never a lock */
  const reasonOf = (id: string) => (view.structure[id] ? `${STRUCTURE_REASON} (${formatNumber(view.structure[id])} مورد در زیربخش‌ها هم منتظر است)` : undefined);
  const proposalHints = Object.fromEntries(proposalsHere.map((o) => [o.id, reasonOf(o.id)]).filter(([, r]) => r)) as Record<string, string>;
  const count = waitingTotal(view);
  const previewItems = [
    ...(p.onPreviewTruth ? [{ label: 'نمای کلی حقیقت', icon: 'Workflow' as const, onSelect: p.onPreviewTruth }] : []),
    ...(p.onCompareIfApproved ? [{ label: 'فهرست تغییرها', icon: 'GitCompareArrows' as const, onSelect: p.onCompareIfApproved }] : []),
  ];
  if (count === 0 && !p.nodeId) return null;
  return (
    <section className="flex flex-col gap-stack-md" aria-labelledby="home-waiting" data-testid="waiting-decisions">
      <div className="flex flex-wrap items-center justify-between gap-inline-sm">
        <div className="flex items-center gap-inline-xs">
          <h2 id="home-waiting" className="title-3 text-text-default">منتظر تو ({formatNumber(count)})</h2>
          <InfoTip term="منتظر تو">تصمیم‌هایی که فقط با تو گرفته می‌شوند: پیشنهادی که از بیرون آمده، تغییر متن یک حقیقت، تناقض، حقیقت قدیمی و فرضی که وقت بازبینی‌اش رسیده.</InfoTip>
        </div>
        {previewItems.length > 0 && view.waiting.length > 0 && <Menu label="اگر همه را تأیید کنم" align="end" trigger={<Button size="sm" variant="ghost" iconStart="Eye" aria-label="اگر همه را تأیید کنم">پیش‌نمایش تأیید</Button>} items={previewItems} />}
      </div>
      {/* opened from a section's counter: the section stays in sight, removable (the same chip «فکر» uses) */}
      {p.nodeId && (
        <div className="flex flex-wrap items-center gap-inline-xs" role="group" aria-label="فیلترهای فعال">
          <Tag onRemove={p.onClearScope} removeLabel="برداشتن فیلتر">{scopeLabel(p.nodeId)}</Tag>
        </div>
      )}
      {count === 0 && <EmptyState kind="filtered" title="در این بخش چیزی منتظر تو نیست" action={p.onClearScope && <Button variant="secondary" onClick={p.onClearScope}>همهٔ بخش‌ها</Button>} />}
      {/* two truths that do not agree come first: until one is chosen, whatever is approved next may rest on the wrong one */}
      {view.contradictions.length > 0 && p.renderContradictions?.(view.contradictions)}
      {view.due.length > 0 && (
        <div className="flex flex-col gap-stack-xs" id="waiting-due">
          <h3 className="headline text-text-default">فرض‌هایی که وقت بازبینی‌شان رسیده ({formatNumber(view.due.length)})</h3>
          <ThinkingList items={view.due} objects={p.objects} nodes={p.nodes} workspaceId={p.workspaceId ?? p.objects[0]?.workspaceId} onConvert={p.onToKnowledge} onRevise={p.onReviseThought} onCreateSection={p.onCreateSection} assumption={p.assumption} inlineReview />
        </div>
      )}
      {drafts.length > 0 && (
        <div className="flex flex-col gap-stack-xs" id="waiting-drafts">
          <h3 className="headline text-text-default">تغییرها ({formatNumber(drafts.length)})</h3>
          <p className="body-sm text-text-subtle">متن تازه برای حقیقتی که داری؛ تا تأییدش نکنی، همه‌جا متن فعلی به کار می‌رود.</p>
        </div>
      )}
      {drafts.map((o) => (
        <Card key={o.id} padding="md" knowledge="proposed" className="flex flex-col gap-stack-sm" aria-label={`تغییر در انتظار تأیید: ${o.title}`}>
          <span className="flex flex-col gap-stack-xs"><span className="headline text-text-default">{o.title}</span><span className="body-sm text-text-subtle">تغییرِ {TYPE_META[o.type].label}، {nodeLabel(o.nodeId)}{sampleMark(o)}</span></span>
          {reasonOf(o.id) && <p className="body-sm text-text-subtle">{reasonOf(o.id)}</p>}
          {o.draft!.title && o.draft!.title !== o.title && (
            <div className="flex flex-col gap-stack-xs">
              <span className="label-sm text-text-subtle">تغییر عنوان</span>
              <BeforeAfter before={o.title} after={o.draft!.title} />
            </div>
          )}
          <BeforeAfter before={o.content} after={o.draft!.content} />
          {o.draft!.reason && <p className="body-sm text-text-default"><span className="label-sm text-text-subtle">دلیل: </span>{o.draft!.reason}</p>}
          <div className="flex flex-wrap gap-inline-sm">
            <Button size="sm" variant="secondary" iconStart="Check" onClick={() => void p.onApproveDraft(o.id)}>جایگزینی</Button>
            {/* the same three, in the same order, as every waiting proposal: decide, change, refuse (§۳۸) */}
            <Button size="sm" variant="ghost" iconStart="Pencil" onClick={() => p.onOpenObject(o)}>ویرایش</Button>
            <Button size="sm" variant="ghost" iconStart="X" onClick={() => void p.onRejectDraft(o.id)}>رد کردن</Button>
          </div>
        </Card>
      ))}
      {proposalsHere.length > 0 && <div id="waiting-proposals"><ProposalInbox {...p.proposals} objects={proposalsHere} context={p.objects} conflicts={p.contradictions} nodes={p.nodes} keepOrder nested hints={proposalHints} /></div>}
      {/* the two groups that both show a before/after say in one line whose text changed: «تغییرها» a new text for THIS truth,
          «قدیمی‌ها» something it rests on (decisions.md §۸۲) */}
      {reviews.length > 0 && (
        <div className="flex flex-col gap-stack-xs">
          <h3 id="waiting-reviews" className="headline text-text-default">قدیمی‌ها ({formatNumber(reviews.length)})</h3>
          <p className="body-sm text-text-subtle">چیزی که این‌ها به آن تکیه دارند عوض شده است؛ ببین هنوز درست‌اند یا نه.</p>
        </div>
      )}
      {reviews.length > 0 && (
        <ul className="flex flex-col gap-stack-xs" aria-label="قدیمی‌ها">
          {reviews.map((o) => (
            <li key={o.id}>
              <Card padding="md" knowledge="stale" className="flex flex-col gap-stack-xs">
                <span className="headline text-text-default">{o.title}</span>
                <span className="body line-clamp-3 whitespace-pre-wrap text-text-default">{o.content}</span>
                {p.reviews?.get(o.id)
                  ? <ReviewEvidence need={p.reviews.get(o.id)!} objects={p.allObjects ?? p.objects} changes={p.changes ?? []} titleOf={(id) => (p.allObjects ?? p.objects).find((x) => x.id === id)?.title ?? id} />
                  : <span className="body-sm text-text-default">برای نگاه دوباره علامت خورده است.</span>}
                {reasonOf(o.id) && <span className="body-sm text-text-subtle">{reasonOf(o.id)}</span>}
                <span className="body-sm text-text-subtle">{TYPE_META[o.type].label}، {nodeLabel(o.nodeId)}{sampleMark(o)}</span>
                <div className="flex flex-wrap gap-inline-sm">
                  {p.proposals.together?.(o.id) && p.proposals.onTogether
                    ? <Button size="sm" variant="secondary" iconStart="Check" onClick={() => p.proposals.onTogether!(o.id)}>هنوز درست است…</Button>
                    : p.onAcceptReview && <Button size="sm" variant="secondary" iconStart="Check" onClick={() => p.onAcceptReview!(o.id)}>هنوز درست است</Button>}
                  <Button size="sm" variant="ghost" iconStart="Pencil" onClick={() => p.onOpenObject(o)}>ویرایش</Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
