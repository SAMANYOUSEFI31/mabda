/** Views load ahead while the app is idle (src/app/lazy.tsx `warmChunks`), also where the browser cannot say that it is idle: Safari, so every iPhone. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { lazyNamed, warmChunks } from '../src/app/lazy';

test('with no idle callback every view is ahead of her within seconds, and none before the first screen has settled', async (t) => {
  let loaded = 0; const VIEWS = 14;
  for (let i = 0; i < VIEWS; i++) lazyNamed(async () => { loaded++; return { View: () => null }; }, 'View', { warm: true });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  Object.assign(globalThis, { window: { setTimeout } }); t.after(() => { delete (globalThis as { window?: unknown }).window; });
  const pass = async (ms: number) => { for (let at = 0; at < ms; at += 50) { t.mock.timers.tick(50); await new Promise((r) => setImmediate(r)); } };
  warmChunks();
  await pass(1000); assert.equal(loaded, 0, 'it took the network from the first screen');
  await pass(2000); assert.equal(loaded, VIEWS);
});
