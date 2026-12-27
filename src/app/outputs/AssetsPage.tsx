/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * «خروجی‌ها»: using the truth elsewhere and staying in step with it — the last loop of the cycle (docs/current/product/product-scope.md).
 * What she sent to another tool (a request, a pack), the text she brought back, which truths it rests on, and whether it is still
 * up to date. The production workshop (workstreams, specs, the library, generation) is no longer reachable from here; its code and
 * data stay (docs/decisions/later.md «نامزدهای محصول خانواده»), and its gap engine still says what each output needs and lacks.
 */

import { useMemo, useState } from 'react';
import { defaultNodeId, placeOf } from '../../core/nodeTree';
import { basisRefs } from '../../core/outputBasis';
import { PendingAnswer } from '../../components/shared/PendingAnswer';
import { ReadyRequestList } from '../../components/outputs/ReadyRequests';
import { readyLine, readyRequestsFor } from '../../core/readyRequests';
import { OutputPlaceDialog } from '../../components/outputs/OutputPlaceDialog';
import { OutputToBasisDialog } from '../../components/outputs/OutputToBasisDialog';
import { draftOfParts, madeFromParts, partsOf } from '../../core/outputParts';
import { chosenPlace, outputPlace } from '../../core/outputPlace';
import { labelsOf } from '../../core/labels';
import { OutputEditDialog } from '../../components/outputs/OutputEditDialog';
import { OutputBasisDialog } from '../../components/outputs/OutputBasisDialog';
import { calculateReadinessAndGaps } from '../../core/contextEngine';
import { needsReview } from '../../core/decisionGraph';
import { withAssumptions } from '../../core/assumptions';
import { thoughtSeedFromOutput } from '../../core/outputsOfTruth';
import { REQUEST_KINDS } from '../../core/aiRequest';
import type { RequestKind } from '../../core/aiRequest';
import { dataApi } from '../../services/dataApi';
import { endTextUndo } from '../shell/textUndo';
import type { GeneratedDeliverable } from '../../types';
import { Button, EmptyState, PageEnd, PageHead, formatNumber, useToast } from '../../ui';
import { useAiStatus } from '../../services/aiStatus';
import { PageSuspense, lazyNamed } from '../lazy';
import type { ReadyScope } from '../shared';

/** separate chunks: loaded the first time they are needed (src/app/lazy.tsx) */
const AssetLibrary = lazyNamed(() => import('../../components/outputs/AssetLibrary'), 'AssetLibrary', { warm: true });

export type AssetsPageProps = Pick<ReadyScope, 'openVersions' | 'currentWorkspace' | 'data' | 'deliverables' | 'extractingAssetId' | 'focusAsset' | 'handleArchiveDeliverable' | 'handleDeleteDeliverable' | 'handleExtractFromAsset' | 'openContext' | 'openThinkingSpace' | 'openSpecEditor' | 'persistDeliverable' | 'rerequestOutput' | 'handleOutputStillRight' | 'handleEditOutput' | 'openArchive' | 'setActiveTab' | 'setAiRequest' | 'setArchiveOpen' | 'setIsImportOpen' | 'setImportPackId' | 'pendingExternalWorkspace' | 'setPendingExternalWorkspace' | 'setIsPacksOpen' | 'setIsSpecLibraryOpen' | 'setPendingRebuild' | 'setThoughtDialog' | 'setSelectedSpecId' | 'nodes' | 'specs' | 'stale' | 'openStale' | 'vf' | 'workspaceContexts'>;

