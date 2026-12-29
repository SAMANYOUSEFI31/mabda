/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import type { ContextObject } from '../../types';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { ThoughtHistoryDialog } from './ThoughtHistoryDialog';
import { stripAbout } from '../../core/thoughtAbout';
import { answerOf } from '../../core/answering';
import type { Reviews } from '../../core/contextStatus';
import { Facts } from '../shared/Facts';
import { Button, Nuqta } from '../../ui';
import { ACTS } from '../../core/itemActions';
import { joinNames } from '../../core/said';

interface Props {
  items: NoteThinkingItem[];
  objects: ContextObject[];
  /** which items are «قدیمی» today */
  reviews: Reviews;
  sectionName: (nodeId: string) => string;
  workspaceId: string;
  /** the options of a decision that was closed: her words too, so they stay in sight with it */
  optionTitles?: (item: NoteThinkingItem) => string[];
  onOpenObject: (o: ContextObject) => void;
  /** open again: only for a thought that became nothing (what became an item of «مبنا», or was reviewed as wrong, is settled) */
  onReopen: (item: NoteThinkingItem) => Promise<void>;
}

/** an answer that cannot simply be relied on: said instead of «به مبنا رفت». Its words stand beside it only while it waits or needs a look */
const ANSWER_FA = { stale: 'جوابش قدیمی است', waits: 'جوابش منتظر تأیید است', archived: 'جوابش بایگانی شد', expired: 'اعتبار جوابش گذشته' } as const;

/**
 * The thoughts that are closed: her words stay readable where she wrote them (decisions §۱۰۶). Each row says only what is stored
 * about how it was closed, and gives the one next step: the item it became, or opening it again.
 */
export const ClosedThoughts: React.FC<Props> = ({ items, objects, reviews, sectionName, workspaceId, optionTitles, onOpenObject, onReopen }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [history, setHistory] = useState<NoteThinkingItem | null>(null);
  const reopen = async (it: NoteThinkingItem) => { setBusy(it.key); try { await onReopen(it); } finally { setBusy(null); } };
  return (
    <ul className="flex flex-col gap-stack-xs" aria-label="فکرهای بسته">
      {items.map((it) => {
        const became = it.resolvedObjectId ? objects.find((o) => o.id === it.resolvedObjectId) : undefined;
        const answer = answerOf(it, objects, reviews);
        const how = it.refutedAt ? 'غلط بود' : answer && answer.how !== 'holds' ? ANSWER_FA[answer.how] : it.resolvedObjectId ? 'به مبنا رفت' : it.resolvedRemoved ? 'به مبنا رفت و آن‌جا پاک شد' : it.closedAs?.how === 'section' ? 'بخش شد' : it.closedAs?.how === 'note' ? 'یادداشت شد' : it.closedAs ? 'کنار گذاشته شد' : '';
        const settled = !!(it.refutedAt || it.resolvedObjectId || it.resolvedRemoved || it.closedAs?.how === 'section');
        const options = it.kind === 'open_decision' ? optionTitles?.(it) ?? [] : [];
        return (
          <li key={it.key} data-knowledge="past" data-lead="body" className="mb-knowledge mb-card--pad-md flex flex-col gap-stack-sm sm:flex-row sm:items-start sm:justify-between sm:gap-inline-sm">
            <Nuqta state="past" className="mb-knowledge__nuqta" />
            <div className="flex min-w-space-0 flex-1 flex-col gap-stack-xs">
              <span className="body whitespace-pre-wrap text-text-default">{stripAbout(it.text) || it.text}</span>
              {options.length > 0 && <span className="body-sm text-text-default">گزینه‌ها: {joinNames(options)}</span>}
              {answer && answer.how !== 'archived' && answer.how !== 'expired' && <p className="body line-clamp-3 whitespace-pre-wrap text-text-default" data-testid="answer"><span className="text-text-subtle">{it.kind === 'open_decision' ? 'تصمیم' : 'جواب'}: </span>{answer.item.content || answer.item.title}</p>}
              <Facts first={how} thought={it.kind ?? undefined} sections={[sectionName(it.nodeId)].filter(Boolean)} labels={it.facets} />
            </div>
            <span className="mb-row-actions body flex flex-wrap items-center gap-inline-xs">
              {became
                ? <Button size="sm" variant="secondary" onClick={() => onOpenObject(answer?.item ?? became)}>در مبنا</Button>
                : !settled && it.id && <Button size="sm" variant="secondary" iconStart="Undo2" loading={busy === it.key} onClick={() => void reopen(it)}>باز کردن دوباره</Button>}
              {it.id && <Button size="sm" variant="ghost" onClick={() => setHistory(it)}>{ACTS.history.label}</Button>}
            </span>
          </li>
        );
      })}
      {history && <ThoughtHistoryDialog item={history} workspaceId={workspaceId} sectionName={sectionName} onClose={() => setHistory(null)} objects={objects} onOpenObject={onOpenObject} />}
    </ul>
  );
};
