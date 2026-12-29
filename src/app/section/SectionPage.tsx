/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A section's own page (decisions §۱۷۷): a place of its own, not a filter on one of the five. It has the same lists as they do, each on this
 * branch alone; changing the list keeps the section and its reach, changing the reach keeps the list, and going to one of the five
 * leaves the section behind.
 */

import { useMemo } from 'react';
import { nowDate, nowMs } from '../../core/clock';
import { requestAdd } from '../../core/addRequest';
import { childSummaries, pathTo } from '../../core/nodeFocus';
import { SECTION_VIEWS, SECTION_VIEW_FA, hasSubs, sectionTitle } from '../../core/place';
import type { SectionPlace, SectionView } from '../../core/place';
import { sectionSummary } from '../../core/sectionSummary';
import { labelOf } from '../../core/nodeTree';
import { spaceCounter, thoughtTotal } from '../../core/thinkingSpace';
import { itemMenu } from '../../components/shared/itemMenu';
import { SectionCrumbs } from '../../components/section/SectionCrumbs';
import { SectionSummaryView } from '../../components/section/SectionSummaryView';
import { useAiStatus } from '../../services/aiStatus';
import { Button, Checkbox, EmptyState, PageHead, SegmentedControl } from '../../ui';
import { useViewAxis, viewEnterClass } from '../../ui/pageTransition';
import { WaitingPanel } from '../home/WaitingPanel';
import type { WaitingPanelProps } from '../home/WaitingPanel';
import { BasisTree } from '../knowledge/BasisTree';
import type { BasisTreeProps } from '../knowledge/BasisTree';
import { OutputsList } from '../outputs/OutputsList';
import type { OutputsListProps } from '../outputs/OutputsList';
import type { ReadyScope } from '../shared';
import { NotesList } from '../thinking/NotesList';
import type { NotesListProps } from '../thinking/NotesList';
import { ThoughtsList, useThoughtFilter } from '../thinking/ThoughtsList';
import type { ThoughtsListProps } from '../thinking/ThoughtsList';

type Lists = Omit<WaitingPanelProps, 'within'> & Omit<BasisTreeProps, 'branch' | 'showPast' | 'only'> & Omit<OutputsListProps, 'within'> & Omit<NotesListProps, 'within'> & Omit<ThoughtsListProps, 'within' | 'filter'>;
export type SectionPageProps = Lists & Pick<ReadyScope, 'openSection'> & { place: SectionPlace };

/** a filter of one list ends with it: its state is made here, so another list starts whole */
function SectionThoughts(p: SectionPageProps) {
  return <ThoughtsList {...p} within={p.place} filter={useThoughtFilter(p)} />;
}

function Summary(p: SectionPageProps) {
  const { place, data, nodes, workspaceContexts, thinking, myNotes, deliverables, reviewIdSet, openSection, openContext, openThought, openNotes, openThinkingSpace, setActiveTab, setFilesOpen, setFocusAsset, setEffectAside, setEffectNodeId } = p;
  const { nodeId, own } = place;
  const summary = useMemo(() => sectionSummary({ nodes, objects: workspaceContexts, relationships: data.relationships ?? [], thoughts: thinking, notes: myNotes, files: data.files, outputs: deliverables }, { nodeId, own }, nowDate()), [nodes, workspaceContexts, data.relationships, thinking, myNotes, data.files, deliverables, nodeId, own]);
  const subs = useMemo(() => {
    if (own) return [];
    const count = spaceCounter({ objects: workspaceContexts, notes: myNotes, thoughts: thinking, nodes });
    return childSummaries(nodes, workspaceContexts, (id) => thoughtTotal(count(id)), reviewIdSet, nodeId);
  }, [nodes, workspaceContexts, myNotes, thinking, reviewIdSet, nodeId, own]);
  const empty = summary.here.length + summary.thoughts.length + summary.notes.length + summary.outputs.length === 0;
  return (
    <div className="flex flex-col gap-stack-xl">
      <WaitingPanel {...p} within={place} />
      <SectionSummaryView
        nodes={nodes} nodeId={nodeId} summary={summary} subs={subs}
        onOpenSection={(id) => openSection(id)} onView={(view) => openSection(nodeId, { view, own })}
        onEffect={() => { setEffectAside(null); setEffectNodeId(nodeId); }}
        onOpenObject={(o) => openContext(o)} onOpenThought={(t) => (t.id ? openThought(t.id) : openThinkingSpace(nodeId))}
        onOpenNote={(n) => openNotes(n.nodeId, n.id)} onOpenFile={() => setFilesOpen(true)}
        onOpenOutput={(d) => { setActiveTab('assets'); setFocusAsset({ id: d.id, n: nowMs() }); }}
      />
      {empty && <EmptyState title={`هنوز چیزی در «${labelOf(nodes, nodeId, '')}» ننوشته‌ای`} action={<Button variant="secondary" iconStart="Plus" onClick={() => requestAdd({ kind: 'thought', nodeId })}>افزودن</Button>} />}
    </div>
  );
}

