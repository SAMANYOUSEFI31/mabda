/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useId, useRef, useState } from 'react';
import type { TellHere } from '../../core/notStored';
import type { ContextObject, ExpectationVerdict } from '../../types';
import type { ExpectationRow } from '../../core/metrics';
import { asksVerdict, suggestVerdict } from '../../core/metrics';
import { afterSentence, expectationSentence, MX, VERDICT_FA } from '../../core/metricsText';
import { Facts } from '../shared/Facts';
import { useKeptOpen } from '../shared/LongPart';
import { Button, FormScope, Textarea, Checkbox, formatJalaliDate, formatNumber, Caution, cx } from '../../ui';
import { clearOnceSaved } from '../../core/saveFlow';

interface Props {
  decisions: ContextObject[];
  /** «نتیجه چه شد؟» → a Change (`outcome_noted`) */
  onOutcome: (id: string, text: string, verdict?: ExpectationVerdict, asObservation?: boolean, here?: TellHere) => Promise<boolean>;
  /** «هنوز زود است»: not judged yet; the decision is looked at again later (its review date moves). Not a verdict */
  onTooEarly?: (id: string, here?: TellHere) => Promise<void | boolean>;
  /** expectation of a metric, read against the numbers (a decision that carries one, in words or a number, gets the three-button verdict: asksVerdict) */
  expectations?: ExpectationRow[];
  /** the group's own heading; off where a dialog's title already says it */
  heading?: boolean;
}

/** one decision that asks «نتیجه چه شد؟», answered where it stands. `plain`: in a list that already sets its rows apart */
export const OutcomeCard: React.FC<Pick<Props, 'onOutcome' | 'onTooEarly' | 'expectations'> & { decision: ContextObject; plain?: boolean }> = ({ decision: o, onOutcome, onTooEarly, expectations = [], plain = false }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState('');
  // her answer, in her words, kept as an «مشاهده» tied to the decision: only when she ticks it (nothing enters «مبنا» unasked; §۸۳)
  const [keep, setKeep] = useState(false);
  // nothing optional or long opens by itself (§۱۸۱): the answer is a press, and her words are a small act beside it
  const [writing, setWriting] = useKeptOpen('note');
  const box = useRef<HTMLDivElement>(null);
  const asked = useRef(false);
  const noteId = useId();
  useEffect(() => { if (writing && asked.current) box.current?.querySelector('textarea')?.focus(); }, [writing]);
  const words = writing ? note.trim() : '';
  const write = (on: boolean) => { asked.current = on; setWriting(on); };
  const done = () => { setNote(''); write(false); };
  const run = async (key: string, fn: () => Promise<unknown>) => { setBusy(key); try { await fn(); } finally { setBusy(null); } };
  const ex = expectations.find((e) => e.decision.id === o.id);
  const suggested = ex ? suggestVerdict(ex.reading) : null;
  const judged = asksVerdict(o);
  const m = ex?.metric;
  const due = o.record?.reviewOn ?? o.record?.metricExpectation?.by;
  return (
    <FormScope>
    <div className={cx('flex flex-col gap-stack-xs', !plain && 'rounded-control border border-border-default p-inset-lg')}>
      <div className="flex flex-wrap items-center justify-between gap-inline-sm">
        <span className={cx(plain ? 'headline' : 'label', 'text-text-default')}>{o.title}</span>
        {!plain && due && <Caution>موعد {formatJalaliDate(due)}</Caution>}
      </div>
      {plain && <Facts first="نتیجهٔ تصمیم" rest={[due && `موعد ${formatJalaliDate(due)}`]} />}
      {o.record?.expectation && <p className="body-sm text-text-subtle">انتظار ما: {o.record.expectation}</p>}
      {ex && m && (
        <>
          <p className="body-sm text-text-default">{expectationSentence({ metric: m.name, direction: ex.expectation.direction, target: ex.expectation.targetValue !== undefined ? formatNumber(ex.expectation.targetValue, 2) : undefined, unit: m.unit, by: formatJalaliDate(ex.expectation.by) })}</p>
          <p className="body-sm text-text-subtle">{afterSentence({ decision: o.title, before: ex.reading.before ? formatNumber(ex.reading.before.value, 2) : undefined, after: ex.reading.after ? formatNumber(ex.reading.after.value, 2) : undefined, unit: m.unit })}</p>
        </>
      )}
      {writing && <div id={noteId} ref={box}><Textarea label={judged ? 'توضیح' : 'نتیجه'} rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></div>}
      {words && <Checkbox label="این نتیجه به‌عنوان مشاهده هم ثبت شود" checked={keep} onChange={(e) => setKeep(e.target.checked)} />}
      {judged ? (
        <div className="flex flex-wrap gap-inline-xs" role="group" aria-label={MX.verdictQuestion}>
          {(['met', 'partial', 'missed'] as const).map((v) => (
            <Button key={v} size="sm" variant="secondary" loading={busy === v} onClick={() => run(v, () => clearOnceSaved(() => onOutcome(o.id, words, v, !!words && keep), done))}>{VERDICT_FA[v]}</Button>
          ))}
          {/* three verdicts cover what can be concluded; what could not be concluded YET is not a fourth verdict but a later
              look, like «هنوز فرض است» (decisions §۴۹) */}
          {onTooEarly && <Button size="sm" variant="ghost" loading={busy === 'later'} onClick={() => run('later', () => onTooEarly(o.id))}>هنوز زود است</Button>}
          {/* beside the answers, never in front of them; on a phone the two quiet acts share the line under the three */}
          <Button size="sm" variant="ghost" aria-expanded={writing} aria-controls={writing ? noteId : undefined} aria-label={writing ? `بستن نوشته برای «${o.title}»` : `افزودن توضیح برای «${o.title}»`} onClick={() => write(!writing)}>{writing ? 'بستن نوشته' : 'افزودن توضیح'}</Button>
          {suggested && <p className="body-sm w-full text-text-subtle">حساب عددها: «{VERDICT_FA[suggested]}»؛ داوری با خودت.</p>}
        </div>
      ) : (
        <div className="flex flex-wrap gap-inline-xs">
          {writing
            ? <Button size="sm" variant="secondary" loading={busy === 'said'} disabled={!words} onClick={() => run('said', () => clearOnceSaved(() => onOutcome(o.id, words, undefined, keep), done))}>افزودن نتیجه</Button>
            : <Button size="sm" variant="secondary" iconStart="Pencil" onClick={() => write(true)}>نوشتن نتیجه</Button>}
          {onTooEarly && <Button size="sm" variant="ghost" loading={busy === 'later'} onClick={() => run('later', () => onTooEarly(o.id))}>هنوز زود است</Button>}
        </div>
      )}
    </div>
    </FormScope>
  );
};

/** What has come due: decisions that ask «نتیجه چه شد؟» (a thought whose day came is a row of ThinkingList). Derived from dates — nothing notifies anyone. */
export const DueItems: React.FC<Props> = ({ decisions, heading = true, ...acts }) => decisions.length === 0 ? null : (
  <section id="due-items" tabIndex={-1} className="flex flex-col gap-stack-sm" aria-label="سررسیدها">
    {heading && <h3 className="label text-text-default">تصمیم‌هایی که وقت نگاه به عقب‌شان رسیده</h3>}
    {decisions.map((o) => <OutcomeCard key={o.id} decision={o} {...acts} />)}
  </section>
);
