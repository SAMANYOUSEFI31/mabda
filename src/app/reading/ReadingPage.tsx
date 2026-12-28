/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** «خواندن با هم»: a page over the one she came from, no destination of its own (decisions §۱۳۳). */

import { useMemo } from 'react';
import { ReadTogether } from '../../components/reading/ReadTogether';
import { formatJalaliDate, formatNumber } from '../../ui';
import { readSets, readTogether } from '../../core/readTogether';
import type { ReadScope } from '../../core/readTogether';
import { openThoughts } from '../../core/thinkingSpace';
import { textMadeAt } from '../../core/outputText';
import { labelOf, needsNumbers, primarySections, sectionNumbers } from '../../core/nodeTree';
import type { ReadyScope } from '../shared';

export type ReadingPageProps = Pick<ReadyScope, 'approvals' | 'closeReading' | 'currentWorkspace' | 'data' | 'deliverables' | 'nodes' | 'openReading' | 'openWaiting' | 'reviewIdSet' | 'thinking' | 'workspaceContexts'> & { scope: ReadScope };

export function ReadingPage({ scope, approvals, closeReading, currentWorkspace, data, deliverables, nodes, openReading, openWaiting, reviewIdSet, thinking, workspaceContexts }: ReadingPageProps) {
  const input = useMemo(() => ({
    nodes, objects: workspaceContexts,
    outputs: deliverables.filter((d) => d.workspaceId === currentWorkspace.id && !d.archivedAt),
    thoughts: openThoughts({ thoughts: thinking, notes: data.notes, objects: workspaceContexts }),
  }), [nodes, workspaceContexts, deliverables, currentWorkspace.id, thinking, data.notes]);
  const doc = useMemo(() => readTogether(scope, {
    ...input, relationships: data.relationships, approvals, reviews: reviewIdSet, stale: new Set((data.stale ?? []).map((s) => s.deliverableId)), day: (d) => formatJalaliDate(textMadeAt(d)),
  }), [scope, input, data.relationships, data.stale, approvals, reviewIdSet]);
  const sets = useMemo(() => readSets(input), [input]);
  const numbers = useMemo(() => (scope.nodeId && needsNumbers(nodes, doc.outline.filter((i) => i.id.startsWith('n-')).map((i) => i.refId)) ? sectionNumbers(nodes, formatNumber) : undefined), [nodes, doc, scope]);
  return (
    <ReadTogether
      scope={scope}
      name={scope.nodeId ? labelOf(nodes, scope.nodeId, 'بخش') : scope.label!}
      doc={doc}
      sets={sets}
      sections={primarySections(nodes).map((n) => ({ id: n.id, label: n.label }))}
      numbers={numbers}
      sectionName={(id) => labelOf(nodes, id, '')}
      onScope={openReading}
      onBack={closeReading}
      onOpenWaiting={() => { openWaiting(scope.nodeId); }}
    />
  );
}
