/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AboutTarget } from '../../core/thoughtAbout';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ContextObject, ContextRelationship, Note, ThoughtKind, TreeNode } from '../../types';
import { effectiveObjects } from '../../core/effectiveContext';
import { THINKING_FA, THOUGHT_KINDS } from '../../core/thoughts';
import { THOUGHT_SPACE_KINDS, thinkingSpace } from '../../core/thinkingSpace';
import type { SpaceKind } from '../../core/thinkingSpace';
import { subtreeIds , labelOf } from '../../core/nodeTree';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { TextBody, Badge, Button, Card, Checkbox, Dialog, EmptyState, IconButton, SegmentedControl,  Textarea, formatNumber, Nuqta, TYPE_META, Popover, useMedia, PHONE, Tag } from '../../ui';
import { NodePickerField } from '../structure/NodePicker';
import { ThinkingList } from './ThinkingList';
import type { AssumptionHandlers } from './AssumptionActions';

interface Props {
  /** what heads the reading column (the scope chip) */
  lead?: React.ReactNode;
  onOptions?: (item: NoteThinkingItem) => void;
  optionCount?: (item: NoteThinkingItem) => number;
  optionTitles?: (item: NoteThinkingItem) => string[];
  thoughts?: NoteThinkingItem[];
  /** the space: a thought's history is asked for by it (a new space with thoughts and no truth yet has no object to read it from) */
  workspaceId?: string;
  objects: ContextObject[];
  notes: Note[];
  nodes: TreeNode[];
  relationships?: ContextRelationship[];
  /** open from a node's counter: only that node (and below) */
  nodeId?: string;
  /** with `nodeId`: that section alone («فقط همین بخش», what its own counter counted); default its whole sub-tree */
  own?: boolean;
  onOwnChange?: (own: boolean) => void;
  onNodeChange: (nodeId: string | undefined) => void;
  /** the empty space's one action: open «افزودن» on «فکر» (in this section when one is picked) */
  onNewThought?: () => void;
  /** the kinds to tick when «فکر» is opened from a count that names one (a new object = apply again) */
  presetKinds?: { kinds: SpaceKind[] };
  /** the preset was applied: the page forgets it, so a later visit (the bar's «فکر») starts unfiltered as before */
  onPresetUsed?: () => void;
  /** «دیدن این بخش در حقیقت»: the thought's section, in the truth */
  onGoToNode?: (nodeId: string) => void;
  /** a thought becomes a SECTION of the tree */
  onToSection?: (item: NoteThinkingItem) => void;
  onToKnowledge: (item: NoteThinkingItem, type: ContextObject['type']) => Promise<void>;
  onReviseThought?: (item: NoteThinkingItem, text: string, kind: ThoughtKind, about?: AboutTarget[], nodeId?: string) => Promise<boolean>;
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
  onDeriveThought?: (item: NoteThinkingItem, text: string, kind: ThoughtKind) => Promise<boolean>;
  onSetAside?: (item: NoteThinkingItem) => void;
  onSynthesizeThought?: (parentIds: string[], nodeId: string, kind: ThoughtKind, text: string) => Promise<boolean>;
  onThinkWithAi?: (thoughtIds: string[]) => void;
  onOpenObject: (o: ContextObject) => void;
  /** an assumption: «رویش کار می‌کنم» and its review, in «فکر» (decisions.md §۵۸) */
  assumption?: AssumptionHandlers;
}

/** what the list holds, one facet: the decisions waiting for her and the four kinds of thought. Several at once (OR), none = all */
const KINDS: Array<{ id: SpaceKind; label: string }> = [
  { id: 'idea', label: 'ایده' }, { id: 'question', label: 'سؤال' }, { id: 'assumption', label: 'فرض' }, { id: 'open_decision', label: 'تصمیم باز' },
];

/**
 * «فضای فکر»: one place for everything that is not truth yet. Truth stays clean; a thought becomes knowledge by a yes
 * (a status change, not a move): فکر ← پیشنهادی ← تأییدشده. «منتظر تصمیم تو» is on top: it is a passage, not a place.
 */
