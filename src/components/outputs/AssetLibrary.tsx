/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { requestAdd } from '../../core/addRequest';
import React, { useEffect, useMemo, useState } from 'react';
import { ContextChange, ContextObject, GeneratedDeliverable, TreeNode, Workspace } from '../../types';
import { ContextReplayCard } from './ContextReplayCard';
import { StaleReasons } from './StaleReasons';
import { AttentionFilter } from '../shared/AttentionFilter';
import { OUTPUTS_BEHIND } from '../../core/homeActions';
import { ActiveFilters, ListFilters } from '../shared/ListFilters';
import { staleTogether } from '../../core/impactEngine';
import type { StaleAsset } from '../../core/impactEngine';
import { useAiStatus } from '../../services/aiStatus';
import { ALL, filterCounts, inBranch, inFilter, outputFilters, outputPlace } from '../../core/outputPlace';
import { byTextAge, textFits } from '../../core/outputText';
import type { PageFilter } from '../../core/place';
import { Button, Checkbox, EmptyState, PageEnd, Select, formatNumber } from '../../ui';

interface AssetLibraryProps {
  currentWorkspace: Workspace;
  deliverables: GeneratedDeliverable[];
  allContextObjects: ContextObject[];
  nodes: TreeNode[];
  /** «خواندن با هم» of the label that is on */
  onRead?: (label: string) => void;
  /** «بخش و برچسب» of one output (OutputPlaceDialog) */
  onPlace?: (d: GeneratedDeliverable) => void;
  onOpenContextModal: (obj: ContextObject) => void;
  /** proposes knowledge (Proposed + quote) from the output's text; the output itself never becomes Context */
  onExtractKnowledge: (del: GeneratedDeliverable) => void;
  extractingId?: string | null;
  /** Mabda's own rebuild (managed AI, frozen): only offered when that is on */
  onRebuild: (del: GeneratedDeliverable) => void;
  /** the outward way to bring an output back in step: a fresh request for another tool from today's truth */
  onRerequest?: (del: GeneratedDeliverable) => void;
  /** «هنوز درست است» on one that is not up to date */
  onStillRight?: (del: GeneratedDeliverable, reasons: StaleAsset['reasons']) => void;
  /** a thought about one output, tied to the truths it rests on (it goes to «فکر») */
  onThinkAbout?: (d: GeneratedDeliverable, stale?: StaleAsset) => void;
  /** «به مبنا…»: a piece of an output, or all of it, becomes an item (the output stays) */
  onToBasis?: (d: GeneratedDeliverable) => void;
  /** «تغییر نام»: a new title for an output (its text and lineage stay) */
  onEdit?: (d: GeneratedDeliverable) => void;
  /** the text an output had before, back on it */
  onVersions?: (d: GeneratedDeliverable) => void;
  stale: StaleAsset[];
  /** the ones Home asks about (impactEngine.askedOutputs): the rest wait for the answer about a «قدیمی» item, and the count says so */
  asked?: StaleAsset[];
  changes?: ContextChange[];
  /** «بایگانی» and «حذف» of one output (the page offers «واگرد») */
  onArchive?: (d: GeneratedDeliverable) => void;
  onDelete?: (d: GeneratedDeliverable) => void;
  /** «وصل کردن» of an output on no truth */
  onLinkBasis?: (d: GeneratedDeliverable) => void;
  /** the empty page's one action (the page header carries it once there is something) */
  emptyAction?: React.ReactNode;
  emptyDescription?: React.ReactNode;
  /** on a section's own page: the outputs of that section and no others, with the way to the whole space's */
  within?: { nodeId: string; own: boolean; onWhole: () => void };
  /** the global search points at one asset: show it among all and scroll to it */
  focus?: { id: string; n: number } | null;
  /** it has been shown, so it is not asked for again */
  onFocused: () => void;
  /** what the list is narrowed to: the section, the label, only the «قدیمی». The page holds it */
  filter: Pick<PageFilter, 'place' | 'label' | 'asks'>;
  onFilter: (more: Pick<PageFilter, 'place' | 'label' | 'asks'>) => void;
}

/**
 * «خروجی‌ها» at its core (docs/current/product/product-scope.md): what she made from her truths or sent to another tool, the text that came back,
 * which truths it rests on (the trail) and whether it is still up to date (Context Replay). The list is one list, newest first; «فیلترها» (section, label, «قدیمی»; §۱۰۵, §۱۰۹) narrows it.
 * The production workshop (workstreams, specs, acceptance criteria, the library) is not on this page any more; its data stays.
 */
