/** The same act sent again after a lost answer happens once (server/db/onceOnly.ts; docs/decisions §۱۳۵). */
import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { ACT_HEADER, ACT_LIFE_MS } from '../../src/core/requestOutcome.ts';
import { createApp } from '../app.ts';
import type { AiService } from '../ai/service.ts';
import { openDatabase } from './database.ts';
import { AnswerStore } from './onceOnly.ts';

const W = '/workspaces/ws_studio';
async function boot(ai: Partial<Record<keyof AiService, unknown>> = {}) {
  const db = openDatabase(':memory:');
  const { app, repo } = createApp(db, { service: ai as unknown as AiService });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const call = async (method: string, path: string, body?: unknown, key?: string) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(key ? { [ACT_HEADER]: key } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, json: await r.json() as any };
  };
  await call('POST', '/bootstrap', {});
  const titled = (title: string) => repo.listObjects({ userId: 'local', workspaceId: 'ws_studio' }).filter((o) => o.title === title);
  return { db, repo, call, titled, close: () => { server.closeAllConnections(); server.close(); db.close(); } };
}
const fact = (title: string) => ({ type: 'Fact', status: 'Confirmed', provenance: 'User Input', title, content: 'متن', nodeId: 'business' });

test('A05: stored, the answer lost, pressed again: one item, and the answer she missed', async () => {
  const t = await boot();
  try {
    const first = await t.call('POST', `${W}/objects`, fact('یک بار'), 'act_00000001');
    const again = await t.call('POST', `${W}/objects`, fact('یک بار'), 'act_00000001');
    assert.equal(again.status, 200);
    assert.deepEqual(again.json, first.json);
    assert.equal(t.titled('یک بار').length, 1);
    // another act with the same words is another act
    await t.call('POST', `${W}/objects`, fact('یک بار'), 'act_00000002');
    assert.equal(t.titled('یک بار').length, 2);
  } finally { t.close(); }
});

test('A05: an edit whose answer was lost is not answered with «changed elsewhere» by its own first copy', async () => {
  const t = await boot();
  try {
    const o = (await t.call('POST', `${W}/objects`, fact('ویرایش'))).json.object;
    const edit = { content: 'متن تازه', expectedUpdatedAt: o.updatedAt };
    await t.call('PATCH', `${W}/objects/${o.id}`, edit, 'act_edit0001');
    assert.equal((await t.call('PATCH', `${W}/objects/${o.id}`, edit)).status, 409, 'without a key it is a stranger');
    const again = await t.call('PATCH', `${W}/objects/${o.id}`, edit, 'act_edit0001');
    assert.equal(again.status, 200);
    assert.equal(again.json.object.content, 'متن تازه');
  } finally { t.close(); }
});

test('an act that failed is not kept: the same key does it now', async () => {
  const t = await boot();
  try {
    assert.equal((await t.call('POST', `${W}/objects`, { ...fact('x'), nodeId: 'no-such-section' }, 'act_fail0001')).status >= 400, true);
    assert.equal((await t.call('POST', `${W}/objects`, fact('حالا شد'), 'act_fail0001')).status, 200);
    assert.equal(t.titled('حالا شد').length, 1);
  } finally { t.close(); }
});

test('sent again while the first is still running: it waits for that one and gets its answer', async () => {
  let asked = 0;
  const t = await boot({ extract: async () => { asked++; await new Promise((r) => setTimeout(r, 150)); return { objects: [{ type: 'Fact', title: 'از مدل', content: 'c', nodeId: 'business' }], usage: { stages: [], totals: { inputTokens: 1, cachedTokens: 0, outputTokens: 1, thinkingTokens: 0, costUsd: 0 } }, truncated: false, summary: 's' }; } });
  try {
    const go = () => t.call('POST', `${W}/memory/import`, { text: 'چیزی', sourceLabel: 'Claude' }, 'act_slow0001');
    const [a, b] = await Promise.all([go(), go()]);
    assert.equal(a.status, 200);
    assert.deepEqual(b, a);
    assert.equal(asked, 1);
    assert.equal(t.titled('از مدل').length, 1);
  } finally { t.close(); }
});

test('the answers kept: their life, their room, one never pushing the rest out, and none left after an erase', async () => {
  let now = 0;
  const s = new AnswerStore(400, ACT_LIFE_MS, () => now);
  s.put('a 1', 200, 'x'.repeat(40)); s.put('b 1', 200, 'y'.repeat(40));
  assert.equal(s.get('a 1')!.body.length, 40);
  s.put('b 2', 200, 'z'.repeat(1000));
  assert.equal(s.get('b 2'), undefined, 'too big to keep'); assert.equal(s.size, 2);
  for (let i = 0; i < 9; i++) s.put(`c ${i}`, 200, 'w'.repeat(40));
  assert.equal(s.get('a 1'), undefined, 'the oldest goes first'); assert.ok(s.size <= 5);
  s.forget('c'); assert.equal(s.size, 0);
  s.put('a 1', 200, 'x'); now = ACT_LIFE_MS;
  assert.equal(s.get('a 1'), undefined);

  const t = await boot();
  try {
    const o = (await t.call('POST', `${W}/objects`, fact('رفتنی'), 'act_gone0001')).json.object;
    await t.call('PATCH', `${W}/objects/${o.id}`, { status: 'Archived' });
    const seen = (await t.call('GET', `${W}/objects/${o.id}/purge-impact`)).json.impact.seen;
    assert.equal((await t.call('DELETE', `${W}/objects/${o.id}/permanent`, { confirm: true, seen })).status, 200);
    const after = await t.call('POST', `${W}/objects`, fact('چیز دیگر'), 'act_gone0001');
    assert.equal(after.json.object.title, 'چیز دیگر', 'the kept answer with the erased words is gone');
  } finally { t.close(); }
});
