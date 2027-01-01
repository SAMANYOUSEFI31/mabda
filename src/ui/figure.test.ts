/**
 * «طرح زنده» (docs/current/design/system/figures.md): a picture earns its place by the rule, so the rule is what is checked, not
 * how a drawing looks: it ends in time, it never shows a thought becoming knowledge by itself, lapis has one meaning, and only an
 * empty main place has one.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ACTS, Figure, type FigureName } from './Figure.tsx';
import { actAt } from './figureHand.ts';

const names = Object.keys(ACTS) as FigureName[];
const html = (name: FigureName) => renderToStaticMarkup(createElement(Figure, { name }));
const css = readFileSync('src/ui/tokens/generated/tokens.css', 'utf8');
const ms = (token: string) => Number(css.match(new RegExp(`--duration-${token}:\\s*(\\d+)ms`))![1]);
const count = (s: string, part: string) => s.split(part).length - 1;
const THOUGHT = 'M6 1.4 10.6 6 6 10.6 1.4 6z', TRUTH = 'M6 .6 11.4 6 6 11.4.6 6z';

test('a drawing moves for less than 5 seconds: longer automatic motion would need a pause button (WCAG 2.2.2)', () => {
  for (const name of names) assert.ok(Math.max(...ACTS[name].map((b) => b.at + b.takes)) * ms('write') <= 5000, name);
});

test('every drawing does something: it has a body that moves, and every mark the act makes has its place in the drawing', () => {
  for (const name of names) { assert.ok(count(html(name), 'data-body=') > 0, name); assert.equal(count(html(name), 'data-mark='), actAt(name, 0).marks.length, name); }
});

test('nothing in it turns from thought into knowledge: only the person does that; so a drawing has one of the two, never both, and a note, which is neither, has none', () => {
  for (const name of ['start', 'thinking'] as const) { assert.ok(count(html(name), THOUGHT) > 0, name); assert.equal(count(html(name), TRUTH), 0, name); }
  for (const name of ['basis', 'outputs'] as const) { assert.ok(count(html(name), TRUTH) > 0, name); assert.equal(count(html(name), THOUGHT), 0, name); }
  assert.equal(count(html('notes'), THOUGHT) + count(html('notes'), TRUTH), 0);
});

test('what it is written with says what the dot says: pencil where there is a thought, ink everywhere else', () => {
  for (const name of names) {
    const s = html(name), thought = s.includes(THOUGHT);
    assert.equal(s.includes('data-body="pencil"'), thought, name); assert.equal(s.includes('is-lead'), thought, name);
    assert.equal(s.includes('is-ink"'), !thought && name !== 'notes', `${name}: a thought is never in ink, and nothing is being written on a note`);
  }
});

test('lapis means «مبنا»: it is on every basis point and on nothing else', () => {
  for (const name of names) assert.equal(count(html(name), 'is-basis'), count(html(name), TRUTH), name);
  const rules = readFileSync('src/ui/components.css', 'utf8').split('\n').filter((l) => l.startsWith('.mb-figure') && l.includes('brand'));
  assert.equal(rules.length, 1); assert.match(rules[0], /\.is-basis/);
});

test('one line, one source: in the outputs drawing every line starts from its own basis point', () => {
  assert.equal(count(html('outputs'), 'is-basis'), ACTS.outputs.length - 1);
});
test('a point of the basis is there from the first frame and never leaves, also when a tap starts the work again', () => {
  for (const name of names) assert.doesNotMatch(html(name), /is-basis"[^>]*data-mark/, name);
});

test('it says nothing of its own to a screen reader', () => {
  for (const name of names) assert.match(html(name), /aria-hidden="true"/);
});

test('only the empty main places have one, and the end of a page, each its own whatever its view, never a filtered or finished list', () => {
  const uses: string[] = [], ends: string[] = [];
  const walk = (dir: string) => { for (const f of readdirSync(dir)) { const p = join(dir, f).replaceAll('\\', '/'); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.tsx') && !p.startsWith('src/ui/')) for (const m of readFileSync(p, 'utf8').matchAll(/<EmptyState\b[^>]*?\bfigure=(?:"(\w+)"|\{([^}]*)\})|<Figure\b|<PageEnd figure="(\w+)" whole=\{/g)) { if (m[3]) { ends.push(`${f}: ${m[3]}`); continue; } assert.ok(m[1] || m[2], `${p}: a bare <Figure>; it belongs to an EmptyState`); assert.doesNotMatch(m[0], /kind=/, p); uses.push(`${p.split('/').at(-1)}: ${m[1] ?? m[2]}`); } } };
  walk('src');
  assert.deepEqual(uses.sort(), [
    'AssetLibrary.tsx: outputs', 'BasisEmpty.tsx: basis', 'ContextCanvas.tsx: thinking', 'HomePage.tsx: start', 'NotesView.tsx: notes', 'ThinkingSpace.tsx: thinking',
  ], 'a new place: hold it to the conditions of figures.md first');
  assert.deepEqual(ends.sort(), ['AssetLibrary.tsx: outputs', 'KnowledgePage.tsx: basis', 'NotesView.tsx: notes', 'ThinkingSpace.tsx: thinking'], 'the end of a page: each place its own, the home none');
});

test('an empty place says what is true whenever it is empty: she may have written here and moved or archived it all, so never «هنوز»', () => {
  const titles: string[] = [];
  const walk = (dir: string) => { for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.tsx')) for (const m of readFileSync(p, 'utf8').matchAll(/<EmptyState\s+figure=(?:"(\w+)"|\{[^}]*\})\s+title="([^"]+)"/g)) titles.push(m[2]); } };
  walk('src');
  assert.equal(titles.length, 6);
  for (const t of titles) assert.doesNotMatch(t, /هنوز/);
});
