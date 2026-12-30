/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { TellHere, NotStored } from '../../core/notStored';
import type { Measurement, Metric } from '../../types';
import { HOME_TOP, WAITING_ONE_FA } from '../../core/homeActions';
import type { WaitingGroup } from '../../core/homeActions';
import { proposedMeasurements } from '../../core/metrics';
import { waitingSet } from '../../core/waitingSet';
import { arrangeQueue, keepQueue, nothingNew, slotsOf, tallyOf, waitItems } from '../../core/waitingQueue';
import type { WaitItem, WaitRow, WaitSlot } from '../../core/waitingQueue';
import { Alert, Button, cx, formatNumber, useLeaving } from '../../ui';
import { ProposalCard } from '../knowledge/ProposalCard';
import { ThinkingList } from '../thinking/ThinkingList';
import { RowMemoryScope } from '../shared/LongPart';
import { OutcomeCard } from './DueItems';
import { WaitingHead, waitingHints } from './WaitingDecisions';
import type { WaitingProps } from './WaitingDecisions';
import { ConflictRow, DraftCard, ExpiredCard, LooseNumberCard, NumberCard, NumbersRow, OutputCard, ReviewCard, SuggestedNumberCard, WaitRowBody, behindNames } from './WaitingCards';

/** past this many rows the way back to the first ones has left the screen, and the kinds are worth narrowing by */
const LONG_REST = 15;

/** her place in the queue of one space: kept while she is on «خانه», and when she leaves it and comes back (level 6 of the agreed design) */
interface Kept {
  slots: WaitSlot[];
  /** the rest is open: the rows that were the first ones when she opened it stay above the way to the rest */
  head: string[] | null;
  only: WaitingGroup | null;
  /** what she had opened inside the rows */
  parts: Set<string>;
}
const QUEUES = new Map<string, Kept>();
const fresh = (items: WaitItem[]): Kept => ({ slots: slotsOf(arrangeQueue(items)), head: null, only: null, parts: new Set() });

/** «۵۲ پیشنهاد، ۳ پیش‌نویس» */
const kindsSaid = (kinds: Array<{ group: WaitingGroup; count: number }>) => kinds.map((k) => `${formatNumber(k.count)} ${WAITING_ONE_FA[k.group]}`).join('، ');

interface Failure extends NotStored { again: () => void }
/** an act of one item: its failure is told to that item's row, which stays until the answer comes */
type Act = <T>(run: (here: TellHere) => T | Promise<T>, o?: { approves?: boolean }) => Promise<T>;

export interface WaitingQueueProps extends WaitingProps {
  workspaceId: string;
  metrics: Metric[];
  measurements: Measurement[];
  onRecordNumber: (metricId: string, value: number, here?: TellHere) => Promise<boolean>;
  onConfirmNumber: (id: string, here?: TellHere) => Promise<void>;
  onRemoveNumber: (id: string, here?: TellHere) => Promise<void>;
  /** the page was coming back to the line she left, but the rows were made again: it opens at its top */
  openAtTop: () => void;
  /** nothing waits: what the page says instead */
  empty: React.ReactNode;
}

/** the things that share a row leave it one by one, the way a row leaves the queue */
const Parts: React.FC<{ items: WaitItem[]; leaving: boolean; delay: (id: string) => number; draw: (i: WaitItem, leaving: boolean) => React.ReactNode }> = ({ items, leaving, delay, draw }) => {
  const { rows, rowRef } = useLeaving(items, (i) => i.id, { swap: false, delay: (i) => delay(i.id) });
  return <>{rows.map((r) => <div key={r.key} ref={rowRef(r.key)}>{draw(r.item, leaving || r.leaving)}</div>)}</>;
};

/**
 * «منتظر تو» on «خانه» (docs/decisions §۱۸۱, §۱۸۲): one queue of the things themselves, the first three in sight, each answered where it stands.
 * What comes first is core/waitingQueue.ts's; this component owns what must be true of EVERY row, so no kind of row has a rule of its own:
 *   · the rows keep their place while she is here; what is done leaves, what is undone comes back to it, what is new goes to the end
 *   · an act on its way holds its row; refused, the row is as it was, with the reason and «دوباره» in it
 *   · after an answer the focus goes to the next thing, never to the top of the page
 */
