import test from 'node:test';
import assert from 'node:assert/strict';
import { anyUnsent, see, sendAdd, sendAgain, takeBack, unsentNow } from './unsentAdds.ts';
import { refusedForGood } from '../core/notStored.ts';
import type { Run } from './unsentAdds.ts';

const add = { wid: 'w', kind: 'note' as const, nodeId: 'n', text: 'یادداشت یک' };
const settle = () => new Promise((r) => setTimeout(r));
const no = (outcome: 'refused' | 'unknown' | 'stored', why = ''): Run => async (tell) => { tell({ outcome, why }); return false; };

test('sent is not stored: her words are held until the server says so, then they go', async () => {
  let answer = (_: boolean) => {}; let stored = 0;
  const done = sendAdd(add, () => new Promise((r) => { answer = r; }), () => { stored++; });
  assert.equal(anyUnsent(), true); assert.equal(unsentNow()[0].state, 'sending');
  answer(true); await done; assert.equal(anyUnsent(), false); assert.equal(stored, 1);
});

test('the ones that were not stored stand with their own words; one «دوباره» sends each as the very same act', async () => {
  const asked: string[] = []; let ok = false; const run = (t: string): Run => async (tell) => { asked.push(t); if (t === 'دو' || ok) return true; tell({ outcome: 'refused', why: 'وصل نشد' }); return false; };
  await Promise.all(['یک', 'دو', 'سه'].map((text) => sendAdd({ ...add, text }, run(text))));
  assert.deepEqual(unsentNow().map((u) => [u.text, u.state, u.why]), [['یک', 'refused', 'وصل نشد'], ['سه', 'refused', 'وصل نشد']]);
  ok = true; sendAgain(unsentNow().map((u) => u.id)); assert.deepEqual(unsentNow().map((u) => [u.state, u.busy]), [['refused', true], ['refused', true]], 'they leave the place while being asked again');
  await settle(); assert.deepEqual(asked, ['یک', 'دو', 'سه', 'یک', 'سه']); assert.equal(anyUnsent(), false);
});

test('no answer is not a refusal: it is held as unknown and cannot go back to be changed (it could become two)', async () => {
  await sendAdd(add, no('unknown')); const { id, state } = unsentNow()[0]; assert.equal(state, 'unknown');
  takeBack(id); assert.equal(unsentNow().length, 1);
  sendAgain([id]); await settle(); assert.equal(unsentNow()[0].state, 'unknown');
});

test('«it was stored the first time» is stored', async () => {
  const before = unsentNow().length; let stored = 0; await sendAdd(add, no('stored'), () => { stored++; });
  assert.equal(unsentNow().length, before); assert.equal(stored, 1);
});

test('a throw is a failure, not a loss; one on its way cannot be taken back; one in sight is known to be', async () => {
  const done = sendAdd(add, async () => { throw new Error('x'); }); const { id } = unsentNow().at(-1)!; const mine = () => unsentNow().find((u) => u.id === id);
  takeBack(id); assert.ok(mine()); await done; assert.equal(mine()!.state, 'refused');
  const leave = see(id); assert.equal(mine()!.seen, true); leave(); assert.equal(mine()!.seen, false);
  takeBack(id); assert.equal(mine(), undefined);
});

test('what would be refused every time is not sent again: only back to the box', async () => {
  let asked = 0; await sendAdd({ ...add, text: 'بلند' }, async (tell) => { asked++; tell({ outcome: 'refused', why: 'بلند است', never: true }); return false; });
  const { id, never } = unsentNow().at(-1)!; assert.equal(never, true);
  sendAgain([id]); await settle(); assert.equal(asked, 1); takeBack(id); assert.ok(!unsentNow().some((u) => u.id === id));
  assert.deepEqual([400, 404, 413, 422, 401, 403, 409, 429, 500, 0].filter(refusedForGood), [400, 404, 413, 422]);
});
