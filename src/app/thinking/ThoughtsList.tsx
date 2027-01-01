/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** The list of thoughts with everything it needs from the app: the same one on «فکر» (the whole space) and on a section's page. */

import { requestAdd } from '../../core/addRequest';
import type { SectionPlace } from '../../core/place';
import type { SpaceKind } from '../../core/thinkingSpace';
import { PageSuspense, lazyNamed } from '../lazy';
import type { ReadyScope } from '../shared';

/** separate chunk: loaded the first time it is needed (src/app/lazy.tsx) */
const ThinkingSpace = lazyNamed(() => import('../../components/thinking/ThinkingSpace'), 'ThinkingSpace', { warm: true });

const EVERY_KIND: SpaceKind[] = [];

export type ThoughtsListProps = Pick<ReadyScope, 'currentWorkspace' | 'data' | 'workspaceContexts' | 'reviewIdSet' | 'myNotes' | 'nodes' | 'thinking' | 'pageFilter' | 'narrow' | 'setActiveTab' | 'openReading' | 'openDecisionOptions' | 'optionsOfThought' | 'handleConvertItem' | 'waiting' | 'thoughtActs' | 'handleReopenThought' | 'handleSynthesizeThought' | 'openContext' | 'handleAssumptionWork' | 'handleReviewAssumption'> & {
  /** a section's page: its thoughts and no others. Without it, the whole space, which she may narrow by hand */
  within?: SectionPlace;
};

export function ThoughtsList({ within, currentWorkspace, data, workspaceContexts, reviewIdSet, myNotes, nodes, thinking, pageFilter, narrow, setActiveTab, openReading, openDecisionOptions, optionsOfThought, handleConvertItem, waiting, thoughtActs, handleReopenThought, handleSynthesizeThought, openContext, handleAssumptionWork, handleReviewAssumption }: ThoughtsListProps) {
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
      onNodeChange={(nodeId) => narrow({ nodeId })}
      onOwnChange={(own) => narrow({ own })}
      onWhole={within && (() => setActiveTab('thinking'))}
      kinds={pageFilter.kinds ?? EVERY_KIND}
      onKindsChange={(kinds) => narrow({ kinds })}
      label={pageFilter.label ?? ''}
      onLabelChange={(label) => narrow({ label: label || undefined })}
      onRead={(l) => openReading({ label: l })}
      closedOpen={!!pageFilter.closed}
      onClosedOpenChange={(closed) => narrow({ closed })}
      dueOnly={!!pageFilter.asks}
      onDueOnlyChange={(asks) => narrow({ asks })}
      onNewThought={() => requestAdd({ kind: 'thought', nodeId: at.nodeId, scoped: true })}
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
