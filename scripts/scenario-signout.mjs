#!/usr/bin/env node
/**
 * One browser, two people (decisions §۱۳۷; docs/current/operations/security.md): after a sign-out, or when someone else signs in, nothing of
 * the first person stays in any tab: not on the page, not in its memory, not in the browser's storage. And a session that only
 * lapsed is not a sign-out: the same person finds the unsent text again.
 *   CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/scenario-signout.mjs
 * REAL server with sign-in on, temp SQLite.
 */
import * as engines from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { limits } from './limits.mjs';
import { misfitsIn } from './misfits.mjs';

if (process.env.PART === '1') process.exit(0); // it goes with the second half of the guards (scenario-guards.mjs)

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'mabda-signout-'));
const PORT = Number(process.env.PORT || 3127), BASE = `http://127.0.0.1:${PORT}`, OWNER = 'owner-key-for-this-test-only-0001';
const child = spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, PORT: String(PORT), MABDA_DB_PATH: join(dir, 'm.sqlite'), MABDA_OWNER_CODE: OWNER, NODE_ENV: 'development' }, stdio: 'ignore', detached: true });
const failures = [];
// each guard has its own people and its own browser context, so they run side by side
const running = [];
const guard = (name, fn) => { running.push(check(name, fn)); };
const within = limits((why) => { console.log('  ✗', why); try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } process.exit(1); });
const check = async (name, fn) => { if (process.env.ONLY && !name.includes(process.env.ONLY)) return; try { await within(name, fn); console.log('  ✓', name); } catch (e) { failures.push(name); console.log('  ✗', name, '\n   ', e.message.split('\n').slice(0, 4).join('\n    ')); } };

