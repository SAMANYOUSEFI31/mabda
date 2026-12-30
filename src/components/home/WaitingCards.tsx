/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * One thing that waits, with what it is, why it is asked and the acts that answer it. «خانه» and a section's page lay them out differently
 * (docs/decisions §۱۸۱) but draw the same cards: what can be done with a thing never depends on where she met it.
 */

import React, { useId, useState } from 'react';
import type { ContextChange, ContextObject, GeneratedDeliverable, Measurement, Metric, TreeNode } from '../../types';
import { latestOf, parseNumber } from '../../core/metrics';
import { MX } from '../../core/metricsText';
import type { UpkeepItem } from '../../core/upkeep';
import { UPKEEP_ACT_FA } from '../../core/homeActions';
import { clearOnceSaved } from '../../core/saveFlow';
import { draftRenames } from '../../core/knowledgeGuess';
import { waitingBehind } from '../../core/decisionGraph';
import type { ReviewNeed } from '../../core/decisionGraph';
import type { StaleAsset } from '../../core/impactEngine';
import { labelOf } from '../../core/nodeTree';
import { EXAMPLE_LABEL, isExample } from '../../core/provenance';
import { restatesTitle } from '../../core/persianFold';
import { joinMarked, joinNames } from '../../core/said';
import { Button, Card, FormScope, Icon, Nuqta, TextField, TextBody, formatJalaliDate, formatNumber } from '../../ui';
import type { IconName } from '../../ui';
import { StaleReasons } from '../outputs/StaleReasons';
import { StaleWords } from '../outputs/StaleWords';
import { Names } from '../shared/Names';
import { Facts } from '../shared/Facts';
import { BeforeAfter } from '../shared/BeforeAfter';
import { LongPart, useKeptOpen } from '../shared/LongPart';
import { groupReason } from '../knowledge/ContradictionPanel';
import type { ContradictionGroup } from '../../core/contradictionGroups';
import { ReviewEvidence } from '../knowledge/ReviewEvidence';

type Answer = void | Promise<unknown>;
/** the press shows on its own button until the answer comes, and no second answer goes out meanwhile */
function useAnswer() {
  const [busy, setBusy] = useState<string | null>(null);
  const run = (key: string, fn: () => Answer) => { if (busy) return; setBusy(key); void Promise.resolve(fn()).finally(() => setBusy(null)); };
  return { of: (key: string, fn: () => Answer) => ({ loading: busy === key, disabled: !!busy, onClick: () => run(key, fn) }), busy: busy !== null };
}

/** a thing that is not a state of knowledge (an output, a date, a number): its sign stands where the others have their nuqta */
export const WaitRowBody: React.FC<{ icon?: IconName; /** a contradiction has a nuqta of its own */ sign?: React.ReactNode; title?: React.ReactNode; children?: React.ReactNode; testId?: string }> = ({ icon, sign, title, children, testId }) => (
  <div className="mb-waitrow flex flex-col gap-stack-xs" data-testid={testId}>
    <span className="mb-waitrow__sign mb-lead headline text-icon-subtle">{sign ?? (icon && <Icon name={icon} size="md" />)}</span>
    {title && <span className="headline text-text-default">{title}</span>}
    {children}
  </div>
);

/** two claims that cannot both hold: which ones, why, and one act that opens the comparison under it. The evidence is seen before the choice, but
 *  it does not take the first screen before she asked for it (§۱۸۱) */
export const ConflictRow: React.FC<{ group: ContradictionGroup; children: (said: string) => React.ReactNode }> = ({ group: g, children }) => {
  const [open, setOpen] = useKeptOpen('compare');
  const id = useId();
  const why = groupReason(g);
  return (
    <WaitRowBody sign={<Nuqta state="conflict" size="md" label={false} />} title={<Names names={g.members.map((o) => o.title)} />}>
      <Facts first="تناقض" />
      <p className="body text-text-default">{why}</p>
      <div className="pt-stack-xs"><Button size="sm" variant="secondary" iconEnd={open ? 'ChevronUp' : 'ChevronDown'} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>{open ? 'بستن مقایسه' : 'مقایسه'}</Button></div>
      {open && <div id={id} className="pt-stack-sm">{children(why)}</div>}
    </WaitRowBody>
  );
};

