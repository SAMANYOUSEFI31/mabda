/**
 * «طرح زنده» (docs/current/design/system/figures.md): a picture earns its place by the rule, so the rule is what is checked, not
 * how a scene looks: it ends in time, it stays in its frame, it shows nothing the product does not do, and only an empty main
 * place has one.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Figure, SCENES, VIEW, type FigureName } from './Figure.tsx';
import { reed, bowl } from './reed.ts';

const names = Object.keys(SCENES) as FigureName[];
const html = (name: FigureName) => renderToStaticMarkup(createElement(Figure, { name }));
const css = readFileSync('src/ui/tokens/generated/tokens.css', 'utf8');
const ms = (token: string) => Number(css.match(new RegExp(`--duration-${token}:\\s*(\\d+)ms`))![1]);

test('a scene ends within 5 seconds: longer automatic motion would need a pause button (WCAG 2.2.2)', () => {
  for (const name of names) {
    const beats = SCENES[name].strokes.flatMap((s) => [s.at, s.dot?.at ?? 0, s.dot?.sure ?? 0]);
    const longest = Math.max(ms('write'), ms('slow'), 3 * ms('beat'));
    assert.ok(Math.max(...beats) * ms('beat') + longest <= 5000, name);
  }
});

test('all the ink stays in the frame, and starts at its right edge like the words under it', () => {
  for (const name of names) {
    const pts = SCENES[name].strokes.flatMap((s) => [...reed(s.way, s.nib).matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]));
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    assert.ok(Math.min(...xs) >= 0 && Math.max(...xs) <= VIEW.w && Math.min(...ys) >= 0 && Math.max(...ys) <= VIEW.h, `${name}: ${[Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]}`);
    assert.ok(VIEW.w - Math.max(...xs) <= 8, `${name}: ${VIEW.w - Math.max(...xs)} from the start edge`);
  }
});

test('a dot comes after its stroke starts, and is hollow before it is sure; a thought is never sure', () => {
  for (const name of names) for (const { at, dot } of SCENES[name].strokes) {
    if (!dot) continue;
    if (!dot.from) assert.ok(dot.at > at, name);
    if (dot.sure !== undefined) assert.ok(dot.sure >= dot.at, name);
    if (name === 'thinking') assert.equal(dot.sure, undefined);
  }
});

test('every line on the leaf comes from something sure: its dot leaves a filled dot that is already there', () => {
  const s = SCENES.outputs.strokes;
  const sources = s.filter((x) => !x.dot!.from).map((x) => x.dot!);
  const lines = s.filter((x) => x.dot!.from);
  assert.ok(lines.length > 0);
  for (const { at, dot } of lines) {
    const from = sources.find((d) => d.x === dot!.from![0] && d.y === dot!.from![1]);
    assert.ok(from && from.sure! < dot!.at, 'a line with no source, or before its source is sure');
    assert.ok(dot!.at < at, 'the line is written after what it rests on arrives');
  }
});

test('it says nothing of its own to a screen reader, and has no brand colour', () => {
  for (const name of names) assert.match(html(name), /aria-hidden="true"/);
  assert.doesNotMatch(readFileSync('src/ui/components.css', 'utf8').split('\n').filter((l) => l.includes('mb-figure')).join('\n'), /brand/);
});

test('one pen: where the hand crosses the nib the stroke is thicker than at its landing', () => {
  const pts = [...reed(bowl(200), 20).matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  const half = pts.length / 2;
  const thick = (i: number) => Math.hypot(pts[i][0] - pts[pts.length - 1 - i][0], pts[i][1] - pts[pts.length - 1 - i][1]);
  assert.ok(thick(Math.floor(half / 2)) > 2 * thick(0));
});

test('only the empty main places have one, each its own, never a filtered or finished list', () => {
  const uses: [string, string][] = [];
  const walk = (dir: string) => { for (const f of readdirSync(dir)) { const p = join(dir, f).replaceAll('\\', '/'); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.tsx') && !p.startsWith('src/ui/')) for (const m of readFileSync(p, 'utf8').matchAll(/<EmptyState\b[^>]*?\bfigure="(\w+)"|<Figure\b/g)) { assert.ok(m[1], `${p}: a bare <Figure>; it belongs to an EmptyState`); assert.doesNotMatch(m[0], /kind=/, p); uses.push([m[1], p]); } } };
  walk('src');
  assert.deepEqual(uses.map((u) => u[0]).sort(), [...names].sort(), 'a new place: hold it to the three conditions of figures.md first');
});
