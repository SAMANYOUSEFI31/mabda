/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** The dialogs of knowledge: detail, compare, options, effect, reader, batch, memory import, archive. Each lazy dialog loads the first time it is opened. */

import { defaultNodeId, labelOf } from '../../core/nodeTree';
import { convertedTo } from '../../core/thinkingMarkers';
import { livingRelations, thoughtTitle } from '../../core/openDecisions';
import { labelsOf } from '../../core/labels';
import { compareOpening } from '../../core/truthCompare';
import { useMemo, useState } from 'react';
import { itemsMoveEffect } from '../../core/scopeMove';
import type { ContextObject } from '../../types';
import { thinkingLabel } from '../../ui';
import { dataApi } from '../../services/dataApi';
import { Deferred, lazyNamed } from '../lazy';
import type { ReadyScope } from '../shared';

/** separate chunks: loaded the first time they are needed (src/app/lazy.tsx) */
const ChangeSectionDialog = lazyNamed(() => import('../../components/shared/ChangeSectionDialog'), 'ChangeSectionDialog');
const ArchiveDialog = lazyNamed(() => import('../../components/knowledge/ArchiveDialog'), 'ArchiveDialog');
const ContextDetailModal = lazyNamed(() => import('../../components/knowledge/ContextDetailModal'), 'ContextDetailModal', { warm: true });
const ConcurrentDecisionDialog = lazyNamed(() => import('../../components/knowledge/ConcurrentDecisionDialog'), 'ConcurrentDecisionDialog');
const DecisionOptionsDialog = lazyNamed(() => import('../../components/knowledge/DecisionOptionsDialog'), 'DecisionOptionsDialog');
const KnowledgeBatchDialog = lazyNamed(() => import('../../components/knowledge/KnowledgeBatchDialog'), 'KnowledgeBatchDialog');
const MemoryImportDialog = lazyNamed(() => import('../../components/knowledge/MemoryImportDialog'), 'MemoryImportDialog');
const NodeEffectDialog = lazyNamed(() => import('../../components/knowledge/NodeEffectDialog'), 'NodeEffectDialog');
const NodeReaderDialog = lazyNamed(() => import('../../components/knowledge/NodeReaderDialog'), 'NodeReaderDialog');
const ChangesDialog = lazyNamed(() => import('../../components/knowledge/ChangesDialog'), 'ChangesDialog');
const TruthCompareDialog = lazyNamed(() => import('../../components/knowledge/TruthCompareDialog'), 'TruthCompareDialog');

export type KnowledgeDialogsProps = Pick<ReadyScope, 'arrange' | 'thinkAboutObject' | 'openNoteRow' | 'handleAcceptProposal' | 'handleReplaceWithProposal' | 'handleRejectProposal' | 'activeTab' | 'allChangesOpen' | 'setAllChangesOpen' | 'flips' | 'createSection' | 'archiveOpen' | 'attempt' | 'compare' | 'contradictions' | 'currentWorkspace' | 'currentWorkspaceId' | 'data' | 'deliverables' | 'effectNodeId' | 'focusNodeId' | 'handleAcceptReview' | 'handleApproveDraft' | 'handleArchiveContext' | 'handleChooseOption' | 'handleDecideTogether' | 'togetherId' | 'setTogetherId' | 'openTogether' | 'handlePatchObject' | 'handleProposeBatch' | 'handleRejectDraft' | 'handleSaveContextObject' | 'handleSetDependencies' | 'handleUpdateNote' | 'isBatchOpen' | 'isContextModalOpen' | 'isMemoryOpen' | 'memoryMode' | 'measurements' | 'metricHandlers' | 'metrics' | 'modalDefaultNodeId' | 'nodes' | 'openContext' | 'leaveForm' | 'opening' | 'openThinkingSpace' | 'optionsItem' | 'optionsNote' | 'patch' | 'readNodeId' | 'reload' | 'reviewNeeds' | 'selectedContextObject' | 'archiveSection' | 'setActiveTab' | 'setAiRequest' | 'setArchiveOpen' | 'setContextViewMode' | 'openNotes' | 'revealWhenThere' | 'setCompare' | 'setEffectNodeId' | 'setIsBatchOpen' | 'closeContext' | 'leaveContext' | 'setIsMemoryOpen' | 'setOptionsItemKey' | 'setReadNodeId' | 'setThoughtDialog' | 'setWs' | 'thinking' | 'toast' | 'wid' | 'workspaceContexts' | 'workspaces' | 'effectAside' | 'setEffectAside'>;

