import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../app.ts';
import { openDatabase } from '../db/database.ts';
import type { SignInOptions } from './signin.ts';
import { FailureCounter } from './signin.ts';
import { hashPassword, verifyPassword } from './password.ts';
import { kavenegarSender } from './sms.ts';
import { Accounts, SESSION_IDLE_DAYS, SESSION_MAX_DAYS } from './accounts.ts';
import crypto from 'node:crypto';
import { PostgresDatabase } from '../db/sql/postgres.ts';
import { migrate } from '../db/migrations.ts';
import type { SqlLike } from '../db/sql/types.ts';

const PG = process.env.MABDA_TEST_DATABASE_URL?.trim();
const pgOnly = { skip: PG ? false : 'set MABDA_TEST_DATABASE_URL to run against Postgres' };

const OWNER_CODE = 'owner-code-for-tests-0123456789';
const PW = 'یک رمز بلند ۲۰۲۶';

/** a server in the invite mode with self sign-up; `sms` records the codes it «sent» */
async function boot(opts: { signup?: boolean; sms?: boolean; clock?: () => Date; db?: SqlLike } = {}) {
  const db = opts.db ?? openDatabase(':memory:');
  const sent: Array<{ to: string; code: string }> = [];
  const signIn: SignInOptions = { signup: opts.signup ?? true, ...(opts.sms ? { sms: { sendCode: async (to, code) => { sent.push({ to, code }); } } } : {}) };
  const { app, accounts, repo } = createApp(db, { auth: { mode: 'invite', ownerCode: OWNER_CODE }, signIn, clock: opts.clock });
  const server = app.listen(0);
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const browser = () => {
    let cookie = '';
    const call = async (method: string, path: string, body?: unknown) => {
      const r = await fetch(origin + '/api' + path, { method, headers: { 'content-type': 'application/json', origin, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      const set = r.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
      return { status: r.status, json: await r.json().catch(() => ({})) as any, setCookie: set };
    };
    return { call, get cookie() { return cookie; } };
  };
  return { db, accounts, repo, sent, browser, close: () => server.close() };
}

test('phone first: a new number makes an account (name + password), the same number in any digits signs in, a wrong password does not', async () => {
  const t = await boot();
  try {
    const a = t.browser();
    const s0 = await a.call('GET', '/session');
    assert.deepEqual(s0.json.signIn, { signup: true, sms: false });
    const c = await a.call('POST', '/auth/phone', { phone: '۰۹۱۲ ۱۲۳ ۴۵۶۷' });
    assert.deepEqual(c.json, { phone: '+989121234567', exists: false });
    assert.equal((await a.call('POST', '/auth/phone', { phone: '021 8877 6655' })).json.error.field, 'phone');

    assert.equal((await a.call('POST', '/auth/signup', { phone: '09121234567', name: '', password: PW })).json.error.field, 'name');
    assert.equal((await a.call('POST', '/auth/signup', { phone: '09121234567', name: 'مریم', password: '12345678' })).json.error.field, 'password');
    const made = await a.call('POST', '/auth/signup', { phone: '09121234567', name: 'مریم', password: PW });
    assert.equal(made.status, 200);
    assert.match(made.setCookie!, /HttpOnly/);
    assert.equal(made.json.user.role, 'tester');
    assert.equal(made.json.user.phone, '+989121234567');
    assert.equal(made.json.user.consented, false, 'the owner-access notice comes next, as for an invited tester');
    assert.equal((await a.call('GET', '/workspaces')).status, 200);
    // the password itself is nowhere in the database
    assert.ok(!JSON.stringify(t.db.prepare('SELECT * FROM accounts').all()).includes('۲۰۲۶'));

    // the same number again cannot make a second account
    assert.equal((await t.browser().call('POST', '/auth/signup', { phone: '+98 912 123 4567', name: 'دیگری', password: PW })).status, 409);
    assert.equal((await t.browser().call('POST', '/auth/phone', { phone: '+989121234567' })).json.exists, true);

    const b = t.browser();
    const wrong = await b.call('POST', '/auth/login', { phone: '9121234567', password: 'not the password' });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.json.error.field, 'password');
    // Persian digits in the password, typed with Latin ones on a laptop: the same password
    const ok = await b.call('POST', '/auth/login', { phone: '00989121234567', password: 'یک رمز بلند 2026' });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.user.id, made.json.user.id);
    assert.equal(ok.json.user.signedInWith, 'password');
    assert.equal((await t.browser().call('POST', '/auth/login', { phone: '09350000000', password: PW })).json.error.field, 'phone');
  } finally { t.close(); }
});

test('guessing: ten wrong passwords stop password tries on that number for a while; the right one afterwards is refused too', async () => {
  const t = await boot();
  try {
    await t.browser().call('POST', '/auth/signup', { phone: '09121234567', name: 'مریم', password: PW });
    const x = t.browser();
    for (let i = 0; i < 10; i++) assert.equal((await x.call('POST', '/auth/login', { phone: '09121234567', password: `guess-${i}-xxxx` })).status, 401);
    const locked = await x.call('POST', '/auth/login', { phone: '09121234567', password: PW });
    assert.equal(locked.status, 429);
    const counter = new FailureCounter(2, 1000, (() => { let n = 0; return () => n; })());
    counter.fail('k'); assert.equal(counter.blocked('k'), undefined); counter.fail('k'); assert.ok(counter.blocked('k'));
  } finally { t.close(); }
});

test('sign-up can be closed (MABDA_SIGNUP=off): existing people still sign in, new numbers are refused', async () => {
  const t = await boot({ signup: false });
  try {
    const a = t.browser();
    assert.deepEqual((await a.call('GET', '/session')).json.signIn, { signup: false, sms: false });
    const r = await a.call('POST', '/auth/signup', { phone: '09121234567', name: 'مریم', password: PW });
    assert.equal(r.status, 403);
    assert.equal(r.json.error.code, 'signup_closed');
  } finally { t.close(); }
});

test('a person who came with an invite link adds a phone and a password to the SAME account and keeps their data', async () => {
  const t = await boot();
  try {
    const owner = t.browser();
    await owner.call('POST', '/join', { code: OWNER_CODE });
    const link = (await owner.call('POST', '/owner/people', { name: 'علی' })).json.link as string;
    const ali = t.browser();
    const joined = await ali.call('POST', '/join', { code: link.split('#join=')[1] });
    const id = joined.json.user.id;
    assert.equal(joined.json.user.hasPassword, false);
    assert.equal(joined.json.user.signedInWith, 'link');
    await ali.call('POST', '/consent', {});
    await ali.call('POST', '/bootstrap', {});
    const spaces = (await ali.call('GET', '/workspaces')).json;

    // a number someone else already has is refused
    await t.browser().call('POST', '/auth/signup', { phone: '09350000000', name: 'سارا', password: PW });
    assert.equal((await ali.call('POST', '/account/credentials', { phone: '09350000000', password: PW })).status, 409);
    const added = await ali.call('POST', '/account/credentials', { phone: '0912 555 1234', password: PW });
    assert.equal(added.status, 200);
    assert.equal(added.json.user.id, id);
    assert.equal(added.json.user.hasPassword, true);

    // a new device: phone + password reach the same account and the same spaces; the old link no longer does (a password replaces
    // it: a link in a chat must not stay a way in without the password; the owner can make a fresh one)
    const phone = t.browser();
    const r = await phone.call('POST', '/auth/login', { phone: '09125551234', password: PW });
    assert.equal(r.json.user.id, id);
    assert.deepEqual((await phone.call('GET', '/workspaces')).json, spaces);
    assert.equal((await t.browser().call('POST', '/join', { code: link.split('#join=')[1] })).status, 401);

    // the owner sees the number masked and nothing of the password
    const people = (await owner.call('GET', '/owner/people')).json.people;
    const row = people.find((p: { id: string }) => p.id === id);
    assert.equal(row.phone, '0912•••1234');
    assert.ok(!JSON.stringify(people).includes('scrypt'));

    // the owner has no password way in (the owner key reaches everyone's data)
    assert.equal((await owner.call('POST', '/account/credentials', { phone: '09121111111', password: PW })).status, 403);
  } finally { t.close(); }
});

test('changing the password asks for the old one (not on a device that came in with a link) and signs out every other device', async () => {
  const t = await boot();
  try {
    const a = t.browser();
    await a.call('POST', '/auth/signup', { phone: '09121234567', name: 'مریم', password: PW });
    const b = t.browser();
    await b.call('POST', '/auth/login', { phone: '09121234567', password: PW });
    assert.equal((await a.call('POST', '/account/credentials', { password: 'رمز تازهٔ بلند', currentPassword: 'wrong-wrong' })).json.error.field, 'currentPassword');
    const changed = await a.call('POST', '/account/credentials', { password: 'رمز تازهٔ بلند', currentPassword: PW });
    assert.equal(changed.status, 200);
    assert.equal((await a.call('GET', '/workspaces')).status, 200, 'this device stays');
    assert.equal((await b.call('GET', '/workspaces')).status, 401, 'the other device is out');
    assert.equal((await t.browser().call('POST', '/auth/login', { phone: '09121234567', password: PW })).status, 401);

    // forgot it, no SMS: the owner makes a fresh link; that device may set a new password without the old one
    const owner = t.browser();
    await owner.call('POST', '/join', { code: OWNER_CODE });
    const id = changed.json.user.id;
    const link = (await owner.call('POST', `/owner/people/${id}/link`, {})).json.link as string;
    const c = t.browser();
    await c.call('POST', '/join', { code: link.split('#join=')[1] });
    assert.equal((await c.call('POST', '/account/credentials', { password: 'سومین رمز بلند' })).status, 200);
    assert.equal((await t.browser().call('POST', '/auth/login', { phone: '09121234567', password: 'سومین رمز بلند' })).status, 200);

    // «خروج از دستگاه‌های دیگر»
    const d = t.browser();
    await d.call('POST', '/auth/login', { phone: '09121234567', password: 'سومین رمز بلند' });
    const out = await c.call('POST', '/account/sign-out-others', {});
    assert.ok(out.json.ended >= 1);
    assert.equal((await d.call('GET', '/workspaces')).status, 401);
    assert.equal((await c.call('GET', '/workspaces')).status, 200);
  } finally { t.close(); }
});

test('with SMS on: a new number is proven by a code; a forgotten password is reset by one; wrong codes run out', async () => {
  const t = await boot({ sms: true });
  try {
    const a = t.browser();
    assert.equal((await a.call('GET', '/session')).json.signIn.sms, true);
    assert.equal((await a.call('POST', '/auth/signup', { phone: '09121234567', name: 'مریم', password: PW })).json.error.field, 'code');
    assert.equal((await a.call('POST', '/auth/code', { phone: '09121234567', purpose: 'signup' })).status, 200);
    assert.equal(t.sent.length, 1);
    assert.equal(t.sent[0].to, '+989121234567');
    assert.match(t.sent[0].code, /^\d{6}$/);
    // a second code within a minute is refused (no SMS flooding of one number)
    assert.equal((await a.call('POST', '/auth/code', { phone: '09121234567', purpose: 'signup' })).status, 429);
    // only Iranian numbers get an SMS (international SMS fraud)
    assert.equal((await a.call('POST', '/auth/code', { phone: '+14155552671', purpose: 'signup' })).json.error.code, 'sms_iran_only');
    assert.equal((await a.call('POST', '/auth/signup', { phone: '09121234567', name: 'مریم', password: PW, code: '000000' === t.sent[0].code ? '111111' : '000000' })).json.error.code, 'wrong_code');
    const toFa = (s: string) => s.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
    const made = await a.call('POST', '/auth/signup', { phone: '09121234567', name: 'مریم', password: PW, code: toFa(t.sent[0].code) });
    assert.equal(made.status, 200);
    assert.ok(t.accounts.byPhone('+989121234567')!.phoneVerified);

    // forgot: code → new password → every old device is out
    const r = t.browser();
    assert.equal((await r.call('POST', '/auth/code', { phone: '09121234567', purpose: 'reset' })).status, 200);
    const code = t.sent.at(-1)!.code;
    for (let i = 0; i < 5; i++) await r.call('POST', '/auth/reset', { phone: '09121234567', code: 'x' + i, password: 'رمز تازهٔ بلند' });
    assert.equal((await r.call('POST', '/auth/reset', { phone: '09121234567', code, password: 'رمز تازهٔ بلند' })).json.error.code, 'code_expired', 'five wrong tries end the code');
  } finally { t.close(); }
});

test('a sign-in in use lives on (rolling), an unused one ends, and none outlives the longest life', async () => {
  let now = new Date('2026-12-01T00:00:00Z');
  const t = await boot({ clock: () => now });
  try {
    const a = t.browser();
    await a.call('POST', '/auth/signup', { phone: '09121234567', name: 'مریم', password: PW });
    const day = 86_400_000;
    // used every 80 days: never signed out, and the cookie's life moves with it
    for (let i = 0; i < 3; i++) {
      now = new Date(now.getTime() + 80 * day);
      const r = await a.call('GET', '/workspaces');
      assert.equal(r.status, 200, `use ${i}`);
      assert.match(r.setCookie ?? '', new RegExp(`Max-Age=${SESSION_IDLE_DAYS * 86_400}`));
    }
    // left unused longer than the idle life: out
    now = new Date(now.getTime() + (SESSION_IDLE_DAYS + 1) * day);
    assert.equal((await a.call('GET', '/workspaces')).status, 401);
    // the longest life: a device used every day is still asked to sign in after SESSION_MAX_DAYS
    const accounts = new Accounts(t.db, () => now);
    const s = accounts.startSession(accounts.byPhone('+989121234567')!.id, 'password');
    const start = now.getTime();
    for (let d = 1; d <= SESSION_MAX_DAYS + 1; d += 30) { now = new Date(start + d * day); accounts.bySession(s.token); }
    now = new Date(start + (SESSION_MAX_DAYS + 1) * day);
    assert.equal(accounts.bySession(s.token), undefined);
  } finally { t.close(); }
});

test('passwords are kept as scrypt with their parameters; the Kavenegar sender calls verify/lookup with the 09 number', async () => {
  const h = await hashPassword(PW);
  assert.match(h, /^scrypt\$32768\$8\$3\$/);
  assert.deepEqual(await verifyPassword(PW, h), { ok: true, stale: false });
  assert.equal((await verifyPassword('other password', h)).ok, false);
  assert.equal((await verifyPassword(PW, undefined)).ok, false);
  let seen: { url: string; body: string } | undefined;
  const fake = (async (url: string, init: RequestInit) => { seen = { url, body: String(init.body) }; return new Response(JSON.stringify({ return: { status: 200 } })); }) as unknown as typeof fetch;
  await kavenegarSender({ apiKey: 'KEY', template: 'mabda-code', fetch: fake }).sendCode('+989121234567', '123456');
  assert.equal(seen!.url, 'https://api.kavenegar.com/v1/KEY/verify/lookup.json');
  assert.match(seen!.body, /receptor=09121234567/);
  assert.match(seen!.body, /token=123456/);
  const failing = (async () => new Response(JSON.stringify({ return: { status: 411 } }), { status: 400 })) as unknown as typeof fetch;
  await assert.rejects(kavenegarSender({ apiKey: 'KEY', template: 't', fetch: failing }).sendCode('+989121234567', '1'));
});

test('on Postgres (the deploy): sign-up, sign-in, a link account adding a phone, SMS codes, rolling sessions, sign out others', pgOnly, async () => {
  const db = new PostgresDatabase(PG!, { schema: `s_${crypto.randomBytes(5).toString('hex')}` });
  migrate(db);
  let now = new Date('2026-12-01T00:00:00Z');
  const t = await boot({ db, sms: true, clock: () => now });
  try {
    const a = t.browser();
    await a.call('POST', '/auth/code', { phone: '09121234567', purpose: 'signup' });
    for (let i = 0; i < 2; i++) assert.equal((await a.call('POST', '/auth/signup', { phone: '09121234567', name: 'مریم', password: PW, code: 'x' })).json.error.code, 'wrong_code');
    const made = await a.call('POST', '/auth/signup', { phone: '09121234567', name: 'مریم', password: PW, code: t.sent[0].code });
    assert.equal(made.status, 200);
    assert.equal((await t.browser().call('POST', '/auth/phone', { phone: '+989121234567' })).json.exists, true);
    const b = t.browser();
    assert.equal((await b.call('POST', '/auth/login', { phone: '09121234567', password: PW })).json.user.id, made.json.user.id);
    now = new Date(now.getTime() + 2 * 86_400_000);
    assert.match((await b.call('GET', '/workspaces')).setCookie ?? '', /Max-Age=/);
    assert.equal((await a.call('POST', '/account/sign-out-others', {})).json.ended, 1);
    assert.equal((await b.call('GET', '/workspaces')).status, 401);

    const owner = t.browser();
    await owner.call('POST', '/join', { code: OWNER_CODE });
    const link = (await owner.call('POST', '/owner/people', { name: 'علی' })).json.link as string;
    const ali = t.browser();
    await ali.call('POST', '/join', { code: link.split('#join=')[1] });
    assert.equal((await ali.call('POST', '/account/credentials', { phone: '09125551234', password: PW })).json.error.field, 'code');
    now = new Date(now.getTime() + 61_000);
    await ali.call('POST', '/account/code', { phone: '09125551234' });
    const added = await ali.call('POST', '/account/credentials', { phone: '09125551234', password: PW, code: t.sent.at(-1)!.code });
    assert.equal(added.status, 200);
    assert.equal((await owner.call('GET', '/owner/people')).json.people.find((p: { name: string }) => p.name === 'علی').phone, '0912•••1234');
  } finally { t.close(); db.close(); }
});
