/**
 * What a date or a loose number asks of her (decisions §۱۱۴): a truth whose «معتبر تا» has passed, a decision whose «نتیجه چه شد؟» has
 * come, a number whose cadence has come, a number suggested from outside and not confirmed, and a number that is on no truth. Each is a
 * question only she can answer, so each is a group of «منتظر تو» like the rest. THE one list: Home draws it, and every «منتظر تو (N)»
 * (a section's counter, the canvas) counts it. Pure.
 */

import { isActiveContext } from './contextStatus';
import type { ContextObject, Measurement, Metric } from '../types';
import { outcomeDay } from './assumptions';
import { CADENCE_DAYS, metricLabel, monitorsDue, proposedMeasurements, unlinkedMetrics } from './metrics';
import { addDays, tehranDay } from './tehranDate';
import { isExpired } from './validity';

export type UpkeepKind = 'expired' | 'outcomes' | 'numbers' | 'suggested' | 'unlinked';
/** `id`: the truth to open (the number itself for `unlinked`); `nodeId`: its section, none for a number on no truth */
export interface UpkeepItem {
  kind: UpkeepKind; id: string; title: string; nodeId?: string;
  /** the day of hers that came (YYYY-MM-DD): the validity's last day, the day to look back, the day a new number was due */
  day?: string;
  /** when it began to wait, for what has no day */
  since?: string;
  /** the number it is about */
  metricId?: string;
}

export function upkeepOf(input: { objects: ContextObject[]; dueDecisions: ContextObject[]; metrics: Metric[]; measurements: Measurement[]; now: Date }): UpkeepItem[] {
  const { objects, metrics, measurements, now } = input;
  const at = (kind: UpkeepKind, rest: (o: ContextObject) => Partial<UpkeepItem>) => (o: ContextObject): UpkeepItem => ({ kind, id: o.id, title: o.title, nodeId: o.nodeId, ...rest(o) });
  // whatever mark it carried: one stored «Needs Review» is «گذشته» too (displayState), and needsReview skips it
  const expired = objects.filter((o) => o.status === 'Confirmed' && !o.sample && isExpired(o, now));
  const live = metrics.filter((m) => !m.archived);
  const waitingNumbers = proposedMeasurements(measurements);
  const suggested = live.filter((m) => m.objectId).flatMap((m) => {
    const since = waitingNumbers.filter((x) => x.metricId === m.id).map((x) => x.createdAt).sort()[0];
    return since === undefined ? [] : objects.filter((o) => o.id === m.objectId && isActiveContext(o)).map(at('suggested', () => ({ since, metricId: m.id })));
  });
  return [
    ...expired.map(at('expired', (o) => ({ day: o.validUntil }))),
    ...input.dueDecisions.map(at('outcomes', (o) => ({ day: outcomeDay(o) }))),
    ...suggested,
    ...monitorsDue(metrics, measurements, objects, now).map(({ metric, object, last }): UpkeepItem => ({ kind: 'numbers', id: object.id, title: metricLabel(metric, objects), nodeId: object.nodeId, metricId: metric.id, day: last ? addDays(last.at, CADENCE_DAYS[metric.cadence!]) : tehranDay(metric.createdAt) })),
    ...unlinkedMetrics(metrics).map((m): UpkeepItem => ({ kind: 'unlinked', id: m.id, title: m.name, since: m.createdAt, metricId: m.id })),
  ];
}