interface DraftProps { object: ContextObject; nodes: TreeNode[]; hint?: string; onApprove: () => Answer; onReject: () => Answer; onEdit: () => void }
export const DraftCard: React.FC<DraftProps> = ({ object: o, nodes, hint, onApprove, onReject, onEdit }) => {
  const { of, busy } = useAnswer();
  return (
    <Card padding="md" knowledge="revised" className="flex flex-col gap-stack-sm" aria-label={`پیش‌نویس در انتظار تأیید: ${o.title}`}>
      <span className="flex flex-col gap-stack-xs"><span className="headline text-text-default">{o.title}</span><Facts first="پیش‌نویس" type={o.type} sections={[labelOf(nodes, o.nodeId, '')]} labels={o.facets} rest={[isExample(o) && EXAMPLE_LABEL]} /></span>
      {hint && <p className="body-sm text-text-subtle">{hint}</p>}
      {draftRenames(o) && (
        <div className="flex flex-col gap-stack-xs">
          <span className="label-sm text-text-subtle">تغییر عنوان</span>
          <BeforeAfter before={o.title} after={o.draft!.title!} />
        </div>
      )}
      <LongPart part="text" of={o.title}><BeforeAfter before={o.content} after={o.draft!.content} /></LongPart>
      {o.draft!.reason && <p className="body-sm text-text-default"><span className="label-sm text-text-subtle">دلیل: </span>{o.draft!.reason}</p>}
      <div className="flex flex-wrap gap-inline-sm">
        <Button size="sm" variant="secondary" iconStart="Check" {...of('yes', onApprove)}>جایگزینی</Button>
        {/* the same three, in the same order, as every waiting proposal: decide, change, refuse (§۳۸) */}
        <Button size="sm" variant="ghost" iconStart="Pencil" disabled={busy} onClick={onEdit}>ویرایش</Button>
        <Button size="sm" variant="ghost" iconStart="X" {...of('no', onReject)}>رد کردن</Button>
      </div>
    </Card>
  );
};

export interface Behind { reviews?: Map<string, ReviewNeed>; allReviews?: Map<string, ReviewNeed>; stale?: StaleAsset[]; allStale?: StaleAsset[]; outputs?: GeneratedDeliverable[]; titleOf: (id: string) => string }
/** one change is asked once (§۱۰۹): what waits for the answer about `id` is named there instead of standing as rows of its own */
export function behindNames(id: string, p: Behind): string[] {
  const all = new Map([...(p.allReviews ?? [])].filter(([k, n]) => p.reviews?.has(k) || n.behind));
  // one that waits for a second answer too says so: this answer alone does not settle it
  const also = (ids: string[]) => { const rest = [...new Set(ids)].filter((x) => x !== id && p.reviews?.has(x)); return rest.length ? ` (و جواب ${joinNames(rest.map(p.titleOf))})` : ''; };
  const gatesOf = (x: string) => (p.reviews?.has(x) ? [x] : all.get(x)?.behind ?? []);
  const items = waitingBehind(id, all).map((k) => `«${p.titleOf(k)}»${also(gatesOf(k))}`);
  const outs = (p.allStale ?? []).filter((s) => !p.stale?.some((x) => x.deliverableId === s.deliverableId)).flatMap((s) => {
    const gates = s.reasons.flatMap((r) => gatesOf(r.objectId));
    return gates.includes(id) ? (p.outputs ?? []).filter((d) => d.id === s.deliverableId).map((d) => `خروجی «${d.title}»${also(gates)}`) : [];
  });
  return [...items, ...outs];
}

