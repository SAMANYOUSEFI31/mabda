/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** The list of outputs with everything it needs from the app (its handlers and the dialogs its rows open): the same one on «خروجی‌ها» and on
 *  a section's page. */

import { useMemo, useState } from 'react';
import { requestAdd } from '../../core/addRequest';
import { defaultNodeId, placeOf } from '../../core/nodeTree';
import type { SectionPlace } from '../../core/place';
import { basisRefs } from '../../core/outputBasis';
import { ReadyRequestList } from '../../components/outputs/ReadyRequests';
import { readyLine, readyRequestsFor } from '../../core/readyRequests';
import { OutputPlaceDialog } from '../../components/outputs/OutputPlaceDialog';
import { OutputToBasisDialog } from '../../components/outputs/OutputToBasisDialog';
import { draftOfParts, madeFromParts, partsOf } from '../../core/outputParts';
import { chosenPlace, outputPlace } from '../../core/outputPlace';
import { labelsOf } from '../../core/labels';
import { OutputEditDialog } from '../../components/outputs/OutputEditDialog';
import { OutputBasisDialog } from '../../components/outputs/OutputBasisDialog';
import { withAssumptions } from '../../core/assumptions';
import { thoughtSeedFromOutput } from '../../core/outputsOfTruth';
import { endTextUndo } from '../shell/textUndo';
import type { GeneratedDeliverable } from '../../types';
import { Button, formatNumber, useToast } from '../../ui';
import { PageSuspense, lazyNamed } from '../lazy';
import type { ReadyScope } from '../shared';

/** separate chunk: loaded the first time it is needed (src/app/lazy.tsx) */
const AssetLibrary = lazyNamed(() => import('../../components/outputs/AssetLibrary'), 'AssetLibrary', { warm: true });

export type OutputsListProps = Pick<ReadyScope, 'openReading' | 'openVersions' | 'currentWorkspace' | 'data' | 'deliverables' | 'extractingAssetId' | 'focusAsset' | 'assetShown' | 'pageFilter' | 'narrow' | 'handleArchiveDeliverable' | 'handleDeleteDeliverable' | 'handleExtractFromAsset' | 'openContext' | 'openThinkingSpace' | 'persistDeliverable' | 'rerequestOutput' | 'handleOutputStillRight' | 'handleEditOutput' | 'setActiveTab' | 'setAiRequest' | 'setPendingRebuild' | 'setSelectedSpecId' | 'setThoughtDialog' | 'nodes' | 'stale' | 'openStale' | 'workspaceContexts'> & {
  /** a section's page: its outputs and no others */
  within?: SectionPlace;
};

