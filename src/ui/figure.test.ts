/**
 * «طرح زنده» (docs/current/design/system/figures.md): a picture earns its place by the rule, so the rule is what is checked, not
 * how a word looks: it ends in time, it is a whole word, it never shows a thought becoming knowledge by itself, and only an empty
 * main place has one.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Figure, STATE, timing, type FigureName } from './Figure.tsx';
import { WORDS } from './figureWords.ts';

const names = Object.keys(WORDS) as FigureName[];
const html = (name: FigureName) => renderToStaticMarkup(createElement(Figure, { name }));
const css = readFileSync('src/ui/tokens/generated/tokens.css', 'utf8');
const ms = (token: string) => Number(css.match(new RegExp(`--duration-${token}:\\s*(\\d+)ms`))![1]);

test('a word is written within 5 seconds: longer automatic motion would need a pause button (WCAG 2.2.2)', () => {
  for (const name of names) {
    const { ink, dots } = timing(name);
    const end = Math.max(...ink.map((s) => (s.at + s.share) * ms('write')), ...dots.map((at) => at * ms('write') + ms('slow')));
    assert.ok(end <= 5000, `${name}: ${end}`);
  }
});

test('one hand: every piece has the same speed, one after the other, and the dots come last', () => {
  for (const name of names) {
    const { ink, dots } = timing(name);
    ink.forEach((s, i) => { if (i) assert.ok(s.at >= ink[i - 1].at + ink[i - 1].share, `${name}: two pens at once`); });
    const speeds = ink.map((s, i) => WORDS[name].strokes[i].length / s.share);
    assert.ok(Math.max(...speeds) - Math.min(...speeds) < 1, name);
    const last = ink[ink.length - 1]; assert.ok(Math.min(...dots) >= last.at + last.share, name);
  }
});

test('the word is whole: every dot of its letters is there', () => {
  const DOTS: Record<string, number> = { 'ب': 1, 'پ': 3, 'ت': 2, 'ث': 3, 'ج': 1, 'چ': 3, 'خ': 1, 'ذ': 1, 'ز': 1, 'ژ': 3, 'ش': 3, 'ض': 1, 'ظ': 1, 'غ': 1, 'ف': 1, 'ق': 2, 'ن': 1, 'ی': 2 };
  for (const name of names) {
    const w = WORDS[name];
    // «ی» has its two dots only where it joins the next letter
    const want = [...w.word].reduce((sum, c, i, all) => sum + (c === 'ی' && (i === all.length - 1 || all[i + 1] === ' ') ? 0 : DOTS[c] ?? 0), 0);
    assert.equal(w.dots.length, want, w.word);
    for (const [x, y, r] of w.dots) assert.ok(x - r >= -1 && x + r <= w.w + 1 && y - r >= -1 && y + r <= w.h + 1, w.word);
  }
});

test('nothing in it turns from thought into knowledge: only the person does that', () => {
  assert.deepEqual(STATE, { start: 'thought', thinking: 'thought', basis: 'truth' });
  const shape = { thought: 'M6 1.4 10.6 6 6 10.6 1.4 6z', truth: 'M6 .6 11.4 6 6 11.4.6 6z' };
  for (const name of names) {
    const other = STATE[name] === 'truth' ? 'thought' : 'truth';
    assert.equal(html(name).split(shape[STATE[name]]).length - 1, WORDS[name].dots.length, name);
    assert.ok(!html(name).includes(shape[other]), name);
  }
});

test('it says nothing of its own to a screen reader, and has no brand colour', () => {
  for (const name of names) assert.match(html(name), /aria-hidden="true"/);
  assert.doesNotMatch(readFileSync('src/ui/components.css', 'utf8').split('\n').filter((l) => l.includes('mb-figure')).join('\n'), /brand/);
});

test('only the empty main places have one, each its own, never a filtered or finished list', () => {
  const uses: string[] = [];
  const walk = (dir: string) => { for (const f of readdirSync(dir)) { const p = join(dir, f).replaceAll('\\', '/'); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.tsx') && !p.startsWith('src/ui/')) for (const m of readFileSync(p, 'utf8').matchAll(/<EmptyState\b[^>]*?\bfigure="(\w+)"|<Figure\b/g)) { assert.ok(m[1], `${p}: a bare <Figure>; it belongs to an EmptyState`); assert.doesNotMatch(m[0], /kind=/, p); uses.push(m[1]); } } };
  walk('src');
  assert.deepEqual(uses.sort(), [...names].sort(), 'a new place: hold it to the conditions of figures.md first');
});
