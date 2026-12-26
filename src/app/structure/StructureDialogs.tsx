/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** The dialogs of structure: section dialogs, quick start, starters, save-as-template. Each lazy dialog loads the first time it is opened. */

import { ledgerEntryFromUsage } from '../../core/ledger';
import { labelOf } from '../../core/nodeTree';
import { dataApi } from '../../services/dataApi';
import { Button, Dialog, TextField } from '../../ui';
import { Deferred, lazyNamed } from '../lazy';
import type { ReadyScope } from '../shared';

/** separate chunks: loaded the first time they are needed (src/app/lazy.tsx) */
const NodeDialogs = lazyNamed(() => import('../../components/structure/NodeDialogs'), 'NodeDialogs');
const QuickStartDialog = lazyNamed(() => import('../../components/structure/QuickStartDialog'), 'QuickStartDialog');
const SectionTemplatesDialog = lazyNamed(() => import('../../components/structure/SectionTemplatesDialog'), 'SectionTemplatesDialog');

export type StructureDialogsProps = Pick<ReadyScope, 'myNotes' | 'attempt' | 'data' | 'ensureLibrarySpec' | 'handleApplyTemplate' | 'handleApplyStartTemplate' | 'handleCreateObjects' | 'handleDeleteSamples' | 'handleSaveProposals' | 'handleSaveTemplate' | 'handleThoughtSectioned' | 'isOnboardingOpen' | 'isStarterOpen' | 'nodeDialog' | 'nodeOp' | 'nodes' | 'openThinkingSpace' | 'patch' | 'persistDeliverable' | 'persistLedger' | 'reload' | 'revealWhenThere' | 'setActiveTab' | 'setContextViewMode' | 'setIsImportOpen' | 'setIsOnboardingOpen' | 'setIsStarterOpen' | 'setLedger' | 'setNodeDialog' | 'setStatus' | 'setTemplateDraft' | 'stale' | 'templateDraft' | 'toast' | 'wid' | 'workspaceContexts'>;

