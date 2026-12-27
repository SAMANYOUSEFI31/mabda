/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ThoughtKindPicker } from './ThoughtKindPicker';
import type { AboutTarget } from '../../core/thoughtAbout';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ContextObject, ContextRelationship, Note, ThoughtKind, TreeNode } from '../../types';
import { effectiveObjects } from '../../core/effectiveContext';
import { THINKING_FA, THOUGHT_KINDS } from '../../core/thoughts';
import { THOUGHT_SPACE_KINDS, closedThoughts, dueTest, notesInScope, thinkingSpace, thoughtTotal } from '../../core/thinkingSpace';
import type { SpaceKind, ThinkingFacet } from '../../core/thinkingSpace';
import { NodeNotes } from './NodeNotes';
import { decisionRuns } from '../../core/decisionOrder';
import type { waitingDecisions } from '../../core/decisionGraph';
import { subtreeIds , labelOf } from '../../core/nodeTree';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { TextBody, Badge, Button, Card, Checkbox, Dialog, EmptyState, IconButton, SegmentedControl, Select, Textarea, formatNumber, Nuqta, useMedia, PHONE, thinkingLabel } from '../../ui';
import { NodePickerField } from '../structure/NodePicker';
import { ThinkingList } from './ThinkingList';
import { ClosedThoughts } from './ClosedThoughts';
import { ActiveFilters, ListFilters } from '../shared/ListFilters';
import { AttentionFilter } from '../shared/AttentionFilter';
import type { AssumptionHandlers } from './AssumptionActions';
import { kindWord } from '../../core/kinds';
import { hasLabel, labelsOf } from '../../core/labels';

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
  /** the notes she wrote as notes (core/noteRecord.ts): the row a thought is kept in is not one */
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
  presetKinds?: { kinds: ThinkingFacet[] };
  /** the preset was applied: the page forgets it, so a later visit (the bar's «فکر») starts unfiltered as before */
  onPresetUsed?: () => void;
  /** «دیدن این بخش در حقیقت»: the thought's section, in the truth */
  onGoToNode?: (nodeId: string) => void;
  /** a thought becomes a SECTION of the tree */
  onToSection?: (item: NoteThinkingItem) => void;
  onToKnowledge: (item: NoteThinkingItem, type: ContextObject['type']) => Promise<void>;
  onReviseThought?: (item: NoteThinkingItem, text: string, kind: ThoughtKind | null, about?: AboutTarget[], nodeId?: string, facets?: string[], reviewBy?: string | null) => Promise<boolean>;
  /** every label of the space (one list for «مبنا», «فکر» and «خروجی‌ها») */
  knownLabels?: string[];
  /** what waits, open decisions included, in the steps its relations give (decisionGraph.waitingDecisions) */
  order?: ReturnType<typeof waitingDecisions>;
  onSetRest?: (item: NoteThinkingItem, dependsOn: string[]) => Promise<boolean>;
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
  onDeriveThought?: (item: NoteThinkingItem, text: string, kind: ThoughtKind | null) => Promise<boolean>;
  onSetAside?: (item: NoteThinkingItem) => void;
  onKeepAsNote?: (item: NoteThinkingItem) => void;
  onReopen: (item: NoteThinkingItem) => Promise<void>;
  onSynthesizeThought?: (parentIds: string[], nodeId: string, kind: ThoughtKind | null, text: string) => Promise<boolean>;
  onThinkWithAi?: (thoughtIds: string[]) => void;
  onOpenObject: (o: ContextObject) => void;
  /** an assumption: «رویش کار می‌کنم» and its review, in «فکر» (decisions §۵۸) */
  assumption?: AssumptionHandlers;
  /** the kept files: like a note, a thing kept as it is, so they are found beside the notes (§۱۱۰) */
  files?: { count: number; onOpen: () => void };
  /** the notes (decisions §۸۴: raw text, the source of thoughts; they moved here from the truth tab) */
  noteHandlers?: {
    extractingId: string | null;
    onAdd: (nodeId: string, content: string) => Promise<unknown>;
    onUpdate: (noteId: string, content: string, base?: string) => Promise<boolean | void>;
    onDelete: (noteId: string) => Promise<void>;
    onExtract: (noteId: string) => Promise<void>;
    onSplit?: (noteId: string) => Promise<void>;
    onToBasis?: (note: Note, raw: string) => void;
    onToThought?: (noteId: string) => Promise<void>;
    onVersions?: (noteId: string) => void;
  };
}

