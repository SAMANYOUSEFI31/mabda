#!/usr/bin/env node
/**
 * The «done» core path as a tester walks it (2026-11-30 audit), on a REAL server in invite mode + temp SQLite, 390 and 1280:
 *   • signed out: one sentence and one field «لینک دعوت», no wall of text (the notice comes once, on its own screen, as a list);
 *   • a pasted invite link signs in; consent; her own space from the first-run screen;
 *   • a RELOAD opens her space, not the sample made before it (it used to open «قهوهٔ تخصصی آنلاین»);
 *   • a new truth says what it made and where; no «بازبینی هفتگی» on day one;
 *   • a title keeps a leading number («۲۰ درصد …»);
 *   • the backup file is named after the space («مبدأ-زندگی من-….json»), not «mabda-----….json».
 *   CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/scenario-done-path.mjs
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'mabda-done-'));
const PORT = Number(process.env.DP_PORT || 3171);
const BASE = `http://127.0.0.1:${PORT}`;
const OWNER = 'owner-key-for-the-done-path-guard-0123';
const child = spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, PORT: String(PORT), MABDA_DB_PATH: join(dir, 'm.sqlite'), MABDA_BACKUP_DIR: join(dir, 'bk'), MABDA_OWNER_CODE: OWNER, NODE_ENV: 'development', DISABLE_HMR: 'true' }, stdio: 'ignore', detached: true });
const step = (m) => console.log('•', m);

let browser;
try {
  for (let i = 0; i < 160; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* retry */ } await wait(250); }
  const join_ = await fetch(`${BASE}/api/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: OWNER }) });
  const cookie = join_.headers.get('set-cookie').split(';')[0];
  const invite = async (name) => (await (await fetch(`${BASE}/api/owner/people`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name }) })).json()).link.replace(/^https?:\/\/[^/]+/, BASE);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  for (const width of [390, 1280]) {
    const mobile = width < 768;
    const ctx = await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, locale: 'fa-IR', acceptDownloads: true, ...(mobile ? { hasTouch: true, isMobile: true } : {}) });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => { if (!/WebSocket/.test(e.message)) errors.push(e.message); });

    step(`[${width}] signed out: one sentence, one field`);
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByText('ورود با لینک دعوت').waitFor();
    assert.ok((await page.locator('main').innerText()).length < 200, 'no wall of text before signing in');
    assert.equal(await page.getByText(/Clarity/).count(), 0, 'the notice is not on the sign-in screen');

    step(`[${width}] a pasted link signs in; the notice is a list; her space from the first-run screen`);
    await page.getByLabel('لینک دعوت').fill(await invite(`tester-${width}`));
    await page.getByRole('button', { name: 'ورود', exact: true }).click();
    await page.getByRole('button', { name: /فهمیدم/ }).waitFor();
    assert.equal(await page.locator('main li').count(), 3);
    await page.getByRole('button', { name: /فهمیدم/ }).click();
    await page.getByLabel('نام فضا').fill('زندگی من');
    assert.equal(await page.getByText(/قالب/).count(), 0, '«قالب» is not the interface word for a starting structure');
    await page.getByRole('button', { name: 'افزودن فضا' }).click();
    await page.getByText(/^خانه: /).waitFor();

    step(`[${width}] a truth with a leading number keeps it in its title; the toast says what was made`);
    if (mobile) await page.getByTestId('quick-capture-fab').click(); else await page.keyboard.press('Control+KeyJ');
    const dlg = page.getByRole('dialog', { name: 'افزودن' });
    await dlg.getByRole('radio', { name: 'حقیقت', exact: true }).click();
    await dlg.locator('textarea').first().fill('۲۰ درصد درآمد ماهانه را پس‌انداز می‌کنم.');
    assert.equal(await dlg.getByLabel('عنوان').inputValue(), '۲۰ درصد درآمد ماهانه را پس‌انداز می‌کنم');
    await dlg.getByRole('button', { name: 'افزودن حقیقت' }).click();
    await page.getByText('حقیقت ثبت شد؛ در «حقیقت» می‌بینی‌اش.').first().waitFor();
    await wait(400);
    assert.equal(await page.getByText(/بازبینی هفتگی:/).count(), 0, 'a space made minutes ago does not ask for a weekly review');

    step(`[${width}] reload: her space opens, not the sample`);
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByText(/^خانه: /).waitFor();
    assert.match((await page.locator('h1').first().textContent()).replace(/\s+/g, ' '), /زندگی من/);
    assert.equal(await page.getByText('این فضای نمونهٔ یک آدم فرضی است', { exact: false }).count(), 0);

    step(`[${width}] backup: the file is named after the space`);
    await page.evaluate(() => localStorage.removeItem('mabda.space'));
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByText(/^خانه: /).waitFor();
    assert.match((await page.locator('h1').first().textContent()).replace(/\s+/g, ' '), /زندگی من/, 'with nothing remembered, her own newest space still opens');
    const wid = await page.evaluate(async () => (await (await fetch('/api/workspaces')).json()).workspaces.find((w) => !w.isDemo).id);
    const res = await page.request.get(`${BASE}/api/workspaces/${wid}/backup`);
    const disp = res.headers()['content-disposition'];
    assert.equal(decodeURIComponent(disp.split("filename*=UTF-8''")[1]), `مبدأ-زندگی من-${disp.match(/(\d{4}-\d{2}-\d{2})/)[1]}.json`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
  console.log('scenario-done-path: OK');
} finally {
  await browser?.close();
  try { process.kill(-child.pid); } catch { /* gone */ }
}
