/**
 * The fields of a decision's record in its form: the question, the options and why each fell, what she expects and when to look again.
 * It only shows and changes the draft; when it is complete and what is stored are said in core/decisionRecordDraft.ts.
 */
import React from 'react';
import type { ContextObject, Metric, MetricDirection } from '../../types';
import { MX } from '../../core/metricsText';
import { metricLabel } from '../../core/metrics';
import { targetOk, withMetric, type RecordDraft } from '../../core/decisionRecordDraft';
import { Button, DateField, Select, TextField, formatNumber } from '../../ui';

export function DecisionRecordFields({ value, onChange, metrics, objects }: {
  value: RecordDraft; onChange: React.Dispatch<React.SetStateAction<RecordDraft>>; metrics: Metric[]; objects: ContextObject[];
}) {
  const set = (patch: Partial<RecordDraft>) => onChange((d) => ({ ...d, ...patch }));
  const setOptions = (next: (l: RecordDraft['options']) => RecordDraft['options']) => onChange((d) => ({ ...d, options: next(d.options) }));
  const pickMetric = (id: string) => onChange((d) => withMetric(d, id, metrics));
  return (
    <div className="flex flex-col gap-stack-sm rounded-control border border-border-default p-inset-lg" id="context-record" role="group" aria-label="رکورد تصمیم">
      <TextField label="سؤال" value={value.question} onChange={(e) => set({ question: e.target.value })} />
      <div className="flex flex-col gap-stack-xs">
        <span className="label text-text-default">گزینه‌های بررسی‌شده و دلیل ردشدن هرکدام</span>
        {value.options.map((o, i) => (
          <div key={i} className="grid grid-cols-1 gap-inline-sm sm:grid-cols-3">
            <TextField label={`گزینهٔ ${formatNumber(i + 1)}`} value={o.title} onChange={(e) => setOptions((l) => l.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
            <TextField label="چرا رد شد؟ (خالی = رد نشده)" value={o.rejectedReason} onChange={(e) => setOptions((l) => l.map((x, j) => (j === i ? { ...x, rejectedReason: e.target.value } : x)))} />
            <div className="self-end"><Button type="button" size="sm" variant="ghost" onClick={() => setOptions((l) => l.filter((_, j) => j !== i))}>برداشتن</Button></div>
          </div>
        ))}
        <div><Button type="button" size="sm" variant="secondary" iconStart="Plus" onClick={() => setOptions((l) => [...l, { title: '', rejectedReason: '' }])}>افزودن گزینه</Button></div>
      </div>
      <TextField label="چه انتظاری داری؟" value={value.expectation} onChange={(e) => set({ expectation: e.target.value })} />
      <DateField label="تاریخ بازبینی" value={value.reviewOn} onValueChange={(v) => set({ reviewOn: v })} hint="آن روز در «منتظر تو» می‌آید تا ببینی نتیجه چه شد." />
      {metrics.length === 0 && <p className="body-sm text-text-subtle">{MX.expectationEmpty}</p>}
      {metrics.length > 0 && (
        <div className="flex flex-col gap-stack-sm" role="group" aria-label={MX.expectationField}>
          <span className="label text-text-default">{MX.expectationField}</span>
          <Select label={MX.expectationMetric} value={value.metricId} onChange={(e) => pickMetric(e.target.value)} options={[{ value: '', label: MX.expectationNone }, ...metrics.filter((m) => !m.archived || m.id === value.metricId).map((m) => ({ value: m.id, label: metricLabel(m, objects) }))]} />
          {value.metricId && (
            <div className="grid grid-cols-1 gap-inline-sm sm:grid-cols-3">
              <Select label="جهت" value={value.direction} onChange={(e) => set({ direction: e.target.value as MetricDirection })} options={[{ value: 'up', label: 'بالا برود' }, { value: 'down', label: 'پایین بیاید' }]} />
              <TextField label={MX.expectationTarget} inputMode="decimal" value={value.target} onChange={(e) => set({ target: e.target.value })} error={!targetOk(value) ? 'عدد معتبر بنویس.' : undefined} />
              <DateField label={MX.expectationBy} value={value.by} onValueChange={(v) => set({ by: v })} error={!value.by ? 'تاریخ لازم است.' : undefined} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
