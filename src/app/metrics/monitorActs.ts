import type { Metric } from '../../types';
import type { MonitorDraft } from '../../components/metrics/Monitor';
import { dataApi, type AddAct } from '../../services/dataApi';
import { parseNumber } from '../../core/metrics';

/**
 * «پایش» of an item, as part of the save of the form it is written in: create it with its first number, change it, or bring a number
 * made earlier onto this item (its history comes with it). Returns what to tell her once it is stored, if anything.
 */
export function monitorActs(add: AddAct, wid: string, objectId: string, d: MonitorDraft, current?: Metric): string | undefined {
  const target = d.target.trim() ? parseNumber(d.target) ?? undefined : undefined;
  const fields = { unit: d.unit.trim(), direction: d.direction, cadence: d.cadence || undefined };
  if (current) {
    if (current.unit === fields.unit && current.direction === fields.direction && (current.cadence ?? undefined) === fields.cadence && current.target === target) return undefined;
    add('پایش', () => dataApi.updateMetric(wid, current.id, { ...fields, cadence: fields.cadence ?? null, target: target ?? null }));
    return undefined;
  }
  if (!d.on) return undefined;
  if (d.linkId) {
    add('پایش', () => dataApi.updateMetric(wid, d.linkId, { ...fields, cadence: fields.cadence ?? null, target: target ?? null, objectId }));
    return 'عددهای قبلی به این مورد وصل شد.';
  }
  const made = add('پایش', () => dataApi.createMetric(wid, { ...fields, ...(target !== undefined ? { target } : {}), objectId }));
  const first = d.first.trim() ? parseNumber(d.first) : null;
  if (first !== null) add('عدد اول پایش', () => dataApi.addMeasurement(wid, { metricId: made('metric'), value: first }));
  return 'پایش این مورد روشن شد.';
}
