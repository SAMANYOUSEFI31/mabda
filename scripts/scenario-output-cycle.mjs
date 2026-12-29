#!/usr/bin/env node
/**
 * §۷۸ on a REAL server + temp SQLite, 1280/390, light/dark: one source for an output's basis; the answer of «درخواست دوباره» lands on
 * the same output even when the other tool dropped the marker; the truth list (sticky search, groups by section, nothing hidden).
 * Screenshots → $OUT (default docs/screens)/cycle-*.png
 *   node scripts/scenario-output-cycle.mjs
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'mabda-cycle-'));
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
const checks = [];
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  let port = Number(process.env.PORT0 || 3261);
  for (const scheme of (process.env.SCHEMES || 'light,dark').split(',')) for (const width of (process.env.WIDTHS || '1280,390').split(',').map(Number)) {
    const mobile = width < 768;
    await startServer(port++, `${scheme}-${width}`);
    const ctx = await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, locale: 'fa-IR', colorScheme: scheme, deviceScaleFactor: 2, hasTouch: mobile, permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => { if (!/WebSocket/.test(e.message)) errors.push(e.message); });
    const suffix = `${width}${scheme === 'dark' ? '-dark' : ''}`;
    const shot = async (n, full = false) => { await wait(700); await page.screenshot({ path: `${OUT}/cycle-${n}-${suffix}.png`, fullPage: full }); };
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
    const add = async (o) => (await call('POST', `/workspaces/${wid}/objects`, { provenance: 'User Input', status: 'Confirmed', type: 'Fact', ...o })).object;
    // 48 truths over the sections (past the 40 a list shows open whole), three of them the output's basis
    const made = [];
    for (let i = 0; i < 48; i++) { const n = nodes[i % nodes.length]; made.push(await add({ nodeId: n.id, title: `حقیقت ${i + 1} در ${n.label}`, content: `متن نمونهٔ شمارهٔ ${i + 1}؛ چیزی که دربارهٔ ${n.label} می‌دانیم.` })); }
    const basis = [made[0], made[7], made[20]];
    const at = new Date().toISOString();
    await call('PUT', `/workspaces/${wid}/deliverables/d1`, { id: 'd1', workspaceId: wid, workstreamId: 'external', deliverableId: 'd1', title: 'متن منوی اینستاگرام', content: '# متن منو\n\nمتن نمونه.', executionMode: 'auto', usedContext: basis.map((o) => ({ id: o.id, version: o.version, nodeId: o.nodeId })), rebuildCount: 0, createdAt: at });
    await page.reload({ waitUntil: 'networkidle' }); await page.getByText(/^خانه: /).waitFor();
    await nav('خروجی‌ها');
    await tryStep('basis dialog', async () => {
      await page.getByRole('button', { name: /^بیشتر دربارهٔ متن منوی/ }).first().click();
      await page.getByRole('menuitem', { name: 'وصل کردن' }).click();
      const dlg = page.getByRole('dialog').filter({ hasText: 'بر پایهٔ کدام حقیقت‌هاست' });
      await dlg.waitFor();
      await shot('basis');
      // the search stays on top as the list scrolls
      await dlg.locator('.mb-dialog__body').evaluate((b) => { b.scrollTop = b.scrollHeight; });
      await shot('basis-scrolled');
      const pinned = await dlg.locator('.mb-picklist__search').evaluate((el) => { const b = el.closest('.mb-dialog__body').getBoundingClientRect(); return Math.abs(el.getBoundingClientRect().top - b.top) < 12; });
      checks.push(`[${suffix}] search pinned while scrolled: ${pinned}`);
      checks.push(`[${suffix}] search focused on open: ${await dlg.locator('.mb-picklist__search input').evaluate((i) => document.activeElement === i)}`);
      const order = await dlg.locator('.mb-picklist__row .mb-check__label').allInnerTexts();
      const nums = order.filter((t) => t.includes('محتوا')).map((t) => Number(t.match(/\d+/)[0]));
      checks.push(`[${suffix}] natural order: ${nums.every((n, i) => !i || nums[i - 1] < n)} (${nums.join(',')})`);
      await page.keyboard.press('Escape'); await dlg.waitFor({ state: 'hidden' });
    });
    await tryStep('rerequest', async () => {
      await page.getByRole('button', { name: /^بیشتر دربارهٔ متن منوی/ }).first().click();
      await page.getByRole('menuitem', { name: 'درخواست دوباره' }).click();
      const dlg = page.getByRole('dialog').filter({ hasText: 'درخواست برای ابزار دیگر' });
      await dlg.getByTestId('request-basis').waitFor();
      await wait(900);
      const ticked = await dlg.getByTestId('request-basis').getByRole('checkbox', { checked: true }).count();
      checks.push(`[${suffix}] rerequest basis ticked: ${ticked} of 3`);
      await shot('rerequest');
      checks.push(`[${suffix}] footer buttons: ${(await dlg.locator('.mb-dialog__foot button').allInnerTexts()).join(' | ')}`);
      await dlg.locator('.mb-dialog__foot button', { hasText: 'کپی' }).click({ timeout: 5000 }).catch(async (e) => { await shot('fail-copy'); throw e; });
      await dlg.getByRole('button', { name: 'وارد کردن متن' }).waitFor();
      await shot('rerequest-copied');
      await dlg.getByRole('button', { name: 'وارد کردن متن' }).click();
      const imp = page.getByRole('dialog').filter({ hasText: 'این متن برای کدام درخواست است' });
      await imp.waitFor();
      // an answer whose marker the other tool dropped
      await imp.getByLabel('متن').fill('## Asset: متن منوی تازه\n\nمنوی تازه با قیمت‌های امروز.');
      await wait(400);
      await shot('import-bound');
      await imp.getByRole('button', { name: 'جدا کردن موردها' }).click();
      await page.getByRole('dialog').filter({ hasText: 'وارد کردن متن' }).getByRole('button', { name: 'به‌روزرسانی خروجی' }).first().click();
      await wait(400); await shot('import-updated');
      await wait(900);
      const outs = (await call('GET', `/workspaces/${wid}/state`)).deliverables.filter((d) => !d.archivedAt);
      checks.push(`[${suffix}] outputs after answer: ${outs.length} (want 1), updated: ${outs.some((d) => d.id === 'd1' && d.content.includes('منوی تازه'))}`);
      await page.keyboard.press('Escape');
    });
    console.log(`[${suffix}] errors:`, errors.length, errors.slice(0, 2));
  }
} finally {
  await browser?.close();
  for (const c of children) try { process.kill(-c.pid); } catch {}
  console.log(checks.join('\n'));
  console.log('missed:', missed.join('\n') || 'none');
}
