/**
 * Metrics and «انتظار در برابر نتیجه» — recorded numbers next to the decisions made, WITHOUT any claim about cause.
 *
 *  • a Metric and a Measurement are not Context objects and never become facts; only the user's confirmed numbers are
 *    drawn, counted or packed (a value an AI suggested is `Proposed` until the user confirms it)
 *  • the comparison is arithmetic: the last number before / at the decision, the last number now, the target. The words
 *    are «پس از» and «انتظار در برابر نتیجه» — never «اثر» or «علت» (src/core/metricsText.ts, enforced by a test)
 *  • the verdict (met / partial / missed) is the user's; `suggestVerdict` only pre-selects the arithmetic reading
 * Pure.
 */

import { nowDate } from './clock';
import { tehranDay } from './tehranDate';
import { jaccard, normalizeFa, quantitySpans, titleTokens } from './contextEngine';
import { formatNumber, toLatinDigits } from '../ui/format';
import type { ContextChange, ContextObject, Measurement, Metric, MetricCadence, MetricDirection, MetricExpectation, ExpectationVerdict, UsedContextRef } from '../types';

// a day stays a day; a moment becomes its Tehran day (tehranDate.ts), never the UTC one
const day = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : tehranDay(iso));
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isIsoDate = (s: unknown): s is string => {
  if (typeof s !== 'string' || !DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; // 2026-02-30 is not a date
};

const DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
/** Persian / Arabic digits and separators → ASCII (so a number pasted from a Persian spreadsheet parses) */
export function normalizeNumeric(s: string): string {
  return s.replace(/[۰-۹]/g, (d) => String(DIGITS.indexOf(d))).replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)))
    .replace(/[٫]/g, '.').replace(/[٬،]/g, ',').replace(/٪/g, '%');
}

