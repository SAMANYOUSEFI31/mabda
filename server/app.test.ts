import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from './app.ts';
import { SessionResolver } from './ai/session.ts';
import { loadModelsConfig } from './ai/config.ts';
import { AiService } from './ai/service.ts';
import { MockProvider, block, answerChecks, isCheckCall } from './ai/testing/mockProvider.ts';

const cfg = loadModelsConfig();
const KEY = 'AIzaSy' + 'x'.repeat(30);
const AI_USER = 'user-12345678';

async function boot(script: (c: { kind: string; schema?: unknown; prompt: { user: string; prefix?: string } }) => unknown, opts: { admin?: boolean; noKey?: boolean } = {}) {
  const db = openDatabase(':memory:');
  const p = new MockProvider((c) => script(c as never));
  p.models = ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-pro'];
  const sessions = new SessionResolver({ managedEnabled: !opts.noKey, managedKey: opts.noKey ? undefined : KEY, cfg, factory: () => p });
  const service = new AiService({ sessions, cfg });
  const { app } = createApp(db, { sessions, service, admin: opts.admin });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-mabda-user': AI_USER }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, json: await r.json() as any };
  };
  const ndjson = async (path: string, body: unknown) => {
    const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-mabda-user': AI_USER }, body: JSON.stringify(body) });
    return (await r.text()).trim().split('\n').map((l) => JSON.parse(l)) as any[];
  };
  return { p, call, ndjson, base, db, close: () => server.close() };
}
const isDecision = (c: { schema?: unknown }) => JSON.stringify(c.schema ?? '').includes('probability');
const decide = { answers: [{ id: 'taskKind', choice: 'chat', probability: 0.9 }, { id: 'difficulty', choice: 'easy', probability: 0.9 }, { id: 'importance', choice: 'low', probability: 0.9 }] };

test('replacement checks the proposal as well as the truth it replaces', async () => {
  const t = await boot(() => ({}), { noKey: true });
  try {
    await t.call('POST', '/bootstrap', {});
    const path = '/workspaces/ws_studio';
    const make = async (status: string, content: string) => (await t.call('POST', `${path}/objects`, {
      type: 'Fact', status, provenance: 'User Input', title: 'ساعت کار', content, nodeId: 'business',
    })).json.object;
    const truth = await make('Confirmed', 'از نه تا پنج');
    const proposal = await make('Proposed', 'از نه تا چهار');
    const edited = (await t.call('PATCH', `${path}/objects/${proposal.id}`, { content: 'از ده تا چهار' })).json.object;
    const stale = await t.call('POST', `${path}/objects/${proposal.id}/replace`, {
      replacesId: truth.id, expectedUpdatedAt: truth.updatedAt, expectedProposalUpdatedAt: proposal.updatedAt,
    });
    assert.equal(stale.status, 409);
    const state = (await t.call('GET', `${path}/state`)).json;
    assert.equal(state.objects.find((o: { id: string }) => o.id === truth.id).status, 'Confirmed');
    assert.equal(state.objects.find((o: { id: string }) => o.id === proposal.id).status, 'Proposed');
    const fresh = await t.call('POST', `${path}/objects/${proposal.id}/replace`, {
      replacesId: truth.id, expectedUpdatedAt: truth.updatedAt, expectedProposalUpdatedAt: edited.updatedAt,
    });
    assert.equal(fresh.status, 200);
    assert.equal(fresh.json.objects.find((o: { id: string }) => o.id === proposal.id).status, 'Confirmed');
  } finally { t.close(); }
});

test('global redline separation records a local override, returns stale outputs, and can be undone', async () => {
  const t = await boot(() => ({}), { noKey: true });
  try {
    await t.call('POST', '/bootstrap', {});
    const path = '/workspaces/ws_studio';
    const makeNode = async (label: string) => (await t.call('POST', `${path}/nodes`, { label })).json.node;
    const ruleNode = await makeNode('قاعده');
    const branch = await makeNode('این بخش');
    const make = async (type: string, nodeId: string, content: string, status = 'Confirmed') => (await t.call('POST', `${path}/objects`, {
      type, nodeId, status, provenance: 'User Input', title: 'تخفیف', content,
    })).json.object;
    const rule = await make('Constraint', ruleNode.id, 'تخفیف نداریم');
    const fact = await make('Fact', branch.id, 'تخفیف داریم');
    const proposed = await make('Fact', branch.id, 'تخفیف داریم', 'Proposed');
    assert.equal((await t.call('POST', `${path}/contradictions/resolve`, {
      aId: rule.id, bId: proposed.id, action: 'separate', moveId: proposed.id, nodeId: branch.id,
    })).status, 400, 'a suggestion cannot silently change the effective truth');
    await t.call('PUT', `${path}/deliverables/del_exception_test`, {
      id: 'del_exception_test', workspaceId: 'ws_studio', workstreamId: 'main_positioning', deliverableId: 'x',
      title: 'متن', content: 'متن', executionMode: 'auto', usedContext: [{ id: rule.id, version: rule.version }],
      rebuildCount: 0, createdAt: '2026-01-01T00:00:00Z',
    });
    assert.equal((await t.call('PATCH', `${path}/objects/${fact.id}`, { effectNodeIds: [ruleNode.id] })).status, 200);
    const invalid = await t.call('POST', `${path}/contradictions/resolve`, {
      aId: rule.id, bId: fact.id, action: 'separate', moveId: fact.id, nodeId: ruleNode.id,
    });
    assert.equal(invalid.status, 400, 'an override is refused when the effect already stands where the rule stands');
    const unchanged = (await t.call('GET', `${path}/state`)).json;
    assert.equal(unchanged.objects.find((o: { id: string }) => o.id === fact.id).nodeId, branch.id, 'failed override rolls back the move');
    assert.equal((await t.call('PATCH', `${path}/objects/${fact.id}`, { effectNodeIds: [branch.id] })).status, 200);
    const separated = await t.call('POST', `${path}/contradictions/resolve`, {
      aId: rule.id, bId: fact.id, action: 'separate', moveId: fact.id, nodeId: branch.id,
    });
    assert.equal(separated.status, 200);
    assert.deepEqual(separated.json.exception, { byId: fact.id, targetId: rule.id, added: true });
    assert.ok(separated.json.relationships.some((r: { type: string; sourceId: string; targetId: string }) => r.type === 'overrides' && r.sourceId === fact.id && r.targetId === rule.id));
    assert.ok(separated.json.stale.some((s: { deliverableId: string }) => s.deliverableId === 'del_exception_test'));
    const repeated = await t.call('POST', `${path}/contradictions/resolve`, {
      aId: rule.id, bId: fact.id, action: 'separate', moveId: fact.id, nodeId: branch.id,
    });
    assert.equal(repeated.json.exception.added, false, 'an existing override must not be removed by the repeated action undo');
    const undone = await t.call('POST', `${path}/contradictions/resolve`, {
      aId: rule.id, bId: fact.id, action: 'unseparate', moveId: fact.id, nodeId: branch.id, removeException: true,
    });
    assert.equal(undone.status, 200);
    assert.ok(!undone.json.relationships.some((r: { type: string; sourceId: string; targetId: string }) => r.type === 'overrides' && r.sourceId === fact.id && r.targetId === rule.id));
    const added = await t.call('POST', `${path}/objects/${fact.id}/overrides`, { targetId: rule.id, reason: 'اینجا اعمال نشود' });
    assert.equal(added.status, 200);
    assert.ok(Array.isArray(added.json.stale));
    const removed = await t.call('POST', `${path}/objects/${fact.id}/overrides/remove`, { targetId: rule.id });
    assert.equal(removed.status, 200);
    assert.ok(Array.isArray(removed.json.stale));
  } finally { t.close(); }
});

test('scenario: change the audience → assets become stale with a reason → rebuild path (API level)', async () => {
  const t = await boot((c) => (c.kind === 'stream' ? { blocks: [block('b1', 'ok')] } : isCheckCall(c) ? answerChecks(c) : isDecision(c) ? decide : { blocks: [block('b1', 'متن تازه')] }));
  try {
    const boot1 = await t.call('POST', '/bootstrap', {});
    assert.equal(boot1.json.workspaces.length, 2, 'first run seeds the sample workspaces');
    assert.equal((await t.call('POST', '/bootstrap', {})).json.imported, null, 'bootstrap/import happens once');

    const st = (await t.call('GET', '/workspaces/ws_studio/state')).json;
    assert.equal(st.stale.length, 0);
    assert.equal(st.nodes.length, 5);
    const audience = st.objects.find((o: any) => o.id === 'ctx_audience');
    assert.equal(audience.version, 1);

    // generate through the gateway: the server reads the context itself and records exact versions
    const ev = await t.ndjson('/ai/generate', { workspaceId: 'ws_studio', deliverableId: 'x', deliverableTitle: 'پروفایل مشتری', deliverableType: 'Asset', acceptanceCriteria: ['معیار'], userMode: 'auto', targetNodeId: 'content' });
    const done = ev.at(-1);
    assert.equal(done.type, 'done');
    const used = done.result.usedContext as Array<{ id: string; version: number }>;
    assert.ok(used.some((u) => u.id === 'ctx_audience' && u.version === 1));
    const asset = { id: 'del_new', workspaceId: 'ws_studio', workstreamId: 'main_positioning', deliverableId: 'x', title: 'پروفایل مشتری', content: done.result.markdown, executionMode: 'auto', usedContext: used, rebuildCount: 0, createdAt: new Date(Date.now() - 60_000).toISOString() };
    const saved = await t.call('PUT', '/workspaces/ws_studio/deliverables/del_new', asset);
    assert.equal(saved.json.stale.length, 0);

    // the user changes the audience
    const edit = await t.call('PATCH', '/workspaces/ws_studio/objects/ctx_audience', { content: 'مدیران محصول استارتاپ‌ها' });
    assert.equal(edit.json.object.version, 2);
    assert.ok(edit.json.changes.some((c: any) => c.objectId === 'ctx_audience' && c.toVersion === 2), 'the edit\'s change comes back with it («قبل و بعد» without a reload)');
    assert.ok(edit.json.impact.count >= 2, 'the seeded asset and the new one both used the audience');
    const ids = edit.json.stale.map((s: any) => s.deliverableId);
    assert.ok(ids.includes('del_new') && ids.includes('del_inst_1'));
    assert.match(edit.json.stale.find((s: any) => s.deliverableId === 'del_new').reasons[0].message, /«مخاطب اصلی» از نسخهٔ ۱ به ۲ تغییر کرد/);

    // rebuild: a new generation records version 2 → asset is fresh again
    const ev2 = await t.ndjson('/ai/generate', { workspaceId: 'ws_studio', deliverableId: 'x', deliverableTitle: 'پروفایل مشتری', deliverableType: 'Asset', acceptanceCriteria: ['معیار'], userMode: 'auto', targetNodeId: 'content' });
    const used2 = ev2.at(-1).result.usedContext as Array<{ id: string; version: number }>;
    assert.equal(used2.find((u) => u.id === 'ctx_audience')!.version, 2);
    const rebuilt = await t.call('PUT', '/workspaces/ws_studio/deliverables/del_new', { ...asset, usedContext: used2, rebuildCount: 1, createdAt: new Date().toISOString() });
    assert.ok(!rebuilt.json.stale.some((s: any) => s.deliverableId === 'del_new'));
    assert.ok(rebuilt.json.stale.some((s: any) => s.deliverableId === 'del_inst_1'), 'the other asset is still stale');
  } finally { t.close(); }
});

