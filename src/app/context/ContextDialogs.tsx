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
const NodeThreadPanel = lazyNamed(() => import('../../components/context/NodeThreadPanel'), 'NodeThreadPanel');
const SavedPacksDialog = lazyNamed(() => import('../../components/context/SavedPacksDialog'), 'SavedPacksDialog');

export type ContextDialogsProps = Pick<ReadyScope, 'setPendingExternalWorkspace' | 'ai' | 'aiRequest' | 'attempt' | 'data' | 'handleIncrementChatCount' | 'handleRecordChatUsage' | 'handleSaveAiThought' | 'openAnswer' | 'isPacksOpen' | 'nodes' | 'openContext' | 'packTarget' | 'setAiRequest' | 'setIsPacksOpen' | 'setPackTarget' | 'setThreadNodeId' | 'thinking' | 'threadNodeId' | 'wid' | 'workspaceContexts'>;

export function ContextDialogs({ setPendingExternalWorkspace, ai, aiRequest, attempt, data, handleIncrementChatCount, handleRecordChatUsage, handleSaveAiThought, openAnswer, isPacksOpen, nodes, openContext, packTarget, setAiRequest, setIsPacksOpen, setPackTarget, setThreadNodeId, thinking, threadNodeId, wid, workspaceContexts }: ContextDialogsProps) {
  const ready = useMemo(() => readyRequestsFor(data?.workspace.purpose, data?.workspace.startTemplate, nodes), [data?.workspace.purpose, data?.workspace.startTemplate, nodes]);
  return (
    <>
    <Deferred when={isPacksOpen}><SavedPacksDialog open={isPacksOpen} workspaceId={wid} nodes={nodes} objects={workspaceContexts} onClose={() => setIsPacksOpen(false)} onOpenObject={(id) => { const o = workspaceContexts.find((x) => x.id === id); if (o) openContext(o); }} onRequest={(packId) => { setIsPacksOpen(false); setAiRequest({ scopeNodeId: '', packId }); }} /></Deferred>
    <Deferred when={!!aiRequest}><AiRequestDialog
      open={!!aiRequest} workspaceId={wid} nodes={nodes} scopeNodeId={aiRequest?.scopeNodeId} initialKind={aiRequest?.kind} initialRequest={aiRequest?.request} ready={ready} initialThoughtIds={aiRequest?.thoughtIds} initialScopes={aiRequest?.scopeNodeIds} initialWithChildren={aiRequest?.withChildren} initialFacets={aiRequest?.facets} initialPackId={aiRequest?.packId} initialExtraIds={aiRequest?.extraIds} replaces={aiRequest?.replaces} thoughts={thinking} onClose={() => setAiRequest(null)} initialExcludeIds={aiRequest?.excludeIds} initialOnly={aiRequest?.only} basisIds={aiRequest?.basisIds} objects={workspaceContexts} onCopied={(packId) => setPendingExternalWorkspace({ wid, packId })} onOpenImport={(packId) => openAnswer(packId)}
      sessions={data?.sessions ?? []}
      onSaveSession={(sess: ChatSession) => { void attempt(() => dataApi.saveSession(wid, sess)); }}
      onAnswered={(res) => { handleIncrementChatCount(); void handleRecordChatUsage(res, false); }}
      onAddKnowledge={(b) => openContext(contextDraftFromBlock(b, wid))}
      onSaveAsThought={handleSaveAiThought}
      onOpenObject={(id) => { const o = workspaceContexts.find((x) => x.id === id); if (o) openContext(o); }}
    /></Deferred>
    <Deferred when={!!packTarget}><ContextPackDialog workspaceId={wid} target={packTarget} onClose={() => setPackTarget(null)} onOpenImport={() => openAnswer()} /></Deferred>
    <Deferred when={!!threadNodeId}><NodeThreadPanel
      open={!!threadNodeId}
      workspaceId={wid}
      node={nodes.find((n) => n.id === threadNodeId) ?? null}
      onClose={() => setThreadNodeId(null)}
    /></Deferred>
    </>
  );
}
