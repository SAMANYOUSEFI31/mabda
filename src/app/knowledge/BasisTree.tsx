/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** «مبنا» as its sections, with everything the tree needs from the app: the whole space on «مبنا», one branch on a section's page. */

import { useMemo } from 'react';
import { nowDate } from '../../core/clock';
import { ContextTreeDocView } from '../../components/knowledge/ContextTreeDocView';
import type { SectionCounts } from '../../components/knowledge/ContextTreeDocView';
import type { ContextObject } from '../../types';
import { labelOf } from '../../core/nodeTree';
import { outputPlace } from '../../core/outputPlace';
import { effectiveObjects } from '../../core/effectiveContext';
import { spaceCounter, thoughtTotal } from '../../core/thinkingSpace';
import { dataApi } from '../../services/dataApi';
import { useAiStatus } from '../../services/aiStatus';
import type { ReadyScope } from '../shared';

const NO_COUNTS: SectionCounts = { thoughts: 0, waiting: 0 };

export type BasisTreeProps = Pick<ReadyScope, 'contradictions' | 'data' | 'deliverables' | 'handleDeleteSamples' | 'handleUploadFile' | 'myNotes' | 'nodeOp' | 'nodes' | 'openContext' | 'openNotes' | 'openReading' | 'openReviews' | 'openSection' | 'openThinkingSpace' | 'reviewIdSet' | 'reviewNeeds' | 'setActiveTab' | 'setAiRequest' | 'setEffectAside' | 'setEffectNodeId' | 'setFilesOpen' | 'setNodeDialog' | 'setTemplateDraft' | 'setThoughtDialog' | 'setThreadNodeId' | 'thinking' | 'toast' | 'upkeep' | 'vf' | 'wid' | 'workspaceContexts' | 'openStale'> & {
  branch?: { nodeId: string; own?: boolean; page?: boolean };
  showPast?: boolean;
  only?: { objects: ContextObject[]; onClear: () => void };
};

export function BasisTree({ branch, showPast, only, contradictions, data, deliverables, handleDeleteSamples, handleUploadFile, myNotes, nodeOp, nodes, openContext, openNotes, openReading, openReviews, openSection, openThinkingSpace, reviewIdSet, reviewNeeds, setActiveTab, setAiRequest, setEffectAside, setEffectNodeId, setFilesOpen, setNodeDialog, setTemplateDraft, setThoughtDialog, setThreadNodeId, thinking, toast, upkeep, vf, wid, workspaceContexts, openStale }: BasisTreeProps) {
  // processing a file is Mabda's own AI: with it frozen (MABDA_MANAGED_AI off) a file is only kept, and the words say only that
  const { managedEnabled } = useAiStatus();
  // «N فکر باز» and «N منتظر تو»: counted by the thinking space's own rule, with the same inputs the page they open is counted with, so the
  // number is what that page lists. A section's own row counts the section ALONE: its sub-sections stand right below it with rows of their
  // own (docs/decisions/roots.md ر۷)
  const counts = useMemo(() => {
    const outputs = openStale.flatMap((s) => { const d = deliverables.find((x) => x.id === s.deliverableId); return d ? [outputPlace(d, workspaceContexts, nodes).nodeIds] : []; });
    const count = spaceCounter({ objects: workspaceContexts, notes: data.notes, thoughts: thinking, nodes, relationships: data.relationships, contradictions: vf.contradictions ? contradictions : undefined, reviews: openReviews, upkeep, outputs });
    return new Map<string, SectionCounts>(nodes.map((n) => { const c = count(n.id, true); return [n.id, { thoughts: thoughtTotal(c), waiting: c.waiting }]; }));
  }, [workspaceContexts, data.notes, data.relationships, thinking, nodes, contradictions, vf.contradictions, openReviews, upkeep, openStale, deliverables]);
  return (
    <ContextTreeDocView
      showPast={showPast}
      only={only}
      branch={branch}
      objects={workspaceContexts}
      conflicts={contradictions}
      deliverables={deliverables}
      onOpenAssets={() => setActiveTab('assets')}
      relationships={data.relationships ?? []}
      staleIds={reviewIdSet}
      reviews={reviewNeeds}
      onOpenSection={openSection}
      nodes={nodes}
      notes={myNotes}
      files={data.files}
      onSelectObject={(obj) => openContext(obj)}
      onAddNewToNode={(nodeId) => openContext(null, nodeId)}
      onNodeAction={setNodeDialog}
      onChatWithNode={(nodeId) => setAiRequest({ scopeNodeId: nodeId })}
      onReadNode={(nodeId) => openReading({ nodeId })}
      onShowEffect={(id) => { setEffectAside(null); setEffectNodeId(id); }}
      effectIds={(id) => effectiveObjects(id, workspaceContexts, nodes, data.relationships ?? [], nowDate()).map((o) => o.id)}
      openCount={(id) => counts.get(id) ?? NO_COUNTS}
      onOpenThinking={(id, kinds, own) => openThinkingSpace(id, kinds, own)}
      onNewThought={(id) => setThoughtDialog({ nodeId: id })}
      onOpenNotes={(id) => openNotes(id)}
      samples={data.samples ?? []}
      onDeleteSamples={handleDeleteSamples}
      onSaveAsTemplate={(nodeId) => setTemplateDraft({ kind: 'node', sourceId: nodeId, name: labelOf(nodes, nodeId, '') })}
      onOpenThread={setThreadNodeId}
      onOpenAiRequest={(nodeId) => setAiRequest({ scopeNodeId: nodeId })}
      onReorderNode={async (nodeId, index) => { await nodeOp(() => dataApi.moveNode(wid, nodeId, nodes.find((n) => n.id === nodeId)?.parentId ?? '', index)); }}
      onUploadFile={async (file, nodeId) => { const r = await handleUploadFile(file, nodeId); if (r) toast.show({ intent: 'success', message: managedEnabled ? 'فایل اضافه شد؛ برای بیرون کشیدن مورد از آن، در «⋯ › فایل‌ها» پردازشش کن.' : 'فایل کنار این بخش نگه داشته شد؛ در «⋯ › فایل‌ها» پیدایش می‌کنی.', action: { label: 'فایل‌ها', onClick: () => setFilesOpen(true) } }); }}
    />
  );
}
