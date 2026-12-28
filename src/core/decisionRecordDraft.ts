/**
 * The record of a decision while its form is open (decisions §۱۴۳). Pure: the form shows and changes the draft; here is said what opens
 * in it, when it is complete enough to save, and what is stored. An empty field is never stored.
 */
import type { ContextObject, Metric, MetricDirection } from '../types';
import { parseNumber } from './metrics';

type DecisionRecord = NonNullable<ContextObject['record']>;

export interface RecordDraft {
  question: string;
  options: Array<{ title: string; rejectedReason: string }>;
  expectation: string;
  reviewOn: string;
  /** the number she expects to move; '' = none */
  metricId: string;
  direction: MetricDirection;
  target: string;
  by: string;
}

export function recordDraftOf(record?: DecisionRecord): RecordDraft {
  const m = record?.metricExpectation;
  return {
    question: record?.question ?? '',
    options: (record?.options ?? []).map((o) => ({ title: o.title, rejectedReason: o.rejectedReason ?? '' })),
    expectation: record?.expectation ?? '',
    reviewOn: record?.reviewOn ?? '',
    metricId: m?.metricId ?? '', direction: m?.direction ?? 'up', target: m?.targetValue !== undefined ? String(m.targetValue) : '', by: m?.by ?? '',
  };
}

const targetOf = (d: RecordDraft): number | null => (d.target.trim() ? parseNumber(d.target) : null);
/** nothing written, or a number that can be read */
export const targetOk = (d: RecordDraft): boolean => !d.target.trim() || targetOf(d) !== null;
/** an expected number needs its day, and a target that is a number */
export const recordDraftOk = (d: RecordDraft): boolean => !d.metricId || (!!d.by && targetOk(d));

/** picking a number brings its own direction, and its target where she has written none */
export function withMetric(d: RecordDraft, metricId: string, metrics: Metric[]): RecordDraft {
  const m = metrics.find((x) => x.id === metricId);
  return { ...d, metricId, ...(m ? { direction: m.direction, ...(!d.target && m.target !== undefined ? { target: String(m.target) } : {}) } : {}) };
}

/** what is stored; undefined = she wrote nothing in it */
export function recordOf(d: RecordDraft): DecisionRecord | undefined {
  const options = d.options.filter((o) => o.title.trim()).map((o) => ({ title: o.title.trim(), ...(o.rejectedReason.trim() ? { rejectedReason: o.rejectedReason.trim() } : {}) }));
  const target = targetOf(d);
  const record: DecisionRecord = {
    ...(d.question.trim() ? { question: d.question.trim() } : {}),
    ...(options.length ? { options } : {}),
    ...(d.expectation.trim() ? { expectation: d.expectation.trim() } : {}),
    ...(d.reviewOn ? { reviewOn: d.reviewOn } : {}),
    ...(d.metricId && d.by ? { metricExpectation: { metricId: d.metricId, direction: d.direction, ...(target !== null ? { targetValue: target } : {}), by: d.by } } : {}),
  };
  return Object.keys(record).length ? record : undefined;
}