const PASS = 'yek-ramz-e-boland-1', FIRST = 'رازِ نفر اول', DRAFT = 'فکر نیمه‌تمام نفر اول';
let browser, n = 0;
/** a person with a space of their own, made through the API (their phone, their space's name) */
async function person(spaceName) {
  const phone = `0912000${String(1000 + n++)}`;
  const post = async (path, body, cookie, method = 'POST') => { const r = await fetch(`${BASE}/api${path}`, { method, headers: { 'content-type': 'application/json', origin: BASE, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`); return r; };
  const cookie = (await post('/auth/signup', { phone, name: spaceName, password: PASS })).headers.getSetCookie()[0].split(';')[0];
  await post('/consent', {}, cookie);
  await post(`/workspaces/ws_${phone}`, { id: `ws_${phone}`, name: spaceName, purpose: 'personal', createdAt: new Date().toISOString() }, cookie, 'PUT');
  return { phone, spaceName, cookie };
}
const signIn = async (page, p) => {
  await page.getByLabel('شمارهٔ موبایل').fill(p.phone); await page.getByRole('button', { name: 'ادامه' }).click();
  await page.locator('input[name=password]').fill(PASS); await page.getByRole('button', { name: 'ورود', exact: true }).click();
};
const inside = (page, p) => page.getByText(`خانه: ${p.spaceName}`).first().waitFor({ timeout: 25000 });
const signInPage = (page) => page.getByTestId('sign-in').waitFor({ timeout: 25000 });
const signOut = async (page) => { await page.getByRole('button', { name: /^حساب کاربری/ }).first().click(); await page.getByRole('menuitem', { name: 'خروج', exact: true }).click(); };
const writeDraft = async (page) => { await page.locator('body').press('n'); await page.getByRole('dialog').locator('textarea').first().fill(DRAFT); };
/** everything this tab holds: the page (hidden parts too), both storages, the history entry, the title */
const held = (page) => page.evaluate(() => JSON.stringify([document.documentElement.outerHTML, { ...localStorage }, { ...sessionStorage }, history.state, document.title, location.href]));
const nothingOf = async (page, p) => { const h = await held(page); for (const t of [p.spaceName, DRAFT]) assert.ok(!h.includes(t), `«${t}» is still in the tab`); };
const twoTabs = async () => {
  const [a, b] = [await person(`${FIRST} ${n}`), await person(`فضای نفر دوم ${n}`)];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'fa-IR' });
  ctx.setDefaultTimeout(25_000);
  const one = await ctx.newPage(), two = await ctx.newPage();
  await one.goto(BASE); await signInPage(one); await signIn(one, a); await inside(one, a);
  await two.goto(BASE); await inside(two, a);
  return { a, b, ctx, one, two };
};

try {
  for (let i = 0; i < 80; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* retry */ } await wait(250); }
  const engine = process.env.ENGINE ?? 'chromium';
  browser = await engines[engine].launch(engine === 'webkit' ? {} : { executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });

  guard('«خروج» in one tab clears every tab; the next person finds nothing of the first', async () => {
    const { a, b, ctx, one, two } = await twoTabs();
    await writeDraft(two);
    // what only the page's memory holds: gone when the page is a new one
    for (const p of [one, two]) await p.evaluate((t) => { window.__left = t; }, a.spaceName);
    await one.bringToFront(); await signOut(one);
    for (const p of [one, two]) { await signInPage(p); await nothingOf(p, a); }
    await signIn(one, b); await inside(one, b);
    await wait(800);
    await inside(one, b); // the other tab did not sign her out again
    for (const p of [one, two]) { await nothingOf(p, a); assert.equal(await p.evaluate(() => window.__left), undefined, 'the page of the first person lives on'); }
    await two.reload(); await inside(two, b);
    await ctx.close();
  });

  guard('someone else signs in with a link while the first is still in: that tab is theirs, the other one leaves', async () => {
    const { a, ctx, one, two } = await twoTabs();
    await writeDraft(two);
    for (const p of [one, two]) await p.evaluate((t) => { window.__left = t; }, a.spaceName);
    const owner = (await fetch(`${BASE}/api/join`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ code: OWNER }) })).headers.getSetCookie()[0].split(';')[0];
    const { link } = await (await fetch(`${BASE}/api/owner/people`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, cookie: owner }, body: JSON.stringify({ name: 'مهمان' }) })).json();
    await one.goto(`${BASE}/${new URL(link).hash}`); // only the hash changes: the page itself stays
    await one.getByText('پیش از شروع، مهمان').waitFor({ timeout: 25000 });
    await wait(1200);
    assert.equal(await one.getByText('پیش از شروع، مهمان').count(), 1, 'the tab she just signed in to threw her out');
    for (const p of [one, two]) { await nothingOf(p, a); assert.equal(await p.evaluate(() => window.__left), undefined, 'the page of the first person lives on'); }
    assert.ok(await two.getByTestId('sign-in').count() + await two.getByText('پیش از شروع، مهمان').count(), 'the other tab still shows the first person');
    await ctx.close();
  });

  guard('a tab that was asleep during all this leaves the moment it is looked at', async () => {
    const { a, b, ctx, one, two } = await twoTabs();
    await writeDraft(two);
    // a frozen tab (a phone, a laptop lid) is not told what other tabs did
    await two.evaluate(() => { window.addEventListener('storage', (e) => e.stopImmediatePropagation(), true); });
    await one.bringToFront(); await signOut(one); await signInPage(one); await signIn(one, b); await inside(one, b);
    await two.bringToFront(); await two.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await wait(1500);
    await nothingOf(two, a);
    await one.bringToFront(); await wait(300); await inside(one, b);
    assert.ok((await one.evaluate(() => localStorage.getItem('mabda.account'))), 'the second person\'s own mark was cleared by the first person\'s tab');
    await ctx.close();
  });

  guard('a session that lapsed is not a sign-out: the same person finds the unsent text; another person does not', async () => {
    for (const same of [true, false]) {
      const { a, b, ctx, one, two } = await twoTabs();
      await two.close(); await writeDraft(one); await one.keyboard.press('Escape');
      await ctx.clearCookies();
      await one.evaluate(() => window.dispatchEvent(new Event('mabda:signed-out'))); // what any refused request says
      await signInPage(one);
      const next = same ? a : b;
      await signIn(one, next); await inside(one, next);
      if (same) { await one.locator('body').press('n'); assert.equal(await one.getByRole('dialog').locator('textarea').first().inputValue(), DRAFT); }
      else await nothingOf(one, a);
      await ctx.close();
    }
  });
  guard('«خروج» that did not reach the server says so, offers the way back to the same page and its draft, and can be tried again', async () => {
    const { a, ctx, one } = await twoTabs();
    // a draft left in the middle: the page was loaded again before «افزودن» was closed
    await writeDraft(one); await one.reload(); await inside(one, a);
    await one.evaluate(() => { window.__same = true; });
    await ctx.setOffline(true);
    const failed = one.getByRole('alertdialog').or(one.getByRole('dialog')).filter({ hasText: 'خروج انجام نشد' });
    await signOut(one); await failed.waitFor();
    assert.equal(await one.getByTestId('sign-in').count(), 0);
    // she changes her mind while still offline: the page she was on, with nothing to load again
    await failed.getByRole('button', { name: 'برگشت به برنامه' }).click(); await failed.waitFor({ state: 'detached' });
    await inside(one, a);
    assert.equal(await one.evaluate(() => window.__same), true);
    await ctx.setOffline(false);
    await one.locator('body').press('n');
    assert.equal(await one.getByRole('dialog').locator('textarea').first().inputValue(), DRAFT);
    await one.reload(); await inside(one, a);
    // and once she is online, the same question's «تلاش دوباره» does sign her out
    await ctx.setOffline(true); await signOut(one); await failed.waitFor();
    await ctx.setOffline(false);
    await failed.getByRole('button', { name: 'تلاش دوباره' }).click();
    await signInPage(one); await nothingOf(one, a);
    await ctx.close();
  });
  guard('a person invited by a link reaches a space of her own on a phone, and is still in it when the page is loaded again', async () => {
    const name = 'زندگی من', post = (path, body, cookie) => fetch(`${BASE}/api${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
    const owner = (await post('/join', { code: OWNER })).headers.getSetCookie()[0].split(';')[0];
    const { link } = await (await post('/owner/people', { name: 'دعوت‌شده' }, owner)).json();
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'fa-IR', hasTouch: true, isMobile: true }); ctx.setDefaultTimeout(25_000);
    const page = await ctx.newPage(); await page.goto(`${BASE}/${new URL(link).hash}`);
    await page.getByText('پیش از شروع، دعوت‌شده').waitFor(); await page.getByRole('main').getByRole('button').first().click(); // her yes to what the page tells her
    await page.getByLabel('نام فضا', { exact: true }).fill(name); await page.getByRole('button', { name: 'افزودن فضا' }).click();
    for (let i = 0; i < 2; i++) { await page.getByText(`خانه: ${name}`).first().waitFor(); if (!i) await page.reload(); }
    assert.ok(!page.url().includes('join'), 'the invitation stays in the address: whoever sees it can use it');
    await ctx.close();
  });
  guard('«حذف همهٔ داده‌ها» needs her own words, then leaves nothing of hers, here or on the server; another person keeps everything', async () => {
    const { a, b, ctx, one, two } = await twoTabs(); await two.close();
    const spaces = async (p) => (await fetch(`${BASE}/api/workspaces`, { headers: { cookie: p.cookie } })).json();
    await one.getByRole('button', { name: /^حساب کاربری/ }).first().click(); await one.getByRole('menuitem', { name: 'حساب و داده‌ها' }).click();
    await one.getByRole('dialog').getByRole('button', { name: /^حذف همهٔ داده‌ها/ }).click();
    const ask = one.getByRole('alertdialog'), go = ask.getByRole('button', { name: 'حذف همهٔ داده‌ها' });
    for (const words of ['', 'حذف']) { await ask.getByLabel('عبارت تأیید').fill(words); assert.ok(await go.isDisabled(), `«${words}» was enough to erase everything`); }
    assert.equal((await spaces(a)).workspaces.length, 1);
    await ask.getByLabel('عبارت تأیید').fill('حذف همهٔ داده‌ها'); await go.click();
    await ask.waitFor({ state: 'detached' }); await one.getByText(a.spaceName).first().waitFor({ state: 'detached' });
    await one.reload(); await one.waitForLoadState('networkidle'); await nothingOf(one, a);
    assert.deepEqual((await spaces(a)).workspaces ?? [], [], 'a space of hers is still on the server');
    assert.equal((await spaces(b)).workspaces.length, 1, 'another person lost a space');
    await ctx.close();
  });
  await Promise.all(running);
  for (const m of misfitsIn(join(dir, 'm.sqlite'))) { failures.push(m); console.log('  ✗ a right request was refused (§۱۵۶):', m); }
} finally {
  await browser?.close();
  try { process.kill(-child.pid, 'SIGTERM'); } catch { /* gone */ }
  await wait(300); rmSync(dir, { recursive: true, force: true });
}
if (failures.length) { console.error(`${failures.length} red`); process.exit(1); }
console.log('all green');
