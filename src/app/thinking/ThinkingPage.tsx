/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** Thinking: notes and thoughts. */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { SpaceKind } from '../../core/thinkingSpace';
import { lineDraft } from '../../core/noteDraft';
import { requestAdd } from '../../core/addRequest';
import { Button, PageHead, SegmentedControl } from '../../ui';
import { PageSuspense, lazyNamed } from '../lazy';
import { switchPage, useViewAxis, viewEnterClass } from '../../ui/pageTransition';
import type { ReadyScope } from '../shared';
import { canvasWaiting, filesInScope, notesInScope, openThoughts, spaceCounter } from '../../core/thinkingSpace';
import { partsInView } from '../../core/thinkingParts';
import { ThinkingParts } from './ThinkingParts';
import { formatNumber } from '../../ui/format';

/** separate chunks: loaded the first time they are needed (src/app/lazy.tsx) */
const ThinkingSpace = lazyNamed(() => import('../../components/thinking/ThinkingSpace'), 'ThinkingSpace', { warm: true });

const NotesView = lazyNamed(() => import('../../components/thinking/NotesView'), 'NotesView', { warm: true });

const THINKING_ORDER = ['list', 'notes', 'canvas'] as const;

export type ThinkingPageProps = Pick<ReadyScope, 'reviewIdSet' | 'openReading' | 'thoughtActs' | 'handleMoveNote' | 'optionsOfThought' | 'thinkingBeside' | 'setThinkingBeside' | 'thinkingLanding' | 'setThinkingLanding' | 'openVersions' | 'setFilesOpen' | 'handleNoteToThought' | 'upkeep' | 'waiting' | 'myNotes' | 'handleReopenThought' | 'contradictions' | 'vf' | 'currentWorkspace' | 'data' | 'openReviews' | 'openStale' | 'handleAssumptionWork' | 'handleReviewAssumption' | 'handleConvertItem' | 'handleSynthesizeThought' | 'nodes' | 'openContext' | 'renderCanvas' | 'openDecisionOptions' | 'setSpaceNode' | 'spaceOwn' | 'setSpaceOwn' | 'setThinkingView' | 'spaceNode' | 'spaceKinds' | 'setSpaceKinds' | 'thinking' | 'thinkingView' | 'workspaceContexts' | 'openWaiting' | 'extractingNoteId' | 'handleAddNote' | 'handleUpdateNote' | 'askDeleteNote' | 'handleExtractNote' | 'handleSplitNote'>;