/** a number from user text: «۱٬۲۰۰», «12.5», «35%» (the % sign is dropped; the unit lives on the Metric) */
export function parseNumber(raw: string): number | null {
  const t = normalizeNumeric(raw).trim().replace(/%$/, '').replace(/,/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

// ── series ────────────────────────────────────────────────────────────────

/** the confirmed numbers of one metric, oldest first (the only ones that are ever drawn, counted or packed) */
export function seriesOf(metricId: string, measurements: Measurement[]): Measurement[] {
  return measurements.filter((m) => m.metricId === metricId && m.status === 'Confirmed').sort((a, b) => a.at.localeCompare(b.at) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}
export const latestOf = (metricId: string, measurements: Measurement[]): Measurement | undefined => seriesOf(metricId, measurements).at(-1);
export const proposedMeasurements = (measurements: Measurement[]): Measurement[] => measurements.filter((m) => m.status === 'Proposed');

// ── «پایش»: a number is an option on a truth (docs/current/product/product-scope.md) ─────────

/** the live monitor of one truth (a truth carries at most one) */
export const monitorOf = (objectId: string, metrics: Metric[]): Metric | undefined => metrics.find((m) => !m.archived && m.objectId === objectId);
/** live numbers made before monitoring moved onto truths, not linked to one yet: the person links them («وصل کردن»), Mabda never does */
export const unlinkedMetrics = (metrics: Metric[]): Metric[] => metrics.filter((m) => !m.archived && !m.objectId);
/** what the person calls the number: the truth's title when it is on one, else its own name */
export const metricLabel = (m: Metric, objects: Pick<ContextObject, 'id' | 'title'>[]): string => (m.objectId ? objects.find((o) => o.id === m.objectId)?.title : undefined) ?? m.name;
/** the numbers a pack or request carries: numbers not linked to a truth yet, and a monitor only with its truth (the number is part of
 *  the truth: a request about health does not carry the sales number) */
export const packedMetrics = (metrics: Metric[], objects: Pick<ContextObject, 'id'>[]): Metric[] => {
  const ids = new Set(objects.map((o) => o.id));
  return metrics.filter((m) => !m.archived && (!m.objectId || ids.has(m.objectId)));
};
/**
 * The lineage of the numbers in a pack: each monitor carried in its text puts its last confirmed number on its truth's ref
 * (added when the truth itself was not among the refs). Later, only a newer number with another value makes the output stale.
 */
export function withNumberRefs(refs: UsedContextRef[], metrics: Metric[], measurements: Measurement[], objects: Pick<ContextObject, 'id' | 'version'>[]): UsedContextRef[] {
  const out = refs.map((r) => ({ ...r }));
  for (const m of packedMetrics(metrics, objects)) {
    if (!m.objectId) continue;
    const last = latestOf(m.id, measurements);
    if (!last) continue;
    const number = { metricId: m.id, measurementId: last.id, value: last.value, at: last.at };
    const ref = out.find((r) => r.id === m.objectId);
    if (ref) ref.number = number;
    else { const o = objects.find((x) => x.id === m.objectId); if (o) out.push({ id: o.id, version: o.version, number }); }
  }
  return out;
}
export interface TextMismatch {
  /** the amount as written in the truth's text */
  written: string;
  /** the same text with that amount replaced by the last recorded number: offered as a draft, never written by itself */
  replaced: string;
}
/** does the amount written at `f` equal `value` (in the monitor's unit, or its class)? */
const amountAt = (content: string, f: { index: number; length: number }, unit: string, value: number): boolean => {
  const span = toLatinDigits(content.slice(f.index, f.index + f.length));
  // a read amount is compared as an amount: «۱۲ هزار تومان» is not the «۱۲» of a monitor in «میلیون تومان»
  const want = quantitySpans(`${value} ${unit}`)[0];
  const got = quantitySpans(span)[0];
  if (want && got) return got.cls === want.cls && near(got.value, want.value);
  const m = span.match(/\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?/);
  return !!m && near(Number(m[0].replace(/,/g, '')), value);
};
const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
/**
 * The text of a monitored truth still says a number this monitor recorded EARLIER, and the last one is another (§۴۲, narrowed in §۱۱۲):
 * «متن هنوز عدد قبلی «…» را می‌گوید». The unit alone does not say an amount is the monitored one: «ماهی ۲ میلیون می‌دهم» in the text of a
 * debt of 50, «باید به ۲۰۰ مشترک برسیم»، «اگر زیر ۲٪ رفت» were called the old number, and «به‌روز کردن متن» would have overwritten them.
 * Deterministic: exactly one amount equal to an earlier record, and none equal to the last.
 */
export function textNumberMismatch(content: string, metric: Pick<Metric, 'unit'>, last: Pick<Measurement, 'value'> | undefined, earlier: ReadonlyArray<Pick<Measurement, 'value'>> = []): TextMismatch | null {
  if (!last || !content.trim()) return null;
  const latin = toLatinDigits(content);
  const found: Array<{ index: number; length: number; agrees: boolean }> = [];
  const unit = metric.unit.trim();
  if (unit) {
    // the unit as she wrote it on the monitor («سفارش», «کیلومتر», «میلیون تومان»), after a number
    const after = `[\\s\u200c]*${unit.split(/\s+/).map(esc).join('[\\s\u200c]*')}`;
    const re = new RegExp(`(?<![\\d/.,])(\\d{1,3}(?:,\\d{3})+|\\d+(?:\\.\\d+)?)${after}`, 'g');
    for (const m of latin.matchAll(re)) {
      // a number that can be read two ways is not read at all: «۷۲/۵» (72.5 or a fraction), «۱۰.۰۰۰» (10 or ten thousand)
      if (/^\d{1,3}\.\d{3}$/.test(m[1])) return null;
      found.push({ index: m.index!, length: m[0].length, agrees: near(Number(m[1].replace(/,/g, '')), last.value) });
    }
    if (new RegExp(`\\d/\\d+(?:\\.\\d+)?${after}`).test(latin)) return null;
  }
  // the same class (money, percent…) counts too; a duration only in its own unit: «هر ۲ روز» is not a claim about «ساعت خواب»
  const want = quantitySpans(`${last.value} ${unit}`)[0];
  if (want && want.cls !== 'duration') {
    for (const q of quantitySpans(content)) {
      if (q.cls !== want.cls || found.some((f) => f.index === q.index)) continue;
      found.push({ index: q.index, length: q.length, agrees: near(q.value, want.value) });
    }
  }
  if (found.length === 0 || found.some((f) => f.agrees)) return null;
  const old = found.filter((f) => earlier.some((e) => amountAt(content, f, unit, e.value)));
  if (old.length !== 1) return null;
  const first = old[0];
  const written = content.slice(first.index, first.index + first.length);
  return { written, replaced: `${content.slice(0, first.index)}${formatNumber(last.value, 2)}${unit ? ` ${unit}` : ''}${content.slice(first.index + first.length)}` };
}
/** «وصل کردن»: the truths a number can go on (live Facts, not assumptions, without a monitor), the ones whose title is like the
 *  number's name first and marked `like` (audit, PR #91: a new truth only would duplicate one she already has) */
export const linkCandidates = (metric: Pick<Metric, 'name'>, metrics: Metric[], objects: ContextObject[]): Array<{ object: ContextObject; like: boolean }> => {
  const name = titleTokens(metric.name);
  return objects
    .filter((o) => o.type === 'Fact' && !o.assumption && (o.status === 'Confirmed' || o.status === 'Proposed') && !monitorOf(o.id, metrics))
    .map((o) => ({ object: o, score: jaccard(name, titleTokens(o.title)) }))
    .sort((a, b) => b.score - a.score || a.object.title.localeCompare(b.object.title))
    .map(({ object, score }) => ({ object, like: score >= 0.34 }));
};
/** the truth «وصل کردن» may choose by itself: only one whose title is the number's name in the same words, and only when it is the
 *  ONLY such truth. Shared words («وزن» → «وزن هدف») only order the list; a choice made for her would be acted on (gate 3) */
export const linkDefault = (metric: Pick<Metric, 'name'>, candidates: Array<{ object: ContextObject }>): string => {
  const name = normalizeFa(metric.name);
  const same = candidates.filter((c) => normalizeFa(c.object.title) === name);
  return same.length === 1 ? same[0].object.id : '';
};
export const CADENCE_DAYS: Record<MetricCadence, number> = { week: 7, month: 30 };

export interface MonitorDue { metric: Metric; object: ContextObject; last?: Measurement }
/**
 * The calm upkeep of a monitored truth: its cadence has passed since the last confirmed number (or there is none yet).
 * Only live truths (not archived, not replaced); a monitor without a cadence never reminds. Oldest first.
 */
export function monitorsDue(metrics: Metric[], measurements: Measurement[], objects: ContextObject[], now: Date | string | number): MonitorDue[] {
  const t = new Date(now).getTime();
  const out: MonitorDue[] = [];
  for (const m of metrics) {
    if (m.archived || !m.objectId || !m.cadence) continue;
    const object = objects.find((o) => o.id === m.objectId);
    if (!object || object.status === 'Archived' || object.status === 'Superseded') continue;
    const last = latestOf(m.id, measurements);
    const cutoff = day(new Date(t - CADENCE_DAYS[m.cadence] * 86_400_000).toISOString());
    if (!last || last.at <= cutoff) out.push({ metric: m, object, ...(last ? { last } : {}) });
  }
  return out.sort((a, b) => (a.last?.at ?? '').localeCompare(b.last?.at ?? '') || a.metric.id.localeCompare(b.metric.id));
}

/** active metrics that have no confirmed number in the last `days` days — a quiet marker, never a reminder */
export function metricsWithoutRecentNumber(metrics: Metric[], measurements: Measurement[], now: Date | string | number, days = 7): Metric[] {
  const cutoff = day(new Date(new Date(now).getTime() - days * 86_400_000).toISOString());
  return metrics.filter((m) => !m.archived).filter((m) => (latestOf(m.id, measurements)?.at ?? '') < cutoff);
}

// ── decisions on the time line ─────────────────────────────────────────────

export interface DecisionMoment { id: string; title: string; /** YYYY-MM-DD */ at: string }
/**
 * When a decision was made = from the Change table: the first time it became Confirmed (created Confirmed,
 * proposal accepted, or a status change to Confirmed). A decision that never was Confirmed has no moment.
 */
export function decisionMoments(objects: ContextObject[], changes: Pick<ContextChange, 'objectId' | 'kind' | 'at' | 'after'>[]): DecisionMoment[] {
  const out: DecisionMoment[] = [];
  for (const o of objects) {
    if (o.type !== 'Decision' || o.sample) continue;
    const mine = changes.filter((c) => c.objectId === o.id).sort((a, b) => a.at.localeCompare(b.at));
    const first = mine.find((c) => c.kind === 'proposal_accepted' || ((c.kind === 'created' || c.kind === 'imported' || c.kind === 'status_changed') && c.after?.status === 'Confirmed'));
    if (first) out.push({ id: o.id, title: o.title, at: day(first.at) });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}

// ── expectation versus result ─────────────────────────────────────────────

export type ExpectationState = 'no_data' | 'open' | 'due';
export interface ExpectationReading {
  state: ExpectationState;
  /** the last confirmed number on or before the decision day */
  before?: Measurement;
  /** the last confirmed number up to the `by` date (or up to now while still open) */
  after?: Measurement;
  /** after − before, when both exist */
  delta?: number;
  /** moved the way the expectation says (needs both numbers) */
  movedAsExpected?: boolean;
  /** the target (if any) is reached by the last number */
  reachedTarget?: boolean;
}

const better = (dir: MetricDirection, from: number, to: number) => (dir === 'up' ? to > from : to < from);
const reached = (dir: MetricDirection, target: number, value: number) => (dir === 'up' ? value >= target : value <= target);

/** the arithmetic of one decision's expectation. No cause is inferred: «پس از» is a position on the time line, nothing more. */
export function readExpectation(exp: MetricExpectation, decisionAt: string, measurements: Measurement[], now: Date | string | number): ExpectationReading {
  const series = seriesOf(exp.metricId, measurements);
  const today = day(new Date(now).toISOString());
  const decDay = day(decisionAt);
  const before = [...series].reverse().find((m) => m.at <= decDay);
  const upTo = exp.by <= today ? exp.by : today;
  const after = [...series].reverse().find((m) => m.at > decDay && m.at <= upTo) ?? undefined;
  const state: ExpectationState = exp.by <= today ? 'due' : 'open';
  if (!after) return { state: series.length === 0 ? 'no_data' : state, ...(before ? { before } : {}) };
  const reading: ExpectationReading = { state, ...(before ? { before } : {}), after };
  if (before) { reading.delta = Math.round((after.value - before.value) * 1e6) / 1e6; reading.movedAsExpected = better(exp.direction, before.value, after.value); }
  if (exp.targetValue !== undefined) reading.reachedTarget = reached(exp.direction, exp.targetValue, after.value);
  return reading;
}

/**
 * The arithmetic reading, offered as a PRE-SELECTION of the three buttons (the user decides):
 * target reached → met; moved the right way but short of the target → partial; otherwise missed. Without a target, moved → met.
 * `null` when there is not enough to read.
 */
export function suggestVerdict(reading: ExpectationReading): ExpectationVerdict | null {
  if (!reading.after) return null;
  if (reading.reachedTarget === true) return 'met';
  if (reading.movedAsExpected === true) return reading.reachedTarget === false ? 'partial' : 'met';
  if (reading.movedAsExpected === false) return 'missed';
  return reading.reachedTarget === false ? 'missed' : null;
}

export interface ExpectationRow { decision: ContextObject; moment?: DecisionMoment; expectation: MetricExpectation; metric?: Metric; reading: ExpectationReading; verdict?: ExpectationVerdict; verdictAt?: string }

/** the verdict a user wrote with «نتیجه چه شد؟» (latest outcome_noted change that carries one) */
export function verdictOf(decisionId: string, changes: Pick<ContextChange, 'objectId' | 'kind' | 'at' | 'after'>[]): { verdict: ExpectationVerdict; at: string } | undefined {
  const c = changes.filter((x) => x.objectId === decisionId && x.kind === 'outcome_noted' && isVerdict(x.after?.verdict)).sort((a, b) => a.at.localeCompare(b.at)).at(-1);
  return c ? { verdict: c.after!.verdict as ExpectationVerdict, at: c.at } : undefined;
}
/** is there something to judge at «نتیجه چه شد؟»: an expectation, in her words or as a number of a metric (§۹۳) */
export const asksVerdict = (o: Pick<ContextObject, 'record'>): boolean => !!o.record?.expectation?.trim() || !!o.record?.metricExpectation;
export const isVerdict = (v: unknown): v is ExpectationVerdict => v === 'met' || v === 'partial' || v === 'missed';

/** every live Confirmed decision that carries a metric expectation, read against the numbers */
export function expectationRows(objects: ContextObject[], metrics: Metric[], measurements: Measurement[], changes: Pick<ContextChange, 'objectId' | 'kind' | 'at' | 'after'>[], now: Date | string | number): ExpectationRow[] {
  const moments = new Map(decisionMoments(objects, changes).map((m) => [m.id, m]));
  const rows: ExpectationRow[] = [];
  for (const o of objects) {
    const exp = o.record?.metricExpectation;
    if (o.type !== 'Decision' || o.sample || !exp || o.status === 'Archived' || o.status === 'Superseded' || o.status === 'Proposed') continue;
    const moment = moments.get(o.id);
    const v = verdictOf(o.id, changes);
    rows.push({ decision: o, ...(moment ? { moment } : {}), expectation: exp, ...(metrics.find((m) => m.id === exp.metricId) ? { metric: metrics.find((m) => m.id === exp.metricId)! } : {}), reading: readExpectation(exp, moment?.at ?? o.createdAt, measurements, now), ...(v ? { verdict: v.verdict, verdictAt: v.at } : {}) });
  }
  return rows.sort((a, b) => a.expectation.by.localeCompare(b.expectation.by) || a.decision.id.localeCompare(b.decision.id));
}

/** expectations whose date has come and that nobody has judged yet — the «بازبینی تصمیم» list */
export const expectationsDue = (rows: ExpectationRow[], now: Date | string | number): ExpectationRow[] => {
  const t = day(new Date(now).toISOString());
  return rows.filter((r) => !r.verdict && r.expectation.by <= t);
};

export interface VerdictTally { met: number; partial: number; missed: number; open: number }
/** the plain count shown on Home: judged ones by verdict, the rest still open */
export function verdictTally(rows: ExpectationRow[]): VerdictTally {
  const t: VerdictTally = { met: 0, partial: 0, missed: 0, open: 0 };
  for (const r of rows) { if (r.verdict) t[r.verdict]++; else t.open++; }
  return t;
}

// ── quick entry: CSV ────────────────────────────────────────────────────────

export interface CsvRow { metricId: string; value: number; at: string; note?: string }
export interface CsvResult { rows: CsvRow[]; errors: Array<{ line: number; text: string; reason: 'unknown_metric' | 'bad_value' | 'bad_date' | 'too_few' }> }

/**
 * Plain CSV (comma, semicolon, tab or Persian comma): `شاخص, عدد[, تاریخ[, یادداشت]]`. The date defaults to today
 * (YYYY-MM-DD or YYYY/MM/DD, Gregorian). A first line whose number column is not a number is a header and is skipped.
 */
export function parseMeasurementCsv(text: string, metrics: Metric[], today: string): CsvResult {
  const byName = new Map(metrics.filter((m) => !m.archived).map((m) => [m.name.trim().replace(/\s+/g, ' ').toLowerCase(), m.id]));
  const rows: CsvRow[] = []; const errors: CsvResult['errors'] = [];
  const lines = text.split(/\r?\n/);
  let seenData = false;
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const cells = line.split(/[,;\t،]/).map((c) => c.trim());
    if (cells.length < 2) { errors.push({ line: i + 1, text: line, reason: 'too_few' }); return; }
    const value = parseNumber(cells[1]);
    if (value === null && !seenData && i === lines.findIndex((l) => l.trim())) return; // header
    seenData = true;
    const metricId = byName.get(cells[0].replace(/\s+/g, ' ').toLowerCase());
    if (!metricId) { errors.push({ line: i + 1, text: line, reason: 'unknown_metric' }); return; }
    if (value === null) { errors.push({ line: i + 1, text: line, reason: 'bad_value' }); return; }
    const dateRaw = cells[2] ? normalizeNumeric(cells[2]).replace(/\//g, '-') : today;
    if (!isIsoDate(dateRaw)) { errors.push({ line: i + 1, text: line, reason: 'bad_date' }); return; }
    rows.push({ metricId, value, at: dateRaw, ...(cells[3] ? { note: cells.slice(3).join(', ').slice(0, 300) } : {}) });
  });
  return { rows, errors };
}

// ── the pack section ───────────────────────────────────────────────────────

const trim = (n: number) => String(Math.round(n * 1e4) / 1e4);
const unitOf = (m: Metric) => (m.unit ? ` ${m.unit}` : '');

/**
 * «اندازه‌گیری‌ها» for the pack: a separate section, only confirmed numbers, with the rule that these are recorded
 * numbers — not knowledge, and not a reason to infer cause from a decision sitting next to a number.
 */
export function metricsPackSection(metrics: Metric[], measurements: Measurement[], decisions: ContextObject[] = [], changes: Pick<ContextChange, 'objectId' | 'kind' | 'at' | 'after'>[] = [], now: Date = nowDate(), objects: Pick<ContextObject, 'id' | 'title'>[] = decisions): string | null {
  // a monitor is called by its truth's title (the truth may have been renamed since the number was made)
  const named = (m: Metric): Metric => ({ ...m, name: metricLabel(m, objects) });
  const live = packedMetrics(metrics, objects).map(named);
  if (live.length === 0) return null;
  const lines = live.map((m) => {
    const last = seriesOf(m.id, measurements).slice(-4);
    const dir = m.direction === 'up' ? 'بالاتر بهتر است' : 'پایین‌تر بهتر است';
    const head = `- **${m.name}**${m.unit ? ` (${m.unit})` : ''} — ${dir}${m.target !== undefined ? `؛ هدف: ${trim(m.target)}${unitOf(m)}` : ''}`;
    return last.length ? `${head}\n  آخرین اعداد: ${last.map((x) => `${x.at}: ${trim(x.value)}`).join('، ')}` : `${head}\n  هنوز عددی ثبت نشده.`;
  });
  const exps = expectationRows(decisions, metrics.map(named), measurements, changes, now).filter((r) => r.metric && !r.metric.archived);
  const expLines = exps.map((r) => {
    const m = r.metric!;
    const goal = `${m.direction === 'up' ? 'بالا برود' : 'پایین بیاید'}${r.expectation.targetValue !== undefined ? ` تا ${trim(r.expectation.targetValue)}${unitOf(m)}` : ''} تا ${r.expectation.by}`;
    const seen = r.reading.after ? `؛ آخرین عدد: ${trim(r.reading.after.value)} در ${r.reading.after.at}` : '';
    return `- تصمیم «${r.decision.title}» — انتظار: «${m.name}» ${goal}${seen}${r.verdict ? `؛ داوری کاربر: ${{ met: 'به انتظار رسید', partial: 'نیمه', missed: 'نرسید' }[r.verdict]}` : ''}`;
  });
  return [
    '## اندازه‌گیری‌ها (اعداد ثبت‌شدهٔ کاربر)',
    'این‌ها فقط اعدادی‌اند که کاربر خودش ثبت کرده؛ دانش تأییدشده نیستند. از کنار هم قرار گرفتن یک عدد و یک تصمیم، رابطهٔ علت‌ومعلولی نتیجه نگیر و چنین ادعایی ننویس.',
    '',
    ...lines,
    ...(expLines.length ? ['', '### انتظارها در برابر اعداد', ...expLines] : []),
  ].join('\n');
}
