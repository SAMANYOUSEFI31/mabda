/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { reliedOn } from '../../core/assumptions';
import { nowDate } from '../../core/clock';
import { ThoughtKindPicker } from './ThoughtKindPicker';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ContextObject, ContextRelationship, Note, ThoughtKind, TreeNode } from '../../types';
import { effectiveObjects } from '../../core/effectiveContext';
import { THINKING_FA, THOUGHT_KINDS } from '../../core/thoughts';
import { THOUGHT_SPACE_KINDS, closedThoughts, dueTest, thinkingSpace, thoughtTotal } from '../../core/thinkingSpace';
import type { SpaceKind } from '../../core/thinkingSpace';
import { newestWritten } from '../../core/newestWritten';
import { SectionScope } from './SectionScope';
import { scopeWords } from '../../core/place';
import { decisionRuns } from '../../core/decisionOrder';
import type { waitingDecisions } from '../../core/decisionGraph';
import { subtreeIds , labelOf } from '../../core/nodeTree';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { TextBody, Badge, Button, Card, Checkbox, Dialog, EmptyState, IconButton, PageEnd, SegmentedControl, Select, Textarea, formatNumber, Nuqta, useMedia, PHONE, thinkingLabel } from '../../ui';
import { NodePickerField } from '../structure/NodePicker';
import { ThinkingList } from './ThinkingList';
import type { ThoughtActs } from './useThoughtMenu';
import { ACTS } from '../../core/itemActions';
import { ClosedThoughts } from './ClosedThoughts';
import { ActiveFilters, ListFilters } from '../shared/ListFilters';
import { AttentionFilter } from '../shared/AttentionFilter';
import type { Reviews } from '../../core/contextStatus';
import type { AssumptionHandlers } from './AssumptionActions';
import { kindWord } from '../../core/kinds';
import { hasLabel, labelsOf } from '../../core/labels';

interface Props {
  onOptions?: (item: NoteThinkingItem) => void;
  optionTitles?: (item: NoteThinkingItem) => string[];
  thoughts?: NoteThinkingItem[];
  /** the space: a thought's history is asked for by it (a new space with thoughts and no truth yet has no object to read it from) */
  workspaceId?: string;
  objects: ContextObject[];
  /** the notes she wrote as notes (core/noteRecord.ts): the row a thought is kept in is not one */
  notes: Note[];
  nodes: TreeNode[];
  relationships?: ContextRelationship[];
  /** only that section (and below, unless `own`) */
  nodeId?: string;
  /** on that section's own page the section is the page, not a filter: nothing here takes it off, and this is the way to the whole space's list */
  onWhole?: () => void;
  /** with `nodeId`: that section alone («فقط همین بخش», what its own counter counted); default its whole sub-tree */
  own?: boolean;
  onOwnChange?: (own: boolean) => void;
  onNodeChange: (nodeId: string | undefined) => void;
  /** the empty space's one action: open «افزودن» on «فکر» (in this section when one is picked) */
  onNewThought?: () => void;
  /** what the list is narrowed to, held by the page so a look at the notes or the canvas and back does not lose it: the kinds ticked
   *  (none = every thought) and the label */
  kinds: SpaceKind[];
  onKindsChange: (kinds: SpaceKind[]) => void;
  label: string;
  /** «خواندن با هم» of the label that is on */
  onRead: (label: string) => void;
  onLabelChange: (label: string) => void;
  /** the closed thoughts are shown in the place of the open ones */
  closedOpen: boolean;
  onClosedOpenChange: (open: boolean) => void;
  /** only the ones whose review day has come (§۱۰۹, §۱۲۴): it narrows the list, it is not a kind */
  dueOnly: boolean;
  onDueOnlyChange: (on: boolean) => void;
  onToKnowledge: (item: NoteThinkingItem, type: ContextObject['type']) => Promise<void>;
  /** what the «⋯» of a thought does (useThoughtMenu.tsx) */
  acts: ThoughtActs;
  /** what waits, open decisions included, in the steps its relations give (decisionGraph.waitingDecisions) */
  order?: ReturnType<typeof waitingDecisions>;
  onReopen: (item: NoteThinkingItem) => Promise<void>;
  onSynthesizeThought?: (parentIds: string[], nodeId: string, kind: ThoughtKind | null, text: string) => Promise<boolean>;
  onOpenObject: (o: ContextObject) => void;
  /** which items of «مبنا» are «قدیمی» today: a closed question says it about its answer (§۱۷۲) */
  reviews: Reviews;
  /** an assumption: «رویش کار می‌کنم» and its review, in «فکر» (decisions §۵۸) */
  assumption?: AssumptionHandlers;
}

