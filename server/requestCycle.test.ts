/**
 * The whole loop of a request over the real HTTP routes (decisions §۱۳۴): request → copy → an answer from another tool → output →
 * the basis changes → asked again → the next text of the SAME output, with every copy's answer resting on what THAT copy carried.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from './app.ts';
import { openDatabase } from './db/database.ts';
import { PACK_MARKER_RE } from '../src/core/contextPack.ts';
import { answerStale } from '../src/core/impactEngine.ts';
import { withVersion } from '../src/core/outputText.ts';
import { rerequestOf } from '../src/core/rerequest.ts';

const W = 'ws_cycle';
async function boot() {
  const db = openDatabase(':memory:');
  const { app } = createApp(db, {});
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const call = async (method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-mabda-user': 'user-cycle-1234' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, json: await r.json() };
  };
  const at = (p: string) => `/workspaces/${W}${p}`;
  assert.equal((await call('PUT', at(''), { id: W, name: 'کافه', slug: 'cafe', description: '', purpose: 'work', startTemplate: 'blank', enabledSpecIds: [], todayChatCount: 0, createdAt: new Date().toISOString() })).status, 200);
  const section = async (label: string, parentId?: string) => { const r = await call('POST', at('/nodes'), { label, ...(parentId ? { parentId } : {}) }); assert.equal(r.status, 200, JSON.stringify(r.json)); return r.json.node.id as string; };
  const fact = async (nodeId: string, title: string, content: string, more: object = {}) => { const r = await call('POST', at('/objects'), { type: 'Fact', status: 'Confirmed', provenance: 'User Input', nodeId, title, content, ...more }); assert.equal(r.status, 200, JSON.stringify(r.json)); return r.json.object; };
  const state = async () => (await call('GET', at('/state'))).json;
  /** what the dialog does with an answer: parse, then save (a new output, or the next text of the one it was asked again for) */
  const bring = async (text: string, id: string, picked?: string) => {
    const r = (await call('POST', at('/imports/parse'), { text, ...(picked ? { packId: picked } : {}) })).json;
    const cur = r.packReplaces ? (await state()).deliverables.find((d: { id: string }) => d.id === r.packReplaces) : undefined;
    const now = new Date().toISOString();
    const source = { kind: 'paste', label: r.packTitle ?? undefined, at: now };
    const d = cur ? { ...cur, content: r.blocks[0].markdown, usedContext: r.usedContext, rebuildCount: (cur.rebuildCount ?? 0) + 1, source, sourcePackId: r.packId, expectedUpdatedAt: cur.updatedAt }
      : { id, workspaceId: W, workstreamId: 'external', deliverableId: id, title: r.blocks[0].title, content: r.blocks[0].markdown, executionMode: 'auto', usedContext: r.usedContext, rebuildCount: 0, createdAt: now, source, ...(r.packId ? { sourcePackId: r.packId } : {}) };
    const saved = await call('PUT', at(`/deliverables/${d.id}`), d);
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    return { parsed: r, output: saved.json.deliverable, stale: saved.json.stale as Array<{ deliverableId: string; reasons: Array<{ kind: string }> }> };
  };
  return { db, call, at, section, fact, state, bring, close: () => server.close() };
}
const markerOf = (md: string) => md.match(PACK_MARKER_RE)?.[1];
const answer = (md: string, body: string) => `<!-- mabda-pack:${markerOf(md)} -->\n## خروجی: منو\n${body}`;
const versionsOf = (refs: Array<{ id: string; version: number }>) => refs.map((r) => `${r.id}@${r.version}`).sort();