export const ThinkingSpace: React.FC<Props> = (p) => {
  // a count that names kinds opens the list already filtered: the first frame showed everything and the rest faded out after it
  // the four kinds of thought at once are no filter at all (there is nothing else here since §۸۳); «منتظر تو» is Home's
  const norm = (ks: SpaceKind[]): SpaceKind[] => { const t: SpaceKind[] = ks.filter((k) => k !== 'waiting'); return THOUGHT_SPACE_KINDS.every((k) => t.includes(k)) ? [] : t; };
  const [kinds, setKinds] = useState<SpaceKind[]>(() => norm(p.presetKinds?.kinds ?? []));
  const kind = kinds.length ? kinds.join() : 'all'; // a key: what is chosen, for the effects and the empty state
  useEffect(() => { if (p.presetKinds) { setKinds(norm(p.presetKinds.kinds)); p.onPresetUsed?.(); } }, [p.presetKinds]);
  const toggleKind = (k: SpaceKind) => setKinds((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));
  const [filtersOpen, setFiltersOpen] = useState(false);
  // the page's title row holds the filter button (PageHead `tools`); the slot is there once the head is on screen
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { setSlot(document.getElementById('thinking-filter-slot')); }, []);
  const [anchorsOpen, setAnchorsOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  // selecting is not a mode (§۵۴ ۱۵): each open thought has its own box, and the actions appear once one is ticked
  const selectMode = selectedIds.length > 0;
  const [synthesis, setSynthesis] = useState<{ text: string; kind: ThoughtKind; nodeId: string } | null>(null);
  const [synthesisBusy, setSynthesisBusy] = useState(false);
  // §۸۳: «فکر» holds her own thoughts only; what waits for a decision is decided on Home («منتظر تو»). With no kind ticked it
  // is every kind of thought, never «منتظر تو»; a due assumption is listed here with the other assumptions
  const view = useMemo(() => thinkingSpace({ objects: p.objects, notes: p.notes, thoughts: p.thoughts, nodes: p.nodes, relationships: p.relationships }, { kinds: kinds.length ? kinds.filter((k) => k !== 'waiting') : THOUGHT_SPACE_KINDS, nodeId: p.nodeId, own: p.own }), [p.objects, p.notes, p.thoughts, p.nodes, p.relationships, kinds, p.nodeId, p.own]);
  const selectedThoughts = view.thoughts.filter((t) => !!t.id && selectedIds.includes(t.id));
  const selectedThoughtIds = selectedThoughts.flatMap((t) => t.id ? [t.id] : []);
  /** the server takes at most 12 thoughts in one request (server/db/aiRequests.ts) */
  const tooMany = selectedThoughts.length > 12;
  const selectableCount = view.thoughts.filter((t) => !!t.id).length;
  const truthAnchors = useMemo(() => {
    if (!p.nodeId) return [];
    const anchors = new Map<string, ContextObject>();
    for (const id of p.own ? [p.nodeId] : subtreeIds(p.nodes, p.nodeId)) {
      for (const o of effectiveObjects(id, p.objects, p.nodes, p.relationships ?? [], new Date())) {
        if (o.status === 'Confirmed') anchors.set(o.id, o);
      }
    }
    return [...anchors.values()];
  }, [p.nodeId, p.own, p.objects, p.nodes, p.relationships]);
  useEffect(() => { setSelectedIds([]); setAnchorsOpen(false); }, [kind, p.nodeId, p.own]);
  const toggleSelection = (id: string, selected: boolean) => setSelectedIds((ids) => selected ? [...new Set([...ids, id])] : ids.filter((x) => x !== id));
  const startSynthesis = () => {
    if (selectedThoughts.length < 2) return;
    setSynthesis({ text: '', kind: 'idea', nodeId: p.nodeId ?? selectedThoughts[0].nodeId });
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
  // the section filter says its reach in its own words when the section has sub-sections: «فقط X» or «X و زیربخش‌ها» (a count that
  // opened «فقط همین بخش» and a menu's «فکر کردن» that opened the whole branch must not look the same)
  const hasSubs = !!p.nodeId && p.nodes.some((n) => n.parentId === p.nodeId);
  const scopeLabel = (id: string) => (hasSubs ? (p.own ? `فقط ${nodeLabel(id)}` : `${nodeLabel(id)} و زیربخش‌ها`) : nodeLabel(id));
  const empty = view.thoughts.length === 0;
  const nothingYet = !p.nodeId && THOUGHT_SPACE_KINDS.every((k) => !view.counts[k]);
  const count = (k: SpaceKind) => view.counts[k];
  const shownCount = view.thoughts.length;
  const activeFilters = kinds.length + (p.nodeId ? 1 : 0);
  const allThoughtKinds = kinds.length === THOUGHT_SPACE_KINDS.length && THOUGHT_SPACE_KINDS.every((k) => kinds.includes(k));
  const clearFilters = () => { setKinds([]); p.onNodeChange(undefined); };
  // a kind with nothing in it is not offered (decisions.md §۳۰); a chosen one stays even at zero, so she can see where she is
  const offered = KINDS.filter((c) => kinds.includes(c.id) || count(c.id) > 0);

  const phone = useMedia(PHONE);
  // the button counts the filters the way the chips show them (all four kinds of thought are one: «فکرهای باز»)
  const filterCount = allThoughtKinds ? 1 + (p.nodeId ? 1 : 0) : activeFilters;
  const filterLabel = filterCount ? `فیلترها (${formatNumber(filterCount)})` : 'فیلترها';
  const facets = (
    <div className="flex flex-col gap-stack-lg">
      <fieldset className="flex flex-col gap-stack-sm">
        <legend className="label mb-stack-sm text-text-default">چه چیزی؟</legend>
        {offered.map((c) => <Checkbox key={c.id} label={`${c.label} (${formatNumber(count(c.id))})`} checked={kinds.includes(c.id)} onChange={() => toggleKind(c.id)} />)}
      </fieldset>
      <NodePickerField label="کدام بخش؟" nodes={p.nodes} value={p.nodeId ?? ''} onChange={(v) => p.onNodeChange(v || undefined)} extra={[{ value: '', label: 'همهٔ بخش‌ها' }]} />
      {hasSubs && p.onOwnChange && <Checkbox label="با زیربخش‌ها" checked={!p.own} onChange={(e) => p.onOwnChange!(!e.target.checked)} />}
    </div>
  );
  return (
    // the list fills the page frame, like every page's content (decisions.md §۵۳ ۹): a 680 column at the start of a wide frame left
    // the other half of the page empty and the page lopsided (the user, round 4). The reading measure belongs to blocks of running
    // text, not to a list of short rows and side-by-side pairs. Its filters are the title row's «فیلترها (n)»
    <div className="flex flex-col gap-stack-lg" data-testid="thinking-space">
      {/* a space with no thought at all: no filters to choose from yet, only the empty state and its one action */}
      {/* the filters are filters (round 3, «نقش‌کور»): one facet «what» with several at once (OR, faceted search, NN/g) and the
          section (AND), behind ONE control in the title's row, «فیلترها (n)», at every width (round 4, the user on a computer: the
          wide margin column was a second way to the same thing, and a facet column is for catalogues with many facets, not six).
          It opens the facets in a sheet with the live count (iOS Mail and Files; Android Gmail; Divar, Digikala on a phone). What
          waits for her is the first group of the list under its own heading, so no «منتظر تو» shortcut beside it */}
      {!nothingYet && <>
        {/* the same facets in the place that fits the device: a phone gets a sheet with the live count and «نمایش N مورد» (iOS
            Mail, Android Gmail, Divar); a tablet or a computer gets a panel held against the button (Gmail's and Linear's filter
            menus): no full-height sheet for six checkboxes, the list stays in view and changes as she ticks (round 4) */}
        {slot && createPortal(phone
          ? <Button size="sm" variant={activeFilters ? 'secondary' : 'ghost'} iconStart="Filter" aria-haspopup="dialog" data-testid="thinking-filter-button" onClick={() => setFiltersOpen(true)}>{filterLabel}</Button>
          : <Popover label="فیلتر فکرها" align="end" trigger={<Button size="sm" variant={activeFilters ? 'secondary' : 'ghost'} iconStart="Filter" data-testid="thinking-filter-button">{filterLabel}</Button>}>
              <div className="flex w-overlay-xs max-w-full flex-col gap-stack-lg p-inset-lg">{facets}
                <div className="flex items-center justify-between gap-inline-sm border-t border-border-subtle pt-inset-sm">
                  <span className="body-sm text-text-subtle" aria-live="polite">{formatNumber(shownCount)} مورد</span>
                  {activeFilters > 0 && <Button size="sm" variant="ghost" onClick={clearFilters}>پاک کردن فیلترها</Button>}
                </div>
              </div>
            </Popover>, slot)}
        {phone && <Dialog open={filtersOpen} onClose={() => setFiltersOpen(false)} side size="md" title="فیلتر فکرها"
          footer={<><Button variant="primary" onClick={() => setFiltersOpen(false)}>{`نمایش ${formatNumber(shownCount)} مورد`}</Button>{activeFilters > 0 && <Button variant="ghost" onClick={clearFilters}>پاک کردن فیلترها</Button>}</>}>
          {facets}
        </Dialog>}
      </>}

      <div className="flex flex-col gap-stack-lg">
      {/* what is filtered stays in sight above the list it narrows, each one removable on its own (Material filter chips, Gmail's
          search chips): arriving from «خانه» with two kinds chosen, a count on the title's button was the only sign that the
          other thoughts were hidden, not gone (Nielsen 1) */}
      {!nothingYet && activeFilters > 0 && (
        <div className="flex flex-wrap items-center gap-inline-xs" role="group" aria-label="فیلترهای فعال" data-testid="thinking-active-filters">
          {/* all four kinds of thought (Home's «N فکر باز») read as one filter, «everything but what waits», not four chips */}
          {allThoughtKinds
            ? <Tag onRemove={() => setKinds([])} removeLabel="برداشتن فیلتر">فکرهای باز</Tag>
            : kinds.map((k) => <Tag key={k} onRemove={() => toggleKind(k)} removeLabel="برداشتن فیلتر">{KINDS.find((c) => c.id === k)?.label ?? k}</Tag>)}
          {p.nodeId && <Tag onRemove={() => p.onNodeChange(undefined)} removeLabel="برداشتن فیلتر">{scopeLabel(p.nodeId)}</Tag>}
          {filterCount > 1 && <Button size="sm" variant="ghost" onClick={clearFilters}>پاک کردن فیلترها</Button>}
        </div>
      )}
      {p.lead}
      {empty && (nothingYet || (kind === 'all' && !p.nodeId)
        ? <EmptyState title="اینجا هنوز فکری نیست" description="ایده، سؤال یا هر چیزی که هنوز از آن مطمئن نیستی را این‌جا بنویس." action={p.onNewThought && <Button variant="secondary" iconStart="Plus" onClick={p.onNewThought}>افزودن فکر</Button>} />
        : empty && <EmptyState kind="filtered" title={kind === 'all' ? 'در این بخش فکری نیست' : 'با این فیلتر فکری نیست'} action={<Button variant="secondary" onClick={clearFilters}>پاک کردن فیلترها</Button>} />)}

      {view.thoughts.length > 0 && (
        <section className="flex flex-col gap-stack-sm" aria-label="فکرهای باز">
          <h2 className="title-3 text-text-default">فکرهای باز ({formatNumber(view.thoughts.length)})</h2>
          {selectMode && selectedThoughts.length > 0 && (
            <Card padding="none" className="think-bar flex items-center gap-inline-sm p-inset-sm shadow-overlay" aria-label="کار با فکرهای انتخاب‌شده">
              {/* one row at every width (a phone too): the count, the two things to do, and a way out. «درخواست برای ابزار دیگر» is on the bar
                  itself (it was under ⋯, and with one thought it was the only thing that worked); on a phone the labels are short */}
              <span className="body-sm min-w-space-0 flex-1 text-text-subtle">{formatNumber(selectedThoughts.length)} {phone ? 'انتخاب' : 'فکر انتخاب شده'}{tooMany ? `؛ برای ابزار دیگر تا ${formatNumber(12)} فکر` : !phone && selectedThoughts.length < 2 ? '؛ برای ترکیب، یکی دیگر هم انتخاب کن' : ''}</span>
              <Button size="sm" variant="secondary" iconStart="Combine" disabled={selectedThoughts.length < 2} aria-label={phone ? 'ساخت فکر ترکیبی' : undefined} onClick={startSynthesis}>{phone ? 'ترکیب' : 'ساخت فکر ترکیبی'}</Button>
              {p.onThinkWithAi && <Button size="sm" variant="secondary" iconStart="PackageOpen" disabled={tooMany} aria-label={phone ? 'درخواست برای ابزار دیگر' : undefined} onClick={() => { if (p.onThinkWithAi) p.onThinkWithAi(selectedThoughtIds); }}>{phone ? 'ابزار دیگر' : 'درخواست برای ابزار دیگر'}</Button>}
              <IconButton icon="X" label="لغو انتخاب" size="sm" onClick={() => setSelectedIds([])} />
            </Card>
          )}
          <ThinkingList
            items={view.thoughts}
            objects={p.objects}
            nodes={p.nodes}
            workspaceId={p.workspaceId ?? p.objects[0]?.workspaceId}
            onConvert={p.onToKnowledge}
            onRevise={p.onReviseThought}
            onCreateSection={p.onCreateSection}
            onDerive={p.onDeriveThought}
            onSetAside={p.onSetAside}
            onToSection={p.onToSection}
            onGoToNode={p.onGoToNode}
            onOptions={p.onOptions}
            onThinkWithAi={p.onThinkWithAi}
            optionCount={p.optionCount}
            optionTitles={p.optionTitles}
            selectedIds={selectedIds}
            onToggleSelection={selectableCount > 0 ? toggleSelection : undefined}
            assumption={p.assumption}
          />
        </section>
      )}

      {/* the section's truth, for reference only: it is NOT part of «فکر», so it is not counted in the chips, sits after the lists
          and stays folded until asked for (with «همهٔ بخش‌ها» it would be the whole source, so it is offered for one section only) */}
      {p.nodeId && kind === 'all' && truthAnchors.length > 0 && (
        <section className="flex flex-col gap-stack-sm border-t border-border-subtle pt-stack-md" aria-label="حقیقتِ این بخش، برای مرجع">
          <div>
            <Button size="sm" variant="ghost" iconEnd={anchorsOpen ? 'ChevronUp' : 'ChevronDown'} aria-expanded={anchorsOpen} aria-controls="thinking-anchors" onClick={() => setAnchorsOpen((v) => !v)}>
              حقیقتِ این بخش، برای مرجع ({formatNumber(truthAnchors.length)})
            </Button>
          </div>
          {anchorsOpen && <div id="thinking-anchors" className="flex flex-col gap-stack-sm">
            <p className="body-sm text-text-subtle">حقیقت‌های این بخش و آنچه از بالا به آن می‌رسد، فقط برای این‌که موقع فکر کردن دم دستت باشد.</p>
            <ul className="flex flex-col gap-stack-xs">
              {truthAnchors.map((o) => (
                <li key={o.id}>
                  <Card padding="md" knowledge="truth" onClick={() => p.onOpenObject(o)} className="flex flex-col gap-stack-xs">
                    <span className="headline text-text-default">{o.title}</span>
                    <TextBody text={o.content} />
                    <span className="body-sm text-text-subtle">{TYPE_META[o.type].label}{o.nodeId !== p.nodeId ? `، از بخش «${nodeLabel(o.nodeId)}»` : ''}</span>
                  </Card>
                </li>
              ))}
            </ul>
            {truthAnchors.length > 8 && <p className="caption text-text-subtle">۸ مورد نخست از {formatNumber(truthAnchors.length)} مورد مؤثر نمایش داده شده‌اند.</p>}
          </div>}
        </section>
      )}
      </div>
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
                    <span className="caption text-text-subtle">{THINKING_FA[t.kind]}{t.nodeId ? ` (${nodeLabel(t.nodeId)})` : ''}: </span>{t.text}
                  </li>
                ))}
              </ul>
            )}
            <Textarea label="نتیجهٔ تازه" rows={4} value={synthesis.text} onChange={(e) => setSynthesis({ ...synthesis, text: e.target.value })} />
            <SegmentedControl label="نوع فکر" value={synthesis.kind} onChange={(value) => setSynthesis({ ...synthesis, kind: value as ThoughtKind })} items={THOUGHT_KINDS.map((k) => ({ id: k, label: THINKING_FA[k] }))} />
            <NodePickerField label="بخش فکر تازه" nodes={p.nodes} value={synthesis.nodeId} onChange={(v) => setSynthesis({ ...synthesis, nodeId: v })} onCreate={p.onCreateSection} />
          </div>
        </Dialog>
      )}
    </div>
  );
};
