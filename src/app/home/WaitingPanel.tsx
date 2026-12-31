/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** «منتظر تو» with everything it needs from the app: the whole space's on «خانه», one section's on its own page (decisions §۸۳, §۱۷۷). */

import { useCallback, useMemo, useState } from 'react';
import { nowMs } from '../../core/clock';
import { withAssumptions } from '../../core/assumptions';
import { planDecisions, waitingDecisions } from '../../core/decisionGraph';
import { LIMITS } from '../../core/limits';
import { outputPlace } from '../../core/outputPlace';
import type { SectionPlace } from '../../core/place';
import { WaitingDecisions } from '../../components/home/WaitingDecisions';
import type { WaitingProps } from '../../components/home/WaitingDecisions';
import { WaitingQueue } from '../../components/home/WaitingQueue';
import { ContradictionPanel } from '../../components/knowledge/ContradictionPanel';
import { OutputEditDialog } from '../../components/outputs/OutputEditDialog';
import { useToast } from '../../ui';
import { endTextUndo } from '../shell/textUndo';
import type { ReadyScope } from '../shared';
import type { ContextObject, GeneratedDeliverable } from '../../types';

export type WaitingPanelProps = Pick<ReadyScope, 'openNoteRow' | 'thoughtActs' | 'contradictions' | 'currentWorkspace' | 'data' | 'deliverables' | 'handleAcceptReview' | 'openUpkeep' | 'upkeep' | 'dueProps' | 'nodes' | 'openContext' | 'openTogether' | 'reviewNeeds' | 'setActiveTab' | 'setCompare' | 'stale' | 'openStale' | 'openReviews' | 'handleOutputStillRight' | 'handleEditOutput' | 'openDecisionOptions' | 'optionsOfThought' | 'rerequestOutput' | 'setFocusAsset' | 'openThought' | 'thinking' | 'vf' | 'waiting' | 'workspaceContexts' | 'landing' | 'setLanding' | 'canJudge' | 'judging' | 'judgedToday' | 'handleCheckContradictions' | 'handleKeepContradiction' | 'handleSeparateContradiction' | 'handleAcceptProposal' | 'handleReplaceWithProposal' | 'handleRejectProposal' | 'handleApproveDraft' | 'handleRejectDraft' | 'handleAssumptionWork' | 'handleReviewAssumption' | 'handleConvertItem' | 'previewTruth' | 'metricHandlers' | 'openAtTop'> & {
  /** a section's page: what waits in that section */
  within?: SectionPlace;
  /** «خانه» with nothing waiting: what it says instead */
  empty?: React.ReactNode;
};

