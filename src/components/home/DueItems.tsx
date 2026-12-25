/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import type { ContextObject, ExpectationVerdict, Thought } from '../../types';
import { AssumptionActions } from '../thinking/AssumptionActions';
import type { AssumptionHandlers } from '../thinking/AssumptionActions';
import type { ExpectationRow } from '../../core/metrics';
import { asksVerdict, suggestVerdict } from '../../core/metrics';
import { afterSentence, expectationSentence, MX, VERDICT_FA } from '../../core/metricsText';
import { TextBody, WorkingAssumptionBadge, Badge, Button, Textarea, Checkbox, formatJalaliDate, formatNumber, Caution, sampleMark } from '../../ui';

interface Props {
  /** working assumptions of «فکر» whose review date has come (decisions §۵۸) */
  assumptions: Thought[];
  decisions: ContextObject[];
  titleOfNode: (nodeId: string) => string;
  /** the review of an assumption, three ways: «درست بود» (a fact in «حقیقت»), «غلط بود» (closed), «هنوز زود است» (a new date) */
  assumption: AssumptionHandlers;
  /** «نتیجه چه شد؟» → a Change (`outcome_noted`) */
  onOutcome: (id: string, text: string, verdict?: ExpectationVerdict, asObservation?: boolean) => Promise<void | boolean>;
  /** «هنوز زود است»: not judged yet; the decision is looked at again later (its review date moves). Not a verdict */
  onTooEarly?: (id: string) => Promise<void | boolean>;
  /** expectation of a metric, read against the numbers (a decision that carries one, in words or a number, gets the three-button verdict: asksVerdict) */
  expectations?: ExpectationRow[];
  /** the group's own heading; off where a dialog's title already says it */
  heading?: boolean;
}

/** What has come due: assumptions to look at again, and decisions that ask «نتیجه چه شد؟». Derived from dates — nothing notifies anyone. */
export const DueItems: React.FC<Props> = ({ assumptions, decisions, titleOfNode, assumption, onOutcome, onTooEarly, expectations = [], heading = true }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [text, setText] = useState<Record<string, string>>({});
  // her answer, in her words, kept as an «مشاهده» tied to the decision: only when she ticks it (nothing enters «مبنا» unasked; §۸۳)
  const [keep, setKeep] = useState<Record<string, boolean>>({});
  const run = async (key: string, fn: () => Promise<unknown>) => { setBusy(key); try { await fn(); } finally { setBusy(null); } };
  if (assumptions.length === 0 && decisions.length === 0) return null;
  return (
    <section id="due-items" tabIndex={-1} className="flex flex-col gap-stack-md" aria-label="سررسیدها">
      {assumptions.length > 0 && (
        <div className="flex flex-col gap-stack-sm">
          <h3 className="label text-text-default">فرض‌هایی که وقت بازبینی‌شان رسیده</h3>
          {assumptions.map((t) => (
            <div key={t.id} className="flex flex-col gap-stack-xs rounded-control border border-border-default p-inset-lg">
              {/* the sentence takes the line on a phone, its marks under it (side by side they squeezed it to two words a line) */}
              <div className="flex flex-col gap-stack-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-inline-sm">
                <div className="min-w-space-0 flex-1"><TextBody text={t.text} /></div>
                <span className="flex flex-wrap items-center gap-inline-xs"><WorkingAssumptionBadge thought={t} /><Caution>موعد {formatJalaliDate(t.reviewBy!)}</Caution></span>
              </div>
              <p className="body-sm text-text-subtle">فرض در «فکر»، {titleOfNode(t.nodeId)}</p>
              <div className="flex flex-wrap gap-inline-xs"><AssumptionActions thought={t} handlers={assumption} inline /></div>
            </div>
          ))}
        </div>
      )}
      {decisions.length > 0 && (
        <div className="flex flex-col gap-stack-sm">
          {heading && <h3 className="label text-text-default">تصمیم‌هایی که وقت نگاه به عقب‌شان رسیده</h3>}
          {decisions.map((o) => {
            const ex = expectations.find((e) => e.decision.id === o.id);
            const suggested = ex ? suggestVerdict(ex.reading) : null;
            const judged = asksVerdict(o);
            const m = ex?.metric;
            const due = o.record?.reviewOn ?? o.record?.metricExpectation?.by;
            const note = text[o.id] ?? '';
            return (
              <div key={o.id} className="flex flex-col gap-stack-xs rounded-control border border-border-default p-inset-lg">
                <div className="flex flex-wrap items-center justify-between gap-inline-sm">
                  <span className="label text-text-default">{o.title}</span>
                  {due && <Caution>موعد {formatJalaliDate(due)}</Caution>}
                </div>
                {o.record?.expectation && <p className="body-sm text-text-subtle">انتظار ما: {o.record.expectation}</p>}
                {ex && m && (
                  <>
                    <p className="body-sm text-text-default">{expectationSentence({ metric: m.name, direction: ex.expectation.direction, target: ex.expectation.targetValue !== undefined ? formatNumber(ex.expectation.targetValue, 2) : undefined, unit: m.unit, by: formatJalaliDate(ex.expectation.by) })}</p>
                    <p className="body-sm text-text-subtle">{afterSentence({ decision: o.title, before: ex.reading.before ? formatNumber(ex.reading.before.value, 2) : undefined, after: ex.reading.after ? formatNumber(ex.reading.after.value, 2) : undefined, unit: m.unit })}</p>
                  </>
                )}
                <Textarea label={judged ? `${MX.verdictQuestion} (یادداشت اختیاری)` : MX.verdictQuestion} rows={2} value={note} onChange={(e) => setText((tt) => ({ ...tt, [o.id]: e.target.value }))} />
                {note.trim() && <Checkbox label="این نتیجه به‌عنوان مشاهده هم ثبت شود" checked={keep[o.id] === true} onChange={(e) => setKeep((k) => ({ ...k, [o.id]: e.target.checked }))} />}
                {judged ? (
                  <div className="flex flex-wrap gap-inline-xs" role="group" aria-label={MX.verdictQuestion}>
                    {(['met', 'partial', 'missed'] as const).map((v) => (
                      <Button key={v} size="sm" variant="secondary" loading={busy === `o${o.id}${v}`} onClick={() => run(`o${o.id}${v}`, async () => { await onOutcome(o.id, note.trim(), v, !!note.trim() && keep[o.id] === true); setText((tt) => ({ ...tt, [o.id]: '' })); })}>{VERDICT_FA[v]}</Button>
                    ))}
                    {/* three verdicts cover what can be concluded; what could not be concluded YET is not a fourth verdict but a later
                        look, like «هنوز فرض است» (decisions §۴۹) */}
                    {onTooEarly && <Button size="sm" variant="ghost" loading={busy === `t${o.id}`} onClick={() => run(`t${o.id}`, () => onTooEarly(o.id))}>هنوز زود است</Button>}
                    {suggested && <p className="body-sm w-full text-text-subtle">حساب عددها: «{VERDICT_FA[suggested]}»؛ داوری با خودت.</p>}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-inline-xs">
                    <Button size="sm" variant="secondary" loading={busy === `o${o.id}`} disabled={!note.trim()} onClick={() => run(`o${o.id}`, async () => { await onOutcome(o.id, note.trim(), undefined, keep[o.id] === true); setText((tt) => ({ ...tt, [o.id]: '' })); })}>افزودن نتیجه</Button>
                    {onTooEarly && <Button size="sm" variant="ghost" loading={busy === `t${o.id}`} onClick={() => run(`t${o.id}`, () => onTooEarly(o.id))}>هنوز زود است</Button>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
