/**
 * «قالب‌های بخش» (docs/ux/decisions.md §۵۹ب): a template comes in where she says, a new top section when she says nothing; a READY
 * template (one a space can start from) comes into a space that already has its tree as ONE section, its examples only if asked.
 */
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
  const p = new MockProvider(() => ({ blocks: [] }));
  const sessions = new SessionResolver({ managedEnabled: false, cfg, factory: () => p });
  const { app } = createApp(db, { sessions, service: new AiService({ sessions, cfg }) });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-mabda-user': 'local' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, json: await r.json() as any };
  };
  return { repo: new Repo(db), call, close: () => server.close() };
}

const NOW = new Date().toISOString();

test('a ready template comes as ONE section: at the top by default, under a section she picks, examples only when asked', async () => {
  const t = await boot();
  try {
    t.repo.saveWorkspace('local', { id: 'w1', name: 'زندگی من', purpose: 'personal', startTemplate: 'personal', createdAt: NOW } as never);
    const s = { userId: 'local', workspaceId: 'w1' };
    const tops = () => t.repo.listNodes(s).filter((n) => !n.parentId).map((n) => n.label);
    const before = tops();
    assert.equal(before[0], 'دربارهٔ من');
    // a work template into a personal space, nowhere named: a new top section, not under «دربارهٔ من»
    const shop = await t.call('POST', '/workspaces/w1/start-templates/insta_shop/apply', { withSamples: true });
    assert.equal(shop.status, 200);
    const root = t.repo.listNodes(s).find((n) => n.id === shop.json.rootId)!;
    assert.ok(root && !root.parentId && root.label === 'فروشگاه', 'a new top section');
    assert.ok(t.repo.listNodes(s).some((n) => n.parentId === root.id && n.label === 'ارسال و پرداخت'));
    assert.equal(shop.json.added, 8);
    const send = t.repo.listSampleObjects(s).find((o) => o.title === 'ارسال')!;
    assert.equal(t.repo.listNodes(s).find((n) => n.id === send.nodeId)?.label, 'ارسال و پرداخت', 'the example sits in its own branch');
    // a flat template under a section she picks: one section named after it, its branches under it; no examples unasked
    const me = t.repo.listNodes(s).find((n) => n.label === 'دربارهٔ من')!;
    const health = await t.call('POST', '/workspaces/w1/start-templates/health/apply', { parentId: me.id });
    const h = t.repo.listNodes(s).find((n) => n.id === health.json.rootId)!;
    assert.deepEqual([h.label, h.parentId], ['سلامت و درمان', me.id]);
    assert.equal(t.repo.listNodes(s).filter((n) => n.parentId === h.id).length, 4);
    assert.equal(health.json.added, 0);
    // a place that is gone is a new top section, never a guess; «بدون قالب» and unknown ids are not templates to bring
    const gone = await t.call('POST', '/workspaces/w1/start-templates/thesis/apply', { parentId: 'nope' });
    assert.equal(t.repo.listNodes(s).find((n) => n.id === gone.json.rootId)?.parentId, undefined);
    assert.equal((await t.call('POST', '/workspaces/w1/start-templates/blank/apply', {})).status, 404);
    assert.equal((await t.call('POST', '/workspaces/w1/start-templates/x/apply', {})).status, 404);
  } finally { t.close(); }
});

test('a section she saved comes in at the top when she names no place (not under the first section)', async () => {
  const t = await boot();
  try {
    t.repo.saveWorkspace('local', { id: 'w1', name: 'زندگی من', purpose: 'personal', startTemplate: 'personal', createdAt: NOW } as never);
    const s = { userId: 'local', workspaceId: 'w1' };
    const money = t.repo.listNodes(s).find((n) => n.label === 'مالی شخصی')!;
    const saved = await t.call('POST', '/workspaces/w1/templates', { kind: 'node', sourceId: money.id, name: 'پول' });
    const r = await t.call('POST', `/workspaces/w1/templates/${saved.json.id}/apply`, {});
    assert.equal(r.status, 200);
    assert.equal(t.repo.listNodes(s).find((n) => n.id === r.json.rootId)?.parentId, undefined);
  } finally { t.close(); }
});
