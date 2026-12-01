/**
 * B9 — lines on the canvas: a line never runs UNDER a card when a clear way exists, two lines never share one corridor, the same
 * board always gives the same lines, and a line's name never sits on a card. Layouts are the overview's own geometry (220×120 cards,
 * 16px between stacked cards, 24px between the sub-columns of one cell, 96px between cells), random but seeded (repeatable).
 */
import { aspect, rng, type FamilyResult } from '../lib';
import { createRouter, placeLabel, segmentHitsRect, type Rect, type Route } from '../../src/core/edgeRouting';
import { CARD_W, CARD_H, GAP_X, GAP_Y, SUBGAP } from '../../src/core/swimlane';

const under = (r: Route, cards: Rect[], ends: Rect[]) => r.points.slice(1).some((q, i) => cards.some((c) => !ends.includes(c) && segmentHitsRect(r.points[i], q, c)));

/** cells of stacked cards; each cell has 1–2 sub-columns (24px apart) of up to 6 cards */
function board(r: () => number): Rect[] {
  const cards: Rect[] = [];
  let x = 0;
  const cells = 2 + Math.floor(r() * 3);
  for (let c = 0; c < cells; c++) {
    const subs = 1 + Math.floor(r() * 2);
    for (let s = 0; s < subs; s++) {
      const n = 2 + Math.floor(r() * 5);
      for (let k = 0; k < n; k++) cards.push({ x: x + s * (CARD_W + SUBGAP), y: k * (CARD_H + GAP_Y), w: CARD_W, h: CARD_H });
    }
    x += subs * CARD_W + (subs - 1) * SUBGAP + GAP_X;
  }
  return cards;
}

export function runB9(): FamilyResult {
  const clear = aspect('خط زیر کارت نمی‌رود وقتی راه باز هست');
  const lanes = aspect('دو خط روی یک راهرو نمی‌افتند');
  const stable = aspect('یک بوم، همیشه همان خط‌ها');
  const chip = aspect('نام خط روی کارت نمی‌نشیند');
  const loop = aspect('خط روی خودش برنمی‌گردد');
  const r = rng(11);
  for (let g = 0; g < 120; g++) {
    const cards = board(r);
    const rects = new Map(cards.map((c, i) => [`c${i}`, c]));
    const edges = Array.from({ length: 2 + Math.floor(r() * 6) }, (_, i) => {
      const a = Math.floor(r() * cards.length); let b = Math.floor(r() * cards.length); if (b === a) b = (a + 1) % cards.length;
      return { id: `e${i}`, from: `c${a}`, to: `c${b}` };
    });
    const router = createRouter(edges, rects);
    // the same line routed alone (no other line to share a corridor with): whether a clear way exists at all
    const alone = (e: typeof edges[number]) => createRouter([e], rects).route(e.id)!;
    const routes = edges.map((e) => [e, router.route(e.id)!] as const);
    for (const [e, rt] of routes) {
      const ends = [rects.get(e.from)!, rects.get(e.to)!];
      const possible = !under(alone(e), cards, ends);
      if (possible) clear.add(`b${g}/${e.id}`, under(rt, cards, ends) ? 'false' : 'right');
    }
    // a line that runs back over itself (a loop between two stacked cards) draws a box, not a link
    for (const [e, rt] of routes) {
      const segs = rt.points.slice(1).map((q, i) => [rt.points[i], q] as const);
      let back = false;
      for (let i = 0; i < segs.length; i++) for (let j = i + 2; j < segs.length; j++) {
        const [p1, q1] = segs[i], [p2, q2] = segs[j];
        const h1 = Math.abs(p1.y - q1.y) < 0.01, h2 = Math.abs(p2.y - q2.y) < 0.01;
        if (h1 !== h2) continue;
        const same = h1 ? Math.abs(p1.y - p2.y) < 0.01 : Math.abs(p1.x - p2.x) < 0.01;
        const lo1 = h1 ? Math.min(p1.x, q1.x) : Math.min(p1.y, q1.y), hi1 = h1 ? Math.max(p1.x, q1.x) : Math.max(p1.y, q1.y);
        const lo2 = h2 ? Math.min(p2.x, q2.x) : Math.min(p2.y, q2.y), hi2 = h2 ? Math.max(p2.x, q2.x) : Math.max(p2.y, q2.y);
        if (same && Math.min(hi1, hi2) - Math.max(lo1, lo2) > 1) back = true;
      }
      loop.add(`b${g}/${e.id}`, back ? 'false' : 'right');
    }
    // detours of different pairs: no two long runs on the same coordinate overlapping
    const runs = routes.flatMap(([e, rt]) => (rt.detour ? rt.points.slice(1).map((q, i) => ({ e: e.id, p: rt.points[i], q })) : []))
      .filter((s) => Math.hypot(s.q.x - s.p.x, s.q.y - s.p.y) > 40);
    let shared = false;
    for (const a of runs) for (const b of runs) {
      if (a.e >= b.e) continue;
      const h = (s: typeof a) => Math.abs(s.p.y - s.q.y) < 0.01;
      if (h(a) !== h(b)) continue;
      const at = (s: typeof a) => (h(s) ? s.p.y : s.p.x), lo = (s: typeof a) => Math.min(h(s) ? s.p.x : s.p.y, h(s) ? s.q.x : s.q.y), hi = (s: typeof a) => Math.max(h(s) ? s.p.x : s.p.y, h(s) ? s.q.x : s.q.y);
      if (Math.abs(at(a) - at(b)) < 2 && Math.min(hi(a), hi(b)) - Math.max(lo(a), lo(b)) > 40) shared = true;
    }
    if (runs.length) lanes.add(`b${g}`, shared ? 'false' : 'right');
    const again = createRouter(edges, rects);
    stable.add(`b${g}`, edges.every((e) => again.route(e.id)!.d === router.route(e.id)!.d) ? 'right' : 'false');
    for (const [e, rt] of routes) {
      const p = placeLabel(rt, { w: 60, h: 20 }, cards);
      if (!p) continue;
      const box = { x: p.x - 30, y: p.y - 10, w: 60, h: 20 };
      chip.add(`b${g}/${e.id}`, cards.some((c) => box.x < c.x + c.w && box.x + box.w > c.x && box.y < c.y + c.h && box.y + box.h > c.y) ? 'false' : 'right');
    }
  }
  return { code: 'B9', name: 'مسیر خط‌ها و نام‌شان روی بوم', aspects: [clear, lanes, stable, chip, loop] };
}
