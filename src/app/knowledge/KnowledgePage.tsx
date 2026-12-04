/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** Source of truth («منبع»): the structure, the table and the map of the knowledge. */

import { ContextTreeDocView } from '../../components/knowledge/ContextTreeDocView';
import { labelOf } from '../../core/nodeTree';
import { effectiveObjects } from '../../core/effectiveContext';
import { dataApi } from '../../services/dataApi';
import { useMemo, useRef, useState } from 'react';
import { spaceCounter, thoughtTotal } from '../../core/thinkingSpace';
import type { SectionCounts } from '../../components/knowledge/ContextTreeDocView';
import { NodePicker } from '../../components/structure/NodePicker';
import { Button, Dialog, EmptyState, PageHead, SegmentedControl, formatNumber } from '../../ui';
import type { MenuItem } from '../../ui';
import { requestAdd } from '../../core/addRequest';
import { PageSuspense, lazyNamed } from '../lazy';
import { pageEnterClass, switchPage, useEnterOnChange, useViewAxis, viewEnterClass } from '../../ui/pageTransition';
import type { ReadyScope } from '../shared';
import { useAiStatus } from '../../services/aiStatus';

/** separate chunks: loaded the first time they are needed (src/app/lazy.tsx) */
const ContextTableView = lazyNamed(() => import('../../components/knowledge/ContextTableView'), 'ContextTableView', { warm: true });
const DocWorkspace = lazyNamed(() => import('../../components/knowledge/DocWorkspace'), 'DocWorkspace', { warm: true });
const FilesPanel = lazyNamed(() => import('../../components/files/FilesPanel'), 'FilesPanel');

const NO_COUNTS: SectionCounts = { thoughts: 0, waiting: 0 };
const VIEW_ORDER = ['doc', 'canvas', 'read', 'table'] as const;

export type KnowledgePageProps = Pick<ReadyScope, 'approvals' | 'askDeleteNote' | 'contextViewMode' | 'contradictions' | 'currentWorkspace' | 'data' | 'deliverables' | 'extractingNoteId' | 'filesOpen' | 'setFilesOpen' | 'focusNodeId' | 'focusNotes' | 'goFocus' | 'handleAddNote' | 'handleDeleteFile' | 'handleDeleteSamples' | 'handleMoveFile' | 'handleExtractNote' | 'handleProcessFile' | 'handleSplitNote' | 'handleUpdateNote' | 'handleUploadFile' | 'nodeOp' | 'nodes' | 'openContext' | 'openThinkingSpace' | 'quota' | 'renderCanvas' | 'reviewIdSet' | 'reviewNeeds' | 'setAiRequest' | 'setActiveTab' | 'setArchiveOpen' | 'setContextViewMode' | 'setEffectNodeId' | 'openMemory' | 'setIsImportOpen' | 'setIsPacksOpen' | 'setIsStarterOpen' | 'setNodeDialog' | 'setReadNodeId' | 'setTemplateDraft' | 'setThoughtDialog' | 'setThreadNodeId' | 'thinking' | 'toast' | 'vf' | 'wid' | 'workspaceContexts'>;

