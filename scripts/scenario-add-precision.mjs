#!/usr/bin/env node
/**
 * «افزودن» says only what it read (the precision rule, 2026-11-30) — on a REAL server + temp SQLite, 1280 and 390, light and dark:
 *   • words never set the kind (2026-12-01): «تخفیف … مجاز نیست» stays «واقعیت» and ASKS («"مجاز نیست"؛ خط قرمز است؟»), one
 *     tap sets it; «دفتر حضوری نداریم» says nothing; «هرگز … نمی‌دهیم» is asked the same way;
 *   • «ثبت پشت‌سرهم» in «حقیقت»: saved, the box is empty again and the footer counts; several thoughts have a row each with a
 *     place chip under one «کجا بروند؟»; «فایل» takes several files at once;
 *   • «چند حقیقت» + Ctrl/⌘+Enter adds proposals (the shortcut follows the mode, like the button);
 *   • «چند حقیقت» opens in the same box with the text still there, and «یک حقیقت» comes back to it;
 *   • the place is the field «کجا برود؟» in «فکر» and «حقیقت» alike; a saved truth written again is said once;
 *   • headings: «تیتر» and «زیرتیتر» are two visible steps in the preview, both under the dialog's own size;
 *   • a thought that opens with a question is «سؤال», with the reason; a plain one says nothing about its kind.
 *   CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/scenario-add-precision.mjs     Screenshots → docs/screens/add-precision-*.png
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'mabda-addp-'));
const PORT = Number(process.env.AP_PORT || 3163);
const BASE = `http://127.0.0.1:${PORT}`;
const child = spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, PORT: String(PORT), MABDA_DB_PATH: join(dir, 'm.sqlite'), NODE_ENV: 'development', DISABLE_HMR: 'true' }, stdio: 'ignore', detached: true });
const step = (m) => console.log('•', m);

let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* retry */ } await wait(250); }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  const only = process.env.AP_ONLY;
  for (const [width, scheme] of [[1280, 'light'], [390, 'light'], [390, 'dark'], [1280, 'dark']]) {
    const mobile = width < 768;
    const tag = `${width}${scheme === 'dark' ? '-dark' : ''}`;
    if (only && only !== tag) continue;
    const ctx = await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, locale: 'fa-IR', colorScheme: scheme, ...(mobile ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { deviceScaleFactor: 1 }) });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => { if (!/WebSocket/.test(e.message)) errors.push(e.message); });
    const shot = async (n, loc) => { await wait(450); return (loc ?? page).screenshot({ path: `docs/screens/add-precision-${n}-${tag}.png` }); };
    const press = async (loc) => (mobile ? loc.tap() : loc.click());
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByText(/^خانه: /).waitFor();

    const openAdd = async () => {
      if (!mobile) await page.keyboard.press('Control+KeyJ'); else await page.getByTestId('quick-capture-fab').click();
      const d = page.getByRole('dialog', { name: 'افزودن' });
      await d.getByRole('radio', { name: 'فکر', exact: true }).waitFor();
      return d;
    };
    let dlg = await openAdd();
    step(`[${tag}] thought: a question it opens with is «سؤال», with the reason; a plain thought says nothing`);
    const tbox = dlg.locator('textarea').first();
    await tbox.fill('چرا فروش این ماه کم شد؟\nشاید به‌خاطر تعطیلات است.');
    assert.equal(await dlg.getByRole('radio', { name: 'سؤال', exact: true }).getAttribute('aria-checked'), 'true');
    assert.match(await dlg.getByTestId('typed-kind-note').innerText(), /«؟»/);
    assert.equal(await dlg.getByTestId('smart-paste-note').count(), 0, 'two paragraphs are not «an answer of a tool»');
    await shot('1-thought-question');
    await tbox.fill('کانال تلگرام بزنیم برای جذب مشتری');
    assert.equal(await dlg.getByTestId('typed-kind-note').count(), 0);
    assert.equal(await dlg.getByText(/اگر جای دیگری انتخاب نکنی/).count(), 0, 'the field already says where it goes');
    await tbox.fill('');

    step(`[${tag}] truth: words never set the kind, they ask with the words; a bare negative says nothing`);
    await dlg.getByRole('radio', { name: 'مبنا', exact: true }).click();
    const box = page.locator('#context-content');
    await box.waitFor();
    dlg = page.getByRole('dialog').filter({ has: box });
    const kind = (n) => dlg.getByRole('radio', { name: n, exact: true });
    await box.fill('تخفیف بالای ۲۰ درصد مجاز نیست.');
    await dlg.getByTestId('kind-ask').waitFor();
    assert.equal(await kind('واقعیت').getAttribute('aria-checked'), 'true', 'asked, not set');
    assert.match(await dlg.getByTestId('kind-ask').innerText(), /«مجاز نیست»؛ خط قرمز است؟/);
    assert.equal(await dlg.getByText('مطمئن نیستی؟', { exact: false }).count(), 0, 'with the switch on top, «فکر» is one tap away');
    assert.equal(await dlg.getByRole('button', { name: /کجا برود؟/ }).count(), 1, 'the same place field as «فکر»');
    await shot('2-truth-sure');
    await box.fill('فعلاً دفتر حضوری نداریم.');
    await wait(200);
    assert.equal(await kind('واقعیت').getAttribute('aria-checked'), 'true');
    assert.equal(await dlg.getByTestId('typed-kind-note').count(), 0);
    assert.equal(await dlg.getByTestId('kind-ask').count(), 0);

    step(`[${tag}] a habit said as a rule is asked, not set`);
    await box.fill('هرگز تخفیف بیش از ۲۰٪ نمی‌دهیم.');
    await dlg.getByTestId('kind-ask').waitFor();
    assert.equal(await kind('واقعیت').getAttribute('aria-checked'), 'true', 'asked, not set');
    await shot('3-truth-ask');
    await press(dlg.getByTestId('kind-ask').getByRole('button', { name: 'خط قرمز' }));
    assert.equal(await kind('خط قرمز').getAttribute('aria-checked'), 'true');
    assert.equal(await dlg.getByTestId('kind-ask').count(), 0);

    step(`[${tag}] «ثبت پشت‌سرهم» in «حقیقت»: saved, an empty box again, the footer counts`);
    const cont = dlg.getByRole('checkbox', { name: 'ثبت پشت‌سرهم' });
    await press(cont);
    await box.fill('ساعت کاری دفتر از ۹ تا ۵ است.');
    await press(page.getByRole('button', { name: 'افزودن به مبنا' }));
    await page.getByText('۱ مورد ثبت شد.').waitFor();
    assert.equal(await box.inputValue(), '', 'a fresh box for the next one');
    assert.equal(await page.getByRole('dialog').filter({ has: box }).count(), 1, 'still open');
    await shot('3b-truth-continuous');
    await press(page.getByRole('checkbox', { name: 'ثبت پشت‌سرهم' }));
    dlg = page.getByRole('dialog').filter({ has: box });

    step(`[${tag}] «چند حقیقت» in the same box, the text kept, and back`);
    await box.fill('لحن ما گرم و محترمانه است\nخط قرمز: تخفیف بیش از ۲۰٪ مجاز نیست');
    await press(dlg.getByRole('button', { name: 'چند حقیقت' }));
    const many = dlg.getByTestId('truth-many');
    await many.waitFor();
    assert.equal(await many.locator('textarea').inputValue(), 'لحن ما گرم و محترمانه است\nخط قرمز: تخفیف بیش از ۲۰٪ مجاز نیست');
    assert.equal(await many.getByTestId('knowledge-batch-preview').locator('li').count(), 2);
    assert.equal(await dlg.getByRole('radio', { name: 'مبنا', exact: true }).getAttribute('aria-checked'), 'true', 'still inside «افزودن»');
    await page.getByRole('button', { name: 'افزودن ۲ پیشنهاد' }).waitFor();
    await shot('4-truth-many');
    await press(dlg.getByRole('button', { name: 'یک حقیقت' }));
    assert.equal(await box.inputValue(), 'لحن ما گرم و محترمانه است\nخط قرمز: تخفیف بیش از ۲۰٪ مجاز نیست');

    step(`[${tag}] headings: «تیتر» and «زیرتیتر» are two steps; «زیرتیتر» from «⋯» lands in the box`);
    await box.fill('');
    await press(box);
    await page.keyboard.type('برنامهٔ فروش');
    await press(dlg.getByRole('group', { name: 'ساختار متن' }).getByRole('button', { name: 'تیتر', exact: true }));
    await page.keyboard.press('End'); await page.keyboard.press('Enter');
    await page.keyboard.type('متن زیر تیتر');
    await page.keyboard.press('Enter');
    await page.keyboard.type('فصل پاییز');
    await press(dlg.getByRole('button', { name: 'ساختار بیشتر' }));
    await press(page.getByRole('menuitem', { name: 'زیرتیتر' }));
    assert.equal(await box.inputValue(), '### برنامهٔ فروش\nمتن زیر تیتر\n#### فصل پاییز');
    assert.ok(await page.evaluate(() => document.activeElement?.id === 'context-content'), 'the caret is in the box after «⋯»');
    await press(dlg.getByRole('button', { name: 'پیش‌نمایش' }));
    const region = dlg.getByRole('region', { name: 'پیش‌نمایش متن' });
    await region.waitFor();
    const sizes = await region.evaluate((r) => ['h5 > span', 'h6 > span', 'p'].map((t) => { const e = r.querySelector(t); return e ? [parseFloat(getComputedStyle(e).fontSize), Number(getComputedStyle(e).fontWeight)] : null; }));
    // at the text's own size, set apart by weight then colour (Apple Notes): never under the text it heads (found after #153)
    assert.ok(sizes[0][0] >= sizes[2][0] && sizes[1][0] >= sizes[2][0], `headings ${sizes[0]} / ${sizes[1]} never under their text ${sizes[2]}`);
    assert.ok(sizes[0][1] > sizes[2][1] && sizes[1][1] > sizes[2][1], 'headings heavier than their text');
    const colours = await region.evaluate((r) => ['h5', 'h6'].map((t) => getComputedStyle(r.querySelector(t)).color));
    assert.notEqual(colours[0], colours[1], 'heading and subheading apart by colour');
    await shot('5-headings');
    await press(dlg.getByRole('button', { name: 'نوشتن' }));

    step(`[${tag}] a truth saved, then written again: said once`);
    await box.fill('جلسهٔ هفتگی دوشنبه‌ها ساعت ۱۰ است.');
    await press(page.getByRole('button', { name: 'افزودن به مبنا' }));
    await page.getByRole('dialog').filter({ has: box }).waitFor({ state: 'detached' });
    dlg = await openAdd();
    await dlg.getByRole('radio', { name: 'مبنا', exact: true }).click();
    await box.waitFor();
    dlg = page.getByRole('dialog').filter({ has: box });
    await box.fill('جلسه هفتگی دوشنبه ها ساعت ۱۰ است');
    await dlg.getByTestId('truth-dup').waitFor();
    await shot('6-truth-dup');

    step(`[${tag}] «چند حقیقت» + Ctrl/⌘+Enter adds the proposals, never the whole text as one truth`);
    await box.fill('کلاس زبان سه‌شنبه‌هاست\nقرارداد اجاره تا خرداد است');
    await press(dlg.getByRole('button', { name: 'چند حقیقت' }));
    const many2 = dlg.getByTestId('truth-many');
    await many2.waitFor();
    await many2.locator('textarea').focus();
    await page.keyboard.press('Control+Enter');
    await page.getByText('۲ پیشنهاد در «فکر» منتظر تأیید توست.').first().waitFor();
    await page.getByRole('dialog').filter({ has: box }).waitFor({ state: 'detached' });

    step(`[${tag}] several thoughts: a row each, its place a chip under one «کجا بروند؟»`);
    dlg = await openAdd();
    const tb = dlg.locator('textarea').first();
    await tb.fill('کانال تلگرام بزنیم\nقیمت بستهٔ پایه را بالا ببریم؟\nفرض: مشتری‌ها هفته‌ای یک بار خرید می‌کنند');
    await press(dlg.getByRole('radio', { name: 'هر خط یک فکر' }));
    const rows = dlg.getByTestId('thought-batch-preview').locator('li');
    await rows.first().waitFor();
    assert.equal(await rows.count(), 3);
    assert.equal(await dlg.getByRole('button', { name: /^کجا بروند؟/ }).count(), 1, 'one shared place');
    assert.equal(await rows.nth(1).getByRole('radio', { name: 'سؤال', exact: true }).getAttribute('aria-checked'), 'true');
    assert.equal(await rows.nth(2).getByRole('radio', { name: 'فرض', exact: true }).getAttribute('aria-checked'), 'true');
    await page.getByRole('button', { name: 'افزودن ۳ فکر' }).waitFor();
    await shot('7-thought-rows');
    await rows.nth(1).scrollIntoViewIfNeeded();
    await shot('7b-thought-row', rows.nth(1));
    await tb.fill('');
    step(`[${tag}] «فایل»: several files at once`);
    await press(dlg.getByRole('radio', { name: 'فایل', exact: true }));
    const fd = page.getByRole('dialog', { name: 'افزودن' });
    await fd.locator('input[type=file]').setInputFiles([{ name: 'قرارداد.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') }, { name: 'فاکتور.png', mimeType: 'image/png', buffer: Buffer.from([137, 80, 78, 71]) }]);
    await fd.getByRole('list', { name: 'فایل‌های انتخاب‌شده' }).waitFor();
    await page.getByRole('button', { name: 'افزودن ۲ فایل' }).waitFor();
    await shot('8-files');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'دور ریختن' }).click().catch(() => {});

    if (errors.length) throw new Error(errors.join('\n'));
    await ctx.close();
  }
  console.log('scenario-add-precision: OK');
} finally {
  await browser?.close();
  try { process.kill(-child.pid); } catch { /* gone */ }
}