test('node chat: context = sub-tree + ancestors, proposals clamped to the sub-tree, notes never injected, files excerpted', async () => {
  const t = await boot((c) => (c.kind === 'stream' ? { blocks: [{ id: 'b1', kind: 'decision', markdown: 'x', proposal: { type: 'Decision', title: 'پیشنهاد', content: 'متن', nodeId: 'offer' } }] } : JSON.stringify(c.schema ?? '').includes('"objects"') ? { summary: 'بودجه', objects: [{ type: 'Fact', title: 'بودجه', content: 'پنجاه میلیون', nodeId: 'unknown' }] } : decide));
  try {
    await t.call('POST', '/bootstrap', {});
    const node = (await t.call('POST', '/workspaces/ws_studio/nodes', { parentId: 'content', label: 'کمپین پاییز' })).json.node;
    const inside = (await t.call('POST', '/workspaces/ws_studio/objects', { type: 'Fact', provenance: 'User Input', title: 'هدف کمپین', content: 'جذب هزار کاربر', nodeId: node.id })).json.object;
    await t.call('POST', '/workspaces/ws_studio/notes', { nodeId: node.id, content: 'یادداشت خصوصی: رمز-محرمانه-۴۲' });
    const form = new FormData();
    form.set('file', new Blob([Buffer.from('بودجهٔ کمپین پاییز پنجاه میلیون تومان است. '.repeat(200))], { type: 'text/plain' }), 'budget.txt');
    form.set('nodeId', node.id);
    const up = await (await fetch(`${t.base}/workspaces/ws_studio/files`, { method: 'POST', body: form })).json() as any;
    assert.equal(up.file.status, 'uploaded');

    const ev = await t.ndjson('/ai/chat', { workspaceId: 'ws_studio', scopeNodeId: node.id, message: 'بودجهٔ کمپین چقدر است؟', mode: 'auto' });
    const done = ev.at(-1);
    assert.equal(done.type, 'done');
    assert.equal(done.result.blocks[0].proposal.nodeId, node.id, 'proposal for `offer` (outside the sub-tree) is clamped to the scope node');
    const chatCall = t.p.calls.find((c) => c.kind === 'stream')!;
    const all = `${chatCall.prompt.prefix}\n${chatCall.prompt.user}`;
    assert.ok(all.includes('هدف کمپین'), 'objects in the scope are injected');
    assert.ok(!all.includes('رمز-محرمانه'), 'notes are never injected');
    assert.ok(!all.includes('بودجهٔ کمپین پاییز پنجاه'), 'file not processed yet → no excerpts');
    assert.ok(done.result.usedContext.some((u: any) => u.id === inside.id && u.version === 1));
    assert.ok(!done.result.usedContext.some((u: any) => u.id === 'ctx_pricing' || u.id === 'ctx_price_constraint'), 'offer-branch context is outside the scope chain');

    // process the file (cheap extraction), then the same question gets excerpts
    const proc = await t.call('POST', `/workspaces/ws_studio/files/${up.file.id}/process`, {});
    assert.equal(proc.status, 200);
    assert.equal(proc.json.file.status, 'ready');
    assert.deepEqual(proc.json.created.map((o: any) => [o.status, o.provenance, o.nodeId]), [['Proposed', 'Imported', node.id]], 'unknown node from the model falls back to the file node');
    t.p.calls.length = 0;
    const ev2 = await t.ndjson('/ai/chat', { workspaceId: 'ws_studio', scopeNodeId: node.id, message: 'بودجهٔ کمپین چقدر است؟', mode: 'auto' });
    assert.equal(ev2.at(-1).type, 'done');
    const c2 = t.p.calls.find((c) => c.kind === 'stream')!;
    assert.match(c2.prompt.user, /گزیده‌های فایل‌های بارگذاری‌شده[\s\S]*budget\.txt · بخش \d[\s\S]*بودجهٔ کمپین پاییز پنجاه/);
    assert.ok(!(c2.prompt.prefix ?? '').includes('پنجاه میلیون تومان'), 'excerpts are never part of the stable prefix');
    assert.ok(ev2.at(-1).result.usedFileChunks.length >= 1);
    // the object extracted from the file is Proposed: it is labelled unconfirmed and not a fact
    assert.match(c2.prompt.user, /بودجه: پنجاه میلیون[^\n]*«پیشنهادی»/);
  } finally { t.close(); }
});

test('notes: extract creates Proposed objects (AI Suggested) from the note; unauthorised/missing workspace is a 404', async () => {
  const t = await boot((c) => (c.kind === 'structured' && JSON.stringify(c.schema).includes('objects') ? { objects: [{ type: 'Decision', title: 'مخاطب', content: 'فریلنسرها', nodeId: 'brand' }] } : decide));
  try {
    await t.call('POST', '/bootstrap', {});
    const note = (await t.call('POST', '/workspaces/ws_studio/notes', { nodeId: 'brand', content: 'فکر می‌کنم مخاطب ما فریلنسرها هستند' })).json.note;
    const r = await t.call('POST', `/workspaces/ws_studio/notes/${note.id}/extract`, {});
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.created.map((o: any) => [o.status, o.provenance, o.version]), [['Proposed', 'AI Suggested', 1]]);
    assert.equal(r.json.ledger.mode, 'note_extract');
    assert.equal((await t.call('GET', '/workspaces/nope/state')).status, 404);
    // Proposed objects from extraction are not facts: confirming is the user's explicit action
    assert.equal(r.json.created[0].status, 'Proposed');
  } finally { t.close(); }
});

test('Thought API: stable revision/reclassification, explicit derivation, and Proposed-only promotion', async () => {
  const t = await boot(() => decide);
  try {
    await t.call('POST', '/bootstrap', {});
    const created = await t.call('POST', '/workspaces/ws_studio/notes', { nodeId: 'offer', content: '[ایده] قیمت اشتراک ۴۰۰ باشد' });
    assert.equal(created.status, 200);
    const thought = created.json.thoughts[0];
    const revised = await t.call('POST', `/workspaces/ws_studio/thoughts/${thought.id}/revise`, { text: 'قیمت اشتراک ۴۹۰ باشد' });
    assert.equal(revised.json.thought.id, thought.id);
    assert.deepEqual(revised.json.revisions.map((r: any) => [r.beforeText, r.afterText]), [['قیمت اشتراک ۴۰۰ باشد', 'قیمت اشتراک ۴۹۰ باشد']]);
    const reclassified = await t.call('POST', `/workspaces/ws_studio/thoughts/${thought.id}/reclassify`, { kind: 'question' });
    assert.deepEqual([reclassified.json.thought.id, reclassified.json.thought.kind], [thought.id, 'question']);
    const derived = await t.call('POST', '/workspaces/ws_studio/thoughts/derive', { parentIds: [thought.id], nodeId: 'offer', kind: 'idea', text: 'قیمت گروهی را هم بررسی کنیم' });
    assert.equal(derived.json.derivedFrom[0], thought.id);
    assert.notEqual(derived.json.thought.id, thought.id);

    // «به حقیقت» on one thought is her own act, so it is the confirmation (decisions §۶۴)
    // a question goes by its answer (§۱۷۲): not as it stands, not said again, and the thought stays open
    for (const form of [undefined, { title: 'قیمت', content: 'قیمت اشتراک ۴۹۰ باشد؟' }]) {
      const asIs = await t.call('POST', `/workspaces/ws_studio/thoughts/${thought.id}/promote`, { type: 'Decision', form });
      assert.deepEqual([asIs.status, /جواب/.test(asIs.json.error?.message ?? JSON.stringify(asIs.json))], [400, true]);
    }
    assert.equal((await t.call('GET', '/workspaces/ws_studio/state')).json.thoughts.find((x: any) => x.id === thought.id).status, 'open');
    const answer = { type: 'Decision', form: { content: 'اشتراک ماهی ۴۹۰ هزار تومان است' } };
    const promoted = await t.call('POST', `/workspaces/ws_studio/thoughts/${thought.id}/promote`, answer);
    assert.deepEqual([promoted.json.object.content, promoted.json.object.source.quote, promoted.json.object.source.asked], ['اشتراک ماهی ۴۹۰ هزار تومان است', 'قیمت اشتراک ۴۹۰ باشد', true]);
    assert.equal(promoted.json.object.status, 'Confirmed');
    assert.equal(promoted.json.object.source.thoughtId, thought.id);
    assert.equal(promoted.json.thoughts.find((x: any) => x.id === thought.id).status, 'resolved');
    // «واگرد»: the truth goes as if never made, the thought is open again
    const undone = await t.call('POST', `/workspaces/ws_studio/objects/${promoted.json.object.id}/undo-create`, {});
    assert.equal(undone.status, 200);
    assert.ok(!undone.json.objects.some((o: any) => o.id === promoted.json.object.id));
    assert.equal(undone.json.thoughts.find((x: any) => x.id === thought.id).status, 'open');
    assert.ok(!(await t.call('GET', '/workspaces/ws_studio/state')).json.changes.some((c: any) => c.objectId === promoted.json.object.id), 'no trace of the undone truth');
    // once changed it is ordinary knowledge: «واگرد» no longer applies (it leaves by «بایگانی»)
    const again = await t.call('POST', `/workspaces/ws_studio/thoughts/${thought.id}/promote`, answer);
    await t.call('PATCH', `/workspaces/ws_studio/objects/${again.json.object.id}`, { content: 'متن تازه' });
    assert.equal((await t.call('POST', `/workspaces/ws_studio/objects/${again.json.object.id}/undo-create`, {})).status, 400);
    await t.call('PATCH', `/workspaces/ws_studio/objects/${again.json.object.id}`, { status: 'Archived' });
    // taken out of an output with what it rests on, in one form: «واگرد» of that form takes both; a link it did not write stops it (§۱۱۶)
    const plan = async () => (await t.call('POST', '/workspaces/ws_studio/objects', { type: 'Decision', provenance: 'Asset Derived', title: 'برنامهٔ پست', content: 'هر هفته سه پست', nodeId: 'offer', source: { kind: 'asset', outputId: 'd_x', partKeys: ['k'], at: new Date().toISOString() } })).json.object;
    const others = (await t.call('GET', '/workspaces/ws_studio/state')).json.objects.filter((o: any) => o.status === 'Confirmed').slice(0, 2).map((o: any) => o.id);
    const first = await plan();
    assert.deepEqual([first.source.outputId, first.source.partKeys], ['d_x', ['k']]);
    await t.call('PUT', `/workspaces/ws_studio/objects/${first.id}/dependencies`, { dependsOn: others });
    assert.equal((await t.call('POST', `/workspaces/ws_studio/objects/${first.id}/undo-create`, { linked: [others[0]] })).status, 400);
    const back = await t.call('POST', `/workspaces/ws_studio/objects/${first.id}/undo-create`, { linked: others });
    assert.equal(back.status, 200);
    assert.ok(!back.json.objects.some((o: any) => o.id === first.id) && !back.json.relationships.some((r: any) => r.sourceId === first.id));
    // an item with what it rests on, in one act: both or neither (§۱۱۶, «وارد کردن»)
    const withBasis = (dependsOn: string[]) => t.call('POST', '/workspaces/ws_studio/objects', { type: 'Decision', status: 'Proposed', provenance: 'AI Suggested', title: 'از جواب', content: 'هر هفته یک خبرنامه', nodeId: 'offer', dependsOn });
    const rested = await withBasis(others);
    assert.deepEqual(rested.json.relationships.filter((x: any) => x.sourceId === rested.json.object.id && x.type === 'depends_on').map((x: any) => x.targetId).sort(), [...others].sort());
    const count = async () => (await t.call('GET', '/workspaces/ws_studio/state')).json.objects.length;
    const n0 = await count();
    assert.equal((await withBasis(['nothing'])).status, 404);
    assert.equal(await count(), n0, 'no item without the links she chose');
    const reproposed = await t.call('POST', `/workspaces/ws_studio/thoughts/${derived.json.thought.id}/promote`, { type: 'Decision' });
    assert.equal(reproposed.json.object.status, 'Confirmed');
    const promotedProposal = (await t.call('POST', '/workspaces/ws_studio/objects', {
      type: 'Decision', status: 'Proposed', provenance: 'User Input', title: 'پیشنهاد', content: 'از فکر', nodeId: 'offer',
      source: { kind: 'note', thoughtId: (await t.call('POST', '/workspaces/ws_studio/thoughts/derive', { parentIds: [thought.id], nodeId: 'offer', kind: 'idea', text: 'فکر سوم' })).json.thought.id, at: '2026-03-01T00:00:00Z' },
    })).json.object;
    // the output it was taken from goes by it from the same act: its change makes the output «قدیمی», undo and erasing leave no trace
    await t.call('PUT', '/workspaces/ws_studio/deliverables/d_x', { id: 'd_x', workspaceId: 'ws_studio', workstreamId: 'external', deliverableId: 'd_x', title: 'تقویم', content: 'هر هفته سه پست', executionMode: 'auto', usedContext: [], rebuildCount: 0, createdAt: new Date().toISOString() });
    const made = await t.call('POST', '/workspaces/ws_studio/objects', { type: 'Decision', provenance: 'Asset Derived', title: 'برنامهٔ پست', content: 'هر هفته سه پست', nodeId: 'offer', source: { kind: 'asset', outputId: 'd_x', at: new Date().toISOString() } });
    const plan2 = made.json.object, dx = (list: any[]) => list.find((d) => d.id === 'd_x');
    assert.deepEqual(dx(made.json.deliverables).usedContext.map((u: any) => [u.id, u.version, !!u.takenAt]), [[plan2.id, 1, true]]);
    assert.ok(!made.json.stale.some((x: any) => x.deliverableId === 'd_x'));
    const untied = await t.call('POST', `/workspaces/ws_studio/objects/${plan2.id}/undo-create`, {});
    assert.deepEqual([untied.status, dx(untied.json.deliverables).usedContext, dx(untied.json.deliverables).removedSources ?? 0], [200, [], 0]);
    const plan3 = (await t.call('POST', '/workspaces/ws_studio/objects', { type: 'Decision', provenance: 'Asset Derived', title: 'برنامهٔ پست', content: 'هر هفته سه پست', nodeId: 'offer', source: { kind: 'asset', outputId: 'd_x', at: new Date().toISOString() } })).json.object;
    const moved = await t.call('PATCH', `/workspaces/ws_studio/objects/${plan3.id}`, { content: 'هر هفته دو پست' });
    assert.equal(moved.json.stale.find((x: any) => x.deliverableId === 'd_x')?.reasons[0].objectId, plan3.id);
    const forbidden = await t.call('POST', '/workspaces/ws_studio/objects', {
      type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: 'مستقیم', content: 'نباید حقیقت شود', nodeId: 'offer',
      source: { kind: 'note', thoughtId: (await t.call('POST', '/workspaces/ws_studio/thoughts/derive', { parentIds: [thought.id], nodeId: 'offer', kind: 'idea', text: 'فکر چهارم' })).json.thought.id, at: '2026-03-01T00:00:00Z' },
    });
    assert.equal(forbidden.status, 403, 'the plain objects API (bulk input, AI answers) never makes confirmed Truth from a thought');
    const confirmed = await t.call('PATCH', `/workspaces/ws_studio/objects/${promotedProposal.id}`, { status: 'Confirmed' });
    assert.equal(confirmed.json.object.status, 'Confirmed', 'the existing user confirmation path remains authoritative');
  } finally { t.close(); }
});

