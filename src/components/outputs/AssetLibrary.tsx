/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { ContextChange, ContextObject, GeneratedDeliverable, TreeNode, Workspace } from '../../types';
import { ContextReplayCard, StaleReasons } from './ContextReplayCard';
import { ActiveFilters, ListFilters } from '../shared/ListFilters';
import { staleTogether } from '../../core/impactEngine';
import type { StaleAsset } from '../../core/impactEngine';
import { useAiStatus } from '../../services/aiStatus';
import { ALL, filterCounts, inFilter, outputFilters, outputPlace } from '../../core/outputPlace';
import { byTextAge, textFits } from '../../core/outputText';
import { Button, EmptyState, Select, formatNumber } from '../../ui';

interface AssetLibraryProps {
  currentWorkspace: Workspace;
  deliverables: GeneratedDeliverable[];
  allContextObjects: ContextObject[];
  nodes: TreeNode[];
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
  /** a thought about one output, tied to the truths it rests on (it goes to «فکر») */
  onThinkAbout?: (d: GeneratedDeliverable, stale?: StaleAsset) => void;
  /** «تغییر نام»: a new title for an output (its text and lineage stay) */
  onRename?: (d: GeneratedDeliverable, title: string) => Promise<boolean>;
  /** the text an output had before, back on it */
  onRestoreText?: (d: GeneratedDeliverable) => Promise<boolean>;
  /** per output: the required truths its recipe still lacks («چه کم است») */
  missingOf?: (del: GeneratedDeliverable) => string[];
  stale: StaleAsset[];
  changes?: ContextChange[];
  /** «بایگانی» and «حذف» of one output (the page offers «واگرد») */
  onArchive?: (d: GeneratedDeliverable) => void;
  onDelete?: (d: GeneratedDeliverable) => void;
  /** «وصل کردن» of an output on no truth */
  onLinkBasis?: (d: GeneratedDeliverable) => void;
  /** the empty page's one action (the page header carries it once there is something) */
  emptyAction?: React.ReactNode;
  emptyDescription?: React.ReactNode;
  /** the global search points at one asset: show it among all and scroll to it */
  focus?: { id: string; n: number } | null;
}

