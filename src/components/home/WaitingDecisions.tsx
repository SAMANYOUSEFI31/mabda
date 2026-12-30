/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import type { ContextChange, ContextObject, Contradiction, GeneratedDeliverable } from '../../types';
import type { TellHere } from '../../core/notStored';
import { structureReason } from '../../core/decisionOrder';
import type { ReviewNeed } from '../../core/decisionGraph';
import { staleTogether } from '../../core/impactEngine';
import type { StaleAsset } from '../../core/impactEngine';
import { UPKEEP_ACT_FA, UPKEEP_GROUPS, WAITING_GROUPS, WAITING_GROUP_FA, upkeepOneWhy, waitingGroupWhy, openGroupOf } from '../../core/homeActions';
import type { WaitingGroup } from '../../core/homeActions';
import type { UpkeepItem, UpkeepKind } from '../../core/upkeep';
import { thoughtTitle } from '../../core/openDecisions';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { waitingSet } from '../../core/waitingSet';
import type { WaitingInput, WaitingSet } from '../../core/waitingSet';
import { joinMarked } from '../../core/said';
import { Button, Icon, InfoTip, ListItem, Menu, Nuqta, formatNumber, thinkingLabel } from '../../ui';
import type { IconName, NuqtaState } from '../../ui';
import { StaleReasons } from '../outputs/StaleReasons';
import { ProposalInbox } from '../knowledge/ProposalInbox';
import type { ProposalActs } from '../knowledge/ProposalCard';
import { ThinkingList } from '../thinking/ThinkingList';
import type { ThoughtActs } from '../thinking/useThoughtMenu';
import type { AssumptionHandlers } from '../thinking/AssumptionActions';
import { DueItems } from './DueItems';
import { DraftCard, OutputCard, ReviewCard, behindNames } from './WaitingCards';

/** each group's mark (iconography.md): a nuqta says the state its items are in; what is asked by a date, a number or an output is not a
 *  state of knowledge, so it wears its own icon */
const GROUP_NUQTA: Partial<Record<WaitingGroup, NuqtaState>> = { contradictions: 'conflict', reviews: 'stale', proposals: 'proposed', drafts: 'revised', due: 'thought' };
const GROUP_ICON: Partial<Record<WaitingGroup, IconName>> = { outputs: 'Package', expired: 'CalendarX', outcomes: 'CalendarDays', suggested: 'TrendingUp', numbers: 'TrendingUp', unlinked: 'Link2' };
/** past this many, the head of an open group has left a phone's screen: its end offers the way to close it */
const LONG_GROUP = 3;

/** `here`: the row says a failure itself, beside the act; without it the page's message does */
export interface WaitingActs {
  onAcceptReview?: (id: string, here?: TellHere) => Promise<unknown>;
  onApproveDraft: (shown: ContextObject, here?: TellHere) => Promise<unknown>;
  onRejectDraft: (shown: ContextObject, here?: TellHere) => Promise<unknown>;
  onOutputStillRight?: (d: GeneratedDeliverable, reasons: StaleAsset['reasons'], here?: TellHere) => Promise<unknown>;
  onKeepContradiction: (pairs: Contradiction[], keepId: string, here?: TellHere) => Promise<void>;
  onSeparateContradiction: (c: Contradiction, moveId: string, nodeId: string, here?: TellHere) => Promise<void>;
  onToKnowledge: (item: NoteThinkingItem, type: ContextObject['type'], here?: TellHere) => Promise<void>;
}

/** what waits (core/waitingSet.ts) and what can be done with it: the same for «خانه» and for a section */
export interface WaitingProps extends WaitingInput, WaitingActs {
  renderContradictions: (shown: Contradiction[], acts: Pick<WaitingActs, 'onKeepContradiction' | 'onSeparateContradiction'>, check: boolean, /** the sentence that already stands above them */ said?: string) => React.ReactNode;
  /** THE whole «قدیمی» (needsReview): a card names what waits for its answer */
  allReviews?: Map<string, ReviewNeed>;
  /** every output that is behind, the ones that wait for another answer too */
  allStale?: StaleAsset[];
  onOpenOutput?: (id: string) => void;
  onRerequest?: (d: GeneratedDeliverable) => void;
  /** «ویرایش» of an output, in the same dialog as in «خروجی‌ها» (OutputEditDialog) */
  onEditOutput?: (d: GeneratedDeliverable) => void;
  /** opens the form an answer is given in, for one or several together */
  onUpkeep?: (items: UpkeepItem[]) => void;
  /** «نتیجه چه شد؟», answered in place */
  outcomes: React.ComponentProps<typeof DueItems>;
  changes?: ContextChange[];
  allObjects?: ContextObject[];
  workspaceId?: string;
  onOpenObject: (o: ContextObject) => void;
  /** what the «⋯» of a due assumption does: the same as in «فکر» (useThoughtMenu.tsx) */
  acts: ThoughtActs;
  assumption?: AssumptionHandlers;
  /** what else a thought whose day came can be answered with, the same steps as its row in «فکر» */
  thoughtSteps?: Pick<React.ComponentProps<typeof ThinkingList>, 'onOptions' | 'optionTitles'>;
  proposals: ProposalActs;
  onPreviewTruth?: () => void;
  onCompareIfApproved?: () => void;
}

