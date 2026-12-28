import test from 'node:test';
import assert from 'node:assert/strict';
import { DataApiError, dataApi, noRecord, type AddAct } from './dataApi';

test('«no such record» is an answer; a record that could not be read is a failure (§۱۳۴)', () => {
  assert.equal(noRecord(new DataApiError('پیدا نشد', 404, false)), undefined);
  for (const e of [new DataApiError('سرور', 500, true), new DataApiError('ورود', 401, false), new TypeError('network')]) assert.throws(() => noRecord(e), (x) => x === e);
});

test('several acts under one press are one request; what one makes the next can use, and a refusal names the act (§۱۵۴)', async () => {
  const real = globalThis.fetch;
  const box = new Map<string, string>();
  const g = globalThis as unknown as { localStorage?: unknown };
  const store = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(g, 'localStorage', { configurable: true, value: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => { box.set(k, v); } } });
  const sent: Array<{ url: string; body: { acts: Array<Record<string, unknown>> } }> = [];
  let answer = () => new Response(JSON.stringify({ acts: [], impact: { count: 0, items: [], assets: [] } }), { status: 200 });
  globalThis.fetch = (async (url: string, init: RequestInit) => { sent.push({ url: String(url), body: JSON.parse(String(init.body)) }); return answer(); }) as typeof fetch;
  const write = (add: AddAct) => {
    const made = add('ساعت کار', () => dataApi.createMetric('w', { unit: 'ساعت', direction: 'up' } as never));
    add('عدد اول', () => dataApi.addMeasurement('w', { metricId: made('metric'), value: 8 }));
  };
  try {
    await dataApi.together('w', write);
    assert.equal(sent.length, 1, 'two acts, one request');
    assert.match(sent[0].url, /\/workspaces\/w\/together$/);
    assert.deepEqual(sent[0].body.acts, [
      { method: 'POST', path: '/metrics', body: { unit: 'ساعت', direction: 'up' } },
      { method: 'POST', path: '/measurements', body: { value: 8 }, from: { metricId: [0, 'metric'] } },
    ]);
    answer = () => new Response(JSON.stringify({ error: { code: 'invalid', message: 'عدد نامعتبر است.', act: 1 } }), { status: 400 });
    await assert.rejects(dataApi.together('w', write), (e: DataApiError) => e.message === '«عدد اول»: عدد نامعتبر است. هیچ‌کدام از موردها ذخیره نشد.' && e.status === 400);
    // an act that asks for two things, or for another space, is a fault of the page and never leaves it
    await assert.rejects(dataApi.together('w', (add) => { add('x', () => dataApi.canvasReset('other')); }), /one act of this space/);
    assert.equal(sent.length, 2);
    // and after a list the ordinary calls are ordinary again
    answer = () => new Response('{}', { status: 200 });
    await dataApi.canvasReset('w');
    assert.match(sent[2].url, /\/canvas\/decisions\/reset$/);
  } finally { globalThis.fetch = real; if (store) Object.defineProperty(g, 'localStorage', store); else delete g.localStorage; }
});