test('files over the API: 25MB cap and type check', async () => {
  const t = await boot(() => decide);
  try {
    await t.call('POST', '/bootstrap', {});
    const bad = new FormData(); bad.set('file', new Blob(['x']), 'virus.exe');
    const r = await fetch(`${t.base}/workspaces/ws_studio/files`, { method: 'POST', body: bad });
    assert.equal(r.status, 422);
    const big = new FormData(); big.set('file', new Blob([Buffer.alloc(26 * 1024 * 1024, 65)]), 'big.txt');
    const r2 = await fetch(`${t.base}/workspaces/ws_studio/files`, { method: 'POST', body: big });
    assert.equal(r2.status, 413);
    assert.match(((await r2.json()) as any).error.message, /۲۵ مگابایت/);
  } finally { t.close(); }
});

const specOf = (id: string, deps: Array<[string, string[]]>) => ({
  id, title: 'جریان سفارشی', target: 'هدف', description: '', requiredContext: [], suggestedContext: [], optionalContext: [], guardrails: ['بدون وعدهٔ بی‌پشتوانه'],
  deliverables: deps.map(([did, dependsOn], i) => ({ id: did, title: `خروجی ${did}`, type: 'Asset', description: '', order: i + 1, dependsOn, outputBand: 'short', acceptanceCriteria: ['معیار'] })),
});

test('custom specs: every workspace may make one (no plan); cycles are refused with the cycle named', async () => {
  const t = await boot(() => decide);
  try {
    await t.call('POST', '/bootstrap', {});
    const ok = await t.call('PUT', '/workspaces/ws_studio/specs/s1', specOf('s1', [['a', []], ['b', ['a']]]));
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.json.spec.deliverables[1].dependsOn, ['a']);
    const cyc = await t.call('PUT', '/workspaces/ws_studio/specs/s2', specOf('s2', [['a', ['b']], ['b', ['a']]]));
    assert.equal(cyc.status, 400);
    assert.match(cyc.json.error.message, /چرخه‌ای/);
    assert.equal((await t.call('PUT', '/workspaces/ws_course/specs/s3', specOf('s3', [['a', []]]))).status, 200, 'the personal sample may make one too');
    assert.equal((await t.call('GET', '/workspaces/ws_studio/state')).json.specs.length, 1);
  } finally { t.close(); }
});

test('gap: ambiguity is judged once per object version and cached; editing the object asks again', async () => {
  const t = await boot((c) => (isCheckCall(c) ? answerChecks(c, ['o0']) : decide));
  try {
    await t.call('POST', '/bootstrap', {});
    const r1 = await t.call('POST', '/workspaces/ws_studio/gap/judge', { objectIds: ['ctx_audience'] });
    assert.deepEqual([r1.json.judgments.ctx_audience.ambiguous, r1.json.judgments.ctx_audience.version], [true, 1]);
    const calls = t.p.calls.length;
    await t.call('POST', '/workspaces/ws_studio/gap/judge', { objectIds: ['ctx_audience'] });
    assert.equal(t.p.calls.length, calls, 'cached: no second model call');
    assert.ok(r1.json.ledger.some((l: any) => l.mode === 'gap_judge'));
    await t.call('PATCH', '/workspaces/ws_studio/objects/ctx_audience', { content: 'مخاطب دقیق‌تر: طراحان فریلنسر ارشد' });
    await t.call('POST', '/workspaces/ws_studio/gap/judge', { objectIds: ['ctx_audience'] });
    assert.equal(t.p.calls.length, calls + 1);
    assert.equal((await t.call('GET', '/workspaces/ws_studio/state')).json.judgments.ctx_audience.version, 2);
  } finally { t.close(); }
});

test('Context Coach: separate daily fair-use cap, counted only after a successful answer', async () => {
  let fail = false;
  const coachCap = LIMITS.coachPerDay;
  LIMITS.coachPerDay = 5;
  const t = await boot((c) => (JSON.stringify(c.schema ?? '').includes('ambiguities') ? (fail ? Object.assign(new Error('x'), { status: 500 }) : { questions: ['چه کسی؟'], ambiguities: [], proposals: [{ type: 'Fact', title: 'الف', content: 'ب', nodeId: 'business' }] }) : decide));
  try {
    await t.call('POST', '/bootstrap', {});
    const q0 = (await t.call('GET', '/workspaces/ws_course/coach/quota')).json;
    assert.deepEqual([q0.limit, q0.used], [5, 0], 'the cap is read from LIMITS');
    assert.equal((await t.call('GET', '/workspaces/ws_studio/coach/quota')).json.limit, 5, 'the same for every workspace');
    fail = true;
    assert.notEqual((await t.call('POST', '/workspaces/ws_course/coach', { scope: 'node', nodeId: 'me', text: 'متن' })).status, 200);
    assert.equal((await t.call('GET', '/workspaces/ws_course/coach/quota')).json.used, 0, 'failed answers are not counted');
    fail = false;
    for (let i = 0; i < 5; i++) assert.equal((await t.call('POST', '/workspaces/ws_course/coach', { scope: 'node', nodeId: 'me', text: 'متن' })).status, 200);
    const sixth = await t.call('POST', '/workspaces/ws_course/coach', { scope: 'node', nodeId: 'me', text: 'متن' });
    assert.equal(sixth.status, 429);
    assert.match(sixth.json.error.message, /سقف روزانه/);
    // the coach only proposes: nothing was written to the tree
    const st = (await t.call('GET', '/workspaces/ws_course/state')).json;
    assert.ok(!st.objects.some((o: any) => o.title === 'الف'), 'no coach proposal became an object');
    assert.ok(st.ledger.some((l: any) => l.mode === 'coach'));
    assert.equal((await t.call('POST', '/workspaces/ws_studio/coach', { scope: 'onboarding', nodeId: 'business', text: 'متن' })).status, 200, 'the other workspace has its own cap');
  } finally { LIMITS.coachPerDay = coachCap; t.close(); }
});

import { LIMITS } from '../src/core/limits.ts';

test('judgements we pay for are capped per day (fair use); the usage endpoint shows every meter', async () => {
  const t = await boot((c) => (isCheckCall(c) ? answerChecks(c) : decide));
  const before = LIMITS.decisionJudgmentsPerDay;
  LIMITS.decisionJudgmentsPerDay = 2;
  try {
    await t.call('POST', '/bootstrap', {});
    const r = await t.call('POST', '/workspaces/ws_studio/gap/judge', { objectIds: ['ctx_domain', 'ctx_audience', 'ctx_problem'] });
    assert.equal(r.json.limited, true);
    assert.equal(Object.keys(r.json.judgments).length, 2, 'only the 2 judgements the limit allows today were made');
    const u = (await t.call('GET', '/workspaces/ws_studio/usage')).json;
    assert.equal(u.judgmentsToday, 2);
    assert.deepEqual([u.objects > 0, u.coachToday, u.fileTokens], [true, 0, 0]);
    assert.equal('planId' in u, false);
    assert.equal('byokCostUsd' in u, false);
    const again = await t.call('POST', '/workspaces/ws_studio/gap/judge', { objectIds: ['ctx_problem'] });
    assert.equal(again.json.limited, true);
    assert.equal(Object.keys(again.json.judgments).length, 2, 'nothing more today');
  } finally { LIMITS.decisionJudgmentsPerDay = before; t.close(); }
});

test('fair-use limits over the API: object cap (403 with a Persian message) and workspace cap', async () => {
  const t = await boot(() => decide);
  try {
    await t.call('POST', '/bootstrap', {});
    const wsCap = LIMITS.workspaces;
    LIMITS.workspaces = 2;
    const created: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await t.call('PUT', `/workspaces/ws_x${i}`, { id: `ws_x${i}`, name: `x${i}`, slug: `x${i}`, description: '', todayChatCount: 0, createdAt: new Date().toISOString() });
      created.push(String(r.status));
      if (r.status === 403) assert.match(r.json.error.message, /بایگانی/);
    }
    LIMITS.workspaces = wsCap;
    assert.deepEqual(created, ['403', '403', '403'], 'the user already has 2 workspaces and the limit is 2');
    const cap = LIMITS.maxObjects;
    // the personal sample already holds some objects: the cap leaves room for exactly one more
    const held = (await t.call('GET', '/workspaces/ws_course/state')).json.objects.filter((o: any) => o.status !== 'Archived' && o.status !== 'Superseded').length;
    LIMITS.maxObjects = held + 1;
    try {
      const ok = await t.call('POST', '/workspaces/ws_course/objects', { type: 'Fact', provenance: 'User Input', title: 'الف', content: 'ب', nodeId: 'me' });
      assert.equal(ok.status, 200);
      const over = await t.call('POST', '/workspaces/ws_course/objects', { type: 'Fact', provenance: 'User Input', title: 'پ', content: 'ت', nodeId: 'me' });
      assert.equal(over.status, 403);
      assert.match(over.json.error.message, /سقف/);
      assert.doesNotMatch(over.json.error.message, /پلن|ارتقا/);
    } finally { LIMITS.maxObjects = cap; }
  } finally { t.close(); }
});

test('manager ledger: real cost per workspace (no plan price); off unless MABDA_ADMIN', async () => {
  const off = await boot(() => decide);
  try {
    await off.call('POST', '/bootstrap', {});
    assert.equal((await off.call('GET', '/admin/cost-report')).status, 404);
  } finally { off.close(); }
  const t = await boot((c) => (JSON.stringify(c.schema ?? '').includes('ambiguities') ? { questions: [], ambiguities: [], proposals: [] } : decide), { admin: true });
  try {
    await t.call('POST', '/bootstrap', {});
    await t.call('POST', '/workspaces/ws_studio/coach', { scope: 'node', nodeId: 'business', text: 'متن' });
    await t.call('POST', '/workspaces/ws_studio/ledger', { id: 'led_byok', timestamp: new Date().toISOString(), workspaceId: 'ws_studio', action: 'x', mode: 'auto', inputTokens: 1, outputTokens: 1, estimatedAiCostUsd: 5, status: 'completed', byok: true });
    const r = (await t.call('GET', '/admin/cost-report')).json;
    const row = r.rows.find((x: any) => x.workspaceId === 'ws_studio');
    assert.equal('priceUsd' in row, false);
    assert.ok(row.ourCostUsd > 0 && row.ourCostUsd < 1, 'only the coach call is ours');
    assert.equal('byokCostUsd' in row, false, 'legacy user-paid cost is not exposed as a current product metric');
    assert.deepEqual(row.lines.map((l: any) => l.category).includes('coach'), true);
  } finally { t.close(); }
});

import { PACK_MARKER_RE } from '../src/core/contextPack.ts';
import { openDatabase } from './db/database.ts';

