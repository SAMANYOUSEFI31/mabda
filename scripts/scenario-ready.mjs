#!/usr/bin/env node
/**
 * §۸۰ on a REAL server + temp SQLite, 1280/390, light/dark: a brand-new space's Home offers its ready requests; one tap opens the
 * request filled in (kind, line, the template's own sections); an empty «خروجی‌ها» lists them by group; «شروع از» holds them; the
 * sections checklist finds a sub-section by its parent's name. Screenshots → $OUT (default docs/screens)/ready-*.png
 *   node scripts/scenario-ready.mjs
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'mabda-ready-'));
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
const check = (name, ok) => { checks.push(`${ok ? 'ok ' : 'FAIL'} ${name}`); if (!ok) missed.push(name); };
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  let port = Number(process.env.PORT0 || 3291);
  for (const scheme of (process.env.SCHEMES || 'light,dark').split(',')) for (const width of (process.env.WIDTHS || '1280,390').split(',').map(Number)) {
    const mobile = width < 768;
    await startServer(port++, `${scheme}-${width}`);
    const ctx = await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, locale: 'fa-IR', colorScheme: scheme, deviceScaleFactor: 2, hasTouch: mobile });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => { if (!/WebSocket/.test(e.message)) errors.push(e.message); });
    const suffix = `${width}${scheme === 'dark' ? '-dark' : ''}`;
    const shot = async (n, full = false) => { await wait(700); await page.screenshot({ path: `${OUT}/ready-${n}-${suffix}.png`, fullPage: full }); };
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
    await tryStep('home', async () => {
      await page.getByTestId('home-ready').waitFor();
      check(`[${suffix}] Home offers the space's own ready requests`, await page.getByTestId('home-ready').getByRole('button', { name: 'پروفایل مشتری' }).count() === 1);
      await page.getByTestId('home-ready').scrollIntoViewIfNeeded();
      await shot('1-home', true);
    });
    await tryStep('dialog', async () => {
      await page.getByTestId('home-ready').getByRole('button', { name: 'پروفایل مشتری' }).click();
      const line = page.locator('#ai-request-line');
      await line.waitFor();
      check(`[${suffix}] the line is filled in and asks her first`, /پروفایل مشتری ایدئال/.test(await line.inputValue()) && /اول تا پنج سؤال/.test(await line.inputValue()));
      check(`[${suffix}] its section is the template's own`, (await page.locator('#ai-scope-hint').innerText()).trim() === 'کسب‌وکار');
      check(`[${suffix}] «شروع از» names the ready request it opened with`, await page.locator('select').first().evaluate((x) => x.selectedOptions[0]?.textContent) === 'پروفایل مشتری');
      check(`[${suffix}] kind is «نوشتن متن»`, await page.getByRole('radio', { name: 'نوشتن متن' }).getAttribute('aria-checked') === 'true');
      await shot('2-dialog');
      // «شروع از» holds the ready ones in a group of their own
      const groups = await page.locator('select optgroup').evaluateAll((g) => g.map((x) => x.getAttribute('label')));
      check(`[${suffix}] «شروع از» has the ready groups`, groups.includes('آماده برای کسب‌وکار') && groups.includes('آماده برای هر موضوع'));
      // back to «از صفر»: the form follows the menu (the ready line, its kind and its section all go)
      await page.locator('select').first().selectOption('');
      await wait(300);
      check(`[${suffix}] «از صفر» empties what the ready request filled`, (await line.inputValue()) === '' && (await page.locator('#ai-scope-hint').innerText()).trim() === 'کل فضا' && await page.getByRole('radio', { name: 'سؤال' }).getAttribute('aria-checked') === 'true');
      await page.keyboard.press('Escape'); await wait(400);
    });
    await tryStep('outputs', async () => {
      await nav('خروجی‌ها');
      await page.getByTestId('ready-requests').waitFor();
      check(`[${suffix}] empty «خروجی‌ها» lists both groups`, await page.getByTestId('ready-requests').locator('h3').count() === 2);
      await shot('3-outputs', true);
    });
    if (scheme === 'light') await tryStep('section search', async () => {
      const wid = (await call('GET', '/workspaces')).workspaces.find((w) => w.name === wsName).id;
      const nodes = (await call('GET', `/workspaces/${wid}/state`)).nodes;
      const brand = nodes.find((n) => n.label === 'برند و پیام');
      for (const label of ['اینستاگرام', 'تلگرام', 'سایت']) await call('POST', `/workspaces/${wid}/nodes`, { parentId: brand.id, label });
      await page.reload({ waitUntil: 'networkidle' }); await wait(1200);
      await nav('خروجی‌ها');
      await page.getByRole('button', { name: 'از صفر', exact: true }).click();
      await page.getByRole('button', { name: 'تغییر بخش‌ها' }).click();
      await page.getByLabel('جستجوی بخش').fill('برند');
      await wait(300);
      const shown = await page.getByTestId('ai-scope-list').locator('label').allInnerTexts();
      check(`[${suffix}] the parent's name finds what is under it`, ['تلگرام', 'محتوا و بازاریابی'].every((x) => shown.some((s) => s.includes(x))));
      await shot('4-search');
      await page.keyboard.press('Escape');
    });
    await tryStep('blank space', async () => {
      // a space made with no template: the work of its kind, reading the whole space (no section filled in)
      const blankName = `خالی ${width}`;
      await page.getByRole('button', { name: /^فضا: / }).first().click();
      await page.getByRole('menuitem', { name: 'فضای تازه…' }).first().click();
      await page.getByRole('radio', { name: 'کسب‌وکار' }).click();
      await page.getByRole('radio', { name: /^خالی/ }).first().click();
      await page.getByLabel('نام فضا', { exact: true }).fill(blankName);
      await page.getByRole('button', { name: 'افزودن فضا' }).click();
      await page.getByText(blankName).first().waitFor({ timeout: 8000 }); await wait(800);
      await nav('خانه');
      await page.getByTestId('home-ready').getByRole('button', { name: 'سه پست معرفی' }).click();
      await page.locator('#ai-request-line').waitFor();
      check(`[${suffix}] blank space: the work of its kind reads the whole space`, (await page.locator('#ai-scope-hint').innerText()).trim() === 'کل فضا');
      await shot('5-blank-dialog');
      await page.keyboard.press('Escape'); await wait(400);
    });
    check(`[${suffix}] no page errors`, errors.length === 0);
    await ctx.close();
  }
} finally {
  await browser?.close();
  for (const c of children) { try { process.kill(-c.pid); } catch {} }
}
console.log(checks.join('\n'));
if (missed.length) { console.log('MISSED:\n' + missed.join('\n')); process.exit(1); }
