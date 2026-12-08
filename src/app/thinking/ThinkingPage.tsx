/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** Thinking: notes and thoughts. */

import { useMemo } from 'react';
import { optionsOf } from '../../core/decisionOptions';
import { requestAdd } from '../../core/addRequest';
import { Button, PageHead, SegmentedControl } from '../../ui';
import { PageSuspense, lazyNamed } from '../lazy';
import { switchPage, useViewAxis, viewEnterClass } from '../../ui/pageTransition';
import type { ReadyScope } from '../shared';
import { ContradictionPanel } from '../../components/knowledge/ContradictionPanel';
import { conflictPartners, reviewsOutsideConflict } from '../../core/displayState';
import { canvasWaiting, spaceCounter } from '../../core/thinkingSpace';
import { planDecisions, waitingDecisions } from '../../core/decisionGraph';
import { formatNumber } from '../../ui/format';
import { LIMITS } from '../../core/limits';

/** separate chunks: loaded the first time they are needed (src/app/lazy.tsx) */
const ThinkingSpace = lazyNamed(() => import('../../components/thinking/ThinkingSpace'), 'ThinkingSpace', { warm: true });

const THINKING_ORDER = ['list', 'canvas'] as const;

export type ThinkingPageProps = Pick<ReadyScope, 'canJudge' | 'contradictions' | 'handleCheckContradictions' | 'handleKeepContradiction' | 'handleSeparateContradiction' | 'judgedToday' | 'judging' | 'vf' | 'currentWorkspace' | 'data' | 'focusNodeId' | 'goFocus' | 'setActiveTab' | 'setContextViewMode' | 'revealWhenThere' | 'handleAcceptProposal' | 'handleAcceptReview' | 'reviewNeeds' | 'handleAssumptionWork' | 'handleReviewAssumption' | 'handleApproveDraft' | 'handleConvertItem' | 'handleDeriveThought' | 'handleRejectDraft' | 'handleRejectProposal' | 'handleReplaceWithProposal' | 'handleReviseThought' | 'handleSynthesizeThought' | 'handleSetAsideThought' | 'createSection' | 'nodes' | 'openContext' | 'openTogether' | 'previewTruth' | 'renderCanvas' | 'setCompare' | 'openMemory' | 'setIsImportOpen' | 'openDecisionOptions' | 'setPackTarget' | 'setSpaceNode' | 'spaceOwn' | 'setSpaceOwn' | 'setThinkingView' | 'setThoughtDialog' | 'spaceNode' | 'spaceKinds' | 'setSpaceKinds' | 'startSectionFromThought' | 'startThoughtAi' | 'thinking' | 'thinkingView' | 'workspaceContexts'>;

