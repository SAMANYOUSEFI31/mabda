/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** Home: where to start — what needs you, this week, waiting decisions, the inbox, recent changes. */

import { PendingAnswer } from '../../components/shared/PendingAnswer';
import { AttentionPanel, hasDecisionOrder } from '../../components/home/AttentionPanel';
import { HomeSections } from '../../components/home/HomeSections';
import { InheritNoticeList } from '../../components/home/InheritNoticeList';
import { requestAdd } from '../../core/addRequest';
import { gapAnswer, gapDraft } from '../../core/homeActions';
import { resolveNodeId } from '../../core/nodeTree';
import { CHANGE_KIND_FA } from '../../core/changeLog';
import { compareRangeFor } from '../../core/truthCompare';
import { GapHaveDialog } from '../../components/home/GapHaveDialog';
import { useMemo, useState } from 'react';
import { WaitingDecisions } from '../../components/home/WaitingDecisions';
import type { WaitingGroup } from '../../core/homeActions';
import { ContradictionPanel } from '../../components/knowledge/ContradictionPanel';
import { reviewsOutsideConflict } from '../../core/displayState';
import { planDecisions, waitingDecisions } from '../../core/decisionGraph';
import { LIMITS } from '../../core/limits';
import { spaceTally } from '../../core/spaceTally';
import { contradictionGroups } from '../../core/contradictionGroups';
import { conflictPartners } from '../../core/displayState';
import { spaceCounter, thoughtTotal } from '../../core/thinkingSpace';
import { openQuickStartOnQuestions } from '../../core/quickStartSummary';
import { firstSteps } from '../../core/spaceTemplates';
import { readyLine, readyRequestsFor } from '../../core/readyRequests';
import { Button, EmptyState, PageHead, SegmentedControl } from '../../ui';
import { formatNumber } from '../../ui/format';
import { prefersReducedMotion } from '../../ui/motion';
import type { ReadyScope } from '../shared';


export type HomePageProps = Pick<ReadyScope, 'pendingExternalWorkspace' | 'setPendingExternalWorkspace' | 'attentionGaps' | 'attentionSpec' | 'contradictions' | 'currentWorkspace' | 'data' | 'deliverables' |  'flips' | 'focusNodeId' | 'goFocus' | 'handleAcceptReview' | 'handleHomeAct' | 'handlePatchObject' | 'handleSaveContextObject' | 'homeAllOpen' | 'homePlan' | 'homeView' | 'openThinkingSpace' | 'inheritNotices' | 'markInheritSeen' | 'nodes' | 'openContext' | 'openTogether' | 'revealWhenThere' | 'reviewNeeds' | 'setActiveTab' | 'setAiRequest' | 'setCompare' | 'setContextViewMode' | 'openNotes' | 'setHomeAllOpen' | 'setIsImportOpen' | 'setImportPackId' | 'setIsOnboardingOpen' | 'setIsPacksOpen' | 'stale' | 'thinking' |  'vf' | 'waiting' | 'waitingOrdered' | 'wid' | 'workspaceContexts' | 'waitScope' | 'setWaitScope' | 'canJudge' | 'judging' | 'judgedToday' | 'handleCheckContradictions' | 'handleKeepContradiction' | 'handleSeparateContradiction' | 'handleAcceptProposal' | 'handleReplaceWithProposal' | 'handleRejectProposal' | 'handleApproveDraft' | 'handleRejectDraft' | 'handleAssumptionWork' | 'handleReviewAssumption' | 'handleConvertItem' | 'handleReviseThought' | 'createSection' | 'previewTruth' | 'openMemory' | 'setPackTarget'>;

/** something of hers is already here: knowledge, a thought, a note or a to-do. Only with none of it is Home the empty page (UX-05). */
export const homeHasStarted = (p: { knowledge: number; actions: number; openThoughts: number; notes: number }): boolean => p.knowledge + p.actions + p.openThoughts + p.notes > 0;

