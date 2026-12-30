/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef } from 'react';
import type { DecisionRuns, RunPlace } from '../../core/decisionOrder';
import { labelOf } from '../../core/nodeTree';
import type { ContextObject, ContextRelationship, Contradiction, TreeNode } from '../../types';
import { Card, cx, formatNumber, useLeaving } from '../../ui';
import { RunHeads, inRun } from '../shared/RunHeads';
import { ProposalCard } from './ProposalCard';
import type { ProposalActs } from './ProposalCard';

interface Props extends ProposalActs {
  objects: ContextObject[];
  nodes: TreeNode[];
  /** the caller already ordered them (upper section first): keep that order instead of newest-first */
  keepOrder?: boolean;
  /** id → one line about the order («زیربخش‌ها از این ارث می‌برند…») */
  hints?: Record<string, string>;
  /** the orders among them (decisionOrder.decisionRuns, §۱۱۴): each run under its own head, and «همزمان» before a unit's first */
  runs?: Pick<DecisionRuns, 'place' | 'together' | 'waitsFor'>;
  /** inside «منتظر تو» on «فکر»: a sub-heading under that section, not a peer of it (decisions §۳۸) */
  nested?: boolean;
  /** inside a group that already names it with its full count and its line (Home's «منتظر تو», §۸۳): no head of its own */
  bare?: boolean;
  /** every object of the space, when `objects` is only the proposals to list: what a proposal would replace or sits next to is
   *  found among these (core/proposalContext.ts). Without it, «فکر» passed only proposals and the before/after and «جایگزینی»
   *  never appeared there */
  context?: ContextObject[];
  /** the space's unresolved contradictions (one list for the app): a proposal's provable ones are said on its card */
  conflicts?: Contradiction[];
  /** the space's relations: a red line set aside for a section does not govern a proposal there */
  relationships?: ContextRelationship[];
}

/** Suggested, imported and pasted content waits here. Nothing is a fact until the user confirms it. */
export const ProposalInbox: React.FC<Props> = ({ objects, nodes, keepOrder, hints, runs, nested, bare, context, conflicts, relationships, ...acts }) => {
  const pending = objects.filter((o) => o.status === 'Proposed').sort(keepOrder ? () => 0 : (a, b) => (b.source?.at ?? b.createdAt).localeCompare(a.source?.at ?? a.createdAt));
  const label = (id: string) => labelOf(nodes, id, id);
  // a proposal that is decided does not vanish: an approved one shows its dot settling into «حقیقت», then the row fades and its
  // gap closes (motion.md «تأیید: پیشنهاد ← حقیقت»); a rejected one just fades and closes. The list never jumps.
  // (which ones were approved is remembered here: the parent may pass only the proposals, so the approved one is no longer in it)
  const accepted = useRef(new Set<string>());
  const { rows, rowRef } = useLeaving(pending, (o) => o.id, { delay: (o) => (accepted.current.has(o.id) ? 140 : 0) });
  // a card on its way out is no longer in any run: it leaves from where it stood
  const stood = useRef<Record<string, RunPlace>>({});
  if (runs) for (const o of pending) { if (runs.place[o.id]) stood.current[o.id] = runs.place[o.id]; else delete stood.current[o.id]; }
  const sectionsOf = (run: string) => pending.filter((o) => runs?.place[o.id]?.run === run).map((o) => label(o.nodeId));
  // nothing waiting: one quiet line
  if (rows.length === 0) {
    return (
      <Card padding="md" id="proposal-inbox" className="flex flex-col justify-between gap-inline-md md:flex-row md:items-center" aria-label="صندوق پیشنهادها">
        <p className="body text-text-subtle">پیشنهادی منتظر تو نیست. هرچه وارد کنی، تا تأییدش نکنی این‌جا می‌ماند.</p>
      </Card>
    );
  }

  return (
    <section id="proposal-inbox" className="flex flex-col gap-stack-lg" aria-label="صندوق پیشنهادها">
      {!bare && <>
      {/* the menu is level with the heading's line, not with the middle of heading + sentence (layout.md «تراز») */}
      <div className={`flex flex-col justify-between gap-inline-md md:flex-row md:items-start ${nested ? '' : 'border-b border-border-default pb-inset-lg'}`}>
        <div className="flex flex-col gap-stack-xs">
          {/* one count format everywhere: «عنوان (n)» (§۳۸) */}
          {nested
            ? <h3 className="headline text-text-default">پیشنهادها ({formatNumber(pending.length)})</h3>
            : <h2 className="title-3 text-text-default">صندوق پیشنهادها ({formatNumber(pending.length)})</h2>}
          <p className="body-sm text-text-subtle">تا تأییدشان نکنی، به مبنا نمی‌روند و در هیچ خروجی به کار نمی‌روند.</p>
        </div>
      </div>

      </>}
      <ul className="flex flex-col gap-stack-sm">
        {rows.map(({ item: o, key, leaving }) => {
          const place = leaving ? stood.current[o.id] : runs?.place[o.id];
          return (
          <React.Fragment key={key}>
          {!leaving && <RunHeads place={place} sections={place?.startsRun ? sectionsOf(place.run) : []} />}
          {runs?.together[o.id] && <li className={cx(inRun(place), 'body-sm text-text-subtle')} data-testid="concurrent-unit">تصمیم همزمان: {formatNumber(runs.together[o.id])} موردِ بعدی به هم تکیه دارند و با هم تأیید می‌شوند.</li>}
          <li ref={rowRef(key)} className={inRun(place)}>
            <ProposalCard
              proposal={o} objects={context ?? objects} nodes={nodes} conflicts={conflicts} relationships={relationships} {...acts}
              hint={hints?.[o.id]} later={!leaving && !!runs?.waitsFor[o.id]} leaving={leaving}
              onAnswer={(yes) => { if (yes) accepted.current.add(o.id); else accepted.current.delete(o.id); }}
            />
          </li>
          </React.Fragment>
          );
        })}
      </ul>
    </section>
  );
};
