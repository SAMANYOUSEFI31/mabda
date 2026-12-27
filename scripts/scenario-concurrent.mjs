#!/usr/bin/env node
/**
 * §۸۱ on a REAL server + temp SQLite, 1280/390, light/dark: the order of decisions drawn as steps (1 → a group of 4 → a group of 2,
 * the owner's example), a concurrent unit opened as one surface with every member whole, edited in place and settled with one act;
 * then the next step becomes «الان». Screenshots → $OUT (default docs/screens)/concurrent-*.png
 *   node scripts/scenario-concurrent.mjs
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'mabda-concurrent-'));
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
  let port = Number(process.env.PORT0 || 3261);
  for (const scheme of (process.env.SCHEMES || 'light,dark').split(',')) for (const width of (process.env.WIDTHS || '1280,390').split(',').map(Number)) {
    const mobile = width < 768;
    await startServer(port++, `${scheme}-${width}`);
    const page = await (await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, locale: 'fa-IR', colorScheme: scheme, deviceScaleFactor: 2 })).newPage();
    page.setDefaultTimeout(6000);
    const errors = []; page.on('pageerror', (e) => { if (!/WebSocket/.test(e.message)) errors.push(e.message); });
    const suffix = `${width}${scheme === 'dark' ? '-dark' : ''}`;
    const shot = async (n, full = true) => { await wait(800); await page.screenshot({ path: `${OUT}/concurrent-${n}-${suffix}.png`, fullPage: full }); };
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
    const node = nodes.find((n) => n.label === 'محصول و خدمت') ?? nodes.filter((n) => !n.parentId)[0];
    const add = async (title, content, status = 'Proposed', type = 'Decision') => (await call('POST', `/workspaces/${wid}/objects`, { provenance: 'User Input', status, type, nodeId: node.id, title, content })).object;
    // step 1: one decision; step 2: four that rest on each other in a ring and on step 1; step 3: a pair that rests on the ring
    const audience = await add('مشتری اصلی', 'کارمندهای اطراف کافه که صبح‌ها عجله دارند.');
    const price = await add('قیمت اشتراک', 'ماهی ۹۰۰ هزار تومان برای ۲۰ فنجان.');
    const pack = await add('بستهٔ اشتراک', 'هر روز کاری یک فنجان قهوهٔ روز، بی صف.', 'Confirmed');
    const hours = await add('ساعت تحویل', 'از ۷ تا ۹ صبح، آماده روی پیشخوان.');
    const cups = await add('لیوان همراه', 'لیوان دائمی با نام مشتری، بی هزینهٔ لیوان یک‌بارمصرف.');
    const sign = await add('تابلوی پیشخوان', 'یک تابلوی کوچک «اشتراکی‌ها از این طرف».');
    const post = await add('پست معرفی', 'یک پست اینستاگرام با عکس پیشخوان صبح.');
    const deps = async (o, ids) => call('PUT', `/workspaces/${wid}/objects/${o.id}/dependencies`, { dependsOn: ids.map((x) => x.id) });
    await deps(price, [audience, pack]); await deps(pack, [hours]); await deps(hours, [cups]); await deps(cups, [price]);
    await deps(sign, [post, hours]); await deps(post, [sign]);
    // a «قدیمی»: the review shows the change it asks about (decisions §81, sweep)
    const cup = await add('قیمت فنجان', 'هر فنجان ۹۰ هزار تومان.', 'Confirmed', 'Fact');
    const menu = await add('متن منو', 'قهوهٔ روز با قیمت روز، روی تابلو.', 'Confirmed', 'Decision');
    await deps(menu, [cup]);
    // a far one: rests on «متن منو», which rests on «قیمت فنجان»; its review names the path (§82)
    const flyer = await add('برگهٔ بیرون‌بر', 'برگه‌ای کنار در با همان متن منو.', 'Confirmed', 'Decision');
    await deps(flyer, [menu]); await wait(1100);
    await call('PATCH', `/workspaces/${wid}/objects/${cup.id}`, { content: 'هر فنجان ۱۱۰ هزار تومان، از اول دی.', expectedUpdatedAt: cup.updatedAt });
    // §82: a draft of THIS truth («پیش‌نویس‌ها») beside a truth whose dependency changed («قدیمی‌ها»), and a stored mark with no dependency
    const hours2 = await add('ساعت کار', 'هر روز ۷ صبح تا ۱۰ شب.', 'Confirmed', 'Fact');
    await call('PATCH', `/workspaces/${wid}/objects/${hours2.id}`, { content: 'هر روز ۷ صبح تا ۱۱ شب.', asDraft: true, expectedUpdatedAt: hours2.updatedAt });
    const marked = await add('منوی صبحانه', 'فقط آخر هفته‌ها.', 'Confirmed', 'Fact');
    await call('PATCH', `/workspaces/${wid}/objects/${marked.id}`, { status: 'Needs Review', expectedUpdatedAt: marked.updatedAt });
    await page.reload({ waitUntil: 'networkidle' }); await page.getByText(/^خانه: /).waitFor();
    const openOrder = async () => { const t = page.locator('button[aria-controls=waiting-body-proposals]'); if ((await t.getAttribute('aria-expanded')) !== 'true') await t.click(); await page.locator('#waiting-body-proposals').waitFor(); await page.locator('#waiting-body-proposals').scrollIntoViewIfNeeded(); };
    // every group opens on its own and stays open beside the others (§۱۰۹)
    const openGroup = async (g) => { const t = page.locator(`button[aria-controls=waiting-body-${g}]`); if ((await t.getAttribute('aria-expanded')) !== 'true') await t.click(); };
    await tryStep('stages', async () => { await openOrder(); await wait(500); await page.locator('#waiting-body-proposals').screenshot({ path: `${OUT}/concurrent-1-stages-${suffix}.png` }); });
    await tryStep('stage1', async () => {
      // settle step 1 through its own form's status (the one-object path is unchanged)
      await call('PATCH', `/workspaces/${wid}/objects/${audience.id}`, { status: 'Confirmed' });
      await page.reload({ waitUntil: 'networkidle' }); await page.getByText(/^خانه: /).waitFor(); await openOrder(); await wait(500);
      await page.locator('#waiting-body-proposals').screenshot({ path: `${OUT}/concurrent-2-after-step1-${suffix}.png` });
    });
    await tryStep('dialog', async () => {
      await page.locator('#waiting-body-proposals').getByRole('button', { name: /^تأیید…/ }).first().click();
      const dlg = page.getByRole('dialog').filter({ hasText: 'تصمیم همزمان' });
      await dlg.waitFor(); await shot('3-dialog', false);
      await dlg.getByTestId('together-member').filter({ hasText: 'ماهی ۹۰۰' }).getByRole('button', { name: 'ویرایش' }).click();
      await dlg.getByLabel('متن').fill('ماهی ۹۵۰ هزار تومان برای ۲۰ فنجان، با لیوان همراه.');
      await shot('4-edit', false);
      // a member not yet on screen is brought into view by the press instead of confirming (§81): press until it settles
      const unseenFirst = await page.evaluate(() => document.querySelectorAll('[data-member]').length);
      for (let i = 0; i <= unseenFirst && (await dlg.count()); i++) { await dlg.getByRole('button', { name: 'تأیید با هم' }).click(); await wait(900); if (i === 0) await shot('4b-press-scrolls', false); }
      await dlg.waitFor({ state: 'detached', timeout: 8000 });
      await wait(6000); await page.locator('#waiting-body-proposals').screenshot({ path: `${OUT}/concurrent-5-after-${suffix}.png` });
    });
    await tryStep('inbox', async () => {
      await openOrder(); await wait(900); const card = page.locator('#waiting-body-proposals li').filter({ hasText: 'تابلوی پیشخوان' }).first(); await card.scrollIntoViewIfNeeded(); await card.screenshot({ path: `${OUT}/concurrent-6-inbox-${suffix}.png` });
    });
    await tryStep('review', async () => { await openGroup('reviews'); const r = page.locator('#waiting-body-reviews li').filter({ hasText: 'متن منو' }).first(); await r.scrollIntoViewIfNeeded(); await r.getByTestId('review-change').first().waitFor({ timeout: 4000 }); if (!/حالا/.test(await r.getByTestId('review-change').first().innerText())) missed.push(`[${suffix}] review diff not labelled «حالا»`); await r.screenshot({ path: `${OUT}/concurrent-8-review-change-${suffix}.png` }); });
    // the flyer rests on the menu text, which has not been answered yet: it is named there and asked about only if the menu changes (§۱۰۹)
    await tryStep('review-path', async () => { const r = page.locator('#waiting-body-reviews li').filter({ hasText: 'متن منو' }).first(); if (!/«برگهٔ بیرون‌بر»/.test(await r.getByTestId('review-behind').innerText())) missed.push(`[${suffix}] what waits behind is not named`); if (await page.locator('#waiting-body-reviews .headline', { hasText: 'برگهٔ بیرون‌بر' }).count()) missed.push(`[${suffix}] asked twice about one change`); });
    await tryStep('waiting', async () => { await openGroup('drafts'); const w = page.locator('#waiting-body-drafts'); await w.scrollIntoViewIfNeeded(); await wait(500); await shot('9-drafts-and-reviews', true); });
    await tryStep('modal-review', async () => {
      await page.locator('#waiting-body-reviews li').filter({ hasText: 'متن منو' }).first().getByRole('button', { name: 'ویرایش' }).click();
      const dlg = page.getByRole('dialog').first(); await dlg.waitFor(); await wait(600); await dlg.getByTestId('review-change').first().scrollIntoViewIfNeeded(); await wait(300); await shot('10-form-review', false); await page.keyboard.press('Escape'); await wait(500);
      const m = page.locator('#waiting-body-reviews li').filter({ hasText: 'منوی صبحانه' }).first();
      if (await m.count()) { await m.getByRole('button', { name: 'ویرایش' }).click(); await page.getByRole('dialog').first().waitFor(); await wait(600); const t = await page.getByRole('dialog').first().innerText(); if (/به\s+وابسته/.test(t)) missed.push(`[${suffix}] broken sentence still there`); await shot('11-form-marked', false); await page.keyboard.press('Escape'); await wait(500); }
    });
    await tryStep('single', async () => {
      await page.locator('#waiting-body-proposals li').filter({ hasText: 'تابلوی پیشخوان' }).first().getByRole('button', { name: 'تأیید…' }).click();
      await page.getByRole('dialog').filter({ hasText: 'تصمیم همزمان' }).waitFor(); await shot('7-from-inbox', false);
    });
    const st = await call('GET', `/workspaces/${wid}/state`);
    const by = Object.fromEntries(st.objects.map((o) => [o.title, o]));
    if (by['قیمت اشتراک']?.status !== 'Confirmed' || !by['قیمت اشتراک']?.content.includes('۹۵۰')) missed.push(`[${suffix}] price not edited+confirmed`);
    for (const t of ['بستهٔ اشتراک', 'ساعت تحویل', 'لیوان همراه']) if (by[t]?.status !== 'Confirmed') missed.push(`[${suffix}] ${t} not confirmed`);
    if (errors.length) missed.push(`[${suffix}] page errors: ${errors.join(' | ')}`);
    await page.context().close();
  }
} finally {
  await browser?.close();
  for (const c of children) { try { process.kill(-c.pid); } catch {} }
}
if (missed.length) { console.log('MISSED:\n' + missed.join('\n')); process.exitCode = 1; } else console.log('ok');