test('the whole loop: request, copy, answer, output, a change, asked again, the next text of the same output', async () => {
  const t = await boot();
  try {
    const menu = await t.section('منو');
    const price = await t.fact(menu, 'قیمت قهوه', 'قهوه ۸۰ هزار تومان است.');
    const other = await t.fact(menu, 'ساعت کار', 'از هشت تا ده شب.');
    const asked = (await t.call('POST', t.at('/ai-requests'), { kind: 'draft', request: 'متن منو', scopeNodeIds: [menu], record: true })).json;
    assert.deepEqual(versionsOf(asked.refs), [`${price.id}@1`, `${other.id}@1`].sort());
    const first = await t.bring(answer(asked.markdown, 'قهوه ۸۰ هزار تومان.'), 'd1');
    assert.equal(first.parsed.packId, asked.packId);
    assert.deepEqual(versionsOf(first.output.usedContext), versionsOf(asked.refs), 'the output rests on exactly what the copy carried');
    assert.deepEqual(first.output.madeFrom.nodeIds, [menu]);
    assert.deepEqual(first.stale, []);

    assert.equal((await t.call('PATCH', t.at(`/objects/${price.id}`), { content: 'قهوه ۹۵ هزار تومان است.' })).status, 200);
    const s = await t.state();
    assert.deepEqual(s.stale.map((x: { deliverableId: string }) => x.deliverableId), ['d1']);
    const pack = (await t.call('GET', t.at(`/packs/${first.output.sourcePackId}`))).json.pack;
    const again = rerequestOf(s.deliverables[0], { request: pack.request, refs: pack.refs }, s.objects);
    const second = (await t.call('POST', t.at('/ai-requests'), { kind: pack.request.kind, request: pack.request.request, ...again, replaces: 'd1', record: true })).json;
    assert.match(second.markdown, /۹۵ هزار/);
    const next = await t.bring(answer(second.markdown, 'قهوه ۹۵ هزار تومان.'), 'unused');
    assert.equal(next.output.id, 'd1', 'the same output, not a twin');
    assert.equal((await t.state()).deliverables.length, 1);
    assert.deepEqual(versionsOf(next.output.usedContext), [`${price.id}@2`, `${other.id}@1`].sort());
    assert.deepEqual(next.stale, []);
    const versions = (await t.call('GET', t.at('/versions/output/d1'))).json.versions;
    assert.equal(versions.length, 1);
    assert.match(versions[0].content, /۸۰ هزار/);
    assert.deepEqual(versionsOf(versions[0].output.usedContext), versionsOf(asked.refs), 'the earlier text keeps its own basis');
  } finally { t.close(); }
});

test('two copies from one window are two requests: answered in reverse, each rests on its own basis and no answer is lost (A26)', async () => {
  const t = await boot();
  try {
    const menu = await t.section('منو'), team = await t.section('تیم');
    const price = await t.fact(menu, 'قیمت قهوه', 'قهوه ۸۰ هزار تومان است.'), shift = await t.fact(team, 'شیفت', 'دو شیفت داریم.');
    // the window keeps one id, as a tab opened before this change still does
    const copy = async (scope: string, more: object = {}) => (await t.call('POST', t.at('/ai-requests'), { kind: 'draft', request: 'متن', scopeNodeIds: [scope], packId: 'rq_window1', record: true, ...more })).json;
    const a = await copy(menu), b = await copy(team);
    assert.notEqual(a.packId, b.packId);
    assert.deepEqual([markerOf(a.markdown), markerOf(b.markdown)], [a.packId, b.packId], 'the text that is copied names its own record');
    const fromB = await t.bring(answer(b.markdown, 'جواب دوم'), 'd_b'), fromA = await t.bring(answer(a.markdown, 'جواب اول'), 'd_a');
    assert.deepEqual(versionsOf(fromB.output.usedContext), [`${shift.id}@1`]);
    assert.deepEqual(versionsOf(fromA.output.usedContext), [`${price.id}@1`]);
    assert.equal((await t.state()).deliverables.length, 2);

    // the same with «درخواست دوباره»: both answers land on the one output, the first as an earlier text with its own basis
    const r1 = await copy(menu, { replaces: 'd_a' }), r2 = await copy(team, { replaces: 'd_a' });
    await t.bring(answer(r2.markdown, 'تازه از دوم'), 'x'); const last = await t.bring(answer(r1.markdown, 'تازه از اول'), 'y');
    assert.equal(last.output.id, 'd_a');
    assert.deepEqual(versionsOf(last.output.usedContext), [`${price.id}@1`]);
    const kept = (await t.call('GET', t.at('/versions/output/d_a'))).json.versions.find((v: { content: string }) => v.content.includes('تازه از دوم'));
    assert.deepEqual(versionsOf(kept.output.usedContext), [`${shift.id}@1`]);
  } finally { t.close(); }
});

