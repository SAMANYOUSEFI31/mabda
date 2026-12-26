/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { persianFold } from '../../core/persianFold';
import { markdownPlain } from '../../core/markdownPlain';
import { restatesTitle } from '../../core/persianFold';
import type { Contradiction } from '../../types';
import React, { useMemo, useState } from 'react';
import { ContextObject, ContextStatus, ContextType, TreeNode } from '../../types';
import { conflictPartners, DISPLAY_LABEL, displayState } from '../../core/displayState';
import { Facts } from '../shared/Facts';
import {
  Button, Card, CONTEXT_STATUS_OPTIONS, Dialog, formatNumber, CONTEXT_TYPE_OPTIONS, EmptyState, PROVENANCE_LABEL, ReachBadge, SampleBadge, Select, StatusBadge, Table, TextField, TypeBadge,
} from '../../ui';

interface ContextTableViewProps {
  /** the app's unresolved contradictions, so the «تناقض» marker matches the counters (UX-04) */
  conflicts?: Contradiction[];
  objects: ContextObject[];
  nodes: TreeNode[];
  onSelectObject: (obj: ContextObject) => void;
  /** grey examples (starter / template): shown with «نمونه», never part of any engine */
  samples?: ContextObject[];
  /** the section she was in («رفتن به بخش»): the table opens filtered to it — a view changes how, not where */
  focusNodeId?: string | null;
  /** the one «قدیمی» (decisionGraph.needsReview): its status column, filter and card say what the tree and Home say */
  reviews?: { has: (id: string) => boolean };
  /** nothing to list in the space, or in the section the page is limited to: the place's own empty state, not «با این فیلترها چیزی نیست» over filters nobody set */
  empty: React.ReactNode;
}

