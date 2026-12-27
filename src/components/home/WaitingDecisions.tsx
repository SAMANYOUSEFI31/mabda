/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ContextChange, ContextObject, ContextRelationship, Contradiction, GeneratedDeliverable, Note, ThoughtKind, TreeNode } from '../../types';
import { draftRenames } from '../../core/knowledgeGuess';
import { decisionRuns, structureReason } from '../../core/decisionOrder';
import { waitingBehind } from '../../core/decisionGraph';
import type { ReviewNeed, WaitingDecisions as DecisionOrder } from '../../core/decisionGraph';
import { staleTogether } from '../../core/impactEngine';
import type { StaleAsset } from '../../core/impactEngine';
import { thinkingSpace } from '../../core/thinkingSpace';
import { UPKEEP_ACT_FA, UPKEEP_GROUPS, WAITING_GROUPS, WAITING_GROUP_FA, upkeepOneWhy, waitingGroupWhy, openGroupOf } from '../../core/homeActions';
import type { WaitingGroup } from '../../core/homeActions';
import type { UpkeepItem, UpkeepKind } from '../../core/upkeep';
import { thoughtTitle } from '../../core/openDecisions';
import { labelOf, subtreeIds } from '../../core/nodeTree';
import { contradictionGroups } from '../../core/contradictionGroups';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import type { AboutTarget } from '../../core/thoughtAbout';
import { Button, Card, EmptyState, Icon, InfoTip, ListItem, Menu, Nuqta, Tag, formatNumber, thinkingLabel, PROVENANCE_LABEL } from '../../ui';
import type { IconName, NuqtaState } from '../../ui';

/** each group's mark (iconography.md): a nuqta says the state its items are in; what is asked by a date, a number or an output is not a
 *  state of knowledge, so it wears its own icon */
const GROUP_NUQTA: Partial<Record<WaitingGroup, NuqtaState>> = { contradictions: 'conflict', reviews: 'stale', proposals: 'proposed', drafts: 'revised', due: 'thought' };
const GROUP_ICON: Partial<Record<WaitingGroup, IconName>> = { outputs: 'Package', expired: 'CalendarX', outcomes: 'CalendarDays', suggested: 'TrendingUp', numbers: 'TrendingUp', unlinked: 'Link2' };
import { StaleReasons } from '../outputs/StaleReasons';
import { StaleWords } from '../outputs/StaleWords';
import { Names } from '../shared/Names';
import { ReviewEvidence } from '../knowledge/ReviewEvidence';
import { BeforeAfter } from '../shared/BeforeAfter';
import { DueItems } from './DueItems';
import { ProposalInbox } from '../knowledge/ProposalInbox';
import { ThinkingList } from '../thinking/ThinkingList';
import type { AssumptionHandlers } from '../thinking/AssumptionActions';
import { kindWord } from '../../core/kinds';
import { Facts } from '../shared/Facts';
import { joinMarked, joinNames } from '../../core/said';

/** past this many, the head of an open group has left a phone's screen: its end offers the way to close it */
const LONG_GROUP = 3;

type ProposalProps = React.ComponentProps<typeof ProposalInbox>;

