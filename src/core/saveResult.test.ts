/** What the page says and does when the answer to a write does not come (src/services/dataApi.ts `call`; docs/decisions §۱۳۵). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ACT_HEADER, ACT_LIFE_MS, Group, OpenActs, UNKNOWN_OUTCOME, UNKNOWN_OUTCOME_WORDS, actSignature, rowsOnce } from './requestOutcome';

const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), key: () => null, get length() { return m.size; } }; };
Object.assign(globalThis, { window: Object.assign(new EventTarget(), { localStorage: store(), sessionStorage: store(), location: { hash: '' } }), localStorage: store(), sessionStorage: store() });
const { dataApi, DataApiError, isNewerElsewhere } = await import('../services/dataApi');

type Answer = 'lost' | 'proxy' | 'half' | { status: number; body: unknown };
/** a line that answers as told, one entry for each request; what was sent is kept */
function line(answers: Answer[]) {
  const sent: Array<{ method: string; key: string | null; body: any }> = [];
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    sent.push({ method: init.method!, key: new Headers(init.headers).get(ACT_HEADER), body: init.body ? JSON.parse(String(init.body)) : undefined });
    const a = answers.shift();
    if (!a) throw new Error('not expected');
    if (a === 'lost') throw new TypeError('Failed to fetch');
    if (a === 'proxy') return new Response('<html>504 Gateway Time-out</html>', { status: 504 });
    if (a === 'half') return new Response('{"object":{"id"', { status: 200 });
    return new Response(JSON.stringify(a.body), { status: a.status });
  }) as typeof fetch;
  return sent;
}
const online = (v: boolean) => Object.defineProperty(globalThis, 'navigator', { value: { onLine: v, userAgent: 'test' }, configurable: true });
const make = () => dataApi.createObject('w', { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'x', content: 'y', nodeId: 'n' } as never);
const said = async (p: Promise<unknown>) => { try { await p; } catch (e) { return e as InstanceType<typeof DataApiError>; } throw new Error('it did not fail'); };
const ok = { status: 200, body: { object: { id: 'o1' } } };

for (const how of ['lost', 'proxy', 'half'] as const) test(`A05: the answer is ${how}: sent once more under the same key, and she sees only the result`, async () => {
  online(true);
  const sent = line([how, ok]);
  assert.equal((await make()).object.id, 'o1');
  assert.equal(sent.length, 2);
  assert.ok(sent[0].key); assert.equal(sent[1].key, sent[0].key);
});

test('A05: lost twice: said as unknown, never as «not saved»; the same press later is the same act, another act is not', async () => {
  online(true);
  const sent = line(['lost', 'lost', ok, ok]);
  const e = await said(make());
  assert.equal(e.message, UNKNOWN_OUTCOME_WORDS); assert.equal(e.outcome, 'unknown');
  await make();
  assert.equal(sent[2].key, sent[0].key);
  await make();
  assert.notEqual(sent[3].key, sent[0].key, 'settled: the next one is a new act');
});

test('a refusal is a refusal: not sent again, its own words shown, and no key left behind', async () => {
  online(true);
  const refusal = { status: 409, body: { error: { code: 'conflict', message: 'تغییر کرده' } } };
  const sent = line([refusal, refusal]);
  assert.equal((await said(make())).message, 'تغییر کرده');
  const e = await said(make());
  assert.equal(e.status, 409); assert.equal(e.outcome, undefined);
  assert.notEqual(sent[1].key, sent[0].key);
});

const unsure = { status: 500, body: { error: { code: 'unknown_outcome', message: UNKNOWN_OUTCOME } } };
test('the server itself is not sure: asked again under the same key, since the key is stored with the act', async () => {
  online(true);
  const sent = line([unsure, ok, unsure, unsure]);
  assert.equal((await make()).object.id, 'o1');
  assert.equal(sent[1].key, sent[0].key);
  const e = await said(make());
  assert.equal(e.outcome, 'unknown'); assert.equal(e.message, UNKNOWN_OUTCOME_WORDS); assert.equal(sent.length, 4);
});

test('already stored, and its answer gone (a restart): said so, not as a conflict; the same press again is still the same act', async () => {
  online(true);
  const done = { status: 409, body: { error: { code: 'already_done', message: 'همان بار اول ذخیره شده بود' } } };
  const sent = line(['lost', done, done, ok]);
  const e = await said(make());
  assert.equal(e.outcome, 'stored'); assert.equal(e.retryable, false); assert.equal(isNewerElsewhere(e), false);
  await said(make());
  assert.equal(sent[2].key, sent[0].key);
});

