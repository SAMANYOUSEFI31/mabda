/** The first walk (src/components/shell/WelcomeTour.tsx) teaches the places she will see: one left out is a model with a hole in it. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DESTINATION_FA } from '../src/components/shell/destinations';
import { WELCOME_STEPS } from '../src/components/shell/WelcomeTour';

test('the walk names every destination but «خانه», where she is standing', () => {
  const said = WELCOME_STEPS.map((s) => `${s.title} ${s.body}`).join('\n');
  const { home: _here, ...places } = DESTINATION_FA;
  assert.deepEqual(Object.values(places).filter((name) => !said.includes(name)), []);
});

test('a stop is one sentence (content.md «گشت شروع»)', () => {
  assert.deepEqual(WELCOME_STEPS.filter((s) => s.body.match(/[.؟!]/g)?.length !== 1).map((s) => s.title), []);
});
