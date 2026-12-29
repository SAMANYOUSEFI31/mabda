import test from 'node:test';
import assert from 'node:assert/strict';
import { attachPoint, createRouter, facingSides, pathHitsAny, placeLabel, rectsMeet, roundedPath, routeBounds, routeEdge, segmentHitsRect } from './edgeRouting.ts';
import type { Rect, Route } from './edgeRouting.ts';

const R = (x: number, y: number, w = 220, h = 64): Rect => ({ x, y, w, h });
const segsOf = (r: Route) => r.points.slice(1).map((p, i) => [r.points[i], p] as const);
const orthogonal = (r: Route) => segsOf(r).every(([p, q]) => Math.abs(p.x - q.x) < 0.01 || Math.abs(p.y - q.y) < 0.01);
const monotonic = (vals: number[]) => vals.every((v, i) => i === 0 || v >= vals[i - 1] - 0.01) || vals.every((v, i) => i === 0 || v <= vals[i - 1] + 0.01);

/** every line of the board, by the router the canvas uses */
const routeAll = (...a: Parameters<typeof createRouter>) => { const r = createRouter(...a); return new Map([...r.ids].map((id) => [id, r.route(id)!])); };

test('cards stacked on each other: the facing sides (bottom → top), no hook', () => {
  const a = R(0, 0), b = R(10, 140);
  assert.deepEqual(facingSides(a, b), ['s', 'n']);
  assert.deepEqual(facingSides(b, a), ['n', 's']);
  const r = routeEdge(a, b);
  assert.equal(r.start.y, a.y + a.h);
  assert.equal(r.end.y, b.y);
  assert.ok(monotonic(r.points.map((p) => p.y)), 'the line only goes down — it never loops back out of the card');
  assert.ok(orthogonal(r));
  assert.equal(r.detour, false);
  assert.deepEqual(r.endDir, { x: 0, y: 1 }, 'the arrow enters the second card from above');
});

test('cards side by side: the facing sides (east → west or west → east)', () => {
  const a = R(0, 0), b = R(400, 10);
  assert.deepEqual(facingSides(a, b), ['e', 'w']);
  assert.deepEqual(facingSides(b, a), ['w', 'e']);
  const r = routeEdge(a, b);
  assert.equal(r.start.x, a.x + a.w);
  assert.equal(r.end.x, b.x);
  assert.ok(monotonic(r.points.map((p) => p.x)));
  assert.deepEqual(r.endDir, { x: 1, y: 0 });
  const back = routeEdge(b, a);
  assert.deepEqual(back.endDir, { x: -1, y: 0 }, 'direction follows influencer → influenced');
});

test('diagonal cards leave along the axis with more room', () => {
  assert.deepEqual(facingSides(R(0, 0), R(500, 120)), ['e', 'w']);
  assert.deepEqual(facingSides(R(0, 0), R(40, 400)), ['s', 'n']);
});

test('a card in the way: the line does not pass through it', () => {
  const a = R(0, 100), b = R(600, 100), c = R(300, 90, 120, 90);
  const r = routeEdge(a, b, { obstacles: [a, b, c] });
  assert.equal(pathHitsAny(r.points, [c]), false);
  assert.ok(orthogonal(r));
  assert.equal(r.points[0].x, a.x + a.w);
  assert.equal(r.points.at(-1)!.x, b.x);
});

test('a wall of cards between: the line goes around through a free corridor', () => {
  const a = R(0, 200), b = R(700, 200);
  const wall = [R(300, 0, 100, 140), R(300, 150, 100, 140), R(300, 300, 100, 140)]; // gaps are too small for the line (cards are inflated)
  const r = routeEdge(a, b, { obstacles: wall });
  assert.equal(pathHitsAny(r.points, wall), false, 'never through a card');
  assert.equal(r.detour, true);
  assert.ok(Math.min(...r.points.map((p) => p.y)) < 0 || Math.max(...r.points.map((p) => p.y)) > 440, 'around the wall');
});

