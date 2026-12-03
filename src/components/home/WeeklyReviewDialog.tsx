/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { STRUCTURE_REASON } from '../../core/decisionOrder';
import type { InheritNotice } from '../../core/inheritNotice';
import { InheritNoticeList } from './InheritNoticeList';
import { DueItems } from './DueItems';
import React, { useMemo, useState } from 'react';
import type { ContextObject, GeneratedDeliverable, Measurement, Metric } from '../../types';
import { MetricQuickEntry } from '../metrics/MetricQuickEntry';
import { weeklySummaryText } from '../../core/weeklyReview';
import { reviewReason } from '../../core/decisionGraph';
import { MX } from '../../core/metricsText';
import type { WeeklyReviewData, WorkstreamReadiness } from '../../core/weeklyReview';
import { ACTOR_FA, CHANGE_KIND_FA } from '../../core/changeLog';
import { Alert, Badge, Button, Dialog, formatJalaliDate, formatNumber } from '../../ui';

interface Props {
  open: boolean;
  onClose: () => void;
  data: WeeklyReviewData;
  inheritNotices?: InheritNotice[];
  onSeenInherit?: (key: string) => void;
  onOpenSection?: (nodeId: string) => void;
  readiness: WorkstreamReadiness[];
  objects: ContextObject[];
  deliverables: GeneratedDeliverable[];
  onAcceptReview: (id: string) => Promise<void>;
  /** Proposed → Confirmed (the same action as the inbox's «تأیید») */
  onConfirm: (id: string) => Promise<void>;
  onOpenObject: (o: ContextObject) => void;
  onDone: () => Promise<void>;
  /** what has come due (assumptions to look at again, decisions asking «نتیجه چه شد؟») */
  dueProps: React.ComponentProps<typeof DueItems>;
  /** the numbers of this week: shown as a step only when there is an active metric; recording stays optional */
  /** what else waits for her in «فکر» (proposals, things that disagree): step 3 says so, so «بازبینی تمام شد» is never said over them */
  elsewhere?: { proposals: number; contradictions: number; onOpen: () => void };
  metricsEntry?: { metrics: Metric[]; measurements: Measurement[]; objects?: Array<{ id: string; title: string }>; onSubmit: React.ComponentProps<typeof MetricQuickEntry>['onSubmit']; onCsv: React.ComponentProps<typeof MetricQuickEntry>['onCsv'] };
}

const BASE_STEPS = ['تغییرها', 'قدیمی‌ها', 'تصمیم‌های منتظر'] as const;

/** «بازبینی هفتگی» — five minutes, three sections one after another, every item with a one-click action. No timers, no pressure.
 *  One name: the button, the menu, Home's row and this title all say «بازبینی هفتگی» (the title said «این هفته»). It reads from the last
 *  review (or the space's start) to today, and says that day: «this week» was untrue whenever she came back after more than a week */
export const WeeklyReviewDialog: React.FC<Props> = (props) => (props.open ? <Review {...props} /> : null);

