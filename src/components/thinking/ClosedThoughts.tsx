/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import type { ContextObject } from '../../types';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { stripAbout } from '../../core/thoughtAbout';
import { Button, Nuqta, thinkingLabel } from '../../ui';

interface Props {
  items: NoteThinkingItem[];
  objects: ContextObject[];
  sectionName: (nodeId: string) => string;
  onOpenObject: (o: ContextObject) => void;
  /** open again: only for a thought that became nothing (what became an item of «مبنا», or was reviewed as wrong, is settled) */
  onReopen: (item: NoteThinkingItem) => Promise<void>;
}

/**
 * The thoughts that are closed: her words stay readable where she wrote them (decisions §۱۰۶). Each row says only what is stored
 * about how it was closed, and gives the one next step: the item it became, or opening it again.
 */
export const ClosedThoughts: React.FC<Props> = ({ items, objects, sectionName, onOpenObject, onReopen }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const reopen = async (it: NoteThinkingItem) => { setBusy(it.key); try { await onReopen(it); } finally { setBusy(null); } };
  return (
    <ul className="flex flex-col gap-stack-xs" aria-label="فکرهای بسته">
      {items.map((it) => {
        const became = it.resolvedObjectId ? objects.find((o) => o.id === it.resolvedObjectId) : undefined;
        const how = it.refutedAt ? 'غلط بود' : it.resolvedObjectId ? 'به مبنا رفت' : it.resolvedRemoved ? 'به مبنا رفت و آن‌جا پاک شد' : '';
        return (
          <li key={it.key} data-knowledge="past" data-lead="body" className="mb-knowledge mb-card--pad-md flex flex-col gap-stack-sm sm:flex-row sm:items-start sm:justify-between sm:gap-inline-sm">
            <Nuqta state="past" className="mb-knowledge__nuqta" />
            <div className="flex min-w-space-0 flex-1 flex-col gap-stack-xs">
              <span className="body whitespace-pre-wrap text-text-default">{stripAbout(it.text) || it.text}</span>
              <span className="body-sm text-text-subtle">{[thinkingLabel(it.kind), how, sectionName(it.nodeId)].filter(Boolean).join('، ')}</span>
            </div>
            <span className="mb-row-actions body flex flex-wrap items-center gap-inline-xs">
              {became
                ? <Button size="sm" variant="secondary" onClick={() => onOpenObject(became)}>در مبنا</Button>
                : !how && it.id && <Button size="sm" variant="secondary" iconStart="Undo2" loading={busy === it.key} onClick={() => void reopen(it)}>باز کردن دوباره</Button>}
            </span>
          </li>
        );
      })}
    </ul>
  );
};
