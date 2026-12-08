/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { ReadyGroup, ReadyOffer } from '../../core/readyRequests';
import { List, ListItem } from '../../ui';

/**
 * «درخواست‌های آماده» as a list (decisions §۸۰): each row is named for what she gets and says it in one line; a tap opens the same
 * request dialog with the kind, the line and the sections filled in, all still editable. Grouped by «برای این فضا» / «برای هر فضا»,
 * the one split that tells her why a row is here.
 */
export const ReadyRequestList: React.FC<{ groups: ReadyGroup[]; onPick: (x: ReadyOffer) => void }> = ({ groups, onPick }) => (
  <div className="flex w-full flex-col gap-stack-md text-start" data-testid="ready-requests">
    {groups.map((g) => (
      <section key={g.id} className="flex flex-col gap-stack-xs" aria-labelledby={`ready-${g.id}`}>
        <h3 id={`ready-${g.id}`} className="label text-text-subtle">{g.title}</h3>
        <List label={g.title} className="rounded-control border border-border-default bg-surface-raised">
          {g.items.map((x) => <ListItem key={x.id} title={x.title} description={x.gives} chevron onClick={() => onPick(x)} />)}
        </List>
      </section>
    ))}
  </div>
);
