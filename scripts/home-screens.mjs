#!/usr/bin/env node
/**
 * «خانه» with nothing, three, eighteen and sixty-odd things waiting, on a phone and a computer, light and dark (docs/decisions §۱۸۲).
 *   SCREENS_OUT=/somewhere node scripts/home-screens.mjs
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { homeSpace } from './home-space.mjs';

const OUT = process.env.SCREENS_OUT || 'docs/screens/home'; mkdirSync(OUT, { recursive: true });
const PORT = 3177, BASE = `http://127.0.0.1:${PORT}`;
const server = spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, PORT: String(PORT), MABDA_DB_PATH: join(mkdtempSync(join(tmpdir(), 'mabda-home-')), 'm.sqlite'), NODE_ENV: 'development' }, stdio: 'ignore', detached: true });
const SIZES = { none: 'هیچ', few: 'سه', mid: 'هجده', many: 'شصت' };
try {
  for (let i = 0; i < 80; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 250)); }
  await fetch(`${BASE}/api/bootstrap`);
  for (const [size, n] of Object.entries(SIZES)) await homeSpace(BASE, `ws_home_${size}`, `کارگاه ${n}`, size);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  for (const scheme of (process.env.SCHEMES || 'light,dark').split(',')) for (const width of [390, 1280]) {
    const mobile = width < 768;
    const ctx = await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, deviceScaleFactor: 2, locale: 'fa-IR', colorScheme: scheme, hasTouch: mobile, isMobile: mobile });
    const page = await ctx.newPage();
    // words still in «افزودن» of the crowded homes: «ادامهٔ کار» names them, and the session of a thought behind them
    await page.addInitScript(() => { for (const s of ['mid', 'many']) sessionStorage.setItem(`mabda.quickDraft.ws_home_${s}`, 'از هر مشتری بعد از سفارش سوم یک جمله نظر بگیریم'); });
    await page.goto(BASE, { waitUntil: 'networkidle' }); await page.getByText(/^خانه: /).waitFor();
    const shot = async (name, full) => { await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}/${name}-${width}-${scheme}.png`, fullPage: !!full }); };
    for (const [size, n] of Object.entries(SIZES)) {
      await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: new RegExp(`کارگاه ${n}`) }).first().click();
      await page.getByText(`خانه: کارگاه ${n}`).waitFor(); await page.waitForLoadState('networkidle');
      await shot(size); await shot(`${size}-full`, true);
      const rest = page.locator('[data-wait-rest] button').first();
      if (!(await rest.count())) continue;
      const numbers = page.getByRole('button', { name: 'ثبت عددها' });
      if (await numbers.count()) { await numbers.click(); await shot(`${size}-numbers`, true);
        // one of them is refused: what she typed, the reason and the way to try again stand in its own place
        const one = page.locator('[data-wait-item^="numbers:"]').first();
        await page.route(/\/measurements/, (r) => r.abort()); await one.getByRole('textbox').fill('۷۵۰'); await one.getByRole('button', { name: 'ثبت عدد' }).click(); await one.locator('[data-wait-failed]').waitFor(); await page.unroute(/\/measurements/);
        await one.scrollIntoViewIfNeeded(); await shot(`${size}-error`);
        await page.getByRole('button', { name: 'بستن عددها' }).click(); }
      // what opens only when she asks: the two sides of a contradiction, and her words beside a result
      const compare = page.getByRole('button', { name: 'مقایسه', exact: true });
      if (await compare.count()) { await compare.click(); await page.getByRole('button', { name: /^افزودن توضیح/ }).click(); await page.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); }); await shot(`${size}-compare`, true); await page.getByRole('button', { name: 'بستن مقایسه' }).click(); await page.getByRole('button', { name: /^بستن نوشته/ }).click(); }
      await rest.click(); await shot(`${size}-open`, true);
    }
    await ctx.close();
  }
  await browser.close();
} finally { process.kill(-server.pid); }
