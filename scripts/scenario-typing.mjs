#!/usr/bin/env node
/**
 * «نوشتن در همهٔ دستگاه‌ها» on a REAL server + temp SQLite, at 1280 (mouse) and 390 (touch), light and dark:
 *   • several plain lines are ONE thought until she chooses «هر خط» / «هر بند» (the return key never changes meaning);
 *   • «هر بند»: a blank line is the boundary, so a phone keyboard can write a thought of several lines with no extra button;
 *   • «فرض: …» says the kind by typing, the control shows it, the word is not saved; an old «[فرض] …» is not overwritten;
 *   • «تصمیم: …» typed as a thought offers the truth box, which reads the same word as the kind.
 *   CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/scenario-typing.mjs     Screenshots → docs/screens/typing-*.png
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'mabda-typing-'));
const PORT = Number(process.env.TY_PORT || 3157);
const BASE = `http://127.0.0.1:${PORT}`;
const child = spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, PORT: String(PORT), MABDA_DB_PATH: join(dir, 'm.sqlite'), NODE_ENV: 'development', DISABLE_HMR: 'true' }, stdio: 'ignore', detached: true });
const state = async () => (await fetch(`${BASE}/api/workspaces/ws_studio/state`)).json();
const step = (m) => console.log('•', m);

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
    const shot = async (n) => { await wait(450); /* the dialog's enter motion */ return page.screenshot({ path: `docs/screens/typing-${n}-${tag}.png` }); };
    const u = `${tag}-${Math.random().toString(36).slice(2, 6)}`;
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByText(/^خانه: /).waitFor();
    const open = async () => {
      if (!mobile) await page.keyboard.press('Control+KeyJ');
      else await page.getByTestId('quick-capture-fab').click();
      const dlg = page.getByRole('dialog', { name: 'افزودن' });
      const thought = dlg.getByRole('radio', { name: 'فکر', exact: true });
      await thought.waitFor();
      if ((await thought.getAttribute('aria-checked')) !== 'true') await thought.click();
      await dlg.getByLabel('چه چیزی به ذهنت رسید؟').waitFor();
      return page.getByRole('dialog', { name: 'افزودن' });
    };
    const checked = async (dlg, name) => (await dlg.getByRole('radio', { name, exact: true }).getAttribute('aria-checked')) === 'true';
    const box = (dlg) => dlg.getByLabel('چه چیزی به ذهنت رسید؟');

    step(`[${tag}] چند خط ساده: یک فکر است تا خودش بگوید؛ پیش‌نمایش با «هر خط»`);
    let dlg = await open();
    await box(dlg).fill(`امروز فکر کردم ${u}\nکه شاید قیمت بالاست\nو باید بپرسیم`);
    assert.ok(await checked(dlg, 'یک فکر'), 'plain lines: one thought by default');
    assert.equal(await dlg.getByTestId('quick-capture-preview').count(), 0, 'no preview for one thought');
    await dlg.getByRole('radio', { name: 'هر خط یک فکر', exact: true }).click();
    await dlg.getByTestId('quick-capture-preview').waitFor();
    assert.equal(await dlg.getByTestId('quick-capture-preview').locator('li').count(), 3);
    await shot('1-per-line');

    step(`[${tag}] فهرست صریح (بولت) از پیش «هر خط» است`);
    await box(dlg).fill(`- الف ${u}\n- ب ${u}`);
    assert.ok(await checked(dlg, 'هر خط یک فکر'), 'a bulleted list: per line by default');

    step(`[${tag}] «هر بند»: خط خالی مرز است؛ «فرض:» و «سؤال:» نوع هر بند را می‌گویند`);
    await box(dlg).fill(`فرض: مشتری‌ها جوانند ${u}\nولی کم‌درآمدند\n\nسؤال: قیمت چقدر باشد ${u}`);
    await dlg.getByRole('radio', { name: 'هر بند یک فکر', exact: true }).click();
    const rows = dlg.getByTestId('quick-capture-preview').locator('li');
    assert.equal(await rows.count(), 2);
    assert.match(await rows.nth(0).innerText(), /^فرض/);
    await shot('2-paragraphs');
    let before = (await state()).thoughts.length;
    await dlg.getByRole('button', { name: /^افزودن ۲ فکر$/ }).click();
    await page.getByRole('dialog', { name: 'افزودن' }).waitFor({ state: 'detached' });
    let th = (await state()).thoughts;
    assert.equal(th.length - before, 2, 'two paragraphs → two thoughts');
    const asm = th.find((t) => t.text.includes(`مشتری‌ها جوانند ${u}`));
    assert.equal(asm?.kind, 'assumption');
    assert.equal(asm.text, `مشتری‌ها جوانند ${u}\nولی کم‌درآمدند`, 'the label is not kept; the second line is');
    assert.equal(th.find((t) => t.text.includes(`قیمت چقدر باشد ${u}`))?.kind, 'question');

    step(`[${tag}] یک فکر: «فرض: …» نوع را می‌گوید و دیده می‌شود؛ «[فرض] …» قدیمی دیگر «ایده» نمی‌شود`);
    dlg = await open();
    await box(dlg).fill(`فرض: تک‌فکر ${u}`);
    await dlg.getByTestId('typed-kind-note').waitFor();
    assert.ok(await checked(dlg, 'فرض'), 'the control shows the typed kind');
    await shot('3-typed-kind');
    await dlg.getByRole('button', { name: /^افزودن فکر$/ }).click();
    await page.getByRole('dialog', { name: 'افزودن' }).waitFor({ state: 'detached' });
    th = (await state()).thoughts;
    assert.deepEqual([th.find((t) => t.text === `تک‌فکر ${u}`)?.kind], ['assumption']);
    dlg = await open();
    await box(dlg).fill(`[فرض] قلابی ${u}`);
    await dlg.getByRole('button', { name: /^افزودن فکر$/ }).click();
    await page.getByRole('dialog', { name: 'افزودن' }).waitFor({ state: 'detached' });
    assert.equal((await state()).thoughts.find((t) => t.text === `قلابی ${u}`)?.kind, 'assumption', 'an explicit bracket marker is no longer overwritten by the guess');

    step(`[${tag}] «تصمیم: …» در جعبهٔ فکر ← به‌عنوان حقیقت؛ همان واژه نوع حقیقت را می‌دهد`);
    dlg = await open();
    await box(dlg).fill(`تصمیم: کانال اصلی اینستاگرام است ${u}`);
    await dlg.getByTestId('typed-truth-note').waitFor();
    await shot('4-truth-in-thought');
    await dlg.getByRole('button', { name: 'به‌عنوان تصمیم بنویس' }).click();
    const truth = page.getByRole('dialog').filter({ has: page.locator('#context-content') });
    await truth.locator('#context-content').waitFor();
    assert.equal(await truth.locator('#context-content').inputValue(), `تصمیم: کانال اصلی اینستاگرام است ${u}`, 'the words travel');
    await truth.getByTestId('typed-kind-note').waitFor();
    assert.ok(await checked(truth, 'تصمیم'), 'the truth box reads the same word');
    await shot('5-truth-typed');
    step(`[${tag}] پاسخ ساختاردار چسبانده‌شده ← پیشنهاد «پاسخ ابزار»؛ متن همراه می‌رود`);
    // a fresh page: the truth box above holds unsent words (its own «دور بریز؟» is not what this step checks)
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByText(/^خانه: /).waitFor();
    dlg = await open();
    const answer = `## قیمت‌گذاری ${u}\nاشتراک سه‌ماهه بهتر است.\n\n## کانال فروش\n- اینستاگرام\n- حضوری`;
    await box(dlg).fill(answer);
    await dlg.getByTestId('smart-paste-note').waitFor();
    await shot('6-smart-paste');
    await dlg.getByRole('button', { name: 'بخش‌بندی در «پاسخ ابزار»' }).click();
    await page.getByLabel('پاسخ ابزار', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('پاسخ ابزار', { exact: true }).inputValue(), answer, 'the pasted answer travels');
    await dlg.page().keyboard.press('Escape');
    errors.length && console.log('page errors:', errors);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
  console.log('OK — scenario-typing');
} finally {
  await browser?.close();
  try { process.kill(-child.pid); } catch { /* gone */ }
  rmSync(dir, { recursive: true, force: true });
}