export const AssetLibrary: React.FC<AssetLibraryProps> = ({
  currentWorkspace,
  deliverables,
  allContextObjects,
  nodes,
  onPlace,
  onOpenContextModal,
  onExtractKnowledge,
  extractingId,
  onRebuild,
  onRerequest,
  onStillRight,
  onThinkAbout,
  onToBasis,
  onEdit,
  onVersions,
  stale,
  asked = stale,
  changes,
  focus,
  onFocused,
  filter,
  onFilter,
  onArchive,
  onDelete,
  onLinkBasis,
  onRead,
  within,
  emptyAction,
  emptyDescription,
}) => {
  const { managedEnabled } = useAiStatus();
  // «بخش» and «برچسب» (decisions §۱۰۵): the outputs sort themselves, from the request each came from; here she only narrows the list
  const { place: section = ALL, label = ALL, asks: behindOnly = false } = filter;
  const setSection = (x: string) => onFilter({ place: x === ALL ? undefined : x });
  const setLabel = (x: string) => onFilter({ label: x === ALL ? undefined : x });
  const setBehindOnly = (asks: boolean) => onFilter({ asks });
  const clearFilters = () => onFilter({ place: undefined, label: undefined, asks: undefined });
  // a list is for choosing, so each output is a closed row until she opens it; an only output is not a list, so it stands open (§۱۰۴).
  // What she opened or closed herself wins over both
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (!focus) return undefined;
    clearFilters(); // the one she came for is never hidden behind a filter
    setOpened((o) => ({ ...o, [focus.id]: true }));
    const t = setTimeout(() => { const el = document.getElementById(`asset-${focus.id}`); el?.scrollIntoView({ block: 'start' }); el?.focus({ preventScroll: true }); onFocused(); }, 80);
    return () => clearTimeout(t);
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  const mine = useMemo(() => byTextAge(deliverables.filter((d) => d.workspaceId === currentWorkspace.id && !d.archivedAt)), [deliverables, currentWorkspace.id]);
  const { nodeId: branch, own } = within ?? {};
  const places = useMemo(() => new Map(mine.map((d) => [d.id, outputPlace(d, allContextObjects, nodes)] as const).filter(([, at]) => !branch || inBranch(at, nodes, branch, own))), [mine, allContextObjects, nodes, branch, own]);
  const all = useMemo(() => mine.filter((d) => places.has(d.id)), [mine, places]);
  const filters = useMemo(() => outputFilters([...places.values()], nodes), [places, nodes]);
  // a choice that is no longer there (its last output left, the section is gone) is no filter
  const at = filters.sections.some((x) => x.value === section) ? section : ALL;
  const tagged = filters.labels.some((x) => x.value === label) ? label : ALL;
  const counts = useMemo(() => filterCounts(filters, [...places.values()], at, tagged, nodes), [filters, places, at, tagged, nodes]);
  const inPlace = all.filter((d) => inFilter(places.get(d.id)!, at, tagged, nodes));
  const staleIds = new Set(stale.map((x) => x.deliverableId));
  const behind = inPlace.filter((d) => staleIds.has(d.id));
  const waitingElsewhere = behind.filter((d) => !asked.some((x) => x.deliverableId === d.id)).length;
  // the last one was answered or asked for again: the filter has nothing left to keep, and the whole list is back
  const narrowed = behindOnly && behind.length > 0;
  const live = narrowed ? behind : inPlace;
  const chips = [
    ...(at !== ALL ? [{ id: 'section', label: filters.sections.find((x) => x.value === at)!.label.trim(), onRemove: () => setSection(ALL) }] : []),
    ...(tagged !== ALL ? [{ id: 'label', label: `برچسب: ${tagged}`, onRemove: () => setLabel(ALL) }] : []),
  ];
  // «the only output» is about the space, not about what a filter leaves: narrowing the list opens nothing by itself
  const isOpen = (id: string) => opened[id] ?? mine.length === 1;
  const card = (del: GeneratedDeliverable, reasonAbove = false) => (
    <div key={del.id} id={`asset-${del.id}`} tabIndex={-1} className="doc-anchor flex flex-col gap-stack-sm">
      <ContextReplayCard
        deliverable={del}
        place={places.get(del.id)!}
        nodes={nodes}
        onPlace={onPlace}
        allContextObjects={allContextObjects}
        stale={stale.find((x) => x.deliverableId === del.id)}
        reasonAbove={reasonAbove}
        changes={changes}
        onOpenContextObject={onOpenContextModal}
        onRebuild={onRebuild}
        onRerequest={onRerequest}
        onStillRight={onStillRight}
        onThinkAbout={onThinkAbout}
        onToBasis={onToBasis}
        onEdit={onEdit}
        onVersions={onVersions}
        open={isOpen(del.id)}
        onToggle={() => setOpened((o) => ({ ...o, [del.id]: !isOpen(del.id) }))}
        onArchive={onArchive}
        onDelete={onDelete}
        onLinkBasis={onLinkBasis}
      />
      {/* reading knowledge out of an output needs the managed AI: with it off the button is not offered (no dead end) */}
      {managedEnabled && (isOpen(del.id) || textFits(del.content)) && <div className="flex flex-wrap items-center justify-end">
        <Button variant="secondary" size="sm" iconStart="ScanText" loading={extractingId === del.id} onClick={() => onExtractKnowledge(del)}>
          پیشنهاد دانش
        </Button>
      </div>}
    </div>
  );

  return (
    <div className="flex flex-col gap-stack-lg">
      {((!within && filters.sections.length > 0) || filters.labels.length > 0 || behind.length > 0) && <>
        <ListFilters slotId="outputs-filter-slot" title="فیلتر خروجی‌ها" active={chips.length + (narrowed ? 1 : 0)} shown={live.length} onClear={clearFilters} testId="outputs">
          <div className="flex flex-col gap-stack-lg">
            {!within && filters.sections.length > 0 && <Select label="کدام بخش؟" value={at} onChange={(e) => setSection(e.target.value)}
              options={[{ value: ALL, label: `همهٔ بخش‌ها (${formatNumber(counts.allSections)})` }, ...counts.sections.map((x) => ({ value: x.value, label: `${x.label} (${formatNumber(x.count)})` }))]} />}
            {filters.labels.length > 0 && <Select label="کدام برچسب؟" value={tagged} onChange={(e) => setLabel(e.target.value)}
              options={[{ value: ALL, label: `همهٔ برچسب‌ها (${formatNumber(counts.allLabels)})` }, ...counts.labels.map((x) => ({ value: x.value, label: `${x.label} (${formatNumber(x.count)})` }))]} />}
            {behind.length > 0 && <Checkbox label={`فقط قدیمی‌ها (${formatNumber(behind.length)})`} checked={narrowed} onChange={(e) => setBehindOnly(e.target.checked)} />}
          </div>
        </ListFilters>
        <ActiveFilters chips={chips} onClear={clearFilters} testId="outputs" onRead={onRead && tagged !== ALL ? () => onRead(tagged) : undefined} />
        {/* «قدیمی» is a state some outputs are in, not a second kind of output: as a heading it split the page in two and moved an
            output away from its place in the list each time a truth changed (§۱۰۹). Its row says it, and this keeps only those */}
        <AttentionFilter of="outputs" count={behind.length} on={narrowed} onToggle={() => setBehindOnly(!narrowed)} testId="outputs-behind" detail={waitingElsewhere ? OUTPUTS_BEHIND(waitingElsewhere, true) : undefined} />
      </>}
      {all.length > 0 && live.length === 0 ? (
        <EmptyState kind="filtered" title="با این فیلترها خروجی‌ای نیست" action={<Button variant="secondary" onClick={clearFilters}>پاک کردن فیلترها</Button>} />
      ) : live.length === 0 && within ? (
        <EmptyState title="در این بخش خروجی‌ای نیست" action={<span className="flex flex-wrap gap-inline-sm"><Button variant="secondary" iconStart="Plus" onClick={() => requestAdd({ kind: 'output', nodeId: within.nodeId, scoped: true })}>افزودن خروجی</Button>{mine.length > 0 && <Button variant="ghost" onClick={within.onWhole}>خروجی‌های کل فضا</Button>}</span>} />
      ) : live.length === 0 ? (
        <EmptyState
          figure="outputs"
          title="خروجی‌ای نداری"
          description={emptyDescription ?? 'هر متنی را که با مبنایت ساخته‌ای این‌جا نگه دار.'}
          action={emptyAction}
        />
      ) : !narrowed ? (
        <div className="flex flex-col gap-stack-lg">{live.map((d) => card(d))}</div>
      ) : (
        <div className="flex flex-col gap-stack-lg">
          {/* one change can leave several outputs behind: it is said once, above the rows it is about */}
          {staleTogether(live, stale).map((g, _i, groups) => g.outputs.length === 1 ? card(g.outputs[0]) : (
            <div key={g.outputs[0].id} className="flex flex-col gap-stack-md" role="group" aria-label={g.reasons.map((r) => r.message).join(' ')} data-testid="stale-together">
              {/* beside groups with other reasons it must not read as the reason of them all */}
              <StaleReasons reasons={g.reasons} covers={groups.length > 1 ? g.outputs.length : undefined} />
              <div className="flex flex-col gap-stack-lg">{g.outputs.map((d) => card(d, true))}</div>
            </div>
          ))}
        </div>
      )}
      <PageEnd figure="outputs" whole={!within && !chips.length && !narrowed} />
    </div>
  );
};
