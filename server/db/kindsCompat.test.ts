/** «اصل» and «مشاهده» meet an older build (docs/current/engineering/architecture.md §۱۲ ۵ب): it reads the nearest kind it knows, its writes never
 *  turn a stored newer kind into the older one, and a backup carries the real kind. */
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
import { downgradeKinds, olderBlock, keepStoredKind } from './kindsCompat.ts';
import { KINDS_VERSION } from '../../src/core/kinds.ts';

test('downgradeKinds: each newer kind becomes the nearest older one, everywhere in the body, and the input is untouched', () => {
  const principle = { id: 'p', type: 'Principle', status: 'Confirmed', nodeId: 'n', title: 'کیفیت پیش از سرعت' };
  const body = { object: principle, objects: [{ id: 'o', type: 'Observation', status: 'Confirmed', nodeId: 'n', observedOn: '2026-12-20' }, { id: 'f', type: 'Fact', status: 'Confirmed', nodeId: 'n' }], changes: [{ before: { type: 'Decision' }, after: { type: 'Principle' } }] };
  const out = downgradeKinds(body);
  assert.equal(out.object.type, 'Decision');
  // a principle applies everywhere unless she said otherwise; an older build would read a decision as «only here», so it is said
  assert.equal((out.object as { reach?: string }).reach, 'global');
  assert.equal(out.objects[0].type, 'Fact');
  assert.equal(out.objects[0].observedOn, '2026-12-20', 'nothing else is dropped');
  assert.equal(out.objects[1], body.objects[1], 'what needs no change is the same object');
  assert.equal(out.changes[0].after.type, 'Decision');
  assert.equal(principle.type, 'Principle', 'the stored body is not changed');
  // a reach she chose stays hers
  assert.equal((downgradeKinds({ ...principle, reach: 'position' }) as { reach?: string }).reach, 'position');
});

test('keepStoredKind: an older build echoing the older kind back keeps the stored newer kind; a real change of kind goes through', () => {
  assert.deepEqual(keepStoredKind({ type: 'Decision', title: 'x' }, { type: 'Principle' }), { title: 'x' });
  assert.deepEqual(keepStoredKind({ type: 'Constraint', title: 'x' }, { type: 'Principle' }), { type: 'Constraint', title: 'x' });
  assert.deepEqual(keepStoredKind({ type: 'Fact' }, { type: 'Fact' }), { type: 'Fact' });
});

async function boot() {
  const db = openDatabase(':memory:');
  const cfg = loadModelsConfig();
  const p = new MockProvider(() => ({ blocks: [] }));
  const sessions = new SessionResolver({ managedEnabled: false, cfg, factory: () => p });
  const { app } = createApp(db, { sessions, service: new AiService({ sessions, cfg }) });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const call = async (method: string, path: string, body?: unknown, newer = true) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-mabda-user': 'local', ...(newer ? { 'x-mabda-kinds': String(KINDS_VERSION) } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, json: await r.json() as any };
  };
  return { repo: new Repo(db), call, close: () => server.close() };
}

