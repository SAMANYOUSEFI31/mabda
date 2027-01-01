/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** Source of truth («منبع»): the structure, the table and the map of the knowledge. */

import { labelOf } from '../../core/nodeTree';
import { useMemo, useRef, useState } from 'react';
import { labelsOf } from '../../core/labels';
import { inDocument } from '../../core/contextMarkdown';
import { isActiveContext } from '../../core/contextStatus';
import { NO_TRUTH_FILTER, filterOn, inSection, inTruthFilter } from '../../core/truthFilter';
import type { TruthFilter } from '../../core/truthFilter';
import { TRUTH_FILTER_SLOT, TruthFilters, filterWords } from '../../components/knowledge/TruthFilters';
import { BasisTree } from './BasisTree';
import type { BasisTreeProps } from './BasisTree';
import { NodePicker } from '../../components/structure/NodePicker';
import { Button, PageEnd, PageHead, SegmentedControl, formatNumber } from '../../ui';
import type { MenuItem } from '../../ui';
import { requestAdd } from '../../core/addRequest';
import { PageSuspense, lazyNamed } from '../lazy';
import { pageEnterClass, switchPage, useEnterOnChange, useViewAxis, viewEnterClass } from '../../ui/pageTransition';
import type { ReadyScope } from '../shared';
import { useAiStatus } from '../../services/aiStatus';

/** separate chunks: loaded the first time they are needed (src/app/lazy.tsx) */
import { BasisEmpty } from '../../components/knowledge/BasisEmpty';
const ContextTableView = lazyNamed(() => import('../../components/knowledge/ContextTableView'), 'ContextTableView', { warm: true });
const DocWorkspace = lazyNamed(() => import('../../components/knowledge/DocWorkspace'), 'DocWorkspace', { warm: true });

const NO_RELATIONS: import('../../types').ContextRelationship[] = [];
const VIEW_ORDER = ['doc', 'canvas', 'read', 'table'] as const;

export type KnowledgePageProps = Omit<BasisTreeProps, 'branch' | 'only' | 'showPast'> & Pick<ReadyScope, 'approvals' | 'arrange' | 'contextViewMode' | 'createSection' | 'currentWorkspace' | 'openMemory' | 'openThinkingSpace' | 'pageFilter' | 'renderCanvas' | 'reviewIdSet' | 'setArchiveOpen' | 'setContextViewMode' | 'setIsStarterOpen' | 'narrow'>;

