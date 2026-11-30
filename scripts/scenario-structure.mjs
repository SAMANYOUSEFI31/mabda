#!/usr/bin/env node
/**
 * «ساختار متن» (decisions.md §۶۱) on a REAL server + temp SQLite, at 1280 (mouse + keys) and 390 (touch), light and dark:
 *   • the truth box: heading / bullet / number / bold write clean Markdown; Enter continues a list, Enter on an empty item ends it;
 *   • a press never takes the focus from the box (the phone keyboard stays up); Ctrl+Z takes a press back like typing;
 *   • a marker she types herself on a line the list began stays one marker;
 *   • a word being composed (IME, via CDP) is never touched; `@` still opens its list, and Escape closes only the list;
 *   • «پیش‌نمایش» shows the text as it reads, in the box's place; «نوشتن» comes back with the caret in the box;
 *   • a note gets bullet + number only (it is read line by line, never formatted); the quick boxes have no bar.
 *   CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/scenario-structure.mjs     Screenshots → docs/screens/structure-*.png
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'mabda-structure-'));
const PORT = Number(process.env.ST_PORT || 3161);
const BASE = `http://127.0.0.1:${PORT}`;
const child = spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, PORT: String(PORT), MABDA_DB_PATH: join(dir, 'm.sqlite'), NODE_ENV: 'development', DISABLE_HMR: 'true' }, stdio: 'ignore', detached: true });
const step = (m) => console.log('•', m);

let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* retry */ } await wait(250); }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  const only = process.env.ST_ONLY;
  for (const [width, scheme] of [[1280, 'light'], [390, 'light'], [390, 'dark'], [1280, 'dark']]) {
    const mobile = width < 768;
    const tag = `${width}${scheme === 'dark' ? '-dark' : ''}`;
    if (only && only !== tag) continue;
    const ctx = await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, locale: 'fa-IR', colorScheme: scheme, ...(mobile ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { deviceScaleFactor: 1 }) });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => { if (!/WebSocket/.test(e.message)) errors.push(e.message); });
    const shot = async (n) => { await wait(450); return page.screenshot({ path: `docs/screens/structure-${n}-${tag}.png` }); };
    const press = async (loc) => (mobile ? loc.tap() : loc.click());
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByText(/^خانه: /).waitFor();

    step(`[${tag}] the truth box has the bar; the quick box does not`);
    if (!mobile) await page.keyboard.press('Control+KeyJ'); else await page.getByTestId('quick-capture-fab').click();
    let dlg = page.getByRole('dialog', { name: 'افزودن' });
    await dlg.getByRole('radio', { name: 'فکر', exact: true }).waitFor();
    assert.equal(await dlg.getByRole('group', { name: 'ساختار متن' }).count(), 0, 'the quick thought box stays plain');
    await dlg.getByRole('radio', { name: 'حقیقت', exact: true }).click();
    const box = page.locator('#context-content');
    await box.waitFor();
    dlg = page.getByRole('dialog').filter({ has: box });
    const bar = dlg.getByRole('group', { name: 'ساختار متن' });
    const btn = (name) => bar.getByRole('button', { name, exact: true });
    const focused = () => page.evaluate(() => document.activeElement?.id === 'context-content');
    const val = () => box.inputValue();

    await press(box);
    await page.keyboard.type('خرید هفته');
    await press(btn('تیتر'));
    assert.equal(await val(), '### خرید هفته');
    assert.ok(await focused(), 'a press keeps the focus (and the phone keyboard) in the box');
    assert.equal(await btn('تیتر').getAttribute('aria-pressed'), 'true');

    step(`[${tag}] bullet, Enter continues the list, Enter on an empty item ends it`);
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await press(btn('فهرست'));
    await page.keyboard.type('شیر');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#context-content').value.endsWith('- '));
    await page.keyboard.type('- '); // her own marker on a line the list began: still one marker
    await page.waitForFunction(() => document.querySelector('#context-content').value.endsWith('شیر\n- '));
    await page.keyboard.type('نان');
    assert.equal(await val(), '### خرید هفته\n- شیر\n- نان');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#context-content').value.endsWith('\n- '));
    await page.keyboard.press('Enter');
    // the end of the list comes one frame after the keyboard's own line break: wait for it, not for the break
    await page.waitForFunction(() => document.querySelector('#context-content').value.endsWith('نان\n\n')).catch(() => {});
    assert.equal(await val(), '### خرید هفته\n- شیر\n- نان\n\n', 'an empty item and Enter: the list ends, no stray marker, the empty line that ends it');

    step(`[${tag}] a word composed by an IME is left alone; Enter after it continues`);
    await press(btn('فهرست شماره‌دار'));
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: 'تخم', selectionStart: 3, selectionEnd: 3 });
    await cdp.send('Input.imeSetComposition', { text: 'تخم‌مرغ', selectionStart: 7, selectionEnd: 7 });
    await cdp.send('Input.insertText', { text: 'تخم‌مرغ' });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#context-content').value.endsWith('\n2. '));
    await page.keyboard.type('پنیر');
    assert.equal(await val(), '### خرید هفته\n- شیر\n- نان\n\n1. تخم‌مرغ\n2. پنیر');

    step(`[${tag}] bold on a word, then Ctrl+Z takes it back like typing`);
    const before = await val();
    await press(btn('پررنگ (⌘B)'));
    assert.equal(await val(), '### خرید هفته\n- شیر\n- نان\n\n1. تخم‌مرغ\n2. **پنیر**');
    await page.keyboard.press('Control+KeyZ');
    await page.waitForFunction((b) => document.querySelector('#context-content').value === b, before);
    if (!mobile) {
      await page.keyboard.press('Control+KeyB');
      assert.match(await val(), /\*\*پنیر\*\*$/, 'Ctrl+B is bold');
    } else await press(btn('پررنگ (⌘B)'));
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#context-content').value.endsWith('\n3. '));
    await page.keyboard.press('Enter');
    // a person types the next word after the frame that ends the list; a script must wait for it the same way
    await page.waitForFunction(() => document.querySelector('#context-content').value.endsWith('**\n\n'));
    await page.keyboard.type('English line, then فارسی');
    await shot('1-write');

    step(`[${tag}] @ still opens its list`);
    await page.keyboard.press('Enter');
    await page.keyboard.type('@');
    await dlg.getByRole('listbox').waitFor();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Backspace');

    step(`[${tag}] GitHub's set: a URL pasted over a word links it, quote continues and ends, table from «⋯», a sub-item, a spreadsheet paste`);
    const paste = (data) => box.evaluate((el, d) => { const dt = new DataTransfer(); for (const [k, v] of Object.entries(d)) dt.setData(k, v); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, data);
    const end = () => box.evaluate((el) => { el.focus(); el.setSelectionRange(el.value.length, el.value.length); });
    await page.keyboard.type('سند');
    await box.evaluate((el) => el.setSelectionRange(el.value.length - 3, el.value.length));
    await paste({ 'text/plain': 'https://mabda.ir' });
    assert.match(await val(), /\n\[سند\]\(https:\/\/mabda\.ir\)$/, 'a URL over selected words is a link');
    await end(); await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
    await page.keyboard.type('زود بیا');
    await press(btn('نقل‌قول'));
    assert.match(await val(), /\n> زود بیا$/);
    await end(); await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#context-content').value.endsWith('زود بیا\n> '));
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#context-content').value.endsWith('زود بیا\n\n'));
    await press(bar.getByRole('button', { name: 'ساختار بیشتر' }));
    await page.getByRole('menuitem', { name: 'جدول' }).click();
    assert.equal(await box.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd)), 'ستون ۱', 'the first header is selected to type over');
    await page.keyboard.type('کالا');
    await end(); await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
    await press(btn('فهرست'));
    await page.keyboard.type('الف');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#context-content').value.endsWith('الف\n- '));
    await page.keyboard.type('ب');
    if (!mobile) await page.keyboard.press('Tab');
    else { await press(bar.getByRole('button', { name: 'ساختار بیشتر' })); await page.getByRole('menuitem', { name: /^زیرمورد/ }).click(); }
    await page.waitForFunction(() => document.querySelector('#context-content').value.endsWith('- الف\n  - ب'));
    assert.ok(await focused(), 'Tab moved the item, not the focus');
    await end(); await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#context-content').value.endsWith('  - '));
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#context-content').value.endsWith('- ب\n\n'));
    await paste({ 'text/plain': 'نام\tقیمت\nچای\t۲۰', 'text/html': '<table><tr><td>نام</td><td>قیمت</td></tr><tr><td>چای</td><td>۲۰</td></tr></table>' });
    assert.match(await val(), /\| نام \| قیمت \|\n\| --- \| --- \|\n\| چای \| ۲۰ \|$/, 'a spreadsheet table arrives as a table');
    await shot('4-github');

    step(`[${tag}] «پیش‌نمایش»: the text as it reads; «نوشتن» returns with the caret in the box`);
    const field = page.locator('.mb-field', { has: box });
    await press(field.getByRole('button', { name: 'پیش‌نمایش' }));
    const region = dlg.getByRole('region', { name: 'پیش‌نمایش متن' });
    await region.waitFor();
    assert.equal(await box.isVisible(), false, 'the box steps aside');
    assert.equal(await region.locator('h4').innerText(), 'خرید هفته');
    assert.equal(await region.locator('ul').first().locator(':scope > li').count(), 2);
    assert.equal(await region.locator('blockquote').innerText(), 'زود بیا');
    assert.match(await region.locator('a[href="https://mabda.ir"]').innerText(), /^سند/);
    assert.equal(await region.locator('table').count(), 2);
    assert.equal(await region.locator('li ul li').innerText(), 'ب', 'a sub-item');
    assert.equal(await region.locator('ol li').count(), 2);
    assert.equal(await region.locator('strong').innerText(), 'پنیر');
    assert.equal(await region.getByText('English line, then فارسی').getAttribute('dir'), 'auto', 'each paragraph keeps its own direction');
    assert.ok(await btn('فهرست').isDisabled());
    await shot('2-preview');
    await press(field.getByRole('button', { name: 'نوشتن' }));
    await box.waitFor();
    await page.waitForFunction(() => document.activeElement?.id === 'context-content');

    step(`[${tag}] saved as the same clean Markdown`);
    const text = await val();
    await dlg.getByRole('button', { name: 'افزودن حقیقت' }).click();
    await page.getByText(/ذخیره شد|اضافه شد/).first().waitFor();
    const st = await (await fetch(`${BASE}/api/workspaces/ws_studio/state`)).json();
    assert.ok(st.objects.some((o) => o.content === text.trim() || o.content === text), 'stored exactly as written');
    await page.keyboard.press('Escape').catch(() => {});

    step(`[${tag}] a note: bullet and number only, Enter continues the list`);
    await page.evaluate(() => { const bs = [...document.querySelectorAll('nav button')].filter((b) => b.textContent.includes('حقیقت')); (bs.find((b) => b.offsetParent) ?? bs[0])?.click(); });
    await page.waitForFunction(() => (document.querySelector('main h1')?.textContent ?? '').startsWith('حقیقت:'));
    // a section's notes: its own button when it has some, else «⋯ → … یادداشت …» of the first section (the label may get shorter)
    await page.waitForLoadState('networkidle');
    const notesBtn = page.getByRole('main').getByRole('button', { name: /^یادداشت‌ها/ }).first();
    if (await notesBtn.isVisible().catch(() => false)) await notesBtn.click();
    else { await page.getByRole('main').getByRole('button', { name: /^کارهای بخش / }).first().click(); await page.getByRole('menuitem', { name: /یادداشت/ }).first().click(); }
    const note = page.getByLabel('یادداشت تازه').first();
    await note.waitFor();
    const nbar = page.locator('.mb-field', { has: note }).getByRole('group', { name: 'ساختار متن' });
    assert.deepEqual(await nbar.getByRole('button').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label'))), ['فهرست', 'فهرست شماره‌دار']);
    await press(note);
    await press(nbar.getByRole('button', { name: 'فهرست', exact: true }));
    await page.keyboard.type('آیا کلاس صبح بگذاریم؟');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('[aria-label="یادداشت تازه"], textarea')?.closest('.mb-field') && [...document.querySelectorAll('textarea')].some((t) => t.value.endsWith('؟\n- ')));
    await page.keyboard.type('اعضا بیشتر شب می‌آیند');
    assert.equal(await note.inputValue(), '- آیا کلاس صبح بگذاریم؟\n- اعضا بیشتر شب می‌آیند');
    await note.scrollIntoViewIfNeeded();
    await shot('3-note');

    if (errors.length) throw new Error(errors.join('\n'));
    await ctx.close();
  }
  console.log('scenario-structure: OK');
} finally {
  await browser?.close();
  try { process.kill(-child.pid); } catch { /* gone */ }
}
