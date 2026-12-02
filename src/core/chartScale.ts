/**
 * The arithmetic of a line chart, kept out of the component so it can be tested: a value domain that leaves room around the data,
 * round tick values inside it, and the point nearest to a pointer. No drawing, no language, no colour.
 */

/** the value range a chart draws: the data (and the target) with a margin, so a line never rides the frame; it never dips below 0 when no value does */
export function chartDomain(values: number[]): { lo: number; hi: number } {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo;
  const pad = span > 0 ? span * 0.14 : Math.max(Math.abs(lo) * 0.1, 1);
  return { lo: lo >= 0 && lo - pad < 0 ? 0 : lo - pad, hi: hi + pad };
}

/** about `count` round values inside [lo, hi]: steps of 1, 2, 2.5 or 5 times a power of ten (what a person would write on a ruler) */
export function niceTicks(lo: number, hi: number, count = 3): number[] {
  const range = hi - lo;
  if (!(range > 0) || count < 1) return [];
  const rough = range / count;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const f = Number((rough / mag).toPrecision(8));
  // the smallest round step that is not much coarser than asked for (a little slack, so 10.2 asks for 10, not 20)
  const step = ([1, 2, 2.5, 5, 10].find((n) => n >= f * 0.85) ?? 10) * mag;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(Number(v.toFixed(10)));
  return out;
}

/** the index of the number in `xs` closest to `x` (-1 when there is none) */
export function nearestIndex(xs: number[], x: number): number {
  let best = -1;
  let d = Infinity;
  xs.forEach((v, i) => { const e = Math.abs(v - x); if (e < d) { d = e; best = i; } });
  return best;
}
