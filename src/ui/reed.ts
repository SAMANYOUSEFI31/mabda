/**
 * A reed pen, not a line tool: the outline a flat nib leaves when it follows a path (docs/current/design/system/figures.md).
 * The nib is a short edge of width `nib` held at one angle; where the hand moves across that edge the ink is thick, along it thin.
 * That one rule is what makes a stroke look written, so no stroke is drawn by hand and all of them come from the same pen.
 */
export type Point = readonly [number, number];
/** the way of the hand, in the order it is written (right to left): it starts at the first point, is drawn smoothly TOWARD each of
 *  the next ones (a cubic B-spline, so it never has a corner), and ends at the last */
export type Way = readonly Point[];

const ANGLE = (75 * Math.PI) / 180;
/** the nib has a thickness too: its hairline, as a share of its width */
const HAIR = 0.13;
const STEPS = 8;
const n = (v: number) => String(Math.round(v * 10) / 10);

/** the points the hand passes, evenly in time */
const walk = (way: Way): Point[] => {
  const end = way[way.length - 1];
  const c = [way[0], way[0], ...way, end, end];
  const out: Point[] = [way[0]];
  for (let i = 0; i + 3 < c.length; i++) {
    for (let s = 1; s <= STEPS; s++) {
      const t = s / STEPS, u = 1 - t;
      const w = [u * u * u, 3 * t * t * t - 6 * t * t + 4, 3 * u * u * u - 6 * u * u + 4, t * t * t];
      out.push([0, 1].map((d) => w.reduce((sum, k, j) => sum + k * c[i + j][d], 0) / 6) as unknown as Point);
    }
  }
  return out;
};

/** the inked outline of a stroke; the pen lands and lifts, so both ends are lighter */
export function reed(way: Way, nib: number): string {
  const pts = walk(way);
  const v: Point = [Math.cos(ANGLE) * nib / 2, Math.sin(ANGLE) * nib / 2];
  const a: string[] = []; const b: string[] = [];
  pts.forEach((p, i) => {
    const q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)];
    const len = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1;
    const nx = -(q[1] - o[1]) / len, ny = (q[0] - o[0]) / len;
    const t = i / (pts.length - 1);
    const press = Math.min(1, 0.45 + t * 3, 0.25 + (1 - t) * 3);
    // the envelope of the nib: its edge, on the side the normal looks to, plus its thickness
    const side = Math.abs(v[0] * nx + v[1] * ny) + nib * HAIR / 2;
    a.push(`${n(p[0] + nx * side * press)} ${n(p[1] + ny * side * press)}`);
    b.push(`${n(p[0] - nx * side * press)} ${n(p[1] - ny * side * press)}`);
  });
  return `M${a.join('L')}L${b.reverse().join('L')}z`;
}

/** the same way as a plain line, a little longer at both ends: the mask that uncovers the ink in the order it is written */
export function wayLine(way: Way, extra: number): string {
  const pts = walk(way);
  const past = (from: Point, to: Point): Point => { const l = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1; return [to[0] + (to[0] - from[0]) / l * extra, to[1] + (to[1] - from[1]) / l * extra]; };
  const all = [past(pts[1], pts[0]), ...pts, past(pts[pts.length - 2], pts[pts.length - 1])];
  return `M${all.map((p) => `${n(p[0])} ${n(p[1])}`).join('L')}`;
}

export const place = (way: Way, x: number, y: number, turn = 0): Way => {
  const r = (turn * Math.PI) / 180;
  return way.map(([a, b]) => [x + a * Math.cos(r) - b * Math.sin(r), y + a * Math.sin(r) + b * Math.cos(r)] as const);
};

/** «ب» without its dot, `w` wide: a short head, a long low belly, a lighter tail that rises higher. The ends keep their shape and
 *  only the middle stretches (کشیده). About 54 × `s` deep */
export const bowl = (w: number, s = 1): Way => {
  const r = (x: number, y: number): Point => [w - x * s, y * s];
  const l = (x: number, y: number): Point => [x * s, y * s];
  return [r(7, 6), r(1, 16), r(0, 34), [w - Math.min(24 * s, w * 0.17), 46 * s], [w * 0.62, 53 * s], [w * 0.36, 55 * s], [Math.min(34 * s, w * 0.17), 50 * s], l(4, 36), l(-2, 16), l(9, 0)];
};

/** «ن» without its dot: a deep round bowl, 60 × `s` wide, its tail higher than its head */
export const deep = (s = 1): Way => ([[53, 8], [61, 22], [62, 44], [44, 63], [16, 62], [-3, 42], [-1, 18], [9, 0]] as const).map(([x, y]) => [x * s, y * s] as const);
