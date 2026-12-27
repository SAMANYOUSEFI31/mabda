import test from 'node:test';
import assert from 'node:assert/strict';
import { timed } from './timing.testkit';
import { clusterItems, edgeBudget, lodOf, LOD_FAR_BELOW, LOD_NEAR_FROM } from './canvasLod.ts';

test('three levels of detail by zoom: far = dot, mid = title, near = title + summary', () => {
  assert.equal(lodOf(0.1), 'far');
  assert.equal(lodOf(LOD_FAR_BELOW - 0.01), 'far');
  assert.equal(lodOf(LOD_FAR_BELOW), 'mid');
  assert.equal(lodOf(0.6), 'mid');
  assert.equal(lodOf(LOD_NEAR_FROM), 'near');
  assert.equal(lodOf(2), 'near');
  assert.equal(edgeBudget('far'), 0);
  assert.ok(edgeBudget('near') > edgeBudget('mid'));
});

test('far view of a dense area: items in the same screen cell become one counted cluster, lone items stay themselves', () => {
  const items = [
    { id: 'a', x: 0, y: 0, w: 220, h: 64 }, { id: 'b', x: 10, y: 80, w: 220, h: 64 }, { id: 'c', x: 20, y: 160, w: 220, h: 64 },
    { id: 'far', x: 5000, y: 5000, w: 220, h: 64 },
  ];
  const k = 0.1; // a 36px cell is 360 stage units wide
  const cl = clusterItems(items, k);
  assert.equal(cl.length, 2);
  const big = cl.find((c) => c.count === 3)!;
  assert.deepEqual(big.ids, ['a', 'b', 'c']);
  assert.ok(big.id.startsWith('cluster:'));
  assert.equal(cl.find((c) => c.count === 1)!.id, 'far');
  // zoomed in, the same items no longer share a cell
  assert.equal(clusterItems(items, 1).length, 4);
});

test('8000 items cluster fast and every item is in exactly one cluster', () => {
  const items = Array.from({ length: 8000 }, (_, i) => ({ id: `o${i}`, x: (i % 100) * 250, y: Math.floor(i / 100) * 90, w: 220, h: 64 }));
  const { ms, value: cl } = timed(() => clusterItems(items, 0.12), 500);
  assert.ok(ms < 500, `clustered in ${ms}ms`);
  assert.equal(cl.reduce((s, c) => s + c.count, 0), 8000);
  assert.ok(cl.length < 8000 / 2, 'clusters really merge');
  assert.equal(new Set(cl.flatMap((c) => c.ids)).size, 8000);
});

// ── semantic zoom (docs/decisions §۵۰) ──
import { clampView, firstX, FAR_MIN_K, FIRST_VIEW_K, MID_MARKS_FROM, MIN_SCREEN_TEXT, midLayout, readablePx, readableScale, ZOOM_MAX, zoomRange } from './canvasLod.ts';

test('text inside the stage never reads under the floor on screen, and is never shrunk under its natural size', () => {
  for (const k of [0.25, 0.45, 0.6, 0.8, 1, 1.25]) {
    assert.ok(readablePx(k) * k >= MIN_SCREEN_TEXT - 1e-9, `k=${k}`);
    assert.ok(readablePx(k) >= 14);
    assert.ok(readableScale(k) >= 1);
  }
  assert.equal(readablePx(1.25), 14);
});

test('mid: marks and title fit the 120px card; the first view keeps the marks and two title lines', () => {
  const first = midLayout(FIRST_VIEW_K, 120, FIRST_VIEW_K >= MID_MARKS_FROM);
  assert.ok(FIRST_VIEW_K >= MID_MARKS_FROM, 'marks (a proposal must not read as a fact) are drawn in the first view');
  assert.ok(first.lines >= 2);
  for (const k of [LOD_FAR_BELOW, 0.5, MID_MARKS_FROM, 0.75, LOD_NEAR_FROM - 0.01]) {
    const m = midLayout(k, 120, k >= MID_MARKS_FROM);
    assert.ok(m.lines >= 1, `k=${k}`);
    // drawn height (marks + lines, in the card's own units) fits inside the card
    assert.ok(((k >= MID_MARKS_FROM ? 30 : 0) + m.lines * 14 * TITLE_LEADING) * m.s <= 120 - 16 + 1e-9, `k=${k}`);
  }
});

