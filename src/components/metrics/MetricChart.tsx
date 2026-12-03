/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import type { Measurement, Metric } from '../../types';
import type { DecisionMoment } from '../../core/metrics';
import { MX } from '../../core/metricsText';
import { chartDomain, nearestIndex, niceTicks } from '../../core/chartScale';
import { formatJalaliDate, formatNumber } from '../../ui';
import { tehranDay } from '../../core/tehranDate';

const DAY = 86_400_000;
const t = (d: string) => Date.parse(`${d}T00:00:00Z`);
/** «۱۰ آبان»: a day without its year, for the axis (the year is in the caption and the reading) */
const DAY_MONTH = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { month: 'long', day: 'numeric', timeZone: 'Asia/Tehran' });
const dayMonth = (d: string) => DAY_MONTH.format(new Date(`${d}T12:00:00Z`));

// the frame, in the chart's own pixels (it is drawn at its real width, so text and dots are never scaled down on a phone)
const TOP = 30;      // room for the reading above the plot
const BOTTOM = 30;   // the date labels and the marks of decisions
const END_PAD = 14;  // the end side (left): the newest point and its number never touch the edge
const START_PAD = 8; // the start side (right): the oldest point sits inside the axis column's edge
/** a thin page-coloured outline under a label: where it crosses a line (the target, a ruler value) the text stays readable, the line is not drawn through it */
const HALO: React.CSSProperties = { paintOrder: 'stroke', stroke: 'var(--surface-raised)', strokeWidth: 3, strokeLinejoin: 'round' };
const CHAR = 7;      // one caption character, for sizing the axis column and the reading

interface Props {
  metric: Metric;
  /** confirmed numbers, oldest first */
  series: Measurement[];
  /** decisions from the Change table; only those inside the drawn time range are marked */
  decisions: DecisionMoment[];
  /** decisions that state an expectation of THIS metric: drawn strong and listed; the others stay faint */
  focusIds?: string[];
  today: string;
}

/**
 * The number of one metric over time: one ink line, a dashed target line, a mark on the date axis for each decision. Drawn at its
 * real width (a phone's chart is not a desktop's chart shrunk), with a ruler of round values on the start side. Time runs from the
 * start side (the right, in RTL) to the end side, as a calendar does for a Persian reader.
 *
 * Reading a value is direct, never a legend or a tooltip that hides under a finger: the newest number is written beside its dot;
 * pointing, touching or the arrow keys move a guide to the nearest number and write its value and date in a label above the plot.
 * The chart only shows ORDER IN TIME, never cause: the caption says so.
 */
