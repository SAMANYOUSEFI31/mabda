/** A living figure under a hand (docs/current/design/system/figures.md «زیر دست»): the rules of the desk, apart from the browser. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ACTS, Figure, VIEW, type FigureName } from './Figure.tsx';
import { readFileSync } from 'node:fs';
import { DESK, LEAF, LIFE, STIRS, actAt, arcPath, milliseconds, touched, trail, turnOf, yielding, type Pose } from './figureHand.ts';

const names = Object.keys(DESK) as FigureName[];
const still = (name: FigureName): Record<string, Pose> => Object.fromEntries(DESK[name].map((b) => [b.id, { x: 0, y: 0, r: 0 }]));

test('every body of the desk is in its drawing, and nothing else in it moves', () => {
  for (const name of names) {
    const drawn = [...renderToStaticMarkup(createElement(Figure, { name })).matchAll(/data-body="(\w+)"/g)].map((m) => m[1]);
    assert.deepEqual(drawn.sort(), DESK[name].map((b) => b.id).sort(), name);
  }
});

test('the act ends on the drawing itself, and goes there without a leap', () => {
  for (const name of names) {
    const end = Math.max(...ACTS[name].map((b) => b.at + b.takes)), last = actAt(name, end);
    for (const p of Object.values(last.poses)) for (const v of [p.x, p.y, p.r]) assert.ok(Math.abs(v) < 1e-6, name);
    assert.ok(last.marks.every((m) => m > 0.999), name);
    for (let t = 0; t < end; t += 1 / 60) { const a = actAt(name, t).poses, b = actAt(name, t + 1 / 60).poses; for (const id in a) assert.ok(Math.hypot(a[id].x - b[id].x, a[id].y - b[id].y, a[id].r - b[id].r) < 10, `${name} ${id} at ${t}`); }
  }
});

test('the hand takes what it touches: the sheet on top, an instrument by any part of it, and nothing where the paper is empty', () => {
  assert.equal(touched(DESK.thinking, still('thinking'), { x: 60, y: 80 }, 0)?.id, 'mid');
  assert.equal(touched(DESK.thinking, still('thinking'), { x: 230, y: 60 }, 0)?.id, 'first');
  assert.equal(touched(DESK.thinking, still('thinking'), { x: 200, y: 189 }, 0)?.id, 'pencil');
  assert.equal(touched(DESK.start, still('start'), { x: 170, y: 130 }, 0)?.id, 'pencil'); assert.equal(touched(DESK.notes, still('notes'), { x: 146, y: 130 }, 0)?.id, 'front');
  for (const p of [{ x: 40, y: -26 }, { x: 113, y: -71 }, { x: 64, y: 45 }]) assert.equal(touched(DESK.basis, still('basis'), p, 0)?.id, 'compass');
  assert.equal(touched(DESK.basis, still('basis'), { x: -60, y: 20 }, 10), undefined);
  assert.equal(touched(DESK.basis, { compass: { x: 0, y: 0, r: 180 } }, { x: -113, y: 71 }, 0)?.id, 'compass', 'where it is now, not where it was');
});

test('the compass turns by exactly the angle of the hand, all the way round, and does not leap at its own point', () => {
  const at = (deg: number, r = 90) => ({ x: r * Math.cos(deg * Math.PI / 180), y: r * Math.sin(deg * Math.PI / 180) });
  let sum = 0; for (let d = 0; d < 720; d += 10) sum += turnOf(at(d), at(d + 10));
  assert.ok(Math.abs(sum - 720) < 1e-6);
  for (let x = -30; x < 30; x += 2) assert.ok(Math.abs(turnOf({ x, y: 1 }, { x: x + 2, y: 1 })) < 12, `${x}`);
});

test('there is no wall on the paper: every point a pencil can write on is inside the drawing, where a hand may take it', () => {
  const inside = (name: FigureName, x: number, y: number) => { const v = VIEW[name]; return x >= v.x && x <= v.x + v.w && y >= v.y && y <= v.y + v.h; };
  for (const b of DESK.thinking) if (b.way === 'free') for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) assert.ok(inside('thinking', b.about.x + x * (LEAF.w - 8), b.about.y + y * (LEAF.h - 8)), b.id);
  // off its desk a thing comes back; so the desk itself is inside the paper, or it would never rest
  for (const name of names) for (const b of DESK[name]) if (b.way === 'held' || b.way === 'free') { const [x1, y1, x2, y2] = b.room; assert.ok(inside(name, b.about.x + x1, b.about.y + y1) && inside(name, b.about.x + x2, b.about.y + y2), `${name} ${b.id}`); }
});

test('a sheet pulled at its corner turns until its middle is behind the hand; pulled by its middle it does not turn', () => {
  assert.equal(trail({ x: 0, y: 0 }, { x: 5, y: 3 }), 0);
  let arm = { x: 0, y: -40 }; for (let i = 0; i < 400; i++) { const r = trail(arm, { x: 3, y: 0 }) * Math.PI / 180; arm = { x: arm.x * Math.cos(r) - arm.y * Math.sin(r), y: arm.x * Math.sin(r) + arm.y * Math.cos(r) }; }
  assert.ok(arm.x > 39, `the hand leads: ${JSON.stringify(arm)}`);
});

test('past the edge it gives way less and less, and never far', () => {
  assert.equal(yielding(5, 0, 10), 5);
  assert.ok(yielding(30, 0, 10) < 30 && yielding(30, 0, 10) > 10); assert.ok(yielding(9999, 0, 10) < 41); assert.ok(yielding(-9999, 0, 10) > -31);
});

test('what the lead has gone over is one arc, up to the whole circle', () => {
  assert.equal(arcPath(0, 0), ''); assert.match(arcPath(0, 200), / 0 1 1 /); assert.equal(arcPath(-300, 75).match(/A/g)!.length, 2);
});

test('life at rest ends by itself: a few short stirs, never an endless motion beside words (WCAG 2.2.2)', () => { assert.ok(LIFE.empty.stirs <= 3 && STIRS.every >= 5000); });

test('one drawing, two places (§۱۴۵): under her own words it never stirs by itself, and a finger that scrolls is the page\'s; nothing else differs', () => {
  assert.deepEqual(LIFE.end, { stirs: 0, scrolls: true }); assert.deepEqual(LIFE.empty, { stirs: 3, scrolls: false });
  assert.doesNotMatch(readFileSync('src/ui/components.css', 'utf8').match(/\.mb-page-end[^}]*\}/g)!.join(''), /pointer-events/, 'a drawing that looks like the one in an empty place answers like it');
});

test('a duration reads the same however the build writes it', () => { for (const t of ['1000ms', ' 1000ms', '1s', '1.0s']) assert.equal(milliseconds(t), 1000, t); });
