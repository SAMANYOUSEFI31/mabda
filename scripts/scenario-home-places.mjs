#!/usr/bin/env node
/**
 * §۷۶ on a REAL server + temp SQLite, 1280/390, light/dark: Home «منتظر تو» holds exactly the set of «فکر › منتظر تو» and the dated
 * upkeep has its own section; the thinking canvas names the waiting group; an output on no truth says so and can be linked.
 * Screenshots → $OUT (default docs/screens)/places-*.png
 *   node scripts/scenario-home-places.mjs
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'mabda-places-'));
const OUT = process.env.OUT || 'docs/screens';
const children = [];
let BASE = '';
const startServer = async (port, tag) => {
  BASE = `http://127.0.0.1:${port}`;
  children.push(spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, PORT: String(port), MABDA_DB_PATH: join(dir, `${tag}.sqlite`), NODE_ENV: 'development' }, stdio: 'ignore', detached: true }));
  for (let i = 0; i < 160; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) return; } catch {} await wait(250); }
  throw new Error('server did not start');
};
const call = async (method, path, body) => (await fetch(`${BASE}/api${path}`, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
const missed = [];
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  let port = Number(process.env.PORT0 || 3241);
  for (const scheme of (process.env.SCHEMES || 'light,dark').split(',')) for (const width of (process.env.WIDTHS || '1280,390').split(',').map(Number)) {
    const mobile = width < 768;
    await startServer(port++, `${scheme}-${width}`);
    const page = await (await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, locale: 'fa-IR', colorScheme: scheme, deviceScaleFactor: 2 })).newPage();
    const errors = []; page.on('pageerror', (e) => { if (!/WebSocket/.test(e.message)) errors.push(e.message); });
    const suffix = `${width}${scheme === 'dark' ? '-dark' : ''}`;
    const shot = async (n, full = true) => { await wait(800); await page.screenshot({ path: `${OUT}/places-${n}-${suffix}.png`, fullPage: full }); };
    const nav = async (d) => { if (mobile) await page.locator(`nav[aria-label="منوی پایینی موبایل"] button:has-text("${d}")`).first().evaluate((n) => n.click()); else await page.locator(`nav[aria-label="بخش‌های اصلی نرم‌افزار"] button:has-text("${d}")`).first().evaluate((n) => n.click()); await wait(700); };
    const tryStep = async (name, fn) => { try { await fn(); } catch (e) { missed.push(`[${suffix}] ${name}: ${String(e.message).split('\n')[0]}`); await page.keyboard.press('Escape').catch(() => {}); } };
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByText(/^خانه: /).waitFor();
    const wsName = `کافه ${width}`;
    await page.getByRole('button', { name: /^فضا: / }).first().click();
    await page.getByRole('menuitem', { name: 'فضای تازه…' }).first().click();
    await page.getByRole('radio', { name: 'کسب‌وکار' }).click();
    await page.getByLabel('نام فضا', { exact: true }).fill(wsName);
    await page.getByRole('button', { name: 'افزودن فضا' }).click();
    await page.getByText(`خانه: ${wsName}`).waitFor({ timeout: 8000 });
    const wid = (await call('GET', '/workspaces')).workspaces.find((w) => w.name === wsName).id;
    const nodes = (await call('GET', `/workspaces/${wid}/state`)).nodes;
    const product = nodes.find((n) => n.label === 'محصول و خدمت') ?? nodes.filter((n) => !n.parentId)[0];
    const add = async (o) => (await call('POST', `/workspaces/${wid}/objects`, { provenance: 'User Input', status: 'Confirmed', type: 'Fact', nodeId: product.id, ...o })).object;
    const price = await add({ title: 'قیمت قهوهٔ روز', content: 'هر فنجان ۹۰ هزار تومان' });
    await add({ title: 'ساعت کار', content: 'هر روز ۸ صبح تا ۱۰ شب' });
    await add({ title: 'تخفیف تابستان', content: 'تا آخر شهریور ۱۰٪', validUntil: '2025-09-21' });
    await add({ title: 'منوی صبحانه', content: 'فقط آخر هفته‌ها', status: 'Needs Review' });
    await add({ title: 'شیر گیاهی', content: 'شیر جو هم داریم', status: 'Proposed' });
    await add({ title: 'ارسال', content: 'تا ۳ کیلومتر رایگان', status: 'Proposed' });
    await call('POST', `/workspaces/${wid}/notes`, { nodeId: product.id, content: 'سؤال: کیک خانگی هم بفروشیم؟\nایده: کارت وفاداری کاغذی' });
    const at = new Date().toISOString();
    const out = (id, title, used) => call('PUT', `/workspaces/${wid}/deliverables/${id}`, { id, workspaceId: wid, workstreamId: 'chat', deliverableId: id, title, content: `# ${title}\n\nمتن نمونه.`, executionMode: 'auto', usedContext: used, rebuildCount: 0, createdAt: at });
    await out('d1', 'متن منوی اینستاگرام', [{ id: price.id, version: price.version, nodeId: price.nodeId }]);
    await out('d2', 'متن تابلو جلوی در', []);
    await call('PATCH', `/workspaces/${wid}/objects/${price.id}`, { content: 'هر فنجان ۱۱۰ هزار تومان', expectedUpdatedAt: price.updatedAt });
    await page.reload({ waitUntil: 'networkidle' }); await page.getByText(/^خانه: /).waitFor();
    await tryStep('home', async () => { await shot('home'); });
    await tryStep('thinking', async () => { await nav('فکر'); await shot('thinking'); });
    await tryStep('canvas', async () => {
      await page.getByRole('radio', { name: 'بوم' }).first().click(); await wait(1200); await shot('canvas', false);
      const w = page.getByRole('button', { name: /^منتظر تو/ }).first();
      if (await w.count()) { await w.click(); await wait(900); await shot('canvas-to-list', false); }
    });
    await tryStep('outputs', async () => { await nav('خروجی‌ها'); await shot('outputs'); });
    await tryStep('link', async () => {
      const b = page.getByRole('button', { name: 'وصل کردن' }).first();
      if (!(await b.count())) return;
      await b.click(); await page.getByRole('dialog').waitFor();
      const dlg = page.getByRole('dialog').filter({ hasText: 'بر پایهٔ کدام حقیقت‌هاست' });
      await dlg.getByRole('checkbox', { name: 'ساعت کار' }).check({ force: true });
      await shot('link-dialog', false);
      await dlg.getByRole('button', { name: /^وصل کردن/ }).click();
      await page.getByText('به ۱ حقیقت وصل شد.').first().waitFor({ timeout: 5000 });
      await page.getByText('متن تابلو جلوی در').first().scrollIntoViewIfNeeded();
      await shot('linked', false);
    });
    console.log(`[${suffix}] errors:`, errors.length, errors.slice(0, 2));
  }
} finally {
  await browser?.close();
  for (const c of children) try { process.kill(-c.pid); } catch {}
  console.log('missed:', missed.join('\n') || 'none');
}
