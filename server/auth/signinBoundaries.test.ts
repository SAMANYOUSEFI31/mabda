/**
 * Sign-in at its boundaries (2026-12-02 review): a setting switched on after people already have accounts (SMS), numbers SMS does
 * not reach, a provider that fails, digits from another keyboard, and a link that outlived a password. Each of these was a dead end
 * or a hole because the rule lived in two places, or a state change was never followed through.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../app.ts';
import { openDatabase } from '../db/database.ts';
import type { SignInOptions } from './signin.ts';
import { numberNeedsCode, smsReaches } from '../../src/core/phone.ts';
import { SCRYPT_AT_ONCE, hashPassword, verifyPassword } from './password.ts';
import { migrate } from '../db/migrations.ts';

const OWNER_CODE = 'owner-code-for-tests-0123456789';
const PW = 'یک رمز بلند ۲۰۲۶';
const PW2 = 'رمز تازه‌تر و بلندتر ۹۹';

async function boot(opts: { sms?: boolean; db?: ReturnType<typeof openDatabase> } = {}) {
  const db = opts.db ?? openDatabase(':memory:');
  const sent: Array<{ to: string; code: string }> = [];
  const sms = { failNext: false };
  const options: { signIn: SignInOptions } = { signIn: { signup: true, ...(opts.sms ? { sms: { sendCode: async (to: string, code: string) => { if (sms.failNext) { sms.failNext = false; throw new Error('provider down'); } sent.push({ to, code }); } } } : {}) } };
  const { app, accounts } = createApp(db, { auth: { mode: 'invite', ownerCode: OWNER_CODE }, signIn: options.signIn });
  const server = app.listen(0);
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const browser = () => {
    let cookie = '';
    return async (method: string, path: string, body?: unknown) => {
      const r = await fetch(origin + '/api' + path, { method, headers: { 'content-type': 'application/json', origin, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      const set = r.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
      return { status: r.status, json: await r.json().catch(() => ({})) as any };
    };
  };
  return { db, accounts, sent, sms, browser, close: () => server.close() };
}

test('one rule for «does this number need a code»: only SMS on, only an Iranian mobile, only a number new to the account', () => {
  assert.equal(smsReaches(true, '+989121234567'), true);
  assert.equal(smsReaches(false, '+989121234567'), false);
  assert.equal(smsReaches(true, '+4915112345678'), false, 'no SMS abroad');
  assert.equal(numberNeedsCode({ sms: true, e164: '+989121234567', current: undefined }), true, 'first number on the account');
  assert.equal(numberNeedsCode({ sms: true, e164: '+989121234567', current: '+989121234567' }), false, 'the same number: a password change, not a new number');
  assert.equal(numberNeedsCode({ sms: true, e164: '+989351234567', current: '+989121234567' }), true);
  assert.equal(numberNeedsCode({ sms: true, e164: '+4915112345678', current: undefined }), false);
});

test('SMS switched on later: a person who signed up without it changes the password without a code (it used to fail on a hidden field)', async () => {
  const db = openDatabase(':memory:');
  const before = await boot({ db });
  const a = before.browser();
  assert.equal((await a('POST', '/auth/signup', { phone: '09121234567', name: 'مریم', password: PW })).status, 200);
  before.close();
  // the same database, now with SMS: the number was never proven
  const after = await boot({ db, sms: true });
  try {
    const b = after.browser();
    assert.equal((await b('POST', '/auth/login', { phone: '09121234567', password: PW })).status, 200);
    const changed = await b('POST', '/account/credentials', { phone: '09121234567', currentPassword: PW, password: PW2 });
    assert.equal(changed.status, 200, JSON.stringify(changed.json));
    assert.equal((await after.browser()('POST', '/auth/login', { phone: '09121234567', password: PW2 })).status, 200);
    // a NEW number still needs its code
    const moved = await b('POST', '/account/credentials', { phone: '09351234567', currentPassword: PW2, password: PW2 });
    assert.equal(moved.json.error.field, 'code');
  } finally { after.close(); }
});

test('SMS on, a number from abroad: sign-up goes on without a code (none can be sent), and «فراموشی رمز» says why instead of waiting for one', async () => {
  const t = await boot({ sms: true });
  try {
    const a = t.browser();
    const made = await a('POST', '/auth/signup', { phone: '+49 151 1234 5678', name: 'Sara', password: PW });
    assert.equal(made.status, 200, JSON.stringify(made.json));
    assert.equal(t.sent.length, 0);
    const reset = await t.browser()('POST', '/auth/reset', { phone: '+4915112345678', code: '123456', password: PW2 });
    assert.equal(reset.json.error.code, 'sms_iran_only');
    // an Iranian number still proves itself
    assert.equal((await t.browser()('POST', '/auth/signup', { phone: '09121234567', name: 'مریم', password: PW })).json.error.field, 'code');
  } finally { t.close(); }
});

test('an SMS code typed with Arabic-Indic digits is read (an Arabic keyboard, a pasted message)', async () => {
  const t = await boot({ sms: true });
  try {
    const a = t.browser();
    assert.equal((await a('POST', '/auth/code', { phone: '09121234567', purpose: 'signup' })).status, 200);
    const arabic = t.sent[0].code.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
    const made = await a('POST', '/auth/signup', { phone: '09121234567', name: 'مریم', password: PW, code: arabic });
    assert.equal(made.status, 200, JSON.stringify(made.json));
  } finally { t.close(); }
});

test('a provider failure costs nothing: «دوباره» works at once, and only codes that went out count', async () => {
  const t = await boot({ sms: true });
  try {
    const a = t.browser();
    t.sms.failNext = true;
    assert.equal((await a('POST', '/auth/code', { phone: '09121234567', purpose: 'signup' })).status, 502);
    const again = await a('POST', '/auth/code', { phone: '09121234567', purpose: 'signup' });
    assert.equal(again.status, 200, JSON.stringify(again.json));
    // within the minute after a code that went out, the wait applies as before
    assert.equal((await a('POST', '/auth/code', { phone: '09121234567', purpose: 'signup' })).json.error.code, 'code_wait');
  } finally { t.close(); }
});

test('a password ends the invite link: the old link no longer signs in, and the device that set it now asks for the password', async () => {
  const t = await boot();
  try {
    const { code } = t.accounts.invite('نسرین');
    const a = t.browser();
    assert.equal((await a('POST', '/join', { code })).status, 200);
    const set = await a('POST', '/account/credentials', { phone: '09121234567', password: PW });
    assert.equal(set.status, 200, JSON.stringify(set.json));
    assert.equal(set.json.user.signedInWith, 'password');
    assert.equal((await t.browser()('POST', '/join', { code })).status, 401, 'the old link is dead');
    // the next change on the same device asks for the current password (no lasting «link» privilege)
    assert.equal((await a('POST', '/account/credentials', { phone: '09121234567', password: PW2 })).json.error.field, 'currentPassword');
    // the owner can still let someone back in with a fresh link
    const id = (t.db.prepare("SELECT id FROM accounts WHERE name = 'نسرین'").get() as { id: string }).id;
    const fresh = t.accounts.rotate(id);
    assert.equal((await t.browser()('POST', '/join', { code: fresh })).status, 200);
  } finally { t.close(); }
});

test('migration 36: links of accounts that already have a password stop working; the others keep theirs', async () => {
  const db = openDatabase(':memory:');
  db.prepare("INSERT INTO accounts (id, name, role, invite_hash, created_at, phone, password_hash) VALUES ('u_a', 'a', 'tester', 'h1', '2026-12-01', '+989121234567', 'x')").run();
  db.prepare("INSERT INTO accounts (id, name, role, invite_hash, created_at) VALUES ('u_b', 'b', 'tester', 'h2', '2026-12-01')").run();
  db.prepare('DELETE FROM schema_migrations WHERE version = 36').run();
  migrate(db);
  assert.equal((db.prepare("SELECT invite_hash FROM accounts WHERE id = 'u_a'").get() as any).invite_hash, null);
  assert.equal((db.prepare("SELECT invite_hash FROM accounts WHERE id = 'u_b'").get() as any).invite_hash, 'h2');
});

test('password checks take turns (at most SCRYPT_AT_ONCE at once; scripts/measure-scrypt.ts): a burst still answers every one right', async () => {
  assert.equal(SCRYPT_AT_ONCE, 2);
  const h = await hashPassword('a long enough password');
  const results = await Promise.all(Array.from({ length: 7 }, (_, i) => verifyPassword(i % 2 ? 'a long enough password' : 'wrong one', h)));
  assert.deepEqual(results.map((r) => r.ok), [false, true, false, true, false, true, false]);
});
