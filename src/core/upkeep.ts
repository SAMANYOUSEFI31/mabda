/**
 * What a date or a loose number asks of her (decisions §۱۱۴): a truth whose «معتبر تا» has passed, a decision whose «نتیجه چه شد؟» has
 * come, a number whose cadence has come, a number suggested from outside and not confirmed, and a number that is on no truth. Each is a
 * question only she can answer, so each is a group of «منتظر تو» like the rest. THE one list: Home draws it, and every «منتظر تو (N)»
 * (a section's counter, the canvas) counts it. Pure.
 */

import type { ContextObject, Measurement, Metric } from '../types';
import { metricLabel, monitorsDue, proposedMeasurements, unlinkedMetrics } from './metrics';
import { isExpired } from './validity';

export type UpkeepKind = 'expired' | 'outcomes' | 'numbers' | 'suggested' | 'unlinked';
/** `id`: the truth to open (the number itself for `unlinked`); `nodeId`: its section, none for a number on no truth */
export interface UpkeepItem { kind: UpkeepKind; id: string; title: string; nodeId?: string }

export function upkeepOf(input: { objects: ContextObject[]; dueDecisions: ContextObject[]; metrics: Metric[]; measurements: Measurement[]; now: Date }): UpkeepItem[] {
  const { objects, metrics, measurements, now } = input;
  const at = (kind: UpkeepKind) => (o: ContextObject): UpkeepItem => ({ kind, id: o.id, title: o.title, nodeId: o.nodeId });
  // whatever mark it carried: one stored «Needs Review» is «گذشته» too (displayState), and needsReview skips it
  const expired = objects.filter((o) => (o.status === 'Confirmed' || o.status === 'Needs Review') && !o.sample && isExpired(o, now));
  const live = metrics.filter((m) => !m.archived);
  const suggestedIds = new Set(proposedMeasurements(measurements).map((m) => m.metricId));
  const suggested = live.filter((m) => m.objectId && suggestedIds.has(m.id)).flatMap((m) => objects.filter((o) => o.id === m.objectId && o.status !== 'Archived' && o.status !== 'Superseded'));
  return [
    ...expired.map(at('expired')),
    ...input.dueDecisions.map(at('outcomes')),
    ...suggested.map(at('suggested')),
    ...monitorsDue(metrics, measurements, objects, now).map(({ metric, object }): UpkeepItem => ({ kind: 'numbers', id: object.id, title: metricLabel(metric, objects), nodeId: object.nodeId })),
    ...unlinkedMetrics(metrics).map((m): UpkeepItem => ({ kind: 'unlinked', id: m.id, title: m.name })),
  ];
}