export function AssetsPage({ openVersions, currentWorkspace, data, deliverables, extractingAssetId, focusAsset, handleArchiveDeliverable, handleDeleteDeliverable, handleExtractFromAsset, openContext, openThinkingSpace, openSpecEditor, persistDeliverable, rerequestOutput, handleOutputStillRight, handleEditOutput, openArchive, setActiveTab, setAiRequest, setArchiveOpen, setIsImportOpen, setImportPackId, pendingExternalWorkspace, setPendingExternalWorkspace, setIsPacksOpen, setIsSpecLibraryOpen, setPendingRebuild, setSelectedSpecId, setThoughtDialog, nodes, specs, stale, openStale, vf, workspaceContexts }: AssetsPageProps) {
  const toast = useToast();
  const { managedEnabled } = useAiStatus();
  const [linking, setLinking] = useState<GeneratedDeliverable | null>(null);
  const [placing, setPlacing] = useState<GeneratedDeliverable | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const edited = editing ? deliverables.find((d) => d.id === editing) : undefined;
  const [taking, setTaking] = useState<GeneratedDeliverable | null>(null);
  const knownLabels = useMemo(() => labelsOf(data.objects, data.thoughts, deliverables), [data.objects, data.thoughts, deliverables]);
  // new links are today's versions, the ones already there keep theirs (core/outputBasis): from now on a change to any of them makes it «به‌روز نیست» (the server recomputes)
  const linkBasis = async (d: GeneratedDeliverable, ids: string[]) => {
    const used = basisRefs(d.usedContext, ids, workspaceContexts, (n) => placeOf(nodes, n));
    const ok = await persistDeliverable({ ...d, usedContext: used });
    if (ok) toast.show({ intent: 'success', message: used.length ? `به ${formatNumber(used.length)} مورد وصل شد.` : 'به موردی وصل نیست.' });
    return ok;
  };
  /** the form of «مبنا» with the picked pieces; it opens on the section the output belongs to, when it is exactly one */
  const toForm = (d: GeneratedDeliverable, picked: ReadonlySet<number>) => {
    const place = outputPlace(d, withThoughts, nodes);
    const nodeId = place.kind === 'sections' && place.nodeIds.length === 1 ? place.nodeIds[0] : defaultNodeId(nodes);
    setTaking(null);
    openContext(draftOfParts(d, partsOf(d.content), picked, nodeId), nodeId);
  };
  // a text of one piece has nothing to pick: straight to the form, or to the item it already became
  const toBasis = (d: GeneratedDeliverable) => {
    const parts = partsOf(d.content);
    const there = parts.length === 1 ? madeFromParts(d.id, workspaceContexts).get(parts[0].key) : undefined;
    if (there) openContext(there); else if (parts.length === 1) toForm(d, new Set([0])); else setTaking(d);
  };
  const withThoughts = useMemo(() => withAssumptions(workspaceContexts, data.thoughts, { reviewed: true }), [workspaceContexts, data.thoughts]);
  const live = deliverables.filter((d) => d.workspaceId === currentWorkspace.id && !d.archivedAt);
  // «این خروجی به چه حقیقت‌هایی نیاز دارد و کدام کم است»: the required gaps of the recipe it was made from (deterministic)
  const reviews = useMemo(() => needsReview(workspaceContexts, data.relationships ?? [], data.changes ?? []), [workspaceContexts, data.relationships, data.changes]); // the one «قدیمی»
  const missing = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const sp of specs) {
      const gaps = calculateReadinessAndGaps(sp, workspaceContexts, data.relationships ?? [], {}, Date.now(), reviews).gaps.filter((g) => g.importance === 'required' && g.status !== 'confirmed');
      out.set(sp.id, gaps.map((g) => g.label));
    }
    return out;
  }, [specs, workspaceContexts, data.relationships, reviews]);
  const request = (d?: GeneratedDeliverable) => (d ? rerequestOutput(d) : setAiRequest({ scopeNodeId: '' }));
  const exportJson = () => {
    // a Blob, not a data: address: a space with many long outputs is past what an address can carry (like «دانلود» of the document)
    const url = URL.createObjectURL(new Blob([JSON.stringify(live, null, 2)], { type: 'application/json;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `mabda_outputs_${currentWorkspace.slug}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    toast.show({ intent: 'success', message: 'فایل JSON همهٔ خروجی‌ها دانلود شد.' });
  };
  // the first output is the hardest: an empty line asks «what do I even ask?». The ready requests of this space answer it (§۸۰); the
  // plain request stays under them for anything else
  const ready = useMemo(() => readyRequestsFor(data.workspace.purpose, data.workspace.startTemplate, nodes), [data.workspace.purpose, data.workspace.startTemplate, nodes]);
  const requestButton = (
    <span className="flex w-full max-w-reading flex-col items-stretch gap-stack-md">
      <ReadyRequestList groups={ready} onPick={(x) => setAiRequest({ scopeNodeId: '', kind: x.kind, request: readyLine(x), scopeNodeIds: x.scopeNodeIds, withChildren: true })} />
      <span className="flex"><Button variant="ghost" iconStart="PackageOpen" onClick={() => void request()}>از صفر</Button></span>
    </span>
  );
  return (
    <div className="mb-page-frame space-y-stack-lg">
      {/* the loop's two halves live here: send (the request) and bring back (the answer); the answer's way in sat under «⋯» and
          could not be found (decisions §۴۹), so both are visible, with their words, at every width (PageHead) */}
      <PageHead
        title="خروجی‌ها" context={currentWorkspace.name}
        info={{ term: 'خروجی‌ها', text: 'هرچه از مبنایت ساختی این‌جا می‌ماند؛ اگر موردی که در آن هست عوض شود، خبرت می‌کند.' }}
        moreLabel="بیشتر دربارهٔ خروجی‌ها"
        // the list's «فیلترها (n)», the same control in the same place as «فکر» (AssetLibrary puts it here: its state is the list's)
        tools={<span id="outputs-filter-slot" className="contents" />}
        actions={[
          // the page's two main steps, with their words at every width (PageHead: a row of their own on a phone); the answer's way
          // back is also «افزودن › پاسخ ابزار»
          ...(live.length > 0 ? [{ label: 'درخواست برای ابزار دیگر', icon: 'PackageOpen' as const, onSelect: () => void request() }] : []),
          { label: 'وارد کردن متن', icon: 'FolderInput', onSelect: () => setIsImportOpen(true) },
        ]}
        more={[
          // a saved pack is a saved request for another tool: the send half of this page's loop, so it lives here (§۷۶)
          ...(vf.packs ? [{ label: 'بسته‌های دانش', icon: 'Bookmark' as const, onSelect: () => setIsPacksOpen(true) }] : []),
          ...(live.length > 0 ? [{ label: 'دانلود JSON', icon: 'Download' as const, onSelect: exportJson }] : []),
          { label: 'خروجی‌های بایگانی‌شده', icon: 'Archive', onSelect: () => openArchive('outputs') },
        ]}
      />
      {pendingExternalWorkspace?.wid === currentWorkspace.id && <PendingAnswer onImport={() => { setImportPackId(pendingExternalWorkspace.packId ?? null); setPendingExternalWorkspace(null); setIsImportOpen(true); }} onDismiss={() => setPendingExternalWorkspace(null)} />}
      {managedEnabled && <FrozenBuild specs={specs} openSpecEditor={openSpecEditor} setIsSpecLibraryOpen={setIsSpecLibraryOpen} setSelectedSpecId={setSelectedSpecId} setActiveTab={setActiveTab} />}
      <div>
      <PageSuspense><AssetLibrary
        focus={focusAsset}
        currentWorkspace={currentWorkspace}
        deliverables={deliverables}
        // an output made with a working assumption lists it in «از چه ساخته شد» (and says so when it changed or was reviewed): the
        // same view of it the request and Context Replay use (core/assumptions.ts), else it was missing from the list
        allContextObjects={withThoughts}
        nodes={nodes}
        onPlace={setPlacing}
        stale={stale}
        asked={openStale}
        changes={data.changes}
        onArchive={handleArchiveDeliverable}
        onDelete={handleDeleteDeliverable}
        onLinkBasis={setLinking}
        onOpenContextModal={(obj) => { const t = (data.thoughts ?? []).find((x) => x.id === obj.id); if (t) openThinkingSpace(t.nodeId); else openContext(obj); }}
        onExtractKnowledge={handleExtractFromAsset}
        extractingId={extractingAssetId}
        onRerequest={(d) => void request(d)}
        onStillRight={(d, reasons) => void handleOutputStillRight(d, reasons)}
        onEdit={(d) => { endTextUndo(toast); setEditing(d.id); }}
        onVersions={(d) => openVersions('output', d.id)}
        onThinkAbout={(d, st) => { const seed = thoughtSeedFromOutput(d, workspaceContexts, (st?.reasons ?? []).map((r) => r.currentId ?? r.objectId)); setThoughtDialog({ nodeId: seed.nodeId, initialKind: 'question', initialAbout: seed.initialAbout, initialText: seed.initialText }); }}
        onToBasis={toBasis}
        missingOf={(d) => missing.get(d.workstreamId) ?? []}
        emptyAction={requestButton}
        emptyDescription="یکی را انتخاب کن تا متنش برای هوش مصنوعی خودت آماده شود؛ از آن خواسته می‌شود هرچه کم است، اول از تو بپرسد."
        // Mabda's own rebuild runs in the (frozen) studio; it is only offered when MABDA_MANAGED_AI is on (ContextReplayCard)
        onRebuild={(del) => {
          setSelectedSpecId(del.workstreamId);
          setPendingRebuild(del);
          setActiveTab('workstreams');
        }}
      /></PageSuspense>
      <PageEnd figure="outputs" />
      </div>
      {taking && <OutputToBasisDialog key={taking.id} output={taking} objects={workspaceContexts} onClose={() => setTaking(null)} onNext={(picked) => toForm(taking, picked)}
        onOpenObject={(o) => { const d = taking; setTaking(null); openContext(o, undefined, () => setTaking(d)); }} />}
      {edited && <OutputEditDialog key={edited.id} output={edited} reasons={stale.find((x) => x.deliverableId === edited.id)?.reasons ?? []} objects={withThoughts} changes={data.changes} onClose={() => setEditing(null)} onSave={handleEditOutput} />}
      <OutputBasisDialog output={linking} objects={workspaceContexts} nodes={nodes} onClose={() => setLinking(null)} onSave={linkBasis} />
      {placing && <OutputPlaceDialog key={placing.id} title={placing.title} place={outputPlace(placing, withThoughts, nodes)} nodes={nodes} knownLabels={knownLabels} onClose={() => setPlacing(null)}
        onSave={(choice) => persistDeliverable({ ...placing, ...chosenPlace(placing, choice, withThoughts, nodes) })} />}
    </div>
  );
}

/**
 * Mabda's own generation (managed AI, frozen behind MABDA_MANAGED_AI, off by default): its entry stays exactly as it was so the
 * frozen path keeps working, and it neither grows nor shows when the flag is off (docs/current/product/product-scope.md, docs/decisions/later.md).
 */
function FrozenBuild({ specs, openSpecEditor, setIsSpecLibraryOpen, setSelectedSpecId, setActiveTab }: Pick<AssetsPageProps, 'specs' | 'openSpecEditor' | 'setIsSpecLibraryOpen' | 'setSelectedSpecId' | 'setActiveTab'>) {
  return (
    <section className="flex flex-col gap-stack-md" aria-label="ساخت" data-testid="outputs-build">
      <h2 className="title-3 text-text-default">ساخت</h2>
      {specs.length === 0 ? (
        <EmptyState title="چیزی برای ساختن انتخاب نشده" description="از کتابخانه یکی را بردار یا خودت یکی بنویس." action={<Button variant="secondary" iconStart="Library" onClick={() => setIsSpecLibraryOpen(true)}>افزودن از کتابخانه</Button>} />
      ) : (
        <ul className="flex flex-col" aria-label="جریان‌های کار">
          {specs.map((sp) => (
            <li key={sp.id} className="flex flex-col gap-stack-sm border-b border-border-subtle py-inset-md sm:flex-row sm:items-center sm:justify-between sm:gap-inline-lg">
              <div className="flex min-w-space-0 flex-col gap-stack-xs">
                <span className="headline text-text-default">{sp.title}</span>
                <p className="body-sm text-pretty text-text-subtle">{sp.description}</p>
              </div>
              <div className="shrink-0"><Button size="sm" variant="secondary" iconStart="Package" data-testid={`build-${sp.id}`} aria-label={`ساخت: ${sp.title}`} onClick={() => { setSelectedSpecId(sp.id); setActiveTab('workstreams'); }}>ساخت</Button></div>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-inline-sm">
        <Button size="sm" variant="ghost" iconStart="Plus" onClick={() => openSpecEditor()}>جریان کار تازه</Button>
        {specs.length > 0 && <Button size="sm" variant="ghost" iconStart="Library" onClick={() => setIsSpecLibraryOpen(true)}>افزودن از کتابخانه</Button>}
      </div>
    </section>
  );
}