test('a saved request that is copied is a request too: its answer finds its basis and its place (A26)', async () => {
  const t = await boot();
  try {
    const menu = await t.section('منو');
    const price = await t.fact(menu, 'قیمت قهوه', 'قهوه ۸۰ هزار تومان است.');
    for (const kind of [undefined, 'draft']) {
      const saved = (await t.call('POST', t.at('/saved-packs'), { name: 'برای منو', selection: { nodeIds: [menu], withChildren: true }, instruction: 'فقط همین‌ها', ...(kind ? { kind, template: 'متن منو' } : {}) })).json.pack;
      const copy = await t.call('POST', t.at(`/saved-packs/${saved.id}/copy`), {});
      assert.equal(copy.status, 200);
      const back = await t.bring(answer(copy.json.markdown, 'جواب'), `d_${kind ?? 'plain'}`);
      assert.deepEqual(versionsOf(back.output.usedContext), [`${price.id}@1`]);
      assert.deepEqual(back.output.madeFrom.nodeIds, [menu]);
    }
  } finally { t.close(); }
});

test('the same copy pressed again is the same request, from a window or a saved one; once the basis moved, or the request differs, it is another', async () => {
  const t = await boot();
  try {
    const menu = await t.section('منو');
    const price = await t.fact(menu, 'قیمت قهوه', 'قهوه ۸۰ هزار تومان است.');
    const ask = async (request = 'متن منو') => (await t.call('POST', t.at('/ai-requests'), { kind: 'draft', request, scopeNodeIds: [menu], record: true, packId: `rq_${Math.random().toString(36).slice(2, 12)}` })).json;
    const records = async () => (await t.call('GET', t.at('/packs'))).json.packs.length;
    const one = await ask(), twice = await ask();
    assert.equal(twice.packId, one.packId); assert.equal(markerOf(twice.markdown), one.packId, 'the text carries the id its record has');
    assert.equal(await records(), 1);
    assert.notEqual((await ask('متن دیگر')).packId, one.packId); assert.equal(await records(), 2);
    await t.call('PATCH', t.at(`/objects/${price.id}`), { content: 'قهوه ۹۵ هزار تومان است.' });
    assert.notEqual((await ask()).packId, one.packId); assert.equal(await records(), 3);
    const saved = (await t.call('POST', t.at('/saved-packs'), { name: 'منو', kind: 'draft', template: 'خلاصه', selection: { nodeIds: [menu], withChildren: true } })).json.pack;
    const copy = async () => (await t.call('POST', t.at(`/saved-packs/${saved.id}/copy`), {})).json;
    const a = await copy(), b = await copy();
    assert.equal(a.packId, b.packId); assert.equal(markerOf(b.markdown), a.packId); assert.equal(await records(), 4);
    // a record of a copy is not a saved request, and it leaves with its space
    assert.equal((await t.call('GET', t.at('/saved-packs'))).json.packs.length, 1);
    assert.equal((await t.call('DELETE', t.at(''), { confirmName: 'کافه' })).status, 200);
    assert.equal((t.db.prepare('SELECT COUNT(*) AS n FROM context_packs').get() as { n: number }).n, 0);
  } finally { t.close(); }
});

test('a request about two sections, one of them gone: it goes on with the other, says so, and its record names only what was read', async () => {
  const t = await boot();
  try {
    const menu = await t.section('منو'), team = await t.section('تیم');
    await t.fact(menu, 'قیمت قهوه', 'قهوه ۸۰ هزار تومان است.'); await t.fact(await t.section('حقوق'), 'حقوق', 'سر ماه می‌دهیم.');
    assert.equal((await t.call('DELETE', t.at(`/nodes/${team}`))).status, 200);
    const r = (await t.call('POST', t.at('/ai-requests'), { kind: 'draft', request: '', scopeNodeIds: [menu, team], record: true })).json;
    assert.equal(r.scope.missing, 1);
    assert.match(r.markdown, /۸۰ هزار/); assert.doesNotMatch(r.markdown, /سر ماه/);
    assert.deepEqual((await t.call('GET', t.at(`/packs/${r.packId}`))).json.pack.request.scopeNodeIds, [menu]);
  } finally { t.close(); }
});