test('random layouts: orthogonal, never through another card, endpoints on the facing sides', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  let detours = 0;
  for (let n = 0; n < 150; n++) {
    const rects: Rect[] = [];
    for (let i = 0; i < 9; i++) {
      for (let tries = 0; tries < 20; tries++) {
        const c = R(Math.round(rnd() * 1400), Math.round(rnd() * 700), 160 + Math.round(rnd() * 80), 56 + Math.round(rnd() * 40));
        if (!rects.some((o) => segmentHitsRect({ x: c.x - 24, y: c.y + c.h / 2 }, { x: c.x + c.w + 24, y: c.y + c.h / 2 }, o) || (c.x < o.x + o.w + 24 && c.x + c.w + 24 > o.x && c.y < o.y + o.h + 24 && c.y + c.h + 24 > o.y))) { rects.push(c); break; }
      }
    }
    if (rects.length < 3) continue;
    const [a, b] = [rects[0], rects[1]];
    const r = routeEdge(a, b, { obstacles: rects });
    assert.ok(orthogonal(r), 'orthogonal');
    if (!r.detour) assert.equal(pathHitsAny(r.points, rects.filter((x) => x !== a && x !== b)), false, `layout ${n}: through a card`);
    else detours++;
    const [sa] = facingSides(a, b);
    // the facing sides, unless a wall of cards closes them: then a «C» through one outer side, clear of every card
    if (r.sideA !== sa) { assert.equal(r.sideA, r.sideB); assert.equal(pathHitsAny(r.points, rects.filter((x) => x !== a && x !== b)), false, `layout ${n}: C through a card`); }
    assert.ok(r.length >= 1);
  }
  assert.ok(detours < 90, 'most routes are direct');
});

test('detour routes avoid cards too whenever a free corridor exists', () => {
  let seed = 3;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let n = 0; n < 80; n++) {
    const a = R(0, 300, 200, 60), b = R(800, 300, 200, 60);
    const others = Array.from({ length: 4 }, (_, i) => R(260 + i * 130, 200 + Math.round(rnd() * 160), 90, 70 + Math.round(rnd() * 40)));
    const r = routeEdge(a, b, { obstacles: [a, b, ...others] });
    assert.equal(pathHitsAny(r.points, others), false, `layout ${n}`);
  }
});

test('two edges between the same cards do not sit on each other (lanes); many edges on one side get separate slots', () => {
  const a = R(0, 0), b = R(0, 200);
  const l0 = routeEdge(a, b, { lane: -0.5 }), l1 = routeEdge(a, b, { lane: 0.5 });
  const xs = (r: Route) => r.points.map((p) => p.x);
  assert.notDeepEqual(xs(l0), xs(l1));
  const cards = new Map<string, Rect>([['p', R(0, 0)], ['q', R(0, 200)], ['r', R(300, 220)], ['s', R(-300, 220)]]);
  const rs = routeAll([{ id: 'pq1', from: 'p', to: 'q' }, { id: 'pq2', from: 'p', to: 'q' }, { id: 'pr', from: 'p', to: 'r' }, { id: 'ps', from: 'p', to: 's' }], cards);
  assert.equal(rs.size, 4);
  const pq1 = rs.get('pq1')!, pq2 = rs.get('pq2')!;
  assert.notEqual(pq1.start.x, pq2.start.x, 'separate attachment points on the same side');
  assert.ok(pq1.start.x > cards.get('p')!.x && pq1.start.x < cards.get('p')!.x + 220);
  // edges to the right and left of the same card order by where the other end is, so they do not cross at the card
  const south = [...rs.values()].filter((r) => r.sideA === 's' && r.start.y === 64);
  assert.ok(south.length >= 2);
});

test('slots are clamped inside the side; the rounded path starts and ends exactly at the attachment points', () => {
  const a = R(0, 0, 100, 64);
  const p = attachPoint(a, 's', 9999);
  assert.ok(p.x <= 100 && p.x >= 0);
  const r = routeEdge(R(0, 0), R(500, 300));
  assert.match(r.d, /^M [\d.-]+ [\d.-]+/);
  assert.ok(r.d.includes('Q'), 'rounded corners');
  assert.equal(roundedPath([{ x: 0, y: 0 }]), '');
  assert.deepEqual(r.points[0], r.start);
  assert.deepEqual(r.points.at(-1), r.end);
  assert.ok(r.mid.x >= Math.min(r.start.x, r.end.x) && r.mid.x <= Math.max(r.start.x, r.end.x));
});

