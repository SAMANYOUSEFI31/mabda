/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** «فکر»: every open thought of the space, as a list to settle and as a board to think on. */

import { useMemo } from 'react';
import { Button, PageHead, SegmentedControl } from '../../ui';
import { switchPage, useViewAxis, viewEnterClass } from '../../ui/pageTransition';
import type { ReadyScope } from '../shared';
import { canvasWaiting, openThoughts, spaceCounter } from '../../core/thinkingSpace';
import { ThoughtsList, useThoughtFilter } from './ThoughtsList';
import type { ThoughtsListProps } from './ThoughtsList';
import { formatNumber } from '../../ui/format';

const THINKING_ORDER = ['list', 'canvas'] as const;

export type ThinkingPageProps = Omit<ThoughtsListProps, 'within' | 'filter'> & Pick<ReadyScope, 'landing' | 'setLanding' | 'upkeep' | 'contradictions' | 'vf' | 'openReviews' | 'openStale' | 'renderCanvas' | 'setThinkingView' | 'thinkingView' | 'openWaiting'>;

export function ThinkingPage(p: ThinkingPageProps) {
  const { landing, setLanding, upkeep, contradictions, vf, currentWorkspace, data, openReviews, openStale, nodes, renderCanvas, setThinkingView, thinking, thinkingView, workspaceContexts, openWaiting } = p;
  const axis = useViewAxis(thinkingView, THINKING_ORDER);
  // held here, not in the list, so a look at the board and back keeps it
  const filter = useThoughtFilter({ landing, setLanding });
  const canvas = thinkingView === 'canvas';
  // the number is the whole space's: it says where things are before a press
  const open = useMemo(() => openThoughts({ thoughts: thinking, notes: data.notes, objects: workspaceContexts }).length, [thinking, data.notes, workspaceContexts]);
  // §۷۶/§۸۳: the canvas is for arranging thoughts; what waits for a decision is decided on Home. The canvas names that group with
  // the same count (spaceCounter: what Home's «منتظر تو» counts) and opens it there
  const canvasWait = useMemo(() => canvasWaiting(spaceCounter({ objects: workspaceContexts, notes: data.notes, thoughts: thinking, nodes, relationships: data.relationships, contradictions: vf.contradictions ? contradictions : undefined, reviews: openReviews, outputs: openStale.map(() => []), upkeep })), [workspaceContexts, data.notes, thinking, nodes, data.relationships, vf.contradictions, contradictions, openReviews, openStale, upkeep]);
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
            info={{ term: 'فکر', text: 'هرچه هنوز باید تکلیفش روشن شود: ایده، سؤال، فرض و تصمیم باز. فقط با تأیید خودت به مبنا می‌رود.' }}
            // the list's «فیلترها (n)» (ThinkingSpace puts it here: its state is the list's); the canvas has its own tools
            tools={!canvas ? <span id="thinking-filter-slot" className="contents" /> : toWaiting}
            // adding a thought is the top bar's «افزودن» (and the phone's): one way for one thing (patterns.md §۳)
            views={<SegmentedControl
              label="نمای فکر"
              fullWidth="phone"
              value={thinkingView}
              onChange={(id) => switchPage(() => setThinkingView(id as typeof thinkingView))}
              items={[{ id: 'list', label: open ? `فهرست (${formatNumber(open)})` : 'فهرست', icon: 'Thought' }, { id: 'canvas', label: 'بوم', icon: 'Presentation' }]}
            />}
          /></div>
          {/* keyed: a new view comes in from its side (taste-review.md «تعویض نما»), built in a transition */}
          <div key={thinkingView} className={viewEnterClass} data-axis={axis}>
            {canvas ? renderCanvas('thinking') : <div className="mb-page-frame"><ThoughtsList {...p} filter={filter} /></div>}
          </div>
        </div>
  );
}
