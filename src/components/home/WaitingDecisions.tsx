/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import type { ContextChange, ContextObject, ContextRelationship, Contradiction, Note, ThoughtKind, TreeNode } from '../../types';
import { STRUCTURE_REASON } from '../../core/decisionOrder';
import type { ReviewNeed } from '../../core/decisionGraph';
import { thinkingSpace } from '../../core/thinkingSpace';
import { GROUP_FIRST, WAITING_GROUPS, WAITING_GROUP_FA, openGroupOf } from '../../core/homeActions';
import type { WaitingGroup } from '../../core/homeActions';
import { labelOf } from '../../core/nodeTree';
import { contradictionGroups } from '../../core/contradictionGroups';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import type { AboutTarget } from '../../core/thoughtAbout';
import { Button, Card, EmptyState, InfoTip, Menu, Tag, formatNumber, sampleMark } from '../../ui';
import { ReviewEvidence } from '../knowledge/ReviewEvidence';
import { BeforeAfter } from '../shared/BeforeAfter';
import { ProposalInbox } from '../knowledge/ProposalInbox';
import { ThinkingList } from '../thinking/ThinkingList';
import type { AssumptionHandlers } from '../thinking/AssumptionActions';
import { kindWord } from '../../core/kinds';

type ProposalProps = React.ComponentProps<typeof ProposalInbox>;

