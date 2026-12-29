/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { nowDate } from '../../core/clock';
import type { DecisionRuns, RunPlace } from '../../core/decisionOrder';
import { restatesTitle } from '../../core/persianFold';
import { labelOf } from '../../core/nodeTree';
import React, { useRef, useState } from 'react';
import { proposalConflicts, proposalContext } from '../../core/proposalContext';
import { EXAMPLE_LABEL, isExample } from '../../core/provenance';
import { BeforeAfter } from '../shared/BeforeAfter';
import { governingRedLines } from '../../core/governingRedLines';
import { placesOf, waitingExceptions } from '../../core/effectiveContext';
import { GoverningRedLines } from '../shared/GoverningRedLines';
import type { ContextObject, ContextRelationship, Contradiction, ObjectSource, TreeNode } from '../../types';
import { TextBody, Badge, Button, Card, Icon, IconButton, cx, Menu, TextField, TypeBadge, formatJalaliDate, formatNumber, Nuqta, useLeaving, useMedia, PHONE } from '../../ui';
import { kindWord } from '../../core/kinds';
import { Facts } from '../shared/Facts';
import { HeldDraft } from '../shared/HeldDraft';
import { WaitingAside } from './WaitingAside';
import { RunHeads, inRun } from '../shared/RunHeads';
import { joinNames } from '../../core/said';


/** the same words the item's own history uses */
export const ORIGIN_FA = { thought: 'دیدن فکر', note: 'دیدن یادداشت', output: 'در خروجی‌ها' } as const;

interface Props {
  objects: ContextObject[];
  nodes: TreeNode[];
  /** the optional reason goes to the Change log (never into the text) */
  onAccept: (obj: ContextObject, reason?: string) => void | Promise<unknown>;
  onReplace: (obj: ContextObject, replacesId: string, reason?: string) => void | Promise<unknown>;
  onEdit: (obj: ContextObject) => void;
  onReject: (obj: ContextObject, reason?: string) => void | Promise<unknown>;
  /** the way back to what it was made from here (her thought, note or output); none when there is nothing to open */
  originOf?: (obj: ContextObject) => { of: keyof typeof ORIGIN_FA; onOpen: () => void } | undefined;
  onOpenImport?: () => void;
  onOpenPack?: () => void;
  onOpenMemory?: () => void;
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
  /** the other members when this proposal belongs to an open concurrent unit: it is not confirmed alone, so «تأیید…» opens the
   *  surface where the whole unit is read and settled together (onTogether) */
  together?: (id: string) => string[] | undefined;
  onTogether?: (id: string) => void;
  /** the space's unresolved contradictions (one list for the app): a proposal's provable ones are said on its card */
  conflicts?: Contradiction[];
  /** the space's relations: a red line set aside for a section does not govern a proposal there */
  relationships?: ContextRelationship[];
}

