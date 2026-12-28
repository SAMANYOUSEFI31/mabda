/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { SectionPath } from '../../ui/SectionPath';
import { defaultAddKind, requestAdd } from '../../core/addRequest';
import type { PageAction } from '../../components/shell/TopStatusBar';
import { Button, Icon, askConfirm, formatNumber } from '../../ui';
import { replaceAsk } from '../canvas/useBoards';
import { PageSuspense, lazyNamed } from '../lazy';
import { ContextObject, GeneratedDeliverable, LedgerEntry, WorkstreamSpec } from '../../types';
import { BasisEmpty } from '../../components/knowledge/BasisEmpty';
import { WIPE_WORDS } from '../../components/workspace/wipeWords';
import { waitingExceptions } from '../../core/effectiveContext';
import { joinNames } from '../../core/said';
import { acceptanceSentence, outputsUsing } from '../../core/acceptance';
import { dataApi } from '../../services/dataApi';
import { forgetDeviceData } from '../../services/session';
import { pathTo } from '../../core/nodeFocus';
import { labelOf } from '../../core/nodeTree';
import { track } from '../../services/usage';
import { useRef, useState } from 'react';
import { Group } from '../../core/requestOutcome';
import type { BatchProposal } from '../../components/knowledge/KnowledgeBatchDialog';
import type { AppCoreScope } from './useAppCore';
import type { NotesScope } from '../thinking/useNotes';
import type { SearchAndFocusScope } from './useSearchAndFocus';
import type { WorkspaceAssetsScope } from '../workspace/useWorkspaceAssets';
import type { BoardsScope } from '../canvas/useBoards';
import type { ThinkingItemsScope } from '../thinking/useThinkingItems';
import type { UsageCountersScope } from './useUsageCounters';

/** the canvas is a separate chunk: loaded the first time a canvas is opened */
type CanvasFilter = import('../../components/canvas/ContextCanvas').CanvasProps['filter'];
const ContextCanvas = lazyNamed(() => import('../../components/canvas/ContextCanvas'), 'ContextCanvas', { warm: true });

export type RemovalAndDialogsScope = ReturnType<typeof useRemovalAndDialogs>;