test('Context pack: built on the server, size reported, lineage stored; Starter spec/limits do not matter for reading', async () => {
  const t = await boot(() => decide);
  try {
    await t.call('POST', '/bootstrap', {});
    const p = await t.call('POST', '/workspaces/ws_studio/packs', { specId: 'main_positioning', deliverableId: 'del_positioning_statement' });
    assert.equal(p.status, 200);
    assert.match(p.json.markdown, PACK_MARKER_RE);
    assert.equal(p.json.markdown.match(PACK_MARKER_RE)![1], p.json.id);
    assert.ok(p.json.tokens > 100 && p.json.chars === p.json.markdown.length);
    assert.match(p.json.markdown, /## خروجی: عنوان خروجی/);
    assert.ok(p.json.counts.confirmed >= 5);
    const list = (await t.call('GET', '/workspaces/ws_studio/packs')).json.packs;
    assert.equal(list[0].id, p.json.id);
    assert.equal((await t.call('POST', '/workspaces/ws_studio/packs', { specId: 'nope' })).status, 404);
  } finally { t.close(); }
});

test('AI request copied with no line: recorded (no 400), named by where it is about, and the request is kept for «درخواست دوباره»', async () => {
  const t = await boot(() => decide);
  try {
    await t.call('POST', '/bootstrap', {});
    const r = await t.call('POST', '/workspaces/ws_studio/ai-requests', { kind: 'draft', request: '', record: true, withChildren: true });
    assert.equal(r.status, 200);
    const got = await t.call('GET', `/workspaces/ws_studio/packs/${r.json.packId}`);
    assert.equal(got.status, 200);
    assert.match(got.json.pack.title, /کل /);
    assert.equal(got.json.pack.request.kind, 'draft');
    assert.equal(got.json.pack.request.request, '');
    assert.equal(got.json.pack.request.withChildren, true);
    assert.equal((await t.call('GET', '/workspaces/ws_studio/packs/nope_missing')).status, 404);
  } finally { t.close(); }
});

test('paste import: headings are parsed for free (no model call); the pack marker gives the lineage; no headings → decision layer; no AI → one honest raw block', async () => {
  const t = await boot((c) => (JSON.stringify(c.schema ?? '').includes('"items"') ? { items: [{ kind: 'fact', title: 'بودجه', markdown: 'بودجه پنجاه میلیون است.' }, { kind: 'asset', title: 'متن', markdown: 'متن کامل خروجی' }, { kind: 'nope', title: 'x', markdown: 'y' }] } : decide));
  try {
    await t.call('POST', '/bootstrap', {});
    const pack = (await t.call('POST', '/workspaces/ws_studio/packs', { specId: 'main_positioning' })).json;
    const calls = t.p.calls.length;
    const answer = `${pack.markdown.split('\n')[0]}\n## Decision: تمرکز\nروی فریلنسرها.\n## Asset: جمله\nمتن کامل`;
    const r = (await t.call('POST', '/workspaces/ws_studio/imports/parse', { text: answer })).json;
    assert.equal(r.method, 'headings');
    assert.deepEqual(r.blocks.map((b: any) => b.kind), ['decision', 'asset'], 'the marker line is bookkeeping, not a block');
    assert.equal(r.packId, pack.id, 'the marker the pack put in the text finds its pack');
    assert.ok(r.usedContext.length >= 5);
    assert.equal(t.p.calls.length, calls, 'headings → no model call');

    const ai = (await t.call('POST', '/workspaces/ws_studio/imports/parse', { text: 'متن آزاد بدون هیچ سرتیتر. بودجه پنجاه میلیون است. این هم متن کامل.', packId: pack.id })).json;
    assert.equal(ai.method, 'ai');
    assert.deepEqual(ai.blocks.map((b: any) => b.kind), ['fact', 'asset'], 'unknown kinds are dropped');
    assert.equal(ai.packId, pack.id);
    assert.ok(ai.ledger.some((l: any) => l.mode === 'import_parse'));
  } finally { t.close(); }
  const raw = await boot(() => decide); // the mock answers with routing JSON: not a parse result → honest fallback
  try {
    await raw.call('POST', '/bootstrap', {});
    const r = (await raw.call('POST', '/workspaces/ws_studio/imports/parse', { text: 'فقط یک متن ساده' })).json;
    assert.equal(r.method, 'raw');
    assert.equal(r.blocks.length, 1);
    assert.equal(r.blocks[0].markdown, 'فقط یک متن ساده', 'the text is kept as is — nothing invented');
    assert.match(r.warning, /سرتیتر/);
    assert.equal((await raw.call('POST', '/workspaces/ws_studio/imports/parse', { text: '   ' })).status, 400);
  } finally { raw.close(); }
  // a copy with no model at all (the test copy): one calm block, no «failed» and no «try again later» that would never come true
  const none = await boot(() => decide, { noKey: true });
  try {
    await none.call('POST', '/bootstrap', {});
    const r = (await none.call('POST', '/workspaces/ws_studio/imports/parse', { text: 'فقط یک متن ساده' })).json;
    assert.equal(r.method, 'raw');
    assert.equal(r.blocks[0].markdown, 'فقط یک متن ساده');
    // §۹۸: the review shows one item and the button that cuts it; there is nothing to warn about
    assert.equal(r.warning, undefined);
    assert.equal(none.p.calls.length, 0, 'no model is called');
  } finally { none.close(); }
});

test('semantic contradictions: code picks candidate pairs, the decision layer judges each once (cached per version), the plan and the daily cap apply, resolution keeps history', async () => {
  const t = await boot((c) => (isCheckCall(c) ? answerChecks(c, ['p0', 'p1', 'p2']) : decide));
  try {
    await t.call('POST', '/bootstrap', {});
    const mk = (title: string, content: string, slotKey: string) => t.call('POST', '/workspaces/ws_studio/objects', { type: 'Decision', provenance: 'User Input', title, content, nodeId: 'business', slotKey });
    const x = (await mk('مخاطب اول', 'فریلنسرهای طراح', 'audience_x')).json.object;
    const y = (await mk('مخاطب دوم', 'سازمان‌های بزرگ', 'audience_x')).json.object;
    const calls = t.p.calls.length;
    const r1 = (await t.call('POST', '/workspaces/ws_studio/contradictions/judge', {})).json;
    assert.ok(r1.judged >= 2 && r1.judged <= 4, 'the same-slot pair + the sample-data pairs the structural rules propose (candidates only; the model decides)');
    assert.equal(t.p.calls.length, calls + 1, 'one decision call for all pairs');
    const pj = r1.pairJudgments.find((j: any) => j.key === [x.id, y.id].sort().join('|'));
    assert.equal(pj.conflict, true);
    assert.match(pj.reason, /^دلیل رد p\d$/);
    assert.ok(!JSON.stringify(r1).includes('probability'), 'no confidence in the payload');
    assert.ok(r1.ledger.some((l: any) => l.mode === 'contradiction'));
    assert.equal((await t.call('POST', '/workspaces/ws_studio/contradictions/judge', {})).json.judged, 0, 'cached for these versions');
    // scoped call (what the client sends after an edit): only pairs that involve the named objects
    await t.call('PATCH', `/workspaces/ws_studio/objects/${x.id}`, { content: 'فریلنسرهای طراح و برنامه‌نویس' });
    const callsBefore = t.p.calls.length;
    assert.equal((await t.call('POST', '/workspaces/ws_studio/contradictions/judge', { objectIds: ['nobody'] })).json.judged, 0, 'an unrelated scope judges nothing');
    assert.equal(t.p.calls.length, callsBefore, 'and does not call the model');
    assert.ok((await t.call('POST', '/workspaces/ws_studio/contradictions/judge', { objectIds: [x.id] })).json.judged >= 1);
    await t.call('PATCH', `/workspaces/ws_studio/objects/${y.id}`, { content: 'سازمان‌های بزرگ و دولتی' });
    assert.equal((await t.call('POST', '/workspaces/ws_studio/contradictions/judge', {})).json.judged, 1, 'an edited object is judged again');

    // resolve: keep x → y becomes Superseded by x (history kept, relationship added), the pair is resolved
    const res = (await t.call('POST', '/workspaces/ws_studio/contradictions/resolve', { aId: x.id, bId: y.id, action: 'keep', keepId: x.id })).json;
    const yy = res.objects.find((o: any) => o.id === y.id);
    assert.deepEqual([yy.status, yy.supersededById], ['Superseded', x.id]);
    assert.ok(res.relationships.some((rel: any) => rel.type === 'supersedes' && rel.sourceId === x.id && rel.targetId === y.id));
    assert.equal(res.pairJudgments.find((j: any) => j.key === [x.id, y.id].sort().join('|')).resolution, `kept:${x.id}`);
    assert.equal((await t.call('POST', '/workspaces/ws_studio/contradictions/judge', {})).json.judged, 0);
    // «واگرد»: y is what it was, the supersedes edge is gone, the pair has its earlier verdict and is open again
    const verdict = res.pairJudgments.find((j: any) => j.key === [x.id, y.id].sort().join('|'));
    assert.ok(res.undoId);
    const back = (await t.call('POST', '/workspaces/ws_studio/contradictions/resolve', { aId: x.id, bId: y.id, action: 'unkeep', undoId: res.undoId })).json;
    const y2 = back.objects.find((o: any) => o.id === y.id);
    assert.deepEqual([y2.status, y2.supersededById ?? null], ['Confirmed', null]);
    assert.ok(!back.relationships.some((rel: any) => rel.type === 'supersedes' && rel.targetId === y.id));
    const open = back.pairJudgments.find((j: any) => j.key === verdict.key);
    assert.deepEqual([open.conflict, open.resolution], [true, null], 'the pair is a contradiction again, as judged before');
    assert.equal((await t.call('POST', '/workspaces/ws_studio/contradictions/resolve', { aId: x.id, bId: y.id, action: 'unkeep', undoId: res.undoId })).status, 400, 'undone once');
    assert.equal((await t.call('GET', '/workspaces/ws_studio/archive')).json.removals.some((r: any) => r.kind === 'keep'), false, 'not a removal');
    assert.equal((await t.call('POST', '/workspaces/ws_studio/contradictions/resolve', { aId: x.id, bId: y.id, action: 'keep', keepId: 'ghost' })).status, 400);
  } finally { t.close(); }
});

test('contradiction resolution «both are right»: one object moves to another node and the pair is resolved; the daily judgement cap limits the run', async () => {
  const cap = LIMITS.decisionJudgmentsPerDay;
  LIMITS.decisionJudgmentsPerDay = 1;
  const t = await boot((c) => (isCheckCall(c) ? answerChecks(c, []) : decide));
  try {
    await t.call('POST', '/bootstrap', {});
    const mk = (title: string, content: string, slotKey: string) => t.call('POST', '/workspaces/ws_studio/objects', { type: 'Fact', provenance: 'User Input', title, content, nodeId: 'business', slotKey });
    const a = (await mk('الف', 'ادعای یک', 's1')).json.object;
    const b = (await mk('ب', 'ادعای دو', 's1')).json.object;
    await mk('پ', 'ادعای سه', 's2'); await mk('ت', 'ادعای چهار', 's2');
    const run = (await t.call('POST', '/workspaces/ws_studio/contradictions/judge', {})).json;
    assert.deepEqual([run.judged, run.limited], [1, true], 'cap of 1 judgement per day → only one of the two pairs');
    const res = (await t.call('POST', '/workspaces/ws_studio/contradictions/resolve', { aId: a.id, bId: b.id, action: 'separate', moveId: b.id, nodeId: 'offer' })).json;
    assert.equal(res.objects.find((o: any) => o.id === b.id).nodeId, 'offer');
    assert.equal(res.objects.find((o: any) => o.id === b.id).status, 'Confirmed', 'nothing is superseded or deleted');
    assert.equal(res.pairJudgments.find((j: any) => j.resolution === 'separated').conflict, false);
    // «واگرد»: the claim goes back and the pair is open again (no verdict before it → none after)
    const back = (await t.call('POST', '/workspaces/ws_studio/contradictions/resolve', { aId: a.id, bId: b.id, action: 'unseparate', moveId: b.id, nodeId: a.nodeId })).json;
    assert.equal(back.objects.find((o: any) => o.id === b.id).nodeId, a.nodeId);
    assert.ok(!back.pairJudgments.some((j: any) => j.resolution === 'separated'), 'the pair is open again');
    assert.equal((await t.call('POST', '/workspaces/ws_studio/contradictions/resolve', { aId: a.id, bId: b.id, action: 'unseparate', moveId: b.id, nodeId: 'ghost' })).status, 400);
  } finally { LIMITS.decisionJudgmentsPerDay = cap; t.close(); }
});

test('memory import: PROPOSED + Imported objects, each quote is kept only if it really occurs in the pasted text; an AI error is a structured error and creates nothing', async () => {
  const MEMORY = 'کاربر یک آژانس طراحی دارد. مخاطب اصلی او فریلنسرهای طراح هستند.\nبودجهٔ بازاریابی ماهانه ۱۰ میلیون تومان است.';
  let fail = false;
  const t = await boot((c) => (JSON.stringify(c.schema ?? '').includes('"objects"')
    ? (fail ? Object.assign(new Error('boom'), { status: 500 }) : { objects: [
      { type: 'Decision', title: 'مخاطب اصلی', content: 'فریلنسرهای طراح', nodeId: 'business', quote: 'مخاطب اصلی او فریلنسرهای طراح هستند.' },
      { type: 'Fact', title: 'بودجه', content: 'ده میلیون تومان در ماه', nodeId: 'ghost', quote: 'بودجهٔ تبلیغات سالانه ۵۰۰ میلیون است' },
    ] })
    : decide));
  try {
    await t.call('POST', '/bootstrap', {});
    const r = await t.call('POST', '/workspaces/ws_studio/memory/import', { text: MEMORY, sourceLabel: 'ChatGPT' });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.created.map((o: any) => [o.status, o.provenance, o.source.kind, o.source.label]), [['Proposed', 'Imported', 'paste', 'حافظهٔ ChatGPT'], ['Proposed', 'Imported', 'paste', 'حافظهٔ ChatGPT']]);
    assert.equal(r.json.created[0].source.quote, 'مخاطب اصلی او فریلنسرهای طراح هستند.');
    assert.equal(r.json.created[1].source.quote, undefined, 'a fabricated quote is dropped');
    assert.equal(r.json.created[1].nodeId, 'business', 'unknown node falls back');
    assert.ok(r.json.ledger.some((l: any) => l.mode === 'memory_import'));
    assert.equal((await t.call('POST', '/workspaces/ws_studio/memory/import', { text: ' ' })).status, 400);
    fail = true;
    const before = (await t.call('GET', '/workspaces/ws_studio/state')).json.objects.length;
    const bad = await t.call('POST', '/workspaces/ws_studio/memory/import', { text: MEMORY, sourceLabel: 'Claude' });
    assert.ok(bad.status >= 500 || bad.status === 429);
    assert.ok(bad.json.error.message && bad.json.error.retryable !== undefined, 'a structured AiError the UI shows with «دوباره»');
    assert.equal((await t.call('GET', '/workspaces/ws_studio/state')).json.objects.length, before, 'nothing is created on failure and no canned text appears');
  } finally { t.close(); }
});