const Review: React.FC<Props> = ({ onClose, data, inheritNotices = [], onSeenInherit, onOpenSection, readiness, objects, deliverables, onAcceptReview, onConfirm, onOpenObject, onDone, dueProps, metricsEntry, elsewhere }) => {
  const span = data.fromStart ? `از ساخت این فضا (${formatJalaliDate(data.from)})` : `از آخرین بازبینی (${formatJalaliDate(data.from)})`;
  const hasMetrics = !!metricsEntry && metricsEntry.metrics.some((m) => !m.archived);
  const STEPS = hasMetrics ? [...BASE_STEPS, MX.thisWeek] : [...BASE_STEPS];
  const LAST = STEPS.length; // the summary
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [allIn, setAllIn] = useState<Set<string>>(new Set()); // change groups shown in full
  const [handled, setHandled] = useState<string[]>([]); // objects the user accepted / confirmed during this review
  // the due items she answered and the numbers she recorded in this review: changes too, so the summary counts them
  const [dueDone, setDueDone] = useState(0);
  const [numbers, setNumbers] = useState(0);
  // the numbers typed in the last step live here, not in that step: moving between steps keeps them, and closing with some
  // typed but not recorded asks first (the dialog's «dirty») — they are never dropped without a word
  const [typed, setTyped] = useState<Record<string, string>>({});
  const unsaved = Object.values(typed).filter((v) => v.trim()).length;
  /** a handler that says `false` when it did not happen (an error already shown) is not counted */
  const counting = <A extends unknown[]>(fn: ((...a: A) => Promise<unknown>) | undefined, add: (r: unknown, ...a: A) => void) => fn && (async (...a: A) => { const r = await fn(...a); if (r !== false) add(r, ...a); return r as never; });
  const due = { ...dueProps, assumption: { onWork: dueProps.assumption.onWork, onReview: counting(dueProps.assumption.onReview, () => setDueDone((n) => n + 1))! }, onOutcome: counting(dueProps.onOutcome, () => setDueDone((n) => n + 1))!, onTooEarly: counting(dueProps.onTooEarly, () => setDueDone((n) => n + 1)) };
  const title = (id: string) => objects.find((o) => o.id === id)?.title ?? id;
  const open = (id: string) => { const o = objects.find((x) => x.id === id); if (o) onOpenObject(o); };

  const run = async (key: string, ids: string[], fn: (id: string) => Promise<void>) => {
    setBusy(key);
    try { for (const id of ids) { await fn(id); setHandled((h) => [...h, id]); } } finally { setBusy(null); }
  };
  // proposals and things that disagree wait in «فکر», not in this review: step 3 says how many and takes her there, so «بازبینی
  // تمام شد» is never pressed over nine unanswered proposals without a word (they were absent from every step)
  // the proposals THIS step lists (a decision with what it rests on: «آمادهٔ تأیید» and the rest below) are not counted again in the
  // pointer to «فکر»: the same suggestion was in the alert and in the list under it
  const listedHere = new Set([...data.waiting.ready, ...data.waiting.blocked, ...data.waiting.concurrent].flatMap((u) => u.ids).filter((id) => objects.find((o) => o.id === id)?.status === 'Proposed'));
  const proposalsElsewhere = Math.max(0, (elsewhere?.proposals ?? 0) - listedHere.size);
  const others = elsewhere ? [proposalsElsewhere ? `${formatNumber(proposalsElsewhere)} پیشنهاد${listedHere.size ? ' دیگر' : ''}` : '', elsewhere.contradictions ? `${formatNumber(elsewhere.contradictions)} تناقض` : ''].filter(Boolean) : [];
  const elsewhereLine = elsewhere && others.length ? (
    <Alert intent="info" title={`${others.join(' و ')} هم در «فکر» منتظر توست`} action={<Button size="sm" variant="secondary" onClick={elsewhere.onOpen}>رفتن به فکر</Button>}>این‌ها را همان‌جا تأیید یا حل می‌کنی.</Alert>
  ) : null;
  const reviewsLeft = data.reviews.filter((r) => !handled.includes(r.object.id));
  const notDone = (ids: string[]) => ids.filter((id) => objects.find((o) => o.id === id)?.status !== 'Confirmed' && !handled.includes(id));
  const outputs = useMemo(() => new Set(deliverables.filter((d) => handled.some((id) => (d.usedContext ?? []).some((u) => u.id === id))).map((d) => d.id)).size, [handled, deliverables]);

  return (
    <Dialog
      open
      onClose={onClose}
      dirty={unsaved > 0}
      onDiscard={() => setTyped({})}
      size="xl"
      title={step < LAST ? `بازبینی هفتگی — بخش ${formatNumber(step + 1)} از ${formatNumber(LAST)}: ${STEPS[step]}` : 'بازبینی هفتگی — جمع‌بندی'}
      description="پنج دقیقه کافی است: چند قدم پشت‌سرهم و برای هر مورد یک کار."
      footer={
        step < LAST ? (
          <>
            <Button variant="ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>قبلی</Button>
            <Button variant="secondary" iconEnd="ArrowLeft" onClick={() => setStep(step + 1)}>{step === LAST - 1 ? 'جمع‌بندی' : 'دیدم؛ بعدی'}</Button>
          </>
        ) : (
          <><Button variant="ghost" onClick={() => setStep(0)}>از اول</Button><Button variant="primary" loading={busy === 'done'} onClick={async () => { setBusy('done'); try { await onDone(); onClose(); } finally { setBusy(null); } }}>بازبینی تمام شد</Button></>
        )
      }
    >
      <ol className="mb-stack-md flex flex-wrap gap-inline-xs" aria-label="گام‌های بازبینی">
        {STEPS.map((s, i) => <li key={s}><Badge icon={false} aria-current={i === step ? 'step' : undefined} className={i === step ? 'text-text-default' : undefined}>{formatNumber(i + 1)}. {s}</Badge></li>)}
      </ol>

      {step === 0 && (
        data.digest.total === 0 ? <p className="body text-text-subtle">{span} چیزی عوض نشده است.</p> : (
          <div className="flex flex-col gap-stack-md">
            <p className="body text-text-default">{formatNumber(data.digest.total)} تغییر {span}{data.digest.assetsToReview ? `؛ ${formatNumber(data.digest.assetsToReview)} خروجی به‌روز نیست` : ''}.</p>
            {data.digest.groups.map((g) => (
              <section key={g.key} aria-label={`تغییرهای ${ACTOR_FA[g.actor]}`} className="flex flex-col gap-stack-xs">
                <h3 className="headline text-text-default">{ACTOR_FA[g.actor]}{g.label ? ` (${g.label})` : ''} ({formatNumber(g.entries.length)})</h3>
                <ul className="flex flex-col gap-stack-xs">
                  {(allIn.has(g.key) ? g.entries : g.entries.slice(0, 6)).map((e) => (
                    <li key={e.change.id} className="body-sm flex flex-wrap items-center justify-between gap-inline-sm text-text-default">
                      <span>{CHANGE_KIND_FA[e.change.kind]}: «{e.title}»{e.change.reason ? ` — ${e.change.reason}` : ''}</span>
                      <span className="flex items-center gap-inline-xs text-text-subtle">{formatJalaliDate(e.change.at)}<Button size="sm" variant="ghost" onClick={() => open(e.change.objectId)}>باز کردن</Button></span>
                    </li>
                  ))}
                </ul>
                {/* the rest opens HERE: «چه چیزی عوض شد» holds only the last seven days, and this review reads from the last one (or the
                    space's start), so pointing there lost every change in between */}
                {g.entries.length > 6 && <div><Button size="sm" variant="ghost" iconStart={allIn.has(g.key) ? 'ChevronUp' : 'ChevronDown'} aria-expanded={allIn.has(g.key)} onClick={() => setAllIn((s) => { const n = new Set(s); if (n.has(g.key)) n.delete(g.key); else n.add(g.key); return n; })}>{allIn.has(g.key) ? 'فقط چند مورد' : `همهٔ ${formatNumber(g.entries.length)} تغییر`}</Button></div>}
              </section>
            ))}
            {onSeenInherit && onOpenSection && <InheritNoticeList notices={inheritNotices} onSeen={onSeenInherit} onOpenSection={onOpenSection} onOpenObject={(id) => open(id)} />}
          </div>
        )
      )}

      {step === 1 && (
        reviewsLeft.length === 0 ? <p className="body text-text-subtle">هیچ حقیقتی قدیمی نیست.</p> : (
          <div className="flex flex-col gap-stack-md">
            <div><Button size="sm" variant="secondary" loading={busy === 'all-reviews'} onClick={() => run('all-reviews', reviewsLeft.map((r) => r.object.id), onAcceptReview)}>پذیرفتن همه ({formatNumber(reviewsLeft.length)})</Button></div>
            <ul className="flex flex-col gap-stack-sm">
              {reviewsLeft.map((r) => (
                <li key={r.object.id} className="flex flex-col gap-stack-xs rounded-control-sm border border-border-default bg-surface-sunken p-inset-md sm:flex-row sm:items-center sm:justify-between">
                  <span className="flex flex-col gap-stack-xs"><span className="body text-text-default">«{r.object.title}»</span><span className="body-sm text-text-subtle">{reviewReason(r.need, title)}</span></span>
                  <span className="flex gap-inline-xs">
                    <Button size="sm" variant="ghost" onClick={() => open(r.object.id)}>باز کردن</Button>
                    <Button size="sm" variant="secondary" loading={busy === r.object.id} onClick={() => run(r.object.id, [r.object.id], onAcceptReview)}>بدون تغییر بپذیر</Button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )
      )}

      {step === 2 && (
        data.waiting.ready.length + data.waiting.blocked.length + data.waiting.concurrent.length === 0 && dueProps.assumptions.length + dueProps.decisions.length === 0 ? (
          elsewhereLine ?? <p className="body text-text-subtle">تصمیم منتظری نیست.</p>
        ) : (
          <div className="flex flex-col gap-stack-lg">
            {elsewhereLine}
            <DueItems {...due} />
            {data.waiting.ready.length > 0 && (
              <section className="flex flex-col gap-stack-xs" aria-label="آمادهٔ تأیید">
                <h3 className="headline text-text-default">آمادهٔ تأیید</h3>
                <ul className="flex flex-col gap-stack-xs">
                  {data.waiting.ready.map((u) => (
                    <li key={u.ids[0]} className="flex flex-wrap items-center justify-between gap-inline-sm">
                      <span className="flex flex-col gap-stack-xs"><span className="body text-text-default">«{title(u.ids[0])}»</span>{data.structure[u.ids[0]] ? <span className="body-sm text-text-subtle">{STRUCTURE_REASON}</span> : null}</span>
                      <span className="flex gap-inline-xs">
                        <Button size="sm" variant="ghost" onClick={() => open(u.ids[0])}>باز کردن</Button>
                        <Button size="sm" variant="secondary" disabled={!notDone(u.ids).length} loading={busy === u.ids[0]} onClick={() => run(u.ids[0], notDone(u.ids), onConfirm)}>تأیید</Button>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {data.waiting.concurrent.length > 0 && (
              <section className="flex flex-col gap-stack-xs" aria-label="تصمیم همزمان">
                <h3 className="headline text-text-default">تصمیم همزمان</h3>
                <p className="body-sm text-text-subtle">به هم بسته‌اند؛ با هم نگاهشان کن و با هم تأییدشان کن.</p>
                <ul className="flex flex-col gap-stack-sm">
                  {data.waiting.concurrent.map((u) => (
                    <li key={u.ids.join('+')} className="flex flex-col gap-stack-xs rounded-control-sm border border-border-default bg-surface-sunken p-inset-md">
                      <span className="body text-text-default">{u.ids.map((id) => `«${title(id)}»`).join('، ')}</span>
                      <span><Button size="sm" variant="secondary" disabled={!notDone(u.ids).length} loading={busy === u.ids.join('+')} onClick={() => run(u.ids.join('+'), notDone(u.ids), onConfirm)}>تأیید همه</Button></span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {data.waiting.blocked.length > 0 && (
              <section className="flex flex-col gap-stack-xs" aria-label="بلاک‌شده">
                <h3 className="headline text-text-default">بلاک‌شده</h3>
                <ul className="flex flex-col gap-stack-xs">
                  {data.waiting.blocked.map((u) => <li key={u.ids[0]} className="body text-text-default">«{title(u.ids[0])}» منتظر تأیید {u.blockedBy.map((b) => `«${title(b)}»`).join('، ')} است.</li>)}
                </ul>
              </section>
            )}
          </div>
        )
      )}

      {hasMetrics && step === 3 && metricsEntry && (
        <MetricQuickEntry metrics={metricsEntry.metrics} measurements={metricsEntry.measurements} objects={metricsEntry.objects} onSubmit={counting(metricsEntry.onSubmit, (_r, entries) => setNumbers((n) => n + entries.length))!} onCsv={counting(metricsEntry.onCsv, (r) => setNumbers((n) => n + ((r as { added?: number } | undefined)?.added ?? 0)))!} values={typed} onValuesChange={setTyped} />
      )}

      {step === LAST && (
        <div className="flex flex-col gap-stack-lg">
          {unsaved > 0 && (
            <Alert intent="warning" title={`${formatNumber(unsaved)} عددی که نوشتی هنوز ثبت نشده`} action={<Button size="sm" variant="secondary" onClick={() => setStep(LAST - 1)}>برگشت به عددها</Button>}>
              تا «ثبت عددها» را نزنی در تاریخچه نمی‌آیند.
            </Alert>
          )}
          <p className="body text-text-default">
            {weeklySummaryText({ accepted: handled.length, due: dueDone, numbers, outputs })}
          </p>
          {/* «این خروجی به چه حقیقت‌هایی نیاز دارد و کدام کم است» — the one part of the output workshop that helps the loop (product-scope.md) */}
          {readiness.length > 0 && <section aria-label="آنچه خروجی‌هایت لازم دارند" className="flex flex-col gap-stack-sm">
            <h3 className="headline text-text-default">آنچه خروجی‌هایت لازم دارند</h3>
            <ul className="flex flex-col gap-stack-sm">
              {readiness.map((r) => (
                <li key={r.specId} className="flex flex-col gap-stack-xs">
                  <span className="label text-text-default">{r.title}</span>
                  <span className="body-sm text-text-subtle">{r.missing ? `${formatNumber(r.missing)} حقیقت لازم هنوز کم است.` : 'هر حقیقتی که لازم دارد، هست.'}</span>
                </li>
              ))}
            </ul>
          </section>}
        </div>
      )}
    </Dialog>
  );
};