export function ThinkingPage({ canJudge, contradictions, handleCheckContradictions, handleKeepContradiction, handleSeparateContradiction, judgedToday, judging, vf, currentWorkspace, data, focusNodeId, goFocus, setActiveTab, setContextViewMode, revealWhenThere, handleAcceptProposal, handleAcceptReview, reviewNeeds, handleAssumptionWork, handleReviewAssumption, handleApproveDraft, handleConvertItem, handleDeriveThought, handleRejectDraft, handleRejectProposal, handleReplaceWithProposal, handleReviseThought, handleSynthesizeThought, handleSetAsideThought, createSection, nodes, openContext, openTogether, previewTruth, renderCanvas, setCompare, openMemory, setIsImportOpen, openDecisionOptions, setPackTarget, setSpaceNode, spaceOwn, setSpaceOwn, setThinkingView, setThoughtDialog, spaceNode, spaceKinds, setSpaceKinds, startSectionFromThought, startThoughtAi, thinking, thinkingView, workspaceContexts }: ThinkingPageProps) {
  const axis = useViewAxis(thinkingView, THINKING_ORDER);
  const reviewsOnly = useMemo(() => reviewsOutsideConflict(reviewNeeds, conflictPartners(workspaceContexts, contradictions)), [reviewNeeds, workspaceContexts, contradictions]);
  // the open concurrent units: a member of one is confirmed with the others, never alone (ConcurrentDecisionDialog)
  const togetherPlan = useMemo(() => waitingDecisions(planDecisions(workspaceContexts, data.relationships)).stages.flat().filter((u) => u.concurrent).map((u) => u.ids), [workspaceContexts, data.relationships]);
  // §۷۶: the canvas is for arranging thoughts; what waits for a decision is decided in the list. The canvas names the same group
  // with the same count (spaceCounter: what the list's heading and Home's «منتظر تو» count) and opens it, so the two views never
  // seem to hold two different «فکر»
  const canvasWait = useMemo(() => canvasWaiting(spaceCounter({ objects: workspaceContexts, notes: data.notes, thoughts: thinking, nodes, relationships: data.relationships, contradictions: vf.contradictions ? contradictions : undefined, reviews: reviewsOnly })), [workspaceContexts, data.notes, thinking, nodes, data.relationships, vf.contradictions, contradictions, reviewsOnly]);
  const toWaiting = canvasWait.count > 0
    ? <Button size="sm" variant="ghost" iconStart="ListChecks" onClick={() => { setSpaceNode(canvasWait.open.nodeId); setSpaceOwn(!!canvasWait.open.own); setSpaceKinds({ kinds: ['waiting'] }); switchPage(() => setThinkingView('list')); }}>{`منتظر تو (${formatNumber(canvasWait.count)})`}</Button>
    : undefined;
  return (
        <div className="space-y-stack-lg">
          {/* the page frame every page shares (decisions.md §۵۳ ۹): the header spans the frame like Home's; the list keeps the 680px
              reading column (§۵۱) with the filters in the margin beside it. Only the canvas takes the whole main area; the header stays
              in the frame in both views so «فهرست / بوم» does not move under the pointer */}
          <div className="mb-page-frame"><PageHead
            title="فکر" context={currentWorkspace.name}
            info={{ term: 'فکر', text: 'هرچه هنوز مطمئن نیستی این‌جاست، حتی فرضی که رویش کار می‌کنی. فقط با تأیید خودت حقیقت می‌شود.' }}
            // the list's «فیلترها (n)» (ThinkingSpace puts it here: its state is the list's); the canvas has its own tools
            tools={thinkingView === 'list' ? <span id="thinking-filter-slot" className="contents" /> : toWaiting}
            toolsEnd
            // adding a thought is the top bar's «افزودن» (and the phone bar's): one way for one thing (patterns.md §۳)
            views={<SegmentedControl
              label="نمای فکر"
              fullWidth="phone"
              value={thinkingView}
              onChange={(id) => switchPage(() => setThinkingView(id as 'list' | 'canvas'))}
              items={[{ id: 'list', label: 'فهرست', icon: 'ListChecks' }, { id: 'canvas', label: 'بوم', icon: 'Presentation' }]}
            />}
          /></div>
          {/* keyed by the view: a new view fades in place like a new page (taste-review.md «تعویض نما»), built in a transition */}
          <div key={thinkingView} className={viewEnterClass} data-axis={axis}>
          {thinkingView === 'canvas' ? renderCanvas('thinking') : (
            <div className="mb-page-frame">
            <PageSuspense><ThinkingSpace
        // no «داخل بخش …» bar over the list: its section is the filter chip above it, removable there (a second bar said it twice)
        // two truths that do not agree are a decision that waits for her, like a proposal or a draft: «فکر» is where such decisions
        // are made (decisions.md §۴۹الف, §۵۱), so they are one group of «منتظر تو» and the filters scope them like the rest
        contradictions={vf.contradictions ? contradictions : undefined}
        renderContradictions={(shown) => <ContradictionPanel nested contradictions={shown} nodes={nodes} onKeep={handleKeepContradiction} onSeparate={handleSeparateContradiction} check={canJudge ? { busy: judging, onCheck: handleCheckContradictions, used: judgedToday, cap: LIMITS.decisionJudgmentsPerDay } : undefined} />}
        workspaceId={currentWorkspace.id}
        objects={workspaceContexts}
        notes={data.notes}
        nodes={nodes}
        relationships={data.relationships}
        thoughts={thinking}
        nodeId={spaceNode}
        presetKinds={spaceKinds}
        onPresetUsed={() => setSpaceKinds(undefined)}
        own={spaceOwn}
        onOwnChange={setSpaceOwn}
        onNodeChange={(id) => { setSpaceNode(id); setSpaceOwn(false); }}
        onNewThought={() => requestAdd({ kind: 'thought', nodeId: spaceNode, scoped: true })}
        onCompareIfApproved={() => setCompare({ mode: 'pending', scopeNodeId: spaceNode })}
        onOptions={(item) => void openDecisionOptions(item)}
        optionTitles={(item) => optionsOf((data?.notes ?? []).find((n) => n.id === item.noteId)?.content ?? '', item.endLine ?? item.line, workspaceContexts, nodes).map((o) => o.title)}
        optionCount={(item) => optionsOf((data?.notes ?? []).find((n) => n.id === item.noteId)?.content ?? '', item.endLine ?? item.line, workspaceContexts, nodes).length}
        onToKnowledge={handleConvertItem}
        onReviseThought={handleReviseThought}
        onCreateSection={createSection}
        onDeriveThought={handleDeriveThought}
        onSetAside={(item) => void handleSetAsideThought(item)}
        onSynthesizeThought={handleSynthesizeThought}
        onThinkWithAi={startThoughtAi}
        onOpenObject={(o) => openContext(o)}
        assumption={{ onWork: handleAssumptionWork, onReview: handleReviewAssumption }}
        onAcceptReview={(id) => void handleAcceptReview(id)}
        reviews={reviewsOnly}
        changes={data.changes ?? []}
        allObjects={data.objects ?? []}
        onApproveDraft={handleApproveDraft}
        onRejectDraft={handleRejectDraft}
        proposals={{
          together: (id) => { const u = togetherPlan.find((x) => x.includes(id)); return u?.filter((x) => x !== id); }, onTogether: openTogether,
          onAccept: handleAcceptProposal, onReplace: handleReplaceWithProposal, onEdit: (o) => openContext(o), onReject: handleRejectProposal,
          onOpenImport: () => setIsImportOpen(true), onOpenPack: () => setPackTarget({ title: currentWorkspace.name }), onOpenMemory: () => openMemory('memory'),
        }}
              onPreviewTruth={previewTruth}
              onToSection={(item) => startSectionFromThought(item)}
              // into that section of the truth (the «بخش» control shows where she is and the way out), in the structure view
              onGoToNode={(nodeId) => { goFocus(nodeId); setContextViewMode('doc'); setActiveTab('context'); revealWhenThere(`node-${nodeId}`); }}
            /></PageSuspense>
            </div>
          )}
          </div>
        </div>
  );
}