type ListKind = Exclude<SpaceKind, 'waiting'>;
/** the one facet of the list, the kind of a thought; several at once (OR), none = all. Every choice only takes rows away from the list
 *  as it stands (§۱۲۵): the notes are a view of their own and the closed thoughts are under the list, so neither is a choice here */
const KINDS: Array<{ id: ListKind; label: string }> = [
  { id: 'idea', label: 'ایده' }, { id: 'question', label: 'سؤال' }, { id: 'assumption', label: 'فرض' }, { id: 'open_decision', label: 'تصمیم باز' },
  { id: 'untyped', label: 'بدون نوع' },
];

/**
 * «فضای فکر»: one place for everything that is not truth yet. Truth stays clean; a thought becomes knowledge by a yes
 * (a status change, not a move): فکر ← پیشنهادی ← تأییدشده. «منتظر تصمیم تو» is on top: it is a passage, not a place.
 */
export const ThinkingSpace: React.FC<Props> = (p) => {
  // every kind at once is no filter (there is nothing else here since §۸۳); «منتظر تو» is Home's
  const kinds = useMemo(() => { const t = p.kinds.filter((k): k is ListKind => k !== 'waiting'); return KINDS.every((k) => t.includes(k.id)) ? [] : t; }, [p.kinds]);
  const kind = kinds.length ? kinds.join() : 'all'; // a key: what is chosen, for the effects and the empty state
  const toggleKind = (k: ListKind) => p.onKindsChange(kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k]);
  const [anchorsOpen, setAnchorsOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  // selecting is not a mode (§۵۴ ۱۵): each open thought has its own box, and the actions appear once one is ticked
  const selectMode = selectedIds.length > 0;
  const [synthesis, setSynthesis] = useState<{ text: string; kind: ThoughtKind | null; nodeId: string } | null>(null);
  const [synthesisBusy, setSynthesisBusy] = useState(false);
  // «برچسب» (§۱۰۵): narrowed before anything is counted, so the counts of the kinds say what will be shown
  const { label, onLabelChange: setLabel } = p;
  const labelNames = useMemo(() => labelsOf((p.thoughts ?? []).filter((t) => t.status !== 'resolved')), [p.thoughts]);
  const pool = useMemo(() => (label ? p.thoughts?.filter((t) => hasLabel(t, label)) : p.thoughts), [p.thoughts, label]);
  const view = useMemo(() => thinkingSpace({ objects: p.objects, notes: p.notes, thoughts: pool, nodes: p.nodes, relationships: p.relationships }, { kinds: kinds.length ? kinds : THOUGHT_SPACE_KINDS, nodeId: p.nodeId, own: p.own }), [p.objects, p.notes, pool, p.nodes, p.relationships, kinds, p.nodeId, p.own]);
  const { dueOnly, onDueOnlyChange: setDueOnly } = p;
  const due = useMemo(() => view.thoughts.filter(dueTest()), [view.thoughts]);
  const closed = useMemo(() => closedThoughts({ thoughts: pool, objects: p.objects, nodes: p.nodes }, { nodeId: p.nodeId, own: p.own, kinds }), [kinds, pool, p.objects, p.nodes, p.nodeId, p.own]);
  // the open ones and the closed ones are two lists in one place (§۱۲۵): a press on the other's name goes there, and the same filters hold in both
  const onClosed = p.closedOpen && closed.length > 0;
  useEffect(() => { if (p.closedOpen && !closed.length) p.onClosedOpenChange(false); }, [p.closedOpen, closed.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const narrowed = dueOnly && due.length > 0 && !onClosed;
  // the open decisions that rest on each other stand together, in their order (§۱۱۴), and what waits for something elsewhere comes last
  // the newest written first (§۱۷۶), as the notes are
  const listed = useMemo(() => newestWritten(narrowed ? due : view.thoughts), [narrowed, due, view.thoughts]);
  const runs = useMemo(() => decisionRuns(listed.flatMap((t) => (t.id ? [t.id] : [])), p.order ?? { stages: [] }), [listed, p.order]);
  const shownThoughts = useMemo(() => { const at = new Map(runs.order.map((id, i) => [id, i])); return [...listed].sort((a, b) => (at.get(a.id ?? '') ?? at.size) - (at.get(b.id ?? '') ?? at.size)); }, [listed, runs]);
  const toClosed = !narrowed && closed.length > 0 && <Button size="sm" variant="ghost" iconEnd="ChevronLeft" data-testid="thinking-to-closed" onClick={() => p.onClosedOpenChange(true)}>{`فکرهای بسته (${formatNumber(closed.length)})`}</Button>;
  const selectedThoughts = shownThoughts.filter((t) => !!t.id && selectedIds.includes(t.id));
  const selectedThoughtIds = selectedThoughts.flatMap((t) => t.id ? [t.id] : []);
  /** the server takes at most 12 thoughts in one request (server/db/aiRequests.ts) */
  const tooMany = selectedThoughts.length > 12;
  const selectableCount = shownThoughts.filter((t) => !!t.id).length;
  const truthAnchors = useMemo(() => {
    if (!p.nodeId) return [];
    const anchors = new Map<string, ContextObject>();
    for (const id of p.own ? [p.nodeId] : subtreeIds(p.nodes, p.nodeId)) {
      for (const o of effectiveObjects(id, p.objects, p.nodes, p.relationships ?? [], nowDate())) {
        if (o.status === 'Confirmed') anchors.set(o.id, o);
      }
    }
    return [...anchors.values()];
  }, [p.nodeId, p.own, p.objects, p.nodes, p.relationships]);
  useEffect(() => { setSelectedIds([]); setAnchorsOpen(false); }, [kind, p.nodeId, p.own, label, narrowed, onClosed]);
  const toggleSelection = (id: string, selected: boolean) => setSelectedIds((ids) => selected ? [...new Set([...ids, id])] : ids.filter((x) => x !== id));
  const startSynthesis = () => {
    if (selectedThoughts.length < 2) return;
    setSynthesis({ text: '', kind: null, nodeId: p.nodeId ?? selectedThoughts[0].nodeId });
  };
  const saveSynthesis = async () => {
    if (!synthesis || !p.onSynthesizeThought || selectedThoughts.length < 2 || !synthesis.text.trim()) return;
    setSynthesisBusy(true);
    try {
      if (await p.onSynthesizeThought(selectedThoughtIds, synthesis.nodeId, synthesis.kind, synthesis.text.trim())) {
        setSynthesis(null);
        setSelectedIds([]);
      }
    } finally { setSynthesisBusy(false); }
  };
  const nodeLabel = (id: string) => labelOf(p.nodes, id, '');
  const empty = shownThoughts.length === 0;
  const nothingYet = !(p.thoughts ?? []).length;
  /** on a section's page, with no filter on: this branch itself has none */
  const nothingHere = !!p.onWhole && empty && kind === 'all' && !label && !narrowed;
  const clearFilters = () => { p.onKindsChange([]); setLabel(''); setDueOnly(false); if (!p.onWhole) p.onNodeChange(undefined); };
  // a kind with nothing in it is not offered (decisions §۳۰); a chosen one stays even at zero, so she can see where she is
  const offered = KINDS.filter((c) => kinds.includes(c.id) || view.counts[c.id] > 0);

  const phone = useMedia(PHONE);
  const relied = selectedThoughts.some(reliedOn);
  const why = relied ? 'فرضی که رویش کار می‌کنی کنار گذاشته نمی‌شود؛ با بازبینی‌اش بسته می‌شود' : tooMany ? `برای ابزار دیگر تا ${formatNumber(12)} فکر` : selectedThoughts.length < 2 ? 'برای ترکیب، یکی دیگر هم انتخاب کن' : '';
  const clearPicked = <IconButton icon="X" label="لغو انتخاب" size="sm" onClick={() => setSelectedIds([])} />;
  const [leaving, setLeaving] = useState(false);
  const setAside = async () => {
    setLeaving(true);
    try { if (await p.acts.onSetAside(selectedThoughts)) setSelectedIds([]); } finally { setLeaving(false); }
  };
  const chips = [
    ...kinds.map((k) => ({ id: k, label: KINDS.find((c) => c.id === k)?.label ?? k, onRemove: () => toggleKind(k) })),
    ...(p.nodeId !== undefined && !p.onWhole ? [{ id: 'node', label: p.nodeId ? scopeWords(p.nodes, p.nodeId, p.own) : 'بی‌بخش', onRemove: () => p.onNodeChange(undefined) }] : []),
    ...(label ? [{ id: 'label', label: `برچسب: ${label}`, onRemove: () => setLabel('') }] : []),
  ];
  const facets = (
    <div className="flex flex-col gap-stack-lg">
      {offered.length > 0 && <fieldset className="flex flex-col gap-stack-sm">
        <legend className="label mb-stack-sm text-text-default">کدام نوع فکر؟</legend>
        {offered.map((c) => <Checkbox key={c.id} label={`${c.label} (${formatNumber(view.counts[c.id])})`} checked={kinds.includes(c.id)} onChange={() => toggleKind(c.id)} />)}
      </fieldset>}
      {!p.onWhole && <SectionScope nodes={p.nodes} nodeId={p.nodeId} own={p.own} unsectioned={pool?.some((t) => !t.nodeId)} onNodeChange={p.onNodeChange} onOwnChange={p.onOwnChange} />}
      {(labelNames.length > 0 || label) && <Select label="کدام برچسب؟" value={label} onChange={(e) => setLabel(e.target.value)} options={[{ value: '', label: 'همهٔ برچسب‌ها' }, ...[...new Set([...labelNames, ...(label ? [label] : [])])].map((l) => ({ value: l, label: l }))]} />}
    </div>
  );
  // under the heading it narrows; with nothing left under it, on its own: the way back
  const attention = !onClosed && <AttentionFilter of="thoughts" count={due.length} on={narrowed} onToggle={() => setDueOnly(!narrowed)} testId="thinking-due" />;
  return (
    // the list fills the page frame, like every page's content (decisions §۵۳ ۹): a 680 column at the start of a wide frame left
    // the other half of the page empty and the page lopsided (the user, round 4). The reading measure belongs to blocks of running
    // text, not to a list of short rows and side-by-side pairs. Its filters are the title row's «فیلترها (n)»
    <div className="flex flex-col gap-stack-lg" data-testid="thinking-space">
      {/* a space with no thought at all: no filters to choose from yet, only the empty state and its one action */}
      {/* the filters are filters (round 3, «نقش‌کور»): one facet «what» with several at once (OR, faceted search, NN/g) and the
          section (AND), behind ONE control in the title's row, «فیلترها (n)», at every width (round 4, the user on a computer: the
          wide margin column was a second way to the same thing, and a facet column is for catalogues with many facets, not six).
          It opens the facets in a sheet with the live count (iOS Mail and Files; Android Gmail; Divar, Digikala on a phone). What
          waits for her is the first group of the list under its own heading, so no «منتظر تو» shortcut beside it */}
      {!nothingYet && !(p.onWhole && nothingHere) && <ListFilters slotId="thinking-filter-slot" title="فیلتر فکرها" active={chips.length + (narrowed ? 1 : 0)} shown={onClosed ? closed.length : shownThoughts.length} onClear={clearFilters} testId="thinking">{facets}</ListFilters>}

      <div className="flex flex-col gap-stack-lg">
      {/* arriving from «خانه» with two kinds chosen, a count on the title's button was the only sign that the other thoughts were hidden */}
      {!nothingYet && <ActiveFilters chips={chips} onClear={clearFilters} testId="thinking" onRead={label ? () => p.onRead(label) : undefined} />}
      {!shownThoughts.length && attention}
      {empty && !onClosed && (nothingHere
        // «nothing in this branch» is not «nothing at all»: it says which, with the way to the whole space
        ? <EmptyState title="در این بخش فکر بازی نیست" action={<span className="flex flex-wrap items-center gap-inline-sm">{p.onNewThought && <Button variant="secondary" iconStart="Plus" onClick={p.onNewThought}>افزودن فکر</Button>}{!nothingYet && <Button variant="ghost" onClick={p.onWhole}>فکرهای کل فضا</Button>}</span>} />
        : nothingYet || (kind === 'all' && p.nodeId === undefined && !label)
        ? <EmptyState figure="thinking" title="فکری این‌جا نیست" description="ایده، سؤال یا هر چیزی که هنوز از آن مطمئن نیستی را این‌جا بنویس." action={p.onNewThought && <Button variant="secondary" iconStart="Plus" onClick={p.onNewThought}>افزودن فکر</Button>} />
        : <EmptyState kind="filtered" title={p.nodeId && kind === 'all' && !label ? 'در این بخش فکری نیست' : 'با این فیلتر فکری نیست'} action={<Button variant="secondary" onClick={clearFilters}>پاک کردن فیلترها</Button>} />)}

      {empty && !onClosed && toClosed && <div className="flex justify-center">{toClosed}</div>}

      {shownThoughts.length > 0 && !onClosed && (
        <section className="flex flex-col gap-stack-sm" aria-label="فکرهای باز">
          <div className="flex min-h-control-sm items-center justify-between gap-inline-sm"><h2 className="title-3 text-text-default">فکرهای باز ({formatNumber(shownThoughts.length)})</h2>{toClosed}</div>
          {attention}
          {selectMode && selectedThoughts.length > 0 && (
            <Card padding="none" className="think-bar flex flex-wrap items-center gap-inline-sm p-inset-sm shadow-overlay" aria-label="کار با فکرهای انتخاب‌شده">
              {/* the count, the three things to do, and a way out. All are on the bar itself (one was under ⋯, and with one thought it was the only
                  thing that worked). One row; on a phone two, the acts in a row of their own with their short names, so none is cut (§۱۷۵) */}
              <span className="body-sm min-w-space-0 flex-1 text-text-subtle">{`${formatNumber(selectedThoughts.length)} فکر انتخاب شده`}{why ? `؛ ${why}` : ''}</span>
              {phone && clearPicked}
              <div className={phone ? 'flex basis-full gap-inline-sm' : 'contents'}>
                <Button size="sm" variant="secondary" iconStart={phone ? undefined : 'Combine'} disabled={selectedThoughts.length < 2} aria-label={phone ? 'ساخت فکر ترکیبی' : undefined} onClick={startSynthesis}>{phone ? 'ترکیب' : 'ساخت فکر ترکیبی'}</Button>
                <Button size="sm" variant="secondary" iconStart={phone ? undefined : 'PackageOpen'} disabled={tooMany} aria-label={phone ? 'درخواست برای ابزار دیگر' : undefined} onClick={() => p.acts.onThinkWithAi(selectedThoughtIds)}>{phone ? 'ابزار دیگر' : ACTS.request.label}</Button>
                <Button size="sm" variant="secondary" iconStart={phone ? undefined : ACTS.setAside.icon} disabled={relied} loading={leaving} onClick={() => void setAside()}>{ACTS.setAside.label}</Button>
              </div>
              {!phone && clearPicked}
            </Card>
          )}
          <ThinkingList
            items={shownThoughts}
            objects={p.objects}
            nodes={p.nodes}
            onConvert={p.onToKnowledge}
            acts={p.acts}
            onOptions={p.onOptions}
            optionTitles={p.optionTitles}
            selectedIds={selectedIds}
            onToggleSelection={selectableCount > 0 ? toggleSelection : undefined}
            assumption={p.assumption}
            runs={runs}
            day
          />
        </section>
      )}

      {/* where a thought goes when it leaves the list. It was a choice of the filter, and pressing it ADDED rows nobody could see were missing; at the
          end of a long list nobody would find it (§۱۲۵): its name stands beside the open ones' name, and the way back in the same spot */}
      {onClosed && (
        <section className="flex flex-col gap-stack-sm" aria-label="فکرهای بسته" data-testid="thinking-closed">
          <div className="flex items-center justify-between gap-inline-sm">
            <h2 className="title-3 text-text-default">فکرهای بسته ({formatNumber(closed.length)})</h2>
            <Button size="sm" variant="ghost" iconEnd="ChevronLeft" data-testid="thinking-to-open" onClick={() => p.onClosedOpenChange(false)}>{empty ? 'فکرهای باز' : `فکرهای باز (${formatNumber(shownThoughts.length)})`}</Button>
          </div>
          <ClosedThoughts items={closed} objects={p.objects} reviews={p.reviews} workspaceId={p.workspaceId ?? p.objects[0]?.workspaceId ?? ''} optionTitles={p.optionTitles} sectionName={nodeLabel} onOpenObject={p.onOpenObject} onReopen={p.onReopen} />
        </section>
      )}

      {/* the section's truth, for reference only: it is NOT part of «فکر», so it is not counted in the chips, sits after the lists
          and stays folded until asked for (with «همهٔ بخش‌ها» it would be the whole source, so it is offered for one section only) */}
      {!onClosed && p.nodeId && kind === 'all' && !label && truthAnchors.length > 0 && (
        <section className="flex flex-col gap-stack-sm border-t border-border-subtle pt-stack-md" aria-label="مبنای این بخش، برای مرجع">
          <div>
            <Button size="sm" variant="ghost" iconEnd={anchorsOpen ? 'ChevronUp' : 'ChevronDown'} aria-expanded={anchorsOpen} aria-controls="thinking-anchors" onClick={() => setAnchorsOpen((v) => !v)}>
              مبنای این بخش، برای مرجع ({formatNumber(truthAnchors.length)})
            </Button>
          </div>
          {anchorsOpen && <div id="thinking-anchors" className="flex flex-col gap-stack-sm">
            <p className="body-sm text-text-subtle">مبنای این بخش و آنچه از بالا به آن می‌رسد، فقط برای این‌که موقع فکر کردن دم دستت باشد.</p>
            <ul className="flex flex-col gap-stack-xs">
              {truthAnchors.map((o) => (
                <li key={o.id}>
                  <Card padding="md" knowledge="truth" onClick={() => p.onOpenObject(o)} className="flex flex-col gap-stack-xs">
                    <span className="headline text-text-default">{o.title}</span>
                    <TextBody text={o.content} />
                    <span className="body-sm text-text-subtle">{kindWord(o.type)}{o.nodeId !== p.nodeId ? `، از بخش «${nodeLabel(o.nodeId)}»` : ''}</span>
                  </Card>
                </li>
              ))}
            </ul>
            {truthAnchors.length > 8 && <p className="caption text-text-subtle">۸ مورد نخست از {formatNumber(truthAnchors.length)} مورد مؤثر نمایش داده شده‌اند.</p>}
          </div>}
        </section>
      )}
      </div>
      <PageEnd figure="thinking" whole={!p.onWhole && !chips.length && !narrowed} />
      {synthesis && (
        <Dialog
          open
          onClose={synthesisBusy ? undefined : () => setSynthesis(null)}
          dirty={Boolean(synthesis.text.trim())}
          size="md"
          title="ساخت فکر ترکیبی"
          description={`یک نتیجهٔ تازه بنویس. ${formatNumber(selectedThoughts.length)} فکر قبلی دست نمی‌خورند و به این فکر تازه وصل می‌مانند.`}
          footer={<><Button variant="ghost" data-cancel disabled={synthesisBusy} onClick={() => setSynthesis(null)}>انصراف</Button><Button variant="primary" loading={synthesisBusy} disabled={!synthesis.text.trim()} onClick={() => void saveSynthesis()}>ساخت فکر تازه</Button></>}
        >
          <div className="flex flex-col gap-stack-md">
            {selectedThoughts.length > 0 && (
              <ul className="flex max-h-overlay-xs flex-col gap-stack-xs overflow-y-auto rounded-control-sm border border-border-subtle bg-surface-sunken p-inset-sm" aria-label="فکرهای انتخاب‌شده">
                {selectedThoughts.map((t) => (
                  <li key={t.key} className="body-sm whitespace-pre-wrap text-text-default">
                    <span className="caption text-text-subtle">{thinkingLabel(t.kind)}{t.nodeId ? ` (${nodeLabel(t.nodeId)})` : ''}: </span>{t.text}
                  </li>
                ))}
              </ul>
            )}
            <Textarea label="نتیجهٔ تازه" rows={4} value={synthesis.text} onChange={(e) => setSynthesis({ ...synthesis, text: e.target.value })} />
            <ThoughtKindPicker value={synthesis.kind} onChange={(kind) => setSynthesis({ ...synthesis, kind })} />
            <NodePickerField label="بخش فکر تازه" nodes={p.nodes} value={synthesis.nodeId} onChange={(v) => setSynthesis({ ...synthesis, nodeId: v })} onCreate={p.acts.onCreateSection} />
          </div>
        </Dialog>
      )}
    </div>
  );
};