test('focused thread: cheap model, context = this node + its parents only, proposals clamped to THIS node (Proposed), summary saved as a note; errors create nothing', async () => {
  let fail = false;
  const t = await boot((c) => {
    if (c.kind === 'stream' || c.kind === 'generate') {
      if (fail) return Object.assign(new Error('boom'), { status: 500 });
      return { blocks: [
        block('b1', 'پیش‌نویس بخش پیشنهاد'),
        block('b2', 'قیمت پایه', { kind: 'fact', proposal: { type: 'Fact', title: 'قیمت پایه', content: 'پنج میلیون تومان', nodeId: 'business', reason: 'گفته شد' } }),
      ] };
    }
    if (JSON.stringify(c.schema ?? '').includes('"summary"')) return { summary: 'قیمت پایه تعیین شد.' };
    return isDecision(c) ? decide : { blocks: [block('b1', 'x')] };
  });
  try {
    await t.call('POST', '/bootstrap', {});
    const st = (await t.call('GET', '/workspaces/ws_studio/state')).json;
    const offerParents = new Set<string>(['offer']);
    for (let n = st.nodes.find((x: any) => x.id === 'offer'); n?.parentId; n = st.nodes.find((x: any) => x.id === n.parentId)) offerParents.add(n.parentId);
    const outside = st.objects.filter((o: any) => !offerParents.has(o.nodeId) && o.status !== 'Superseded' && o.status !== 'Archived');
    assert.ok(outside.length > 0, 'the seed has context outside the node and its parents');

    const r = await t.call('POST', '/workspaces/ws_studio/threads/offer/turn', { message: 'قیمت را بنویس', history: [] });
    assert.equal(r.status, 200);
    assert.equal(r.json.created.length, 1);
    assert.deepEqual([r.json.created[0].status, r.json.created[0].nodeId, r.json.created[0].source.kind], ['Proposed', 'offer', 'chat'], 'out-of-scope proposal is clamped to the thread node');
    assert.ok(r.json.ledger.some((l: any) => l.mode === 'thread'));

    const call = t.p.calls.find((c) => c.kind === 'stream' || c.kind === 'generate')!;
    assert.match(call.spec.modelId, /flash-lite/, 'always the cheap tier');
    const prompt = `${call.prompt.prefix ?? ''}\n${call.prompt.user}`;
    for (const o of outside) assert.ok(!prompt.includes(o.content), `context outside the node/parents must not reach the model: ${o.title}`);
    assert.doesNotMatch(prompt, /\d\s*%|درصد اطمینان/);

    const fin = await t.call('POST', '/workspaces/ws_studio/threads/offer/finish', { transcript: [{ role: 'user', content: 'قیمت را بنویس' }, { role: 'assistant', content: 'پیش‌نویس بخش پیشنهاد' }] });
    assert.equal(fin.status, 200);
    assert.equal(fin.json.note.nodeId, 'offer');
    assert.match(fin.json.note.content, /قیمت پایه تعیین شد/);

    assert.equal((await t.call('POST', '/workspaces/ws_studio/threads/offer/turn', { message: ' ' })).status, 400);
    assert.equal((await t.call('POST', '/workspaces/ws_studio/threads/ghost/turn', { message: 'سلام' })).status, 404);
    fail = true;
    const before = (await t.call('GET', '/workspaces/ws_studio/state')).json.objects.length;
    const bad = await t.call('POST', '/workspaces/ws_studio/threads/offer/turn', { message: 'دوباره', history: [] });
    assert.ok(bad.status >= 500 || bad.status === 429);
    assert.ok(bad.json.error.message && bad.json.error.retryable !== undefined);
    assert.equal((await t.call('GET', '/workspaces/ws_studio/state')).json.objects.length, before, 'no canned reply, nothing created');
  } finally { t.close(); }
});

test('an output is not Context: «پیشنهاد دانش از این خروجی» makes Proposed objects with a verified quote (Asset Derived); Asset objects are refused', async () => {
  const text = 'قیمت پایه ماهانه پنج میلیون تومان است. مخاطب ما طراحان فریلنسر هستند.';
  const t = await boot((c) => (JSON.stringify(c.schema ?? '').includes('"objects"')
    ? { objects: [
      { type: 'Fact', title: 'قیمت پایه', content: 'پنج میلیون تومان در ماه', nodeId: 'offer', quote: 'قیمت پایه ماهانه پنج میلیون تومان است.' },
      { type: 'Decision', title: 'مخاطب', content: 'طراحان فریلنسر', nodeId: 'business', quote: 'عبارت ساختگی که در متن نیست' },
    ] } : decide));
  try {
    await t.call('POST', '/bootstrap', {});
    const before = (await t.call('GET', '/workspaces/ws_studio/state')).json;
    assert.equal((await t.call('PUT', '/workspaces/ws_studio/deliverables/del_x', { ...before.deliverables[0], id: 'del_x', title: 'خروجی آزمایشی', content: text, usedContext: [] })).status, 200);
    const r = await t.call('POST', '/workspaces/ws_studio/deliverables/del_x/extract', {});
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.created.map((o: any) => [o.type, o.status, o.provenance, o.source.kind, o.source.label]), [['Fact', 'Proposed', 'Asset Derived', 'asset', 'خروجی آزمایشی'], ['Decision', 'Proposed', 'Asset Derived', 'asset', 'خروجی آزمایشی']]);
    assert.equal(r.json.created[0].source.quote, 'قیمت پایه ماهانه پنج میلیون تومان است.');
    assert.equal(r.json.created[1].source.quote, undefined, 'a quote that is not in the text is dropped');
    assert.ok(r.json.ledger.some((l: any) => l.mode === 'asset_extract'));
    assert.equal((await t.call('POST', '/workspaces/ws_studio/objects', { type: 'Asset', status: 'Confirmed', provenance: 'User Input', title: 'x', content: 'y', nodeId: 'business' })).status, 400);
    assert.equal((await t.call('POST', '/workspaces/ws_studio/deliverables/ghost/extract', {})).status, 404);
  } finally { t.close(); }
});

test('replacement reason goes to the Change log, not into the object text; review-accept writes a Change; state carries the log', async () => {
  const t = await boot(() => decide);
  try {
    await t.call('POST', '/bootstrap', {});
    const r = await t.call('POST', '/workspaces/ws_studio/objects/ctx_audience/supersede', { type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: 'مخاطب اصلی', content: 'متن تازه', nodeId: 'business', reason: 'بازخورد مشتری‌ها' });
    assert.equal(r.status, 200);
    assert.equal(r.json.object.content, 'متن تازه');
    const st = (await t.call('GET', '/workspaces/ws_studio/state')).json;
    const sup = st.changes.find((c: any) => c.objectId === 'ctx_audience' && c.kind === 'superseded');
    assert.equal(sup.reason, 'بازخورد مشتری‌ها');
    assert.equal(sup.actor, 'user');
    assert.ok(!st.objects.some((o: any) => o.content.includes('دلیل جایگزینی')));
    const acc = await t.call('POST', `/workspaces/ws_studio/objects/${r.json.object.id}/review-accept`, {});
    assert.equal(acc.json.change.kind, 'review_accepted');
    assert.equal((await t.call('POST', '/workspaces/ws_studio/objects/ghost/review-accept', {})).status, 404);
    const log = (await t.call('GET', `/workspaces/ws_studio/changes/log?objectId=${r.json.object.id}`)).json.changes;
    assert.deepEqual(log.map((c: any) => c.kind), ['created', 'review_accepted']);
  } finally { t.close(); }
});

test('proposal inbox: accept / reject / replace each write a Change with the optional reason; replace supersedes the old object', async () => {
  const t = await boot(() => decide);
  try {
    await t.call('POST', '/bootstrap', {});
    const mk = async (body: object) => (await t.call('POST', '/workspaces/ws_studio/objects', { type: 'Decision', provenance: 'AI Suggested', nodeId: 'offer', ...body })).json.object;
    const base = await mk({ status: 'Confirmed', provenance: 'User Input', title: 'قیمت پایه', content: 'پنج میلیون' });
    const p1 = await mk({ status: 'Proposed', provenance: 'Imported', title: 'قیمت پایه', content: 'هفت میلیون', source: { kind: 'paste', label: 'پاسخ چسبانده‌شده', at: new Date().toISOString() } });
    const r = await t.call('POST', `/workspaces/ws_studio/objects/${p1.id}/replace`, { replacesId: base.id, reason: 'بودجهٔ جدید' });
    assert.equal(r.status, 200);
    const byId = (id: string) => r.json.objects.find((o: any) => o.id === id);
    assert.deepEqual([byId(base.id).status, byId(base.id).supersededById, byId(p1.id).status], ['Superseded', p1.id, 'Confirmed']);
    const log = (await t.call('GET', '/workspaces/ws_studio/changes/log')).json.changes;
    const of = (id: string) => log.filter((c: any) => c.objectId === id).map((c: any) => [c.kind, c.reason ?? null, c.actor]);
    assert.deepEqual(of(base.id).at(-1), ['superseded', 'بودجهٔ جدید', 'user']);
    assert.deepEqual(of(p1.id).at(-1), ['proposal_accepted', 'بودجهٔ جدید', 'user']);
    assert.equal((await t.call('POST', `/workspaces/ws_studio/objects/${base.id}/replace`, { replacesId: p1.id })).status, 400, 'only a proposal can replace');

    const p2 = await mk({ status: 'Proposed', title: 'لحن', content: 'رسمی' });
    const p3 = await mk({ status: 'Proposed', title: 'کانال', content: 'تلگرام' });
    await t.call('PATCH', `/workspaces/ws_studio/objects/${p2.id}`, { status: 'Confirmed', reason: 'با تیم هماهنگ شد' });
    await t.call('PATCH', `/workspaces/ws_studio/objects/${p3.id}`, { status: 'Archived', reason: 'ما تلگرام استفاده نمی‌کنیم' });
    const log2 = (await t.call('GET', '/workspaces/ws_studio/changes/log')).json.changes;
    const last = (id: string) => log2.filter((c: any) => c.objectId === id).at(-1);
    assert.deepEqual([last(p2.id).kind, last(p2.id).reason], ['proposal_accepted', 'با تیم هماهنگ شد']);
    assert.deepEqual([last(p3.id).kind, last(p3.id).reason], ['proposal_rejected', 'ما تلگرام استفاده نمی‌کنیم']);
    assert.ok(!JSON.stringify((await t.call('GET', '/workspaces/ws_studio/state')).json.objects).includes('ما تلگرام استفاده نمی‌کنیم'), 'reasons never enter object text');
  } finally { t.close(); }
});