test('zoom range: out to a little under fit-all but never under the far floor; in to the natural size or a little more', () => {
  const desk = zoomRange({ stageW: 650, stageH: 536, contentW: 1366, contentH: 8846, cardW: 220 });
  assert.equal(desk.min, FAR_MIN_K, 'a tall board: the floor is where the far summaries still read, not fit-all');
  assert.equal(desk.max, ZOOM_MAX);
  const phone = zoomRange({ stageW: 322, stageH: 338, contentW: 1366, contentH: 8846, cardW: 220 });
  assert.equal(phone.max, 1, 'on a phone a card past 1× would take most of the stage');
  const small = zoomRange({ stageW: 1200, stageH: 800, contentW: 400, contentH: 300, cardW: 220 });
  assert.equal(small.min, LOD_NEAR_FROM, 'a small board can step back a little, but not shrink into a speck');
  const mid = zoomRange({ stageW: 1000, stageH: 700, contentW: 1600, contentH: 900, cardW: 220 });
  assert.ok(mid.min > FAR_MIN_K && mid.min < mid.fit);
});

test('the board never leaves the stage: smaller stays inside, larger leaves no gap past the margin', () => {
  const o = { stageW: 600, stageH: 400, contentW: 400, contentH: 300, marginX: 24, marginY: 24 };
  assert.deepEqual(clampView({ x: -900, y: 900, k: 0.5 }, o), { x: 24, y: 400 - 24 - 150, k: 0.5 });
  const big = { ...o, contentW: 4000, contentH: 3000 };
  assert.deepEqual(clampView({ x: 200, y: -99999, k: 1 }, big), { x: 24, y: 400 - 24 - 3000, k: 1 });
  // the room kept for the pinned row labels is outside the clamp's stage
  assert.equal(clampView({ x: 9999, y: 0, k: 1 }, { ...big, endInset: 180 }).x, 24);
  assert.equal(clampView({ x: -9999, y: 0, k: 1 }, { ...big, endInset: 180 }).x, 600 - 180 - 24 - 4000);
});

test('a first view with labels pinned at the start: a small board begins beside them, never in the middle of an empty band', () => {
  assert.equal(firstX(1000, 400, null), 300); // no labels: in the middle
  assert.equal(firstX(1000, 400, 50), 1000 - 50 - 16 - 400);
  assert.equal(firstX(360, 624, -40), 360 + 40 - 16 - 624); // the board's own margin is wider than the label: it runs off the stage
  assert.equal(firstX(360, 624, null), 360 - 16 - 624);
});

// ── a zoom without a pointer, and «متناسب‌سازی» (docs/decisions §۱۲۲) ──
import { TITLE_LEADING, fitZoom, isOnStage, nearestCard, OVERVIEW_FLOOR, zoomOnCard } from './canvasLod.ts';

test('the far level begins where a card no longer holds two lines of its title', () => {
  assert.equal(midLayout(LOD_FAR_BELOW, 120, false).lines, 2);
  assert.equal(midLayout(LOD_FAR_BELOW - 0.02, 120, false).lines, 1);
  assert.ok(OVERVIEW_FLOOR >= LOD_FAR_BELOW, 'the overview turns into its list before that');
});

test('zooming with a button never ends on bare board: from any view, out or in, a whole card is on the stage', () => {
  // an L: a tall column at the start edge and a few cards beside its top, the shape of a real thinking board
  const cards = [...Array.from({ length: 17 }, (_, i) => ({ x: 1500, y: 60 + i * 144, w: 220, h: 120 })), ...[40, 330, 620, 910].map((x) => ({ x, y: 60, w: 220, h: 120 }))];
  for (const [w, h] of [[650, 660], [358, 461], [470, 660]]) for (const k0 of [0.25, 0.36, 0.65, 1]) for (const x of [-1200, -400, 0, 60, 300]) for (const y of [-1800, -300, 16, 200]) {
    let v = { x, y, k: k0 };
    for (const f of [1.25, 1.25, 1.25, 1.25, 1.25, 1 / 1.25, 1 / 1.25]) {
      v = zoomOnCard(v, Math.min(1.25, Math.max(0.25, v.k * f)), { cards, w, h });
      const whole = cards.some((b) => v.x + b.x * v.k >= 0 && v.y + b.y * v.k >= 0 && v.x + (b.x + b.w) * v.k <= w && v.y + (b.y + b.h) * v.k <= h);
      assert.ok(whole, `${w}x${h} from ${k0} at ${x},${y}: no whole card at ${v.k}`);
    }
  }
});

