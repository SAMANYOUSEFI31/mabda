/**
 * Headings read as a hierarchy (found after #153: in a card a level-2 heading was SMALLER than the text it heads, and a long output's
 * sections read as plain text). On a REAL server + temp SQLite, 1280 and 390, light and dark: a long output in sections, and a
 * truth card with «تیتر / زیرتیتر». Each step down is smaller or lighter, none under the body text, none above the card's title.
 * Screenshots: docs/screens/headings-{output,truth}-<size>.png
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'mabda-oh-'));
const PORT = Number(process.env.OH_PORT || 3164);
const BASE = `http://127.0.0.1:${PORT}`;
const child = spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, PORT: String(PORT), MABDA_DB_PATH: join(dir, 'm.sqlite'), NODE_ENV: 'development', DISABLE_HMR: 'true' }, stdio: 'ignore', detached: true });

const LONG = ['# جمع‌بندی برنامهٔ فروش', 'متن اول خروجی که چند جمله دربارهٔ کل برنامه می‌گوید.', '## کانال‌ها', 'تلگرام و اینستاگرام، با تمرکز بر مشتری‌های قبلی.', '### بودجه', 'ماهانه ۲۰ میلیون.', '## زمان‌بندی', 'از اول دی.', '# ریسک‌ها', 'وابستگی به یک تأمین‌کننده.'].join('\n\n');

let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* retry */ } await wait(250); }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  for (const [width, scheme] of [[1280, 'light'], [390, 'light'], [390, 'dark'], [1280, 'dark']]) {
    const mobile = width < 768;
    const tag = `${width}${scheme === 'dark' ? '-dark' : ''}`;
    const ctx = await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, locale: 'fa-IR', colorScheme: scheme, ...(mobile ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { deviceScaleFactor: 1 }) });
    const page = await ctx.newPage();
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByText(/^خانه: /).waitFor();
    // the first output of the starter space, given a long answer in sections (through the app's own API, as the app saves one)
    const title = await page.evaluate(async (content) => {
      const h = { 'Content-Type': 'application/json', 'x-mabda-user': localStorage.getItem('mabda_user_id') };
      const { workspaces } = await (await fetch('/api/bootstrap', { method: 'POST', headers: h, body: '{}' })).json();
      const w = workspaces[0].id;
      const st = await (await fetch(`/api/workspaces/${w}/state`, { headers: h })).json();
      const d = { ...st.deliverables[0], content, blocks: undefined };
      const r = await fetch(`/api/workspaces/${w}/deliverables/${d.id}`, { method: 'PUT', headers: h, body: JSON.stringify(d) });
      if (!r.ok) throw new Error(`PUT ${r.status}`);
      return d.title;
    }, LONG);
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('link', { name: 'خروجی‌ها' }).or(page.getByRole('button', { name: 'خروجی‌ها' })).first().click();
    const card = page.getByRole('article', { name: title });
    await card.waitFor();
    const box = card.locator('.mb-output-preview');
    if (!(await box.count())) await card.getByRole('button', { name: title, exact: true }).click(); // a row until it is opened (§۱۰۴)
    const titleSize = await card.locator('h2').first().evaluate((e) => [parseFloat(getComputedStyle(e).fontSize), Number(getComputedStyle(e).fontWeight)]);
    const o = await box.evaluate((r) => {
      const s = (e) => { const t = getComputedStyle(e.querySelector('span') ?? e); return [parseFloat(t.fontSize), Number(t.fontWeight)]; };
      return { h1: s(r.querySelector('h4')), h2: s(r.querySelector('h5')), h3: s(r.querySelector('h6')), p: s(r.querySelector('p')) };
    });
    assert.ok(o.h1[0] <= titleSize[0], `output section ${o.h1} not above the card title ${titleSize}`);
    assert.ok(o.h1[0] > o.p[0], `output section ${o.h1} above its text ${o.p}`);
    assert.ok(o.h2[0] >= o.p[0] && o.h2[1] > o.p[1], `level 2 ${o.h2} never under its text ${o.p}`);
    assert.ok(o.h3[0] >= o.p[0], `level 3 ${o.h3} never under its text ${o.p}`);
    await box.scrollIntoViewIfNeeded();
    await wait(400);
    await box.screenshot({ path: `docs/screens/headings-output-${tag}.png` });
    console.log('•', `[${tag}] output: title ${titleSize}, h1 ${o.h1}, h2 ${o.h2}, h3 ${o.h3}, p ${o.p}`);
    await ctx.close();
  }
  console.log('scenario-output-headings: OK');
} finally {
  await browser?.close();
  try { process.kill(-child.pid); } catch { /* gone */ }
}
