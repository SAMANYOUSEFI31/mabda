#!/usr/bin/env node
/**
 * Engines on a REAL server + temp SQLite, 1280/390, light/dark: two contradictions (one number, «است / نیست»), a role-word pair that
 * must stay quiet («سهم من / سهم ما»), and the inbox: a same-claim change, a slot with two answers, a same title.
 * Screenshots → $OUT (default docs/screens)/eng-*.png
 *   node scripts/scenario-engines.mjs
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'mabda-eng-'));
const OUT = process.env.OUT || 'docs/screens';
const children = [];
let BASE = '';
const startServer = async (port, tag) => {
  BASE = `http://127.0.0.1:${port}`;
  children.push(spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, PORT: String(port), MABDA_DB_PATH: join(dir, `${tag}.sqlite`), NODE_ENV: 'development' }, stdio: 'ignore', detached: true }));
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) return; } catch {} await wait(250); }
  throw new Error('server did not start');
};
const call = async (method, path, body) => (await fetch(`${BASE}/api${path}`, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
const missed = [];
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  let port = 3191;
  for (const scheme of ['light', 'dark']) for (const width of [1280, 390]) {
    const mobile = width < 768;
    await startServer(port++, `${scheme}-${width}`);
    const page = await (await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, locale: 'fa-IR', colorScheme: scheme, deviceScaleFactor: 2 })).newPage();
    const errors = []; page.on('pageerror', (e) => { if (!/WebSocket/.test(e.message)) errors.push(e.message); });
    const suffix = `${width}${scheme === 'dark' ? '-dark' : ''}`;
    const shot = async (n, full = true) => { await wait(700); await page.screenshot({ path: `${OUT}/eng-${n}-${suffix}.png`, fullPage: full }); };
    const nav = async (d) => { if (mobile) await page.locator(`nav[aria-label="منوی پایینی موبایل"] button:has-text("${d}")`).first().evaluate((n) => n.click()); else await page.locator(`nav[aria-label="بخش‌های اصلی نرم‌افزار"] button:has-text("${d}")`).first().evaluate((n) => n.click()); await wait(600); };
    const tryStep = async (name, fn) => { try { await fn(); } catch (e) { missed.push(`[${suffix}] ${name}: ${String(e.message).split('\n')[0]}`); await page.keyboard.press('Escape').catch(() => {}); } };
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByText(/^خانه: /).waitFor();
    const wsName = `دقت ${width}`;
    await page.getByRole('button', { name: /^فضا: / }).first().click();
    await page.getByRole('menuitem', { name: 'فضای تازه…' }).first().click();
    await page.getByRole('radio', { name: 'کسب‌وکار' }).click();
    await page.getByLabel('نام فضا', { exact: true }).fill(wsName);
    await page.getByRole('button', { name: 'افزودن فضا' }).click();
    await page.getByText(`خانه: ${wsName}`).waitFor({ timeout: 8000 });
    const wid = (await call('GET', '/workspaces')).workspaces.find((w) => w.name === wsName).id;
    const nodes = (await call('GET', `/workspaces/${wid}/state`)).nodes;
    const product = nodes.find((n) => n.label === 'محصول و خدمت') ?? nodes.filter((n) => !n.parentId)[0];
    const add = (o) => call('POST', `/workspaces/${wid}/objects`, { provenance: 'User Input', status: 'Confirmed', type: 'Fact', nodeId: product.id, ...o });
    // contradictions: one number, two values; the copula said and denied (new); a role-word pair that must stay quiet
    await add({ title: 'اجاره دفتر', content: 'ماهی ۱۸ میلیون تومان' });
    await add({ title: 'اجارهٔ دفتر', content: 'ماهی 22 میلیون تومان' });
    await add({ title: 'ارسال', content: 'ارسال رایگان است.' });
    await add({ title: 'ارسال', content: 'ارسال رایگان نیست.' });
    await add({ title: 'سهم من', content: '۲۰ میلیون تومان' });
    await add({ title: 'سهم ما', content: '۱۰۰ میلیون تومان' });
    // inbox: a same-claim replace; a slot with two answers (replace + the other one); a same title that is not provably the same thing
    await add({ title: 'قیمت دورهٔ پایه', content: 'قیمت دورهٔ پایه ۲ میلیون تومان' });
    await add({ title: 'قیمت دورهٔ پایه', content: 'قیمت دورهٔ پایه ۲٫۵ میلیون تومان', status: 'Proposed' });
    await add({ title: 'ساعت کلاس‌ها', content: 'عصرها، ۵ تا ۷', slotKey: 'eng-slot' });
    await add({ title: 'کلاس صبح', content: 'جمعه‌ها ۹ تا ۱۱', slotKey: 'eng-slot' });
    await add({ title: 'ساعت کلاس‌ها', content: 'عصرها، ۶ تا ۸', slotKey: 'eng-slot', status: 'Proposed' });
    await add({ title: 'تخفیف', content: 'دانشجوها ۱۰٪ تخفیف می‌گیرند.' });
    await add({ title: 'تخفیف', content: 'خرید دوم ۱۵٪ تخفیف دارد.', status: 'Proposed' });
    await page.reload({ waitUntil: 'networkidle' }); await page.getByText(/^خانه: /).waitFor();
    await tryStep('home', async () => { await shot('home'); });
    await tryStep('thinking', async () => { await nav('فکر'); await shot('thinking'); });
    await tryStep('inbox', async () => {
      const box = page.getByText('برای همین جای خالی این را هم داری').first();
      await box.waitFor({ timeout: 4000 }); await box.scrollIntoViewIfNeeded(); await shot('inbox-slot', false);
    });
    await tryStep('contradiction', async () => {
      const h = page.getByText(/^تناقض‌ها/).first(); await h.waitFor({ timeout: 4000 }); await h.scrollIntoViewIfNeeded(); await shot('contradictions', false);
    });
    const body = await page.locator('body').innerText();
    console.log(`[${suffix}] سهم in conflicts:`, /سهم من[^\n]*سهم ما|سهم ما[^\n]*سهم من/.test(body), '| errors:', errors.length);
  }
} finally {
  await browser?.close();
  for (const c of children) try { process.kill(-c.pid); } catch {}
  console.log('missed:', missed.join('\n') || 'none');
}