test('an older open tab reads «اصل» as «تصمیم», edits it, and the stored kind and day stay; a newer one and a backup see the real kinds', async () => {
  const t = await boot();
  try {
    t.repo.saveWorkspace('local', { id: 'w1', name: 'w', slug: 'w', description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' } as never);
    const s = { userId: 'local', workspaceId: 'w1' };
    const node = t.repo.createNode(s, { label: 'کار' });
    const made = await t.call('POST', '/workspaces/w1/objects', { type: 'Principle', provenance: 'User Input', title: 'کیفیت', content: 'کیفیت پیش از سرعت', nodeId: node.id });
    assert.equal(made.status, 200);
    assert.equal(made.json.object.type, 'Principle');
    const seen = await t.call('POST', '/workspaces/w1/objects', { type: 'Observation', provenance: 'User Input', title: 'شکایت', content: 'سه مشتری از دیر رسیدن گفتند', nodeId: node.id, observedOn: '2026-12-20' });
    assert.equal(seen.json.object.observedOn, '2026-12-20');

    // an older build: the nearest kinds it knows, nothing it cannot read
    const old = await t.call('GET', '/workspaces/w1/state', undefined, false);
    const oldObjects = old.json.objects as Array<{ id: string; type: string; reach?: string }>;
    assert.equal(oldObjects.find((o) => o.id === made.json.object.id)?.type, 'Decision');
    assert.equal(oldObjects.find((o) => o.id === made.json.object.id)?.reach, 'global');
    assert.equal(oldObjects.find((o) => o.id === seen.json.object.id)?.type, 'Fact');
    const now = await t.call('GET', '/workspaces/w1/state');
    assert.deepEqual((now.json.objects as Array<{ type: string }>).map((o) => o.type).sort(), ['Observation', 'Principle']);
    // it edits the text and sends back the kind it saw: the stored kind stays
    const edit = await t.call('PATCH', `/workspaces/w1/objects/${made.json.object.id}`, { type: 'Decision', title: 'کیفیت', content: 'کیفیت همیشه پیش از سرعت', nodeId: node.id, reach: 'global' }, false);
    assert.equal(edit.status, 200);
    assert.equal(edit.json.object.type, 'Decision', 'the older build is answered in kinds it knows');
    assert.equal(t.repo.getObjectAny(s, made.json.object.id)!.type, 'Principle');
    assert.equal(t.repo.getObjectAny(s, made.json.object.id)!.content, 'کیفیت همیشه پیش از سرعت');
    // an older build's edit of an observation keeps its day (it never sent one)
    await t.call('PATCH', `/workspaces/w1/objects/${seen.json.object.id}`, { type: 'Fact', title: 'شکایت', content: 'سه مشتری از دیر رسیدن بسته گفتند', nodeId: node.id }, false);
    assert.equal(t.repo.getObjectAny(s, seen.json.object.id)!.type, 'Observation');
    assert.equal(t.repo.getObjectAny(s, seen.json.object.id)!.observedOn, '2026-12-20');

    // a backup always carries the real kinds, whoever asks for it
    const backup = await t.call('GET', '/workspaces/w1/backup', undefined, false);
    const kinds = (backup.json.tables.context_objects as Array<{ type: string }>).map((o) => o.type).sort();
    assert.deepEqual(kinds, ['Observation', 'Principle']);
  } finally { t.close(); }
});

test('«نتیجه چه شد؟» kept as an observation: her words, today, in the decision\'s section, tied to it; only when she asks', async () => {
  const t = await boot();
  try {
    t.repo.saveWorkspace('local', { id: 'w1', name: 'w', slug: 'w', description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' } as never);
    const s = { userId: 'local', workspaceId: 'w1' };
    const node = t.repo.createNode(s, { label: 'فروش' });
    const d = t.repo.createObject(s, { type: 'Decision', provenance: 'User Input', title: 'ارسال رایگان', content: 'ارسال رایگان می‌دهیم', nodeId: node.id });
    const plain = await t.call('POST', `/workspaces/w1/objects/${d.id}/outcome`, { text: 'فروش کمی بالا رفت' });
    assert.equal(plain.json.object, undefined, 'without her pick nothing is added');
    const kept = await t.call('POST', `/workspaces/w1/objects/${d.id}/outcome`, { text: 'فروش ده درصد بالا رفت', asObservation: true });
    assert.equal(kept.json.object.type, 'Observation');
    assert.equal(kept.json.object.content, 'فروش ده درصد بالا رفت');
    assert.equal(kept.json.object.nodeId, node.id);
    assert.match(kept.json.object.observedOn, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok((kept.json.relationships as Array<{ sourceId: string; targetId: string; type: string }>).some((r) => r.sourceId === kept.json.object.id && r.targetId === d.id && r.type === 'derived_from'));
  } finally { t.close(); }
});

test('«وارد کردن متن»: an older open tab gets a row it can show for the two newer kinds; the words stay', () => {
  const b = { id: 'b1', title: 'الف', markdown: 'متن', method: 'headings' } as const;
  assert.deepEqual((['observation', 'principle', 'constraint', 'thought'] as const).map((kind) => olderBlock({ ...b, kind })), (['fact', 'decision', 'constraint', 'thought'] as const).map((kind) => ({ ...b, kind })));
});
