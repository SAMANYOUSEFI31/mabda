/** Several items of «مبنا» labelled or moved together (decisions §۱۱۳): all or none, only their place and labels, never their text. */
import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { Repo } from './repo.ts';
import { openDatabase } from './database.ts';
import { createApp } from '../app.ts';
import { SessionResolver } from '../ai/session.ts';
import { loadModelsConfig } from '../ai/config.ts';
import { AiService } from '../ai/service.ts';
import { MockProvider } from '../ai/testing/mockProvider.ts';

async function boot() {
  const db = openDatabase(':memory:');
  const cfg = loadModelsConfig();
  const sessions = new SessionResolver({ managedEnabled: false, cfg, factory: () => new MockProvider(() => ({ blocks: [] })) });
  const { app } = createApp(db, { sessions, service: new AiService({ sessions, cfg }) });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const arrange = async (items: unknown) => {
    const r = await fetch(`${base}/workspaces/w1/objects/arrange`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-mabda-user': 'local' }, body: JSON.stringify({ items }) });
    return { status: r.status, json: await r.json() as any };
  };
  const repo = new Repo(db);
  repo.saveWorkspace('local', { id: 'w1', name: 'w', slug: 'w', description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' } as never);
  const s = { userId: 'local', workspaceId: 'w1' };
  const a = repo.createNode(s, { label: 'پروندهٔ یک' }), b = repo.createNode(s, { label: 'پروندهٔ دو' });
  const make = (title: string) => repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title, content: title, nodeId: a.id });
  return { repo, s, a, b, one: make('مهلت لایحه'), two: make('جلسهٔ کارشناسی'), arrange, close: () => server.close() };
}

test('labels and place change together, with a Change each; the text and its version stay, whatever else is sent', async () => {
  const t = await boot();
  try {
    const r = await t.arrange([
      { id: t.one.id, facets: ['زمستان'], expectedUpdatedAt: t.one.updatedAt, content: 'متن دیگر', status: 'Archived' },
      { id: t.two.id, facets: ['زمستان'], nodeId: t.b.id, expectedUpdatedAt: t.two.updatedAt },
    ]);
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.objects.map((o: any) => [o.facets, o.nodeId, o.content, o.status, o.version]), [[['زمستان'], t.a.id, 'مهلت لایحه', 'Confirmed', 1], [['زمستان'], t.b.id, 'جلسهٔ کارشناسی', 'Confirmed', 1]]);
    assert.ok(t.repo.listChanges(t.s, { objectId: t.two.id }).some((c) => 'nodeId' in (c.after ?? {})));
  } finally { t.close(); }
});

test('one that changed elsewhere, or a section that is not there, stops all of them', async () => {
  const t = await boot();
  try {
    const stale = await t.arrange([{ id: t.one.id, facets: ['زمستان'] }, { id: t.two.id, facets: ['زمستان'], expectedUpdatedAt: '2020-01-01T00:00:00.000Z' }]);
    assert.equal(stale.status, 409);
    const nowhere = await t.arrange([{ id: t.one.id, nodeId: t.b.id }, { id: t.two.id, nodeId: 'nope' }]);
    assert.ok(nowhere.status >= 400);
    assert.equal(t.repo.getObject(t.s, t.one.id)?.facets, undefined);
    assert.equal(t.repo.getObject(t.s, t.one.id)?.nodeId, t.a.id);
    assert.equal((await t.arrange([])).status, 400);
  } finally { t.close(); }
});
