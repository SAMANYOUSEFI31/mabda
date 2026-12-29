/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** The list of thoughts with everything it needs from the app: the same one on «فکر» (the whole space) and on a section's page. */

import { useEffect, useState } from 'react';
import { requestAdd } from '../../core/addRequest';
import type { SectionPlace } from '../../core/place';
import type { SpaceKind } from '../../core/thinkingSpace';
import { PageSuspense, lazyNamed } from '../lazy';
import type { ReadyScope } from '../shared';

/** separate chunk: loaded the first time it is needed (src/app/lazy.tsx) */
const ThinkingSpace = lazyNamed(() => import('../../components/thinking/ThinkingSpace'), 'ThinkingSpace', { warm: true });

/**
 * What the list is narrowed to: the kinds, the label, open or closed. It lives as long as the page that holds it, so a look at the board and
 * back keeps it, and another page starts whole. A count that names kinds opens the list already narrowed (the first frame showed
 * everything and the rest faded out after it), and is forgotten once applied.
 */
export function useThoughtFilter({ landing, setLanding }: Pick<ReadyScope, 'landing' | 'setLanding'>) {
  const [kinds, setKinds] = useState<SpaceKind[]>(() => landing?.kinds ?? []);
  const [label, setLabel] = useState('');
  const [closedOpen, setClosedOpen] = useState(!!landing?.closed);
  useEffect(() => { if (landing?.kinds) { setKinds(landing.kinds); setLabel(''); setClosedOpen(!!landing.closed); setLanding(undefined); } }, [landing, setLanding]);
  return { kinds, setKinds, label, setLabel, closedOpen, setClosedOpen };
}

export type ThoughtsListProps = Pick<ReadyScope, 'currentWorkspace' | 'data' | 'workspaceContexts' | 'reviewIdSet' | 'myNotes' | 'nodes' | 'thinking' | 'pageFilter' | 'setPageFilter' | 'setActiveTab' | 'openReading' | 'openDecisionOptions' | 'optionsOfThought' | 'handleConvertItem' | 'waiting' | 'thoughtActs' | 'handleReopenThought' | 'handleSynthesizeThought' | 'openContext' | 'handleAssumptionWork' | 'handleReviewAssumption'> & {
  /** a section's page: its thoughts and no others. Without it, the whole space, which she may narrow by hand */
  within?: SectionPlace;
  filter: ReturnType<typeof useThoughtFilter>;
};

export function ThoughtsList({ within, filter, currentWorkspace, data, workspaceContexts, reviewIdSet, myNotes, nodes, thinking, pageFilter, setPageFilter, setActiveTab, openReading, openDecisionOptions, optionsOfThought, handleConvertItem, waiting, thoughtActs, handleReopenThought, handleSynthesizeThought, openContext, handleAssumptionWork, handleReviewAssumption }: ThoughtsListProps) {
  const at = within ?? pageFilter;
  return (
    <PageSuspense><ThinkingSpace
      workspaceId={currentWorkspace.id}
      objects={workspaceContexts}
      reviews={reviewIdSet}
      notes={myNotes}
      nodes={nodes}
      relationships={data.relationships}
      thoughts={thinking}
      nodeId={at.nodeId}
      own={at.own}
      onNodeChange={(nodeId) => setPageFilter({ nodeId })}
      onOwnChange={(own) => setPageFilter({ ...pageFilter, own })}
      onWhole={within && (() => setActiveTab('thinking'))}
      kinds={filter.kinds}
      onKindsChange={filter.setKinds}
      label={filter.label}
      onLabelChange={filter.setLabel}
      onRead={(l) => openReading({ label: l })}
      closedOpen={filter.closedOpen}
      onClosedOpenChange={filter.setClosedOpen}
      onNewThought={() => requestAdd({ kind: 'thought', nodeId: at.nodeId, scoped: true, named: true })}
      onOptions={(item) => void openDecisionOptions(item)}
      optionTitles={(item) => optionsOfThought(item).map((o) => o.title)}
      onToKnowledge={handleConvertItem}
      order={waiting}
      acts={thoughtActs}
      onReopen={handleReopenThought}
      onSynthesizeThought={handleSynthesizeThought}
      onOpenObject={(o) => openContext(o)}
      assumption={{ onWork: handleAssumptionWork, onReview: handleReviewAssumption }}
    /></PageSuspense>
  );
}