export function useRemovalAndDialogs(p: AppCoreScope & NotesScope & SearchAndFocusScope & BoardsScope & UsageCountersScope & ThinkingItemsScope & Pick<WorkspaceAssetsScope, 'openVersions'>) {
  const { activeTab, appToast, askDeleteNote, attempt, canvasReveal, currentWorkspace, data, deliverables, focusScope, focusSection, goFocus, handleAcceptReview, handleAutoLayout, handleCanvasConnect, handleCanvasMove, reachOfChange, handleConvertItem, handleFreeNoteCreate, handleFreeNoteMove, handleNoteToKnowledge, handlePlaceObject, handleSetDependencies, handleUnplaceObject, handleUpdateNote, nodes, openContext, openNoteRow, openThinkingSpace, patch, previewNonce, previewTruth, reviewIdSet, reviewNeeds, setActiveTab, setCurrentWorkspaceId, setData, setEditingSpec, setIsCustomSpecModalOpen, setStatus, setWs, showImpact, staleIdSet, thoughtActs, openDecisionOptions, thinkAboutObject, handleNoteToThought, putNoteIn, openVersions, handleArchiveContext, thinking, toast, wid, workspaceContexts, workspaces } = p;
  const [demoDelete, setDemoDelete] = useState(false);
  const proposalBusy = useRef(new Set<string>());
  const handleArchiveWorkspace = async () => {
    const ws0 = currentWorkspace;
    const r = await attempt(() => dataApi.archiveWorkspace(wid, true));
    if (!r || !ws0) return false;
    setWs(r.workspaces);
    appToast.show({ intent: 'success', message: `فضای «${ws0.name}» بایگانی شد؛ همه‌چیزش سر جایش است.`, duration: 10000, action: { label: 'واگرد', onClick: () => { void attempt(() => dataApi.archiveWorkspace(ws0.id, false)).then((x) => { if (x) { setWs(x.workspaces); setCurrentWorkspaceId(ws0.id); } }); } } });
    return true;
  };
  const handleDeleteWorkspace = async () => {
    const ws0 = currentWorkspace;
    if (!ws0) return false;
    const r = await attempt(() => dataApi.deleteWorkspace(ws0.id, ws0.name));
    if (!r) return false;
    setWs(r.workspaces);
    appToast.show({ intent: 'success', message: `فضای «${ws0.name}» برای همیشه حذف شد.` });
    return true;
  };
  /** «حذف همهٔ داده‌ها»: the server empties every table of this user; the browser forgets its local preferences too. */
  const handleDeleteEverything = async () => {
    const r = await attempt(() => dataApi.deleteAccountData(WIPE_WORDS));
    if (!r) return false;
    setData(null); setWs(r.workspaces); setCurrentWorkspaceId('');
    try {
      forgetDeviceData(true);
      appToast.show({ intent: 'success', message: 'همهٔ داده‌ها برای همیشه پاک شد. برنامه خالی است.' });
    } catch (e) {
      appToast.show({ intent: 'danger', message: `داده‌های سرور حذف شد، اما پاک‌سازی مرورگر انجام نشد. ${e instanceof Error ? e.message : 'دوباره تلاش کن.'}` });
    }
    return true;
  };
  /** an output: «بایگانی» comes back; «حذف» is for the throwaway — the page keeps a copy and offers «واگرد» */
  const handleArchiveDeliverable = async (d: GeneratedDeliverable) => {
    const r = await attempt(() => dataApi.archiveDeliverable(wid, d.id));
    if (!r) return;
    patch((x) => ({ ...x, deliverables: r.deliverables, stale: r.stale }));
    toast.show({ intent: 'success', message: `«${d.title}» بایگانی شد.`, duration: 10000, action: { label: 'واگرد', onClick: () => { void attempt(() => dataApi.restoreDeliverable(wid, d.id)).then((u) => { if (u) patch((x) => ({ ...x, deliverables: u.deliverables, stale: u.stale })); }); } } });
  };
  const handleDeleteDeliverable = async (d: GeneratedDeliverable) => {
    const r = await attempt(() => dataApi.deleteDeliverable(wid, d.id));
    if (!r) return;
    patch((x) => ({ ...x, deliverables: r.deliverables, stale: r.stale }));
    toast.show({ intent: 'success', message: `«${d.title}» حذف شد.`, duration: 10000, action: { label: 'واگرد', onClick: () => { void attempt(() => dataApi.saveDeliverable(wid, { ...d, versions: r.versions })).then((u) => { if (u) patch((x) => ({ ...x, deliverables: [u.deliverable, ...x.deliverables.filter((y) => y.id !== d.id)], stale: u.stale })); }); } } });
  };
  const handleDeleteDemo = async () => {
    const demo = workspaces.find((w) => w.isDemo);
    if (!demo) return;
    const r = await attempt(() => dataApi.deleteWorkspace(demo.id));
    if (!r) return;
    setWs(r.workspaces); setDemoDelete(false);
    appToast.show({ intent: 'success', message: 'فضای نمونه حذف شد؛ هر وقت خواستی از منوی حساب دوباره بسازش.' });
  };

  /** create or replace a custom spec (the server refuses dependency cycles) */
  const addSpec = async (spec: WorkstreamSpec) => {
    const r = await attempt(() => dataApi.saveSpec(wid, spec));
    if (r) patch((d) => ({ ...d, specs: d.specs.some((x) => x.id === spec.id) ? d.specs.map((x) => (x.id === spec.id ? spec : x)) : [spec, ...d.specs] }));
    return !!r;
  };
  const openSpecEditor = (spec?: WorkstreamSpec) => { setEditingSpec(spec); setIsCustomSpecModalOpen(true); };

  const handleJudge = async (objectIds: string[]) => {
    try {
      const r = await dataApi.judgeAmbiguity(wid, objectIds);
      patch((d) => ({ ...d, judgments: r.judgments, ledger: r.ledger }));
    } catch { /* the Gap panel keeps working without AI judgments; the user's own «Needs Review» still counts */ }
  };

  /** Context Coach proposals are saved as PROPOSED objects only */
  const handleSaveProposals = async (ps: Array<{ type: ContextObject['type']; title: string; content: string; nodeId: string }>) => {
    const out: ContextObject[] = [];
    for (const p of ps) {
      const r = await attempt(() => dataApi.createObject(wid, { type: p.type, status: 'Proposed', provenance: 'AI Suggested', title: p.title, content: p.content, nodeId: p.nodeId, source: { kind: 'coach', at: new Date().toISOString() } }));
      if (r) out.push(r.object);
    }
    if (out.length) patch((d) => ({ ...d, objects: [...out.slice().reverse(), ...d.objects] }));
  };
  /** inbox: confirm / reject a suggestion (confirming is the ONLY way an AI suggestion becomes a fact) */
  const handleAcceptProposal = async (o: ContextObject, reason?: string) => {
    if (proposalBusy.current.has(o.id)) return;
    proposalBusy.current.add(o.id);
    try {
      track('action.accept-proposal');
      const aside = waitingExceptions(o, workspaceContexts, nodes, data?.relationships ?? []);
      const impact = await setStatus(o.id, 'Confirmed', reason, o.updatedAt);
      // «واگرد» like «رد»: a confirm is one tap on a phone, so a slip must be one tap to take back (Nielsen 3, user control; the
      // same message and time as rejecting). It puts the suggestion back as a suggestion; the stale marks follow the server's answer
      if (!impact) return;
      showImpact(impact); toast.show({ intent: 'success', message: `«${o.title}» تأیید شد و حالا در مبناست. ${acceptanceSentence(o.title, outputsUsing(o.id, deliverables), formatNumber)}${aside.length ? ` ${joinNames(aside.map((x) => x.title))} در «${labelOf(nodes, o.nodeId, '')}» کنار رفت.` : ''}`.trim(), duration: 8000, action: { label: 'واگرد', onClick: () => { void attempt(() => dataApi.updateObject(wid, o.id, { status: 'Proposed' })).then((r) => { if (r) { patch((d) => ({ ...d, objects: d.objects.map((x) => (x.id === o.id ? r.object : x)), stale: r.stale })); toast.show({ intent: 'success', message: `«${o.title}» دوباره پیشنهاد است.` }); } }); } } });
      return true;
    } finally {
      proposalBusy.current.delete(o.id);
    }
  };
  /** «رد کردن» a proposal: no question first, the message offers «واگرد» (patterns.md §۴) */
  const handleRejectProposal = async (o: ContextObject, reason?: string) => {
    if (proposalBusy.current.has(o.id)) return;
    proposalBusy.current.add(o.id);
    try {
      // the server reopens the thought only when this suggestion is what closed it (server/db/repo/objects.ts): the message says so then only
      const th = o.source?.thoughtId ? data?.thoughts?.find((t) => t.id === o.source!.thoughtId) : undefined;
      const reopens = !!th && th.status === 'resolved' && th.resolvedObjectId === o.id && !th.refutedAt;
      if ((await setStatus(o.id, 'Archived', reason, o.updatedAt)) === undefined) return;
      toast.show({ intent: 'success', message: reopens ? `پیشنهاد «${o.title}» رد شد؛ فکرش دوباره در «فکر» است.` : `پیشنهاد «${o.title}» رد شد.`, duration: 8000, action: { label: 'واگرد', onClick: () => { void attempt(() => dataApi.restoreObject(wid, o.id)).then((r) => { if (r) patch((d) => ({ ...d, objects: d.objects.map((x) => (x.id === o.id ? r.object : x)), stale: r.stale, ...(r.thoughts ? { thoughts: r.thoughts } : {}) })); }); } } });
      return true;
    } finally {
      proposalBusy.current.delete(o.id);
    }
  };
  /** accept a proposal that takes the place of an existing object (that one becomes Superseded, never deleted) */
  const handleReplaceWithProposal = async (o: ContextObject, replacesId: string, reason?: string) => {
    if (proposalBusy.current.has(o.id)) return;
    proposalBusy.current.add(o.id);
    try {
      const old = workspaceContexts.find((x) => x.id === replacesId);
      if (old && !(await askConfirm(replaceAsk(old.title, reachOfChange(replacesId), o.title)))) return;
      const seen = old?.updatedAt; // the text it replaces is the one she saw (409 if not)
      const r = await attempt(() => dataApi.replaceWith(wid, o.id, { replacesId, expectedProposalUpdatedAt: o.updatedAt, ...(reason ? { reason } : {}), ...(seen ? { expectedUpdatedAt: seen } : {}) }));
      if (!r) return;
      patch((d) => ({ ...d, objects: r.objects, relationships: r.relationships, changes: r.changes, stale: r.stale }));
      showImpact(r.impact);
      toast.show({ intent: 'success', message: `«${o.title}» جایگزین شد؛ متن قبلی در تاریخچه می‌ماند.` });
      return true;
    } finally {
      proposalBusy.current.delete(o.id);
    }
  };
  /** a block of a pasted answer → a PROPOSED object (never Confirmed) */
  const handleProposeFromImport = async (p: { type: ContextObject['type']; title: string; content: string; nodeId: string; source: NonNullable<ContextObject['source']>; record?: ContextObject['record']; observedOn?: string; dependsOn?: string[] }) => {
    const r = await attempt(() => dataApi.createObject(wid, { type: p.type, status: 'Proposed', provenance: 'AI Suggested', title: p.title, content: p.content, nodeId: p.nodeId, source: p.source, ...(p.dependsOn ? { dependsOn: p.dependsOn } : {}), ...(p.record ? { record: p.record } : {}), ...(p.observedOn ? { observedOn: p.observedOn } : {}) }));
    if (!r) return false;
    // a suggestion that answers one of her thoughts resolves it on the server (the same promotion as «تبدیل»): the thoughts come back too
    patch((d) => ({ ...d, objects: [r.object, ...d.objects], relationships: r.relationships, thoughts: r.thoughts }));
    return true;
  };
  const batch = useRef(new Group<BatchProposal>());
  /** false: one of them was not stored. The box stays open with her text, and the next press goes on from there (`Group`) */
  const handleProposeBatch = async (items: BatchProposal[]): Promise<boolean> => {
    const usedNodes = new Set(items.map((it) => it.nodeId).filter(Boolean));
    const done = items.length;
    const all = await batch.current.save(items, async (it) => {
      const r = await attempt(() => dataApi.createObject(wid, { type: it.type, status: 'Proposed', provenance: 'User Input', title: it.title, content: it.content, nodeId: it.nodeId, source: { kind: 'paste', at: new Date().toISOString() }, ...(it.observedOn ? { observedOn: it.observedOn } : {}) }));
      if (!r) return undefined;
      patch((d) => ({ ...d, objects: [r.object, ...d.objects] }));
      if (r.object.nodeId) usedNodes.add(r.object.nodeId);
      return r.object.id;
    }, (id) => workspaceContexts.some((o) => o.id === id));
    if (all && done) {
      const onlyNode = usedNodes.size === 1 ? [...usedNodes][0] : undefined;
      const nodeName = onlyNode ? labelOf(nodes, onlyNode, '') : '';
      toast.show({
        intent: 'success',
        message: nodeName
          ? `${formatNumber(done)} پیشنهاد برای «${nodeName}» در «خانه» منتظر تأیید توست.`
          : `${formatNumber(done)} پیشنهاد در «خانه» منتظر تأیید توست.`,
        duration: 10000,
        ...(activeTab !== 'home' ? { action: { label: 'مرور', onClick: () => openThinkingSpace(onlyNode, ['waiting']) } } : {}),
      });
    }
    return all;
  };
  /** an AI answer that UPDATES existing knowledge: a draft on it (asDraft) — the text she approved stays until she approves this */
  const handleDraftFromImport = async (objectId: string, p: { title: string; content: string; reason: string }) => {
    // the knowledge she mapped the answer onto, as she saw it: changed in another tab since → 409, no draft over it in silence
    const seen = workspaceContexts.find((o) => o.id === objectId)?.updatedAt;
    const r = await attempt(() => dataApi.updateObject(wid, objectId, { title: p.title, content: p.content, reason: p.reason, asDraft: true, ...(seen ? { expectedUpdatedAt: seen } : {}) }));
    if (!r) return false;
    patch((d) => ({ ...d, objects: d.objects.map((o) => (o.id === objectId ? r.object : o)), stale: r.stale }));
    return true;
  };
  const setLedger = (ledger: LedgerEntry[]) => patch((d) => ({ ...d, ledger }));

  const scopedObjects = focusScope ? workspaceContexts.filter((o) => focusScope.has(o.nodeId)) : workspaceContexts;
  const scopedIds = new Set(scopedObjects.map((o) => o.id));
  // the map draws a row per section: inside a section only its own subtree has rows (empty rows of the rest of the tree said «0»)
  const scopedNodes = focusScope ? nodes.filter((n) => focusScope.has(n.id)) : nodes;
  const scopedNotes = focusScope ? (data?.notes ?? []).filter((n) => focusScope.has(n.nodeId)) : (data?.notes ?? []);
  const scopedDeliverables = focusScope ? deliverables.filter((d) => d.usedContext.some((u) => scopedIds.has(u.id))) : deliverables;
  /** shown by EVERY view that is limited to the section we are inside (thinking list, both canvases): where we are, and a one-tap way out */
  const scopeChip = focusSection && (
    <div role="status" className="flex flex-wrap items-center justify-between gap-inline-sm rounded-control border border-border-selected bg-bg-selected px-inset-md py-inset-xs" data-testid="focus-scope-chip">
      <span className="body-sm flex min-w-space-0 items-start gap-inline-xs text-text-default"><span className="mb-lead text-icon-subtle"><Icon name="FolderTree" size="md" /></span><span>داخل بخش «<SectionPath wrap path={pathTo(nodes, focusSection.id).map((c) => c.label)} />»؛ فقط همین بخش و زیربخش‌هایش دیده می‌شود.</span></span>
      <Button size="sm" variant="secondary" iconStart="ArrowRight" onClick={() => goFocus(null)}>خروج از بخش</Button>
    </div>
  );
  const renderCanvas = (mode: 'truth' | 'thinking', filter?: CanvasFilter, onPendingShown?: (on: boolean) => void) => (
    <div className="flex flex-col gap-stack-sm">
    {/* «حقیقت» says its section in its title row (KnowledgePage «بخش»); «فکر» has no such control, so its map keeps the chip */}
    {mode === 'thinking' && scopeChip}
    <PageSuspense minHeight="75vh"><ContextCanvas
      mode={mode}
      filter={filter}
      onPendingShown={onPendingShown}
      previewNonce={mode === 'truth' ? previewNonce : undefined}
      lineageObjects={workspaceContexts}
      revealObject={mode === 'truth' ? canvasReveal ?? undefined : undefined}
      onPreviewTruth={mode === 'thinking' ? previewTruth : undefined}
      thoughtActs={thoughtActs}
      onThoughtOptions={(item) => void openDecisionOptions(item)}
      noteActs={{ onToThought: handleNoteToThought, onVersions: (id) => openVersions('note', id) }}
      onArchiveObject={handleArchiveContext}
      onThinkAbout={thinkAboutObject}
      onSectionFromItems={mode === 'thinking' ? async (input) => {
        const r = await attempt(() => dataApi.createNodeFromItems(wid, input));
        if (!r) return false;
        patch((d) => ({ ...d, nodes: r.nodes, objects: r.objects, notes: r.notes, thoughts: r.thoughts, stale: r.stale }));
        toast.show({ intent: 'success', message: `بخش «${r.node.label}» ساخته شد و ${formatNumber(r.moved)} مورد به آن رفت.` });
        return true;
      } : undefined}
              nodes={scopedNodes}
              objects={scopedObjects}
              relationships={data?.relationships ?? []}
              deliverables={scopedDeliverables}
              notes={scopedNotes}
              thoughts={thinking}
              canvas={data?.canvas ?? { decisions: [], free: [] }}
              reviewIds={reviewIdSet}
              reviewNeeds={reviewNeeds}
              changes={data?.changes ?? []}
              staleAssetIds={staleIdSet}
              onMove={handleCanvasMove}
              onConnect={handleCanvasConnect}
              onOverride={async (byId, targetId, reason) => {
                const r = await attempt(() => dataApi.setOverride(wid, byId, targetId, reason ?? ''));
                if (r) patch((d) => ({ ...d, relationships: r.relationships, changes: r.changes, stale: r.stale }));
                return !!r;
              }}
              onRemoveOverride={async (byId, targetId) => {
                const r = await attempt(() => dataApi.removeOverride(wid, byId, targetId));
                if (r) patch((d) => ({ ...d, relationships: r.relationships, changes: r.changes, stale: r.stale }));
                return !!r;
              }}
              onOpenNote={openNoteRow}
              onMoveNoteNode={putNoteIn}
              onSetDependencies={handleSetDependencies}
              onCreateNote={handleFreeNoteCreate}
              onMoveNote={handleFreeNoteMove}
              onUpdateNote={handleUpdateNote}
              onDeleteNote={askDeleteNote}
              onNoteToKnowledge={handleNoteToKnowledge}
              onThoughtToKnowledge={handleConvertItem}
              onPlaceObject={handlePlaceObject}
              onUnplaceObject={handleUnplaceObject}
              onAutoLayout={handleAutoLayout}
              onAcceptReview={(id) => handleAcceptReview(id, true)}
              onOpenObject={(obj) => openContext(obj)}
              onOpenAssets={() => setActiveTab('assets')}
              empty={<BasisEmpty nodes={nodes} focusNodeId={focusSection?.id} onAdd={(nodeId) => openContext(null, nodeId)} />}
              onAddKnowledge={() => openContext(null)}
  /></PageSuspense>
    </div>
  );

  /** the top bar's one action: «افزودن», on every page, as the phone bar's centre tile is (one face, one place; color.md «سه نقش تأکید»).
   *  A page's own way to make its own things («جریان کار تازه» in «خروجی‌ها») stays in that page, scoped and secondary. */
  const pageAction: PageAction = { label: 'افزودن', icon: 'Plus', onClick: () => requestAdd({ kind: defaultAddKind(activeTab) }) };
  return { demoDelete, setDemoDelete, handleArchiveWorkspace, handleDeleteWorkspace, handleDeleteEverything, handleArchiveDeliverable, handleDeleteDeliverable, handleDeleteDemo, addSpec, openSpecEditor, handleJudge, handleSaveProposals, handleAcceptProposal, handleRejectProposal, handleReplaceWithProposal, handleProposeFromImport, handleProposeBatch, handleDraftFromImport, setLedger, scopeChip, renderCanvas, pageAction };
}
