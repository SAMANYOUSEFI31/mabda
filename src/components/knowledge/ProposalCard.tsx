/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useState } from 'react';
import type { TellHere } from '../../core/notStored';
import { nowDate } from '../../core/clock';
import { ProposalApproval, approvalPlacement } from './ProposalApproval';
import { restatesTitle } from '../../core/persianFold';
import { labelOf } from '../../core/nodeTree';
import { proposalConflicts, proposalContext } from '../../core/proposalContext';
import { EXAMPLE_LABEL, isExample } from '../../core/provenance';
import { BeforeAfter } from '../shared/BeforeAfter';
import { governingRedLines } from '../../core/governingRedLines';
import { effectPlacesOf, waitingExceptions } from '../../core/effectiveContext';
import { reachSaid } from '../../core/packScope';
import { joinNames, saidText } from '../../core/said';
import { GoverningRedLines } from '../shared/GoverningRedLines';
import type { ContextObject, ContextRelationship, Contradiction, TreeNode } from '../../types';
import type { IconName } from '../../ui';
import { TextBody, Button, Icon, IconButton, cx, Menu, TextField, formatJalaliDate, Nuqta, useMedia, PHONE } from '../../ui';
import { Facts } from '../shared/Facts';
import { LongPart } from '../shared/LongPart';
import { HeldDraft } from '../shared/HeldDraft';
import { WaitingAside } from './WaitingAside';

/** the same words the item's own history uses */
export const ORIGIN_FA = { thought: 'دیدن فکر', note: 'دیدن یادداشت', output: 'در خروجی‌ها' } as const;

const ORIGIN_ICON: Record<keyof typeof ORIGIN_FA, IconName> = { thought: 'Thought', note: 'StickyNote', output: 'Package' };

/** what a suggestion can be answered with; each act resolves to nothing when it was not stored */
export interface ProposalActs {
  /** the optional reason goes to the Change log (never into the text) */
  onAccept: (obj: ContextObject, reason?: string, here?: TellHere) => void | Promise<unknown>;
  onReplace: (obj: ContextObject, replacesId: string, reason?: string, here?: TellHere) => void | Promise<unknown>;
  onEdit: (obj: ContextObject) => void;
  onReject: (obj: ContextObject, reason?: string, here?: TellHere) => void | Promise<unknown>;
  /** the way back to what it was made from here (her thought, note or output); none when there is nothing to open */
  originOf?: (obj: ContextObject) => { of: keyof typeof ORIGIN_FA; onOpen: () => void } | undefined;
  /** the other members when this proposal belongs to an open concurrent unit: it is not confirmed alone, so «تأیید…» opens the
   *  surface where the whole unit is read and settled together (onTogether) */
  together?: (id: string) => string[] | undefined;
  onTogether?: (id: string) => void;
}

interface Props extends ProposalActs {
  proposal: ContextObject;
  /** every object of the space: what it would replace, stand beside or disagree with is found among these (core/proposalContext.ts) */
  objects: ContextObject[];
  nodes: TreeNode[];
  /** the space's unresolved contradictions (one list for the app): a proposal's provable ones are said on its card */
  conflicts?: Contradiction[];
  /** the space's relations: a red line set aside for a section does not govern a proposal there */
  relationships?: ContextRelationship[];
  /** a line about its place in an order: what it waits for, what waits for it */
  hint?: string;
  /** it waits for another answer: one line that names that answer, until she opens it */
  later?: boolean;
  /** she had opened it before she left the page */
  opened?: boolean;
  onUnfold?: (open: boolean) => void;
  /** in a list that holds other things too: it says what it is */
  named?: boolean;
  /** on its way out of the list */
  leaving?: boolean;
  /** told at the press what was answered, so the list lets an approved one show its dot settle before it goes */
  onAnswer?: (approved: boolean) => void;
}

