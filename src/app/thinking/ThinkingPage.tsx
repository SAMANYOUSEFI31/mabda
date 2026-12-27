/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** Thinking: notes and thoughts. */

import { useEffect, useMemo, useState } from 'react';
import type { SpaceKind } from '../../core/thinkingSpace';
import { lineDraft } from '../../core/noteDraft';
import { optionsOf } from '../../core/decisionOptions';
import { requestAdd } from '../../core/addRequest';
import { Button, PageHead, SegmentedControl } from '../../ui';
import { PageSuspense, lazyNamed } from '../lazy';
import { switchPage, useViewAxis, viewEnterClass } from '../../ui/pageTransition';
import type { ReadyScope } from '../shared';
import { canvasWaiting, spaceCounter } from '../../core/thinkingSpace';
import { formatNumber } from '../../ui/format';
import { labelsOf } from '../../core/labels';

/** separate chunks: loaded the first time they are needed (src/app/lazy.tsx) */
const ThinkingSpace = lazyNamed(() => import('../../components/thinking/ThinkingSpace'), 'ThinkingSpace', { warm: true });

const NotesView = lazyNamed(() => import('../../components/thinking/NotesView'), 'NotesView', { warm: true });

const THINKING_ORDER = ['list', 'notes', 'canvas'] as const;

export type ThinkingPageProps = Pick<ReadyScope, 'noteShown' | 'openVersions' | 'setFilesOpen' | 'handleNoteToThought' | 'handleKeepAsNote' | 'upkeep' | 'waiting' | 'handleSetThoughtRest' | 'myNotes' | 'handleReopenThought' | 'contradictions' | 'vf' | 'currentWorkspace' | 'data' | 'focusNodeId' | 'goFocus' | 'setActiveTab' | 'setContextViewMode' | 'revealWhenThere' | 'openReviews' | 'openStale' | 'handleAssumptionWork' | 'handleReviewAssumption' | 'handleConvertItem' | 'handleDeriveThought' | 'handleReviseThought' | 'handleSynthesizeThought' | 'handleSetAsideThought' | 'createSection' | 'nodes' | 'openContext' | 'renderCanvas' | 'openDecisionOptions' | 'setSpaceNode' | 'spaceOwn' | 'setSpaceOwn' | 'setThinkingView' | 'setThoughtDialog' | 'spaceNode' | 'spaceKinds' | 'setSpaceKinds' | 'startSectionFromThought' | 'startThoughtAi' | 'thinking' | 'thinkingView' | 'workspaceContexts' | 'openWaiting' | 'extractingNoteId' | 'handleAddNote' | 'handleUpdateNote' | 'askDeleteNote' | 'handleExtractNote' | 'handleSplitNote'>;