export const ContextTableView: React.FC<ContextTableViewProps> = ({
  objects,
  nodes,
  onSelectObject,
  samples = [],
  conflicts,
  focusNodeId,
  reviews,
  empty,
}) => {
  const [search, setSearch] = useState('');
  const [selectedType, setSelectedType] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  // the section is the page's «بخش» control (KnowledgePage), not a filter of its own here: the same choice twice was a second
  // place to look and could disagree with the first (round 4, the user: cognitive load)
  const selectedNode = focusNodeId && nodes.some((n) => n.id === focusNodeId) ? focusNodeId : 'all';
  const [selectedFacet, setSelectedFacet] = useState<string>('all');
  const partners = useMemo(() => conflictPartners(objects, conflicts), [objects, conflicts]);
  const facetNames = [...new Set([...objects, ...samples].flatMap((o) => o.facets ?? []))].sort((a, b) => a.localeCompare(b));

  const inSelected = useMemo(() => {
    const out = new Set<string>(selectedNode === 'all' ? [] : [selectedNode]);
    for (let grew = true; grew;) { grew = false; for (const n of nodes) if (n.parentId && out.has(n.parentId) && !out.has(n.id)) { out.add(n.id); grew = true; } }
    return out;
  }, [selectedNode, nodes]);
  const filteredObjects = [...objects, ...samples].filter((o) => {
    if (selectedFacet !== 'all' && !(o.facets ?? []).includes(selectedFacet)) return false;
    if (selectedType !== 'all' && o.type !== selectedType) return false;
    if (selectedStatus !== 'all' && (o.status === 'Confirmed' && reviews?.has(o.id) ? 'Needs Review' : o.status) !== selectedStatus) return false;
    // a section holds its sub-sections (as a folder holds its folders)
    if (selectedNode !== 'all' && !inSelected.has(o.nodeId)) return false;
    if (search.trim()) {
      // the same folding as every other search (ي/ك, digits, half-space, case): «۲۰» finds «20», «كتاب» finds «کتاب»
      const q = persianFold(search.trim());
      const matchTitle = persianFold(o.title).includes(q);
      const matchContent = persianFold(o.content).includes(q);
      if (!matchTitle && !matchContent) return false;
    }
    return true;
  });

  const getNodeLabel = (nodeId: string) => {
    const n = nodes.find((node) => node.id === nodeId);
    return n ? n.label : nodeId;
  };

  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilters = [selectedType, selectedStatus, selectedFacet].filter((v) => v !== 'all').length;
  const clearFilters = () => { setSelectedType('all'); setSelectedStatus('all'); setSelectedFacet('all'); };

  const rows = filteredObjects as unknown as Array<Record<string, unknown> & ContextObject>;

  if (!filteredObjects.length && !search.trim() && !activeFilters) return <>{empty}</>;

  return (
    <section className="flex flex-col gap-stack-md">
      {/* the search box and the filters say what they do; a line that read them aloud was taken away (content.md: the best explanation is none) */}
      <h2 className="title-3 text-text-default">همهٔ دانسته‌ها در یک جدول</h2>

      {/* a phone (round 3, «things that are filters should look like filters»): the search stays in view, the three or four
          selects go behind one «فیلترها» button that says how many are on (Material and iOS: a filter sheet when the facets do
          not fit one row; here they took three rows above the first result). They are the same fields, in a sheet */}
      <div className="flex items-end gap-inline-sm md:hidden">
        <TextField
          className="min-w-space-0 flex-1"
          label="جستجو"
          iconStart="Search"
          placeholder="عنوان یا متن…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button variant={activeFilters ? 'secondary' : 'ghost'} iconStart="Filter" aria-haspopup="dialog" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(true)}>
          {activeFilters ? `فیلترها (${formatNumber(activeFilters)})` : 'فیلترها'}
        </Button>
      </div>
      <Dialog open={filtersOpen} onClose={() => setFiltersOpen(false)} side size="md" title="فیلترها"
        footer={<>
          <Button variant="secondary" onClick={() => setFiltersOpen(false)}>{`نمایش ${formatNumber(filteredObjects.length)} مورد`}</Button>
          {activeFilters > 0 && <Button variant="ghost" onClick={clearFilters}>پاک کردن فیلترها</Button>}
        </>}>
        <div className="flex flex-col gap-stack-md">
        <Select
          label="نوع"
          value={selectedType}
          onChange={(e) => setSelectedType(e.target.value)}
          options={[{ value: 'all', label: 'همهٔ نوع‌ها' }, ...CONTEXT_TYPE_OPTIONS]}
        />
        <Select
          label="وضعیت"
          value={selectedStatus}
          onChange={(e) => setSelectedStatus(e.target.value)}
          options={[{ value: 'all', label: 'همهٔ وضعیت‌ها' }, ...CONTEXT_STATUS_OPTIONS]}
        />
        {facetNames.length > 0 && (
          <Select
            label="برچسب"
            value={selectedFacet}
            onChange={(e) => setSelectedFacet(e.target.value)}
            options={[{ value: 'all', label: 'همهٔ برچسب‌ها' }, ...facetNames.map((f) => ({ value: f, label: f }))]}
          />
        )}
        </div>
      </Dialog>
      {/* one row on a wide screen for however many filters there are (3, or 4 with «برچسب»; the section is the page's «بخش»), and on a narrow one no select left alone
          on its row: with an odd number of selects the last spans both columns */}
      <div className={`hidden md:grid grid-cols-2 gap-inline-md ${facetNames.length > 0 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}>
        <TextField
          className="col-span-2 lg:col-span-1"
          label="جستجو"
          iconStart="Search"
          placeholder="عنوان یا متن…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select
          label="نوع"
          value={selectedType}
          onChange={(e) => setSelectedType(e.target.value)}
          options={[{ value: 'all', label: 'همهٔ نوع‌ها' }, ...CONTEXT_TYPE_OPTIONS]}
        />
        <Select
          label="وضعیت"
          value={selectedStatus}
          onChange={(e) => setSelectedStatus(e.target.value)}
          options={[{ value: 'all', label: 'همهٔ وضعیت‌ها' }, ...CONTEXT_STATUS_OPTIONS]}
        />
        {facetNames.length > 0 && (
          <Select
            className="col-span-2 lg:col-span-1"
            label="برچسب"
            value={selectedFacet}
            onChange={(e) => setSelectedFacet(e.target.value)}
            options={[{ value: 'all', label: 'همهٔ برچسب‌ها' }, ...facetNames.map((f) => ({ value: f, label: f }))]}
          />
        )}
      </div>

      {filteredObjects.length === 0 && (
        <EmptyState kind="filtered" title="با این فیلترها چیزی نیست" description="عبارت جستجو را عوض کن یا فیلترها را پاک کن." action={<Button variant="secondary" onClick={() => { setSearch(''); clearFilters(); }}>پاک کردن فیلترها</Button>} />
      )}

      {/* Mobile: card list */}
      {filteredObjects.length > 0 && (
        <div className="flex flex-col gap-stack-sm md:hidden">
          {filteredObjects.map((obj) => (
            <Card key={obj.id} padding="md" knowledge={obj.sample ? 'sample' : displayState(obj, partners, reviews)} onClick={() => onSelectObject(obj)} className="flex flex-col gap-stack-xs">
              <div className="flex items-start justify-between gap-inline-sm">
                <span className="headline text-text-default">{obj.title}</span>
                <span className="flex items-center gap-inline-xs"><TypeBadge value={obj.type} /><ReachBadge object={obj} />{obj.sample && <SampleBadge />}</span>
              </div>
              {!restatesTitle(obj.title, obj.content) && <p className="body-sm line-clamp-2 text-text-subtle">{markdownPlain(obj.content)}</p>}
              <Facts first={!obj.sample && DISPLAY_LABEL[displayState(obj, partners, reviews)]} sections={[getNodeLabel(obj.nodeId)]} labels={obj.facets} rest={[`از «${PROVENANCE_LABEL[obj.provenance]}»`]} />
            </Card>
          ))}
        </div>
      )}

      {/* Desktop: table */}
      {filteredObjects.length > 0 && (
        <div className="hidden md:block">
          <Table
            caption="مبنای این فضا"
            rows={rows}
            onRowClick={(row) => onSelectObject(row)}
            columns={[
              { key: 'title', label: 'عنوان', render: (r) => <span className="flex flex-col gap-stack-xs"><span className="label text-text-default">{r.title}</span>{!!r.facets?.length && <Facts labels={r.facets} />}</span> },
              { key: 'type', label: 'نوع', render: (r) => <span className="flex items-center gap-inline-xs"><TypeBadge value={r.type} /><ReachBadge object={r} />{r.sample && <SampleBadge />}</span> },
              { key: 'status', label: 'وضعیت', render: (r) => <StatusBadge value={!r.sample && reviews?.has(r.id) ? 'Needs Review' : r.status} conflict={!r.sample && partners.has(r.id)} /> },
              { key: 'nodeId', label: 'شاخه', render: (r) => getNodeLabel(r.nodeId) },
              { key: 'provenance', label: 'منبع', render: (r) => PROVENANCE_LABEL[r.provenance] },
              { key: 'content', label: 'محتوا', render: (r) => <span className="line-clamp-1 max-w-overlay-xs text-text-subtle">{markdownPlain(r.content)}</span> },
              {
                key: 'actions',
                label: 'اقدام',
                render: (r) => (
                  <Button size="sm" variant="ghost" iconStart="Pencil" onClick={(e) => { e.stopPropagation(); onSelectObject(r); }}>
                    ویرایش
                  </Button>
                ),
              },
            ]}
          />
        </div>
      )}
    </section>
  );
};