test('decision board: dropping a card = declared meaning (accept / backward needs explicit confirmation / derived review → accept unchanged / rank is a Change); positions of free notes are display only', async () => {
  const t = await boot(() => decide);
  try {
    await t.call('POST', '/bootstrap', {});
    const mk = async (b: object) => (await t.call('POST', '/workspaces/ws_studio/objects', { type: 'Decision', provenance: 'User Input', nodeId: 'offer', ...b })).json.object;
    const c1 = await mk({ status: 'Confirmed', title: 'الف', content: 'الف' });
    const c2 = await mk({ status: 'Confirmed', title: 'ب', content: 'ب' });
    const p = await mk({ status: 'Proposed', provenance: 'Imported', title: 'پ', content: 'پ', source: { kind: 'paste', label: 'پاسخ چسبانده‌شده', at: new Date().toISOString() } });
    const move = (b: object) => t.call('POST', '/workspaces/ws_studio/canvas/decisions/move', b);

    // Proposed → «confirmed» column between c1 and c2 = the accept action, with the optional reason
    await move({ objectId: c1.id, lane: 'confirmed', afterId: c2.id });
    await move({ objectId: c2.id, lane: 'confirmed', beforeId: c1.id });
    const r = await move({ objectId: p.id, lane: 'confirmed', beforeId: c1.id, afterId: c2.id, reason: 'با تیم هماهنگ شد' });
    assert.equal(r.status, 200);
    assert.equal(r.json.objects.find((o: any) => o.id === p.id).status, 'Confirmed');
    const of = (id: string) => r.json.changes.filter((c: any) => c.objectId === id);
    assert.deepEqual([of(p.id).find((c: any) => c.kind === 'proposal_accepted').reason, of(p.id).find((c: any) => c.kind === 'proposal_accepted').actor], ['با تیم هماهنگ شد', 'user'], 'drag = accept, the actor is the user, not the AI that proposed it');
    const rank = (id: string) => r.json.canvas.decisions.find((i: any) => i.itemRef === `obj:${id}`).rank;
    assert.ok(rank(c1.id) < rank(p.id) && rank(p.id) < rank(c2.id), 'rank sits between its neighbours');
    assert.ok(of(p.id).some((c: any) => c.kind === 'edited' && c.after.rank !== undefined), 'a declared priority is a Change');

    // backward: refused without an explicit confirmation, recorded with it — never silent
    const refused = await move({ objectId: p.id, lane: 'thinking' });
    assert.equal(refused.status, 403);
    assert.equal((await t.call('GET', '/workspaces/ws_studio/state')).json.objects.find((o: any) => o.id === p.id).status, 'Confirmed');
    const back = await move({ objectId: p.id, lane: 'thinking', confirmBackward: true, reason: 'هنوز مطمئن نیستیم' });
    assert.equal(back.json.objects.find((o: any) => o.id === p.id).status, 'Proposed');
    assert.deepEqual(back.json.changes.filter((c: any) => c.objectId === p.id && c.kind === 'status_changed').map((c: any) => c.reason), ['هنوز مطمئن نیستیم']);

    // line between two cards: a typed Relation; «replaces» needs explicit confirmation
    assert.equal((await t.call('POST', '/workspaces/ws_studio/canvas/connect', { fromId: c2.id, toId: c1.id, type: 'depends_on' })).status, 200);
    assert.equal((await t.call('POST', '/workspaces/ws_studio/canvas/connect', { fromId: c2.id, toId: c2.id, type: 'depends_on' })).status, 400);
    assert.equal((await t.call('POST', '/workspaces/ws_studio/canvas/connect', { fromId: c2.id, toId: c1.id, type: 'friend' })).status, 400);
    assert.equal((await t.call('POST', '/workspaces/ws_studio/canvas/connect', { fromId: c2.id, toId: c1.id, type: 'supersedes' })).status, 403);

    // c1 changes → c2 (depends on c1) gets the derived «review» BADGE (it is not a column any more): it stays in «confirmed»,
    // dropping it there only orders it, and «accept unchanged» is its own explicit action
    await t.call('PATCH', `/workspaces/ws_studio/objects/${c1.id}`, { content: 'الف تازه' });
    const drop = await move({ objectId: c2.id, lane: 'confirmed' });
    assert.ok(!drop.json.changes.some((c: any) => c.objectId === c2.id && c.kind === 'review_accepted'), 'a drop within the column does not accept a review');
    const acc = await t.call('POST', `/workspaces/ws_studio/objects/${c2.id}/review-accept`, {});
    assert.ok(acc.json.changes.some((c: any) => c.objectId === c2.id && c.kind === 'review_accepted'));

    // dropping into another row moves the object to that node
    const moved = await move({ objectId: c2.id, lane: 'confirmed', nodeId: 'brand' });
    assert.equal(moved.json.objects.find((o: any) => o.id === c2.id).nodeId, 'brand');
    assert.equal((await t.call('POST', '/workspaces/ws_studio/canvas/decisions/reset', {})).json.canvas.decisions.length, 0, 'auto layout clears the declared ranks');
    assert.equal((await move({ objectId: c1.id, lane: 'nowhere' })).status, 400);
  } finally { t.close(); }
});

test('free-thinking zone: notes with coordinates stay Notes (never Context); «تبدیل به قلم دانش» makes a PROPOSED object', async () => {
  const t = await boot(() => decide);
  try {
    await t.call('POST', '/bootstrap', {});
    const made = await t.call('POST', '/workspaces/ws_studio/canvas/free/notes', { nodeId: 'offer', content: 'شاید قیمت را کم کنیم\nیک فکر خام', x: 40, y: 80 });
    const id = made.json.note.id;
    assert.deepEqual(made.json.canvas.free.find((i: any) => i.itemRef === `note:${id}`), { itemRef: `note:${id}`, x: 40, y: 80 });
    const before = (await t.call('GET', '/workspaces/ws_studio/state')).json.objects.length;
    await t.call('PUT', `/workspaces/ws_studio/canvas/free/items/${id}`, { x: 300, y: 10 });
    assert.equal((await t.call('GET', '/workspaces/ws_studio/state')).json.canvas.free[0].x, 300);
    assert.equal((await t.call('GET', '/workspaces/ws_studio/state')).json.objects.length, before, 'a note is not Context');
    // §۱۹۰: «بی‌بخش» is no section to fill in for her. Nothing is made, and the note and the thought are as they were
    for (const content of ['کاغذ بی‌بخش', '[فکر] فکر بی‌بخش']) {
      const loose = (await t.call('POST', '/workspaces/ws_studio/canvas/free/notes', { content })).json.note.id;
      const held = (await t.call('GET', '/workspaces/ws_studio/state')).json.thoughts.find((x: any) => x.sourceNoteId === loose);
      const r = await t.call('POST', held ? `/workspaces/ws_studio/thoughts/${held.id}/promote` : `/workspaces/ws_studio/canvas/free/notes/${loose}/to-knowledge`, { type: 'Constraint' });
      assert.deepEqual([r.status, r.json.error.message], [400, 'بخش نگهداری را انتخاب کن.']);
      const now = (await t.call('GET', '/workspaces/ws_studio/state')).json;
      assert.equal(now.objects.length, before); if (held) assert.equal(now.thoughts.find((x: any) => x.id === held.id).status, 'open');
      await t.call('DELETE', `/workspaces/ws_studio/notes/${loose}?thoughts=remove`);
    }
    const k = await t.call('POST', `/workspaces/ws_studio/canvas/free/notes/${id}/to-knowledge`, { type: 'Decision' });
    assert.deepEqual([k.json.object.status, k.json.object.type, k.json.object.title, k.json.object.source.kind], ['Confirmed', 'Decision', 'شاید قیمت را کم کنیم', 'note']);
    assert.ok(k.json.notes.some((n: any) => n.id === id), 'the note stays');
    const marked = (await t.call('POST', '/workspaces/ws_studio/canvas/free/notes', { nodeId: 'offer', content: '[ایده] کارگاه آنلاین\n[سؤال] چند نفر؟', x: 0, y: 0 })).json.note.id;
    const m = (await t.call('POST', `/workspaces/ws_studio/canvas/free/notes/${marked}/to-knowledge`, { type: 'Fact' })).json.object;
    assert.deepEqual([m.title, m.content], ['کارگاه آنلاین', 'کارگاه آنلاین\nچند نفر؟'], 'the thought signs are not part of a truth\'s words');
    // §۱۴۲: with no kind said, it is asked for, not guessed; the note is as it was
    // the board's own way knows the same rule: a row of one question, or of several thoughts with one among them (§۱۷۲)
    for (const content of ['[سؤال] کی بفرستیم؟', '[ایده] بستهٔ نمونه\n[سؤال] چند گرم باشد؟']) {
      const held = (await t.call('POST', '/workspaces/ws_studio/notes', { nodeId: 'offer', content })).json.note.id;
      assert.equal((await t.call('POST', `/workspaces/ws_studio/canvas/free/notes/${held}/to-knowledge`, { type: 'Fact' })).status, 400, content);
    }
    const unsaid = await t.call('POST', `/workspaces/ws_studio/canvas/free/notes/${marked}/to-knowledge`, {});
    assert.deepEqual([unsaid.status, unsaid.json.error.message], [400, 'نوع مقصد را انتخاب کن.']);
    assert.equal((await t.call('GET', '/workspaces/ws_studio/state')).json.notes.find((n: any) => n.id === marked).content, '[ایده] کارگاه آنلاین\n[سؤال] چند نفر؟');
    await t.call('DELETE', `/workspaces/ws_studio/notes/${marked}?thoughts=remove`);
    // §۸۴: free writing has no kind, and it goes to «مبنا» like any thought (the server refused it: «فکر قابل تبدیل پیدا نشد»)
    const free = (await t.call('POST', '/workspaces/ws_studio/canvas/free/notes', { nodeId: 'offer', content: '[فکر] شعبهٔ دوم', x: 0, y: 0 })).json.note.id;
    const th = (await t.call('GET', '/workspaces/ws_studio/state')).json.thoughts.find((x: any) => x.sourceNoteId === free);
    assert.equal(th.kind, null);
    const up = await t.call('POST', `/workspaces/ws_studio/thoughts/${th.id}/promote`, { type: 'Fact' });
    assert.deepEqual([up.status, up.json.object?.status, up.json.object?.content], [200, 'Confirmed', 'شعبهٔ دوم']);
    assert.equal(up.json.thoughts.find((x: any) => x.id === th.id).status, 'resolved', 'it left «فکر»');
    // §۹۸: an observation made from a thought is dated by the day the thought was written, not the day it was sorted
    const seen = (await t.call('POST', '/workspaces/ws_studio/canvas/free/notes', { nodeId: 'offer', content: '[فکر] مشتری رفت', x: 0, y: 0 })).json.note.id;
    t.db.prepare('UPDATE thoughts SET created_at = ? WHERE source_note_id = ?').run('2026-11-01T08:00:00.000Z', seen);
    const old = (await t.call('GET', '/workspaces/ws_studio/state')).json.thoughts.find((x: any) => x.sourceNoteId === seen);
    const obs = (await t.call('POST', `/workspaces/ws_studio/thoughts/${old.id}/promote`, { type: 'Observation' })).json.object;
    assert.equal(obs.observedOn, '2026-11-01');
    // through the form: the day and the words she left there; it still closes the thought and still names it as its origin
    const yesterday = (await t.call('POST', '/workspaces/ws_studio/canvas/free/notes', { nodeId: 'offer', content: '[ایده] دیروز دیدم در شکسته است' })).json.note.id;
    const y = (await t.call('GET', '/workspaces/ws_studio/state')).json.thoughts.find((x: any) => x.sourceNoteId === yesterday);
    const viaForm = await t.call('POST', `/workspaces/ws_studio/thoughts/${y.id}/promote`, { type: 'Observation', form: { title: 'در شکسته', content: 'در پارکینگ شکسته است', nodeId: y.nodeId, observedOn: '2026-10-30', source: { thoughtId: 'x' } } });
    assert.deepEqual([viaForm.json.object.title, viaForm.json.object.observedOn, viaForm.json.object.status, viaForm.json.object.source.thoughtId], ['در شکسته', '2026-10-30', 'Confirmed', y.id]);
    assert.equal(viaForm.json.thoughts.find((x: any) => x.id === y.id).status === 'open', false);
    await t.call('DELETE', `/workspaces/ws_studio/notes/${yesterday}?thoughts=remove`);
    await t.call('DELETE', `/workspaces/ws_studio/notes/${seen}?thoughts=remove`);
    await t.call('DELETE', `/workspaces/ws_studio/notes/${free}?thoughts=remove`);
    await t.call('DELETE', `/workspaces/ws_studio/notes/${id}`);
    assert.equal((await t.call('GET', '/workspaces/ws_studio/state')).json.canvas.free.length, 0, 'the position is removed with the note');
    assert.equal((await t.call('POST', '/workspaces/ws_studio/canvas/free/notes', { content: '  ' })).status, 400);
  } finally { t.close(); }
});

