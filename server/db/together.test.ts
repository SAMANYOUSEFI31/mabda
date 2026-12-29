/** Several acts under one press (docs/decisions §۱۵۴): all or none, each under its own checks, once however often it is sent. */
import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../app.ts';
import type { AiService } from '../ai/service.ts';
import { LIMITS, objectLimitMessage, storageLimitMessage } from '../../src/core/limits.ts';
import { ACT_HEADER } from '../../src/core/requestOutcome.ts';
import { CHANGED_HEADER } from '../../src/core/changeLogView.ts';
import { openDatabase } from './database.ts';
import { dump } from './faultyDb.ts';
import { createDataRouter } from './routes.ts';
import { Repo } from './repo.ts';
import { JOINS } from './writeBoundary.ts';

const W = '/workspaces/ws_studio';
const S = { userId: 'local', workspaceId: 'ws_studio' };
const fact = (title: string, extra: Record<string, unknown> = {}) => ({ type: 'Fact', status: 'Proposed', provenance: 'User Input', title, content: `متن ${title}`, nodeId: 'business', ...extra });

async function boot() {
  const db = openDatabase(':memory:');
  const { app, repo } = createApp(db, { service: {} as AiService });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const call = async (method: string, path: string, body?: unknown, more: Record<string, string> = {}) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-mabda-kinds': '2', [CHANGED_HEADER]: '1', ...more }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, json: await r.json() as any };
  };
  await call('POST', '/bootstrap', {});
  const together = (acts: unknown[], more?: Record<string, string>) => call('POST', `${W}/together`, { acts }, more);
  return { db, repo, call, together, close: () => { server.close(); db.close(); } };
}

test('one of twenty that cannot be stored leaves none of them, and the answer says which', async () => {
  const t = await boot();
  try {
    const items = Array.from({ length: 20 }, (_, i) => t.repo.createObject(S, fact(`پیشنهاد ${i}`) as never));
    const acts = items.map((o) => ({ method: 'PATCH', path: `/objects/${o.id}`, body: { status: 'Confirmed', expectedUpdatedAt: i17(o) } }));
    function i17(o: { id: string; updatedAt: string }) { return o.id === items[17].id ? '2020-01-01T00:00:00.000Z' : o.updatedAt; }
    const before = dump(t.db);
    const bad = await t.together(acts);
    assert.equal(bad.status, 409);
    assert.equal(bad.json.error.act, 17);
    assert.deepEqual(dump(t.db), before);
    acts[17].body.expectedUpdatedAt = items[17].updatedAt;
    const good = await t.together(acts);
    assert.equal(good.status, 200);
    assert.equal(good.json.acts.length, 20);
    assert.ok(items.every((o) => t.repo.getObject(S, o.id)!.status === 'Confirmed'));
    assert.equal(good.json.changed.log.length, 20, 'one answer carries the news of every act');
  } finally { t.close(); }
});

test('an act sees what the one before it made', async () => {
  const t = await boot();
  try {
    const other = t.repo.createObject(S, fact('دیگری', { status: 'Confirmed' }) as never);
    const r = await t.together([
      { method: 'POST', path: '/objects', body: fact('فروش ماه', { status: 'Confirmed' }) },
      { method: 'POST', path: '/metrics', body: { unit: 'تومان', direction: 'up' }, from: { objectId: [0, 'object'] } },
      { method: 'POST', path: '/measurements', body: { value: 12 }, from: { metricId: [1, 'metric'] } },
      { method: 'POST', path: '/canvas/connect', body: { fromId: other.id, type: 'depends_on' }, from: { toId: [0, 'object'] } },
    ]);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const [item, metric] = [r.json.acts[0].object, r.json.acts[1].metric];
    assert.equal(metric.objectId, item.id);
    assert.ok(r.json.measurements.some((m: { metricId: string; value: number }) => m.metricId === metric.id && m.value === 12));
    assert.deepEqual(t.repo.dependenciesOf(S, other.id), [item.id]);
    const before = dump(t.db);
    // not something made here, not made yet, not a made thing at all
    for (const of of [[0, 'constructor'], [1, 'metric'], [5, 'object'], ['0', 'object'], 'x', null]) assert.equal((await t.together([{ method: 'POST', path: '/objects', body: fact('یکی') }, { method: 'POST', path: '/metrics', body: { unit: 'x', direction: 'up' }, from: { objectId: of } }])).status, 400, JSON.stringify(of));
    assert.deepEqual(dump(t.db), before);
  } finally { t.close(); }
});

