/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** Home: where to start — what needs you, this week, waiting decisions, the inbox, recent changes. */

import { AttentionPanel } from '../../components/home/AttentionPanel';
import { DueItems } from '../../components/home/DueItems';
import { HomeSections } from '../../components/home/HomeSections';
import { InheritNoticeList } from '../../components/home/InheritNoticeList';
import { ContradictionPanel } from '../../components/knowledge/ContradictionPanel';
import { ProposalInbox } from '../../components/knowledge/ProposalInbox';
import { ThinkingList } from '../../components/thinking/ThinkingList';
import { LIMITS } from '../../core/limits';
import { requestAdd } from '../../core/addRequest';
import { convertedTo } from '../../core/thinkingMarkers';
import { gapAnswer, gapDraft } from '../../core/homeActions';
import { resolveNodeId } from '../../core/nodeTree';
import { CHANGE_KIND_FA } from '../../core/changeLog';
import { spaceTally } from '../../core/spaceTally';
import { firstSteps } from '../../core/spaceTemplates';
import { Button, Card, EmptyState, IconButton, Menu, PageHead } from '../../ui';
import { prefersReducedMotion } from '../../ui/motion';
import { Deferred, lazyNamed } from '../lazy';
import type { ReadyScope } from '../shared';

/** separate chunks: loaded the first time they are needed (src/app/lazy.tsx) */
const ChangesPanel = lazyNamed(() => import('../../components/knowledge/ChangesPanel'), 'ChangesPanel');

export type HomePageProps = Pick<ReadyScope, 'attentionGaps' | 'attentionSpec' | 'canJudge' | 'changesOpen' | 'contradictions' | 'currentWorkspace' | 'data' | 'deliverables' | 'dueAssumptions' | 'dueDecisions' | 'dueProps' |  'flips' | 'focusNodeId' | 'goFocus' | 'handleAcceptProposal' | 'handleAcceptReview' | 'handleCheckContradictions' | 'handleConvertItem' | 'handleDeriveThought' | 'handleHomeAct' | 'handleKeepContradiction' | 'handleRejectProposal' | 'handleReplaceWithProposal' | 'handleReviseThought' | 'handleSaveContextObject' | 'handleSeparateContradiction' | 'homeAllOpen' | 'homePlan' | 'homeView' | 'openThinkingSpace' | 'inheritNotices' | 'judgedToday' | 'judging' | 'markInheritSeen' | 'nodes' | 'openContext' | 'revealWhenThere' | 'reviewNeeds' | 'setActiveTab' | 'setAiRequest' | 'setChangesOpen' | 'setCompare' | 'setContextViewMode' | 'setHomeAllOpen' | 'setIsImportOpen' | 'setIsMemoryOpen' | 'setIsOnboardingOpen' | 'setIsPacksOpen' | 'setPackTarget' | 'setWeeklyOpen' | 'stale' |  'thinking' | 'vf' | 'waiting' | 'waitingOrdered' | 'weekly' | 'weeklyDue' | 'wid' | 'workspaceContexts'>;

/** something of hers is already here: knowledge, a thought, a note or a to-do. Only with none of it is Home the empty page (UX-05). */
export const homeHasStarted = (p: { knowledge: number; actions: number; openThoughts: number; notes: number }): boolean => p.knowledge + p.actions + p.openThoughts + p.notes > 0;

