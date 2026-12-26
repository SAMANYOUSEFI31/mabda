/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ContextChange, ContextObject, ContextRelationship, Contradiction, Note, ThoughtKind, TreeNode } from '../../types';
import { draftRenames } from '../../core/knowledgeGuess';
import { STRUCTURE_REASON } from '../../core/decisionOrder';
import type { ReviewNeed } from '../../core/decisionGraph';
import { thinkingSpace } from '../../core/thinkingSpace';
import { GROUP_FIRST, WAITING_GROUPS, WAITING_GROUP_FA, waitingGroupWhy, openGroupOf } from '../../core/homeActions';
import type { WaitingGroup } from '../../core/homeActions';
import { labelOf } from '../../core/nodeTree';
import { contradictionGroups } from '../../core/contradictionGroups';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import type { AboutTarget } from '../../core/thoughtAbout';
import { Button, Card, EmptyState, InfoTip, ListItem, Menu, Nuqta, Tag, formatNumber, PROVENANCE_LABEL } from '../../ui';
import type { NuqtaState } from '../../ui';

/** each group's mark: the state its items are in (iconography.md: a nuqta says a state) */
const GROUP_NUQTA: Record<WaitingGroup, NuqtaState> = { contradictions: 'conflict', reviews: 'stale', proposals: 'proposed', drafts: 'proposed', due: 'thought' };
import { ReviewEvidence } from '../knowledge/ReviewEvidence';
import { BeforeAfter } from '../shared/BeforeAfter';
import { ProposalInbox } from '../knowledge/ProposalInbox';
import { ThinkingList } from '../thinking/ThinkingList';
import type { AssumptionHandlers } from '../thinking/AssumptionActions';
import { kindWord } from '../../core/kinds';
import { Facts } from '../shared/Facts';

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
  /** the group she was sent to (a count that names one); `n` makes the same request open it again */
  group?: { id: WaitingGroup; n: number };
  onOpenObject: (o: ContextObject) => void;
  onAcceptReview?: (id: string) => void;
  onApproveDraft: (id: string) => Promise<unknown>;
  onRejectDraft: (id: string) => Promise<void>;
  onToKnowledge: (item: NoteThinkingItem, type: ContextObject['type']) => Promise<void>;
  onReviseThought?: (item: NoteThinkingItem, text: string, kind: ThoughtKind | null, about?: AboutTarget[], nodeId?: string, facets?: string[]) => Promise<boolean>;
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
 * «منتظر تو» (decisions §۸۳): every decision that waits for her, decided HERE, on Home, and nowhere else. A contradiction, a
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
      <span className="flex flex-col gap-stack-xs"><span className="headline text-text-default">{o.title}</span><Facts first="تغییر" type={o.type} sections={[nodeLabel(o.nodeId)]} labels={o.facets} rest={[o.provenance === 'Sample' && PROVENANCE_LABEL.Sample]} /></span>
      {reasonOf(o.id) && <p className="body-sm text-text-subtle">{reasonOf(o.id)}</p>}
      {draftRenames(o) && (
        <div className="flex flex-col gap-stack-xs">
          <span className="label-sm text-text-subtle">تغییر عنوان</span>
          <BeforeAfter before={o.title} after={o.draft!.title!} />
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
        <Facts type={o.type} sections={[nodeLabel(o.nodeId)]} labels={o.facets} rest={[o.provenance === 'Sample' && PROVENANCE_LABEL.Sample]} />
        <div className="flex flex-wrap gap-inline-sm">
          {p.proposals.together?.(o.id) && p.proposals.onTogether
            ? <Button size="sm" variant="secondary" iconStart="Check" onClick={() => p.proposals.onTogether!(o.id)}>هنوز درست است…</Button>
            : p.onAcceptReview && <Button size="sm" variant="secondary" iconStart="Check" onClick={() => p.onAcceptReview!(o.id)}>هنوز درست است</Button>}
          <Button size="sm" variant="ghost" iconStart="Pencil" onClick={() => p.onOpenObject(o)}>ویرایش</Button>
        </div>
      </Card>
    </li>
  );
  const groups: Array<{ id: WaitingGroup; count: number; render: (all: boolean) => React.ReactNode }> = [
    { id: 'contradictions', count: conflictGroups.length, render: (all) => p.renderContradictions?.(conflictsOf(all)) },
    { id: 'due', count: view.due.length, render: (all) => <ThinkingList items={firstOf(view.due, all)} objects={p.objects} nodes={p.nodes} workspaceId={p.workspaceId ?? p.objects[0]?.workspaceId} onConvert={p.onToKnowledge} onRevise={p.onReviseThought} onCreateSection={p.onCreateSection} assumption={p.assumption} inlineReview /> },
    { id: 'drafts', count: drafts.length, render: (all) => firstOf(drafts, all).map(draftCard) },
    { id: 'proposals', count: proposalsHere.length, render: (all) => <ProposalInbox {...p.proposals} objects={firstOf(proposalsHere, all)} context={p.objects} conflicts={p.contradictions} relationships={p.relationships} nodes={p.nodes} keepOrder nested bare hints={proposalHints} /> },
    // «تغییرها» a new text for THIS truth, «قدیمی‌ها» something it rests on: each says so in one line (decisions §۸۲)
    { id: 'reviews', count: reviews.length, render: (all) => <ul className="flex flex-col gap-stack-xs" aria-label="قدیمی‌ها">{firstOf(reviews, all).map(reviewCard)}</ul> },
  ];
  const counts = Object.fromEntries(groups.map((g) => [g.id, g.count])) as Record<WaitingGroup, number>;
  // the open group: the one she was sent to, else the first by consequence; a new request (p.group with a new nonce) opens it again
  const [chosen, setOpen] = useState<WaitingGroup | null | undefined>(undefined);
  useEffect(() => { setOpen(undefined); setAll(false); }, [p.group, p.nodeId, p.own]);
  // nothing is open until she picks a group (decisions §۸۶), unless she was sent to one; an emptied group closes and the rows stay
  const open = chosen === null ? undefined : chosen && counts[chosen] > 0 ? chosen : openGroupOf(counts, p.group?.id);
  const [all, setAll] = useState(false);
  // the last waiting item of the section she was sent to is decided: the errand is over, so Home is the whole space again instead of
  // an empty section with a button to press (§۹۸). A section that had nothing from the start still says so
  const hadSome = useRef(false);
  useEffect(() => { hadSome.current = false; }, [p.nodeId, p.own]);
  useEffect(() => { if (count > 0) hadSome.current = true; else if (p.nodeId && hadSome.current) p.onClearScope?.(); }, [count, p.nodeId]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = groups.filter((g) => g.count > 0).sort((x, y) => WAITING_GROUPS.indexOf(x.id) - WAITING_GROUPS.indexOf(y.id));
  const current = shown.find((g) => g.id === open);
  if (count === 0 && !p.nodeId) return null;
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
      {/* decisions §۸۶: one row per group, by consequence, each with its count and why it matters; nothing is open until she picks
          one, so the first screen holds the whole of what waits AND «نگه‌داری» under it (the open group of §۸۳ filled a phone with one
          diff). The chosen group opens in place under its row with its first few; the rows after it follow its last card, so the next
          group is one short step away, and when its last item is decided the group goes and the rows close up where she is */}
      {shown.length > 0 && (
        <ul className="flex flex-col" aria-label="گروه‌های منتظر تو">
          {shown.map((g) => (
            <React.Fragment key={g.id}>
              <ListItem
                leading={<Nuqta state={GROUP_NUQTA[g.id]} size="sm" label={false} />}
                // a contradiction with a red line is the heaviest thing on the page: its row reads first even closed (§۸۶)
                title={<span className={g.id === 'contradictions' ? 'headline' : undefined}>{`${WAITING_GROUP_FA[g.id]} (${formatNumber(g.count)})`}</span>}
                description={waitingGroupWhy(g.id, p.reviews?.values() ?? [])}
                expanded={g.id === open} controls={`waiting-body-${g.id}`}
                onClick={() => { setOpen(g.id === open ? null : g.id); setAll(false); }}
              />
              {g.id === open && current && (
                <li id={`waiting-body-${g.id}`} className="flex flex-col gap-stack-sm border-b border-border-subtle pb-stack-md" data-group={current.id} data-testid="waiting-body">
                  <span id={`waiting-${current.id}`} />
                  {current.render(all)}
                  {current.count > GROUP_FIRST && (
                    <div><Button size="sm" variant="ghost" className="-ms-inset-md" iconEnd={all ? 'ChevronUp' : 'ChevronDown'} aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? 'کمتر' : `${formatNumber(current.count - GROUP_FIRST)} مورد دیگر`}</Button></div>
                  )}
                </li>
              )}
            </React.Fragment>
          ))}
        </ul>
      )}
    </section>
  );
};
