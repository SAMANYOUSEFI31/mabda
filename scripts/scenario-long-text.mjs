#!/usr/bin/env node
/**
 * «متن بلند هیچ‌جا از کادرش بیرون نمی‌زند» (2026-12-07, the user at a desktop zoomed out: a long thought pushed Home's margin past
 * the page instead of ending in «…»). On a REAL server + temp SQLite with the long-use sample, writes three thoughts that no layout
 * may let escape: a long sentence, one unbroken string (a pasted hash or token) and a long link. Then at a phone, a desktop and a
 * desktop zoomed out (2560 wide: what Ctrl − leaves), it visits every page and view and fails when anything inside the page's
 * column reaches past it, or the page gets wider than the window. A finding names the element, the page and the size.
 *   CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/scenario-long-text.mjs
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'mabda-longtext-'));
const port = 3600 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${port}`;
const server = spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, PORT: String(port), MABDA_DB_PATH: join(dir, 'l.sqlite'), NODE_ENV: 'development' }, stdio: 'ignore', detached: true });
const stop = () => { try { process.kill(-server.pid); } catch { /* gone */ } };
process.on('exit', stop);
for (let i = 0; i < 120; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* retry */ } await wait(250); }
await fetch(`${BASE}/api/demo/life/reset`, { method: 'POST' });

const TEXTS = [
  'باید از همین هفته هر روز صبح پیش از باز کردن پیام‌ها نیم ساعت روی مهم‌ترین کار روز تمرکز کنم و بعد از آن به بقیهٔ کارها برسم تا روزم با کار خودم شروع شود نه با خواستهٔ دیگران',
  `کد پیگیری ${'۰۱۲۳۴۵۶۷۸۹ABCDEFabcdef'.repeat(14)}`,
  `منبع: https://example.com/${'a-very-long-path-segment-'.repeat(12)}?q=${'x'.repeat(80)}`,
];
const SIZES = [
  { name: '390', width: 390, height: 844, touch: true },
  { name: '1280', width: 1280, height: 900 },
  { name: '2560 (zoomed out)', width: 2560, height: 1440 },
];

/** what reaches past the page's column (scroll containers made to scroll sideways keep their content) */
const escapes = () => {
  const MEANT = '.mb-table-wrap, [data-testid=canvas-stage], [data-testid=canvas-root], pre, code, [data-scroll-x], .is-portal';
  const out = [];
  const de = document.documentElement;
  if (de.scrollWidth > de.clientWidth + 1) out.push(`page is ${de.scrollWidth - de.clientWidth}px wider than the window`);
  const main = document.querySelector('main');
  if (!main) return out;
  const m = main.getBoundingClientRect();
  for (const el of main.querySelectorAll('*')) {
    if (el.closest(MEANT) || el.closest('[inert]')) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (r.left < m.left - 1 || r.right > m.right + 1) {
      const name = `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''} «${(el.textContent || '').trim().slice(0, 24)}»`;
      out.push(`${name} reaches ${Math.round(Math.max(m.left - r.left, r.right - m.right))}px past the page`);
    }
  }
  return [...new Set(out)].slice(0, 6);
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const findings = [];
let checked = 0;
// the three thoughts, written the way she writes them (the add dialog, ⌘J on a desktop)
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'fa-IR' });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  for (const t of TEXTS) {
    await page.keyboard.press('Control+KeyJ');
    const dlg = page.getByRole('dialog', { name: 'افزودن' });
    await dlg.getByLabel('چه چیزی به ذهنت رسید؟').fill(t);
    await dlg.getByRole('button', { name: /^افزودن/ }).click();
    await page.waitForTimeout(900);
  }
  await ctx.close();
}
for (const size of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, locale: 'fa-IR', ...(size.touch ? { isMobile: true, hasTouch: true } : {}) });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  const mobile = size.width < 768;
  const nav = async (label) => {
    const l = page.locator(mobile ? `nav[aria-label="منوی پایینی موبایل"] button:has-text("${label}")` : `nav[aria-label="بخش‌های اصلی نرم‌افزار"] button:has-text("${label}")`);
    if (!(await l.count())) return false;
    await l.first().evaluate((n) => n.click()); await page.waitForTimeout(1000); return true;
  };
  const views = async () => page.locator('[role=radiogroup] [role=radio]').evaluateAll((els) => els.map((e) => e.textContent.trim()));
  const check = async (where) => {
    checked++;
    for (const f of await page.evaluate(escapes)) findings.push(`[${size.name}] ${where}: ${f}`);
  };
  await page.waitForTimeout(800);
  await check('home');
  for (const tab of ['فکر', 'حقیقت', 'خروجی‌ها']) {
    if (!(await nav(tab))) continue;
    await check(tab);
    for (const v of (await views()).slice(0, 4)) {
      const r = page.locator('[role=radio]').filter({ hasText: new RegExp(`^${v}$`) }).first();
      if (!(await r.count())) continue;
      await r.evaluate((n) => n.click()); await page.waitForTimeout(900);
      await check(`${tab} › ${v}`);
    }
  }
  await ctx.close();
}
await browser.close();
console.log(`${checked} pages and views measured at ${SIZES.map((s) => s.name).join(', ')}`);
for (const f of findings) console.log('✗', f);
if (findings.length) { console.log(`${findings.length} finding(s)`); process.exit(1); }
console.log('✓ no long text reaches past its page');
process.exit(0);