interface ReviewProps {
  object: ContextObject; nodes: TreeNode[]; need?: ReviewNeed; objects: ContextObject[]; changes: ContextChange[]; behind: string[]; hint?: string;
  /** in a list that holds other things too: it says what it is */
  named?: boolean;
  /** decided with others: the whole decision is read together first */
  onTogether?: () => void;
  onStillRight?: () => Answer; onEdit: () => void;
}
export const ReviewCard: React.FC<ReviewProps> = ({ object: o, nodes, need, objects, changes, behind, hint, named, onTogether, onStillRight, onEdit }) => {
  const { of, busy } = useAnswer();
  return (
    <Card padding="md" knowledge="stale" className="flex flex-col gap-stack-xs">
      <span className="headline text-text-default">{o.title}</span>
      <Facts first={named && 'قدیمی'} type={o.type} sections={[labelOf(nodes, o.nodeId, '')]} labels={o.facets} rest={[isExample(o) && EXAMPLE_LABEL]} />
      <span className="body line-clamp-3 whitespace-pre-wrap text-text-default">{o.content}</span>
      {need ? <LongPart part="evidence" of={o.title}><ReviewEvidence need={need} objects={objects} changes={changes} titleOf={(id) => objects.find((x) => x.id === id)?.title ?? id} /></LongPart> : <span className="body-sm text-text-default">برای نگاه دوباره علامت خورده است.</span>}
      {behind.length > 0 && <span className="body-sm text-text-subtle" data-testid="review-behind">منتظر همین جواب: {joinMarked(behind)}</span>}
      {hint && <span className="body-sm text-text-subtle">{hint}</span>}
      <div className="flex flex-wrap gap-inline-sm">
        {onTogether
          ? <Button size="sm" variant="secondary" iconStart="Check" onClick={onTogether}>هنوز درست است…</Button>
          : onStillRight && <Button size="sm" variant="secondary" iconStart="Check" {...of('yes', onStillRight)}>هنوز درست است</Button>}
        <Button size="sm" variant="ghost" iconStart="Pencil" disabled={busy} onClick={onEdit}>ویرایش</Button>
      </div>
    </Card>
  );
};

interface OutputProps {
  output: GeneratedDeliverable; reasons: StaleAsset['reasons']; objects: ContextObject[]; changes?: ContextChange[];
  /** several stand under one reason, said once above them */
  reasonAbove?: boolean;
  /** in a list that already sets its rows apart: no box of its own */
  plain?: boolean;
  /** «چه عوض شده؟» was open when she left */
  opened?: boolean; onOpened?: (open: boolean) => void;
  onOpen?: () => void; onStillRight?: () => Answer; onEdit?: () => void; onRerequest?: () => void;
}
export const OutputCard: React.FC<OutputProps> = ({ output: d, reasons, objects, changes, reasonAbove = false, plain = false, opened, onOpened, onOpen, onStillRight, onEdit, onRerequest }) => {
  const { of, busy } = useAnswer();
  const title = onOpen ? <button type="button" className="mb-textrow flex flex-1 items-start justify-between gap-inline-sm text-start" onClick={onOpen}><span className="mb-textrow__say">{d.title}</span><span className="mb-lead shrink-0"><Icon name="ChevronLeft" size="sm" className="mb-flip text-icon-subtle" /></span></button> : d.title;
  const rest = (
    <>
      <StaleReasons reasons={reasons} hidden={reasonAbove} />
      <StaleWords output={d} reasons={reasons} objects={objects} changes={changes} opened={opened} onOpened={onOpened} />
      <div className="flex flex-wrap gap-inline-sm">
        {onStillRight && <Button size="sm" variant="secondary" iconStart="Check" {...of('yes', onStillRight)}>هنوز درست است</Button>}
        {onEdit && <Button size="sm" variant="ghost" iconStart="Pencil" disabled={busy} onClick={onEdit}>ویرایش</Button>}
        {onRerequest && <Button size="sm" variant="ghost" iconStart="RefreshCw" disabled={busy} onClick={onRerequest}>درخواست دوباره</Button>}
      </div>
    </>
  );
  if (plain) return <WaitRowBody icon="Package" title={title} testId="waiting-output"><Facts first="خروجی قدیمی" />{rest}</WaitRowBody>;
  return (
    <Card padding="md" className="flex flex-col gap-stack-xs" data-testid="waiting-output">
      <span className="headline flex items-start gap-inline-sm text-text-default"><span className="mb-lead text-icon-subtle"><Icon name="Package" size="md" /></span>{title}</span>
      {rest}
    </Card>
  );
};