test('a card placed in the free space: only its drawn position is stored; the object is untouched; removing the card never removes the object', async () => {
  const t = await boot(() => decide);
  try {
    await t.call('POST', '/bootstrap', {});
    const o = (await t.call('POST', '/workspaces/ws_studio/objects', { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'یک واقعیت', content: 'متن', nodeId: 'business' })).json.object;
    const placed = await t.call('PUT', `/workspaces/ws_studio/canvas/free/objects/${o.id}`, { x: 120, y: 40 });
    assert.deepEqual(placed.json.canvas.free.find((i: any) => i.itemRef === `obj:${o.id}`), { itemRef: `obj:${o.id}`, x: 120, y: 40 });
    await t.call('PUT', `/workspaces/ws_studio/canvas/free/objects/${o.id}`, { x: 300, y: 90 });
    const st = (await t.call('GET', '/workspaces/ws_studio/state')).json;
    assert.equal(st.canvas.free.find((i: any) => i.itemRef === `obj:${o.id}`).x, 300);
    assert.deepEqual([st.objects.find((x: any) => x.id === o.id).version, st.changes.filter((c: any) => c.objectId === o.id).length], [1, 1], 'placing is not a change of the object');
    assert.equal((await t.call('PUT', '/workspaces/ws_studio/canvas/free/objects/nope', { x: 1, y: 1 })).status, 404);
    const removed = await t.call('DELETE', `/workspaces/ws_studio/canvas/free/objects/${o.id}`);
    assert.equal(removed.json.canvas.free.length, 0);
    assert.ok((await t.call('GET', '/workspaces/ws_studio/state')).json.objects.some((x: any) => x.id === o.id), 'the object stays');
  } finally { t.close(); }
});

test('weekly review: the last finish time is stored per workspace and travels with the state', async () => {
  const t = await boot(() => decide);
  try {
    await t.call('POST', '/bootstrap', {});
    assert.equal((await t.call('GET', '/workspaces/ws_studio/state')).json.weeklyReviewAt, null);
    const r = await t.call('POST', '/workspaces/ws_studio/weekly-review/done', {});
    assert.ok(Date.now() - new Date(r.json.weeklyReviewAt).getTime() < 5000);
    assert.equal((await t.call('GET', '/workspaces/ws_studio/state')).json.weeklyReviewAt, r.json.weeklyReviewAt);
    assert.equal((await t.call('GET', '/workspaces/ws_studio2/state')).status, 404, 'other workspaces have their own');
  } finally { t.close(); }
});

test('quick start: pasted TEXT goes through the same extraction (kind note), labelled as «متن چسبانده‌شده»; objects stay Proposed with their quote', async () => {
  const TEXT = 'ما یک آژانس طراحی هستیم. مخاطب اصلی ما فریلنسرهای طراح‌اند.';
  let kindSeen = '';
  const t = await boot((c) => { if (JSON.stringify(c.schema ?? '').includes('"objects"')) { kindSeen = c.prompt.user.includes('«حافظه»') ? 'memory' : 'note'; return { objects: [{ type: 'Fact', title: 'حوزه', content: 'آژانس طراحی', nodeId: 'business', quote: 'ما یک آژانس طراحی هستیم.' }] }; } return decide; });
  try {
    await t.call('POST', '/bootstrap', {});
    const r = await t.call('POST', '/workspaces/ws_studio/memory/import', { text: TEXT, sourceLabel: 'ChatGPT', mode: 'text' });
    assert.equal(r.status, 200);
    assert.deepEqual([r.json.created[0].status, r.json.created[0].source.label, r.json.created[0].source.quote], ['Proposed', 'متن چسبانده‌شده', 'ما یک آژانس طراحی هستیم.']);
    assert.equal(kindSeen, 'note', 'the text path does not claim to be another AI’s memory');
    assert.ok(r.json.ledger.some((l: any) => l.action === 'وارد کردن متن چسبانده‌شده'));
  } finally { t.close(); }
});

test('usage counters: any client adds a catalog key; only the admin reads them; free text is refused', async () => {
  const off = await boot(() => decide);
  try {
    assert.equal((await off.call('POST', '/usage', { feature: 'view.home' })).status, 200);
    assert.equal((await off.call('POST', '/usage', { feature: 'قیمت اشتراک' })).status, 400);
    assert.equal((await off.call('GET', '/admin/usage')).status, 404, 'without the admin switch the numbers are not served');
  } finally { off.close(); }
  const on = await boot(() => decide, { admin: true });
  try {
    await on.call('POST', '/usage', { feature: 'dialog.record' }); await on.call('POST', '/usage', { feature: 'dialog.record' });
    const r = (await on.call('GET', '/admin/usage')).json;
    assert.deepEqual(r.rows.map((x: any) => [x.feature, x.count]), [['dialog.record', 2]]);
  } finally { on.close(); }
});

test('showcase workspace: one click builds it; a second reset gives exactly the same state; it works through the normal routes (pack, usage) and is not counted', async () => {
  const t = await boot(() => decide);
  try {
    await t.call('POST', '/bootstrap', {});
    const aiCalls = t.p.calls.length;
    const first = await t.call('POST', '/demo/reset', {});
    assert.equal(first.status, 200);
    assert.equal(first.json.workspaceId, 'ws_demo');
    assert.equal(first.json.workspaces.find((w: any) => w.id === 'ws_demo').isDemo, true);
    const state = async () => { const { seq: _the_number_of_the_reading, ...st } = (await t.call('GET', '/workspaces/ws_demo/state')).json; return st; };
    const s1 = await state();
    // dirty it, reset again → identical
    await t.call('POST', '/workspaces/ws_demo/objects', { type: 'Fact', provenance: 'User Input', title: 'اضافی', content: 'x', nodeId: 'business' });
    await t.call('POST', '/workspaces/ws_demo/canvas/free/notes', { content: 'یادداشت اضافی', x: 1, y: 2 });
    await t.call('POST', '/workspaces/ws_demo/weekly-review/done', {});
    assert.equal((await t.call('POST', '/demo/reset', {})).status, 200);
    const s2 = await state();
    assert.deepEqual(s2, s1, 'reset twice → the same state');
    assert.equal(t.p.calls.length, aiCalls, 'building, resetting and opening the showcase never calls the AI');
    assert.ok(s1.objects.length >= 30 && s1.changes.length > 40 && s1.notes.length === 8 && s1.deliverables.length === 3 && s1.files.length === 1 && s1.specs.length === 3);
    assert.equal(s1.files[0].status, 'ready');
    assert.equal(s1.samples.length, 3, 'three grey examples');
    assert.deepEqual([s1.metrics.length, s1.measurements.length], [3, 12], 'three metrics with twelve recorded numbers');
    assert.equal(s1.objects.filter((o: any) => o.record?.metricExpectation).length, 4, 'four decisions state an expectation');
    assert.ok(!s1.objects.some((o: any) => o.sample), 'examples are not in the knowledge list');
    assert.equal((await t.call('GET', '/workspaces/ws_demo/saved-packs')).json.packs.length, 5, 'three packs and two saved requests');
    assert.equal((await t.call('GET', '/templates')).json.templates.length, 1, 'the user template survives a reset (it belongs to the user)');
    assert.equal(s1.ledger.length, 0, 'no usage is invented');
    assert.deepEqual(s1.judgments, {}, 'no AI judgement is stored');
    assert.deepEqual(s1.pairJudgments, []);
    assert.equal(s1.weeklyReviewAt, null);
    assert.equal(s1.stale.length, 2, 'one asset needs review from a direct effect, one from a dependency');
    // the other workspaces are untouched, and the showcase is not in the usage meter of the account
    assert.equal((await t.call('GET', '/workspaces')).json.workspaces.length, 3);
    const pack = await t.call('POST', '/workspaces/ws_demo/packs', {});
    assert.equal(pack.status, 200);
    assert.ok(pack.json.counts.confirmed >= 15 && pack.json.counts.proposed >= 5);
    // an assumption is never a fact for an AI: even Confirmed it is in its own section, with the rule
    assert.equal(pack.json.counts.assumptions, 2);
    const md: string = pack.json.markdown;
    const confirmedBlock = md.slice(md.indexOf('## مبنای من'), md.indexOf('## پیشنهادی'));
    assert.ok(confirmedBlock.length > 100 && !confirmedBlock.includes('dm_assume_msg'));
    assert.match(md, /## فرض‌های فعال، تأییدنشده[\s\S]*dm_assume_msg[\s\S]*مشتری‌ها پیام‌رسان را از ایمیل بیشتر می‌خوانند/);
    assert.match(md, /«تخفیف ۱۵ درصد روی قیمت کارگاه» \(در تصمیم «قیمت کارگاه گروهی»\)/);
    // the line markers of the notes are NOT injected
    assert.ok(!md.includes('آیا دانه را آسیاب‌شده هم بفرستیم؟'), 'a note line never reaches the pack');
    const usage = await t.call('GET', '/workspaces/ws_demo/usage');
    assert.equal(usage.status, 200);
  } finally { t.close(); }
});

test('retired integration APIs are absent and generic object creation cannot write a legacy MCP source', async () => {
  const t = await boot(() => decide);
  try {
    await t.call('POST', '/bootstrap', {});
    const [tokens, key] = await Promise.all([
      fetch(`${t.base}/workspaces/ws_studio/mcp/tokens`),
      fetch(`${t.base}/ai/byok`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ apiKey: KEY }) }),
    ]);
    assert.equal(tokens.status, 404);
    assert.equal(key.status, 404);
    const object = await t.call('POST', '/workspaces/ws_studio/objects', {
      type: 'Fact', status: 'Proposed', provenance: 'Imported', nodeId: 'business', title: 'legacy', content: 'legacy',
      source: { kind: 'mcp', label: 'external', at: new Date().toISOString() },
    });
    assert.equal(object.status, 400);
  } finally { t.close(); }
});

test('two devices: an edit made from an older copy is refused with 409 (objects and notes); without the field nothing changes', async () => {
  const t = await boot(() => ({}));
  try {
    await t.call('POST', '/bootstrap', {});
    const st = (await t.call('GET', '/workspaces/ws_studio/state')).json;
    const old = st.objects.find((o: any) => o.id === 'ctx_audience').updatedAt;
    const first = await t.call('PATCH', '/workspaces/ws_studio/objects/ctx_audience', { content: 'نسخهٔ دستگاه اول', expectedUpdatedAt: old });
    assert.equal(first.status, 200);
    const stale = await t.call('PATCH', '/workspaces/ws_studio/objects/ctx_audience', { content: 'نسخهٔ دستگاه دوم', expectedUpdatedAt: old });
    assert.equal(stale.status, 409);
    assert.equal(stale.json.error.code, 'conflict');
    assert.equal((await t.call('GET', '/workspaces/ws_studio/state')).json.objects.find((o: any) => o.id === 'ctx_audience').content, 'نسخهٔ دستگاه اول');
    assert.equal((await t.call('PATCH', '/workspaces/ws_studio/objects/ctx_audience', { content: 'بدون بررسی' })).status, 200);

    const note = (await t.call('POST', '/workspaces/ws_studio/notes', { nodeId: 'brand', content: 'الف' })).json.note;
    assert.equal((await t.call('PATCH', `/workspaces/ws_studio/notes/${note.id}`, { content: 'ب', expectedUpdatedAt: note.updatedAt })).status, 200);
    assert.equal((await t.call('PATCH', `/workspaces/ws_studio/notes/${note.id}`, { content: 'ج', expectedUpdatedAt: 'old' })).status, 409);
  } finally { t.close(); }
});

