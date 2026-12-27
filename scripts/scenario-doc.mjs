#!/usr/bin/env node
/**
 * The document view and the version path on the showcase workspace (REAL server + temp SQLite):
 * first-level sections are tabs; the outline shows where you are while you scroll and links every section by a stable address;
 * «با ارجاع‌ها» adds flat reference lines; an object's history reads «۴ پیش‌نویس» → «نسخهٔ ۴ تأیید شد».
 * Screenshots → docs/screens/doc-*.png (1280) and doc-m-*.png (390)
 *   CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/scenario-doc.mjs
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'mabda-doc-'));
const PORT = 3115;
const BASE = `http://127.0.0.1:${PORT}`;
const child = spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, PORT: String(PORT), MABDA_DB_PATH: join(dir, 'm.sqlite'), NODE_ENV: 'development' }, stdio: 'ignore', detached: true });
const step = (m) => console.log('•', m);

let browser;
try {
  for (let i = 0; i < 80; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* retry */ } await wait(250); }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  for (const width of [1280, 390]) {
    const mobile = width < 768;
    const tag = mobile ? 'doc-m' : 'doc';
    const page = await (await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, locale: 'fa-IR' })).newPage();
    const errors = [];
    page.on('pageerror', (e) => { if (!/WebSocket closed without opened/.test(e.message)) errors.push(e.message); });
    const shot = (n) => page.screenshot({ path: `docs/screens/${tag}-${n}.png` });
    const account = async (name) => {
      // spaces (and what acts on one) live in the space picker at the head of the bar; the rest in the account menu
      const inSpace = !/حساب و داده|پلن و ارتقا|مصرف|امکانات|بایگانی|راهنما|شروع سریع|ظاهر/.test(String(name));
      const label = name === 'فضا تازه' ? 'فضای تازه…' : name;
      if (inSpace) { await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: label }).first().click(); return; }
      if (page.viewportSize().width < 768) { await page.getByRole('button', { name: 'حساب کاربری' }).first().click(); await page.getByRole('dialog').getByRole('button', { name: label }).first().click(); }
      else { await page.getByRole('button', { name: /پلن (Starter|Pro|Max)/ }).click(); await page.getByRole('menuitem', { name: label }).first().click(); }
    };
    const radio = (name) => page.locator('[role=radio]').filter({ hasText: new RegExp(`^${name}$`) }).first().evaluate((n) => n.click());
    const nav = async (d, m) => { if (mobile) await page.locator(`nav[aria-label="منوی پایینی موبایل"] button:has-text("${m}")`).evaluate((n) => n.click()); else await page.locator(`nav[aria-label="بخش‌های اصلی نرم‌افزار"] button:has-text("${d}")`).click(); };

    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByText(/^خانه: /).waitFor();
    await account('بازسازی فضای نمونه');
    await page.getByRole('dialog').getByRole('button', { name: 'بازنشانی' }).click({ timeout: 1500 }).catch(() => {});
    await page.getByText('خانه: قهوهٔ تخصصی آنلاین').waitFor();

    // the page's one «بخش» control chooses what the document shows (the tabs that repeated it are gone, round 4)
    const scope = async (name) => { await page.getByRole('button', { name: /^بخش:/ }).click(); await page.getByLabel('جستجوی بخش').fill(name); await page.getByRole('treeitem').filter({ hasText: name }).first().click(); await page.waitForTimeout(400); };
    step(`[${width}] the document: the whole source, or the section chosen with «بخش»`);
    await nav('مبنا', 'مبنا');
    await radio('سند');
    await page.locator('article h2').first().waitFor();
    await scope('محصول و خدمت');
    await page.locator('article h2').first().waitFor();
    await shot('1-tabs');

    step(`[${width}] the outline shows where you are while you scroll (scroll-spy)`);
    const outlineIds = await page.evaluate(() => [...document.querySelectorAll('article [id^="n-"], article [id^="o-"]')].map((e) => e.id));
    assert.ok(outlineIds.length >= 8, `a long tab has many headings (${outlineIds.length})`);
    const last = outlineIds[outlineIds.length - 1];
    await page.evaluate((id) => document.getElementById(id).scrollIntoView({ block: 'start' }), last);
    await page.waitForTimeout(500);
    const lastText = await page.evaluate((id) => document.getElementById(id).innerText.trim(), last);
    if (mobile) {
      const bar = page.getByTestId('section-scrubber');
      await bar.filter({ hasText: /اکنون: / }).waitFor();
      assert.ok((await bar.locator('[data-path]').innerText()).includes(lastText), 'the phone shows the current section');
      // the scrubber (decisions §۵۲): the line under «اکنون» moves through the page section by section, with keys and a tap
      const scrub = page.getByTestId('section-scrubber');
      assert.equal(await scrub.getAttribute('aria-valuenow'), await scrub.getAttribute('aria-valuemax'), 'at the end, the scrubber is on the last section');
      await scrub.focus(); await page.keyboard.press('Home'); await page.waitForTimeout(300);
      assert.equal(await scrub.getAttribute('aria-valuenow'), '1', 'Home goes to the first section');
      const box = await scrub.boundingBox();
      await page.mouse.click(box.x + 4, box.y + box.height - 6); await page.waitForTimeout(900);
      assert.equal(await scrub.getAttribute('aria-valuenow'), await scrub.getAttribute('aria-valuemax'), 'a tap at the far end jumps to the last section');
      const lastTop = await page.evaluate((id) => document.getElementById(id).getBoundingClientRect().top, last);
      const under = await page.evaluate(() => { const s = getComputedStyle(document.documentElement); return parseFloat(s.getPropertyValue('--sticky-top')) + parseFloat(s.getPropertyValue('--sticky-secondary')); });
      assert.ok(lastTop >= under - 1, `the heading lands under the pinned bars (${lastTop} vs ${under})`);
    } else {
      const cur = page.locator('nav[aria-label="فهرست سند"] a[aria-current=location]');
      assert.equal((await cur.innerText()).trim(), lastText, 'the outline marks the current section');
    }
    await shot('2-outline');

    step(`[${width}] every section has a stable address; an address opens its tab`);
    const target = 'o-dm_price2';
    if (mobile) { await page.getByRole('button', { name: 'فهرست' }).click(); await page.getByRole('menuitem', { name: /قیمت اشتراک ماهانه/ }).first().click(); }
    else await page.locator(`nav[aria-label="فهرست سند"] a[href="#${target}"]`).click();
    await page.waitForFunction((h) => window.location.hash === h, `#${target}`, { timeout: 5000 });
    await page.waitForFunction((id) => { const r = document.getElementById(id).getBoundingClientRect(); return r.top >= 0 && r.top < window.innerHeight * 0.5; }, target, { timeout: 5000 });
    // another section, then the address of an object that lives elsewhere: the whole document opens, where it is
    await scope('برند و پیام');
    await page.evaluate(() => { window.location.hash = '#o-dm_price2'; });
    await page.waitForFunction(() => !!document.getElementById('o-dm_price2'));
    assert.equal(await page.getByRole('button', { name: /^بخش:/ }).getAttribute('aria-label'), 'بخش: همهٔ بخش‌ها');

    step(`[${width}] «با ارجاع‌ها»: flat reference lines, only when asked`);
    const refsOff = await page.locator('article').innerText();
    assert.ok(!/^وابسته به: /m.test(refsOff));
    await page.getByLabel('با ارجاع‌ها').evaluate((n) => n.click());
    // the whole document is long: textContent, since innerText skips what content-visibility has not drawn yet
    await page.waitForFunction(() => /وابسته به: /.test(document.querySelector('article')?.textContent ?? ''));
    // the reference line is a flat paragraph of its own, not a list item (the Markdown itself is only copied or downloaded, §۱۳۰)
    assert.equal(await page.locator('article li', { hasText: /^وابسته به: / }).count(), 0, 'a flat line, no list nesting');
    await shot('3-refs');

    step(`[${width}] history: drafts are one closed row, the approval is a milestone`);
    await radio('ساختار');
    await page.getByRole('button', { name: /لحن پاسخ به مشتری/ }).first().click();
    const dlg = page.getByRole('dialog');
    await dlg.getByRole('tab', { name: /^تاریخچه/ }).click();
    await dlg.getByText('۴ پیش‌نویس').waitFor();
    await dlg.getByText('نسخهٔ ۴ تأیید شد').waitFor();
    await dlg.getByText(/آخرین تأیید: نسخهٔ ۴/).first().waitFor();
    await shot('4-history');
    // one line per event (§۱۲۰): the group opens to its edits, each of them one line too
    await dlg.getByRole('button', { name: /۴ پیش‌نویس/ }).click();
    assert.equal(await dlg.getByRole('list', { name: /^پیش‌نویس‌ها/ }).getByRole('listitem').count(), 4, 'the drafts open to their edits');
    // a reason field exists for confirmed knowledge only
    await dlg.getByRole('tab', { name: 'ویرایش' }).click();
    // the form's own disclosure is «جزئیات بیشتر»; «بیشتر» is the footer's ⋯ menu of rare actions (decisions §۵۳ ۱)
    await dlg.getByRole('button', { name: 'جزئیات بیشتر', exact: true }).click();
    assert.equal(await dlg.getByLabel('دلیل این ویرایش (اختیاری)').count(), 1);
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
  }
  console.log('== doc: OK');
} finally {
  await browser?.close();
  try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ }
  rmSync(dir, { recursive: true, force: true });
}