export function ThinkingPage({ reviewIdSet, openReading, thoughtActs, handleMoveNote, optionsOfThought, thinkingBeside: beside, setThinkingBeside, thinkingLanding, setThinkingLanding, openVersions, setFilesOpen, handleNoteToThought, upkeep, waiting, myNotes, handleReopenThought, contradictions, vf, currentWorkspace, data, openReviews, openStale, handleAssumptionWork, handleReviewAssumption, handleConvertItem, handleSynthesizeThought, nodes, openContext, renderCanvas, openDecisionOptions, setSpaceNode, spaceOwn, setSpaceOwn, setThinkingView, spaceNode, spaceKinds, setSpaceKinds, thinking, thinkingView, workspaceContexts, openWaiting, extractingNoteId, handleAddNote, handleUpdateNote, askDeleteNote, handleExtractNote, handleSplitNote }: ThinkingPageProps) {
  const axis = useViewAxis(thinkingView, THINKING_ORDER);
  // what the list of thoughts is narrowed to. Held here, not in the list, so a look at the notes or the canvas and back keeps it. A count that names
  // kinds opens the list already narrowed (the first frame showed everything and the rest faded out after it), and is forgotten once applied
  const [kinds, setKinds] = useState<SpaceKind[]>(() => spaceKinds?.kinds ?? []);
  const [label, setLabel] = useState('');
  const [closedOpen, setClosedOpen] = useState(!!spaceKinds?.closed);
  useEffect(() => { if (spaceKinds) { setKinds(spaceKinds.kinds); setLabel(''); setClosedOpen(!!spaceKinds.closed); setSpaceKinds(undefined); } }, [spaceKinds]); // eslint-disable-line react-hooks/exhaustive-deps
  const canvas = thinkingView === 'canvas', inView = partsInView(thinkingView, beside);
  const [allNotes, setAllNotes] = useState(false);
  // a view chosen here, not the one the page opened on (that one is whole at once: coming back lands at the scroll she left)
  const openedOn = useRef(thinkingView), changed = useRef(false);
  if (openedOn.current !== thinkingView) changed.current = true;
  // the numbers of the switch are the whole space's, two numbers, never one sum: they say where things are before a press
  const open = useMemo(() => openThoughts({ thoughts: thinking, notes: data.notes, objects: workspaceContexts }).length, [thinking, data.notes, workspaceContexts]);
  // a link to a part lands where that part begins, also from further down this same page; one note opens by itself (NotesView)
  const area = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!thinkingLanding) return;
    if (thinkingLanding.noteId && inView.notes) return;
    setThinkingLanding(undefined);
    // after the dialog the link was pressed in has given the focus back (that scrolls to what had it): she goes to the part, not back there
    const y = window.scrollY > 0;
    setTimeout(() => {
      const part = area.current?.querySelector<HTMLElement>(`[data-part=${thinkingView === 'notes' ? 'notes' : 'list'}]`);
      if (!part || document.querySelector('[data-arrived]')) return; // one thought is on its way into sight by itself (openThought)
      if (y) window.scrollTo({ top: 0 });
      if (!part.contains(document.activeElement)) part.focus({ preventScroll: true }); // already writing in it: the words are not taken from under her
    }, 60);
  }, [thinkingLanding]); // eslint-disable-line react-hooks/exhaustive-deps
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
            tools={!canvas ? <span id="thinking-filter-slot" className="contents" /> : toWaiting}
            // adding a thought is the top bar's «افزودن» (and the phone bar's): one way for one thing (patterns.md §۳)
            views={<SegmentedControl
              label="نمای فکر"
              fullWidth="phone"
              value={beside && !canvas ? 'list' : thinkingView}
              onChange={(id) => switchPage(() => setThinkingView(id as typeof thinkingView))}
              // both on one page: the choice is between them and the canvas (§۱۷۴)
              items={[
                ...(beside ? [{ id: 'list', label: 'فکرها و یادداشت‌ها', icon: 'Thought' as const }] : [{ id: 'list', label: open ? `فکرها (${formatNumber(open)})` : 'فکرها', icon: 'Thought' as const }, { id: 'notes', label: myNotes.length ? `یادداشت‌ها (${formatNumber(myNotes.length)})` : 'یادداشت‌ها', icon: 'StickyNote' as const }]),
                { id: 'canvas', label: 'بوم', icon: 'Presentation' },
              ]}
            />}
          /></div>
          {/* the canvas and the lists are keyed: a new view fades in place like a new page (taste-review.md «تعویض نما»), built in a transition. The two
              lists are one place, so going between them, or to both, keeps what is open in them (ThinkingParts) */}
          <div ref={area} key={canvas ? 'canvas' : 'lists'} className={viewEnterClass} data-axis={axis}>
          {canvas ? renderCanvas('thinking') : (
            <div className="mb-page-frame">
            <ThinkingParts
              view={thinkingView === 'notes' ? 'notes' : 'list'}
              onView={setThinkingView}
              has={{ thoughts: thinking.length, notes: myNotes.length, files: data.files.length }}
              beside={beside}
              onBeside={setThinkingBeside}
              onTurned={() => setAllNotes(true)}
              axis={axis}
              notes={<PageSuspense><NotesView
                wid={data.workspace.id}
                notes={myNotes}
                files={data.files}
                onOpenFiles={() => setFilesOpen(true)}
                nodes={nodes}
                objects={workspaceContexts}
                thoughts={thinking}
                nodeId={spaceNode}
                own={spaceOwn}
                onNodeChange={(id) => { setSpaceNode(id); setSpaceOwn(false); }}
                onOwnChange={setSpaceOwn}
                beside={beside}
                rest={allNotes}
                onRest={() => setAllNotes(true)}
                quick={changed.current}
                filters={inView.notes && !inView.thoughts}
                shown={inView.notes ? thinkingLanding?.noteId : undefined}
                onShown={() => setThinkingLanding(undefined)}
                onOpenObject={(o) => openContext(o)}
                onAdd={handleAddNote}
                acts={{ extractingId: extractingNoteId, onUpdate: handleUpdateNote, onDelete: askDeleteNote, onExtract: handleExtractNote, onSplit: handleSplitNote, onToThought: handleNoteToThought, onVersions: (id) => openVersions('note', id), onMove: handleMoveNote, onCreateSection: thoughtActs.onCreateSection, onToBasis: (note, raw) => openContext(lineDraft(note, raw), note.nodeId) }}
              /></PageSuspense>}
              thoughts={<PageSuspense><ThinkingSpace
                workspaceId={currentWorkspace.id}
                objects={workspaceContexts}
                reviews={reviewIdSet}
                notes={myNotes}
                nodes={nodes}
                relationships={data.relationships}
                thoughts={thinking}
                nodeId={spaceNode}
                filters={!inView.thoughts ? null : beside ? { beside: notesInScope(myNotes, nodes, spaceNode, spaceOwn).length + filesInScope(data.files, nodes, spaceNode, spaceOwn).length } : undefined}
                kinds={kinds}
                onKindsChange={setKinds}
                label={label}
                onLabelChange={setLabel}
                onRead={(l) => openReading({ label: l })}
                closedOpen={closedOpen}
                onClosedOpenChange={setClosedOpen}
                own={spaceOwn}
                onOwnChange={setSpaceOwn}
                onNodeChange={(id) => { setSpaceNode(id); setSpaceOwn(false); }}
                onNewThought={() => requestAdd({ kind: 'thought', nodeId: spaceNode, scoped: true, named: true })}
                onOptions={(item) => void openDecisionOptions(item)}
                optionTitles={(item) => optionsOfThought(item).map((o) => o.title)}
                onToKnowledge={handleConvertItem}
                order={waiting}
                acts={thoughtActs}
                onReopen={handleReopenThought}
                onSynthesizeThought={handleSynthesizeThought}
                onOpenObject={(o) => openContext(o)}
                assumption={{ onWork: handleAssumptionWork, onReview: handleReviewAssumption }}
              /></PageSuspense>}
            />
            </div>
          )}
          </div>
        </div>
  );
}