/** what the list holds, one facet: the decisions waiting for her and the four kinds of thought. Several at once (OR), none = all */
const KINDS: Array<{ id: ThinkingFacet; label: string }> = [
  { id: 'idea', label: 'ایده' }, { id: 'question', label: 'سؤال' }, { id: 'assumption', label: 'فرض' }, { id: 'open_decision', label: 'تصمیم باز' },
  // the raw text the thoughts come from: not a kind of thought, but the same «پیش از تعهد» (§۸۴), so one more value of «چه چیزی؟»
  { id: 'notes', label: 'یادداشت‌ها' },
  // where a thought goes when it leaves the list: her words stay readable, whatever became of them (§۱۰۶)
  { id: 'closed', label: 'فکرهای بسته' },
];

/**
 * «فضای فکر»: one place for everything that is not truth yet. Truth stays clean; a thought becomes knowledge by a yes
 * (a status change, not a move): فکر ← پیشنهادی ← تأییدشده. «منتظر تصمیم تو» is on top: it is a passage, not a place.
 */
export const ThinkingSpace: React.FC<Props> = (p) => {
  // a count that names kinds opens the list already filtered: the first frame showed everything and the rest faded out after it
  // the four kinds of thought at once are no filter at all (there is nothing else here since §۸۳); «منتظر تو» is Home's
  const norm = (ks: ThinkingFacet[]): ThinkingFacet[] => { const t: ThinkingFacet[] = ks.filter((k) => k !== 'waiting'); return THOUGHT_SPACE_KINDS.every((k) => t.includes(k)) && !t.includes('notes') && !t.includes('closed') ? [] : t; };
  const [kinds, setKinds] = useState<ThinkingFacet[]>(() => norm(p.presetKinds?.kinds ?? []));
  const kind = kinds.length ? kinds.join() : 'all'; // a key: what is chosen, for the effects and the empty state
  useEffect(() => { if (p.presetKinds) { setKinds(norm(p.presetKinds.kinds)); p.onPresetUsed?.(); } }, [p.presetKinds]);
  const toggleKind = (k: ThinkingFacet) => setKinds((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));
  const [anchorsOpen, setAnchorsOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  // selecting is not a mode (§۵۴ ۱۵): each open thought has its own box, and the actions appear once one is ticked
  const selectMode = selectedIds.length > 0;
  const [synthesis, setSynthesis] = useState<{ text: string; kind: ThoughtKind | null; nodeId: string } | null>(null);
  const [synthesisBusy, setSynthesisBusy] = useState(false);
  // §۸۳: «فکر» holds her own thoughts only; what waits for a decision is decided on Home («منتظر تو»). With no kind ticked it
  // is every kind of thought, never «منتظر تو»; a thought whose day came is listed here with the others
  const thoughtKinds = kinds.filter((k): k is SpaceKind => k !== 'waiting' && k !== 'notes' && k !== 'closed');
  // «یادداشت‌ها» alone is a filter TO the notes: no thought is shown. With no facet the page is the thoughts, and the notes are one
  // named row above them («N یادداشت»): seen at once, without pushing the thoughts a screen down (audit of PR 219)
  const showThoughts = !kinds.length || thoughtKinds.length > 0;
  const showNotes = kinds.includes('notes');
  // «برچسب» (§۱۰۵): narrowed before anything is counted, so the counts of the kinds say what will be shown
  const [label, setLabel] = useState('');
  const labelNames = useMemo(() => labelsOf((p.thoughts ?? []).filter((t) => t.status !== 'resolved')), [p.thoughts]);
  const pool = useMemo(() => (label ? p.thoughts?.filter((t) => hasLabel(t, label)) : p.thoughts), [p.thoughts, label]);
  const view = useMemo(() => thinkingSpace({ objects: p.objects, notes: p.notes, thoughts: pool, nodes: p.nodes, relationships: p.relationships }, { kinds: thoughtKinds.length ? thoughtKinds : THOUGHT_SPACE_KINDS, nodeId: p.nodeId, own: p.own }), [p.objects, p.notes, pool, p.nodes, p.relationships, kinds, p.nodeId, p.own]); // eslint-disable-line react-hooks/exhaustive-deps
  // a note is raw text and carries no label: narrowed to one label, no note is in the view
  const noteGroups = useMemo(() => (label ? [] : notesInScope(p.notes, p.nodes, p.nodeId, p.own)), [label, p.notes, p.nodes, p.nodeId, p.own]);
  const noteCount = noteGroups.reduce((n, g) => n + g.notes.length, 0);
  // what of the list needs her: a thought whose review day has come (§۱۰۹, §۱۲۴). It narrows the list, it is not a kind
  const [dueOnly, setDueOnly] = useState(false);
  const due = useMemo(() => (showThoughts ? view.thoughts.filter(dueTest()) : []), [showThoughts, view.thoughts]);
  const narrowed = dueOnly && due.length > 0;
  // the open decisions that rest on each other stand together, in their order (§۱۱۴), and what waits for something elsewhere comes last
  const listed = narrowed ? due : showThoughts ? view.thoughts : [];
  const runs = useMemo(() => decisionRuns(listed.flatMap((t) => (t.id ? [t.id] : [])), p.order ?? { stages: [] }), [listed, p.order]);
  const shownThoughts = useMemo(() => { const at = new Map(runs.order.map((id, i) => [id, i])); return [...listed].sort((a, b) => (at.get(a.id ?? '') ?? at.size) - (at.get(b.id ?? '') ?? at.size)); }, [listed, runs]);
  const closed = useMemo(() => closedThoughts({ thoughts: pool, objects: p.objects, nodes: p.nodes }, { nodeId: p.nodeId, own: p.own }), [pool, p.objects, p.nodes, p.nodeId, p.own]);
  const showClosed = !narrowed && kinds.includes('closed');
  const selectedThoughts = shownThoughts.filter((t) => !!t.id && selectedIds.includes(t.id));
  const selectedThoughtIds = selectedThoughts.flatMap((t) => t.id ? [t.id] : []);
  /** the server takes at most 12 thoughts in one request (server/db/aiRequests.ts) */
  const tooMany = selectedThoughts.length > 12;
  const selectableCount = shownThoughts.filter((t) => !!t.id).length;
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
  useEffect(() => { setSelectedIds([]); setAnchorsOpen(false); }, [kind, p.nodeId, p.own, label, narrowed]);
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
  // the section filter says its reach in its own words when the section has sub-sections: «فقط X» or «X و زیربخش‌ها» (a count that
  // opened «فقط همین بخش» and a menu's «فکر کردن» that opened the whole branch must not look the same)
  const hasSubs = !!p.nodeId && p.nodes.some((n) => n.parentId === p.nodeId);
  const scopeLabel = (id: string) => (hasSubs ? (p.own ? `فقط ${nodeLabel(id)}` : `${nodeLabel(id)} و زیربخش‌ها`) : nodeLabel(id));
  const empty = shownThoughts.length === 0 && (!showNotes || noteGroups.length === 0) && (!showClosed || closed.length === 0);
  const nothingYet = !p.nodeId && !label && !thoughtTotal(view.counts) && p.notes.length === 0 && closed.length === 0;
  const count = (k: ThinkingFacet) => (k === 'notes' ? noteCount : k === 'closed' ? closed.length : view.counts[k]);
  const shownCount = shownThoughts.length + (showNotes ? noteCount : 0) + (showClosed ? closed.length : 0);
  const allThoughtKinds = kinds.length === THOUGHT_SPACE_KINDS.length && THOUGHT_SPACE_KINDS.every((k) => kinds.includes(k));
  const clearFilters = () => { setKinds([]); setLabel(''); setDueOnly(false); p.onNodeChange(undefined); };
  // a kind with nothing in it is not offered (decisions §۳۰); a chosen one stays even at zero, so she can see where she is
  const offered = KINDS.filter((c) => kinds.includes(c.id) || count(c.id) > 0);

  const notesLink = !kinds.length && noteCount > 0 && !!p.noteHandlers;
  // the list of files is the space's, so its count is not offered while one section or one label is chosen
  const filesLink = (!kinds.length || showNotes) && !p.nodeId && !label && !!p.files?.count;
  const phone = useMedia(PHONE);
  // all four kinds of thought (Home's «N فکر باز») read as one filter, «everything but what waits», not four chips; the button counts the chips
  const chips = [
    ...(allThoughtKinds ? [{ id: 'open', label: 'فکرهای باز', onRemove: () => setKinds([]) }] : kinds.map((k) => ({ id: k, label: KINDS.find((c) => c.id === k)?.label ?? k, onRemove: () => toggleKind(k) }))),
    ...(p.nodeId ? [{ id: 'node', label: scopeLabel(p.nodeId), onRemove: () => p.onNodeChange(undefined) }] : []),
    ...(label ? [{ id: 'label', label: `برچسب: ${label}`, onRemove: () => setLabel('') }] : []),
  ];
  const facets = (
    <div className="flex flex-col gap-stack-lg">
      <fieldset className="flex flex-col gap-stack-sm">
        <legend className="label mb-stack-sm text-text-default">چه چیزی؟</legend>
        {offered.map((c) => <Checkbox key={c.id} label={`${c.label} (${formatNumber(count(c.id))})`} checked={kinds.includes(c.id)} onChange={() => toggleKind(c.id)} />)}
      </fieldset>
      <NodePickerField label="کدام بخش؟" nodes={p.nodes} value={p.nodeId ?? ''} onChange={(v) => p.onNodeChange(v || undefined)} extra={[{ value: '', label: 'همهٔ بخش‌ها' }]} />
      {hasSubs && p.onOwnChange && <Checkbox label="با زیربخش‌ها" checked={!p.own} onChange={(e) => p.onOwnChange!(!e.target.checked)} />}
      {(labelNames.length > 0 || label) && <Select label="کدام برچسب؟" value={label} onChange={(e) => setLabel(e.target.value)} options={[{ value: '', label: 'همهٔ برچسب‌ها' }, ...[...new Set([...labelNames, ...(label ? [label] : [])])].map((l) => ({ value: l, label: l }))]} />}
    </div>
  );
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
      {!nothingYet && <>
        <ListFilters slotId="thinking-filter-slot" title="فیلتر فکرها" active={chips.length + (narrowed ? 1 : 0)} shown={shownCount} onClear={clearFilters} testId="thinking">{facets}</ListFilters>
      </>}

      <div className="flex flex-col gap-stack-lg">
      {/* arriving from «خانه» with two kinds chosen, a count on the title's button was the only sign that the other thoughts were hidden */}
      {!nothingYet && <ActiveFilters chips={chips} onClear={clearFilters} testId="thinking" />}
      <AttentionFilter of="thoughts" count={due.length} on={narrowed} onToggle={() => setDueOnly(!narrowed)} testId="thinking-due" />
      {p.lead}
      {(notesLink || filesLink) && (
        <div className="flex flex-wrap items-center gap-inline-sm">
          {notesLink && <Button size="sm" variant="ghost" iconStart="StickyNote" data-testid="thinking-notes-link" onClick={() => setKinds(['notes'])}>{`${formatNumber(noteCount)} یادداشت`}</Button>}
          {filesLink && <Button size="sm" variant="ghost" iconStart="Paperclip" data-testid="thinking-files-link" onClick={p.files!.onOpen}>{`${formatNumber(p.files!.count)} فایل`}</Button>}
        </div>
      )}
      {empty && (nothingYet || (kind === 'all' && !p.nodeId && !label)
        ? <EmptyState figure="thinking" title="فکری این‌جا نیست" description="ایده، سؤال یا هر چیزی که هنوز از آن مطمئن نیستی را این‌جا بنویس." action={p.onNewThought && <Button variant="secondary" iconStart="Plus" onClick={p.onNewThought}>افزودن فکر</Button>} />
        : empty && <EmptyState kind="filtered" title={kind === 'all' && !label ? 'در این بخش فکری نیست' : 'با این فیلتر فکری نیست'} action={<Button variant="secondary" onClick={clearFilters}>پاک کردن فیلترها</Button>} />)}

      {shownThoughts.length > 0 && (
        <section className="flex flex-col gap-stack-sm" aria-label="فکرهای باز">
          <h2 className="title-3 text-text-default">فکرهای باز ({formatNumber(shownThoughts.length)})</h2>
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
            items={shownThoughts}
            objects={p.objects}
            onOpenObject={p.onOpenObject}
            nodes={p.nodes}
            workspaceId={p.workspaceId ?? p.objects[0]?.workspaceId}
            onConvert={p.onToKnowledge}
            onRevise={p.onReviseThought}
            knownLabels={p.knownLabels}
            onCreateSection={p.onCreateSection}
            onDerive={p.onDeriveThought}
            onSetAside={p.onSetAside}
            onKeepAsNote={p.onKeepAsNote}
            onToSection={p.onToSection}
            onGoToNode={p.onGoToNode}
            onOptions={p.onOptions}
            onThinkWithAi={p.onThinkWithAi}
            optionCount={p.optionCount}
            optionTitles={p.optionTitles}
            selectedIds={selectedIds}
            onToggleSelection={selectableCount > 0 ? toggleSelection : undefined}
            assumption={p.assumption}
            runs={runs}
            relationships={p.relationships}
            allThoughts={p.thoughts}
            onSetRest={p.onSetRest}
          />
        </section>
      )}

      {/* the notes (§۸۴): the raw text the thoughts come from, after the thoughts, one group per section in the tree's order. A
          section that is chosen always has its group, so a note is written to it here */}
      {showNotes && p.noteHandlers && noteGroups.length > 0 && (
        <section className="flex flex-col gap-stack-sm" aria-label="یادداشت‌ها" data-testid="thinking-notes">
          <h2 className="title-3 text-text-default">یادداشت‌ها ({formatNumber(noteCount)})</h2>
          {noteGroups.map((g) => (
            <div key={g.nodeId} className="flex flex-col gap-stack-xs">
              {/* the section is named when there is more than one, or when it is not the one already in the filter chip */}
              {(noteGroups.length > 1 || g.nodeId !== p.nodeId) && <h3 className="label text-text-default">{nodeLabel(g.nodeId)}</h3>}
              <NodeNotes nodeId={g.nodeId} notes={g.notes} thoughts={p.thoughts} objects={p.objects} extractingId={p.noteHandlers!.extractingId}
                onAdd={p.noteHandlers!.onAdd} onUpdate={p.noteHandlers!.onUpdate} onDelete={p.noteHandlers!.onDelete} onExtract={p.noteHandlers!.onExtract} onSplit={p.noteHandlers!.onSplit} onToBasis={p.noteHandlers!.onToBasis} onToThought={p.noteHandlers!.onToThought} onVersions={p.noteHandlers!.onVersions} onOpenObject={p.onOpenObject} />
            </div>
          ))}
        </section>
      )}

      {showClosed && closed.length > 0 && (
        <section className="flex flex-col gap-stack-sm" aria-label="فکرهای بسته" data-testid="thinking-closed">
          <h2 className="title-3 text-text-default">فکرهای بسته ({formatNumber(closed.length)})</h2>
          <ClosedThoughts items={closed} objects={p.objects} workspaceId={p.workspaceId ?? p.objects[0]?.workspaceId ?? ''} optionTitles={p.optionTitles} sectionName={nodeLabel} onOpenObject={p.onOpenObject} onReopen={p.onReopen} />
        </section>
      )}

      {/* the section's truth, for reference only: it is NOT part of «فکر», so it is not counted in the chips, sits after the lists
          and stays folded until asked for (with «همهٔ بخش‌ها» it would be the whole source, so it is offered for one section only) */}
      {p.nodeId && kind === 'all' && !label && truthAnchors.length > 0 && (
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
            <NodePickerField label="بخش فکر تازه" nodes={p.nodes} value={synthesis.nodeId} onChange={(v) => setSynthesis({ ...synthesis, nodeId: v })} onCreate={p.onCreateSection} />
          </div>
        </Dialog>
      )}
    </div>
  );
};