export function KnowledgePage(p: KnowledgePageProps) {
  const { approvals, arrange, contextViewMode, contradictions, createSection, currentWorkspace, data, nodes, openContext, openMemory, openReading, openThinkingSpace, pageFilter, renderCanvas, reviewIdSet, setArchiveOpen, setContextViewMode, setFilesOpen, setIsStarterOpen, narrow, workspaceContexts } = p;
  /** a filter of this page, not where she is: a new visit starts without it, back brings it (§۱۹۳) */
  const sectionId = pageFilter.nodeId ?? null;
  // processing a file is Mabda's own AI: with it frozen (MABDA_MANAGED_AI off) a file is only kept, and the words say only that
  const { managedEnabled } = useAiStatus();
  // the files are an occasional task (§۵۴ ۱۴): a side panel (ShellDialogs) from «⋯ › فایل‌ها» and from «فکر», not a tail under every section
  // the four views sit side by side in the switch: the new one comes from the side of its key (pageTransition.ts)
  const axis = useViewAxis(contextViewMode, VIEW_ORDER);
  // a section picked inside «سند»/«جدول» fades in as a page does; entering the view itself already moves (no second entrance on top)
  const sectionEnter = useEnterOnChange(contextViewMode, sectionId ?? '') ? pageEnterClass : undefined;
  // «گذشته‌ها» is a view option (what to show, how much), used now and then: in «⋯» with its count, not a switch on a row of the
  // page's own (root-cause audit, the role table: «گزینهٔ نمایش» goes in the view's menu)
  const showPast = !!pageFilter.past;
  // which part of the tree the page shows: one filter in the title row, the same in all four views. A section's name in «ساختار» goes to
  // the section's own page instead: a name is a place, this control is a filter
  const scopeBtn = useRef<HTMLButtonElement>(null);
  const [scopeOpen, setScopeOpen] = useState(false);
  const scopeLabel = sectionId ? labelOf(nodes, sectionId) || undefined : undefined;
  const scope = nodes.length > 0 && (
    <>
      <Button ref={scopeBtn} personal={!!sectionId} size="sm" variant={sectionId ? 'secondary' : 'ghost'} iconStart="FolderTree" iconEnd="ChevronDown" aria-haspopup="dialog" aria-expanded={scopeOpen} aria-label={`بخش: ${scopeLabel ?? 'همهٔ بخش‌ها'}`} onClick={() => setScopeOpen((o) => !o)}>{scopeLabel ?? 'همهٔ بخش‌ها'}</Button>
      <NodePicker open={scopeOpen} onClose={() => setScopeOpen(false)} anchor={scopeBtn} title="کدام بخش را ببینی؟" nodes={nodes} value={sectionId ?? ''}
        extra={[{ value: '', label: 'همهٔ بخش‌ها' }]} onPick={(v) => { setScopeOpen(false); narrow({ nodeId: v || undefined }); }} />
    </>
  );
  const pastCount = workspaceContexts.filter((o) => o.status === 'Superseded').length;
  const moreItems: MenuItem[] = [
                  ...(contextViewMode === 'doc' && pastCount > 0 ? [{ label: showPast ? `پنهان کردن گذشته‌ها (${formatNumber(pastCount)})` : `نمایش گذشته‌ها (${formatNumber(pastCount)})`, icon: 'Replace' as const, onSelect: () => narrow({ past: !showPast }) }, { divider: true }] : []),
                  ...(managedEnabled ? [{ label: 'افزودن فایل', icon: 'Upload' as const, onSelect: () => requestAdd({ kind: 'file', nodeId: sectionId ?? undefined, scoped: true }) }] : []),
                  // «یا حافظه» only while another tool's memory can really be read (the managed AI); otherwise the dialog is the document alone
                  ...(managedEnabled ? [{ label: 'حافظهٔ ابزار دیگر', icon: 'FolderInput' as const, onSelect: () => openMemory('memory') }] : []),
                  ...(data.files.length ? [{ label: `فایل‌ها (${formatNumber(data.files.length)})`, icon: 'Paperclip' as const, onSelect: () => setFilesOpen(true) }] : []),
                  // her own saved sections (§۵۳ ۱۱, §۵۹): a space's starting tree is chosen when it is made, not here
                  { label: 'قالب‌های بخش', icon: 'LayoutTemplate', onSelect: () => setIsStarterOpen(true) },
                  { divider: true },
                  { label: 'بایگانی و حذف‌های اخیر', icon: 'Archive', onSelect: () => setArchiveOpen(true) },
                ];
  // «فیلترها» (§۱۱۳): one choice of kind, state and label for the four views, beside «بخش», and it stays when the view changes
  const filter: TruthFilter = pageFilter;
  const setFilter = ({ type, state, label }: TruthFilter) => narrow({ type, state, label });
  const clearFilter = () => narrow(NO_TRUTH_FILTER);
  /** «نشان بده چه در راه است» of the map is on */
  const [mapPending, setMapPending] = useState(false);
  const filtering = filterOn(filter) > 0;
  const words = filterWords(filter);
  /** what this view shows before it is narrowed: each view has its own share of the space (the document only the truth in force). A state the view
   *  hides at rest (the replaced in «ساختار», the suggestions on the map) is no choice of its filter, or pressing it would ADD rows (§۱۲۵); one
   *  brought along from another view stays what she asked for */
  const inView = useMemo(() => {
    const here = inSection(nodes, sectionId);
    if (contextViewMode === 'table') return [...workspaceContexts, ...(data.samples ?? [])].filter(here);
    if (contextViewMode === 'read') return workspaceContexts.filter((o) => here(o) && inDocument(o));
    if (contextViewMode === 'canvas') return workspaceContexts.filter((o) => here(o) && isActiveContext(o) && (o.status !== 'Proposed' || mapPending || filter.state === 'Proposed'));
    return workspaceContexts.filter((o) => here(o) && (isActiveContext(o) || (o.status === 'Superseded' && (showPast || filter.state === 'Superseded'))));
  }, [nodes, sectionId, contextViewMode, workspaceContexts, data.samples, showPast, mapPending, filter.state]);
  const left = useMemo(() => (filtering ? inView.filter((o) => inTruthFilter(o, filter, reviewIdSet)) : inView), [filtering, inView, filter, reviewIdSet]);
  const keep = useMemo(() => new Set(left.map((o) => o.id)), [left]);
  const knownLabels = useMemo(() => labelsOf(data.objects, data.thoughts, data.deliverables), [data.objects, data.thoughts, data.deliverables]);
  const basisEmpty = <BasisEmpty nodes={nodes} focusNodeId={sectionId} onAdd={(nodeId) => openContext(null, nodeId)} />;
  return (
        <div className="space-y-stack-lg">
          {/* the page frame every page shares (decisions §۵۳ ۹; only «نمای کلی», a canvas, takes the whole main area); the four views are one choice, all visible (patterns.md «نماها»);
              the page's occasional tasks under «⋯», at the end of the title's row on a phone (PageHead) */}
          <div className="mb-page-frame"><PageHead
            title="مبنا" context={currentWorkspace.name}
            info={{ term: 'مبنا', text: 'آنچه از آن مطمئنی، در بخش‌های یک درخت؛ هر خروجی از همین ساخته می‌شود. ◆ تأییدشده: در خروجی‌ها به کار می‌رود. ◇ پیشنهاد: هنوز تأیید نشده و در خروجی‌ها به کار نمی‌رود. نشان دوتایی زرد یعنی قدیمی: پیش از استفاده یک نگاه می‌خواهد.' }}
            // the structure's tally («۴۳ حقیقت · ۱ قدیمی»): ContextTreeDocView puts it here, by the title (its numbers are the view's)
            tools={<>{scope}<span id={TRUTH_FILTER_SLOT} className="contents" /></>}
            // saved requests are reused now and then, not a step of reading or writing truth: «⋯» at every width, as on Outputs and
            // Home (buttons.md «پیدا یا زیر ⋯»; it was a button on a computer and in «⋯» on a phone, the place decided by the room)
            moreLabel="کارهای دیگر مبنا"
            more={moreItems}
            views={<SegmentedControl
              label="نمای مبنا"
              fullWidth="phone"
              value={contextViewMode}
              onChange={(id) => switchPage(() => setContextViewMode(id as 'doc' | 'read' | 'table' | 'canvas'))}
              items={[
                { id: 'doc', label: 'ساختار', icon: 'FolderTree' },
                { id: 'canvas', label: 'نمای کلی', icon: 'Workflow' },
                { id: 'read', label: 'سند', icon: 'BookOpenText' },
                { id: 'table', label: 'جدول', icon: 'Table2' },
              ]}
            />}
          /></div>

          <div className="mb-page-frame empty:hidden"><TruthFilters objects={inView} reviews={reviewIdSet} value={filter} onChange={setFilter} shown={contextViewMode === 'canvas' ? undefined : left.length} onRead={(label) => openReading({ label })} /></div>
          {/* keyed by the view: a new view fades in place like a new page (taste-review.md «تعویض نما»), built in a transition */}
          <div key={contextViewMode} className={viewEnterClass} data-axis={axis}>
          {contextViewMode === 'canvas' ? renderCanvas('truth', filtering ? { keep, words, pending: filter.state === 'Proposed', onClear: clearFilter } : undefined, setMapPending) : <div className="mb-page-frame space-y-stack-lg">
          {contextViewMode === 'read' ? (
            // a section chosen in the side bar is a new place, like a page: it arrives with the page's own entrance (motion.md);
            // «ساختار» has its own («رفتن به عمق»), «سند» and «جدول» had none, so a click there seemed to do nothing (round 4)
            <div key={sectionId ?? ''} className={sectionEnter}>
            <PageSuspense><DocWorkspace
                nodes={nodes}
                objects={workspaceContexts}
                relationships={data.relationships}
                approvals={approvals}
                reviews={reviewIdSet}
                fileName={currentWorkspace.name}
                empty={basisEmpty}
                onAddToNode={(nodeId) => openContext(null, nodeId)}
                onOpenSuggestions={() => openThinkingSpace()}
                focusNodeId={sectionId}
                onShowAll={() => { narrow({ nodeId: undefined, ...NO_TRUTH_FILTER }); }}
                only={filtering ? { objects: left, words: words.join('، '), onClear: clearFilter } : undefined}
              /></PageSuspense>
            </div>
          ) : contextViewMode === 'doc' ? (
            <BasisTree {...p} branch={pageFilter.nodeId ? { nodeId: pageFilter.nodeId, own: pageFilter.own } : undefined} showPast={showPast} only={filtering ? { objects: left, onClear: clearFilter } : undefined} />
          ) : (
            <div key={sectionId ?? ''} className={sectionEnter}>
            <PageSuspense><ContextTableView
                objects={left}
                known={workspaceContexts}
                conflicts={contradictions}
                reviews={reviewIdSet}
                nodes={nodes}
                onSelectObject={(obj) => openContext(obj)}
                empty={basisEmpty}
                search={pageFilter.search}
                onSearch={(search) => narrow({ search })}
                onClearFilters={filtering ? clearFilter : undefined}
                relationships={data.relationships ?? NO_RELATIONS}
                onArrange={arrange}
                knownLabels={knownLabels}
                onCreateSection={createSection}
              /></PageSuspense>
            </div>
          )}

          </div>}
          {contextViewMode !== 'canvas' && <div className="mb-page-frame"><PageEnd figure="basis" whole={inView.length > 0 && !filtering && !sectionId && !(contextViewMode === 'table' && pageFilter.search)} /></div>}
          </div>
        </div>
  );
}
