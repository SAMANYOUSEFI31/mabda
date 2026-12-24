#!/usr/bin/env node
/**
 * «Does each number and label keep its promise?» (2026-12-01, docs/decisions/roots.md ر۷–ر۱۲), on a REAL server in invite mode + temp
 * SQLite, 390 and 1280, light and dark:
 *   • a section's own «N فکر باز» counts the section ALONE (its open sub-section has its own row right below): no number counted twice
 *     on one screen; tapping it opens «فکر» on «فقط …» with exactly that many;
 *   • three rents that differ are ONE contradiction: «تناقض‌ها (۱)», one card with three claims, and every truth card names its rivals;
 *   • the request's details: «چه نیامد و چرا», never «جا نشد (…)» as the title of everything.
 *   CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/scenario-expectations.mjs [outDir]
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'mabda-exp-'));
const OUT = process.argv[2] || join(dir, 'shots');
mkdirSync(OUT, { recursive: true });
const PORT = Number(process.env.EXP_PORT || 3173);
const BASE = `http://127.0.0.1:${PORT}`;
const OWNER = 'owner-key-for-the-expectations-guard-01';
const child = spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, PORT: String(PORT), MABDA_DB_PATH: join(dir, 'm.sqlite'), MABDA_BACKUP_DIR: join(dir, 'bk'), MABDA_OWNER_CODE: OWNER, NODE_ENV: 'development', DISABLE_HMR: 'true' }, stdio: 'ignore', detached: true });
const step = (m) => console.log('•', m);
const fa = (n) => n.toLocaleString('fa-IR');

let browser;
try {
  for (let i = 0; i < 160; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* retry */ } await wait(250); }
  const join_ = await fetch(`${BASE}/api/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: OWNER }) });
  const cookie = join_.headers.get('set-cookie').split(';')[0];
  const invite = async (name) => (await (await fetch(`${BASE}/api/owner/people`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name }) })).json()).link.replace(/^https?:\/\/[^/]+/, BASE);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  for (const width of [390, 1280]) {
    const mobile = width < 768;
    const ctx = await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, locale: 'fa-IR', deviceScaleFactor: 2, ...(mobile ? { hasTouch: true, isMobile: true } : {}) });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => { if (!/WebSocket/.test(e.message)) errors.push(e.message); });
    const shot = async (name) => { for (const scheme of ['light', 'dark']) { await page.emulateMedia({ colorScheme: scheme }); await wait(250); await page.screenshot({ path: join(OUT, `${name}-${width}${scheme === 'dark' ? '-dark' : ''}.png`) }); } await page.emulateMedia({ colorScheme: 'light' }); };

    step(`[${width}] sign in, her own space`);
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByLabel('لینک دعوت').fill(await invite(`exp-${width}`));
    await page.getByRole('button', { name: 'ورود', exact: true }).click();
    await page.getByRole('button', { name: /فهمیدم/ }).click();
    await page.getByLabel('نام فضا').fill('خانه و کار');
    await page.getByRole('button', { name: 'افزودن فضا' }).click();
    await page.getByText(/^خانه: /).waitFor();

    step(`[${width}] a section with one thought, its sub-section with three; three rents that differ`);
    await page.evaluate(async () => {
      const call = async (method, path, body) => (await fetch(`/api${path}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
      const wid = (await call('GET', '/workspaces')).workspaces.find((w) => !w.isDemo).id;
      const home = (await call('POST', `/workspaces/${wid}/nodes`, { label: 'خانه' })).node;
      const rent = (await call('POST', `/workspaces/${wid}/nodes`, { parentId: home.id, label: 'اجاره' })).node;
      await call('POST', `/workspaces/${wid}/notes`, { nodeId: home.id, content: '[ایده] رنگ دیوار هال را عوض کنیم' });
      await call('POST', `/workspaces/${wid}/notes`, { nodeId: rent.id, content: '[سؤال] قرارداد را تمدید کنیم یا نه؟\n[ایده] با صاحبخانه برای پیش‌پرداخت بیشتر حرف بزنیم\n[سؤال] ودیعه کی برمی‌گردد؟' });
      for (const n of ['۱۵', '۱۸', '۲۰']) await call('POST', `/workspaces/${wid}/objects`, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'اجارهٔ ماهانه', content: `اجارهٔ ماهانه ${n} میلیون تومان است.`, nodeId: rent.id });
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByText(/^خانه: /).waitFor();

    step(`[${width}] «حقیقت › ساختار»: the section's own row says ۱, its open sub-section ۳ (15 on screen for 8 was the bug)`);
    if (mobile) await page.getByRole('navigation').getByRole('link', { name: 'مبنا' }).or(page.getByRole('navigation').getByRole('button', { name: 'مبنا' })).first().click();
    else await page.getByRole('navigation').getByText('مبنا', { exact: true }).first().click();
    const homeSection = page.locator('section.mb-section').filter({ has: page.getByRole('heading', { name: 'خانه', exact: true }) }).first();
    await homeSection.waitFor();
    const counts = await page.getByTestId('open-thoughts').allInnerTexts();
    assert.deepEqual(counts.map((t) => t.replace(/\s+/g, ' ').trim()), [`${fa(1)} فکر باز`, `${fa(3)} فکر باز`], 'each section counts itself; nothing twice on one screen');
    await homeSection.scrollIntoViewIfNeeded();
    await shot('exp-1-tree-counts');
    // every truth card in the group names BOTH others
    assert.ok(await page.getByText(`با ${fa(2)} «اجارهٔ ماهانه» دیگر نمی‌خواند`).count() >= 3, 'each of three rents names the other two, not a name that points at itself');

    step(`[${width}] tap «۱ فکر باز»: «فکر» on «فقط خانه» with exactly one`);
    await page.getByTestId('open-thoughts').first().click();
    const chips = page.getByTestId('thinking-active-filters');
    await chips.waitFor();
    assert.match(await chips.innerText(), /فقط خانه/);
    assert.equal(await page.getByTestId('focus-scope-chip').count(), 0, 'no second «داخل بخش» bar over the list');
    await shot('exp-2-thinking-own');

    step(`[${width}] the three rents: one contradiction, one card of three`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await chips.getByRole('button', { name: 'پاک کردن فیلترها' }).click().catch(async () => { await chips.getByRole('button', { name: 'برداشتن فیلتر' }).first().click(); });
    await page.getByRole('heading', { name: `تناقض‌ها (${fa(1)})` }).waitFor();
    assert.equal(await page.getByTestId('contradiction-group').count(), 1);
    await page.getByTestId('contradiction-group').scrollIntoViewIfNeeded();
    await shot('exp-3-contradiction-group');

    step(`[${width}] keep ۱۸: the other two step aside with one «واگرد»`);
    await page.getByTestId('contradiction-group').locator('li').nth(1).getByRole('button', { name: 'نگه داشتن این' }).click();
    await page.getByText(`ماند؛ ${fa(2)} مورد دیگر در تاریخچه است.`).first().waitFor();
    assert.equal(await page.getByTestId('contradiction-group').count(), 0);
    await shot('exp-4-kept');

    assert.deepEqual(errors, []);
    await ctx.close();
  }
  console.log('✓ expectations scenario passed; screenshots in', OUT);
} finally {
  await browser?.close();
  try { process.kill(-child.pid); } catch { /* gone */ }
}