export function HomePage({ attentionGaps, attentionSpec, canJudge, changesOpen, contradictions, currentWorkspace, data, deliverables, dueAssumptions, dueDecisions, dueProps,  flips, focusNodeId, goFocus, handleAcceptProposal, handleAcceptReview, handleCheckContradictions, handleConvertItem, handleDeriveThought, handleHomeAct, handleKeepContradiction, handleRejectProposal, handleReplaceWithProposal, handleReviseThought, handleSaveContextObject, handleSeparateContradiction, homeAllOpen, homePlan, homeView, openThinkingSpace, inheritNotices, judgedToday, judging, markInheritSeen, nodes, openContext, revealWhenThere, reviewNeeds, setActiveTab, setAiRequest, setChangesOpen, setCompare, setContextViewMode, setHomeAllOpen, setIsImportOpen, setIsMemoryOpen, setIsOnboardingOpen, setIsPacksOpen, setPackTarget, setWeeklyOpen, stale,  thinking, vf, waiting, waitingOrdered, weekly, weeklyDue, wid, workspaceContexts }: HomePageProps) {
  const openThoughts = (data?.thoughts ?? []).filter((t) => t.status === 'open' && !!t.kind); // the same thoughts the thinking space lists (thoughtItem drops one without a kind), so the counts agree
  const count = spaceTally(workspaceContexts, openThoughts.length);
  // «در این فضا»: each state once, with the word «منبع حقیقت» and «فکر» use for it, and a way to where those things are
  const stateRows = [
    { state: 'truth' as const, count: count.truth, label: 'حقیقت', always: true, onSelect: () => { setActiveTab('context'); setContextViewMode('doc'); } },
    { state: 'stale' as const, count: count.stale, label: 'قدیمی', onSelect: () => openThinkingSpace(undefined, ['waiting']) },
    { state: 'proposed' as const, count: count.proposed, label: 'پیشنهاد منتظر تأیید', onSelect: () => openThinkingSpace(undefined, ['waiting']) },
    { state: 'thought' as const, count: count.thoughts, label: 'فکر باز', onSelect: () => openThinkingSpace(undefined, ['idea', 'question', 'assumption', 'open_decision']) },
    { icon: 'Package' as const, count: deliverables.length, label: 'خروجی', onSelect: () => setActiveTab('assets') },
  ];
  const started = homeHasStarted({ knowledge: workspaceContexts.length, actions: homePlan.total, openThoughts: openThoughts.length, notes: data?.notes?.length ?? 0 });
  const inheritNotice = inheritNotices.length > 0 ? <InheritNoticeList notices={inheritNotices} max={3} onSeen={markInheritSeen} onOpenSection={(id) => { setActiveTab('context'); setContextViewMode('doc'); goFocus(id); }} onOpenObject={(id) => { const o = workspaceContexts.find((x) => x.id === id); if (o) openContext(o); }} /> : null;
  // «جزئیات بیشتر» opens right under itself, at the page's width (proximity, decisions.md §۴۴); before the first step there is no to-do
  const homeAll = homeAllOpen && (workspaceContexts.length > 0 || homePlan.total > 0) && (
            <div id="home-all" className="mb-appear flex flex-col gap-stack-lg">
          <AttentionPanel
            nodes={nodes}
            specTitle={attentionSpec?.title ?? ''}
            gaps={attentionGaps}
            contradictionCount={contradictions.length}
            staleCount={stale.length}
            reviews={[...reviewNeeds.entries()].map(([id, need]) => ({ id, title: workspaceContexts.find((o) => o.id === id)?.title ?? id, dependencyTitles: need.changedDependencies.map((d) => workspaceContexts.find((o) => o.id === d.id)?.title ?? d.id) }))}
            waiting={waiting}
            structure={waitingOrdered.structure}
            flips={flips}
            titleOf={(id) => workspaceContexts.find((o) => o.id === id)?.title ?? id}
            weeklyDue={weeklyDue}
            showWeekly={vf.weeklyReview}
            showWaiting={vf.waitingDecisions}
            onOpenWeekly={() => setWeeklyOpen(true)}
            onOpenObject={(id) => { const o = workspaceContexts.find((x) => x.id === id); if (o) openContext(o); }}
            onAcceptReview={handleAcceptReview}
            proposedCount={workspaceContexts.filter((o) => o.status === 'Proposed').length}
            onAnswerGap={(gap, answer) => { void handleSaveContextObject(gapAnswer({ ...gap, nodeId: resolveNodeId(nodes, gap.nodeId) }, answer, wid)); }}
            onOpenAssets={() => setActiveTab('assets')}
            onOpenChanges={() => { setChangesOpen(true); setTimeout(() => document.getElementById('changes')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); }}
          />

          {/* «انتظار در برابر نتیجه» is not counted on Home (owner decision, docs/ux/decisions.md §۴۲): a verdict that is due waits in
              «منتظر تو» (the due items below), and each expectation is read on its monitored truth */}

          {(thinking.some((i) => (i.kind === 'question' || i.kind === 'open_decision') && !convertedTo(i, workspaceContexts)) || dueAssumptions.length + dueDecisions.length > 0) && (
            <Card panel id="open-thinking" className="flex flex-col gap-stack-md" aria-label="سؤال‌ها و تصمیم‌های باز">
              <div className="flex flex-col gap-stack-xs">
                <h2 className="title-3 text-text-default">سؤال‌ها و تصمیم‌های باز</h2>
                <p className="body-sm text-text-subtle">سؤال‌ها و تصمیم‌های بازِ فکرهایت، از خط‌های یادداشت‌ها و از فکرهایی که خودت ثبت کرده‌ای؛ همهٔ بخش‌ها اینجا جمع می‌شوند. یادداشت‌ها هرگز در خروجی‌ها و بسته‌ها نمی‌آیند.</p>
              </div>
              <ThinkingList
                items={thinking.filter((i) => (i.kind === 'question' || i.kind === 'open_decision') && !convertedTo(i, workspaceContexts))}
                objects={workspaceContexts}
                nodes={nodes}
                onConvert={handleConvertItem}
                onRevise={handleReviseThought}
                onDerive={handleDeriveThought}
                onGoToNode={(nodeId) => { setActiveTab('context'); setContextViewMode('doc'); revealWhenThere(`node-${nodeId}`); /* waits until the section is there, like «رفتن به بخش» elsewhere: not a fixed delay */ }}
              />
              <DueItems {...dueProps} />
            </Card>
          )}

          {changesOpen && <Deferred when={changesOpen}><ChangesPanel onCompare={() => setCompare({ mode: 'week' })} open={changesOpen} onToggle={() => setChangesOpen((v) => !v)} changes={data?.changes ?? []} objects={workspaceContexts} relationships={data?.relationships ?? []} deliverables={deliverables} nodes={nodes} onOpenAssets={() => setActiveTab('assets')} /></Deferred>}

          {vf.contradictions && <ContradictionPanel contradictions={contradictions} nodes={nodes} onKeep={handleKeepContradiction} onSeparate={handleSeparateContradiction} check={canJudge ? { busy: judging, onCheck: handleCheckContradictions, used: judgedToday, cap: LIMITS.decisionJudgmentsPerDay } : undefined} />}

          {vf.proposals && <ProposalInbox
            objects={workspaceContexts}
            nodes={nodes}
            onAccept={handleAcceptProposal}
            onReplace={handleReplaceWithProposal}
            onEdit={(o) => openContext(o)}
            onReject={handleRejectProposal}
            onOpenImport={() => setIsImportOpen(true)}
            onOpenPack={() => setPackTarget({ title: currentWorkspace.name })}
            onOpenMemory={() => setIsMemoryOpen(true)}
          />}

            </div>
          );
  return (
        <div className="mb-page-frame space-y-stack-lg">
          {/* «خانه» answers «what needs me now» (patterns.md §۸): no main button of its own; «افزودن» is the top bar's (and the phone
              bar's). The one outward step of the loop (truth → another tool) is visible where there is room; the rest are occasional
              (decisions.md §۴, §۲۶: grouped by job). PageHead puts all of it in the title's «⋯» on a phone */}
          <PageHead
            title="خانه" context={currentWorkspace.name}
            moreLabel="بیشتر"
            actions={workspaceContexts.length > 0 ? [{ label: 'درخواست برای ابزار دیگر', icon: 'PackageOpen', onSelect: () => setAiRequest({ scopeNodeId: '' }) }] : []}
            more={workspaceContexts.length > 0 ? [
              { label: 'وارد کردن پاسخ ابزار دیگر', icon: 'FolderInput', onSelect: () => setIsImportOpen(true) },
              { label: 'بسته‌های دانش', icon: 'Bookmark', onSelect: () => setIsPacksOpen(true) },
              { divider: true },
              { label: 'مقایسهٔ حقیقت در دو لحظه', icon: 'GitCompareArrows', onSelect: () => setCompare({ mode: 'week', scopeNodeId: focusNodeId ?? undefined }) },
              { label: 'بازبینی هفتگی', icon: 'CalendarCheck', onSelect: () => setWeeklyOpen(true) },
            ] : []}
          />
          {!started && (() => {
            // §۳۷، §۴۸: the shortest way to the first real thing is writing it, not a wizard: «شروع سریع» waits in the account menu.
            // §۵۹: the example and the places fit the template the space was made from (a shop is not asked about allergies)
            const first = firstSteps(data?.workspace.purpose, data?.workspace.startTemplate, new Map(nodes.map((n) => [n.id, n.label])));
            return (
              <EmptyState
                title="اولین چیزی را که می‌دانی بنویس"
                description={`مثلاً ${first.example}. اول «فکر» می‌شود؛ جا و نوعش را بعد هم می‌شود تعیین کرد.`}
                action={(
                  <span className="flex flex-col items-center gap-stack-md">
                    <span className="flex flex-wrap items-center justify-center gap-inline-sm">
                      <Button variant="primary" iconStart="Plus" onClick={() => requestAdd({ kind: 'thought' })}>نوشتن اولین فکر</Button>
                      <Button variant="ghost" iconStart="FolderInput" onClick={() => setIsMemoryOpen(true)}>یا یک متن بچسبان</Button>
                    </span>
                    {first.sections.length > 0 && (
                      <span className="flex flex-col items-center gap-stack-xs" role="group" aria-label="یا از یک بخش شروع کن">
                        <span className="body-sm text-text-subtle">یا از یک بخش شروع کن:</span>
                        <span className="flex flex-wrap justify-center gap-inline-xs">
                          {first.sections.map((s) => <Button personal key={s.id} size="sm" variant="secondary" onClick={() => requestAdd({ kind: 'thought', nodeId: s.id })}>{s.label}</Button>)}
                        </span>
                      </span>
                    )}
                  </span>
                )}
              />
            );
          })()}
          {started && (
            <HomeSections
              sections={homeView}
              onAct={handleHomeAct}
              onAnswerGap={(g) => { const at = { ...g, nodeId: resolveNodeId(nodes, g.nodeId) }; openContext(gapDraft(at, wid), at.nodeId); }}
              truthCount={count.truth}
              tally={stateRows}
              thoughts={openThoughts.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3).map((t) => ({ id: t.id, text: t.text, at: t.createdAt }))}
              openThoughtCount={openThoughts.length}
              onOpenThinking={() => openThinkingSpace()}
              // the latest three CHANGED ITEMS, newest first, whenever they were (not «today»: a day away must not empty it; the date says
              // how old each is), one line per item, so three edits of one truth do not fill all three lines (decisions.md §۴۹)
              recent={(data?.changes ?? []).slice().sort((a, b) => b.at.localeCompare(a.at)).filter((c, i, all) => workspaceContexts.some((o) => o.id === c.objectId) && all.findIndex((x) => x.objectId === c.objectId) === i).slice(0, 3).map((c) => ({ id: c.id, text: `«${workspaceContexts.find((o) => o.id === c.objectId)!.title}» ${CHANGE_KIND_FA[c.kind]}`, at: c.at }))}
              allOpen={homeAllOpen}
              // the details are wide, so they open after the list AND its margin; when the margin runs longer, bring their top into
              // view so opening never looks like nothing happened (§۴۴). Reduced motion: an instant jump
              onToggleAll={() => setHomeAllOpen((v) => { if (!v) setTimeout(() => document.getElementById('home-all')?.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' }), 60); return !v; })}
              more={homeAll || undefined}
              notice={inheritNotice}
            />
          )}
          {/* calm news, below the to-do and OUTSIDE it: it is not a task, so it is not counted in «همه (N)»; three at a time, the rest open in place */}
          {!started && inheritNotice}
          {!started && homeAll}
        </div>
  );
}