test('an answer to a request that was copied before §۱۳۴ still finds its basis: its record is read as it is', async () => {
  const t = await boot();
  try {
    const menu = await t.section('منو');
    const price = await t.fact(menu, 'قیمت قهوه', 'قهوه ۸۰ هزار تومان است.');
    // the row the older build wrote (the same columns, the same shape of id)
    t.db.prepare('INSERT INTO context_packs (id, user_id, workspace_id, title, refs, tokens, created_at, request) VALUES (?,?,?,?,?,?,?,?)')
      .run('rq_older_build1', (t.db.prepare('SELECT user_id AS u FROM workspaces').get() as { u: string }).u, W, 'نوشتن متن — منو', JSON.stringify([{ id: price.id, version: 1 }]), 100, new Date().toISOString(), JSON.stringify({ kind: 'draft', request: 'منو', scopeNodeIds: [menu], withChildren: true, extraIds: [] }));
    const got = await t.bring('<!-- mabda-pack:rq_older_build1 -->\n## خروجی: منو\nقهوه ۸۰ هزار تومان.', 'd1');
    assert.deepEqual(versionsOf(got.output.usedContext), [`${price.id}@1`]); assert.equal(got.output.sourcePackId, 'rq_older_build1');
  } finally { t.close(); }
});

test('an earlier text put back is judged on ITS basis: out of date when that moved, though the text it replaces was current and it had been answered before', async () => {
  const t = await boot();
  try {
    const menu = await t.section('منو');
    const price = await t.fact(menu, 'قیمت قهوه', 'قهوه ۸۰ هزار تومان است.');
    const ask = async (more: object = {}) => (await t.call('POST', t.at('/ai-requests'), { kind: 'draft', request: 'منو', scopeNodeIds: [menu], record: true, ...more })).json;
    const first = await t.bring(answer((await ask()).markdown, 'قهوه ۸۰ هزار تومان.'), 'd1');
    // the first change is answered «هنوز درست است» on the first text
    await t.call('PATCH', t.at(`/objects/${price.id}`), { content: 'قهوه ۸۵ هزار تومان است.' });
    const reasons = (await t.state()).stale[0].reasons;
    const said = await t.call('PUT', t.at('/deliverables/d1'), answerStale((await t.state()).deliverables[0], reasons));
    assert.deepEqual(said.json.stale, []);
    // then it changes again, and the next text is made from today's words
    await t.call('PATCH', t.at(`/objects/${price.id}`), { content: 'قهوه ۹۵ هزار تومان است.' });
    const second = await t.bring(answer((await ask({ replaces: 'd1' })).markdown, 'قهوه ۹۵ هزار تومان.'), 'unused');
    assert.deepEqual(second.stale, []);
    const cur = (await t.state()).deliverables[0], old = (await t.call('GET', t.at('/versions/output/d1'))).json.versions.find((v: { content: string }) => v.content.includes('۸۰ هزار'));
    const back = await t.call('PUT', t.at('/deliverables/d1'), { ...withVersion(cur, old), expectedUpdatedAt: cur.updatedAt });
    assert.equal(back.status, 200, JSON.stringify(back.json));
    assert.deepEqual(back.json.stale.map((x: { deliverableId: string }) => x.deliverableId), ['d1']);
    assert.deepEqual(versionsOf(back.json.deliverable.usedContext), versionsOf(first.output.usedContext));
  } finally { t.close(); }
});

test('an answer whose request is not known says so, and her own pick still counts', async () => {
  const t = await boot();
  try {
    const menu = await t.section('منو');
    await t.fact(menu, 'قیمت قهوه', 'قهوه ۸۰ هزار تومان است.');
    const known = (await t.call('POST', t.at('/ai-requests'), { kind: 'draft', request: 'متن', scopeNodeIds: [menu], record: true })).json;
    const text = '<!-- mabda-pack:rq_elsewhere -->\n## خروجی: منو\nجواب';
    const lost = (await t.call('POST', t.at('/imports/parse'), { text })).json;
    assert.deepEqual([lost.packId, lost.packUnknown], [null, true]);
    const picked = (await t.call('POST', t.at('/imports/parse'), { text, packId: known.packId })).json;
    assert.equal(picked.packId, known.packId);
    assert.equal(!!picked.packUnknown, false);
    assert.equal(!!(await t.call('POST', t.at('/imports/parse'), { text: '## خروجی: منو\nجواب' })).json.packUnknown, false, 'a text with no mark is not a lost one');
  } finally { t.close(); }
});

