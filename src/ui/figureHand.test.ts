/** A hand on a living figure (docs/current/design/system/figures.md «زیر دست») only chooses a moment of the scene, so what it shows is always a frame the scene has. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { ACTS, Figure, type FigureName } from './Figure.tsx';
import { GRIP, HAND, LIFT, milliseconds, momentOf, remaining } from './figureHand.ts';

const names = Object.keys(GRIP) as FigureName[];
const css = readFileSync('src/ui/components.css', 'utf8');

test('the instrument a hand holds is a beat of the drawing, with the same way and the same curve', () => {
  for (const name of names) {
    const { at, takes, way } = GRIP[name], html = renderToStaticMarkup(createElement(Figure, { name }));
    assert.ok(ACTS[name].some((b) => b.at === at && b.takes === takes), name);
    if (name === 'start') assert.match(html, new RegExp(`--x:${way}px`));
    if (name === 'basis') assert.match(html, new RegExp(`--turn:${way}deg`));
    if (name === 'thinking') assert.ok(Math.abs(Math.hypot(18, 44) - way) < 0.1 && html.includes('--x:-18px;--y:-44px'));
  }
  const step = css.match(/@keyframes mb-fig-step\{.*/)![0];
  for (const [share, distance] of GRIP.outputs.stops!) if (distance) assert.ok(step.includes(`-${distance}px`) && (share === 0 || step.includes(`${Math.round(share * 100)}%`)), `${share}`);
  assert.match(readFileSync('src/ui/tokens/generated/tokens.css', 'utf8'), new RegExp(`--ease-hand: cubic-bezier\\(${HAND.join(', ')}\\)`));
});

test('from any place on its way there is one moment, and that moment puts it there', () => {
  for (const name of names) {
    const { at, takes, way } = GRIP[name];
    for (const d of [0.5, LIFT, way / 3, way / 2, way * 0.9]) assert.ok(Math.abs(remaining(name, (momentOf(name, d) - at) / takes) - d) < 0.05, `${name} ${d}`);
    assert.equal(momentOf(name, 0), at + takes); assert.equal(momentOf(name, -5), at + takes);
    assert.ok(momentOf(name, way + 50) >= at);
  }
});

test('a duration reads the same however the build writes it', () => { for (const t of ['1000ms', ' 1000ms', '1s', '1.0s']) assert.equal(milliseconds(t), 1000, t); });
