/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import type { Contradiction, ContextObject, ContextRelationship, TreeNode } from '../../types';
import { persianFold, restatesTitle } from '../../core/persianFold';
import { markdownGlance } from '../../core/markdownPlain';
import { conflictPartners, DISPLAY_LABEL, displayState } from '../../core/displayState';
import { isActiveContext } from '../../core/contextStatus';
import { DELETED_SECTION, flatten } from '../../core/nodeTree';
import { stateOf } from '../../core/truthFilter';
import { Facts } from '../shared/Facts';
import { ArrangeBar } from './ArrangeBar';
import type { Arrange } from './ArrangeBar';
import { Button, Card, Checkbox, CONTEXT_TYPE_OPTIONS, EmptyState, ReachBadge, SampleBadge, Select, StatusBadge, Table, TextField, TypeBadge, orderRows } from '../../ui';
import type { TableColumn, TableSort } from '../../ui';

const TYPE_ORDER = CONTEXT_TYPE_OPTIONS.map((o) => o.value);

interface ContextTableViewProps {
  /** the app's unresolved contradictions, so the «تناقض» marker matches the counters (UX-04) */
  conflicts?: Contradiction[];
  /** what the page's «بخش» and «فیلترها» leave (KnowledgePage): the table only searches in them */
  objects: ContextObject[];
  /** everything in the space: a conflict is said even when its other side is filtered out */
  known: ContextObject[];
  nodes: TreeNode[];
  onSelectObject: (obj: ContextObject) => void;
  /** the one «قدیمی» (decisionGraph.needsReview): its status column and card say what the tree and Home say */
  reviews?: { has: (id: string) => boolean };
  /** nothing to list in the space, or in the section the page is limited to: the place's own empty state, not «با این فیلترها چیزی نیست» over filters nobody set */
  empty: React.ReactNode;
  /** the page's filters are on: an empty table is theirs, with the way out */
  onClearFilters?: () => void;
  /** labels or moves several at once (decisions §۱۱۳) */
  relationships: ContextRelationship[];
  onArrange: Arrange;
  knownLabels: string[];
  /** «منبع» of an item in a word (provenance.sourceWord) */
  sourceOf: (o: ContextObject) => string;
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
}

type Row = Record<string, unknown> & ContextObject;
/** an example is not hers yet, and what was replaced or archived is history: neither is arranged */
const canArrange = (o: ContextObject) => !o.sample && isActiveContext(o);

