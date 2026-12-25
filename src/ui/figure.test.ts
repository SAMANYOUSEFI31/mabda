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

const names = Object.keys(ACTS) as FigureName[];
const html = (name: FigureName) => renderToStaticMarkup(createElement(Figure, { name }));
const css = readFileSync('src/ui/tokens/generated/tokens.css', 'utf8');
const ms = (token: string) => Number(css.match(new RegExp(`--duration-${token}:\\s*(\\d+)ms`))![1]);
const count = (s: string, part: string) => s.split(part).length - 1;
const THOUGHT = 'M6 1.4 10.6 6 6 10.6 1.4 6z', TRUTH = 'M6 .6 11.4 6 6 11.4.6 6z';

test('a drawing moves for less than 5 seconds: longer automatic motion would need a pause button (WCAG 2.2.2)', () => {
  for (const name of names) assert.ok(Math.max(...ACTS[name].map((b) => b.at + b.takes)) * ms('write') <= 5000, name);
});

test('every drawing does something: it has a moving part, and all its beats are used', () => {
  for (const name of names) {
    const used = [...html(name).matchAll(/--at:([\d.]+);--takes:([\d.]+)/g)].map((m) => `${m[1]}/${m[2]}`);
    for (const b of ACTS[name]) assert.ok(used.includes(`${b.at}/${b.takes}`), `${name}: ${b.at}`);
  }
});

test('nothing in it turns from thought into knowledge: only the person does that; so a drawing has one of the two, never both', () => {
  for (const name of ['start', 'thinking'] as const) { assert.ok(count(html(name), THOUGHT) > 0, name); assert.equal(count(html(name), TRUTH), 0, name); }
  for (const name of ['basis', 'outputs'] as const) { assert.ok(count(html(name), TRUTH) > 0, name); assert.equal(count(html(name), THOUGHT), 0, name); }
});

test('lapis means «مبنا»: it is on every basis point and on nothing else', () => {
  for (const name of names) assert.equal(count(html(name), 'is-basis'), count(html(name), TRUTH), name);
  const rules = readFileSync('src/ui/components.css', 'utf8').split('\n').filter((l) => l.startsWith('.mb-figure') && l.includes('brand'));
  assert.equal(rules.length, 1); assert.match(rules[0], /\.is-basis/);
});

test('one line, one source: in the outputs drawing every line has its basis point, and starts after it lands', () => {
  const [, ...beats] = ACTS.outputs;
  assert.equal(beats.length % 2, 0);
  for (let i = 0; i < beats.length; i += 2) assert.ok(beats[i].at < beats[i + 1].at);
});

test('it says nothing of its own to a screen reader', () => {
  for (const name of names) assert.match(html(name), /aria-hidden="true"/);
});

test('only the empty main places have one, each its own whatever its view, never a filtered or finished list', () => {
  const uses: string[] = [];
  const walk = (dir: string) => { for (const f of readdirSync(dir)) { const p = join(dir, f).replaceAll('\\', '/'); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.tsx') && !p.startsWith('src/ui/')) for (const m of readFileSync(p, 'utf8').matchAll(/<EmptyState\b[^>]*?\bfigure=(?:"(\w+)"|\{([^}]*)\})|<Figure\b/g)) { assert.ok(m[1] || m[2], `${p}: a bare <Figure>; it belongs to an EmptyState`); assert.doesNotMatch(m[0], /kind=/, p); uses.push(`${p.split('/').at(-1)}: ${m[1] ?? m[2]}`); } } };
  walk('src');
  assert.deepEqual(uses.sort(), [
    'AssetLibrary.tsx: outputs', "ContextCanvas.tsx: mode === 'thinking' ? 'thinking' : 'basis'", 'HomePage.tsx: start', 'KnowledgePage.tsx: basis', 'ThinkingSpace.tsx: thinking',
  ], 'a new place: hold it to the conditions of figures.md first');
});

test('an empty place says what is true whenever it is empty: she may have written here and moved or archived it all, so never «هنوز»', () => {
  const titles: string[] = [];
  const walk = (dir: string) => { for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.tsx')) for (const m of readFileSync(p, 'utf8').matchAll(/<EmptyState\s+figure=(?:"(\w+)"|\{[^}]*\})\s+title="([^"]+)"/g)) titles.push(m[2]); } };
  walk('src');
  assert.equal(titles.length, 5);
  for (const t of titles) assert.doesNotMatch(t, /هنوز/);
});