test('a button zooms on the selected card when it is in sight, and around the middle when a card is there', () => {
  const a = { x: 0, y: 0, w: 220, h: 120 }, b = { x: 600, y: 0, w: 220, h: 120 };
  const on = (v: { x: number; y: number; k: number }, c: typeof a) => isOnStage(c, v, 800, 400);
  let v = { x: 0, y: 100, k: 0.5 };
  for (let i = 0; i < 4; i++) v = zoomOnCard(v, v.k * 1.25, { cards: [a, b], selected: [b], w: 800, h: 400 });
  assert.ok(on(v, b) && !on(v, a));
  // the middle (400, 200) is on card a: its point under the middle stays there
  const at = zoomOnCard({ x: 300, y: 150, k: 1 }, 1.25, { cards: [a, b], w: 800, h: 400 });
  assert.ok(Math.abs((400 - at.x) / 1.25 - 100) < 1e-9 && Math.abs((200 - at.y) / 1.25 - 50) < 1e-9);
  assert.equal(nearestCard([a, b], { x: 0, y: 0, k: 1 }, 700, 300), b);
});

test('a board read from its start edge stays at that start while a button zooms, until she moves away or picks a card', () => {
  // the overview on a phone: names pinned over the last 108 of 358 px, the first column beside them, an empty row between two others
  const w = 250, h = 505, width = 1700;
  const startX = (k: number) => w - 16 - (width - 230) * k;
  const cards = [40, 640, 784, 928].flatMap((y) => [{ x: 1250, y, w: 220, h: 120 }, { x: 1000, y, w: 220, h: 120 }]);
  let v = { x: startX(0.45), y: 16, k: 0.45 };
  for (const f of [1.25, 1.25, 1.25, 1.25, 1 / 1.25, 1 / 1.25]) {
    v = zoomOnCard(v, Math.min(1, v.k * f), { cards, w, h, startX });
    const first = cards.filter((b) => b.x === 1250 && v.x + b.x * v.k >= 0 && v.x + (b.x + b.w) * v.k <= w && v.y + b.y * v.k >= 0 && v.y + (b.y + b.h) * v.k <= h);
    assert.ok(first.length, `no whole card of the first column at ${v.k}`);
  }
  const moved = { x: startX(0.65) + 90, y: 16, k: 0.65 };
  assert.notEqual(Math.round(zoomOnCard(moved, 0.8, { cards, w, h, startX }).x), Math.round(startX(0.8)));
});

test('fit: the whole; the tail of what waits, or a whole that cannot be seen anyway, never costs the cards their names', () => {
  assert.equal(fitZoom({ stageW: 1000, stageH: 700, contentW: 500, contentH: 300 }), 1);
  assert.equal(fitZoom({ stageW: 1032, stageH: 732, contentW: 2000, contentH: 1000 }), 0.5);
  // seventeen things not arranged yet make the board tall; what she arranged fits with names
  assert.equal(fitZoom({ stageW: 650, stageH: 660, contentW: 1600, contentH: 2560, arrangedH: 520 }), LOD_FAR_BELOW);
  // arranged by hand and large: the whole, with one line of each name
  const big = fitZoom({ stageW: 1032, stageH: 732, contentW: 3500, contentH: 2300, arrangedH: 2300 });
  assert.ok(big > FAR_MIN_K && big < LOD_FAR_BELOW);
  // a phone and a board it cannot show whole even at the floor
  assert.equal(fitZoom({ stageW: 358, stageH: 461, contentW: 1700, contentH: 2560, arrangedH: 520 }), LOD_FAR_BELOW);
});
