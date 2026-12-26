#!/usr/bin/env node
/**
 * The three guesses §۷۰ moved to provable ground, on a REAL server + temp SQLite, 1280/390, light/dark:
 *   1. «وارد کردن»: a look-alike is named by its evidence (its shared title words drawn in place), once, on ONE line; never a bare «شبیه»
 *   4. the inbox: a proposal's provable contradiction is said on its card («تناقض با «X»: …»)
 *   2. a note line edited IN PLACE is the same thought (revised); a line moved AND edited is a new thought, the old one says «خط حذف شد»
 *   3. a template's gaps are named («بودجهٔ سفر», not «بودجه»)
 * Screenshots → $OUT (default docs/screens)/p3-*.png
 *   OUT=... node scripts/scenario-precision3.mjs
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'mabda-p3-'));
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
  let port = 3291;
  for (const scheme of ['light', 'dark']) for (const width of [1280, 390]) {
    if (process.env.ONLY && process.env.ONLY !== `${width}-${scheme}`) continue;
    const mobile = width < 768;
    await startServer(port++, `${scheme}-${width}`);
    const page = await (await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, locale: 'fa-IR', colorScheme: scheme, deviceScaleFactor: 2, ...(mobile ? { hasTouch: true, isMobile: true } : {}) })).newPage();
    const errors = []; page.on('pageerror', (e) => { if (!/WebSocket/.test(e.message)) errors.push(e.message); });
    const suffix = `${width}${scheme === 'dark' ? '-dark' : ''}`;
    const shot = async (n, full = false) => { await wait(600); await page.screenshot({ path: `${OUT}/p3-${n}-${suffix}.png`, fullPage: full }); };
    const nav = async (d) => { const sel = mobile ? `nav[aria-label="منوی پایینی موبایل"] button:has-text("${d}")` : `nav[aria-label="بخش‌های اصلی نرم‌افزار"] button:has-text("${d}")`; await page.locator(sel).first().evaluate((n) => n.click()); await wait(700); };
    const tryStep = async (name, fn) => { try { await fn(); } catch (e) { if (process.env.DEBUG) { console.log(`--- ${name}\n`, (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 1500)); await page.screenshot({ path: `${OUT}/dbg-${name.replace(/ /g, '-')}.png` }); } missed.push(`[${suffix}] ${name}: ${String(e.message).split('\n')[0]}`); await page.keyboard.press('Escape').catch(() => {}); } };
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByText(/^خانه: /).waitFor();
    const wsName = `دقت ${width}`;
    await page.getByRole('button', { name: /^فضا: / }).first().click();
    await page.getByRole('menuitem', { name: 'فضای تازه…' }).first().click();
    await page.getByRole('radio', { name: 'کسب‌وکار' }).click();
    await page.getByLabel('نام فضا', { exact: true }).fill(wsName);
    await page.getByRole('button', { name: 'افزودن فضا' }).click();
    await page.getByText(`خانه: ${wsName}`).waitFor({ timeout: 8000 });
    const ws = (await call('GET', '/workspaces')).workspaces.find((w) => w.name === wsName);
    const wid = ws.id;
    const state = () => call('GET', `/workspaces/${wid}/state`);
    const nodes = (await state()).nodes;
    const root = nodes.find((n) => !n.parentId);
    await call('POST', `/workspaces/${wid}/objects`, { provenance: 'User Input', status: 'Confirmed', type: 'Fact', nodeId: root.id, title: 'ساعت کاری دفتر تهران', content: 'دفتر تهران از ۹ تا ۵ باز است' });
    await call('POST', `/workspaces/${wid}/objects`, { provenance: 'User Input', status: 'Confirmed', type: 'Fact', nodeId: root.id, title: 'ارسال', content: 'ارسال رایگان است.' });
    await call('POST', `/workspaces/${wid}/objects`, { provenance: 'Imported', status: 'Proposed', type: 'Fact', nodeId: root.id, title: 'ارسال', content: 'ارسال رایگان نیست.' });

    // 2. note lines ↔ thoughts (server rule; the view shows the result)
    const note = (await call('POST', `/workspaces/${wid}/notes`, { nodeId: root.id, content: '[ایده] قیمت اشتراک ماهانه\n[سؤال] مشتری کیست؟\n[ایده] کارگاه آنلاین ماهانه' })).note;
    const t0 = (await state()).thoughts.filter((t) => t.sourceNoteId === note.id);
    let r = await call('PATCH', `/workspaces/${wid}/notes/${note.id}`, { content: '[ایده] قیمت پلن سالانه\n[سؤال] مشتری کیست؟\n[ایده] کارگاه آنلاین ماهانه' });
    const price = t0.find((t) => t.text === 'قیمت اشتراک ماهانه');
    const revised = r.thoughts.find((t) => t.id === price.id);
    assert.equal(revised.text, 'قیمت پلن سالانه', 'edited in place: the same thought, revised');
    r = await call('PATCH', `/workspaces/${wid}/notes/${note.id}`, { content: '[ایده] قیمت پلن سالانه\n[سؤال] مشتری کیست؟\n[ایده] ارسال رایگان\n[ایده] کارگاه حضوری ماهانه' });
    const online = t0.find((t) => t.text === 'کارگاه آنلاین ماهانه');
    const kept = r.thoughts.find((t) => t.id === online.id);
    assert.equal(kept.text, 'کارگاه آنلاین ماهانه', 'a line deleted and a sibling written elsewhere: the old thought is not re-pointed');
    assert.equal(kept.sourceState, 'line_deleted');
    assert.ok(r.thoughts.some((t) => t.text === 'کارگاه حضوری ماهانه' && t.id !== online.id), 'the sibling is its own thought');

    // 3. a template's gaps are named
    const put = await call('PUT', `/workspaces/${wid}`, { ...ws, enabledSpecIds: ['lib_trip_plan'] });
    if (put?.error) missed.push(`[${suffix}] enable spec: ${JSON.stringify(put.error).slice(0, 120)}`);

    await page.reload({ waitUntil: 'networkidle' }); await page.getByText(/^خانه: /).waitFor();
    if (!(await page.getByText(`خانه: ${wsName}`).count())) { await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: wsName }).first().click(); await page.getByText(`خانه: ${wsName}`).waitFor(); }

    await tryStep('inbox conflict', async () => {
      await nav('فکر');
      const line = page.getByText(/^تناقض با «ارسال»:/).first();
      await line.waitFor({ timeout: 5000 }); await line.scrollIntoViewIfNeeded(); await shot('inbox-conflict');
    });
    await tryStep('thoughts', async () => {
      await nav('فکر');
      const deleted = page.getByText(/خط از یادداشت حذف شد/).first();
      await deleted.waitFor({ timeout: 5000 }); await deleted.scrollIntoViewIfNeeded(); await shot('thoughts');
    });

    // 1. import: the look-alike by its evidence
    await tryStep('import', async () => {
      if (!mobile) await page.keyboard.press('Control+KeyJ'); else await page.getByTestId('quick-capture-fab').click();
      const dlg = page.getByRole('dialog', { name: 'افزودن' });
      const tab = dlg.getByRole('radio', { name: /^(وارد کردن|متن)$/ }).first();
      await tab.waitFor(); if ((await tab.getAttribute('aria-checked')) !== 'true') await tab.click();
      await dlg.getByLabel('متن', { exact: true }).fill('## واقعیت: ساعت کاری دفتر شیراز\nدفتر شیراز از ۹ تا ۵ باز است\n\n## ایده: ساعت کاری تابستان\nتابستان‌ها از ۸ تا ۲');
      await dlg.getByRole('button', { name: 'جدا کردن موردها' }).click();
      const ev = dlg.getByText(/^واژه‌های مشترک با «ساعت کاری دفتر تهران»$/).first();
      await ev.waitFor({ timeout: 6000 }); await ev.scrollIntoViewIfNeeded(); await shot('import');
      const box = await ev.evaluate((n) => ({ h: n.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(n).lineHeight), over: n.scrollWidth > n.clientWidth }));
      assert.ok(box.h <= box.lh * 1.2, `one line (${box.h}px, line ${box.lh}px)`);
      if (box.over) missed.push(`[${suffix}] import: the look-alike line is cut`);
      const reason = await dlg.getByText(/بخشی برایش پیدا نشد/).first().innerText();
      assert.doesNotMatch(reason, /ساعت کاری دفتر تهران|شبیه/, 'the look-alike is said once, on its own line');
      assert.equal(await dlg.getByText(/شبیه/).count(), 0, 'no bare «شبیه»');
      await page.keyboard.press('Escape'); await wait(300);
      const discard = page.getByRole('button', { name: /^(دور ریختن|بستن بدون ذخیره|بستن)$/ }).first();
      if (await discard.count()) await discard.click().catch(() => {});
    });

    await tryStep('template gaps', async () => {
      await nav('خانه');
      const sec = page.locator('#home-missing');
      await sec.waitFor({ timeout: 6000 }); await sec.scrollIntoViewIfNeeded(); await shot('template-gaps');

      const text = await page.locator('main').innerText();
      assert.match(text, /بودجهٔ سفر: کل سفر/); assert.doesNotMatch(text, /(^|\n)بودجه:/);
    });
    if (errors.length) missed.push(`[${suffix}] page errors: ${errors.join(' | ').slice(0, 300)}`);
    for (const c of children.splice(0)) { try { process.kill(-c.pid); } catch {} }
  }
} finally {
  await browser?.close();
  for (const c of children) { try { process.kill(-c.pid); } catch {} }
}
if (missed.length) { console.log('MISSED:\n' + missed.join('\n')); process.exitCode = 1; } else console.log('all steps ok');