export function SectionPage(p: SectionPageProps) {
  const { place, nodes, openSection, openContext, openReading, openThinkingSpace, setAiRequest, setNodeDialog, setTemplateDraft, setThoughtDialog, setThreadNodeId } = p;
  const { managedEnabled } = useAiStatus();
  const { nodeId, view, own } = place;
  const axis = useViewAxis(view, SECTION_VIEWS);
  const node = nodes.find((n) => n.id === nodeId);
  if (!node) return null; // it has just been removed: useAppCore goes to the section above it
  const to = (next: Partial<SectionPlace>) => openSection(nodeId, { view, own, ...next });
  const up = pathTo(nodes, nodeId).at(-2);
  const lists: Record<SectionView, () => React.ReactNode> = {
    summary: () => <Summary {...p} />,
    notes: () => <NotesList {...p} within={place} />,
    thoughts: () => <SectionThoughts {...p} />,
    basis: () => <BasisTree {...p} branch={{ nodeId, own, page: true }} />,
    outputs: () => <OutputsList {...p} within={place} />,
  };
  return (
    <div className="mb-page-frame space-y-stack-lg" data-testid="section-page" onKeyDown={(e) => { if (up && e.altKey && e.key === 'ArrowUp' && !e.nativeEvent.isComposing) { e.preventDefault(); openSection(up.id); } }}>
      <div>
        <SectionCrumbs nodes={nodes} nodeId={nodeId} onOpen={(id) => openSection(id)} />
        <PageHead
          title={sectionTitle(nodes, place)}
          moreLabel={`کارهای بخش ${node.label}`}
          more={itemMenu('section', { managed: managedEnabled, folded: true }, {
            thoughts: () => openThinkingSpace(nodeId), request: () => setAiRequest({ scopeNodeId: nodeId }), read: () => openReading({ nodeId }), thread: () => setThreadNodeId(nodeId),
            addBasis: () => openContext(null, nodeId), addThought: () => setThoughtDialog({ nodeId }),
            addNote: () => requestAdd({ kind: 'note', nodeId, scoped: true }), addOutput: () => requestAdd({ kind: 'output', nodeId, scoped: true }), addFile: () => requestAdd({ kind: 'file', nodeId, scoped: true }),
            addSection: () => setNodeDialog({ kind: 'create', parentId: nodeId }),
            coach: () => setNodeDialog({ kind: 'coach', nodeId }), saveTemplate: () => setTemplateDraft({ kind: 'node', sourceId: nodeId, name: node.label }),
            rename: () => setNodeDialog({ kind: 'rename', nodeId }), reorder: () => setNodeDialog({ kind: 'move', nodeId }), delete: () => setNodeDialog({ kind: 'delete', nodeId }),
          })}
          // words only: the bar under it is icons, and this row belongs to the section, not to the app (§۱۷۷)
          views={<SegmentedControl label={`فهرست‌های ${node.label}`} fullWidth="phone" value={view} onChange={(v) => to({ view: v as SectionView })} items={SECTION_VIEWS.map((id) => ({ id, label: SECTION_VIEW_FA[id] }))} />}
        />
        {/* what the list holds, under the list's name: its reach, and the filters of the list itself (they come from the list). The title's row
            has no room for them: the title says all of it («فکرهای محصول و خدمت و زیربخش‌ها») */}
        <div className="mt-stack-sm flex items-center gap-inline-sm empty:hidden">
          {hasSubs(nodes, nodeId) && <Checkbox label="با زیربخش‌ها" checked={!own} onChange={(e: React.ChangeEvent<HTMLInputElement>) => to({ own: !e.target.checked })} />}
          <span id="thinking-filter-slot" className="ms-auto flex empty:hidden" /><span id="outputs-filter-slot" className="ms-auto flex empty:hidden" />
        </div>
      </div>
      <div key={view} className={viewEnterClass} data-axis={axis}>{lists[view]()}</div>
    </div>
  );
}