test('two tabs: a section name, a list of links and an output saved from an older copy are refused with 409 (bench B8)', async () => {
  const t = await boot(() => ({}));
  try {
    await t.call('POST', '/bootstrap', {});
    const st = async () => (await t.call('GET', '/workspaces/ws_studio/state')).json;
    // a section renamed in tab A; tab B renames from the name it saw before
    const node = (await st()).nodes.find((n: any) => n.id === 'brand');
    assert.equal((await t.call('PATCH', '/workspaces/ws_studio/nodes/brand', { label: 'برند تب اول', expectedLabel: node.label, expectedDescription: node.description ?? '' })).status, 200);
    const late = await t.call('PATCH', '/workspaces/ws_studio/nodes/brand', { label: 'برند تب دوم', expectedLabel: node.label, expectedDescription: node.description ?? '' });
    assert.equal(late.status, 409);
    assert.equal((await st()).nodes.find((n: any) => n.id === 'brand').label, 'برند تب اول');
    assert.equal((await t.call('PATCH', '/workspaces/ws_studio/nodes/brand', { description: 'بدون بررسی' })).status, 200, 'without the field nothing changes');
    // a link added in tab A; tab B replaces the list from the one it saw (it would drop that link)
    const objs = (await st()).objects.filter((o: any) => o.status !== 'Archived').map((o: any) => o.id);
    const [a, b, c] = objs;
    assert.equal((await t.call('PUT', `/workspaces/ws_studio/objects/${a}/dependencies`, { dependsOn: [b], expectedDependsOn: [] })).status, 200);
    assert.equal((await t.call('PUT', `/workspaces/ws_studio/objects/${a}/dependencies`, { dependsOn: [c], expectedDependsOn: [] })).status, 409);
    assert.deepEqual((await st()).relationships.filter((r: any) => r.type === 'depends_on' && r.sourceId === a).map((r: any) => r.targetId), [b]);
    // an output rebuilt in tab A; tab B renames the copy it had (with the old text)
    const d = { id: 'd_bench', workspaceId: 'ws_studio', workstreamId: 'w', deliverableId: 'x', title: 'خروجی', content: 'متن اول', executionMode: 'manual', usedContext: [], rebuildCount: 0, createdAt: new Date().toISOString() };
    const saved = (await t.call('PUT', '/workspaces/ws_studio/deliverables/d_bench', d)).json.deliverable;
    assert.ok(saved.updatedAt, 'the server stamps every save');
    assert.equal((await t.call('PUT', '/workspaces/ws_studio/deliverables/d_bench', { ...saved, content: 'متن بازسازی‌شده', expectedUpdatedAt: saved.updatedAt })).status, 200);
    assert.equal((await t.call('PUT', '/workspaces/ws_studio/deliverables/d_bench', { ...saved, title: 'نام تازه', expectedUpdatedAt: saved.updatedAt })).status, 409);
    assert.equal((await st()).deliverables.find((x: any) => x.id === 'd_bench').content, 'متن بازسازی‌شده');
  } finally { t.close(); }
});

test('two tabs: rejecting a draft, replacing with a proposal and rewriting a thought from an older copy are refused with 409 (1B-4.6)', async () => {
  const t = await boot(() => ({}));
  try {
    await t.call('POST', '/bootstrap', {});
    const get = async (id: string) => (await t.call('GET', '/workspaces/ws_studio/state')).json.objects.find((o: any) => o.id === id);
    const confirmed = (await t.call('PATCH', '/workspaces/ws_studio/objects/ctx_audience', { status: 'Confirmed' })).json.object;
    const drafted = (await t.call('PATCH', '/workspaces/ws_studio/objects/ctx_audience', { content: 'پیش‌نویس تب اول', asDraft: true })).json.object;
    // tab B saw the item before the draft: its «رد» would throw away a draft it never saw
    assert.equal((await t.call('DELETE', '/workspaces/ws_studio/objects/ctx_audience/draft', { expectedUpdatedAt: confirmed.updatedAt })).status, 409);
    assert.ok((await get('ctx_audience')).draft, 'the draft is still waiting');
    assert.equal((await t.call('DELETE', '/workspaces/ws_studio/objects/ctx_audience/draft', { expectedUpdatedAt: drafted.updatedAt })).status, 200);
    // replacing approved text with a proposal, from a copy older than an edit made since
    const seen = (await get('ctx_audience')).updatedAt;
    await t.call('PATCH', '/workspaces/ws_studio/objects/ctx_audience', { content: 'ویرایش تب اول' });
    const proposal = (await t.call('POST', '/workspaces/ws_studio/objects', { type: 'Decision', status: 'Proposed', provenance: 'User Input', title: 'مخاطب تازه', content: 'مخاطب تازه', nodeId: 'business' })).json.object;
    assert.equal((await t.call('POST', `/workspaces/ws_studio/objects/${proposal.id}/replace`, { replacesId: 'ctx_audience', expectedUpdatedAt: seen })).status, 409);
    assert.equal((await get('ctx_audience')).status, 'Confirmed', 'nothing was replaced');
    assert.equal((await t.call('POST', `/workspaces/ws_studio/objects/${proposal.id}/replace`, { replacesId: 'ctx_audience', expectedUpdatedAt: (await get('ctx_audience')).updatedAt })).status, 200);
    // a thought rewritten in tab A, then in tab B from the copy before
    const thought = (await t.call('POST', '/workspaces/ws_studio/notes', { nodeId: 'brand', content: '[ایده] رنگ تازه' })).json.thoughts[0];
    assert.equal((await t.call('POST', `/workspaces/ws_studio/thoughts/${thought.id}/revise`, { text: 'رنگ تازهٔ تب اول', expectedUpdatedAt: thought.updatedAt })).status, 200);
    assert.equal((await t.call('POST', `/workspaces/ws_studio/thoughts/${thought.id}/revise`, { text: 'رنگ تازهٔ تب دوم', expectedUpdatedAt: thought.updatedAt })).status, 409);
    assert.equal((await t.call('POST', `/workspaces/ws_studio/thoughts/${thought.id}/revise`, { text: 'بدون بررسی' })).status, 200, 'without the field nothing changes');
    const sec = (await t.call('POST', '/workspaces/ws_studio/nodes', { label: 'بخش بازنگری' })).json.node;
    const movedRes = await t.call('POST', `/workspaces/ws_studio/thoughts/${thought.id}/revise`, { text: 'بدون بررسی', nodeId: sec.id });
    assert.equal(movedRes.status, 200);
    assert.equal(movedRes.json.thought.nodeId, sec.id, 'section move persists via HTTP');
    assert.equal((await t.call('POST', `/workspaces/ws_studio/thoughts/${thought.id}/revise`, { text: 'بدون بررسی', nodeId: 'no_such_node' })).status, 400);
  } finally { t.close(); }
});

test('two tabs: approving a draft or replacing from an older copy is refused with 409 too (CONCURRENCY-SUPERSEDE-DRAFT)', async () => {
  const t = await boot(() => ({}));
  try {
    await t.call('POST', '/bootstrap', {});
    const get = async () => (await t.call('GET', '/workspaces/ws_studio/state')).json.objects.find((o: any) => o.id === 'ctx_audience');
    const confirmed = (await t.call('PATCH', '/workspaces/ws_studio/objects/ctx_audience', { status: 'Confirmed' })).json.object;
    // tab A saves a draft; tab B (still on the copy before it) approves → it would approve a draft it never saw
    const drafted = (await t.call('PATCH', '/workspaces/ws_studio/objects/ctx_audience', { content: 'پیش‌نویس تب اول', asDraft: true, expectedUpdatedAt: confirmed.updatedAt })).json.object;
    assert.ok(drafted.draft);
    const staleApprove = await t.call('POST', '/workspaces/ws_studio/objects/ctx_audience/draft/approve', { expectedUpdatedAt: confirmed.updatedAt });
    assert.equal(staleApprove.status, 409);
    assert.ok((await get()).draft, 'the draft is still waiting');
    assert.equal((await t.call('POST', '/workspaces/ws_studio/objects/ctx_audience/draft/approve', { expectedUpdatedAt: drafted.updatedAt })).status, 200);
    const now = await get();
    assert.equal(now.content, 'پیش‌نویس تب اول');
    // replacing from the copy before that approval
    const input = { type: now.type, provenance: 'User Input', title: now.title, content: 'جایگزین از تب دوم', nodeId: now.nodeId };
    const staleReplace = await t.call('POST', '/workspaces/ws_studio/objects/ctx_audience/supersede', { ...input, expectedUpdatedAt: drafted.updatedAt });
    assert.equal(staleReplace.status, 409);
    assert.equal((await get()).status, 'Confirmed', 'nothing was replaced');
    const ok = await t.call('POST', '/workspaces/ws_studio/objects/ctx_audience/supersede', { ...input, expectedUpdatedAt: now.updatedAt });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.object.expectedUpdatedAt, undefined, 'the check field never lands in the new item');
  } finally { t.close(); }
});

test('§۱۱۴: an open decision rests on another by the same relation; it goes on with the item it becomes, and «واگرد» gives it back', async () => {
  const t = await boot(() => ({}));
  try {
    await t.call('POST', '/bootstrap', {});
    const W = '/workspaces/ws_studio';
    const nodeId = (await t.call('GET', `${W}/state`)).json.nodes[0].id;
    const thought = async (text: string) => (await t.call('POST', `${W}/notes`, { nodeId, content: text })).json.thoughts.at(-1);
    const school = await thought('[تصمیم باز] مدرسه را عوض کنیم'), house = await thought('[تصمیم باز] خانه را عوض کنیم'), idea = await thought('[ایده] دیوار آبی'), question = await thought('[سؤال] اجاره چقدر است؟');
    const item = (await t.call('POST', `${W}/objects`, { type: 'Decision', status: 'Proposed', provenance: 'User Input', title: 'روز اسباب‌کشی', content: 'آخر خرداد', nodeId })).json.object;
    const rest = (id: string, dependsOn: string[], expectedDependsOn?: string[]) => t.call('PUT', `${W}/thoughts/${id}/dependencies`, { dependsOn, ...(expectedDependsOn ? { expectedDependsOn } : {}) });
    const edges = async () => (await t.call('GET', `${W}/state`)).json.relationships.filter((r: any) => r.type === 'depends_on' && [school.id, house.id, question.id, item.id].some((x) => x === r.sourceId || x === r.targetId)).map((r: any) => `${r.sourceId}>${r.targetId}`).sort();

    assert.equal((await rest(house.id, [school.id, question.id])).status, 200);
    assert.equal((await rest(house.id, [], [school.id])).status, 409, 'a list made from an older copy never drops one in silence');
    assert.equal((await rest(house.id, [idea.id])).status, 404, 'an idea has no answer to come');
    assert.equal((await rest(idea.id, [school.id])).status, 400, 'only an open decision rests on something');
    assert.equal((await rest(house.id, [house.id])).status, 400);
    assert.equal((await t.call('PUT', `${W}/objects/${item.id}/dependencies`, { dependsOn: [house.id] })).status, 200);
    const before = await edges();
    assert.deepEqual(before, [`${house.id}>${question.id}`, `${house.id}>${school.id}`, `${item.id}>${house.id}`].sort());

    // decided: what it rested on and what waits for it are now the item's, and the closed thought is waited for by nobody
    const made = (await t.call('POST', `${W}/thoughts/${house.id}/promote`, { type: 'Decision', form: { content: 'خانه را نگه می‌داریم' } })).json;
    assert.deepEqual(made.relationships.filter((r: any) => [r.sourceId, r.targetId].includes(made.object.id)).map((r: any) => `${r.sourceId}>${r.targetId}`).sort(), [`${made.object.id}>${question.id}`, `${made.object.id}>${school.id}`, `${item.id}>${made.object.id}`].sort());
    assert.ok(!made.relationships.some((r: any) => [r.sourceId, r.targetId].includes(house.id)));
    // the carried relations are not «used since»: undone, and the thought has exactly its own again
    assert.equal((await t.call('POST', `${W}/objects/${made.object.id}/undo-create`, {})).status, 200);
    assert.deepEqual(await edges(), before);

    // set aside: nobody waits for it; a save of the item meanwhile does not lose the relation; open again: it is back
    const aside = (await t.call('POST', `${W}/thoughts/${house.id}/set-aside`, {})).json;
    assert.ok(!aside.relationships.some((r: any) => [r.sourceId, r.targetId].includes(house.id)));
    assert.equal((await t.call('PUT', `${W}/objects/${item.id}/dependencies`, { dependsOn: [], expectedDependsOn: [] })).status, 200);
    await t.call('POST', `${W}/thoughts/${house.id}/reopen`, {});
    assert.deepEqual(await edges(), before);
    const kinds = (await t.call('GET', `${W}/thoughts/${house.id}/history`)).json.entries.map((e: any) => e.kind);
    assert.ok(kinds.includes('rests_on'), 'its history says it');

    // a relation she drew on the new item herself IS something since: then it is archived, not undone
    const again = (await t.call('POST', `${W}/thoughts/${house.id}/promote`, { type: 'Decision', form: { content: 'خانه را نگه می‌داریم' } })).json.object;
    await t.call('PUT', `${W}/objects/${again.id}/dependencies`, { dependsOn: [school.id, question.id, item.id] });
    assert.equal((await t.call('POST', `${W}/objects/${again.id}/undo-create`, {})).status, 400);
  } finally { t.close(); }
});