export const MetricChart: React.FC<Props> = ({ metric, series, decisions, focusIds = [], today }) => {
  const box = useRef<HTMLDivElement>(null);
  const gid = useId().replace(/:/g, '');
  const [width, setWidth] = useState(320);
  const [pick, setPick] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setWidth(Math.max(240, Math.round(el.clientWidth)));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [series.length]);
  if (series.length === 0) return <p className="body-sm text-text-subtle">{MX.noNumbers}</p>;

  const t0 = t(series[0].at);
  const t1 = Math.max(t(series[series.length - 1].at), t(today), t0 + DAY);
  const inRange = decisions.filter((d) => t(d.at) >= t0 && t(d.at) <= t1);
  const focus = inRange.filter((d) => focusIds.includes(d.id));
  const others = inRange.filter((d) => !focusIds.includes(d.id));
  const unit = metric.unit ? ` ${metric.unit}` : '';

  // the value ruler: round values inside the domain, and the target apart; a ruler value too close to the target's is left out
  const values = [...series.map((s) => s.value), ...(metric.target !== undefined ? [metric.target] : [])];
  const { lo, hi } = chartDomain(values);
  const H = width < 480 ? 176 : 208;
  const plotTop = TOP; const plotBottom = H - BOTTOM;
  const y = (v: number) => plotBottom - ((v - lo) / (hi - lo)) * (plotBottom - plotTop);
  const ticks = niceTicks(lo, hi, 4).filter((v) => metric.target === undefined || Math.abs(y(v) - y(metric.target)) > 16);
  const label = (v: number) => formatNumber(v, 2);
  const axisW = Math.max(...[...ticks, ...(metric.target !== undefined ? [metric.target] : [])].map((v) => label(v).length)) * CHAR + 12;
  const plotRight = width - axisW - START_PAD; const plotLeft = END_PAD;
  const x = (ms: number) => plotRight - ((ms - t0) / (t1 - t0)) * (plotRight - plotLeft); // RTL: the oldest on the start (right) side
  const xs = series.map((s) => x(t(s.at)));
  const last = series.length - 1;
  const dotsAll = (plotRight - plotLeft) / series.length >= 14;
  const pts = series.map((s, i) => `${xs[i].toFixed(1)},${y(s.value).toFixed(1)}`).join(' ');
  const reading = (i: number) => `${formatNumber(series[i].value, 2)}${unit}، ${formatJalaliDate(series[i].at)}`;
  const shown = pick ?? null;

  // a label stays whole inside the plot: its centre is moved in, never its text cut
  const place = (cx: number, w: number) => Math.min(plotRight - w / 2, Math.max(plotLeft + w / 2, cx));
  const pointAt = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    setPick(nearestIndex(xs, e.clientX - r.left));
  };
  const key = (e: React.KeyboardEvent) => {
    // time runs toward the end side, so the arrow that points there (←) goes to a later number
    const later = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0;
    if (later) { e.preventDefault(); setPick(Math.min(last, Math.max(0, (pick ?? last) + later))); }
    else if (e.key === 'Home') { e.preventDefault(); setPick(0); }
    else if (e.key === 'End') { e.preventDefault(); setPick(last); }
    else if (e.key === 'Escape' && pick !== null) { e.preventDefault(); e.stopPropagation(); setPick(null); }
  };
  // the decisions written on the same Tehran day as a number: named in its reading (one, or the first and how many more)
  const sameDay = (i: number): string | null => {
    const day = tehranDay(series[i].at);
    const hits = inRange.filter((d) => tehranDay(d.at) === day);
    return hits.length ? `«${hits[0].title}»${hits.length > 1 ? ` و ${formatNumber(hits.length - 1)} تصمیم دیگر` : ''}` : null;
  };
  const readW = (i: number) => reading(i).length * (CHAR - 0.4) + 20;
  const lastLabel = label(series[last].value);
  const lastW = lastLabel.length * CHAR + 4;
  const showDates = plotRight - plotLeft > 200 && t1 - t0 > DAY;

  return (
    <figure className="flex flex-col gap-stack-xs">
      <div ref={box} className="w-full" data-testid="metric-chart">
        <div tabIndex={0} role="group" onKeyDown={key} onBlur={() => setPick(null)}
          aria-label={`${metric.name}: ${formatNumber(series.length)} عدد؛ آخرین ${reading(last)}. با پیکان‌ها بین عددها برو.`}
          className="relative rounded-control">
          <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} className="block select-none" style={{ direction: 'ltr', touchAction: 'pan-y' }} aria-hidden="true"
            onPointerDown={pointAt} onPointerMove={(e) => { if (e.pointerType === 'mouse' || e.buttons) pointAt(e); }} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setPick(null); }}>
            {/* the ruler: faint lines at round values, their numbers in the axis column on the start side */}
            {ticks.map((v) => (
              <g key={v}>
                <line x1={plotLeft} x2={plotRight + START_PAD} y1={y(v)} y2={y(v)} className="stroke-border-subtle" strokeWidth={1} />
                <text x={width - 2} y={y(v)} textAnchor="end" dominantBaseline="middle" className="caption fill-text-subtle">{label(v)}</text>
              </g>
            ))}
            {metric.target !== undefined && (
              <g>
                <line x1={plotLeft} x2={plotRight + START_PAD} y1={y(metric.target)} y2={y(metric.target)} className="stroke-border-success" strokeWidth={1.5} strokeDasharray="6 4" />
                <text x={width - 2} y={y(metric.target)} textAnchor="end" dominantBaseline="middle" className="caption fill-text-success" style={HALO}>{label(metric.target)}</text>
              </g>
            )}
            {/* the date axis: a mark for every decision; one that states an expectation of this number reaches up through the plot */}
            <line x1={plotLeft} x2={plotRight + START_PAD} y1={plotBottom} y2={plotBottom} className="stroke-border-default" strokeWidth={1} />
            {others.map((d) => <line key={d.id} x1={x(t(d.at))} x2={x(t(d.at))} y1={plotBottom} y2={plotBottom + 7} className="stroke-border-bold" strokeWidth={1.5} />)}
            {focus.map((d) => <line key={d.id} x1={x(t(d.at))} x2={x(t(d.at))} y1={plotTop} y2={plotBottom + 7} className="stroke-border-info" strokeWidth={2} strokeDasharray={`3 3`} />)}
            {showDates && <text x={plotRight} y={H - 6} textAnchor="end" className="caption fill-text-subtle">{dayMonth(series[0].at)}</text>}
            {(showDates || t1 - t0 <= DAY) && <text x={showDates ? plotLeft : plotRight} y={H - 6} textAnchor={showDates ? 'start' : 'end'} className="caption fill-text-subtle">{dayMonth(t1 - t0 <= DAY ? series[0].at : today)}</text>}
            {/* a whisper of depth under the line: ink at 6% fading to nothing at the baseline (no colour is added to the page) */}
            <defs><linearGradient id={`${gid}-area`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--text-default)" stopOpacity={0.06} /><stop offset="1" stopColor="var(--text-default)" stopOpacity={0} /></linearGradient></defs>
            {series.length > 1 && <polygon points={`${xs[0].toFixed(1)},${plotBottom} ${pts} ${xs[last].toFixed(1)},${plotBottom}`} fill={`url(#${gid}-area)`} stroke="none" />}
            <polyline points={pts} fill="none" className="stroke-text-default" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {series.map((s, i) => (dotsAll || i === last) && i !== shown && <circle key={s.id} cx={xs[i]} cy={y(s.value)} r={i === last ? 4.5 : 3} className="fill-text-default stroke-surface-raised" strokeWidth={1.5} />)}
            {/* the newest number, written beside its dot (the answer to «what is it now?» needs no touch) */}
            {shown === null && <text x={place(xs[last], lastW)} y={y(series[last].value) - 10} textAnchor="middle" className="caption fill-text-default font-medium" style={HALO}>{lastLabel}</text>}
            {shown !== null && (
              <g>
                <line x1={xs[shown]} x2={xs[shown]} y1={plotTop} y2={plotBottom} className="stroke-border-default" strokeWidth={1} />
                <circle cx={xs[shown]} cy={y(series[shown].value)} r={5.5} className="fill-text-default stroke-surface-raised" strokeWidth={2} />
              </g>
            )}
          </svg>
          {/* the reading is HTML, not SVG text: Persian shapes and orders its number, unit and date itself (an SVG <text> mixed them),
              and a decision taken that same day is named under it — on a phone the date ticks are too close to touch one by one */}
          {shown !== null && (
            <div aria-hidden="true" className="pointer-events-none absolute flex max-w-full flex-col items-center rounded-control-sm border border-border-default bg-surface-overlay px-inset-sm py-inset-xs text-center"
              style={{ top: 2, transform: "translateX(50%)", insetInlineStart: width - place(xs[shown], Math.max(readW(shown), sameDay(shown) ? Math.min(width - 8, sameDay(shown)!.length * (CHAR - 0.4) + 20) : 0)) }}>
              <span className="caption whitespace-nowrap text-text-default">{reading(shown)}</span>
              {sameDay(shown) && <span className="caption max-w-full truncate whitespace-nowrap text-text-subtle">{sameDay(shown)}</span>}
            </div>
          )}
        </div>
      </div>
      <span className="sr-only" role="status" aria-live="polite">{shown !== null ? reading(shown) : ''}</span>
      {/* the same numbers as a table, for whoever cannot see the line */}
      <table className="sr-only">
        <caption>{metric.name}</caption>
        <thead><tr><th scope="col">تاریخ</th><th scope="col">عدد</th></tr></thead>
        <tbody>{series.map((s) => <tr key={s.id}><td>{formatJalaliDate(s.at)}</td><td>{formatNumber(s.value, 2)}{unit}</td></tr>)}</tbody>
      </table>
      <figcaption className="body-sm text-text-subtle">
        {MX.chartNote}
        {metric.target !== undefined && <>، {MX.targetLine}: {formatNumber(metric.target, 2)}{unit}</>}
        {inRange.length > 0 && <>، {formatNumber(inRange.length)} تصمیم روی خط زمان</>}
      </figcaption>
      {focus.length > 0 && (
        <ol className="flex flex-col gap-stack-xs">
          {focus.map((d) => <li key={d.id} className="body-sm text-text-default">{formatJalaliDate(d.at)}، «{d.title}»</li>)}
        </ol>
      )}
      {others.length > 0 && (
        <details>
          <summary className="body-sm flex min-h-touch cursor-pointer items-center text-text-subtle">{formatNumber(others.length)} تصمیم دیگر هم در این بازه ثبت شده</summary>
          <ol className="mt-stack-xs flex flex-col gap-stack-xs">
            {others.map((d) => <li key={d.id} className="body-sm text-text-subtle">{formatJalaliDate(d.at)}، «{d.title}»</li>)}
          </ol>
        </details>
      )}
    </figure>
  );
};