test('what changed while the answer was away is seen: the output is judged from the copy, not from the paste', async () => {
  const t = await boot();
  try {
    const menu = await t.section('منو');
    const base = await t.fact(menu, 'خرید دانه', 'کیلویی ۹۰۰ هزار تومان.');
    const price = await t.fact(menu, 'قیمت قهوه', 'قهوه ۸۰ هزار تومان است.');
    assert.equal((await t.call('PUT', t.at(`/objects/${price.id}/dependencies`), { dependsOn: [base.id] })).status, 200);
    const asked = (await t.call('POST', t.at('/ai-requests'), { kind: 'draft', request: 'متن', scopeNodeIds: [menu], excludeIds: [base.id], record: true })).json;
    assert.deepEqual(versionsOf(asked.refs), [`${price.id}@1`]);
    await new Promise((r) => setTimeout(r, 5));
    assert.equal((await t.call('PATCH', t.at(`/objects/${base.id}`), { content: 'کیلویی یک میلیون و دویست.' })).status, 200);
    await new Promise((r) => setTimeout(r, 5));
    const got = await t.bring(answer(asked.markdown, 'قهوه ۸۰ هزار تومان.'), 'd1');
    assert.deepEqual(got.stale.map((x) => x.reasons.map((r) => r.kind)), [['dependency_changed']]);
  } finally { t.close(); }
});

test('a section that is gone never widens a request to the whole space (A25)', async () => {
  const t = await boot();
  try {
    const menu = await t.section('منو'), secret = await t.section('حقوق'), old = await t.section('قدیم');
    await t.fact(menu, 'قیمت قهوه', 'قهوه ۸۰ هزار تومان است.'); await t.fact(secret, 'حقوق سارا', 'ماهی ۴۰ میلیون.');
    const mk = async (nodeIds: string[]) => (await t.call('POST', t.at('/saved-packs'), { name: 'x', selection: { nodeIds, withChildren: true }, kind: 'draft', template: 'متن' })).json.pack;
    const allGone = await mk([old]), someGone = await mk([menu, old]), whole = await mk([]);
    assert.equal((await t.call('DELETE', t.at(`/nodes/${old}`))).status, 200);
    assert.ok(!(await t.state()).nodes.some((n: { id: string }) => n.id === old));

    const list = (await t.call('GET', t.at('/saved-packs'))).json.packs as Array<{ id: string; counts: { confirmed: number }; selection: { nodeIds: string[] } }>;
    const row = (p: { id: string }) => list.find((x) => x.id === p.id)!;
    assert.deepEqual([row(allGone), row(someGone), row(whole)].map((x) => x.counts.confirmed), [0, 1, 2]);
    for (const [p, n] of [[allGone, 0], [someGone, 1], [whole, 2]] as const) {
      const shown = (await t.call('GET', t.at(`/saved-packs/${p.id}/render`))).json;
      assert.equal(shown.explain.items.length, n);
      assert.deepEqual([shown.explain.scope.whole, shown.explain.scope.missing], [n === 2, n === 2 ? 0 : 1]);
    }
    const refused = await t.call('POST', t.at(`/saved-packs/${allGone.id}/copy`), {});
    assert.equal(refused.status, 400);
    assert.match(refused.json.error?.message ?? refused.json.message ?? JSON.stringify(refused.json), /دیگر نیست/);
    // saving it again under a new name must not turn «that section» into «everything»
    const renamed = (await t.call('PUT', t.at(`/saved-packs/${allGone.id}`), { name: 'نام تازه', selection: row(allGone).selection, kind: 'draft', template: 'متن' })).json.pack;
    assert.equal(renamed.counts.confirmed, 0);

    const ask = (scopeNodeIds: string[], record = true) => t.call('POST', t.at('/ai-requests'), { kind: 'draft', request: 'متن', scopeNodeIds, record });
    assert.equal((await ask([old])).status, 400);
    const preview = (await ask([old], false)).json;
    assert.deepEqual([preview.included.length, preview.scope.whole, preview.scope.missing], [0, false, 1]);
    assert.ok(!preview.markdown.includes('حقوق سارا'));
    const some = (await ask([menu, old])).json;
    assert.deepEqual([some.included.length, some.scope.missing], [1, 1]);
    assert.deepEqual((await t.call('GET', t.at(`/packs/${some.packId}`))).json.pack.request.scopeNodeIds, [menu], 'the record says what was read');
    assert.equal((await ask([])).json.included.length, 2, 'the whole space on purpose stays the whole space');
    assert.equal((await t.call('POST', t.at('/packs'), { nodeId: old })).status, 404);
  } finally { t.close(); }
});

