/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** The dialogs of context: packs, AI request, answer import, the thread of a section. Each lazy dialog loads the first time it is opened. */

import { useMemo } from 'react';
import { contextDraftFromBlock } from '../../core/blocks';
import { readyRequestsFor } from '../../core/readyRequests';
import { dataApi } from '../../services/dataApi';
import { ChatSession } from '../../types';
import { Deferred, lazyNamed } from '../lazy';
import type { ReadyScope } from '../shared';

/** separate chunks: loaded the first time they are needed (src/app/lazy.tsx) */
const AiRequestDialog = lazyNamed(() => import('../../components/context/AiRequestDialog'), 'AiRequestDialog', { warm: true });
const ContextPackDialog = lazyNamed(() => import('../../components/context/ContextPackDialog'), 'ContextPackDialog');
const ImportAnswerDialog = lazyNamed(() => import('../../components/context/ImportAnswerDialog'), 'ImportAnswerDialog', { warm: true });
const NodeThreadPanel = lazyNamed(() => import('../../components/context/NodeThreadPanel'), 'NodeThreadPanel');
const SavedPacksDialog = lazyNamed(() => import('../../components/context/SavedPacksDialog'), 'SavedPacksDialog');

export type ContextDialogsProps = Pick<ReadyScope, 'activeTab' | 'openThinkingSpace' | 'setActiveTab' | 'setPendingExternalWorkspace' | 'createSection' | 'ai' | 'aiRequest' | 'attempt' | 'data' | 'deliverables' | 'handleDraftFromImport' | 'handleIncrementChatCount' | 'handleProposeFromImport' | 'handleRecordChatUsage' | 'handleDeriveFrom' | 'handleSaveAiThought' | 'handleSaveThought' | 'handleSaveNote' | 'isImportOpen' | 'importPackId' | 'setImportPackId' | 'isPacksOpen' | 'nodes' | 'openContext' | 'packTarget' | 'patch' | 'persistDeliverable' | 'setAiRequest' | 'openMemory' | 'setIsImportOpen' | 'setIsPacksOpen' | 'setPackTarget' | 'setThreadNodeId' | 'thinking' | 'threadNodeId' | 'wid' | 'workspaceContexts'>;

export function ContextDialogs({ activeTab, openThinkingSpace, setActiveTab, setPendingExternalWorkspace, createSection, ai, aiRequest, attempt, data, deliverables, handleDraftFromImport, handleIncrementChatCount, handleProposeFromImport, handleRecordChatUsage, handleDeriveFrom, handleSaveAiThought, handleSaveThought, handleSaveNote, isImportOpen, importPackId, setImportPackId, isPacksOpen, nodes, openContext, packTarget, patch, persistDeliverable, setAiRequest, openMemory, setIsImportOpen, setIsPacksOpen, setPackTarget, setThreadNodeId, thinking, threadNodeId, wid, workspaceContexts }: ContextDialogsProps) {
  const ready = useMemo(() => readyRequestsFor(data?.workspace.purpose, data?.workspace.startTemplate, nodes), [data?.workspace.purpose, data?.workspace.startTemplate, nodes]);
  return (
    <>
    <Deferred when={isPacksOpen}><SavedPacksDialog open={isPacksOpen} workspaceId={wid} nodes={nodes} objects={workspaceContexts} onClose={() => setIsPacksOpen(false)} onOpenObject={(id) => { const o = workspaceContexts.find((x) => x.id === id); if (o) openContext(o); }} onRequest={(packId) => { setIsPacksOpen(false); setAiRequest({ scopeNodeId: '', packId }); }} /></Deferred>
    <Deferred when={!!aiRequest}><AiRequestDialog
      open={!!aiRequest} workspaceId={wid} nodes={nodes} scopeNodeId={aiRequest?.scopeNodeId} initialKind={aiRequest?.kind} initialRequest={aiRequest?.request} ready={ready} initialThoughtIds={aiRequest?.thoughtIds} initialScopes={aiRequest?.scopeNodeIds} initialWithChildren={aiRequest?.withChildren} initialFacets={aiRequest?.facets} initialPackId={aiRequest?.packId} initialExtraIds={aiRequest?.extraIds} replaces={aiRequest?.replaces} thoughts={thinking} onClose={() => setAiRequest(null)} initialExcludeIds={aiRequest?.excludeIds} basisIds={aiRequest?.basisIds} objects={workspaceContexts} onCopied={(packId) => setPendingExternalWorkspace({ wid, packId })} onOpenImport={(packId) => { setPendingExternalWorkspace(null); setImportPackId(packId ?? null); setIsImportOpen(true); }}
      sessions={data?.sessions ?? []}
      onSaveSession={(sess: ChatSession) => { void attempt(() => dataApi.saveSession(wid, sess)).then((r) => { if (r) patch((d) => ({ ...d, sessions: d.sessions.some((x) => x.id === sess.id) ? d.sessions.map((x) => (x.id === sess.id ? sess : x)) : [sess, ...d.sessions] })); }); }}
      onAnswered={(res) => { handleIncrementChatCount(); void handleRecordChatUsage(res, false); }}
      onAddKnowledge={(b) => openContext(contextDraftFromBlock(b, wid))}
      onSaveAsThought={handleSaveAiThought}
      onOpenObject={(id) => { const o = workspaceContexts.find((x) => x.id === id); if (o) openContext(o); }}
    /></Deferred>
    <Deferred when={!!packTarget}><ContextPackDialog workspaceId={wid} target={packTarget} onClose={() => setPackTarget(null)} onOpenImport={() => setIsImportOpen(true)} /></Deferred>
    <Deferred when={isImportOpen}><ImportAnswerDialog open={isImportOpen} initialPackId={importPackId ?? undefined} workspaceId={wid} nodes={nodes} objects={workspaceContexts} onClose={() => setIsImportOpen(false)} onProposeContext={handleProposeFromImport} onUpdateDraft={handleDraftFromImport} deliverables={deliverables} onSaveAsset={persistDeliverable} onSaveThought={handleSaveThought} onSaveNote={handleSaveNote} onOpenNotes={() => openThinkingSpace(undefined, ['notes'])} thoughts={data?.thoughts ?? []} onDeriveThought={handleDeriveFrom} onCreateSection={createSection} onSaveAsNotes={() => { setIsImportOpen(false); openMemory('document'); }} onOpenThinking={activeTab !== 'thinking' ? () => openThinkingSpace() : undefined} onOpenWaiting={activeTab !== 'home' ? () => openThinkingSpace(undefined, ['waiting']) : undefined} onOpenAssets={activeTab !== 'assets' ? () => setActiveTab('assets') : undefined} /></Deferred>
    <Deferred when={!!threadNodeId}><NodeThreadPanel
      open={!!threadNodeId}
      workspaceId={wid}
      node={nodes.find((n) => n.id === threadNodeId) ?? null}
      onClose={() => setThreadNodeId(null)}
      onProposed={(created, ledger) => patch((d) => ({ ...d, objects: [...created.slice().reverse(), ...d.objects], ledger }))}
      onSummary={(note, ledger) => patch((d) => ({ ...d, notes: [note, ...d.notes], ledger }))}
    /></Deferred>
    </>
  );
}