export const WaitingQueue: React.FC<WaitingQueueProps> = (p) => {
  const set = useMemo(
    () => waitingSet({ objects: p.objects, notes: p.notes, thoughts: p.thoughts, nodes: p.nodes, relationships: p.relationships, contradictions: p.contradictions, reviews: p.reviews, order: p.order, outputs: p.outputs, stale: p.stale, upkeep: p.upkeep }),
    [p.objects, p.notes, p.thoughts, p.nodes, p.relationships, p.contradictions, p.reviews, p.order, p.outputs, p.stale, p.upkeep],
  );
  const live = useMemo(() => waitItems(set, { reviews: p.reviews, order: p.order }), [set, p.reviews, p.order]);
  const [, bump] = useState(0);
  const redraw = useCallback(() => bump((n) => n + 1), []);

  // ── acts: a row whose act is on its way is held as it was, whatever the data says meanwhile ──
  const flying = useRef(new Map<string, WaitItem>());
  const failed = useRef(new Map<string, Failure>());
  const approved = useRef(new Set<string>());
  const mine = useRef<string | null>(null);
  const act = (item: WaitItem): Act => async (run, o) => {
    const go = async () => {
      let why: NotStored | undefined;
      mine.current = item.id;
      flying.current.set(item.id, item); failed.current.delete(item.id);
      if (o?.approves) approved.current.add(item.id); else approved.current.delete(item.id);
      redraw();
      try { return await run((n) => { why = n; }); } finally {
        flying.current.delete(item.id);
        if (why && why.outcome !== 'stored') failed.current.set(item.id, { ...why, again: () => void go() });
        redraw();
      }
    };
    return go();
  };
  const held = [...flying.current.values()].filter((i) => !live.some((x) => x.id === i.id));
  const items = held.length ? [...live, ...held] : live;
  for (const id of failed.current.keys()) if (!items.some((i) => i.id === id)) failed.current.delete(id);

  // ── the rows and their places ──
  const kept = useRef<Kept | null>(null);
  const remade = useRef(false);
  if (!kept.current) {
    const was = QUEUES.get(p.workspaceId);
    const same = !!was && nothingNew(was.slots, items);
    remade.current = !!was && !same;
    // back with nothing new: the same order, but what was several numbers may be one now, and what is gone gives its place up
    kept.current = same ? { ...was, slots: slotsOf(keepQueue(was.slots, items).rows.map((r) => (r.items.length === 1 ? { ...r, kind: 'one' as const } : r))) } : fresh(items);
  }
  const { slots, rows } = keepQueue(kept.current.slots, items);
  const state = kept.current;
  useLayoutEffect(() => { state.slots = slots; QUEUES.set(p.workspaceId, state); });
  const { openAtTop } = p;
  useLayoutEffect(() => { if (remade.current) openAtTop(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set1 = (next: Partial<Kept>) => { Object.assign(state, next); redraw(); };
  const part = (key: string) => ({ opened: state.parts.has(key), onOpened: (open: boolean) => { if (open) state.parts.add(key); else state.parts.delete(key); } });

  const isHead = (r: WaitRow) => !state.head || state.head.includes(r.key);
  const first = state.head ? rows.filter(isHead) : rows.slice(0, HOME_TOP);
  const rest = rows.filter((r) => !first.includes(r));
  const behind = tallyOf(rest);
  const kind = behind.kinds[0]?.group;
  const total = tallyOf(rows).count;
  const only = state.only && behind.kinds.some((k) => k.group === state.only) ? state.only : null;
  const seen = !state.head ? first : [...first, ...(only ? rest.filter((r) => r.items.some((i) => i.group === only)) : rest)];
  const firstOf = new Map(rows.map((r) => [r.key, r.items[0].id]));
  // the third row being answered is not replaced by the fourth: one goes, and another comes
  const { rows: drawn, rowRef } = useLeaving(seen, (r) => r.key, { swap: false, delay: (r) => (r.items.some((i) => approved.current.has(i.id)) ? 140 : 0) });

  // ── after an answer: the focus goes to what comes next ──
  const box = useRef<HTMLElement>(null);
  const before = useRef<string[]>([]);
  const ids = rows.flatMap((r) => r.items.map((i) => i.id));
  useLayoutEffect(() => {
    const was = before.current; before.current = ids;
    const done = mine.current;
    if (!done || !was.includes(done) || ids.includes(done)) return;
    mine.current = null;
    const at = was.indexOf(done);
    const next = was.slice(at + 1).find((id) => ids.includes(id)) ?? was.slice(0, at).reverse().find((id) => ids.includes(id));
    let tries = 0;
    const go = () => {
      const now = document.activeElement;
      const row = now?.closest('[data-wait-item]');
      const lost = !now || now === document.body || !now.isConnected || row?.getAttribute('data-wait-item') === done || !!now.closest('[inert]');
      // a form over the page is still closing: it gives the focus back first
      if (document.querySelector('.mb-dialog-layer:not(.is-inline):not([data-state=closed]):not([data-hold])')) { if (tries++ < 120) requestAnimationFrame(go); return; }
      if (!lost) return;
      // the last one is still leaving: what the page says instead comes when it has gone
      if (!ids.length && !document.getElementById('home-clear') && tries++ < 120) { requestAnimationFrame(go); return; }
      const target = (next && box.current?.querySelector<HTMLElement>(`[data-wait-item="${CSS.escape(next)}"]`)) || box.current?.querySelector<HTMLElement>('[data-wait-rest] button') || document.querySelector<HTMLElement>('#home-waiting, #home-clear');
      if (!target) return;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest' });
    };
    requestAnimationFrame(go);
  });
  // a refused act: its button was still for a moment and may have dropped the focus; the way to try again takes it
  const told = [...failed.current.keys()].join('|');
  useLayoutEffect(() => {
    if (told && document.activeElement === document.body) box.current?.querySelector<HTMLElement>('[data-wait-failed] button')?.focus({ preventScroll: true });
  }, [told]);

  const say = waitingHints(set, p, true);
  const all = p.allObjects ?? p.objects;
  const metricOf = (i: { metricId?: string }) => p.metrics.find((m) => m.id === i.metricId);
  const number = (i: WaitItem & { group: 'numbers' }, inGroup: boolean) => <NumberCard item={i.upkeep} metric={metricOf(i.upkeep)} measurements={p.measurements} inGroup={inGroup} onRecord={(v) => act(i)((here) => p.onRecordNumber(i.upkeep.metricId!, v, here))} />;
  const card = (i: WaitItem, leaving: boolean, inGroup = false): React.ReactNode => {
    const go = act(i);
    switch (i.group) {
      case 'contradictions': return (
        <ConflictRow group={i.conflict}>
          {(why) => p.renderContradictions(i.conflict.pairs, {
            onKeepContradiction: (pairs, keep) => go((here) => p.onKeepContradiction(pairs, keep, here)),
            onSeparateContradiction: (c, move, to) => go((here) => p.onSeparateContradiction(c, move, to, here)),
          }, i.id === rows.find((r) => r.items[0].group === 'contradictions')?.items[0].id, why)}
        </ConflictRow>
      );
      case 'proposals': return (
        <ProposalCard
          named proposal={i.object} objects={p.objects} nodes={p.nodes} conflicts={p.contradictions} relationships={p.relationships} {...p.proposals}
          hint={say.proposal(i.object.id)} later={!leaving && !!set.runs.waitsFor[i.object.id]} leaving={leaving} opened={state.parts.has(`later:${i.id}`)} onUnfold={part(`later:${i.id}`).onOpened}
          onAccept={(o, why) => go((here) => p.proposals.onAccept(o, why, here), { approves: true })}
          onReplace={(o, instead, why) => go((here) => p.proposals.onReplace(o, instead, why, here), { approves: true })}
          onReject={(o, why) => go((here) => p.proposals.onReject(o, why, here))}
        />
      );
      case 'drafts': return <DraftCard object={i.object} nodes={p.nodes} hint={say.structure(i.object.id)} onApprove={() => go((here) => p.onApproveDraft(i.object, here))} onReject={() => go((here) => p.onRejectDraft(i.object, here))} onEdit={() => p.onOpenObject(i.object)} />;
      case 'reviews': return (
        <ReviewCard
          named object={i.object} nodes={p.nodes} need={p.reviews?.get(i.object.id)} objects={all} changes={p.changes ?? []} behind={behindNames(i.object.id, { ...p, titleOf: say.titleOf })} hint={say.structure(i.object.id)}
          onTogether={p.proposals.together?.(i.object.id) && p.proposals.onTogether && (() => p.proposals.onTogether!(i.object.id))} onStillRight={p.onAcceptReview && (() => go((here) => p.onAcceptReview!(i.object.id, here)))} onEdit={() => p.onOpenObject(i.object)}
        />
      );
      case 'outputs': return (
        <OutputCard
          plain output={i.output} reasons={i.reasons} objects={all} changes={p.changes} {...part(`words:${i.id}`)}
          onOpen={p.onOpenOutput && (() => p.onOpenOutput!(i.output.id))} onStillRight={p.onOutputStillRight && (() => go((here) => p.onOutputStillRight!(i.output, i.reasons, here)))}
          onEdit={p.onEditOutput && (() => p.onEditOutput!(i.output))} onRerequest={p.onRerequest && (() => p.onRerequest!(i.output))}
        />
      );
      case 'due': return (
        <ThinkingList
          stacked items={[i.thought]} objects={p.objects} nodes={p.nodes} acts={p.acts} {...p.thoughtSteps} inlineReview onConvert={(t, type) => go((here) => p.onToKnowledge(t, type, here))}
          // a verdict is written in a dialog that stays open when it is refused, so its failure is the page's message; «هنوز زود است» is a press in the row
          assumption={p.assumption && { onWork: p.assumption.onWork, onReview: (id, verdict, note) => go((here) => p.assumption!.onReview(id, verdict, note, verdict === 'later' ? here : undefined)) }}
        />
      );
      case 'outcomes': {
        const decision = p.outcomes.decisions.find((o) => o.id === i.upkeep.id) ?? all.find((o) => o.id === i.upkeep.id);
        return decision && <WaitRowBody icon="CalendarDays"><OutcomeCard plain decision={decision} expectations={p.outcomes.expectations} onOutcome={(id, text, verdict, seen) => go((here) => p.outcomes.onOutcome(id, text, verdict, seen, here))} onTooEarly={p.outcomes.onTooEarly && ((id) => go((here) => p.outcomes.onTooEarly!(id, here)))} /></WaitRowBody>;
      }
      case 'expired': return <ExpiredCard item={i.upkeep} object={all.find((o) => o.id === i.upkeep.id)} nodes={p.nodes} onOpen={() => p.onUpkeep?.([i.upkeep])} />;
      case 'numbers': return number(i as WaitItem & { group: 'numbers' }, inGroup);
      case 'suggested': return <SuggestedNumberCard item={i.upkeep} metric={metricOf(i.upkeep)} values={proposedMeasurements(p.measurements).filter((m) => m.metricId === i.upkeep.metricId)} nodes={p.nodes} onConfirm={(id) => go((here) => p.onConfirmNumber(id, here))} onRemove={(id) => go((here) => p.onRemoveNumber(id, here))} />;
      case 'unlinked': return <LooseNumberCard item={i.upkeep} metric={metricOf(i.upkeep)} measurements={p.measurements} onLink={() => p.onUpkeep?.([i.upkeep])} />;
    }
  };
  /** the frame every item has, whatever it is */
  const framed = (i: WaitItem, leaving: boolean, inGroup = false) => {
    const f = leaving ? undefined : failed.current.get(i.id);
    return (
      <div data-wait-item={i.id} tabIndex={-1} role="group" aria-label={`${WAITING_ONE_FA[i.group]}: ${i.title}`} className="flex flex-col gap-stack-sm" onFocus={() => { mine.current = i.id; }} onPointerDown={() => { mine.current = i.id; }}>
        <RowMemoryScope row={i.id} parts={state.parts}>{card(i, leaving, inGroup)}</RowMemoryScope>
        {f && (
          <div data-wait-failed>
            <Alert intent={f.outcome === 'unknown' ? 'warning' : 'danger'} title={f.outcome === 'unknown' ? 'معلوم نیست ثبت شد یا نه' : 'ثبت نشد'} action={f.never || f.newer ? undefined : <Button size="sm" variant="secondary" onClick={f.again}>دوباره</Button>}>{f.why}</Alert>
          </div>
        )}
      </div>
    );
  };
  const pause = (id: string) => (approved.current.has(id) ? 140 : 0);
  const body = (r: WaitRow, leaving: boolean) => {
    if (r.kind === 'numbers') {
      const days = r.items.map((i) => i.day).filter((d): d is string => !!d).sort();
      const inRest = !!state.head && !state.head.includes(r.key);
      return (
        <NumbersRow count={r.items.length} names={r.items.map((i) => i.title)} since={days[0]} open={state.parts.has('numbers')} always={inRest} onToggle={() => { const o = part('numbers'); o.onOpened(!o.opened); redraw(); }}
          onPaste={p.onUpkeep && r.items.length > 1 ? () => p.onUpkeep!(r.items.flatMap((i) => (i.group === 'numbers' ? [i.upkeep] : []))) : undefined}>
          <Parts items={r.items} leaving={leaving} delay={pause} draw={(i, gone) => framed(i, gone, true)} />
        </NumbersRow>
      );
    }
    return (
      <>
        {r.kind === 'together' && <p className="body-sm text-text-subtle" data-testid="concurrent-unit">این {formatNumber(r.items.length)} مورد به هم تکیه دارند و با هم تصمیم گرفته می‌شوند.</p>}
        <Parts items={r.items} leaving={leaving} delay={pause} draw={(i, gone) => framed(i, gone)} />
      </>
    );
  };

  if (rows.length === 0 && drawn.length === 0) return <>{p.empty}</>;
  const openRest = () => set1({ head: first.map((r) => r.key), only: null });
  const shut = () => { set1({ head: null, only: null }); const b = box.current?.querySelector<HTMLElement>('[data-wait-rest] button'); requestAnimationFrame(() => { b?.focus({ preventScroll: true }); b?.scrollIntoView({ block: 'nearest' }); }); };
  // the way to the rest stands between the first ones and the rest, and stays there when it opens
  const headEnd = drawn.reduce((n, r, at) => (isHead(r.item) ? at + 1 : n), 0);
  const control = rest.length > 0 && (
    <li key="rest" data-wait-rest className="flex flex-col gap-stack-xs py-stack-md">
      <div><Button variant="secondary" size="sm" iconEnd={state.head ? 'ChevronUp' : 'ChevronDown'} aria-expanded={!!state.head} onClick={() => (state.head ? shut() : openRest())}>
        {state.head ? 'بستن موارد دیگر' : behind.kinds.length === 1 ? `دیدن ${formatNumber(behind.count)} ${WAITING_ONE_FA[kind]} دیگر` : `دیدن ${formatNumber(behind.count)} مورد دیگر`}
      </Button></div>
      {behind.kinds.length > 1 && (state.head && rest.length > LONG_REST
        ? (
          <div className="flex flex-wrap gap-inline-xs" role="group" aria-label="از موارد دیگر، فقط">
            <Button size="sm" variant={only ? 'ghost' : 'secondary'} aria-pressed={!only} onClick={() => set1({ only: null })}>{`همه (${formatNumber(behind.count)})`}</Button>
            {behind.kinds.map((k) => <Button key={k.group} size="sm" variant={only === k.group ? 'secondary' : 'ghost'} aria-pressed={only === k.group} onClick={() => set1({ only: k.group })}>{`${WAITING_ONE_FA[k.group]} (${formatNumber(k.count)})`}</Button>)}
          </div>
        )
        : <p className="body-sm text-text-subtle" data-testid="waiting-kinds">{kindsSaid(behind.kinds)}</p>)}
    </li>
  );
  const row = ({ item: r, key, leaving, entering }: (typeof drawn)[number]) => (
    <li key={key} ref={rowRef(key)} className={cx('flex flex-col gap-stack-md py-stack-md', entering && 'mb-appear')} data-group={r.items[0].group} data-testid="waiting-row" data-first={firstOf.get(key)}>{body(r, leaving)}</li>
  );
  return (
    <section ref={box} className="flex flex-col gap-stack-xs" aria-labelledby="home-waiting" data-testid="waiting-queue">
      <WaitingHead count={total} preview={set.proposals.length + set.drafts.length > 0} onPreviewTruth={p.onPreviewTruth} onCompareIfApproved={p.onCompareIfApproved} />
      <ul className="mb-waitlist flex flex-col" aria-label="منتظر تو">
        {drawn.slice(0, headEnd).map(row)}
        {control}
        {drawn.slice(headEnd).map(row)}
      </ul>
      {state.head && rest.length > HOME_TOP && <div><Button size="sm" variant="ghost" className="-ms-inset-md" iconEnd="ChevronUp" onClick={shut}>بستن موارد دیگر</Button></div>}
    </section>
  );
};