export function KnowledgeDialogs({ arrange, thinkAboutObject, openNoteRow, handleAcceptProposal, handleReplaceWithProposal, handleRejectProposal, activeTab, allChangesOpen, setAllChangesOpen, flips, createSection, archiveOpen, archiveSection, attempt, compare, contradictions, currentWorkspace, currentWorkspaceId, data, deliverables, effectNodeId, focusNodeId, handleAcceptReview, handleApproveDraft, handleArchiveContext, handleChooseOption, handleDecideTogether, togetherId, setTogetherId, openTogether, handlePatchObject, handleProposeBatch, handleRejectDraft, handleSaveContextObject, handleSetDependencies, handleUpdateNote, isBatchOpen, isContextModalOpen, isMemoryOpen, memoryMode, measurements, metricHandlers, metrics, modalDefaultNodeId, nodes, openContext, leaveForm, opening, openThinkingSpace, optionsItem, optionsNote, patch, readNodeId, reload, reviewNeeds, selectedContextObject, setActiveTab, setAiRequest, setArchiveOpen, setContextViewMode, openNotes, revealWhenThere, setCompare, setEffectNodeId, setIsBatchOpen, closeContext, leaveContext, setIsMemoryOpen, setOptionsItemKey, setReadNodeId, setThoughtDialog, setWs, thinking, toast, wid, workspaceContexts, workspaces, effectAside, setEffectAside }: KnowledgeDialogsProps) {
  const knownLabels = useMemo(() => labelsOf(data?.objects ?? [], data?.thoughts ?? [], data?.deliverables ?? []), [data?.objects, data?.thoughts, data?.deliverables]);
  const living = useMemo(() => livingRelations(data?.relationships ?? [], thinking), [data?.relationships, thinking]);
  const [moving, setMoving] = useState<ContextObject | null>(null);
  return (
    <>
    <Deferred when={!!moving}>{moving && <ChangeSectionDialog nodes={nodes} from={moving.nodeId} onClose={() => setMoving(null)} onCreateSection={createSection}
      effectOf={(to) => { const e = itemsMoveEffect([moving], to, workspaceContexts, nodes, data?.relationships ?? [], new Date()); return [...e.redLines, ...e.reach]; }}
      onMove={(to) => { const name = nodes.find((n) => n.id === to)?.label; return arrange([{ id: moving.id, nodeId: to, expectedUpdatedAt: moving.updatedAt }], `«${moving.title}» به ${name ? `«${name}»` : 'بخش تازه'} رفت.`); }} />}</Deferred>
    <Deferred when={archiveOpen}><ArchiveDialog open={archiveOpen} initialSection={archiveSection ?? 'knowledge'} workspaceId={wid} nodes={nodes} workspaces={workspaces} currentWorkspaceId={wid} onClose={() => setArchiveOpen(false)} onChanged={() => void reload(wid)} onWorkspacesChange={setWs} /></Deferred>
    <Deferred when={!!togetherId}><ConcurrentDecisionDialog
      open={!!togetherId}
      anchorId={togetherId}
      objects={workspaceContexts}
      relationships={data?.relationships ?? []}
      titleOf={(id) => workspaceContexts.find((o) => o.id === id)?.title ?? 'موردی که دیگر نیست'}
      onClose={() => setTogetherId(null)}
      onDecide={handleDecideTogether}
      onOpenOne={(id) => { const o = workspaceContexts.find((x) => x.id === id); setTogetherId(null); if (o) openContext(o, undefined, () => setTogetherId(togetherId)); }}
    /></Deferred>
    <Deferred when={isContextModalOpen}><ContextDetailModal
      isOpen={isContextModalOpen}
      leaveRef={leaveForm}
      opening={opening}
      object={selectedContextObject}
      conflicts={contradictions}
      onClose={closeContext}
      onSave={handleSaveContextObject}
      onApproveDraft={handleApproveDraft}
      onRejectDraft={handleRejectDraft}
      onDecideProposal={{ accept: handleAcceptProposal, replace: handleReplaceWithProposal, reject: handleRejectProposal }}
      onArchive={handleArchiveContext}
      nodes={nodes}
      onCreateSection={createSection}
      workspaceId={currentWorkspace.id}
      defaultNodeId={modalDefaultNodeId}
      allObjects={workspaceContexts}
      knownLabels={knownLabels}
      onProposeBatch={handleProposeBatch}
      thoughts={thinking.filter((t) => !convertedTo(t, workspaceContexts))}
      // a thought around this truth opens «فکر» on its section (which also holds the thoughts that name it), not the whole space
      onOpenThinking={() => { const at = selectedContextObject?.nodeId; leaveContext(); openThinkingSpace(at); }}
      onWriteAsAssumption={(text, nodeId, kind) => {
        leaveContext();
        setThoughtDialog({ nodeId, initialKind: kind ?? 'assumption', initialText: text });
      }}
      onChangeSection={(object) => { leaveContext(); setMoving(object); }}
      onThinkAbout={(object) => {
        leaveContext();
        thinkAboutObject(object);
      }}
      metrics={metrics}
      measurements={measurements}
      workspaceChanges={data?.changes ?? []}
      onSaveMonitor={metricHandlers.onSaveMonitor}
      onStopMonitor={metricHandlers.onStopMonitor}
      onRecordNumber={metricHandlers.onRecordOne}
      onConfirmNumber={metricHandlers.onConfirm}
      onRemoveNumber={metricHandlers.onRemove}
      relationships={living}
      onSetDependencies={handleSetDependencies}
      reviewNeed={selectedContextObject ? reviewNeeds.get(selectedContextObject.id) : undefined}
      timesChanged={flips.find((f) => f.id === selectedContextObject?.id)?.times}
      // an archived or replaced item still has its title (the history names it); an id is never shown (§۴۹)
      titleOf={(id) => { const o = workspaceContexts.find((x) => x.id === id) ?? data?.objects?.find((x) => x.id === id); const t = o ? undefined : thinking.find((x) => x.id === id); return o?.title ?? (t ? `${thinkingLabel(t.kind)}: ${thoughtTitle(t)}` : 'موردی که دیگر نیست'); }}
      onAcceptReview={handleAcceptReview}
      deliverables={deliverables}
      notes={data?.notes ?? []}
      onOpenNote={(id, nodeId) => { leaveContext(); openNoteRow(id, nodeId); }}
      onOpenAssets={() => { leaveContext(); setActiveTab('assets'); }}
      onOpenRelated={(o) => openContext(o)}
      onPatchObject={handlePatchObject}
      onSetAside={(o, nodeId) => { leaveContext(); setEffectAside(o); setEffectNodeId(nodeId); }}
      onOpenTogether={(id) => { leaveContext(); openTogether(id); }}
    /></Deferred>
    {/* the comparison opens on a range that holds the latest changes Home shows (a fixed «۷ روز اخیر» opened empty when they were older, §۷۹) */}
    <Deferred when={!!allChangesOpen}><ChangesDialog open={!!allChangesOpen} returned={allChangesOpen === 'returned'} onClose={() => setAllChangesOpen(false)} changes={data?.changes ?? []} objects={data?.objects ?? []} onOpenObject={(o) => openContext(o, undefined, () => setAllChangesOpen('returned'))}
      onCompare={() => { setAllChangesOpen(false); const { hasBefore: _h, ...range } = compareOpening(data?.changes ?? [], workspaceContexts, new Date()); setCompare({ ...range, scopeNodeId: focusNodeId ?? undefined, ofChanges: true }); }} /></Deferred>
    <Deferred when={!!compare}><TruthCompareDialog
      open={!!compare} returned={compare?.returned} onClose={() => setCompare(null)} onBack={compare?.ofChanges ? () => { setCompare(null); setAllChangesOpen('returned'); } : undefined} mode={compare?.mode} scopeNodeId={compare?.scopeNodeId} from={compare?.from}
      objects={data?.objects ?? []} changes={data?.changes ?? []} nodes={nodes} deliverables={deliverables}
      onOpenObject={(o) => openContext(o, undefined, () => setCompare(compare && { ...compare, returned: true }))} onOpenAssets={() => setActiveTab('assets')}
    /></Deferred>
    <Deferred when={!!optionsItem}><DecisionOptionsDialog
      open={!!optionsItem} onClose={() => setOptionsItemKey(null)} item={optionsItem} noteContent={optionsNote?.content ?? ''}
      objects={workspaceContexts} nodes={nodes} relationships={data?.relationships ?? []}
      onChangeNote={async (content) => { if (optionsNote) await handleUpdateNote(optionsNote.id, content); }}
      onChoose={handleChooseOption}
      onAskAi={(text) => { setOptionsItemKey(null); setAiRequest({ scopeNodeId: optionsItem?.nodeId ?? '', kind: 'decision', request: text }); }}
    /></Deferred>
    <Deferred when={!!effectNodeId}><NodeEffectDialog
      nodeId={effectNodeId}
      asideId={effectAside?.id}
      nodes={nodes}
      objects={workspaceContexts}
      relationships={data?.relationships ?? []}
      onClose={() => { const back = effectAside; setEffectNodeId(null); setEffectAside(null); if (back) openContext(workspaceContexts.find((x) => x.id === back.id) ?? back); }}
      onOverride={async (byId, targetId, reason) => {
        const r = await dataApi.setOverride(wid, byId, targetId, reason);
        patch((d) => ({ ...d, relationships: r.relationships, changes: r.changes, stale: r.stale }));
        toast.show({ intent: 'success', message: `کنار گذاشته شد؛ در «${labelOf(nodes, effectNodeId ?? '', '')}» و زیربخش‌هایش دیگر به کار نمی‌رود.` });
      }}
      onRemoveOverride={async (byId, targetId) => {
        const r = await attempt(() => dataApi.removeOverride(wid, byId, targetId));
        if (r) patch((d) => ({ ...d, relationships: r.relationships, changes: r.changes, stale: r.stale }));
      }}
      onAddToNode={(nodeId) => { setEffectNodeId(null); openContext(null, nodeId, () => setEffectNodeId(nodeId)); }}
      onOpenObject={(o) => { const from = effectNodeId; setEffectNodeId(null); openContext(o, undefined, () => setEffectNodeId(from)); }}
    /></Deferred>
    <Deferred when={!!readNodeId}><NodeReaderDialog nodeId={readNodeId} nodes={nodes} objects={workspaceContexts} relationships={data?.relationships ?? []} onClose={() => setReadNodeId(null)} /></Deferred>
    <Deferred when={isBatchOpen}><KnowledgeBatchDialog open={isBatchOpen} onClose={() => setIsBatchOpen(false)} nodes={nodes} defaultNodeId={focusNodeId ?? ''} onCreateSection={createSection} onPropose={handleProposeBatch} /></Deferred>
    <Deferred when={isMemoryOpen}><MemoryImportDialog open={isMemoryOpen} initialMode={memoryMode} workspaceId={wid} onClose={() => setIsMemoryOpen(false)} onDocumentImported={() => void reload(wid)} onShowNotes={(nodeId) => openNotes(nodeId)} onOpenThinking={activeTab !== 'home' ? () => openThinkingSpace(undefined, ['waiting']) : undefined} onImported={(created, ledger) => patch((d) => ({ ...d, objects: [...created.slice().reverse(), ...d.objects], ledger }))} /></Deferred>
    </>
  );
}