/** a truth past its «معتبر تا»: its text, so she sees whether it still holds, and the way to its date */
export const ExpiredCard: React.FC<{ item: UpkeepItem; object?: ContextObject; nodes: TreeNode[]; onOpen: () => void }> = ({ item, object: o, nodes, onOpen }) => (
  <WaitRowBody icon="CalendarX" title={item.title}>
    <Facts first={item.day ? `اعتبارش ${formatJalaliDate(item.day)} تمام شد` : 'اعتبارش تمام شد'} type={o?.type} sections={o ? [labelOf(nodes, o.nodeId, '')] : []} labels={o?.facets} />
    {o && !restatesTitle(o.title, o.content) && <LongPart part="text" of={o.title}><TextBody text={o.content} /></LongPart>}
    <p className="body-sm text-text-subtle">دیگر در خروجی‌ها به کار نمی‌رود.</p>
    <div><Button size="sm" variant="secondary" aria-label={`${UPKEEP_ACT_FA.expired}: ${item.title}`} onClick={onOpen}>{UPKEEP_ACT_FA.expired}</Button></div>
  </WaitRowBody>
);

const unitOf = (m?: Metric) => (m?.unit ? ` ${m.unit}` : '');
const lastSaid = (m: Metric | undefined, measurements: Measurement[]) => { const last = m && latestOf(m.id, measurements); return last ? `آخرین: ${formatNumber(last.value, 2)}${unitOf(m)}، ${formatJalaliDate(last.at)}` : 'هنوز عددی ثبت نشده'; };

/** one number whose day came: written and stored here, on its own. `inGroup`: several share one row, whose head says why they are asked */
export const NumberCard: React.FC<{ item: UpkeepItem; metric?: Metric; measurements: Measurement[]; inGroup?: boolean; onRecord: (value: number) => Promise<boolean> }> = ({ item, metric, measurements, inGroup = false, onRecord }) => {
  const [raw, setRaw] = useState('');
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const label = useId();
  const value = parseNumber(raw);
  const bad = tried && !!raw.trim() && value === null;
  const record = async () => {
    if (busy) return;
    setTried(true);
    if (value === null) return;
    setBusy(true);
    try { await clearOnceSaved(() => onRecord(value), () => { setRaw(''); setTried(false); }); } finally { setBusy(false); }
  };
  const form = (
    <FormScope>
      <form className="flex items-start gap-inline-sm" onSubmit={(e) => { e.preventDefault(); void record(); }}>
        <TextField size="sm" className="mb-numberfield" aria-labelledby={label} inputMode="decimal" value={raw} onChange={(e) => setRaw(e.target.value)} placeholder={metric?.unit || undefined} error={bad ? 'عدد معتبر بنویس.' : undefined} />
        <Button type="submit" size="sm" variant="secondary" loading={busy} disabled={!raw.trim()}>{UPKEEP_ACT_FA.numbers}</Button>
      </form>
    </FormScope>
  );
  if (inGroup) return <div className="flex flex-col gap-stack-xs"><span id={label} className="label text-text-default">{item.title}</span><span className="body-sm text-text-subtle">{lastSaid(metric, measurements)}</span>{form}</div>;
  return <WaitRowBody icon="TrendingUp" title={<span id={label}>{item.title}</span>}><Facts first="وقت ثبت عدد تازه" rest={[lastSaid(metric, measurements)]} />{form}</WaitRowBody>;
};