test('two detours that would run along the same corridor get separate lanes (algorithm review #10)', () => {
  const rects = new Map([['a1', R(0, 0, 100, 40)], ['b1', R(400, 0, 100, 40)], ['a2', R(0, 100, 100, 40)], ['b2', R(400, 100, 100, 40)]]);
  const wall = R(230, -50, 40, 1000);
  const routes = routeAll([{ id: 'e1', from: 'a1', to: 'b1' }, { id: 'e2', from: 'a2', to: 'b2' }], rects, { obstacles: [...rects.values(), wall] });
  const r1 = routes.get('e1')!, r2 = routes.get('e2')!;
  assert.ok(r1.detour && r2.detour);
  const horizontals = (r: Route) => segsOf(r).filter(([p, q]) => Math.abs(p.y - q.y) < 0.01 && Math.abs(p.x - q.x) > 50).map(([p, q]) => ({ y: p.y, lo: Math.min(p.x, q.x), hi: Math.max(p.x, q.x) }));
  for (const h1 of horizontals(r1)) for (const h2 of horizontals(r2)) {
    const overlap = Math.min(h1.hi, h2.hi) - Math.max(h1.lo, h2.lo);
    assert.ok(overlap <= 0 || Math.abs(h1.y - h2.y) >= 6, `shared corridor at y=${h1.y}`);
  }
});

test('router: a line is the same whichever lines are asked for, and in whatever order (panning never moves a line)', () => {
  const rects = new Map<string, Rect>([['a', R(0, 0)], ['b', R(0, 1200)], ['c', R(400, 0)], ['d', R(400, 1200)], ['e', R(0, 600)]]);
  const edges = [{ id: 'ab', from: 'a', to: 'b' }, { id: 'ad', from: 'a', to: 'd' }, { id: 'cb', from: 'c', to: 'b' }, { id: 'eb', from: 'e', to: 'b' }];
  const all = routeAll(edges, rects);
  const one = createRouter(edges, rects);
  assert.equal(one.route('ab')!.d, all.get('ab')!.d, 'asked alone, the line takes its slot among ALL the lines on that side');
  const back = createRouter(edges, rects);
  for (const id of ['eb', 'cb', 'ad', 'ab']) back.route(id);
  for (const id of ['ab', 'ad', 'cb', 'eb']) assert.equal(back.route(id)!.d, all.get(id)!.d);
  assert.equal(one.route('ab'), one.route('ab'), 'a route is kept');
});

test('router: the reach box holds the whole routed line, so a line that crosses the window is never left out', () => {
  const rects = new Map<string, Rect>([['a', R(0, 0)], ['b', R(0, 900)], ['w1', R(-40, 400, 320, 80)]]);
  const r = createRouter([{ id: 'ab', from: 'a', to: 'b' }], rects);
  const route = r.route('ab')!;
  const box = routeBounds(route), reach = r.reachOf('ab')!;
  assert.ok(box.x >= reach.x && box.y >= reach.y && box.x + box.w <= reach.x + reach.w && box.y + box.h <= reach.y + reach.h);
  // a window in the middle of the line, far from both cards
  assert.ok(rectsMeet({ x: -500, y: 600, w: 1000, h: 100 }, { ...box, w: Math.max(box.w, 1) }), 'the window between the two cards meets the line');
});

test('label: sits on the line at its middle when that is free, slides along the line off a card, never on one', () => {
  const a = R(0, 0), b = R(0, 600);
  const route = routeEdge(a, b);
  const chip = { w: 60, h: 24 };
  const free = placeLabel(route, chip, [a, b])!;
  assert.deepEqual(free, route.mid);
  // a card right over the middle of the line (the line was routed before the card was moved there, or passes beside it)
  const blocker = { x: route.mid.x - 10, y: route.mid.y - 40, w: 220, h: 80 };
  const p = placeLabel(route, chip, [a, b, blocker])!;
  assert.ok(p, 'a free stretch exists');
  const box = { x: p.x - chip.w / 2, y: p.y - chip.h / 2, w: chip.w, h: chip.h };
  for (const c of [a, b, blocker]) assert.ok(!rectsMeet(box, c), 'the chip covers no card');
  assert.ok(Math.abs(p.x - route.mid.x) < 0.01, 'it stays on the (vertical) line');
});