/**
 * «خروجی‌ها» at its core (docs/current/product/product-scope.md): what she made from her truths or sent to another tool, the text that came back,
 * which truths it rests on (the trail) and whether it is still up to date (Context Replay). «به‌روز نیست» comes first, and «فیلترها» (section, label; §۱۰۵) narrows the list before it is grouped.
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
  onThinkAbout,
  onRename,
  onRestoreText,
  missingOf,
  stale,
  changes,
  focus,
  onArchive,
  onDelete,
  onLinkBasis,
  emptyAction,
  emptyDescription,
}) => {
  const { managedEnabled } = useAiStatus();
  // «بخش» and «برچسب» (decisions §۱۰۵): the outputs sort themselves, from the request each came from; here she only narrows the list
  const [section, setSection] = useState(ALL);
  const [label, setLabel] = useState(ALL);
  // a list is for choosing, so each output is a closed row until she opens it; an only output is not a list, so it stands open (§۱۰۴).
  // What she opened or closed herself wins over both
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (!focus) return undefined;
    setSection(ALL); setLabel(ALL); // the one she came for is never hidden behind a filter
    setOpened((o) => ({ ...o, [focus.id]: true }));
    const t = setTimeout(() => { const el = document.getElementById(`asset-${focus.id}`); el?.scrollIntoView({ block: 'start' }); el?.focus({ preventScroll: true }); }, 80);
    return () => clearTimeout(t);
  }, [focus]);

  const all = useMemo(() => byTextAge(deliverables.filter((d) => d.workspaceId === currentWorkspace.id && !d.archivedAt)), [deliverables, currentWorkspace.id]);
  const places = useMemo(() => new Map(all.map((d) => [d.id, outputPlace(d, allContextObjects, nodes)])), [all, allContextObjects, nodes]);
  const filters = useMemo(() => outputFilters([...places.values()], nodes), [places, nodes]);
  // a choice that is no longer there (its last output left, the section is gone) is no filter
  const at = filters.sections.some((x) => x.value === section) ? section : ALL;
  const tagged = filters.labels.some((x) => x.value === label) ? label : ALL;
  const counts = useMemo(() => filterCounts(filters, [...places.values()], at, tagged, nodes), [filters, places, at, tagged, nodes]);
  const live = all.filter((d) => inFilter(places.get(d.id)!, at, tagged, nodes));
  const clearFilters = () => { setSection(ALL); setLabel(ALL); };
  const chips = [
    ...(at !== ALL ? [{ id: 'section', label: filters.sections.find((x) => x.value === at)!.label.trim(), onRemove: () => setSection(ALL) }] : []),
    ...(tagged !== ALL ? [{ id: 'label', label: `برچسب: ${tagged}`, onRemove: () => setLabel(ALL) }] : []),
  ];
  // «the only output» is about the space, not about what a filter leaves: narrowing the list opens nothing by itself
  const isOpen = (id: string) => opened[id] ?? all.length === 1;
  const staleIds = new Set(stale.map((x) => x.deliverableId));
  const staleLive = live.filter((d) => staleIds.has(d.id));
  const rest = live.filter((d) => !staleIds.has(d.id));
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
        onThinkAbout={onThinkAbout}
        onRename={onRename}
        onRestoreText={onRestoreText}
        open={isOpen(del.id)}
        onToggle={() => setOpened((o) => ({ ...o, [del.id]: !isOpen(del.id) }))}
        missing={missingOf?.(del)}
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
      {/* «به‌روز نیست» is a group that needs her, not a second place (root-cause audit «نقش‌کور»): no tabs that read as two
          pages when one is part of the other. It comes first under its own heading, the rest under theirs (iOS Settings, Mail) */}
      {(filters.sections.length > 0 || filters.labels.length > 0) && <>
        <ListFilters slotId="outputs-filter-slot" title="فیلتر خروجی‌ها" active={chips.length} shown={live.length} onClear={clearFilters} testId="outputs">
          <div className="flex flex-col gap-stack-lg">
            {filters.sections.length > 0 && <Select label="کدام بخش؟" value={at} onChange={(e) => setSection(e.target.value)}
              options={[{ value: ALL, label: `همهٔ بخش‌ها (${formatNumber(counts.allSections)})` }, ...counts.sections.map((x) => ({ value: x.value, label: `${x.label} (${formatNumber(x.count)})` }))]} />}
            {filters.labels.length > 0 && <Select label="کدام برچسب؟" value={tagged} onChange={(e) => setLabel(e.target.value)}
              options={[{ value: ALL, label: `همهٔ برچسب‌ها (${formatNumber(counts.allLabels)})` }, ...counts.labels.map((x) => ({ value: x.value, label: `${x.label} (${formatNumber(x.count)})` }))]} />}
          </div>
        </ListFilters>
        <ActiveFilters chips={chips} onClear={clearFilters} testId="outputs" />
      </>}
      {all.length > 0 && live.length === 0 ? (
        <EmptyState kind="filtered" title="با این فیلترها خروجی‌ای نیست" action={<Button variant="secondary" onClick={clearFilters}>پاک کردن فیلترها</Button>} />
      ) : live.length === 0 ? (
        <EmptyState
          figure="outputs"
          title="خروجی‌ای نداری"
          description={emptyDescription ?? 'متنی را که با مبنایت ساخته‌ای این‌جا نگه دار: جواب یک ابزار دیگر یا نوشتهٔ خودت.'}
          action={emptyAction}
        />
      ) : staleLive.length === 0 ? (
        <div className="flex flex-col gap-stack-lg">{live.map((d) => card(d))}</div>
      ) : (
        <>
          <section aria-labelledby="assets-stale" className="flex flex-col gap-stack-md">
            <h2 id="assets-stale" className="title-3 text-text-default">به‌روز نیست ({formatNumber(staleLive.length)})</h2>
            <div className="flex flex-col gap-stack-lg">
              {/* one change can leave several outputs behind: it is said once, above the rows it is about */}
              {staleTogether(staleLive, stale).map((g, _i, all) => g.outputs.length === 1 ? card(g.outputs[0]) : (
                <div key={g.outputs[0].id} className="flex flex-col gap-stack-md" role="group" aria-label={g.reasons.map((r) => r.message).join(' ')} data-testid="stale-together">
                  {/* under «به‌روز نیست (۵)» it must not read as the reason of all five */}
                  <StaleReasons reasons={g.reasons} covers={all.length > 1 ? g.outputs.length : undefined} />
                  <div className="flex flex-col gap-stack-lg">{g.outputs.map((d) => card(d, true))}</div>
                </div>
              ))}
            </div>
          </section>
          {rest.length > 0 && <section aria-labelledby="assets-rest" className="flex flex-col gap-stack-md">
            <h2 id="assets-rest" className="title-3 text-text-default">بقیه ({formatNumber(rest.length)})</h2>
            <div className="flex flex-col gap-stack-lg">{rest.map((d) => card(d))}</div>
          </section>}
        </>
      )}
    </div>
  );
};