export function ThinkingPage({ noteShown, openVersions, setFilesOpen, handleNoteToThought, handleKeepAsNote, upkeep, waiting, handleSetThoughtRest, myNotes, handleReopenThought, contradictions, vf, currentWorkspace, data, focusNodeId, goFocus, setActiveTab, setContextViewMode, revealWhenThere, openReviews, openStale, handleAssumptionWork, handleReviewAssumption, handleConvertItem, handleDeriveThought, handleReviseThought, handleSynthesizeThought, handleSetAsideThought, createSection, nodes, openContext, renderCanvas, openDecisionOptions, setSpaceNode, spaceOwn, setSpaceOwn, setThinkingView, setThoughtDialog, spaceNode, spaceKinds, setSpaceKinds, startSectionFromThought, startThoughtAi, thinking, thinkingView, workspaceContexts, openWaiting, extractingNoteId, handleAddNote, handleUpdateNote, askDeleteNote, handleExtractNote, handleSplitNote }: ThinkingPageProps) {
  const axis = useViewAxis(thinkingView, THINKING_ORDER);
  // what the list of thoughts is narrowed to. Held here, not in the list, so a look at the notes or the canvas and back keeps it. A count that names
  // kinds opens the list already narrowed (the first frame showed everything and the rest faded out after it), and is forgotten once applied
  const [kinds, setKinds] = useState<SpaceKind[]>(() => spaceKinds?.kinds ?? []);
  const [label, setLabel] = useState('');
  const [closedOpen, setClosedOpen] = useState(!!spaceKinds?.closed);
  useEffect(() => { if (spaceKinds) { setKinds(spaceKinds.kinds); setLabel(''); setClosedOpen(!!spaceKinds.closed); setSpaceKinds(undefined); } }, [spaceKinds]); // eslint-disable-line react-hooks/exhaustive-deps
  const knownLabels = useMemo(() => labelsOf(data.objects, data.thoughts, data.deliverables), [data.objects, data.thoughts, data.deliverables]);
  // §۷۶/§۸۳: the canvas is for arranging thoughts; what waits for a decision is decided on Home. The canvas names that group with
  // the same count (spaceCounter: what Home's «منتظر تو» counts) and opens it there
  const canvasWait = useMemo(() => canvasWaiting(spaceCounter({ objects: workspaceContexts, notes: data.notes, thoughts: thinking, nodes, relationships: data.relationships, contradictions: vf.contradictions ? contradictions : undefined, reviews: openReviews, outputs: openStale.length, upkeep })), [workspaceContexts, data.notes, thinking, nodes, data.relationships, vf.contradictions, contradictions, openReviews, openStale, upkeep]);
  const toWaiting = canvasWait.count > 0
    ? <Button size="sm" variant="ghost" iconStart="Inbox" onClick={() => openWaiting()}>{`منتظر تو (${formatNumber(canvasWait.count)})`}</Button>
    : undefined;
  return (
        <div className="space-y-stack-lg">
          {/* the page frame every page shares (decisions §۵۳ ۹): the header spans the frame like Home's; the list keeps the 680px
              reading column (§۵۱) with the filters in the margin beside it. Only the canvas takes the whole main area; the header stays
              in the frame in both views so the switch does not move under the pointer */}
          <div className="mb-page-frame"><PageHead
            title="فکر" context={currentWorkspace.name}
            info={{ term: 'فکر', text: 'هرچه داری و هنوز پایش نایستاده‌ای این‌جاست: فکرهایی که باید تکلیفشان روشن شود، و یادداشت‌ها و فایل‌هایی که همان‌طور که هستند نگه داشته‌ای، مثل صورت‌جلسه. فقط با تأیید خودت به مبنا می‌رود.' }}
            // the list's «فیلترها (n)» (ThinkingSpace puts it here: its state is the list's); the canvas has its own tools
            tools={thinkingView !== 'canvas' ? <span id="thinking-filter-slot" className="contents" /> : toWaiting}
            // adding a thought is the top bar's «افزودن» (and the phone bar's): one way for one thing (patterns.md §۳)
            views={<SegmentedControl
              label="نمای فکر"
              fullWidth="phone"
              value={thinkingView}
              onChange={(id) => switchPage(() => setThinkingView(id as typeof thinkingView))}
              items={[{ id: 'list', label: 'فکرها', icon: 'Thought' }, { id: 'notes', label: 'یادداشت‌ها', icon: 'StickyNote' }, { id: 'canvas', label: 'بوم', icon: 'Presentation' }]}
            />}
          /></div>
          {/* keyed by the view: a new view fades in place like a new page (taste-review.md «تعویض نما»), built in a transition */}
          <div key={thinkingView} className={viewEnterClass} data-axis={axis}>
          {thinkingView === 'canvas' ? renderCanvas('thinking') : thinkingView === 'notes' ? (
            <div className="mb-page-frame">
            <PageSuspense><NotesView
              notes={myNotes}
              nodes={nodes}
              objects={workspaceContexts}
              thoughts={thinking}
              nodeId={spaceNode}
              own={spaceOwn}
              onNodeChange={(id) => { setSpaceNode(id); setSpaceOwn(false); }}
              onOwnChange={setSpaceOwn}
              shown={noteShown}
              files={{ count: data.files.length, onOpen: () => setFilesOpen(true) }}
              onOpenObject={(o) => openContext(o)}
              handlers={{ extractingId: extractingNoteId, onAdd: handleAddNote, onUpdate: handleUpdateNote, onDelete: askDeleteNote, onExtract: handleExtractNote, onSplit: handleSplitNote, onToThought: handleNoteToThought, onVersions: (id) => openVersions('note', id), onToBasis: (note, raw) => openContext(lineDraft(note, raw), note.nodeId) }}
            /></PageSuspense>
            </div>
          ) : (
            <div className="mb-page-frame">
            <PageSuspense><ThinkingSpace
        workspaceId={currentWorkspace.id}
        objects={workspaceContexts}
        notes={myNotes}
        nodes={nodes}
        relationships={data.relationships}
        thoughts={thinking}
        nodeId={spaceNode}
        kinds={kinds}
        onKindsChange={setKinds}
        label={label}
        onLabelChange={setLabel}
        closedOpen={closedOpen}
        onClosedOpenChange={setClosedOpen}
        own={spaceOwn}
        onOwnChange={setSpaceOwn}
        onNodeChange={(id) => { setSpaceNode(id); setSpaceOwn(false); }}
        onNewThought={() => requestAdd({ kind: 'thought', nodeId: spaceNode, scoped: true })}
        onOptions={(item) => void openDecisionOptions(item)}
        optionTitles={(item) => optionsOf((data?.notes ?? []).find((n) => n.id === item.noteId)?.content ?? '', item.endLine ?? item.line, workspaceContexts, nodes).map((o) => o.title)}
        optionCount={(item) => optionsOf((data?.notes ?? []).find((n) => n.id === item.noteId)?.content ?? '', item.endLine ?? item.line, workspaceContexts, nodes).length}
        onToKnowledge={handleConvertItem}
        onReviseThought={handleReviseThought}
        order={waiting}
        onSetRest={handleSetThoughtRest}
        knownLabels={knownLabels}
        onCreateSection={createSection}
        onDeriveThought={handleDeriveThought}
        onSetAside={(item) => void handleSetAsideThought(item)}
        onKeepAsNote={(item) => void handleKeepAsNote(item)}
        onReopen={handleReopenThought}
        onSynthesizeThought={handleSynthesizeThought}
        onThinkWithAi={startThoughtAi}
        onOpenObject={(o) => openContext(o)}
        assumption={{ onWork: handleAssumptionWork, onReview: handleReviewAssumption }}
              onToSection={(item) => startSectionFromThought(item)}
              // into that section of the truth (the «بخش» control shows where she is and the way out), in the structure view
              onGoToNode={(nodeId) => { goFocus(nodeId); setContextViewMode('doc'); setActiveTab('context'); revealWhenThere(`node-${nodeId}`); }}
            /></PageSuspense>
            </div>
          )}
          </div>
        </div>
  );
}