export function HomePage({ pendingExternalWorkspace, setPendingExternalWorkspace, attentionGaps, attentionSpec, contradictions, currentWorkspace, data, deliverables,  flips, focusNodeId, goFocus, handleAcceptReview, handleHomeAct, handlePatchObject, handleSaveContextObject, homeAllOpen, homePlan, homeView, openThinkingSpace, inheritNotices, markInheritSeen, nodes, openContext, openTogether, revealWhenThere, reviewNeeds, setActiveTab, setAiRequest, setCompare, setContextViewMode, openNotes, setHomeAllOpen, setIsImportOpen, setImportPackId, setIsOnboardingOpen, setIsPacksOpen, stale, thinking,  vf, waiting, waitingOrdered, wid, workspaceContexts, waitScope, setWaitScope, canJudge, judging, judgedToday, handleCheckContradictions, handleKeepContradiction, handleSeparateContradiction, handleAcceptProposal, handleReplaceWithProposal, handleRejectProposal, handleApproveDraft, handleRejectDraft, handleAssumptionWork, handleReviewAssumption, handleConvertItem, handleReviseThought, createSection, previewTruth, openMemory, setPackTarget }: HomePageProps) {
  const reviewsOnly = useMemo(() => reviewsOutsideConflict(reviewNeeds, conflictPartners(workspaceContexts, contradictions)), [reviewNeeds, workspaceContexts, contradictions]);
  // the open concurrent units: a member of one is confirmed with the others, never alone (ConcurrentDecisionDialog)
  const togetherPlan = useMemo(() => waitingDecisions(planDecisions(workspaceContexts, data.relationships)).stages.flat().filter((u) => u.concurrent).map((u) => u.ids), [workspaceContexts, data.relationships]);
  // «منتظر تو» (decisions.md §۸۳): every waiting decision, decided here with its own buttons; nowhere else
  const waitingDecisionsNode = (
    <WaitingDecisions
      objects={workspaceContexts} notes={data.notes} thoughts={thinking} nodes={nodes} relationships={data.relationships}
      contradictions={vf.contradictions ? contradictions : undefined}
      renderContradictions={(shown) => <ContradictionPanel nested bare contradictions={shown} nodes={nodes} onKeep={handleKeepContradiction} onSeparate={handleSeparateContradiction} check={canJudge ? { busy: judging, onCheck: handleCheckContradictions, used: judgedToday, cap: LIMITS.decisionJudgmentsPerDay } : undefined} />}
      reviews={reviewsOnly} changes={data.changes ?? []} allObjects={data.objects ?? []} workspaceId={currentWorkspace.id}
      nodeId={waitScope.nodeId} own={waitScope.own} group={waitScope.group} onClearScope={() => setWaitScope({})}
      onOpenObject={(o) => openContext(o)} onAcceptReview={(id) => void handleAcceptReview(id)}
      onApproveDraft={handleApproveDraft} onRejectDraft={handleRejectDraft}
      onToKnowledge={handleConvertItem} onReviseThought={handleReviseThought} onCreateSection={createSection}
      assumption={{ onWork: handleAssumptionWork, onReview: handleReviewAssumption }}
      onPreviewTruth={previewTruth} onCompareIfApproved={() => setCompare({ mode: 'pending', scopeNodeId: waitScope.nodeId })}
      closedByDefault={typeof location !== 'undefined' && new URLSearchParams(location.search).get('home') === 'chips'}
      proposals={{
        together: (id) => { const u = togetherPlan.find((x) => x.includes(id)); return u?.filter((x) => x !== id); }, onTogether: openTogether,
        onAccept: handleAcceptProposal, onReplace: handleReplaceWithProposal, onEdit: (o) => openContext(o), onReject: handleRejectProposal,
        onOpenImport: () => setIsImportOpen(true), onOpenPack: () => setPackTarget({ title: currentWorkspace.name }), onOpenMemory: () => openMemory('memory'),
      }}
    />
  );
  // PROTOTYPE (Home comparison, «?home=two»): a calm «امروز» with one row per waiting group, and «بازبینی» holding the decisions
  const twoViews = typeof location !== 'undefined' && new URLSearchParams(location.search).get('home') === 'two';
  const [homeMode, setHomeMode] = useState<'today' | 'review'>('today');
  const waitCount = useMemo(() => spaceCounter({ objects: workspaceContexts, notes: data?.notes ?? [], thoughts: thinking, nodes, reviews: reviewsOnly, contradictions: vf.contradictions ? contradictions : undefined })().waiting, [workspaceContexts, data?.notes, thinking, nodes, reviewsOnly, contradictions, vf.contradictions]);
  const reviewMode = twoViews && waitCount > 0 && homeMode === 'review';
  const waitingSummaryNode = (
    <WaitingDecisions
      objects={workspaceContexts} notes={data.notes} thoughts={thinking} nodes={nodes} relationships={data.relationships}
      contradictions={vf.contradictions ? contradictions : undefined} reviews={reviewsOnly} workspaceId={currentWorkspace.id}
      onOpenObject={(o) => openContext(o)} onApproveDraft={handleApproveDraft} onRejectDraft={handleRejectDraft} onToKnowledge={handleConvertItem}
      proposals={{ onAccept: handleAcceptProposal, onReplace: handleReplaceWithProposal, onEdit: (o) => openContext(o), onReject: handleRejectProposal }}
      summary={{ onOpen: (g) => { setWaitScope({ group: { id: g, n: Date.now() } }); setHomeMode('review'); window.scrollTo({ top: 0 }); } }}
    />
  );
  const toWaiting = (group?: WaitingGroup) => { setWaitScope({ group: group && { id: group, n: Date.now() } }); revealWhenThere(group ? `waiting-${group}` : 'home-waiting'); };
  const openThoughts = (data?.thoughts ?? []).filter((t) => t.status === 'open'); // a thought with no kind is a thought too (§۸۴) // the latest few, for the margin
  // «فکر باز» is counted by the thinking space's own rule (spaceCounter), so the row says what tapping it lists
  const thoughtCount = thoughtTotal(spaceCounter({ objects: workspaceContexts, notes: data?.notes ?? [], thoughts: thinking, nodes, reviews: reviewNeeds })());
  // the census by the rule that draws each item's nuqta (spaceTally.ts): «قدیمی» is THE one (needsReview), «تناقض» is counted the
  // way «فکر» and «منتظر تو» count it (one per thing to decide), and a truth is counted once, under the state the tree shows it in
  const count = spaceTally(workspaceContexts, thoughtCount, { reviews: reviewNeeds, partners: conflictPartners(workspaceContexts, contradictions), conflictGroups: contradictionGroups(contradictions).length });
  // «در این فضا»: each state once, with the word «منبع حقیقت» and «فکر» use for it, and a way to where those things are; a row other
  // than «حقیقت» shows only when there is one (no «۰ تناقض»: silence is not a promise that there is none, gate 2)
  const stateRows = [
    { state: 'truth' as const, count: count.inMabna, label: 'مورد در مبنا', always: true, onSelect: () => { setActiveTab('context'); setContextViewMode('doc'); } },
    // «تناقض»، «قدیمی» و «پیشنهاد» are not counted here: each is a group of «منتظر تو» on this same page, with its count (§۸۳,
    // one thing, one place, one name). The census keeps what lives elsewhere: truths, open thoughts, outputs
    { state: 'thought' as const, count: count.thoughts, label: 'فکر باز', onSelect: () => openThinkingSpace() },
    { icon: 'Package' as const, count: deliverables.length, label: 'خروجی', onSelect: () => setActiveTab('assets') },
  ];
  const started = homeHasStarted({ knowledge: workspaceContexts.length, actions: homePlan.total, openThoughts: openThoughts.length, notes: data?.notes?.length ?? 0 });
  const inheritNotice = inheritNotices.length > 0 ? <InheritNoticeList notices={inheritNotices} max={3} onSeen={markInheritSeen} onOpenSection={(id) => { setActiveTab('context'); setContextViewMode('doc'); goFocus(id); }} onOpenObject={(id) => { const o = workspaceContexts.find((x) => x.id === id); if (o) openContext(o); }} /> : null;
  const [haveGap, setHaveGap] = useState<{ key: string; label: string; nodeId: string } | null>(null);
  // the ORDER of the decisions that wait (what rests on what) and the decisions that keep changing: the one thing on Home that is an
  // analysis, not a step, so it waits behind a disclosure named for what it holds, at the page's end, opening right under itself
  // (§۴۴). It used to be «جزئیات بیشتر», a drawer that also held the due decisions (now opened by their own «نگه‌داری» row) and a
  // second disclosure, «تغییرهای ۷ روز اخیر», that opened below the card under it and repeated «آخرین تغییرها» (decisions.md §۷۹)
  const order = vf.waitingDecisions && hasDecisionOrder(waiting, []);
  const hasDetails = order || flips.length > 0;
  const homeAll = homeAllOpen && hasDetails && (
    <div id="home-all" className="mb-appear flex flex-col gap-stack-lg">
      <AttentionPanel heading={false} waiting={vf.waitingDecisions ? waiting : { stages: [] }} structure={waitingOrdered.structure} flips={flips} titleOf={(id) => workspaceContexts.find((o) => o.id === id)?.title ?? id} onOpenObject={(id) => { const o = workspaceContexts.find((x) => x.id === id); if (o) openContext(o); }} onOpenUnit={openTogether} />
    </div>
  );
  // the latest three CHANGED ITEMS, newest first, whenever they were (not «today»: a day away must not empty it; the date says
  // how old each is), one line per item, so three edits of one truth do not fill all three lines (decisions.md §۴۹)
  const recent = (data?.changes ?? []).slice().sort((a, b) => b.at.localeCompare(a.at)).filter((c, i, all) => workspaceContexts.some((o) => o.id === c.objectId) && all.findIndex((x) => x.objectId === c.objectId) === i).slice(0, 3).map((c) => ({ id: c.id, text: `«${workspaceContexts.find((o) => o.id === c.objectId)!.title}» ${CHANGE_KIND_FA[c.kind]}`, at: c.at }));
  // «مقایسهٔ حقیقت» sits under «آخرین تغییرها», the list it continues (as «همهٔ فکرها» under «آخرین فکرها»), not alone in the title's
  // «⋯»; it opens on a range that holds every change shown there (a fixed «۷ روز اخیر» opened empty when they were older, §۷۹)
  const compare = workspaceContexts.length > 0 && recent.length > 0 ? () => setCompare({ ...compareRangeFor(recent[recent.length - 1].at, new Date()), scopeNodeId: focusNodeId ?? undefined }) : undefined;
  return (
        <div className="mb-page-frame space-y-stack-lg">
          <GapHaveDialog gap={haveGap} objects={workspaceContexts} nodes={nodes} onClose={() => setHaveGap(null)} onPick={(o) => handlePatchObject(o.id, { slotKey: haveGap!.key, expectedUpdatedAt: o.updatedAt })} />
          {/* «خانه» answers «what needs me now» (patterns.md §۸): no main button of its own; «افزودن» is the top bar's (and the phone
              bar's). The one outward step of the loop (truth → another tool) is visible where there is room; the rest are occasional
              (decisions.md §۴, §۲۶: grouped by job). PageHead puts all of it in the title's «⋯» on a phone */}
          <PageHead
            title="خانه" context={currentWorkspace.name}
            actions={started ? [{ label: 'درخواست برای ابزار دیگر', icon: 'PackageOpen', onSelect: () => setAiRequest({ scopeNodeId: '' }) }] : []}
          />
          {pendingExternalWorkspace?.wid === wid && <PendingAnswer onImport={() => { setImportPackId(pendingExternalWorkspace.packId ?? null); setPendingExternalWorkspace(null); setIsImportOpen(true); }} onDismiss={() => setPendingExternalWorkspace(null)} />}
          {!started && (() => {
            // §۳۷، §۴۸: the shortest way to the first real thing is writing it, not a wizard: «شروع سریع» waits in the account menu.
            // §۵۹: the example and the places fit the template the space was made from (a shop is not asked about allergies)
            const first = firstSteps(data?.workspace.purpose, data?.workspace.startTemplate, new Map(nodes.map((n) => [n.id, n.label])));
            const ready = readyRequestsFor(data?.workspace.purpose, data?.workspace.startTemplate, nodes)[0]?.items ?? [];
            return (
              <EmptyState
                title="اولین چیزی را که می‌دانی بنویس"
                description={`مثلاً ${first.example}. اول «فکر» می‌شود؛ جا و نوعش را بعد هم می‌شود عوض کرد.`}
                action={(
                  <span className="flex flex-col items-start gap-stack-md">
                    <span className="flex flex-wrap items-center gap-inline-sm">
                      <Button variant="primary" iconStart="Plus" onClick={() => requestAdd({ kind: 'thought' })}>نوشتن اولین فکر</Button>
                      {/* the same name as the page menus' entry for the same box (one thing, one name): «چسباندن متن» promised her text would become
                          thoughts, the line above says «اول فکر می‌شود», but this box keeps a document as notes. Short lists go in «نوشتن
                          اولین فکر» (several lines become several thoughts); a whole document comes here */}
                      <Button variant="ghost" iconStart="FolderInput" onClick={() => setIsImportOpen(true)}>وارد کردن متن</Button>
                      {/* a blank page asks her to recall what to write; a few questions fitted to the space let her recognise it
                          instead (Nielsen 6). They work with no AI and leave confirmed truths, so they belong where she starts */}
                      <Button variant="ghost" onClick={() => { openQuickStartOnQuestions(true); setIsOnboardingOpen(true); }}>چند سؤال</Button>
                    </span>
                    {first.sections.length > 0 && (
                      <span className="flex flex-col items-start gap-stack-xs" role="group" aria-label="یا از یک بخش شروع کن">
                        <span className="body-sm text-text-subtle">یا از یک بخش شروع کن:</span>
                        <span className="flex flex-wrap gap-inline-xs">
                          {first.sections.map((s) => <Button personal key={s.id} size="sm" variant="secondary" onClick={() => requestAdd({ kind: 'thought', nodeId: s.id })}>{s.label}</Button>)}
                        </span>
                      </span>
                    )}
                    {/* the other way to a first truth: her own AI asks her what the work needs and the answer comes back as suggestions
                        (§۸۰). The ready requests of this space, named for what she gets; each opens the request filled in, all editable */}
                    {ready.length > 0 && (
                      <span className="flex flex-col items-start gap-stack-xs" role="group" aria-label="یا از هوش مصنوعی خودت بخواه" data-testid="home-ready">
                        <span className="body-sm text-text-subtle">یا از هوش مصنوعی خودت بخواه:</span>
                        <span className="flex flex-wrap gap-inline-xs">
                          {ready.map((x) => <Button key={x.id} size="sm" variant="secondary" iconStart="PackageOpen" onClick={() => setAiRequest({ scopeNodeId: '', kind: x.kind, request: readyLine(x), scopeNodeIds: x.scopeNodeIds, withChildren: true })}>{x.title}</Button>)}
                        </span>
                      </span>
                    )}
                  </span>
                )}
              />
            );
          })()}
          {twoViews && started && waitCount > 0 && (
            <SegmentedControl label="نمای خانه" value={homeMode} onChange={(v) => setHomeMode(v as 'today' | 'review')} items={[{ id: 'today', label: 'امروز' }, { id: 'review', label: `بازبینی (${formatNumber(waitCount)})` }]} />
          )}
          {reviewMode && waitingDecisionsNode}
          {started && !reviewMode && (
            <HomeSections
              sections={homeView}
              waiting={twoViews ? waitingSummaryNode : waitingDecisionsNode}
              waitingScoped={!!waitScope.nodeId}
              onAct={handleHomeAct}
              onHaveGap={(g) => setHaveGap({ ...g, nodeId: resolveNodeId(nodes, g.nodeId) })}
              onAnswerGap={(g) => { const at = { ...g, nodeId: resolveNodeId(nodes, g.nodeId) }; openContext(gapDraft(at, wid), at.nodeId); }}
              truthCount={count.truth}
              tally={stateRows}
              thoughts={openThoughts.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3).map((t) => ({ id: t.id, text: t.text, at: t.createdAt }))}
              openThoughtCount={thoughtCount}
              notes={(() => {
                // every note, in «فکر» (decisions.md §۸۴), the same place search opens a note in
                const list = data?.notes ?? [];
                return list.length ? { count: list.length, onOpen: () => openNotes() } : undefined;
              })()}
              onOpenThinking={() => openThinkingSpace()}
              recent={recent}
              allOpen={homeAllOpen}
              // the details are wide, so they open after the list AND its margin; when the margin runs longer, bring their top into
              // view so opening never looks like nothing happened (§۴۴). Reduced motion: an instant jump
              onToggleAll={() => setHomeAllOpen((v) => { if (!v) setTimeout(() => document.getElementById('home-all')?.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' }), 60); return !v; })}
              more={homeAll || undefined}
              hasMore={hasDetails}
              onlyFlips={!order}
              onCompare={compare}
              notice={inheritNotice}
              gapsFor={attentionSpec?.title}
            />
          )}
          {/* calm news, below the to-do and OUTSIDE it: it is not a task, so it is not counted in «همه (N)»; three at a time, the rest open in place */}
          {!started && inheritNotice}
          {!started && homeAll}
        </div>
  );
}
