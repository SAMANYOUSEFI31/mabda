#!/usr/bin/env node
/**
 * «نوشتن و وارد کردن متن در همه‌جا» (docs/ux/decisions.md §۶۵) on a REAL server + temp SQLite, 1280 and 390, light and dark:
 *   • a page copied in a browser (text/html: heading, list, table, link) pasted into «افزودن › وارد کردن», «حقیقت» and «فکر» keeps its
 *     shape as Markdown; the plain text the browser would paste is not used;
 *   • a Persian PDF made by Chromium (server/files/fixtures) read through «از فایل» comes in reading order, with its table;
 *   • the pasted truth shows its table in «پیش‌نمایش»; a pasted thought offers «بخش‌بندی متن».
 *   CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/scenario-paste-files.mjs     Screenshots → docs/screens/paste-*.png
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'mabda-paste-'));
const PORT = Number(process.env.PF_PORT || 3161);
const BASE = `http://127.0.0.1:${PORT}`;
const child = spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, PORT: String(PORT), MABDA_DB_PATH: join(dir, 'm.sqlite'), NODE_ENV: 'development', DISABLE_HMR: 'true' }, stdio: 'ignore', detached: true });
const step = (m) => console.log('•', m);

const PAGE = '<meta charset="utf-8"><h2>برنامهٔ فروش</h2><p>هدف ما <strong>۱۲۰ مشتری</strong> تازه است؛ جزئیات در <a href="https://example.com/plan">این صفحه</a>.</p>'
  + '<ul><li>تماس با مشتری‌های قدیمی</li><li>کمپین Instagram</li></ul><h3>هزینه‌ها</h3>'
  + '<table><tr><th>بخش</th><th>هزینه</th></tr><tr><td>تبلیغات</td><td>۴۵ میلیون</td></tr><tr><td>نمایشگاه</td><td>۳۰ میلیون</td></tr></table>';
const PLAIN = 'برنامهٔ فروش\nهدف ما ۱۲۰ مشتری تازه است\nتماس با مشتری‌های قدیمی\nکمپین Instagram\nهزینه‌ها\nبخش\tهزینه\nتبلیغات\t۴۵ میلیون';
const paste = (loc, html = PAGE, plain = PLAIN) => loc.evaluate((el, [h, p]) => {
  el.focus();
  const dt = new DataTransfer();
  dt.setData('text/html', h); dt.setData('text/plain', p);
  el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
}, [html, plain]);

let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* retry */ } await wait(250); }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  for (const [width, scheme] of [[1280, 'light'], [390, 'light'], [390, 'dark'], [1280, 'dark']]) {
    const mobile = width < 768;
    const tag = `${width}${scheme === 'dark' ? '-dark' : ''}`;
    const ctx = await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, locale: 'fa-IR', colorScheme: scheme, ...(mobile ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { deviceScaleFactor: 1 }) });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => { if (!/WebSocket/.test(e.message)) errors.push(e.message); });
    const shot = async (n) => { await wait(450); return page.screenshot({ path: `docs/screens/paste-${n}-${tag}.png` }); };
    // a fresh page between steps: the dialogs keep an unsent draft on purpose, and closing asks about it
    const fresh = async () => { await page.goto(BASE, { waitUntil: 'networkidle' }); await page.getByText(/^خانه: /).waitFor(); };
    await fresh();
    const open = async (kind) => {
      if (!mobile) await page.keyboard.press('Control+KeyJ');
      else await page.getByTestId('quick-capture-fab').click();
      const dlg = page.getByRole('dialog', { name: 'افزودن' });
      const r = dlg.getByRole('radio', { name: kind, exact: true });
      await r.waitFor();
      if ((await r.getAttribute('aria-checked')) !== 'true') await r.click();
      return page.getByRole('dialog', { name: 'افزودن' });
    };

    step(`[${tag}] «وارد کردن»: صفحهٔ کپی‌شده با تیتر، فهرست، جدول و پیوند می‌آید`);
    let dlg = await open('وارد کردن');
    const box = dlg.getByLabel('متن', { exact: true });
    await box.waitFor();
    await paste(box);
    let v = await box.inputValue();
    assert.match(v, /^## برنامهٔ فروش$/m, v);
    assert.match(v, /\| بخش \| هزینه \|\n\| --- \| --- \|\n\| تبلیغات \| ۴۵ میلیون \|/, 'the table is a table');
    assert.match(v, /^- کمپین Instagram$/m);
    assert.match(v, /\[این صفحه\]\(https:\/\/example\.com\/plan\)/);
    assert.match(v, /\*\*۱۲۰ مشتری\*\*/);
    await shot('1-text');

    step(`[${tag}] «وارد کردن» › از فایل: PDF فارسی ساختهٔ Chromium به ترتیب خواندن`);
    await box.fill('');
    await dlg.locator('input[type=file]').setInputFiles('server/files/fixtures/fa-chromium.pdf');
    for (let i = 0; i < 80 && !/فروش پاییز/.test(await box.inputValue()); i++) await wait(250);
    v = await box.inputValue();
    assert.match(v, /^# برنام(?:ه\u0654?|\u06C0) فروش پاییز$/m, v.slice(0, 200));
    assert.match(v, /هدف ما رسیدن به ۱۲۰ مشتری تازه تا پایان آذر است/);
    assert.match(v, /\| بخش \| هزینه \| مسئول \|/);
    await shot('2-pdf');
    await dlg.getByRole('button', { name: 'جدا کردن موردها' }).click();
    await dlg.getByText(/^\d+|[۰-۹]+ مورد$/).first().waitFor();
    await shot('3-pdf-split');
    await fresh();

    step(`[${tag}] «حقیقت»: همان صفحه با تیتر دو پله، و جدول در پیش‌نمایش`);
    dlg = await open('حقیقت');
    const truth = dlg.getByLabel('چه چیزی درست است؟');
    await truth.waitFor();
    await paste(truth);
    v = await truth.inputValue();
    assert.match(v, /^### برنامهٔ فروش$/m, 'the shallowest heading is «تیتر»');
    assert.match(v, /^#### هزینه‌ها$/m, 'a deeper one «زیرتیتر»');
    assert.match(v, /\| تبلیغات \| ۴۵ میلیون \|/);
    await dlg.getByRole('button', { name: 'پیش‌نمایش' }).click();
    await dlg.locator('table').first().waitFor();
    await shot('4-truth-preview');
    await fresh();

    step(`[${tag}] «فکر»: صفحهٔ ساختاردار، شکلش را نگه می‌دارد و «بخش‌بندی متن» پیشنهاد می‌شود`);
    dlg = await open('فکر');
    const thought = dlg.getByLabel('چه چیزی به ذهنت رسید؟');
    await paste(thought);
    assert.match(await thought.inputValue(), /\| بخش \| هزینه \|/);
    await dlg.getByRole('button', { name: 'بخش‌بندی متن' }).waitFor();
    await shot('5-thought');
    step(`[${tag}] متن بی‌ساختار همان‌طور که مرورگر می‌چسباند می‌آید`);
    await thought.fill('');
    await paste(thought, '<p>یک جملهٔ ساده با <b>یک واژه</b> پررنگ</p>', 'یک جملهٔ ساده با یک واژه پررنگ');
    await wait(100);
    assert.equal(await thought.inputValue(), '', 'no shape: the page is left to the browser (a synthetic paste inserts nothing)');
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
    await ctx.close();
  }
  console.log('✓ paste and files keep their shape');
} finally {
  await browser?.close();
  try { process.kill(-child.pid); } catch { /* gone */ }
  rmSync(dir, { recursive: true, force: true });
}