test('label: no free stretch → no chip (never drawn over a card)', () => {
  const a = R(0, 0), b = R(0, 100);
  const route = routeEdge(a, b);
  const wall = { x: -100, y: 60, w: 400, h: 40 };
  assert.equal(placeLabel(route, { w: 60, h: 24 }, [a, b, wall]), null);
  assert.equal(placeLabel(routeEdge(R(0, 0), R(250, 0)), { w: 60, h: 24 }, []), null, 'a line too short for a chip clear of its ends');
});

test('a column of stacked cards: a line from the top card to the bottom one goes around the column, never under its cards', () => {
  const col = Array.from({ length: 6 }, (_, i) => R(0, i * 72, 220, 60)); // 12px gaps, like the overview's sections
  const r = routeEdge(col[0], col[5], { obstacles: col });
  assert.equal(pathHitsAny(r.points, col.slice(1, 5).map((c) => ({ x: c.x - 2, y: c.y - 2, w: c.w + 4, h: c.h + 4 }))), false, 'not under the cards in between');
  assert.equal(r.sideA, r.sideB, 'out and in through the same outer side');
  assert.ok(r.sideA === 'w' || r.sideA === 'e');
  assert.ok(orthogonal(r));
  // several such lines from the same column take separate corridors (one line never hides another)
  const rects = new Map(col.map((c, i) => [`c${i}`, c] as const));
  const routes = routeAll([{ id: 'x', from: 'c0', to: 'c5' }, { id: 'y', from: 'c1', to: 'c4' }], rects);
  const xs = [...routes.values()].map((q) => q.points[1].x);
  assert.notEqual(xs[0], xs[1]);
});

test('label: on the part of the line that is on screen when its middle is not', () => {
  const a = R(0, 0), b = R(0, 2000);
  const route = routeEdge(a, b);
  const within = { x: -300, y: 100, w: 800, h: 500 }; // the window shows only the upper part of the line
  const p = placeLabel(route, { w: 60, h: 24 }, [a, b], { within })!;
  assert.ok(p.y > 100 && p.y < 600, 'inside the window');
  assert.ok(p.y > 500, 'as near the middle as the window allows');
  assert.equal(placeLabel(route, { w: 60, h: 24 }, [a, b], { within: { x: 2000, y: 0, w: 100, h: 100 } }), null, 'nothing on screen → no chip');
});

test('router on random overview boards: no two lines on one corridor (bench B9)', () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let g = 0; g < 60; g++) {
    const rects = new Map<string, Rect>(); let n = 0, x = 0;
    for (let c = 0, cells = 2 + Math.floor(rnd() * 3); c < cells; c++) {
      const subs = 1 + Math.floor(rnd() * 2);
      for (let s = 0; s < subs; s++) for (let k = 0, m = 2 + Math.floor(rnd() * 5); k < m; k++) rects.set(`c${n++}`, R(x + s * 244, k * 136, 220, 120));
      x += subs * 220 + (subs - 1) * 24 + 96;
    }
    const edges = Array.from({ length: 2 + Math.floor(rnd() * 7) }, (_, i) => { const a = Math.floor(rnd() * n); const b = Math.floor(rnd() * n); return { id: `e${i}`, from: `c${a}`, to: `c${b === a ? (a + 1) % n : b}` }; });
    const fwd = createRouter(edges, rects);
    const runs = edges.flatMap((e) => { const r = fwd.route(e.id)!; return r.detour ? segsOf(r).map(([p, q]) => ({ e: e.id, p, q })) : []; }).filter(({ p, q }) => Math.abs(p.x - q.x) + Math.abs(p.y - q.y) > 40);
    for (const a of runs) for (const b of runs) {
      if (a.e >= b.e) continue;
      const h = (s: typeof a) => Math.abs(s.p.y - s.q.y) < 0.01;
      if (h(a) !== h(b)) continue;
      const at = (s: typeof a) => (h(s) ? s.p.y : s.p.x), lo = (s: typeof a) => Math.min(h(s) ? s.p.x : s.p.y, h(s) ? s.q.x : s.q.y), hi = (s: typeof a) => Math.max(h(s) ? s.p.x : s.p.y, h(s) ? s.q.x : s.q.y);
      if (Math.min(hi(a), hi(b)) - Math.max(lo(a), lo(b)) > 40) assert.ok(Math.abs(at(a) - at(b)) >= 3, `board ${g}: ${a.e} and ${b.e} share a corridor at ${at(a)}`);
    }
  }
});