export interface WaitingDecisionsProps extends WaitingProps {
  /** the group she was sent to (a count that names one), once */
  group?: WaitingGroup;
  onGroupOpened?: () => void;
}

/** the words about a thing's place among the others. `after`: what waits for its answer is said on it too, where the ones that wait are not in sight beside it */
export function waitingHints(set: WaitingSet, p: Pick<WaitingProps, 'allObjects' | 'objects' | 'thoughts'>, after = false) {
  const titleOf = (id: string) => (p.allObjects ?? p.objects).find((x) => x.id === id)?.title ?? id;
  // an item can wait for an open thought too (§۱۱۴): it is named with what it is, for it is not in this list
  const nameOf = (id: string) => { const t = p.thoughts?.find((x) => x.id === id); return t ? `${thinkingLabel(t.kind)} «${thoughtTitle(t)}»` : `«${titleOf(id)}»`; };
  /** a hint about the ORDER, never a lock */
  const structure = (id: string) => (set.structure[id] ? structureReason(formatNumber(set.structure[id])) : undefined);
  const waitsForMe = (id: string) => Object.entries(set.runs.waitsFor).filter(([, on]) => on.includes(id)).map(([x]) => x);
  const proposal = (id: string): string | undefined => {
    const on = set.runs.waitsFor[id] ?? [], th = (set.runs.withOthers[id] ?? []).filter((x) => p.thoughts?.some((t) => t.id === x)), mine = after ? waitsForMe(id) : [];
    return [
      th.length > 0 && `با ${joinMarked(th.map(nameOf))} با هم روشن می‌شود`,
      on.length > 0 && `منتظر ${joinMarked(on.map(nameOf))}`,
      mine.length > 0 && `منتظر همین جواب: ${joinMarked(mine.map(nameOf))}`,
      structure(id),
    ].filter(Boolean).join('؛ ') || undefined;
  };
  return { titleOf, structure, proposal };
}

/** «منتظر تو (N)» with what the words mean, and the two ways to look ahead while something waits for a yes */
export const WaitingHead: React.FC<{ count: number; preview: boolean } & Pick<WaitingProps, 'onPreviewTruth' | 'onCompareIfApproved'>> = ({ count, preview, onPreviewTruth, onCompareIfApproved }) => {
  const items = [
    ...(onPreviewTruth ? [{ label: 'نمای کلی مبنا', icon: 'Workflow' as const, onSelect: onPreviewTruth }] : []),
    ...(onCompareIfApproved ? [{ label: 'فهرست آنچه عوض می‌شود', icon: 'GitCompareArrows' as const, onSelect: onCompareIfApproved }] : []),
  ];
  return (
    <div className="flex flex-wrap items-center justify-between gap-inline-sm">
      <div className="flex items-center gap-inline-xs">
        <h2 id="home-waiting" tabIndex={-1} className="title-3 text-text-default">منتظر تو ({formatNumber(count)})</h2>
        <InfoTip term="منتظر تو">تصمیم‌هایی که فقط با تو گرفته می‌شوند: پیشنهادی که هنوز تأیید نکرده‌ای، پیش‌نویس متن تازه برای یک مورد مبنا، تناقض، مورد یا خروجی‌ای که تکیه‌گاهش عوض شده، و هر چه موعدش رسیده یا عددش کم است.</InfoTip>
      </div>
      {preview && items.length > 0 && <Menu label="پیش‌نمایش تأیید" align="end" trigger={<Button size="sm" variant="ghost" iconStart="Eye">پیش‌نمایش تأیید</Button>} items={items} />}
    </div>
  );
};

/**
 * «منتظر تو» on a section's page (decisions §۸۳, §۱۷۷): every decision that waits in that section, one row per group, each decided in place.
 * «خانه» lays the same set (core/waitingSet.ts) and the same cards out as one queue (WaitingQueue, §۱۸۱). «فکر» keeps only her own thoughts.
 */