/** one suggestion with everything it takes to answer it, the same on «خانه» and in a section */
export const ProposalCard: React.FC<Props> = ({ proposal: o, objects, nodes, onAccept, onReplace, onEdit, onReject, originOf, together, onTogether, conflicts, relationships, hint, later = false, opened = false, onUnfold, named = false, leaving = false, onAnswer }) => {
  // a phone: the decision and its everyday alternative (تأیید · رد) stay seen; ویرایش and the optional reason go into the card's
  // «⋯» (root-cause audit, blind spot 4: a card was ~260px, so not even two fitted on a 390 screen)
  const narrow = useMedia(PHONE);
  const label = (id: string) => labelOf(nodes, id, id);
  const [reason, setReason] = useState<string | undefined>(undefined); // undefined = field closed
  const day = formatJalaliDate((!isExample(o) && o.source?.at) || o.createdAt);
  const said = reason?.trim() || undefined;
  // one rule for what waits: whatever it waits for, in this list or an open decision of «فکر», it is one line that names it until she
  // opens it, and what can be decided now stands whole. Once that is answered it waits no more, so it opens on its own. It is a guide,
  // never a lock: opened early, it is confirmed like any other
  const [unfolded, setUnfolded] = useState(opened);
  const folded = later && !unfolded;
  const [approved, setApproved] = useState(false);
  const busyNow = useRef(false);
  const [busy, setBusy] = useState(false);
  // the answer shows on the press: the dot settles, and goes back if it was not stored
  const truth = approved && (leaving || busy);
  const answer = (yes: boolean, fn: () => void | Promise<unknown>) => {
    if (busyNow.current) return;
    busyNow.current = true; setBusy(true); setApproved(yes); onAnswer?.(yes);
    void Promise.resolve(fn()).finally(() => { busyNow.current = false; setBusy(false); });
  };
  const [approval, setApproval] = useState<{ reason?: string; replaces?: string } | null>(null);
  const ready = approvalPlacement(o, nodes);
  const accept = (why?: string) => {
    if (ready) { answer(true, () => onAccept({ ...o, ...ready }, why)); return; }
    setApproval({ reason: why });
  };
  const reject = (why?: string) => answer(false, () => onReject(o, why));
  const replace = (replacesId: string, why?: string) => setApproval({ reason: why, replaces: replacesId });
  return (
    <div data-knowledge={truth ? 'truth' : 'proposed'} data-folded={folded || undefined} className="mb-knowledge mb-card--pad-lg flex flex-col gap-stack-sm">
      {approval && <ProposalApproval proposal={o} nodes={nodes} replace={!!approval.replaces} onClose={() => setApproval(null)}
        onApprove={async (next) => {
          const ok = await (approval.replaces ? onReplace(next, approval.replaces, approval.reason) : onAccept(next, approval.reason));
          if (ok) { setApproved(true); onAnswer?.(true); }
          return !!ok;
        }} />}
      <Nuqta state={truth ? 'truth' : 'proposed'} className="mb-knowledge__nuqta" />
      <div className="flex flex-col gap-stack-xs">
        {later
          ? <button type="button" className="mb-textrow headline flex items-start justify-between gap-inline-sm text-start text-text-default" aria-expanded={!folded} onClick={() => setUnfolded((v) => { onUnfold?.(!v); return !v; })}><span className="mb-textrow__say">{o.title}</span><span className="mb-lead shrink-0"><Icon name={folded ? 'ChevronDown' : 'ChevronUp'} size="sm" className="text-icon-subtle" /></span></button>
          : <span className="headline text-text-default">{o.title}</span>}
        {!folded && <Facts first={named && 'پیشنهاد'} type={o.type} sections={[label(o.nodeId)].filter(Boolean)} labels={o.facets} rest={[...(ready ? [saidText(reachSaid(o, nodes))] : []), ...(named ? [isExample(o) && EXAMPLE_LABEL, day] : [])]} />}
      </div>
      {hint && <p className="body-sm text-text-subtle">{hint}</p>}
      {!folded && <>
      {(() => {
        const ctx = proposalContext(o, objects);
        const aside = waitingExceptions(o, objects, nodes, relationships ?? [], ctx.replaces);
        return (
          <>
            {/* «تغییر پیشنهادی» names a change; a new item is just its text, and a text that only repeats its title is not said twice */}
            {ctx.replaces ? (
              <div className="flex flex-col gap-stack-xs">
                <span className="label-sm text-text-subtle">تغییر پیشنهادی</span>
                <p className="body-sm text-text-default">جای «{ctx.replaces.title}» را می‌گیرد{ctx.replaces.title !== o.title ? ` با عنوان «${o.title}»` : ''}:</p>
                <LongPart part="text" of={o.title}><BeforeAfter before={ctx.replaces.content} after={o.content} /></LongPart>
              </div>
            ) : !restatesTitle(o.title, o.content) && (
              <LongPart part="text" of={o.title}><TextBody text={o.content} /></LongPart>
            )}
            {/* one decision at a time: the suggestion first; its own draft asks after that, as a draft (§۱۴۱) */}
            <HeldDraft of={o} note="این پیش‌نویس حالا به مبنا نمی‌رود؛ وقتی متن بالا به مبنا برود، جدا منتظر تو می‌ماند." />
            {/* the same title is not yet the same thing (proposalContext.ts): said, with its text, so she sees both; replacing it is
                her choice in «⋯», never the default */}
            {ctx.sameTitle && (
              <p className="body-sm text-text-subtle">با همین عنوان این را هم داری: <span className="text-text-default">{ctx.sameTitle.content.length > 140 ? `${ctx.sameTitle.content.slice(0, 140)}…` : ctx.sameTitle.content}</span></p>
            )}
            {/* what approving it would contradict, by the rule's own evidence, where she decides (decisions §۷۱) */}
            {proposalConflicts(o, conflicts ?? []).map(({ other, reason }) => (
              <p key={other.id} className="body-sm text-text-subtle"><span className="label-sm text-text-default">تناقض با «{other.title}»:</span> {reason}</p>
            ))}
            {/* the red lines she approves this under, for her to judge (§۹۵); a red line itself is not measured by the others */}
            {o.type !== 'Constraint' && <GoverningRedLines lines={governingRedLines(effectPlacesOf(o), objects, nodes, relationships ?? [], nowDate()).filter((l) => effectPlacesOf(o).length > 1 || !aside.some((x) => x.id === l.object.id))} nodes={nodes} />}
            <WaitingAside item={o} replaces={ctx.replaces} objects={objects} nodes={nodes} relationships={relationships ?? []} />
            {/* the slot's other answers: with «جای X را می‌گیرد» too, since a slot holding two answers loses only the first */}
            {ctx.related.length > 0 && (
              <div className="flex flex-col gap-stack-xs rounded-control-sm border border-border-subtle bg-surface-raised p-inset-md">
                <span className="label-sm text-text-subtle">برای همین جای خالی این را هم داری</span>
                <ul className="flex flex-col gap-stack-xs">
                  {ctx.related.map((r) => (
                    <li key={r.id} className="body-sm text-text-default"><span className="label-sm">{r.title}:</span> {r.content.length > 140 ? `${r.content.slice(0, 140)}…` : r.content}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        );
      })()}
      {(() => { const others = together?.(o.id); return others && onTogether ? <p className="body-sm text-text-subtle">با {joinNames(others.map((x) => (objects).find((c) => c.id === x)?.title ?? x))} با هم تصمیم گرفته می‌شود.</p> : null; })()}
      {o.source?.reason && <p className="body-sm text-text-subtle">دلیل پیشنهاد: {o.source.reason}</p>}
      {(() => {
        const { replaces, sameTitle } = proposalContext(o, objects);
        // components.md «گروه دکمه»: at most three side by side, the rest under «⋯» (§۳۸). The decision and its two everyday
        // alternatives stay together; «کنار قبلی» is rare and waits in «⋯». The optional reason is not a decision but a note ON
        // one, so it sits with the source line, labelled like its neighbours (§۴۸: a speech bubble alone reads as «comment» or
        // «chat»), and the three decisions never break onto two rows on a phone
        const origin = originOf?.(o);
        const reasonOpen = reason !== undefined;
        const toggleReason = () => setReason((r) => (r === undefined ? '' : undefined));
        return (
          // among other rows (`named`) the acts stand under the text as every row's do, its day is one of its facts, and what is rare is in «⋯»
          <div className={named ? undefined : 'flex flex-wrap items-center justify-between gap-inline-sm border-t border-border-subtle pt-inset-sm'}>
            {!named && <span className="flex flex-wrap items-center gap-inline-sm">
              <span className="body-sm text-text-subtle">
                {[isExample(o) && EXAMPLE_LABEL, day].filter(Boolean).join('، ')}
              </span>
              {origin && <Button size="sm" variant="ghost" aria-label={`${ORIGIN_FA[origin.of]}: «${o.title}»`} onClick={origin.onOpen}>{ORIGIN_FA[origin.of]}</Button>}
              {!narrow && !replaces && !sameTitle && <Button size="sm" variant="ghost" iconStart="MessageSquare" aria-label={`${reasonOpen ? 'برداشتن دلیل' : 'افزودن دلیل'} برای «${o.title}»`} aria-expanded={reasonOpen} onClick={toggleReason}>{reasonOpen ? 'برداشتن دلیل' : 'افزودن دلیل'}</Button>}
            </span>}
            <div className={cx('flex flex-wrap items-center', named ? 'gap-inline-sm' : 'gap-inline-xs')}>
              {(() => {
                const isBusy = busy;
                const locked = isBusy || leaving;
                return (
                  <>
                    {together?.(o.id) && onTogether
                      ? <Button size="sm" variant="secondary" iconStart="Check" disabled={locked} onClick={() => onTogether(o.id)}>تأیید…</Button>
                      : replaces
                      ? <Button size="sm" variant="secondary" iconStart="Check" loading={isBusy} disabled={locked} onClick={() => replace(replaces.id, said)}>جایگزینی</Button>
                      : <Button size="sm" variant="secondary" iconStart="Check" loading={isBusy} disabled={locked} onClick={() => accept(said)}>تأیید</Button>}
                    {!narrow && <Button size="sm" variant="ghost" iconStart="Pencil" disabled={locked} onClick={() => onEdit(o)}>ویرایش</Button>}
                    <Button size="sm" variant="ghost" iconStart="X" disabled={locked} onClick={() => reject(said)}>رد کردن</Button>
                    {(replaces || sameTitle || narrow || named) && <Menu label={`کارهای بیشتر برای «${o.title}»`} align="end" trigger={<IconButton icon="Ellipsis" size="sm" label={`کارهای بیشتر برای «${o.title}»`} />} items={[
                      // where a «⋯» is there anyway (a phone, or a replacement with its «کنار قبلی»), the optional reason waits in it too,
                      // so the row keeps the source and the decisions only; on a wide row with no «⋯» it stays a labelled button
                      ...(narrow ? [{ label: 'ویرایش', icon: 'Pencil' as const, disabled: locked, onSelect: () => onEdit(o) }] : []),
                      { label: reasonOpen ? 'برداشتن دلیل' : 'افزودن دلیل', icon: 'MessageSquare' as const, onSelect: toggleReason },
                      ...(replaces ? [{ label: 'تأیید کنار قبلی', icon: 'Check' as const, disabled: locked, onSelect: () => accept(said) }] : []),
                      ...(sameTitle ? [{ label: `جایگزینی «${sameTitle.title}»`, icon: 'Replace' as const, disabled: locked, onSelect: () => replace(sameTitle.id, said) }] : []),
                      ...(named && origin ? [{ label: ORIGIN_FA[origin.of], icon: ORIGIN_ICON[origin.of], onSelect: origin.onOpen }] : []),
                    ]} />}
                  </>
                );
              })()}
            </div>
          </div>
        );
      })()}
      {reason !== undefined && (
        <TextField label={`دلیل برای «${o.title}»`} hint="در تاریخچهٔ تغییرها ثبت می‌شود، نه در متن." value={reason ?? ''} onChange={(e) => setReason(e.target.value)} />
      )}
      </>}
    </div>
  );
};
