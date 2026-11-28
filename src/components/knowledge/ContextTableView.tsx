/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { restatesTitle } from '../../core/persianFold';
import type { Contradiction } from '../../types';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { NodePickerField } from '../structure/NodePicker';
import { ContextObject, ContextStatus, ContextType, TreeNode } from '../../types';
import { conflictPartners, DISPLAY_LABEL, displayState } from '../../core/displayState';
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
}

export const ContextTableView: React.FC<ContextTableViewProps> = ({
  objects,
  nodes,
  onSelectObject,
  samples = [],
  conflicts,
  focusNodeId,
}) => {
  const [search, setSearch] = useState('');
  const [selectedType, setSelectedType] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [selectedNode, setSelectedNode] = useState<string>(() => (focusNodeId && nodes.some((n) => n.id === focusNodeId) ? focusNodeId : 'all'));
  const [selectedFacet, setSelectedFacet] = useState<string>('all');
  // the section she is in can change while the table is open (back / forward, «بیرون بیا»): the section filter follows it
  const seenFocus = useRef(focusNodeId);
  useEffect(() => {
    if (seenFocus.current === focusNodeId) return;
    seenFocus.current = focusNodeId;
    setSelectedNode(focusNodeId && nodes.some((n) => n.id === focusNodeId) ? focusNodeId : 'all');
  }, [focusNodeId, nodes]);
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
    if (selectedStatus !== 'all' && o.status !== selectedStatus) return false;
    // a section holds its sub-sections (as a folder holds its folders)
    if (selectedNode !== 'all' && !inSelected.has(o.nodeId)) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      const matchTitle = o.title.toLowerCase().includes(q);
      const matchContent = o.content.toLowerCase().includes(q);
      if (!matchTitle && !matchContent) return false;
    }
    return true;
  });

  const getNodeLabel = (nodeId: string) => {
    const n = nodes.find((node) => node.id === nodeId);
    return n ? n.label : nodeId;
  };

  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilters = [selectedType, selectedStatus, selectedNode, selectedFacet].filter((v) => v !== 'all').length;
  const clearFilters = () => { setSelectedType('all'); setSelectedStatus('all'); setSelectedNode('all'); setSelectedFacet('all'); };

  const rows = filteredObjects as unknown as Array<Record<string, unknown> & ContextObject>;

  return (
    <section className="flex flex-col gap-stack-md">
      <div>
        <h2 className="title-3 text-text-default">همهٔ دانسته‌ها در یک جدول</h2>
        <p className="body-sm mt-stack-xs text-text-subtle">جستجو کن، بر اساس نوع، وضعیت یا بخش فیلتر کن و ببین هر مورد از کجا آمده.</p>
      </div>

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
          {activeFilters > 0 && <Button variant="ghost" onClick={clearFilters}>پاک‌کردن فیلترها</Button>}
        </>}>
        <div className="flex flex-col gap-stack-md">
        <Select
          label="نوع"
          value={selectedType}
          onChange={(e) => setSelectedType(e.target.value)}
          options={[{ value: 'all', label: 'تمام انواع' }, ...CONTEXT_TYPE_OPTIONS]}
        />
        <Select
          label="وضعیت"
          value={selectedStatus}
          onChange={(e) => setSelectedStatus(e.target.value)}
          options={[{ value: 'all', label: 'تمام وضعیت‌ها' }, ...CONTEXT_STATUS_OPTIONS]}
        />
        <NodePickerField
          className={facetNames.length > 0 ? undefined : 'col-span-2 lg:col-span-1'}
          label="شاخهٔ درخت"
          nodes={nodes}
          value={selectedNode}
          onChange={setSelectedNode}
          extra={[{ value: 'all', label: 'تمام شاخه‌ها' }]}
        />
        {facetNames.length > 0 && (
          <Select
            label="بُعد"
            value={selectedFacet}
            onChange={(e) => setSelectedFacet(e.target.value)}
            options={[{ value: 'all', label: 'همهٔ بُعدها' }, ...facetNames.map((f) => ({ value: f, label: f }))]}
          />
        )}
        </div>
      </Dialog>
      {/* one row on a wide screen for however many filters there are (4, or 5 with «بُعد»), and on a narrow one no select left alone
          on its row: with an odd number of selects the last spans both columns */}
      <div className={`hidden md:grid grid-cols-2 gap-inline-md ${facetNames.length > 0 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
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
          options={[{ value: 'all', label: 'تمام انواع' }, ...CONTEXT_TYPE_OPTIONS]}
        />
        <Select
          label="وضعیت"
          value={selectedStatus}
          onChange={(e) => setSelectedStatus(e.target.value)}
          options={[{ value: 'all', label: 'تمام وضعیت‌ها' }, ...CONTEXT_STATUS_OPTIONS]}
        />
        <NodePickerField
          className={facetNames.length > 0 ? undefined : 'col-span-2 lg:col-span-1'}
          label="شاخهٔ درخت"
          nodes={nodes}
          value={selectedNode}
          onChange={setSelectedNode}
          extra={[{ value: 'all', label: 'تمام شاخه‌ها' }]}
        />
        {facetNames.length > 0 && (
          <Select
            label="بُعد"
            value={selectedFacet}
            onChange={(e) => setSelectedFacet(e.target.value)}
            options={[{ value: 'all', label: 'همهٔ بُعدها' }, ...facetNames.map((f) => ({ value: f, label: f }))]}
          />
        )}
      </div>

      {filteredObjects.length === 0 && (
        <EmptyState kind="filtered" title="با این فیلترها چیزی نیست" description="عبارت جستجو را عوض کن یا فیلترها را پاک کن." action={<Button variant="secondary" onClick={() => { setSearch(''); clearFilters(); }}>پاک‌کردن فیلترها</Button>} />
      )}

      {/* Mobile: card list */}
      {filteredObjects.length > 0 && (
        <div className="flex flex-col gap-stack-sm md:hidden">
          {filteredObjects.map((obj) => (
            <Card key={obj.id} padding="md" knowledge={obj.sample ? 'sample' : displayState(obj, partners)} onClick={() => onSelectObject(obj)} className="flex flex-col gap-stack-xs">
              <div className="flex items-start justify-between gap-inline-sm">
                <span className="headline text-text-default">{obj.title}</span>
                <span className="flex items-center gap-inline-xs"><TypeBadge value={obj.type} /><ReachBadge object={obj} />{obj.sample && <SampleBadge />}</span>
              </div>
              {!restatesTitle(obj.title, obj.content) && <p className="body-sm line-clamp-2 text-text-subtle">{obj.content}</p>}
              <p className="body-sm text-text-subtle">{obj.sample ? '' : `${DISPLAY_LABEL[displayState(obj, partners)]} · `}{getNodeLabel(obj.nodeId)} · از «{PROVENANCE_LABEL[obj.provenance]}»</p>
            </Card>
          ))}
        </div>
      )}

      {/* Desktop: table */}
      {filteredObjects.length > 0 && (
        <div className="hidden md:block">
          <Table
            caption="دانش این فضا"
            rows={rows}
            onRowClick={(row) => onSelectObject(row)}
            columns={[
              { key: 'title', label: 'عنوان', render: (r) => <span className="label text-text-default">{r.title}</span> },
              { key: 'type', label: 'نوع', render: (r) => <span className="flex items-center gap-inline-xs"><TypeBadge value={r.type} /><ReachBadge object={r} />{r.sample && <SampleBadge />}</span> },
              { key: 'status', label: 'وضعیت', render: (r) => <StatusBadge value={r.status} conflict={!r.sample && partners.has(r.id)} /> },
              { key: 'nodeId', label: 'شاخه', render: (r) => getNodeLabel(r.nodeId) },
              { key: 'provenance', label: 'منبع', render: (r) => PROVENANCE_LABEL[r.provenance] },
              { key: 'content', label: 'محتوا', render: (r) => <span className="line-clamp-1 max-w-overlay-xs text-text-subtle">{r.content}</span> },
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