/** a number that came from outside: each value is judged by itself, by the same two words as in the item's own form */
export const SuggestedNumberCard: React.FC<{ item: UpkeepItem; metric?: Metric; values: Measurement[]; nodes: TreeNode[]; onConfirm: (id: string) => Answer; onRemove: (id: string) => Answer }> = ({ item, metric, values, nodes, onConfirm, onRemove }) => {
  const { of } = useAnswer();
  return (
    <WaitRowBody icon="TrendingUp" title={item.title}>
      <Facts first="عدد پیشنهادی" sections={item.nodeId ? [labelOf(nodes, item.nodeId, '')] : []} />
      <LongPart part="values" of={item.title}>
      <ul className="flex flex-col gap-stack-xs">
        {values.map((v) => (
          <li key={v.id} className="flex flex-wrap items-center justify-between gap-inline-sm">
            <span className="body text-text-default">{formatNumber(v.value, 2)}{unitOf(metric)}، {formatJalaliDate(v.at)}</span>
            <span className="flex gap-inline-xs">
              <Button size="sm" variant="secondary" iconStart="Check" {...of(`yes:${v.id}`, () => onConfirm(v.id))}>تأیید عدد</Button>
              <Button size="sm" variant="ghost" {...of(`no:${v.id}`, () => onRemove(v.id))}>حذف</Button>
            </span>
          </li>
        ))}
      </ul>
      </LongPart>
    </WaitRowBody>
  );
};

/** a number on no truth: it is joined to one in a form of its own */
export const LooseNumberCard: React.FC<{ item: UpkeepItem; metric?: Metric; measurements: Measurement[]; onLink: () => void }> = ({ item, metric, measurements, onLink }) => (
  <WaitRowBody icon="Link2" title={item.title}>
    <Facts first="عدد بی‌مورد" rest={[metric && latestOf(metric.id, measurements) ? lastSaid(metric, measurements) : '']} />
    <p className="body-sm text-text-subtle">به موردی در مبنا وصل نیست.</p>
    <div><Button size="sm" variant="secondary" aria-label={`${UPKEEP_ACT_FA.unlinked}: ${item.title}`} onClick={onLink}>{UPKEEP_ACT_FA.unlinked}</Button></div>
  </WaitRowBody>
);

/** the numbers whose day came, in one row: the row opens in place onto each of them, and never stores them all at one press */
export const NumbersRow: React.FC<{ count: number; names: string[]; since?: string; open: boolean; /** she opened the rest to see them, so they are in sight already */ always?: boolean; onToggle: () => void; onPaste?: () => void; children: React.ReactNode }> = ({ count, names, since, open, always = false, onToggle, onPaste, children }) => {
  const id = useId();
  const shown = open || always;
  return (
    <WaitRowBody icon="TrendingUp" title={`${formatNumber(count)} عدد برای ثبت`} testId="waiting-numbers">
      {since && <span className="body-sm text-text-subtle">موعد قدیمی‌ترین {formatJalaliDate(since)} بود.</span>}
      {!shown && <span className="body-sm text-text-default"><Names names={names} /></span>}
      {!always && <div><Button size="sm" variant="secondary" iconEnd={open ? 'ChevronUp' : 'ChevronDown'} aria-expanded={open} aria-controls={open ? id : undefined} onClick={onToggle}>{open ? 'بستن عددها' : MX.recordAll}</Button></div>}
      {shown && <div id={id} className="flex flex-col gap-stack-md pt-stack-sm">
        {children}
        {onPaste && <div><Button size="sm" variant="ghost" className="-ms-inset-md" onClick={onPaste}>{MX.pasteCsv}</Button></div>}
      </div>}
    </WaitRowBody>
  );
};