export interface WaitingDecisionsProps {
  objects: ContextObject[];
  notes: Pick<Note, 'id' | 'nodeId' | 'content'>[];
  thoughts?: NoteThinkingItem[];
  nodes: TreeNode[];
  relationships?: ContextRelationship[];
  contradictions?: Contradiction[];
  renderContradictions?: (shown: Contradiction[]) => React.ReactNode;
  /** the «قدیمی» items asked about now, with their reason (decisionGraph.askedReviews) */
  reviews?: Map<string, ReviewNeed>;
  /** THE whole «قدیمی» (needsReview): a card names what waits for its answer */
  allReviews?: Map<string, ReviewNeed>;
  /** what waits, in the steps its relations give (decisionGraph.waitingDecisions) */
  order?: DecisionOrder;
  /** the outputs behind the truth that ask to be looked at (impactEngine.askedOutputs), and every one that is behind */
  outputs?: GeneratedDeliverable[];
  stale?: StaleAsset[];
  allStale?: StaleAsset[];
  onOpenOutput?: (id: string) => void;
  onOutputStillRight?: (d: GeneratedDeliverable, reasons: StaleAsset['reasons']) => void;
  onRerequest?: (d: GeneratedDeliverable) => void;
  /** «ویرایش» of an output, in the same dialog as in «خروجی‌ها» (OutputEditDialog) */
  onEditOutput?: (d: GeneratedDeliverable) => void;
  /** what a date or a loose number asks (core/upkeep.ts, §۱۱۴); `onUpkeep` opens the form its answer is given in, one or several together */
  upkeep?: UpkeepItem[];
  onUpkeep?: (items: UpkeepItem[]) => void;
  /** «نتیجه چه شد؟», answered in place */
  outcomes?: React.ComponentProps<typeof DueItems>;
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
  onReviseThought?: (item: NoteThinkingItem, text: string, kind: ThoughtKind | null, about?: AboutTarget[], nodeId?: string, facets?: string[], reviewBy?: string | null) => Promise<boolean>;
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
  assumption?: AssumptionHandlers;
  /** what else a thought whose day came can be answered with, the same steps as its row in «فکر» */
  thoughtSteps?: Pick<React.ComponentProps<typeof ThinkingList>, 'onSetAside' | 'onOptions' | 'optionCount' | 'optionTitles'>;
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
 * thought whose day came, a rewrite of a truth, a suggestion that came from outside and a truth gone «قدیمی» are not her open thoughts: they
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
  const reasonOf = (id: string) => (view.structure[id] ? structureReason(formatNumber(view.structure[id])) : undefined);
  const proposalHints = Object.fromEntries(proposalsHere.map((o) => [o.id, reasonOf(o.id)]).filter(([, r]) => r)) as Record<string, string>;
  const runs = decisionRuns(proposalsHere.map((o) => o.id), p.order ?? { stages: [] });
  const titleOf = (id: string) => (p.allObjects ?? p.objects).find((x) => x.id === id)?.title ?? id;
  // an item can wait for an open thought too (§۱۱۴): it is named with what it is, for it is not in this list
  const nameOf = (id: string) => { const t = p.thoughts?.find((x) => x.id === id); return t ? `${thinkingLabel(t.kind)} «${thoughtTitle(t)}»` : `«${titleOf(id)}»`; };
  for (const [id, on] of Object.entries(runs.waitsFor)) proposalHints[id] = [`منتظر ${joinMarked(on.map(nameOf))}`, proposalHints[id]].filter(Boolean).join('؛ ');
  for (const [id, others] of Object.entries(runs.withOthers)) { const th = others.filter((x) => p.thoughts?.some((t) => t.id === x)); if (th.length) proposalHints[id] = [`با ${joinMarked(th.map(nameOf))} با هم روشن می‌شود`, proposalHints[id]].filter(Boolean).join('؛ '); }
  // an output belongs to no one section, so a section's scope does not ask about it (spaceCounter counts it the same way)
  const outputs = p.nodeId ? [] : (p.stale ?? []).flatMap((s) => (p.outputs ?? []).filter((d) => d.id === s.deliverableId));
  const here = p.nodeId ? new Set(p.own ? [p.nodeId] : subtreeIds(p.nodes, p.nodeId)) : null;
  const upkeep = (p.upkeep ?? []).filter((u) => (here ? !!u.nodeId && here.has(u.nodeId) : true));
  const upkeepIn = (k: UpkeepKind) => upkeep.filter((u) => u.kind === k);
  const count = waitingTotal(view) + outputs.length + upkeep.length;
  const previewItems = [
    ...(p.onPreviewTruth ? [{ label: 'نمای کلی مبنا', icon: 'Workflow' as const, onSelect: p.onPreviewTruth }] : []),
    ...(p.onCompareIfApproved ? [{ label: 'فهرست آنچه عوض می‌شود', icon: 'GitCompareArrows' as const, onSelect: p.onCompareIfApproved }] : []),
  ];
  // a contradiction is ONE thing to decide however many pairs it holds (contradictionGroups)
  const conflictGroups = contradictionGroups(view.contradictions);
  const draftCard = (o: ContextObject) => (
    <Card key={o.id} padding="md" knowledge="revised" className="flex flex-col gap-stack-sm" aria-label={`پیش‌نویس در انتظار تأیید: ${o.title}`}>
      <span className="flex flex-col gap-stack-xs"><span className="headline text-text-default">{o.title}</span><Facts first="پیش‌نویس" type={o.type} sections={[nodeLabel(o.nodeId)]} labels={o.facets} rest={[o.provenance === 'Sample' && PROVENANCE_LABEL.Sample]} /></span>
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
  /** one change is asked once (§۱۰۹): what waits for this same answer is named here instead of standing as rows of its own */
  const behindLine = (id: string) => {
    const all = new Map([...(p.allReviews ?? [])].filter(([k, n]) => p.reviews?.has(k) || n.behind));
    const behind = waitingBehind(id, all);
    // one that waits for a second answer too says so: this answer alone does not settle it
    const also = (ids: string[]) => { const rest = [...new Set(ids)].filter((x) => x !== id && p.reviews?.has(x)); return rest.length ? ` (و جواب ${joinNames(rest.map(titleOf))})` : ''; };
    const gatesOf = (x: string) => (p.reviews?.has(x) ? [x] : all.get(x)?.behind ?? []);
    const items = behind.map((k) => `«${titleOf(k)}»${also(gatesOf(k))}`);
    const outs = (p.allStale ?? []).filter((s) => !p.stale?.some((x) => x.deliverableId === s.deliverableId)).flatMap((s) => {
      const gates = s.reasons.flatMap((r) => gatesOf(r.objectId));
      return gates.includes(id) ? (p.outputs ?? []).filter((d) => d.id === s.deliverableId).map((d) => `خروجی «${d.title}»${also(gates)}`) : [];
    });
    const names = [...items, ...outs];
    return names.length > 0 && <span className="body-sm text-text-subtle" data-testid="review-behind">منتظر همین جواب: <Names names={names} /></span>;
  };
  const outputCard = (d: GeneratedDeliverable, reasons: StaleAsset['reasons'], reasonAbove: boolean) => (
    <li key={d.id}>
      <Card padding="md" className="flex flex-col gap-stack-xs" data-testid="waiting-output">
        <span className="headline flex items-start gap-inline-sm text-text-default"><span className="mb-lead text-icon-subtle"><Icon name="Package" size="md" /></span>{p.onOpenOutput ? <button type="button" className="mb-textrow flex flex-1 items-start justify-between gap-inline-sm text-start" onClick={() => p.onOpenOutput!(d.id)}><span className="mb-textrow__say">{d.title}</span><span className="mb-lead shrink-0"><Icon name="ChevronLeft" size="sm" className="mb-flip text-icon-subtle" /></span></button> : d.title}</span>
        <StaleReasons reasons={reasons} hidden={reasonAbove} />
        <StaleWords output={d} reasons={reasons} objects={p.allObjects ?? p.objects} changes={p.changes} />
        <div className="flex flex-wrap gap-inline-sm">
          {p.onOutputStillRight && <Button size="sm" variant="secondary" iconStart="Check" onClick={() => p.onOutputStillRight!(d, reasons)}>هنوز درست است</Button>}
          {p.onEditOutput && <Button size="sm" variant="ghost" iconStart="Pencil" onClick={() => p.onEditOutput!(d)}>ویرایش</Button>}
          {p.onRerequest && <Button size="sm" variant="ghost" iconStart="RefreshCw" onClick={() => p.onRerequest!(d)}>درخواست دوباره</Button>}
        </div>
      </Card>
    </li>
  );
  const reviewCard = (o: ContextObject) => (
    <li key={o.id}>
      <Card padding="md" knowledge="stale" className="flex flex-col gap-stack-xs">
        <span className="headline text-text-default">{o.title}</span>
        <span className="body line-clamp-3 whitespace-pre-wrap text-text-default">{o.content}</span>
        {p.reviews?.get(o.id)
          ? <ReviewEvidence need={p.reviews.get(o.id)!} objects={p.allObjects ?? p.objects} changes={p.changes ?? []} titleOf={(id) => (p.allObjects ?? p.objects).find((x) => x.id === id)?.title ?? id} />
          : <span className="body-sm text-text-default">برای نگاه دوباره علامت خورده است.</span>}
        {behindLine(o.id)}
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
  const groups: Array<{ id: WaitingGroup; count: number; render: () => React.ReactNode }> = [
    { id: 'contradictions', count: conflictGroups.length, render: () => p.renderContradictions?.(view.contradictions) },
    { id: 'due', count: view.due.length, render: () => <ThinkingList items={view.due} objects={p.objects} onOpenObject={p.onOpenObject} nodes={p.nodes} workspaceId={p.workspaceId ?? p.objects[0]?.workspaceId} onConvert={p.onToKnowledge} onRevise={p.onReviseThought} onCreateSection={p.onCreateSection} assumption={p.assumption} {...p.thoughtSteps} inlineReview /> },
    { id: 'drafts', count: drafts.length, render: () => drafts.map(draftCard) },
    { id: 'proposals', count: proposalsHere.length, render: () => <ProposalInbox {...p.proposals} notes={p.notes} objects={runs.order.map((id) => proposalsHere.find((o) => o.id === id)!)} context={p.objects} conflicts={p.contradictions} relationships={p.relationships} nodes={p.nodes} keepOrder nested bare hints={proposalHints} runs={runs} /> },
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
      ? p.outcomes && <DueItems {...p.outcomes} decisions={p.outcomes.decisions.filter((o) => upkeepIn(k).some((u) => u.id === o.id))} heading={false} />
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
  // nothing is open until she picks a group (decisions §۸۶), unless she was sent to one (a new request, with a new nonce, opens it again).
  // Each row opens and closes itself only: closing another group for her moved the page under her finger (§۱۰۹)
  const [open, setOpen] = useState<ReadonlySet<WaitingGroup>>(new Set());
  useEffect(() => { const g = openGroupOf(counts, p.group?.id); setOpen(new Set(g ? [g] : [])); }, [p.group, p.nodeId, p.own]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (id: WaitingGroup) => setOpen((cur) => { const n = new Set(cur); if (!n.delete(id)) n.add(id); return n; });
  // the last waiting item of the section she was sent to is decided: the errand is over, so Home is the whole space again instead of
  // an empty section with a button to press (§۹۸). A section that had nothing from the start still says so
  const hadSome = useRef(false);
  useEffect(() => { hadSome.current = false; }, [p.nodeId, p.own]);
  useEffect(() => { if (count > 0) hadSome.current = true; else if (p.nodeId && hadSome.current) p.onClearScope?.(); }, [count, p.nodeId]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = groups.filter((g) => g.count > 0).sort((x, y) => WAITING_GROUPS.indexOf(x.id) - WAITING_GROUPS.indexOf(y.id));
  if (count === 0 && !p.nodeId) return null;
  return (
    <section className="flex flex-col gap-stack-md" aria-labelledby="home-waiting" data-testid="waiting-decisions">
      <div className="flex flex-wrap items-center justify-between gap-inline-sm">
        <div className="flex items-center gap-inline-xs">
          <h2 id="home-waiting" className="title-3 text-text-default">منتظر تو ({formatNumber(count)})</h2>
          <InfoTip term="منتظر تو">تصمیم‌هایی که فقط با تو گرفته می‌شوند: پیشنهادی که از بیرون آمده، پیش‌نویس متن تازه برای یک مورد مبنا، تناقض، مورد یا خروجی‌ای که تکیه‌گاهش عوض شده، و هر چه موعدش رسیده یا عددش کم است.</InfoTip>
        </div>
        {previewItems.length > 0 && proposalsHere.length + drafts.length > 0 && <Menu label="پیش‌نمایش تأیید" align="end" trigger={<Button size="sm" variant="ghost" iconStart="Eye">پیش‌نمایش تأیید</Button>} items={previewItems} />}
      </div>
      {/* opened from a section's counter: the section stays in sight, removable (the same chip «فکر» uses) */}
      {p.nodeId && (
        <div className="flex flex-wrap items-center gap-inline-xs" role="group" aria-label="فیلترهای فعال">
          <Tag onRemove={p.onClearScope} removeLabel="برداشتن فیلتر">{scopeLabel(p.nodeId)}</Tag>
        </div>
      )}
      {count === 0 && <EmptyState kind="filtered" title="در این بخش چیزی منتظر تو نیست" action={p.onClearScope && <Button variant="secondary" onClick={p.onClearScope}>همهٔ بخش‌ها</Button>} />}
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
                description={straight(g.id)?.length === 1 ? upkeepOneWhy(g.id as Exclude<UpkeepKind, 'outcomes'>, straight(g.id)![0].title) : waitingGroupWhy(g.id, p.reviews?.values() ?? [], p.nodeId ? 0 : (p.allStale ?? []).length - (p.stale ?? []).length)}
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