test('more sections, labels or left-out items than an old cap are all read, never cut in silence', async () => {
  const t = await boot();
  try {
    const ids: string[] = [];
    for (let i = 0; i < 45; i++) { const n = await t.section(`بخش ${i}`); ids.push(n); await t.fact(n, `مورد ${i}`, `متن ${i}`); }
    const r = (await t.call('POST', t.at('/ai-requests'), { kind: 'draft', request: '', scopeNodeIds: ids, tokenBudget: 1_000_000, record: true })).json;
    assert.equal(r.included.length, 45);
    const p = (await t.call('POST', t.at('/saved-packs'), { name: 'x', selection: { nodeIds: ids, withChildren: true } })).json.pack;
    assert.equal(p.counts.confirmed, 45);
  } finally { t.close(); }
});

test('a proposal sets no red line aside in the text that is copied; a confirmed exception does, and only in its own section (A23)', async () => {
  const t = await boot();
  try {
    const sales = await t.section('فروش'), bulk = await t.section('عمده', sales);
    const line = await t.fact(sales, 'تخفیف نمی‌دهیم', 'به هیچ‌کس تخفیف نمی‌دهیم.', { type: 'Constraint', reach: 'position' });
    const by = await t.fact(bulk, 'تخفیف عمده', 'به خرید عمده ده درصد تخفیف می‌دهیم.', { type: 'Decision' });
    assert.equal((await t.call('POST', t.at(`/objects/${by.id}/overrides`), { targetId: line.id, reason: 'مشتری عمده' })).status, 200);
    const text = async () => (await t.call('POST', t.at('/ai-requests'), { kind: 'draft', request: '', scopeNodeIds: [bulk], record: true })).json;
    assert.ok(!(await text()).markdown.includes('به هیچ‌کس تخفیف'));
    assert.equal((await t.call('PATCH', t.at(`/objects/${by.id}`), { status: 'Proposed' })).status, 200);
    const waiting = await text();
    assert.ok(waiting.markdown.includes('به هیچ‌کس تخفیف'), 'the red line is in the text while the exception waits');
    assert.ok(waiting.included.some((i: { id: string }) => i.id === line.id));
  } finally { t.close(); }
});

test('the first step of a thought says how it was first written, whatever became of it (A09)', async () => {
  const t = await boot();
  try {
    const menu = await t.section('منو');
    const r = await t.call('POST', t.at('/notes'), { nodeId: menu, content: '[سؤال] قهوهٔ سرد هم بیاوریم؟' });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const { id, text, kind } = r.json.thoughts[0];
    assert.equal(kind, 'question');
    assert.equal((await t.call('POST', t.at(`/thoughts/${id}/revise`), { text: 'از خرداد قهوهٔ سرد بیاوریم.' })).status, 200);
    assert.equal((await t.call('POST', t.at(`/thoughts/${id}/reclassify`), { kind: 'idea' })).status, 200);
    const h = (await t.call('GET', t.at(`/thoughts/${id}/history`))).json;
    const entries = (h.history ?? h).entries;
    const born = entries.find((e: { kind: string }) => e.kind === 'created');
    assert.deepEqual([born.details.afterText, born.details.afterKind], [text, 'question']);
  } finally { t.close(); }
});