export function OutputsList({ within, openReading, openVersions, currentWorkspace, data, deliverables, extractingAssetId, focusAsset, assetShown, pageFilter, narrow, handleArchiveDeliverable, handleDeleteDeliverable, handleExtractFromAsset, openContext, openThinkingSpace, persistDeliverable, rerequestOutput, handleOutputStillRight, handleEditOutput, setActiveTab, setAiRequest, setPendingRebuild, setSelectedSpecId, setThoughtDialog, nodes, stale, openStale, workspaceContexts }: OutputsListProps) {
  const toast = useToast();
  const [linking, setLinking] = useState<GeneratedDeliverable | null>(null);
  const [placing, setPlacing] = useState<GeneratedDeliverable | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const edited = editing ? deliverables.find((d) => d.id === editing) : undefined;
  const [taking, setTaking] = useState<GeneratedDeliverable | null>(null);
  const knownLabels = useMemo(() => labelsOf(data.objects, data.thoughts, deliverables), [data.objects, data.thoughts, deliverables]);
  // new links are today's versions, the ones already there keep theirs (core/outputBasis): from now on a change to any of them makes it «قدیمی» (the server recomputes)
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
  // the first output is the hardest: an empty line asks «what do I even ask?». The ready requests of this space answer it (§۸۰); the
  // plain request stays under them for anything else
  const ready = useMemo(() => readyRequestsFor(data.workspace.purpose, data.workspace.startTemplate, nodes), [data.workspace.purpose, data.workspace.startTemplate, nodes]);
  const requestButton = (
    <span className="flex w-full max-w-reading flex-col items-stretch gap-stack-md">
      <ReadyRequestList groups={ready} onPick={(x) => setAiRequest({ scopeNodeId: '', kind: x.kind, request: readyLine(x), scopeNodeIds: x.scopeNodeIds, withChildren: true })} />
      <span className="flex flex-wrap"><Button variant="ghost" iconStart="PackageOpen" onClick={() => setAiRequest({ scopeNodeId: '' })}>از صفر</Button><Button variant="ghost" iconStart="Plus" onClick={() => requestAdd({ kind: 'output', scoped: true })}>افزودن خروجی</Button></span>
    </span>
  );
  return (
    <>
      <PageSuspense><AssetLibrary
        focus={focusAsset}
        onFocused={assetShown}
        filter={pageFilter}
        onFilter={narrow}
        within={within && { nodeId: within.nodeId, own: within.own, onWhole: () => setActiveTab('assets') }}
        currentWorkspace={currentWorkspace}
        deliverables={deliverables}
        // an output made with a working assumption lists it in «از چه ساخته شد» (and says so when it changed or was reviewed): the
        // same view of it the request and Context Replay use (core/assumptions.ts), else it was missing from the list
        allContextObjects={withThoughts}
        nodes={nodes}
        onPlace={setPlacing}
        stale={stale}
        onRead={(label) => openReading({ label })}
        asked={openStale}
        changes={data.changes}
        onArchive={handleArchiveDeliverable}
        onDelete={handleDeleteDeliverable}
        onLinkBasis={setLinking}
        onOpenContextModal={(obj) => { const t = (data.thoughts ?? []).find((x) => x.id === obj.id); if (t) openThinkingSpace(t.nodeId); else openContext(obj); }}
        onExtractKnowledge={handleExtractFromAsset}
        extractingId={extractingAssetId}
        onRerequest={(d) => void rerequestOutput(d)}
        onStillRight={(d, reasons) => void handleOutputStillRight(d, reasons)}
        onEdit={(d) => { endTextUndo(toast); setEditing(d.id); }}
        onVersions={(d) => openVersions('output', d.id)}
        onThinkAbout={(d, st) => { const seed = thoughtSeedFromOutput(d, workspaceContexts, (st?.reasons ?? []).map((r) => r.currentId ?? r.objectId)); setThoughtDialog({ nodeId: seed.nodeId, initialKind: 'question', initialAbout: seed.initialAbout, initialText: seed.initialText }); }}
        onToBasis={toBasis}
        emptyAction={requestButton}
        emptyDescription="یکی را انتخاب کن تا متنش برای هوش مصنوعی خودت آماده شود؛ از آن خواسته می‌شود هرچه کم است، اول از تو بپرسد."
        // Mabda's own rebuild runs in the (frozen) studio; it is only offered when MABDA_MANAGED_AI is on (ContextReplayCard)
        onRebuild={(del) => {
          setSelectedSpecId(del.workstreamId);
          setPendingRebuild(del);
          setActiveTab('workstreams');
        }}
      /></PageSuspense>
      {taking && <OutputToBasisDialog key={taking.id} output={taking} objects={workspaceContexts} onClose={() => setTaking(null)} onNext={(picked) => toForm(taking, picked)}
        onOpenObject={(o) => { const d = taking; setTaking(null); openContext(o, undefined, () => setTaking(d)); }} />}
      {edited && <OutputEditDialog key={edited.id} output={edited} reasons={stale.find((x) => x.deliverableId === edited.id)?.reasons ?? []} objects={withThoughts} changes={data.changes} onClose={() => setEditing(null)} onSave={handleEditOutput} />}
      <OutputBasisDialog output={linking} objects={workspaceContexts} nodes={nodes} onClose={() => setLinking(null)} onSave={linkBasis} />
      {placing && <OutputPlaceDialog key={placing.id} title={placing.title} place={outputPlace(placing, withThoughts, nodes)} nodes={nodes} knownLabels={knownLabels} onClose={() => setPlacing(null)}
        onSave={(choice) => persistDeliverable({ ...placing, ...chosenPlace(placing, choice, withThoughts, nodes) })} />}
    </>
  );
}
