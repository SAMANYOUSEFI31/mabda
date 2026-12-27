/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ACTS, actRow, actsOf } from '../../core/itemActions';
import type { ActId, ActOf, ActWords, ItemKind, ItemState } from '../../core/itemActions';
import type { IconName, MenuItem } from '../../ui';

/** an act this place does not offer in its menu, with the reason (it is a button beside the menu, or it needs another place) */
export interface NotHere { notHere: string }
export const notHere = (reason: string): NotHere => ({ notHere: reason });

/** what a place answers for a kind of item: every act it can have is either done here or explained. A new act breaks typecheck until it is */
export type ItemHandlers<K extends ItemKind> = Record<ActOf<K>, (() => void) | NotHere>;

/** the «⋯» rows of an item: which, in what order and by what name come from core/itemActions.ts; the place gives only the handlers */
export function itemMenu<K extends ItemKind>(kind: K, state: ItemState[K], on: ItemHandlers<K>): MenuItem[] {
  const handlers = on as Record<ActId, (() => void) | NotHere>;
  return actsOf(kind, state).flatMap(({ heading, acts }) => {
    const rows = acts.flatMap((act): MenuItem[] => {
      const run = handlers[act]; const words: ActWords = ACTS[act];
      return typeof run === 'function' ? [{ label: actRow(act), icon: words.icon as IconName, ...(words.danger ? { intent: 'danger' as const } : {}), onSelect: run }] : [];
    });
    return rows.length ? [{ divider: true, ...(heading ? { heading } : {}) } as MenuItem, ...rows] : [];
  });
}