test('only the acts that say so, only in this space, and no more than the limit', async () => {
  const t = await boot();
  try {
    t.repo.saveWorkspace(S.userId, { id: 'ws_other', name: 'دیگر', description: '', createdAt: new Date().toISOString() } as never);
    const elsewhere = t.repo.createObject({ userId: 'local', workspaceId: 'ws_other' }, { ...fact('آن‌جا'), nodeId: t.repo.listNodes({ userId: 'local', workspaceId: 'ws_other' })[0]?.id ?? '' } as never);
    const before = dump(t.db);
    const refused = async (acts: unknown[], status: number) => { const r = await t.together(acts); assert.equal(r.status, status, JSON.stringify([acts[0], r.json])); assert.deepEqual(dump(t.db), before); };
    const mine = { method: 'POST', path: '/objects', body: fact('مال من') };
    await refused([mine, { method: 'POST', path: '/together', body: { acts: [mine] } }], 400);
    await refused([mine, { method: 'DELETE', path: '/objects/x/permanent' }], 400);
    await refused([mine, { method: 'POST', path: '/../ws_other/objects', body: fact('x') }], 400);
    await refused([mine, { method: 'PATCH', path: '/objects/%E0%A4%A', body: {} }], 400);
    await refused([mine, { method: 'PATCH', path: `/objects/${elsewhere.id}`, body: { title: 'دزدیده', wid: 'ws_other' } }], 404);
    await refused([null, 3, 'x'], 400);
    await refused([], 400);
    const many = await t.together(Array.from({ length: LIMITS.actsTogether + 1 }, () => mine));
    assert.equal(many.status, 400); assert.match(many.json.error.message, /بخش کوچک‌تری/); assert.deepEqual(dump(t.db), before);
    assert.equal((await t.call('POST', '/workspaces/ws_nobody/together', { acts: [mine] })).status, 404);
  } finally { t.close(); }
});

test('the limits of a space hold inside a list as they do outside it', async () => {
  const t = await boot();
  const was = LIMITS.maxObjects;
  try {
    LIMITS.maxObjects = t.repo.listObjects(S).filter((o) => o.status !== 'Archived' && o.status !== 'Superseded').length + 2;
    const before = dump(t.db);
    const r = await t.together([1, 2, 3, 4].map((i) => ({ method: 'POST', path: '/objects', body: fact(`م${i}`) })));
    assert.equal(r.json.error?.message, objectLimitMessage()); assert.ok(r.json.error.act >= 1, 'the first ones had room');
    assert.deepEqual(dump(t.db), before);
  } finally { LIMITS.maxObjects = was; t.close(); }
});

test('the same press sent again after a lost answer makes nothing twice', async () => {
  const t = await boot();
  try {
    const act = { [ACT_HEADER]: 'act_together_01' };
    const acts = [1, 2, 3].map((i) => ({ method: 'POST', path: '/canvas/free/notes', body: { content: `کارت ${i}`, x: i, y: i } }));
    const first = await t.together(acts, act), again = await t.together(acts, act);
    assert.deepEqual(again.json, first.json);
    assert.equal(t.repo.listNotes(S).filter((n) => n.content.startsWith('کارت ')).length, 3);
  } finally { t.close(); }
});

test('the room for text holds inside a list, to the letter', async () => {
  const t = await boot();
  const was = LIMITS.storedTextPerPerson;
  try {
    const card = (content: string) => ({ method: 'POST', path: '/notes', body: { nodeId: 'business', content, as: 'note' } });
    const one = 'م'.repeat(1000);
    const a = t.repo.storedText('local'); t.repo.createNote(S, 'business', one, { asNote: true }); const cost = t.repo.storedText('local') - a;
    const before = dump(t.db);
    LIMITS.storedTextPerPerson = t.repo.storedText('local') + 4 * cost; // a note asks for twice its length: itself and the thoughts read from it
    const over = await t.together([1, 2, 3, 4].map(() => card(one)));
    assert.equal(over.json.error?.message, storageLimitMessage()); assert.equal(over.json.error.act, 3); assert.deepEqual(dump(t.db), before);
    assert.equal((await t.together([1, 2, 3].map(() => card(one)))).status, 200);
  } finally { LIMITS.storedTextPerPerson = was; t.close(); }
});

/** the acts that may be in a list. One more is a decision: it is added here with its name, never by accident */
const MAY_JOIN = [
  'DELETE /canvas/free/items/:id', 'DELETE /canvas/free/objects/:id', 'DELETE /notes/:id', 'PATCH /objects/:id', 'POST /canvas/connect', 'POST /canvas/decisions/move', 'POST /canvas/decisions/reset', 'POST /canvas/free/notes', 'POST /canvas/free/reset',
  'POST /contradictions/resolve', 'POST /measurements', 'POST /metrics', 'POST /notes', 'POST /notes/:id/move-node', 'POST /objects', 'POST /objects/:id/overrides', 'POST /objects/:id/overrides/remove',
  'POST /objects/:id/review-accept', 'POST /thoughts/:id/promote', 'POST /thoughts/:id/reopen', 'POST /thoughts/:id/set-aside', 'PUT /canvas/free/items/:id', 'PUT /canvas/free/objects/:id', 'PUT /metrics/:id', 'PUT /objects/:id/dependencies',
];
test('the acts that may be in a list are the named ones, and none of them has a step of its own before it', () => {
  const db = openDatabase(':memory:');
  const { router } = createDataRouter({ repo: new Repo(db), ai: {} as AiService });
  const joins = (router as unknown as { stack: Array<{ route?: { path: string; stack: Array<{ method: string; handle: object }> } }> }).stack.filter((l) => l.route?.stack.some((x) => JOINS in x.handle));
  assert.deepEqual(joins.map((l) => `${l.route!.stack[0].method.toUpperCase()} ${l.route!.path.replace('/workspaces/:wid', '')}`).sort(), MAY_JOIN);
  assert.ok(joins.every((l) => l.route!.stack.length === 1), 'a step before the handler (a size, a file) would be skipped in a list');
  db.close();
});