/** Suggested, imported and pasted content waits here. Nothing is a fact until the user confirms it. */
export const ProposalInbox: React.FC<Props> = ({ objects, nodes, onAccept, onReplace, onEdit, onReject, keepOrder, hints, runs, nested, bare, context, conflicts, relationships, together, onTogether, originOf }) => {
  // a phone: the decision and its everyday alternative (تأیید · رد) stay seen; ویرایش and the optional reason go into the card's
  // «⋯» (root-cause audit, blind spot 4: a card was ~260px, so not even two fitted on a 390 screen)
  const narrow = useMedia(PHONE);
  const pending = objects.filter((o) => o.status === 'Proposed').sort(keepOrder ? () => 0 : (a, b) => (b.source?.at ?? b.createdAt).localeCompare(a.source?.at ?? a.createdAt));
  const label = (id: string) => labelOf(nodes, id, id);
  const [reasons, setReasons] = useState<Record<string, string | undefined>>({}); // undefined = field closed
  const reasonOf = (id: string) => reasons[id]?.trim() || undefined;
  // a proposal that is decided does not vanish: an approved one shows its dot settling into «حقیقت», then the row fades and its
  // gap closes (motion.md «تأیید: پیشنهاد ← حقیقت»); a rejected one just fades and closes. The list never jumps.
  // (which ones were approved is remembered here: the parent may pass only the proposals, so the approved one is no longer in it)
  const accepted = useRef(new Set<string>());
  const { rows, rowRef } = useLeaving(pending, (o) => o.id, { delay: (o) => (accepted.current.has(o.id) ? 140 : 0) });
  const truthNow = (o: ContextObject, leaving: boolean) => leaving && accepted.current.has(o.id);
  const busyRef = useRef(new Set<string>());
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const runBusy = (id: string, fn: () => void | Promise<unknown>) => {
    if (busyRef.current.has(id)) return;
    busyRef.current.add(id);
    setBusyIds(new Set(busyRef.current));
    void Promise.resolve(fn()).finally(() => {
      busyRef.current.delete(id);
      setBusyIds(new Set(busyRef.current));
    });
  };
  const accept = (o: ContextObject, reason?: string) => runBusy(o.id, () => { accepted.current.add(o.id); return onAccept(o, reason); });
  const reject = (o: ContextObject, reason?: string) => runBusy(o.id, () => { accepted.current.delete(o.id); return onReject(o, reason); });
  const replace = (o: ContextObject, replacesId: string, reason?: string) => runBusy(o.id, () => { accepted.current.add(o.id); return onReplace(o, replacesId, reason); });
  // one rule for what waits: whatever it waits for, in this list or an open decision of «فکر», it is one line that names it until she
  // opens it, and what can be decided now stands whole. Once that is answered it waits no more, so it opens on its own. It is a guide,
  // never a lock: opened early, it is confirmed like any other
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const flip = (id: string) => setUnfolded((cur) => { const n = new Set(cur); if (!n.delete(id)) n.add(id); return n; });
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
          const later = !leaving && !!runs?.waitsFor[o.id];
          const folded = later && !unfolded.has(o.id);
          return (
          <React.Fragment key={key}>
          {!leaving && <RunHeads place={place} sections={place?.startsRun ? sectionsOf(place.run) : []} />}
          {runs?.together[o.id] && <li className={cx(inRun(place), 'body-sm text-text-subtle')} data-testid="concurrent-unit">تصمیم همزمان: {formatNumber(runs.together[o.id])} موردِ بعدی به هم تکیه دارند و با هم تأیید می‌شوند.</li>}
          <li ref={rowRef(key)} data-knowledge={truthNow(o, leaving) ? 'truth' : 'proposed'} data-folded={folded || undefined} className={cx(inRun(place), 'mb-knowledge mb-card--pad-lg flex flex-col gap-stack-sm')}>
            <Nuqta state={truthNow(o, leaving) ? 'truth' : 'proposed'} className="mb-knowledge__nuqta" />
            <div className="flex flex-col gap-stack-xs">
              {later
                ? <button type="button" className="mb-textrow headline flex items-start justify-between gap-inline-sm text-start text-text-default" aria-expanded={!folded} onClick={() => flip(o.id)}><span className="mb-textrow__say">{o.title}</span><span className="mb-lead shrink-0"><Icon name={folded ? 'ChevronDown' : 'ChevronUp'} size="sm" className="text-icon-subtle" /></span></button>
                : <span className="headline text-text-default">{o.title}</span>}
              {!folded && <Facts type={o.type} sections={[label(o.nodeId)]} labels={o.facets} />}
            </div>
            {hints?.[o.id] && <p className="body-sm text-text-subtle">{hints[o.id]}</p>}
            {!folded && <>
            {(() => {
              const ctx = proposalContext(o, context ?? objects);
              const aside = waitingExceptions(o, context ?? objects, nodes, relationships ?? [], ctx.replaces);
              return (
                <>
                  {/* «تغییر پیشنهادی» names a change; a new item is just its text, and a text that only repeats its title is not said twice */}
                  {ctx.replaces ? (
                    <div className="flex flex-col gap-stack-xs">
                      <span className="label-sm text-text-subtle">تغییر پیشنهادی</span>
                      <p className="body-sm text-text-default">جای «{ctx.replaces.title}» را می‌گیرد{ctx.replaces.title !== o.title ? ` با عنوان «${o.title}»` : ''}:</p>
                      <BeforeAfter before={ctx.replaces.content} after={o.content} />
                    </div>
                  ) : !restatesTitle(o.title, o.content) && (
                    <TextBody text={o.content} />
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
                  {o.type !== 'Constraint' && <GoverningRedLines lines={governingRedLines(placesOf(o), context ?? objects, nodes, relationships ?? [], nowDate()).filter((l) => placesOf(o).length > 1 || !aside.some((x) => x.id === l.object.id))} nodes={nodes} />}
                  <WaitingAside item={o} replaces={ctx.replaces} objects={context ?? objects} nodes={nodes} relationships={relationships ?? []} />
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
            {(() => { const others = together?.(o.id); return others && onTogether ? <p className="body-sm text-text-subtle">با {joinNames(others.map((x) => (context ?? objects).find((c) => c.id === x)?.title ?? x))} با هم تصمیم گرفته می‌شود.</p> : null; })()}
            {o.source?.reason && <p className="body-sm text-text-subtle">دلیل پیشنهاد: {o.source.reason}</p>}
            {(() => {
              const { replaces, sameTitle } = proposalContext(o, context ?? objects);
              // components.md «گروه دکمه»: at most three side by side, the rest under «⋯» (§۳۸). The decision and its two everyday
              // alternatives stay together; «کنار قبلی» is rare and waits in «⋯». The optional reason is not a decision but a note ON
              // one, so it sits with the source line, labelled like its neighbours (§۴۸: a speech bubble alone reads as «comment» or
              // «chat»), and the three decisions never break onto two rows on a phone
              const origin = originOf?.(o);
              const reasonOpen = reasons[o.id] !== undefined;
              const toggleReason = () => setReasons((r) => ({ ...r, [o.id]: r[o.id] === undefined ? '' : undefined }));
              return (
                <div className="flex flex-wrap items-center justify-between gap-inline-sm border-t border-border-subtle pt-inset-sm">
                  <span className="flex flex-wrap items-center gap-inline-sm">
                    <span className="body-sm text-text-subtle">
                      {[isExample(o) && EXAMPLE_LABEL, formatJalaliDate((!isExample(o) && o.source?.at) || o.createdAt)].filter(Boolean).join('، ')}
                    </span>
                    {origin && <Button size="sm" variant="ghost" aria-label={`${ORIGIN_FA[origin.of]}: «${o.title}»`} onClick={origin.onOpen}>{ORIGIN_FA[origin.of]}</Button>}
                    {!narrow && !replaces && !sameTitle && <Button size="sm" variant="ghost" iconStart="MessageSquare" aria-label={`${reasonOpen ? 'برداشتن دلیل' : 'افزودن دلیل'} برای «${o.title}»`} aria-expanded={reasonOpen} onClick={toggleReason}>{reasonOpen ? 'برداشتن دلیل' : 'افزودن دلیل'}</Button>}
                  </span>
                  <div className="flex flex-wrap items-center gap-inline-xs">
                    {(() => {
                      const isBusy = busyIds.has(o.id);
                      const locked = isBusy || leaving;
                      return (
                        <>
                          {together?.(o.id) && onTogether
                            ? <Button size="sm" variant="secondary" iconStart="Check" disabled={locked} onClick={() => onTogether(o.id)}>تأیید…</Button>
                            : replaces
                            ? <Button size="sm" variant="secondary" iconStart="Check" loading={isBusy} disabled={locked} onClick={() => replace(o, replaces.id, reasonOf(o.id))}>جایگزینی</Button>
                            : <Button size="sm" variant="secondary" iconStart="Check" loading={isBusy} disabled={locked} onClick={() => accept(o, reasonOf(o.id))}>تأیید</Button>}
                          {!narrow && <Button size="sm" variant="ghost" iconStart="Pencil" disabled={locked} onClick={() => onEdit(o)}>ویرایش</Button>}
                          <Button size="sm" variant="ghost" iconStart="X" disabled={locked} onClick={() => reject(o, reasonOf(o.id))}>رد کردن</Button>
                          {(replaces || sameTitle || narrow) && <Menu label={`کارهای بیشتر برای «${o.title}»`} align="end" trigger={<IconButton icon="Ellipsis" size="sm" label={`کارهای بیشتر برای «${o.title}»`} />} items={[
                            // where a «⋯» is there anyway (a phone, or a replacement with its «کنار قبلی»), the optional reason waits in it too,
                            // so the row keeps the source and the decisions only; on a wide row with no «⋯» it stays a labelled button
                            ...(narrow ? [{ label: 'ویرایش', icon: 'Pencil' as const, disabled: locked, onSelect: () => onEdit(o) }] : []),
                            { label: reasonOpen ? 'برداشتن دلیل' : 'افزودن دلیل', icon: 'MessageSquare' as const, onSelect: toggleReason },
                            ...(replaces ? [{ label: 'تأیید کنار قبلی', icon: 'Check' as const, disabled: locked, onSelect: () => accept(o, reasonOf(o.id)) }] : []),
                            ...(sameTitle ? [{ label: `جایگزینی «${sameTitle.title}»`, icon: 'Replace' as const, disabled: locked, onSelect: () => replace(o, sameTitle.id, reasonOf(o.id)) }] : []),
                          ]} />}
                        </>
                      );
                    })()}
                  </div>
                </div>
              );
            })()}
            {reasons[o.id] !== undefined && (
              <TextField label={`دلیل برای «${o.title}»`} hint="در تاریخچهٔ تغییرها ثبت می‌شود، نه در متن." value={reasons[o.id] ?? ''} onChange={(e) => setReasons((r) => ({ ...r, [o.id]: e.target.value }))} />
            )}
            </>}
          </li>
          </React.Fragment>
          );
        })}
      </ul>
    </section>
  );
};