test('what to do next is said, and her words are promised only where a box holds them', async () => {
  online(true);
  line(['lost', 'lost', 'lost', 'lost', 'lost', 'lost']);
  assert.match((await said(make())).message, /نوشته‌ات سر جایش است؛ دوباره بزن/);
  const plain = (await said(dataApi.archiveMetric('w', 'm'))).message;
  assert.equal(plain, UNKNOWN_OUTCOME); assert.match(plain, /دوباره بزن/); assert.doesNotMatch(plain, /نوشته‌ات/);
  assert.equal((await said(dataApi.putTextVersionsBack('w', 'note', 'n1', []))).message, UNKNOWN_OUTCOME);
});

test('with no connection it never left the device: said so, once, and a read never speaks of saving', async () => {
  online(false);
  const sent = line(['lost', 'lost']);
  const w = await said(make());
  assert.match(w.message, /به سرور وصل نشد/); assert.equal(w.outcome, undefined); assert.equal(sent.length, 1);
  online(true);
  const r = await said(dataApi.state('w'));
  assert.match(r.message, /به سرور وصل نشد/); assert.equal(sent.length, 2); assert.equal(sent[1].key, null);
});

test('one act is recognised at the next press: the time and the new ids differ, the words and the version she saw do not', () => {
  const a = actSignature('PUT', '/w/deliverables/del_mjk3abcd0123456789abcdef', { id: 'del_mjk3abcd0123456789abcdef', content: 'م', createdAt: '1' });
  assert.equal(actSignature('PUT', '/w/deliverables/del_mjk3zzzz0123456789ffffff', { id: 'del_mjk3zzzz0123456789ffffff', content: 'م', createdAt: '2' }), a);
  assert.notEqual(actSignature('PUT', '/w/deliverables/del_mjk3abcd0123456789abcdef', { id: 'del_mjk3abcd0123456789abcdef', content: 'ن', createdAt: '1' }), a);
  assert.notEqual(actSignature('PATCH', '/o', { expectedUpdatedAt: '1' }), actSignature('PATCH', '/o', { expectedUpdatedAt: '2' }));
  let now = 0, n = 0;
  const acts = new OpenActs(() => `k${++n}`, () => now);
  const k = acts.keyFor('s'); acts.unknown('s', k);
  assert.equal(acts.keyFor('s'), k); now = ACT_LIFE_MS; assert.notEqual(acts.keyFor('s'), k, 'before the server forgets it too');
});

test('an open question ends when she has gone on with the same thing; making another one is not that', () => {
  let n = 0;
  const acts = new OpenActs(() => `k${++n}`);
  const thing = '/workspaces/w/thoughts/t1', list = '/workspaces/w/objects';
  acts.unknown('close', 'a', thing); acts.unknown('make', 'b', list);
  acts.settled('reopen', thing); acts.settled('make another', list);
  assert.notEqual(acts.keyFor('close'), 'a', 'closed, opened again, closed again: that is a new act');
  assert.equal(acts.keyFor('make'), 'b');
});

test('several under one press: it stops at the one that is not stored, and the next press goes on from there', async () => {
  const there = new Set<string>(); let n = 0, fail = 'ب';
  const g = new Group<string>();
  const press = () => g.save(['الف', 'ب', 'پ'], async (w) => { if (w === fail) return undefined; const id = `${w}${++n}`; there.add(id); return id; }, (id) => there.has(id));
  assert.equal(await press(), false); assert.deepEqual([...there], ['الف1']);
  fail = '';
  assert.equal(await press(), true); assert.deepEqual([...there], ['الف1', 'ب2', 'پ3']);
  await press(); assert.equal(there.size, 6, 'a press after it was all stored is a new one');
});

test('a new row that comes twice is shown once', () => {
  const was = { objects: [{ id: 'a' }], notes: [{ id: 'n' }] };
  const next = { ...was, objects: [{ id: 'b', v: 2 }, { id: 'b', v: 1 }, { id: 'a' }] };
  const out = rowsOnce(next, was);
  assert.deepEqual(out.objects, [{ id: 'b', v: 2 }, { id: 'a' }]); assert.equal(out.notes, was.notes);
  assert.equal(rowsOnce(was, was), was);
});