export function StructureDialogs({ myNotes, attempt, data, ensureLibrarySpec, handleApplyTemplate, handleApplyStartTemplate, handleCreateObjects, handleDeleteSamples, handleSaveProposals, handleSaveTemplate, handleThoughtSectioned, isOnboardingOpen, isStarterOpen, nodeDialog, nodeOp, nodes, openThinkingSpace, patch, persistDeliverable, persistLedger, reload, revealWhenThere, setActiveTab, setContextViewMode, setIsImportOpen, setIsOnboardingOpen, setIsStarterOpen, setLedger, setNodeDialog, setStatus, setTemplateDraft, stale, templateDraft, toast, wid, workspaceContexts }: StructureDialogsProps) {
  return (
    <>
    <Deferred when={!!nodeDialog}><NodeDialogs
      state={nodeDialog}
      nodes={nodes}
      objects={workspaceContexts}
      notes={data.notes}
      myNotes={myNotes}
      thoughts={data.thoughts}
      files={data.files}
      onClose={() => setNodeDialog(null)}
      workspaceId={wid}
      onCreate={async (parentId, label, description, quiet) => {
        const r = await attempt(() => dataApi.createNode(wid, { parentId, label, description }));
        if (!r) throw new Error('create failed');
        patch((d) => ({ ...d, nodes: r.nodes }));
        // feedback where the new section lands (Nielsen 1): it is often below the fold, so say so and bring it into view
        if (!quiet) toast.show({ intent: 'success', message: `بخش «${label}» ساخته شد.` });
        revealWhenThere(`node-${r.node.id}`);
        return r.node.id;
      }}
      onOpenCoach={(nodeId) => setNodeDialog({ kind: 'coach', nodeId })}
      onSaveProposals={handleSaveProposals}
      onLedger={setLedger}
      onRename={(nodeId, label, description) => { const seen = nodes.find((n) => n.id === nodeId); return nodeOp(() => dataApi.renameNode(wid, nodeId, { label, description, ...(seen ? { expectedLabel: seen.label, expectedDescription: seen.description ?? '' } : {}) })); }}
      relationships={data.relationships}
      onMove={(nodeId, parentId, reason) => nodeOp(() => dataApi.moveNode(wid, nodeId, parentId, undefined, reason))}
      onReorder={async (nodeId, index) => { await nodeOp(() => dataApi.moveNode(wid, nodeId, nodes.find((n) => n.id === nodeId)?.parentId ?? '', index)); }}
      onDelete={async (nodeId, transferTo, mode) => {
        const r = await attempt(() => dataApi.deleteNode(wid, nodeId, transferTo, mode));
        if (!r) throw new Error('node delete failed');
        patch((d) => ({ ...d, nodes: r.nodes, objects: r.objects, notes: r.notes, thoughts: r.thoughts, files: r.files, stale: r.stale }));
        void reload(wid);
        toast.show({ intent: 'success', message: `${r.removal.label}.`, duration: 12000, action: { label: 'واگرد', onClick: () => { void attempt(() => dataApi.undoRemoval(wid, r.removal.id)).then((u) => { if (u) { patch((d) => ({ ...d, nodes: u.nodes, objects: u.objects, notes: u.notes, thoughts: u.thoughts, files: u.files, samples: u.samples, changes: u.changes, stale: u.stale })); toast.show({ intent: 'success', message: 'برگشت؛ همه‌چیز همان‌طور که بود.' }); } }); } } });
      }}
      onThoughtSectioned={handleThoughtSectioned}
    /></Deferred>
    <Deferred when={isOnboardingOpen}><QuickStartDialog
      open={isOnboardingOpen}
      onClose={() => setIsOnboardingOpen(false)}
      workspaceId={wid}
      onImported={(created, ledger) => patch((d) => ({ ...d, objects: [...created.slice().reverse(), ...d.objects], ledger }))}
      onCreateObjects={(items) => { if (!data?.workspace.purpose || data.workspace.purpose === 'work') ensureLibrarySpec('main_positioning'); return handleCreateObjects(items); }} // a work workstream only in a work space
      onConfirmMany={async (ids) => { for (const id of ids) await setStatus(id, 'Confirmed'); }}
      nodes={nodes}
      onGoToNode={(nodeId) => { setActiveTab('context'); setContextViewMode('doc'); revealWhenThere(`node-${nodeId}`); }}
      onOpenThinking={() => openThinkingSpace()}
      purpose={data?.workspace.purpose}
      onOpenDocumentImport={() => { setIsOnboardingOpen(false); setIsImportOpen(true); }}
      onSampleDone={(firstDeliverable) => {
        ensureLibrarySpec('main_positioning');
        void (async () => {
          if (!(await persistDeliverable(firstDeliverable))) return;
          if (firstDeliverable.usage) {
            await persistLedger(ledgerEntryFromUsage({ workspaceId: wid, action: 'خروجی نمونهٔ شروع سریع', mode: 'auto', usage: firstDeliverable.usage, plan: firstDeliverable.plan, id: `led_onb_${Date.now()}` }));
          }
        })();
      }}
    /></Deferred>
    <Deferred when={isStarterOpen}><SectionTemplatesDialog key={wid} open={isStarterOpen} samplesCount={data?.samples?.length ?? 0} onClose={() => setIsStarterOpen(false)} onRemoveAll={() => handleDeleteSamples()} templates={{ workspaceId: wid, nodes, purpose: data?.workspace.purpose, onApply: handleApplyTemplate, onApplyReady: handleApplyStartTemplate }} /></Deferred>
    <Dialog
      open={!!templateDraft}
      onClose={() => setTemplateDraft(null)}
      dirty={Boolean(templateDraft && templateDraft.name.trim() && templateDraft.name.trim() !== (templateDraft.kind === 'node' ? labelOf(nodes, templateDraft.sourceId, '') : (data.specs ?? []).find((s) => s.id === templateDraft.sourceId)?.title ?? '').trim())}
      size="sm"
      title="ذخیره به‌عنوان قالب"
      footer={<><Button variant="ghost" data-cancel onClick={() => setTemplateDraft(null)}>انصراف</Button><Button variant="primary" disabled={!templateDraft?.name.trim()} onClick={handleSaveTemplate}>ذخیرهٔ قالب</Button></>}
    >
      <div className="flex flex-col gap-stack-sm">
        <TextField label="نام قالب" value={templateDraft?.name ?? ''} onChange={(e) => setTemplateDraft((d) => (d ? { ...d, name: e.target.value } : d))} />
        <p className="body-sm text-text-subtle">{templateDraft?.kind === 'node' ? 'بخش با زیربخش‌ها و موردهایش ذخیره می‌شود؛ هر جا بیاوری‌اش، موردهایش نمونهٔ خاکستری می‌شوند.' : 'خودِ جریان کار (هدف، موارد لازم و خروجی‌ها) ذخیره می‌شود.'}</p>
      </div>
    </Dialog>
    </>
  );
}