export interface WaitingDecisionsProps {
  /** PROTOTYPE (Home comparison, two views): one row per group, each opening «بازبینی» on that group */
  summary?: { onOpen: (group: WaitingGroup) => void };
  /** PROTOTYPE (Home comparison, design C): no group open until she picks one, unless she was sent to one */
  closedByDefault?: boolean;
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
  /** the group she was sent to (a count that names one); `n` makes the same request open it again */
  group?: { id: WaitingGroup; n: number };
  onOpenObject: (o: ContextObject) => void;
  onAcceptReview?: (id: string) => void;
  onApproveDraft: (id: string) => Promise<unknown>;
  onRejectDraft: (id: string) => Promise<void>;
  onToKnowledge: (item: NoteThinkingItem, type: ContextObject['type']) => Promise<void>;
  onReviseThought?: (item: NoteThinkingItem, text: string, kind: ThoughtKind | null, about?: AboutTarget[], nodeId?: string) => Promise<boolean>;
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
    ...(p.onPreviewTruth ? [{ label: 'نمای کلی مبنا', icon: 'Workflow' as const, onSelect: p.onPreviewTruth }] : []),
    ...(p.onCompareIfApproved ? [{ label: 'فهرست تغییرها', icon: 'GitCompareArrows' as const, onSelect: p.onCompareIfApproved }] : []),
  ];
  const firstOf = <T,>(xs: T[], all: boolean) => (all ? xs : xs.slice(0, GROUP_FIRST));
  // a contradiction is ONE thing to decide however many pairs it holds (contradictionGroups): the first few groups, with all their pairs
  const conflictGroups = contradictionGroups(view.contradictions);
  const conflictsOf = (all: boolean) => { const keep = new Set(firstOf(conflictGroups, all).flatMap((g) => g.members.map((o) => o.id))); return view.contradictions.filter((c) => keep.has(c.itemA.id) || keep.has(c.itemB.id)); };
  const draftCard = (o: ContextObject) => (
    <Card key={o.id} padding="md" knowledge="proposed" className="flex flex-col gap-stack-sm" aria-label={`تغییر در انتظار تأیید: ${o.title}`}>
      <span className="flex flex-col gap-stack-xs"><span className="headline text-text-default">{o.title}</span><span className="body-sm text-text-subtle">تغییرِ {kindWord(o.type)}، {nodeLabel(o.nodeId)}{sampleMark(o)}</span></span>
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
  );
  const reviewCard = (o: ContextObject) => (
    <li key={o.id}>
      <Card padding="md" knowledge="stale" className="flex flex-col gap-stack-xs">
        <span className="headline text-text-default">{o.title}</span>
        <span className="body line-clamp-3 whitespace-pre-wrap text-text-default">{o.content}</span>
        {p.reviews?.get(o.id)
          ? <ReviewEvidence need={p.reviews.get(o.id)!} objects={p.allObjects ?? p.objects} changes={p.changes ?? []} titleOf={(id) => (p.allObjects ?? p.objects).find((x) => x.id === id)?.title ?? id} />
          : <span className="body-sm text-text-default">برای نگاه دوباره علامت خورده است.</span>}
        {reasonOf(o.id) && <span className="body-sm text-text-subtle">{reasonOf(o.id)}</span>}
        <span className="body-sm text-text-subtle">{kindWord(o.type)}، {nodeLabel(o.nodeId)}{sampleMark(o)}</span>
        <div className="flex flex-wrap gap-inline-sm">
          {p.proposals.together?.(o.id) && p.proposals.onTogether
            ? <Button size="sm" variant="secondary" iconStart="Check" onClick={() => p.proposals.onTogether!(o.id)}>هنوز درست است…</Button>
            : p.onAcceptReview && <Button size="sm" variant="secondary" iconStart="Check" onClick={() => p.onAcceptReview!(o.id)}>هنوز درست است</Button>}
          <Button size="sm" variant="ghost" iconStart="Pencil" onClick={() => p.onOpenObject(o)}>ویرایش</Button>
        </div>
      </Card>
    </li>
  );
  const groups: Array<{ id: WaitingGroup; count: number; note?: string; render: (all: boolean) => React.ReactNode }> = [
    { id: 'contradictions', count: conflictGroups.length, render: (all) => p.renderContradictions?.(conflictsOf(all)) },
    { id: 'due', count: view.due.length, render: (all) => <ThinkingList items={firstOf(view.due, all)} objects={p.objects} nodes={p.nodes} workspaceId={p.workspaceId ?? p.objects[0]?.workspaceId} onConvert={p.onToKnowledge} onRevise={p.onReviseThought} onCreateSection={p.onCreateSection} assumption={p.assumption} inlineReview /> },
    { id: 'drafts', count: drafts.length, note: 'متن تازه برای موردی که داری؛ تا تأییدش نکنی، همه‌جا متن فعلی به کار می‌رود.', render: (all) => firstOf(drafts, all).map(draftCard) },
    { id: 'proposals', count: proposalsHere.length, note: 'تا تأییدشان نکنی، به مبنا نمی‌روند و در هیچ خروجی به کار نمی‌روند.', render: (all) => <ProposalInbox {...p.proposals} objects={firstOf(proposalsHere, all)} context={p.objects} conflicts={p.contradictions} nodes={p.nodes} keepOrder nested bare hints={proposalHints} /> },
    // «تغییرها» a new text for THIS truth, «قدیمی‌ها» something it rests on: each says so in one line (decisions.md §۸۲)
    { id: 'reviews', count: reviews.length, note: 'چیزی که این‌ها به آن تکیه دارند عوض شده است؛ ببین هنوز درست‌اند یا نه.', render: (all) => <ul className="flex flex-col gap-stack-xs" aria-label="قدیمی‌ها">{firstOf(reviews, all).map(reviewCard)}</ul> },
  ];
  const counts = Object.fromEntries(groups.map((g) => [g.id, g.count])) as Record<WaitingGroup, number>;
  // the open group: the one she was sent to, else the first by consequence; a new request (p.group with a new nonce) opens it again
  const [chosen, setOpen] = useState<WaitingGroup | undefined>(undefined);
  useEffect(() => { setOpen(undefined); setAll(false); }, [p.group, p.nodeId, p.own]);
  const open = chosen && counts[chosen] > 0 ? chosen : p.closedByDefault && !p.group ? undefined : openGroupOf(counts, chosen === undefined ? p.group?.id : undefined);
  const [all, setAll] = useState(false);
  const shown = groups.filter((g) => g.count > 0).sort((x, y) => WAITING_GROUPS.indexOf(x.id) - WAITING_GROUPS.indexOf(y.id));
  const current = shown.find((g) => g.id === open);
  if (count === 0 && !p.nodeId) return null;
  if (p.summary) return (
    <section className="flex flex-col gap-stack-sm" aria-labelledby="home-waiting" data-testid="waiting-summary">
      <h2 id="home-waiting" className="title-3 text-text-default">منتظر تو ({formatNumber(count)})</h2>
      <ul className="flex flex-col divide-y divide-border-subtle">
        {shown.map((g) => (
          <li key={g.id} className="flex items-center justify-between gap-inline-md py-stack-xs">
            <span className="flex min-w-space-0 flex-col">
              <span className="body text-text-default">{`${WAITING_GROUP_FA[g.id]} (${formatNumber(g.count)})`}</span>
              {g.note && <span className="body-sm line-clamp-1 text-text-subtle">{g.note}</span>}
            </span>
            <Button size="sm" variant="secondary" onClick={() => p.summary!.onOpen(g.id)}>بازبینی</Button>
          </li>
        ))}
      </ul>
    </section>
  );
  return (
    <section className="flex flex-col gap-stack-md" aria-labelledby="home-waiting" data-testid="waiting-decisions">
      <div className="flex flex-wrap items-center justify-between gap-inline-sm">
        <div className="flex items-center gap-inline-xs">
          <h2 id="home-waiting" className="title-3 text-text-default">منتظر تو ({formatNumber(count)})</h2>
          <InfoTip term="منتظر تو">تصمیم‌هایی که فقط با تو گرفته می‌شوند: پیشنهادی که از بیرون آمده، تغییر متن یک مورد در مبنا، تناقض، مورد قدیمی و فرضی که وقت بازبینی‌اش رسیده.</InfoTip>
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
      {/* ONE group open at a time (§۸۳): Home holds every decision now, and long groups one under another pushed «نگه‌داری» and
          «چه چیزی کم است» screens down. Every group that has something is a chip with its count in one row at the top, so the whole
          of what waits is read at a glance before any card (a closed group under an open one was a screen away); the chosen group
          shows its first few and the rest in place, the same rule as every list on Home (GROUP_FIRST). Pressed state, not tabs:
          the cards are the page's content, not a panel (Gmail's categories, GitHub's notification filters) */}
      {shown.length > 0 && (
        <div className="flex flex-wrap gap-inline-xs" role="group" aria-label="گروه‌های منتظر تو">
          {shown.map((g) => (
            <Button key={g.id} size="sm" variant={g.id === open ? 'secondary' : 'ghost'} aria-pressed={g.id === open} aria-controls="waiting-body" data-testid={`waiting-group-${g.id}`} onClick={() => { setOpen(g.id); setAll(false); }}>
              {`${WAITING_GROUP_FA[g.id]} (${formatNumber(g.count)})`}
            </Button>
          ))}
        </div>
      )}
      {current && (
        <div id="waiting-body" className="flex flex-col gap-stack-sm" data-group={current.id}>
          <span id={`waiting-${current.id}`} />
          {current.note && <p className="body-sm text-text-subtle">{current.note}</p>}
          {current.render(all)}
          {current.count > GROUP_FIRST && (
            <div><Button size="sm" variant="ghost" className="-ms-inset-md" iconEnd={all ? 'ChevronUp' : 'ChevronDown'} aria-expanded={all} aria-controls="waiting-body" onClick={() => setAll((v) => !v)}>{all ? 'کمتر' : `${formatNumber(current.count - GROUP_FIRST)} مورد دیگر`}</Button></div>
          )}
        </div>
      )}
    </section>
  );
};