export function KnowledgePage({ approvals, askDeleteNote, contextViewMode, contradictions, currentWorkspace, data, deliverables, extractingNoteId, filesOpen, setFilesOpen, focusNodeId, focusNotes, goFocus, handleAddNote, handleDeleteFile, handleDeleteSamples, handleMoveFile, handleExtractNote, handleProcessFile, handleSplitNote, handleUpdateNote, handleUploadFile, nodeOp, nodes, openContext, openThinkingSpace, quota, renderCanvas, reviewIdSet, reviewNeeds, setAiRequest, setActiveTab, setArchiveOpen, setContextViewMode, setEffectNodeId, openMemory, setIsImportOpen, setIsPacksOpen, setIsStarterOpen, setNodeDialog, setReadNodeId, setTemplateDraft, setThoughtDialog, setThreadNodeId, thinking, toast, vf, wid, workspaceContexts }: KnowledgePageProps) {
  // processing a file is Mabda's own AI: with it frozen (MABDA_MANAGED_AI off) a file is only kept, and the words say only that
  const { managedEnabled } = useAiStatus();
  // «N فکر باز» and «N منتظر تو»: counted by the thinking space's own rule, with the same inputs it is opened with (contradictions only
  // when shown), so the number is what the page it opens lists. TWO scopes, by what the number sits on (docs/ux/roots.md ر۷):
  //   - a section's own row (its sub-sections are open right below it, with their own rows): the section ALONE, and it opens «فکر»
  //     on «فقط همین بخش». Counting the sub-tree there said «۸» above a child's «۷» (15 on screen for 8) beside «یادداشت‌ها (۱)», which
  //     counts the section alone;
  //   - a closed «زیربخش‌ها» card (its insides are hidden): the whole sub-tree
  const [ownCounts, treeCounts] = useMemo(() => {
    const count = spaceCounter({ objects: workspaceContexts, notes: data.notes, thoughts: thinking, nodes, relationships: data.relationships, contradictions: vf.contradictions ? contradictions : undefined, reviews: reviewIdSet });
    const of = (own: boolean) => new Map<string, SectionCounts>(nodes.map((n) => { const c = count(n.id, own); return [n.id, { thoughts: thoughtTotal(c), waiting: c.waiting }]; }));
    return [of(true), of(false)];
  }, [workspaceContexts, data.notes, data.relationships, thinking, nodes, contradictions, vf.contradictions, reviewIdSet]);
  // the files are an occasional task (§۵۴ ۱۴): a side panel from «⋯ › فایل‌ها», not a tail under every section
  // the four views sit side by side in the switch: the new one comes from the side of its key (pageTransition.ts)
  const axis = useViewAxis(contextViewMode, VIEW_ORDER);
  // a section picked inside «سند»/«جدول» fades in as a page does; entering the view itself already moves (no second entrance on top)
  const sectionEnter = useEnterOnChange(contextViewMode, focusNodeId ?? '') ? pageEnterClass : undefined;
  // «گذشته‌ها» is a view option (what to show, how much), used now and then: in «⋯» with its count, not a switch on a row of the
  // page's own (root-cause audit, the role table: «گزینهٔ نمایش» goes in the view's menu)
  const [showPast, setShowPast] = useState(false);
  // which part of the tree the page shows («بخش»): the sidebar lists the main sections on a computer, but a phone has no sidebar,
  // the map and the table had no way in from the page itself, and a deeper section was only a sidebar away from none. One control
  // in the title row, the same in all four views (the sidebar stays a shortcut to it, not the only door)
  const scopeBtn = useRef<HTMLButtonElement>(null);
  const [scopeOpen, setScopeOpen] = useState(false);
  const scopeLabel = focusNodeId ? labelOf(nodes, focusNodeId) || undefined : undefined;
  const scope = nodes.length > 0 && (
    <>
      <Button ref={scopeBtn} personal={!!focusNodeId} size="sm" variant={focusNodeId ? 'secondary' : 'ghost'} iconStart="FolderTree" iconEnd="ChevronDown" aria-haspopup="dialog" aria-expanded={scopeOpen} aria-label={`بخش: ${scopeLabel ?? 'همهٔ بخش‌ها'}`} onClick={() => setScopeOpen((o) => !o)}>{scopeLabel ?? 'همهٔ بخش‌ها'}</Button>
      <NodePicker open={scopeOpen} onClose={() => setScopeOpen(false)} anchor={scopeBtn} title="کدام بخش را ببینی؟" nodes={nodes} value={focusNodeId ?? ''}
        extra={[{ value: '', label: 'همهٔ بخش‌ها' }]} onPick={(v) => { setScopeOpen(false); goFocus(v || null); }} />
    </>
  );
  const pastCount = workspaceContexts.filter((o) => o.status === 'Superseded').length;
  const moreItems: MenuItem[] = [
                  ...(contextViewMode === 'doc' && pastCount > 0 ? [{ label: showPast ? `پنهان کردن گذشته‌ها (${formatNumber(pastCount)})` : `نمایش گذشته‌ها (${formatNumber(pastCount)})`, icon: 'Replace' as const, onSelect: () => setShowPast((v) => !v) }, { divider: true }] : []),
                  ...(vf.packs ? [{ label: 'بسته‌های دانش', icon: 'Bookmark' as const, onSelect: () => setIsPacksOpen(true) }, { divider: true } as const] : []),
                  ...(managedEnabled ? [{ label: 'افزودن فایل', icon: 'Upload' as const, onSelect: () => requestAdd({ kind: 'file', nodeId: focusNodeId ?? undefined, scoped: true }) }] : []),
                  // «یا حافظه» only while another tool's memory can really be read (the managed AI); otherwise the dialog is the document alone
                  { label: 'وارد کردن متن', icon: 'FolderInput', onSelect: () => setIsImportOpen(true) },
                  ...(managedEnabled ? [{ label: 'حافظهٔ ابزار دیگر', icon: 'FolderInput' as const, onSelect: () => openMemory('memory') }] : []),
                  ...(data.files.length ? [{ label: `فایل‌ها (${formatNumber(data.files.length)})`, icon: 'Paperclip' as const, onSelect: () => setFilesOpen(true) }] : []),
                  // her own saved sections (§۵۳ ۱۱, §۵۹): a space's starting tree is chosen when it is made, not here
                  { label: 'قالب‌های بخش', icon: 'LayoutTemplate', onSelect: () => setIsStarterOpen(true) },
                  { divider: true },
                  { label: 'بایگانی و حذف‌های اخیر', icon: 'Archive', onSelect: () => setArchiveOpen(true) },
                ];
  return (
        <div className="space-y-stack-lg">
          {/* the page frame every page shares (decisions.md §۵۳ ۹; only «نمای کلی», a canvas, takes the whole main area); the four views are one choice, all visible (patterns.md «نماها»);
              the page's occasional tasks under «⋯», at the end of the title's row on a phone (PageHead) */}
          <div className="mb-page-frame"><PageHead
            title="حقیقت" context={currentWorkspace.name}
            info={{ term: 'حقیقت', text: 'آنچه از آن مطمئنی، در بخش‌های یک درخت؛ هر خروجی از همین ساخته می‌شود. ◆ حقیقت: تأییدشده. ◇ پیشنهاد: هنوز تأیید نشده و در خروجی‌ها به کار نمی‌رود. نشان دوتایی زرد یعنی قدیمی: چیزی که به آن تکیه دارد عوض شده؛ پیش از استفاده نگاهش کن.' }}
            // the structure's tally («۴۳ حقیقت · ۱ قدیمی»): ContextTreeDocView puts it here, by the title (its numbers are the view's)
            tools={scope}
            // saved requests are reused now and then, not a step of reading or writing truth: «⋯» at every width, as on Outputs and
            // Home (buttons.md «پیدا یا زیر ⋯»; it was a button on a computer and in «⋯» on a phone, the place decided by the room)
            moreLabel="کارهای دیگر حقیقت"
            more={moreItems}
            views={<SegmentedControl
              label="نمای حقیقت"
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

          {/* keyed by the view: a new view fades in place like a new page (taste-review.md «تعویض نما»), built in a transition */}
          <div key={contextViewMode} className={viewEnterClass} data-axis={axis}>
          {contextViewMode === 'canvas' ? renderCanvas('truth') : <div className="mb-page-frame space-y-stack-lg">
          {contextViewMode === 'read' ? (
            // a section chosen in the side bar is a new place, like a page: it arrives with the page's own entrance (motion.md);
            // «ساختار» has its own («رفتن به عمق»), «سند» and «جدول» had none, so a click there seemed to do nothing (round 4)
            <div key={focusNodeId ?? ''} className={sectionEnter}>
            <PageSuspense><DocWorkspace
                nodes={nodes}
                objects={workspaceContexts}
                relationships={data.relationships}
                approvals={approvals}
                reviews={reviewIdSet}
                fileName={currentWorkspace.name}
                empty={<EmptyState title="هنوز حقیقتی این‌جا نیست" description="هرچه از آن مطمئنی را با «افزودن» بنویس، یا فکری را تأیید کن." />}
                onOpenSuggestions={() => openThinkingSpace()}
                focusNodeId={focusNodeId}
                onShowAll={() => goFocus(null)}
              /></PageSuspense>
            </div>
          ) : contextViewMode === 'doc' ? (
            <ContextTreeDocView
              showPast={showPast}
              objects={workspaceContexts}
              conflicts={contradictions}
              deliverables={deliverables}
              onOpenAssets={() => setActiveTab('assets')}
              relationships={data.relationships ?? []}
              staleIds={reviewIdSet}
              reviews={reviewNeeds}
              openCounts={treeCounts}
              focusId={focusNodeId}
              onFocus={goFocus}
              nodes={nodes}
              notes={data.notes}
              files={data.files}
              extractingNoteId={extractingNoteId}
              onSelectObject={(obj) => openContext(obj)}
              onAddNewToNode={(nodeId) => openContext(null, nodeId)}
              onNodeAction={setNodeDialog}
              onChatWithNode={(nodeId) => setAiRequest({ scopeNodeId: nodeId })}
              onReadNode={setReadNodeId}
              onShowEffect={setEffectNodeId}
              effectCount={(id) => effectiveObjects(id, workspaceContexts, nodes, data.relationships ?? [], new Date()).length}
              openCount={(id) => ownCounts.get(id) ?? NO_COUNTS}
              onOpenThinking={(id, kinds, own) => openThinkingSpace(id, kinds, own)}
              onNewThought={(id) => setThoughtDialog({ nodeId: id })}
              onSplitNote={handleSplitNote}
              samples={data.samples ?? []}
              onDeleteSamples={handleDeleteSamples}
              onSaveAsTemplate={(nodeId) => setTemplateDraft({ kind: 'node', sourceId: nodeId, name: labelOf(nodes, nodeId, '') })}
              onOpenThread={setThreadNodeId}
              onOpenAiRequest={(nodeId) => setAiRequest({ scopeNodeId: nodeId })}
              openNotesFor={focusNotes}
              onReorderNode={async (nodeId, index) => { await nodeOp(() => dataApi.moveNode(wid, nodeId, nodes.find((n) => n.id === nodeId)?.parentId ?? '', index)); }}
              onUploadFile={async (file, nodeId) => { const r = await handleUploadFile(file, nodeId); if (r) toast.show({ intent: 'success', message: managedEnabled ? 'فایل اضافه شد؛ برای بیرون کشیدن دانش از آن، در «⋯ › فایل‌ها» پردازشش کن.' : 'فایل کنار این بخش نگه داشته شد؛ در «⋯ › فایل‌ها» پیدایش می‌کنی.', action: { label: 'فایل‌ها', onClick: () => setFilesOpen(true) } }); }}
              onAddNote={handleAddNote}
              onUpdateNote={handleUpdateNote}
              onDeleteNote={askDeleteNote}
              onExtractNote={handleExtractNote}
            />
          ) : (
            <div key={focusNodeId ?? ''} className={sectionEnter}>
            <PageSuspense><ContextTableView
                objects={workspaceContexts}
                conflicts={contradictions}
                reviews={reviewIdSet}
                nodes={nodes}
                onSelectObject={(obj) => openContext(obj)}
                samples={data.samples ?? []}
                focusNodeId={focusNodeId}
              /></PageSuspense>
            </div>
          )}

          {/* the files (§۵۴ ۱۴): each section already shows its own files where they belong; the whole list (process, move, delete)
              is an occasional task, so it opens beside the page from «⋯ › فایل‌ها» instead of waiting at the end of a long page */}
          <Dialog open={filesOpen} onClose={() => setFilesOpen(false)} side size="lg" title={`فایل‌ها (${formatNumber(data.files.length)})`} description={managedEnabled ? 'فایل‌ها خودشان حقیقت نیستند؛ از هرکدام دانش بیرون بکش و پیشنهادها را در «فکر» تأیید کن.' : 'فایل‌ها خودشان حقیقت نیستند؛ فقط کنار بخششان می‌مانند.'}>
            {filesOpen && <div id="source-files"><PageSuspense><FilesPanel
            files={data.files}
            nodes={nodes}
            quota={quota}
            onUpload={handleUploadFile}
            onProcess={handleProcessFile}
            onDelete={handleDeleteFile}
            onMove={handleMoveFile}
          /></PageSuspense></div>}
          </Dialog>
          </div>}
          </div>
        </div>
  );
}
