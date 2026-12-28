/**
 * Signing in, a new account, a forgotten password, a phone and password on an account: each is one act (docs/decisions §۱۳۴). Cut at
 * any statement, the answer is an error and accounts, sign-ins and codes are as they were: the old password still works, and the code
 * from the SMS too, so trying again with the same code gets the person in.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../app.ts';
import { openDatabase } from '../db/database.ts';
import { dump, faulty } from '../db/faultyDb.ts';
import type { SignInOptions } from './signin.ts';

const OWNER_CODE = 'owner-code-for-tests-0123456789';
const OLD = 'رمز قدیمی ۱۴۰۵', NEW = 'رمز تازهٔ ۱۴۰۶';
const FA = '+989121234567', OTHER = '+989127654321';

/** a fresh server on the same database: its limits on tries start over, the stored data does not */
function serve(db: ReturnType<typeof openDatabase>, sent: string[]) {
  const signIn: SignInOptions = { signup: true, sms: { sendCode: async (_to, code) => { sent.push(code); } } };
  const { app, accounts } = createApp(db, { auth: { mode: 'invite', ownerCode: OWNER_CODE }, signIn });
  const server = app.listen(0);
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  let cookie = '';
  const call = async (path: string, body: unknown) => {
    const r = await fetch(`${origin}/api${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
    return { status: r.status, set: r.headers.get('set-cookie')?.split(';')[0], json: await r.json() as any };
  };
  return { accounts, call, signedInAs: (c: string) => { cookie = c; }, close: () => { server.closeAllConnections(); server.close(); } };
}

type Prepared = { path: string; body: Record<string, unknown>; cookie?: string };
const ACTS: Record<string, (s: ReturnType<typeof serve>, sent: string[]) => Promise<Prepared>> = {
  'A20 رمز تازه با کد': async (s, sent) => {
    await s.call('/auth/code', { phone: FA, purpose: 'signup' });
    const r = await s.call('/auth/signup', { phone: FA, name: 'مریم', password: OLD, code: sent.at(-1) });
    assert.equal(r.status, 200);
    await s.call('/auth/code', { phone: FA, purpose: 'reset' });
    return { path: '/auth/reset', body: { phone: FA, code: sent.at(-1), password: NEW } };
  },
  'حساب تازه': async (s, sent) => { await s.call('/auth/code', { phone: OTHER, purpose: 'signup' }); return { path: '/auth/signup', body: { phone: OTHER, name: 'سارا', password: OLD, code: sent.at(-1) } }; },
  'شماره و رمز روی حساب دعوتی': async (s, sent) => {
    const { code } = s.accounts.invite('نیما');
    const cookie = (await s.call('/join', { code })).set!;
    s.signedInAs(cookie);
    const phone = '+989131112233';
    await s.call('/account/code', { phone });
    return { path: '/account/credentials', body: { phone, password: OLD, code: sent.at(-1) }, cookie };
  },
  'ورود با لینک': async (s) => ({ path: '/join', body: { code: s.accounts.invite('رضا').code } }),
};

test('cut at any step, a sign-in act that answers with an error has stored nothing, and the same code still works', async (tc) => {
  const db = openDatabase(':memory:');
  const fault = faulty(db);
  const sent: string[] = [];
  const quiet = console.error; console.error = () => undefined;
  try {
    for (const [name, prepare] of Object.entries(ACTS)) await tc.test(name, async () => {
      const s = serve(db, sent);
      const act = await prepare(s, sent).finally(() => s.close());
      const before = dump(db);
      for (let k = 1; ; k++) {
        const now = serve(db, sent); // the limits on tries are not what is looked at
        if (act.cookie) now.signedInAs(act.cookie);
        fault.cut(k);
        const r = await now.call(act.path, act.body);
        const fired = fault.off();
        now.close();
        if (!fired) { assert.equal(r.status, 200, JSON.stringify(r.json)); assert.ok(k > 2, 'there was something to cut'); break; }
        assert.ok(r.status >= 400, `cut at ${k} («${fired}») and answered ${r.status}`);
        assert.equal(r.set, undefined, 'no sign-in is handed out for an act that was not stored');
        assert.deepEqual(dump(db), before, `cut at ${k} («${fired}»)`);
      }
    });
  } finally { console.error = quiet; db.close(); }
});

test('two requests with one code: one gets in, the other is refused, and the password is the first one’s', async () => {
  const db = openDatabase(':memory:');
  const sent: string[] = [];
  const s = serve(db, sent);
  try {
    await s.call('/auth/code', { phone: FA, purpose: 'signup' });
    const code = sent.at(-1);
    const both = await Promise.all([OLD, NEW].map((password) => s.call('/auth/signup', { phone: FA, name: 'مریم', password, code })));
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 400]);
    const won = both[0].status === 200 ? OLD : NEW;
    assert.equal((await s.call('/auth/login', { phone: FA, password: won })).status, 200);
    assert.equal((await s.call('/auth/login', { phone: FA, password: won === OLD ? NEW : OLD })).status, 401);
  } finally { s.close(); db.close(); }
});