export const WaitingDecisions: React.FC<WaitingDecisionsProps> = (p) => {
  const set = useMemo(
    () => waitingSet({ objects: p.objects, notes: p.notes, thoughts: p.thoughts, nodes: p.nodes, relationships: p.relationships, contradictions: p.contradictions, reviews: p.reviews, order: p.order, outputs: p.outputs, stale: p.stale, upkeep: p.upkeep, sectionsOf: p.sectionsOf, nodeId: p.nodeId, own: p.own }),
    [p.objects, p.notes, p.thoughts, p.nodes, p.relationships, p.contradictions, p.reviews, p.order, p.outputs, p.stale, p.upkeep, p.sectionsOf, p.nodeId, p.own],
  );
  const { proposals, reviews, drafts, upkeep, runs, count } = set;
  const outputs = set.outputs.map((x) => x.output);
  const say = waitingHints(set, p);
  const proposalHints = Object.fromEntries(proposals.flatMap((o) => { const h = say.proposal(o.id); return h ? [[o.id, h]] : []; })) as Record<string, string>;
  const upkeepIn = (k: UpkeepKind) => upkeep.filter((u) => u.kind === k);
  const all = p.allObjects ?? p.objects;
  const draftCard = (o: ContextObject) => <DraftCard key={o.id} object={o} nodes={p.nodes} hint={say.structure(o.id)} onApprove={() => p.onApproveDraft(o)} onReject={() => p.onRejectDraft(o)} onEdit={() => p.onOpenObject(o)} />;
  const outputCard = (d: GeneratedDeliverable, reasons: StaleAsset['reasons'], reasonAbove: boolean) => (
    <li key={d.id}>
      <OutputCard output={d} reasons={reasons} reasonAbove={reasonAbove} objects={all} changes={p.changes} onOpen={p.onOpenOutput && (() => p.onOpenOutput!(d.id))} onStillRight={p.onOutputStillRight && (() => p.onOutputStillRight!(d, reasons))} onEdit={p.onEditOutput && (() => p.onEditOutput!(d))} onRerequest={p.onRerequest && (() => p.onRerequest!(d))} />
    </li>
  );
  const reviewCard = (o: ContextObject) => (
    <li key={o.id}>
      <ReviewCard
        object={o} nodes={p.nodes} need={p.reviews?.get(o.id)} objects={all} changes={p.changes ?? []} behind={behindNames(o.id, { ...p, titleOf: say.titleOf })} hint={say.structure(o.id)}
        onTogether={p.proposals.together?.(o.id) && p.proposals.onTogether && (() => p.proposals.onTogether!(o.id))} onStillRight={p.onAcceptReview && (() => p.onAcceptReview!(o.id))} onEdit={() => p.onOpenObject(o)}
      />
    </li>
  );
  const groups: Array<{ id: WaitingGroup; count: number; render: () => React.ReactNode }> = [
    { id: 'contradictions', count: set.conflicts.length, render: () => p.renderContradictions(set.contradictions, p, true) },
    { id: 'due', count: set.due.length, render: () => <ThinkingList items={set.due} objects={p.objects} nodes={p.nodes} onConvert={p.onToKnowledge} acts={p.acts} assumption={p.assumption} {...p.thoughtSteps} inlineReview /> },
    { id: 'drafts', count: drafts.length, render: () => drafts.map(draftCard) },
    { id: 'proposals', count: proposals.length, render: () => <ProposalInbox {...p.proposals} objects={runs.order.map((id) => proposals.find((o) => o.id === id)!)} context={p.objects} conflicts={p.contradictions} relationships={p.relationships} nodes={p.nodes} keepOrder nested bare hints={proposalHints} runs={runs} /> },
    // «پیش‌نویس‌ها» a new text for THIS truth, «موردهای قدیمی» something it rests on: each says so in one line (decisions §۸۲)
    { id: 'reviews', count: reviews.length, render: () => <ul className="flex flex-col gap-stack-xs" aria-label={WAITING_GROUP_FA.reviews}>{reviews.map(reviewCard)}</ul> },
    // one change can leave several outputs behind: it is said once above them, as in «خروجی‌ها» (§۱۰۴)
    { id: 'outputs', count: outputs.length, render: () => staleTogether(outputs, p.stale ?? []).map((g, _i, all) => (
      <div key={g.outputs[0].id} className="flex flex-col gap-stack-xs">
        {g.outputs.length > 1 && <StaleReasons reasons={g.reasons} covers={all.length > 1 ? g.outputs.length : undefined} />}
        <ul className="flex flex-col gap-stack-xs">{g.outputs.map((d) => outputCard(d, g.reasons, g.outputs.length > 1))}</ul>
      </div>
    )) },
    ...UPKEEP_GROUPS.map((k) => ({ id: k, count: upkeepIn(k).length, render: () => (k === 'outcomes'
      ? <DueItems {...p.outcomes} decisions={p.outcomes.decisions.filter((o) => upkeepIn(k).some((u) => u.id === o.id))} heading={false} />
      : <ul className="flex flex-col divide-y divide-border-subtle" aria-label={WAITING_GROUP_FA[k]}>{upkeepIn(k).map((u) => (
        <li key={u.id} className="body flex items-start justify-between gap-inline-md py-stack-sm">
          <span className="min-w-space-0 flex-1 text-text-default">{u.title}</span>
          <span className="mb-lead"><Button size="sm" variant="ghost" aria-label={`${UPKEEP_ACT_FA[k]}: ${u.title}`} onClick={() => p.onUpkeep?.([u])}>{UPKEEP_ACT_FA[k]}</Button></span>
        </li>))}</ul>) })),
  ];
  /** a question answered in a form of its own is not a list to open first: one of a kind, or the numbers filled in together, go straight
   *  to that form (a row that opened onto one more button asked the same press twice, §۱۰۹) */
  const straight = (g: WaitingGroup): UpkeepItem[] | undefined => {
    if (g === 'outcomes' || !(UPKEEP_GROUPS as readonly string[]).includes(g)) return undefined;
    const items = upkeepIn(g as UpkeepKind);
    return items.length === 1 || g === 'numbers' ? items : undefined;
  };
  const counts = Object.fromEntries(groups.map((g) => [g.id, g.count])) as Record<WaitingGroup, number>;
  // nothing is open until she picks a group (decisions §۸۶), unless she was sent to one.
  // Each row opens and closes itself only: closing another group for her moved the page under her finger (§۱۰۹)
  const [open, setOpen] = useState<ReadonlySet<WaitingGroup>>(new Set());
  useEffect(() => {
    if (!p.group) return;
    const g = openGroupOf(counts, p.group);
    setOpen(new Set(g ? [g] : []));
    p.onGroupOpened?.();
  }, [p.group]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (id: WaitingGroup) => setOpen((cur) => { const n = new Set(cur); if (!n.delete(id)) n.add(id); return n; });
  const shown = groups.filter((g) => g.count > 0).sort((x, y) => WAITING_GROUPS.indexOf(x.id) - WAITING_GROUPS.indexOf(y.id));
  if (count === 0) return <p className="body text-text-subtle" data-testid="nothing-waits">اینجا چیزی منتظر تو نیست.</p>;
  return (
    <section className="flex flex-col gap-stack-md" aria-labelledby="home-waiting" data-testid="waiting-decisions">
      <WaitingHead count={count} preview={proposals.length + drafts.length > 0} onPreviewTruth={p.onPreviewTruth} onCompareIfApproved={p.onCompareIfApproved} />
      {/* decisions §۸۶: one row per group, by consequence, each with its count and why it matters; nothing is open until she picks
          one, so the first screen holds the whole of what waits. The chosen group opens in place under its row,
          whole (§۱۰۹: she asked for it, so a second press for «the rest» asked the same thing twice); when its last item is decided the
          group goes and the rows close up where she is. A long one can be closed from its end too, back at its row */}
      {shown.length > 0 && (
        <ul className="flex flex-col" aria-label="گروه‌های منتظر تو">
          {shown.map((g) => (
            <React.Fragment key={g.id}>
              <ListItem
                leading={GROUP_NUQTA[g.id] ? <Nuqta state={GROUP_NUQTA[g.id]!} size="sm" label={false} /> : <Icon name={GROUP_ICON[g.id]!} size="md" className="text-icon-subtle" />}
                // a contradiction with a red line is the heaviest thing on the page: its row reads first even closed (§۸۶)
                title={<span id={`waiting-row-${g.id}`} className={g.id === 'contradictions' ? 'headline' : undefined}>{`${WAITING_GROUP_FA[g.id]} (${formatNumber(g.count)})`}</span>}
                description={straight(g.id)?.length === 1 ? upkeepOneWhy(g.id as Exclude<UpkeepKind, 'outcomes'>, straight(g.id)![0].title) : waitingGroupWhy(g.id, p.reviews?.values() ?? [], 0)}
                {...(straight(g.id) ? { chevron: true, onClick: () => p.onUpkeep?.(straight(g.id)!) } : { expanded: open.has(g.id), controls: `waiting-body-${g.id}`, onClick: () => toggle(g.id) })}
              />
              {open.has(g.id) && !straight(g.id) && (
                <li id={`waiting-body-${g.id}`} className="flex flex-col gap-stack-sm border-b border-border-subtle pb-stack-md" data-group={g.id} data-testid="waiting-body">
                  <span id={`waiting-${g.id}`} />
                  {g.render()}
                  {g.count > LONG_GROUP && (
                    <div><Button size="sm" variant="ghost" className="-ms-inset-md" iconEnd="ChevronUp" onClick={() => { toggle(g.id); const row = document.getElementById(`waiting-row-${g.id}`)?.closest('button'); requestAnimationFrame(() => { row?.focus({ preventScroll: true }); row?.scrollIntoView({ block: 'center' }); }); }}>{`بستن ${WAITING_GROUP_FA[g.id]}`}</Button></div>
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