export function WaitingPanel({ within, empty = null, metricHandlers, openAtTop, openNoteRow, thoughtActs, contradictions, currentWorkspace, data, deliverables, handleAcceptReview, openUpkeep, upkeep, dueProps, nodes, openContext, openTogether, reviewNeeds, setActiveTab, setCompare, stale, openStale, openReviews, handleOutputStillRight, handleEditOutput, openDecisionOptions, optionsOfThought, rerequestOutput, setFocusAsset, openThought, thinking, vf, waiting, workspaceContexts, landing, setLanding, canJudge, judging, judgedToday, handleCheckContradictions, handleKeepContradiction, handleSeparateContradiction, handleAcceptProposal, handleReplaceWithProposal, handleRejectProposal, handleApproveDraft, handleRejectDraft, handleAssumptionWork, handleReviewAssumption, handleConvertItem, previewTruth}: WaitingPanelProps) {
  // the open concurrent units: a member of one is confirmed with the others, never alone (ConcurrentDecisionDialog)
  const togetherPlan = useMemo(() => waitingDecisions(planDecisions(workspaceContexts, data.relationships)).stages.flat().filter((u) => u.concurrent).map((u) => u.ids), [workspaceContexts, data.relationships]);
  // an output is corrected where it is asked about, in the one dialog «خروجی‌ها» uses (§۱۱۹, §۱۲۴)
  const toast = useToast();
  const [editing, setEditing] = useState<string | null>(null);
  const edited = editing ? deliverables.find((d) => d.id === editing) : undefined;
  const withThoughts = useMemo(() => withAssumptions(workspaceContexts, data.thoughts, { reviewed: true }), [workspaceContexts, data.thoughts]);
  const sectionsOf = useCallback((d: GeneratedDeliverable) => outputPlace(d, withThoughts, nodes).nodeIds, [withThoughts, nodes]);
  /** from a suggestion back to what it was made from here */
  const originOf = (o: ContextObject) => {
    const src = o.source;
    if (src?.thoughtId && data.thoughts.some((t) => t.id === src.thoughtId)) return { of: 'thought' as const, onOpen: () => openThought(src.thoughtId!) };
    const note = src?.noteId ? data.notes.find((n) => n.id === src.noteId) : undefined;
    if (note) return { of: 'note' as const, onOpen: () => openNoteRow(note.id, note.nodeId) };
    return src?.outputId && deliverables.some((d) => d.id === src.outputId) ? { of: 'output' as const, onOpen: () => { setActiveTab('assets'); setFocusAsset({ id: src.outputId!, n: nowMs() }); } } : undefined;
  };
  // «منتظر تو» (decisions §۸۳, §۱۸۱): every waiting decision, decided here with its own buttons; the same things and the same acts, laid out for the place
  const props: WaitingProps = {
    objects: workspaceContexts, notes: data.notes, thoughts: thinking, nodes, relationships: data.relationships,
    contradictions: vf.contradictions ? contradictions : undefined,
    renderContradictions: (shown, acts, check, said) => <ContradictionPanel nested bare said={said} contradictions={shown} nodes={nodes} onKeep={acts.onKeepContradiction} onSeparate={acts.onSeparateContradiction} check={canJudge && check ? { busy: judging, onCheck: handleCheckContradictions, used: judgedToday, cap: LIMITS.decisionJudgmentsPerDay } : undefined} />,
    onKeepContradiction: handleKeepContradiction, onSeparateContradiction: handleSeparateContradiction,
    reviews: openReviews, allReviews: reviewNeeds, order: waiting,
    outputs: deliverables, stale: openStale, allStale: stale, onOpenOutput: (id) => { setActiveTab('assets'); setFocusAsset({ id, n: nowMs() }); }, onOutputStillRight: handleOutputStillRight, onRerequest: (d) => void rerequestOutput(d),
    onEditOutput: (d) => { endTextUndo(toast); setEditing(d.id); },
    changes: data.changes ?? [], allObjects: data.objects ?? [],
    upkeep, onUpkeep: openUpkeep, outcomes: dueProps,
    nodeId: within?.nodeId, own: within?.own, sectionsOf,
    onOpenObject: (o) => openContext(o), onAcceptReview: (id, here) => handleAcceptReview(id, false, undefined, here),
    onApproveDraft: handleApproveDraft, onRejectDraft: handleRejectDraft,
    onToKnowledge: handleConvertItem, acts: thoughtActs,
    assumption: { onWork: handleAssumptionWork, onReview: handleReviewAssumption },
    thoughtSteps: { onOptions: (item) => void openDecisionOptions(item), optionTitles: (item) => optionsOfThought(item).map((o) => o.title) },
    onPreviewTruth: previewTruth, onCompareIfApproved: () => setCompare({ mode: 'pending', scopeNodeId: within?.nodeId }),
    proposals: { originOf,
      together: (id) => { const u = togetherPlan.find((x) => x.includes(id)); return u?.filter((x) => x !== id); }, onTogether: openTogether,
      onAccept: handleAcceptProposal, onReplace: handleReplaceWithProposal, onEdit: (o) => openContext(o, undefined, undefined, { edit: true }), onReject: handleRejectProposal,
    },
  };
  return (
    <>
    {within
      ? <WaitingDecisions {...props} group={landing?.group} onGroupOpened={() => setLanding(undefined)} />
      : <WaitingQueue
        key={currentWorkspace.id} {...props} workspaceId={currentWorkspace.id} metrics={data.metrics ?? []} measurements={data.measurements ?? []}
        onRecordNumber={metricHandlers.onRecordOne} onConfirmNumber={metricHandlers.onConfirm} onRemoveNumber={metricHandlers.onRemove} openAtTop={openAtTop} empty={empty}
      />}
    {edited && <OutputEditDialog key={edited.id} output={edited} reasons={stale.find((x) => x.deliverableId === edited.id)?.reasons ?? []} objects={withThoughts} changes={data.changes} onClose={() => setEditing(null)} onSave={handleEditOutput} />}
    </>
  );
}