export const ContextTableView: React.FC<ContextTableViewProps> = ({ objects, known, nodes, onSelectObject, conflicts, reviews, empty, onClearFilters, relationships, onArrange, knownLabels, onCreateSection, sourceOf }) => {
  const [search, setSearch] = useState('');
  const partners = useMemo(() => conflictPartners(known, conflicts), [known, conflicts]);
  // the same folding as every other search (ي/ك, digits, half-space, case): «۲۰» finds «20», «كتاب» finds «کتاب»; its labels too
  const q = persianFold(search.trim());
  const found = q ? objects.filter((o) => [o.title, o.content, ...(o.facets ?? [])].some((t) => persianFold(t).includes(q))) : objects;
  const place = useMemo(() => new Map(flatten(nodes).map(({ node }, i) => [node.id, { label: node.label, at: i }])), [nodes]);
  const getNodeLabel = (id: string) => place.get(id)?.label ?? DELETED_SECTION; // a section that is gone is named so, never by its id
  const stateLabel = (o: ContextObject) => (o.sample ? '' : DISPLAY_LABEL[displayState(o, partners, reviews)]);

  // only what is in sight is acted on: a row the search or a filter hid leaves the selection with it
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const canPick = found.filter(canArrange);
  const picked = canPick.filter((o) => ticked.has(o.id));
  const pickedIds = new Set(picked.map((o) => o.id));
  const toggle = (id: string, on: boolean) => { const next = new Set(pickedIds); if (on) next.add(id); else next.delete(id); setTicked(next); };
  const all = (on: boolean) => setTicked(new Set(on ? canPick.map((o) => o.id) : []));

  // no «اقدام» column: the row itself is the step (tap, Enter), and its «ویرایش» on every row took the width of the text
  const columns: Array<TableColumn<Row> & { label: string }> = [
    { key: 'title', label: 'عنوان', reads: 'name', sortBy: (r) => r.title, render: (r) => <span className="flex flex-col gap-stack-xs"><span className="label text-text-default">{r.title}</span>{!!r.facets?.length && <Facts labels={r.facets} />}</span> },
    { key: 'content', label: 'محتوا', reads: 'text', render: (r) => <span className="line-clamp-2 text-text-subtle">{markdownGlance(r.content)}</span> },
    { key: 'type', label: 'نوع', sortBy: (r) => TYPE_ORDER.indexOf(r.type), render: (r) => <span className="flex flex-wrap items-center gap-inline-xs"><TypeBadge value={r.type} /><ReachBadge object={r} />{r.sample && <SampleBadge />}</span> },
    { key: 'status', label: 'وضعیت', sortBy: (r) => stateLabel(r), render: (r) => <StatusBadge value={r.sample ? r.status : stateOf(r, reviews)} conflict={!r.sample && partners.has(r.id)} /> },
    // by the tree's own order, not the alphabet: the sections stand in the order she gave them
    { key: 'nodeId', label: 'بخش', sortBy: (r) => place.get(r.nodeId)?.at ?? -1, render: (r) => getNodeLabel(r.nodeId) },
    { key: 'provenance', label: 'منبع', sortBy: (r) => sourceOf(r), render: (r) => sourceOf(r) },
  ];
  // one order for both shapes: what she chose in the cards is the table's order too when the window grows, and the other way
  const [sort, setSort] = useState<TableSort | null>(null);
  const ordered = orderRows(found as unknown as Row[], columns, sort);

  if (!objects.length && !onClearFilters) return <>{empty}</>;
  const clear = () => { setSearch(''); onClearFilters?.(); };

  return (
    <section className="flex flex-col gap-stack-md" aria-label="جدول مبنا">
      <h2 className="sr-only">جدول مبنا</h2>
      <div className="flex items-start gap-inline-sm">
        <TextField className="min-w-space-0 flex-1 md:max-w-overlay-sm" label="جستجو" iconStart="Search" placeholder="عنوان، متن یا برچسب…" value={search} onChange={(e) => setSearch(e.target.value)} />
        {/* the cards have no column names to press, so the same orders are offered here */}
        <div className="mb-frame-narrow w-space-32 shrink-0">
          <Select label="ترتیب" value={sort?.key ?? ''} onChange={(e) => setSort(e.target.value ? { key: e.target.value, down: false } : null)} options={[{ value: '', label: 'پیش‌فرض' }, ...columns.filter((c) => c.sortBy).map((c) => ({ value: c.key, label: c.label }))]} />
        </div>
      </div>

      {picked.length > 0 && <ArrangeBar items={picked} nodes={nodes} objects={known} relationships={relationships} knownLabels={knownLabels} onArrange={onArrange} onCreateSection={onCreateSection} onClear={() => setTicked(new Set())} />}

      {found.length === 0 && (
        <EmptyState kind="filtered" title={onClearFilters ? 'با این فیلترها چیزی نیست' : 'چیزی با این عبارت نیست'} action={<Button variant="secondary" onClick={clear}>{onClearFilters ? 'پاک کردن فیلترها' : 'پاک کردن جستجو'}</Button>} />
      )}

      {/* cards where the page has no room for six columns, the table where it has (the page's own width: components.css «mb-frame-wide») */}
      {found.length > 0 && (
        <div className="flex flex-col gap-stack-sm mb-rows mb-frame-narrow">
          {canPick.length > 1 && <div className="mb-rows__all"><Checkbox label="انتخاب همه" checked={picked.length === canPick.length} indeterminate={picked.length > 0 && picked.length < canPick.length} onChange={(e) => all(e.target.checked)} /></div>}
          {ordered.map((obj) => (
            <div key={obj.id} className="flex items-start gap-inline-xs">
              <Card padding="md" knowledge={obj.sample ? 'sample' : displayState(obj, partners, reviews)} onClick={() => onSelectObject(obj)} className="flex min-w-space-0 flex-1 flex-col gap-stack-xs">
                <div className="flex items-start justify-between gap-inline-sm">
                  <span className="headline text-text-default">{obj.title}</span>
                  <span className="flex shrink-0 items-center gap-inline-xs"><ReachBadge object={obj} />{obj.sample && <SampleBadge />}</span>
                </div>
                {!restatesTitle(obj.title, obj.content) && <p className="body-sm line-clamp-2 text-text-subtle">{markdownGlance(obj.content)}</p>}
                <Facts first={!obj.sample && stateLabel(obj)} type={obj.type} sections={[getNodeLabel(obj.nodeId)]} labels={obj.facets} rest={[`از «${sourceOf(obj)}»`]} />
              </Card>
              {/* last in the row, against its edge, as on a thought (§۱۰۷) */}
              {canArrange(obj) && <span className="mb-rows__pick"><Checkbox aria-label={`انتخاب «${obj.title}»`} checked={pickedIds.has(obj.id)} onChange={(e) => toggle(obj.id, e.target.checked)} /></span>}
            </div>
          ))}
        </div>
      )}

      {found.length > 0 && (
        <div className="mb-frame-wide">
          <Table<Row>
            rows={found as unknown as Row[]}
            onRowClick={(row) => onSelectObject(row)}
            selection={{ picked: pickedIds, onToggle: toggle, onAll: all, nameOf: (r) => r.title, canPick: canArrange }}
            columns={columns}
            sort={sort}
            onSort={setSort}
          />
        </div>
      )}
    </section>
  );
};
