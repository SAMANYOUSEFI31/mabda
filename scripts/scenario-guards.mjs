#!/usr/bin/env node
/**
 * Regression guards (docs/decisions §۵۳): each UX point that was decided by principle gets an executable check, so a later
 * change cannot quietly undo it (Home's «جزئیات بیشتر» did, between #92 and #95). REAL server + temp SQLite, the sample space.
 *   CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/scenario-guards.mjs
 * ENGINE=webkit runs the same guards in Safari's engine (docs/decisions §۱۵۷): CI does both. It is that engine on Linux, not an iPhone.
 * A guard that fails names the decision it protects.
 *
 * What a guard is NOT (user, 2026-11-20; docs/decisions/README.md «قاعدهٔ این دفتر»): a lock. Each guard checks the GOAL or invariant of a
 * decision (what comes last, what opens where, that pages share one frame), never incidental pixels or today's implementation; the
 * numbers below are tolerances of that goal. A red guard means «this decision is being changed»: update its § row in the ledger with
 * the reason, then update the guard. It never means «revert». Audits judge a decision on principle; that it has a guard is no
 * argument for keeping it.
 */
import * as engines from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { homeSpace } from './home-space.mjs';
import { limits } from './limits.mjs';
import { misfitsIn } from './misfits.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// no fixed sleeps between steps: each step waits for the state it needs (a selected tab, a scroll that landed, an attribute), so a
// slow machine is slower, never red. `settled` = two frames, for layout that follows a state change (scroll spies run in a frame).
const settled = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
const dir = mkdtempSync(join(tmpdir(), 'mabda-guards-'));
const PORT = 3121;
const BASE = `http://127.0.0.1:${PORT}`;
const child = spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, PORT: String(PORT), MABDA_DB_PATH: join(dir, 'm.sqlite'), NODE_ENV: 'development' }, stdio: 'ignore', detached: true });
const ENGINE = process.env.ENGINE ?? 'chromium', SAFARI = ENGINE === 'webkit';
/** the wheel. A phone in Safari's engine has none: there the page is moved by the same steps the wheel gives */
const wheel = async (page, dy) => { if (!SAFARI) return page.mouse.wheel(0, dy); for (let i = 1; i <= 6; i++) { await page.evaluate((d) => window.scrollBy({ top: d, behavior: 'instant' }), dy / 6); await settled(page); } };
/** a finger on the screen. Only Chromium lets a test move a real one; elsewhere the page is told the same events, which scrolls nothing by itself */
const finger = async (ctx, page) => {
  if (!SAFARI) {
    const cdp = await ctx.newCDPSession(page);
    return (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  }
  let last = [0, 0];
  return (type, x = last[0], y = last[1]) => { last = [x, y]; return page.evaluate(([name, clientX, clientY]) => {
    const on = name === 'pointerdown' ? (window.__held = document.elementFromPoint(clientX, clientY)) : window.__held;
    on.dispatchEvent(new PointerEvent(name, { bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: name === 'pointermove' ? -1 : 0, buttons: name === 'pointerup' ? 0 : 1, clientX, clientY }));
  }, [{ touchStart: 'pointerdown', touchMove: 'pointermove', touchEnd: 'pointerup' }[type], x, y]); };
};
const step = (m) => console.log('•', m);
const failures = [];
/** what it was waiting for and on which line of this file: «Timeout» alone cannot be looked into when it only happens in CI */
const whereOf = (e) => [/waiting for .*/.exec(e.message)?.[0], /scenario-guards\.mjs:\d+:\d+/.exec(e.stack ?? '')?.[0]].filter(Boolean).join(' · ');
/** what stood on the page when a guard gave up: taken as its context closes, printed only for a red one */
let lastScene = '', lastPage;
const sceneOf = () => JSON.stringify({
  title: document.querySelector('main h1')?.textContent,
  chosen: [...document.querySelectorAll('[role=radio][aria-checked=true]')].map((r) => r.textContent.trim()),
  dialogs: [...document.querySelectorAll('[role=dialog],[role=alertdialog]')].map((d) => `${d.querySelector('h2')?.textContent ?? '?'}${d.closest('[inert]') ? ' (leaving)' : ''}`),
  focus: document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent?.trim().slice(0, 40),
  events: (window.__guardEvents ?? []).slice(-12),
});
const noteEvents = () => {
  const seen = (window.__guardEvents = []); const say = (what) => seen.push(`${Math.round(performance.now())} ${what}`);
  addEventListener('mabda:add', (e) => say(`add ${e.detail?.kind}`), true); addEventListener('mabda:dialog', (e) => say(`dialog ${e.detail?.dialogKey} ${e.detail?.open ? 'open' : 'closed'}`));
  addEventListener('popstate', () => say('popstate'), true); addEventListener('click', (e) => say(`click ${e.target?.closest?.('button')?.textContent?.trim().slice(0, 24) ?? e.target?.tagName}`), true);
};
/** a guard that never ends fails by its name; steps between two guards that never end stop the run, and say after which one */
const within = limits((why) => { console.log('  ✗', why, '\n== guards: FAILED, the rest did not run'); try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } process.exit(1); });
const guard = async (name, fn) => { if (process.env.ONLY && !name.includes(process.env.ONLY)) return; lastScene = ''; try { await within(name, fn); console.log('  ✓', name); } catch (e) { lastScene ||= await lastPage?.evaluate(sceneOf).catch(() => '') ?? ''; failures.push(name); console.log('  ✗', name, '\n   ', process.env.ONLY ? e.message : `${e.message.split('\n')[0]} ${whereOf(e)}`, '\n    on the page:', lastScene); } };

let browser;
const launch = (more) => engines[ENGINE].launch(SAFARI ? {} : { executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'], ...more });
const open = async (width, height) => {
  const mobile = width < 768;
  // Safari's engine draws the window's bar and counts it out of the page (layout.md); 12px more give the page the same room as in Chromium, whose bar is hidden here
  const ctx = await browser.newContext({ viewport: { width: SAFARI && !mobile ? width + 12 : width, height: height ?? (mobile ? 844 : 900) }, locale: 'fa-IR', hasTouch: mobile, isMobile: mobile });
  // the dev server sends every module by itself; past 250 the browser stops noting requests, and guards read the space's id from them
  await ctx.addInitScript(() => performance.setResourceTimingBufferSize(5000));
  await ctx.addInitScript(noteEvents);
  const page = await ctx.newPage(); lastPage = page;
  // an async question here would pass at once, whatever its answer (see `scrollTo`): it is refused where it is written
  const until = page.waitForFunction.bind(page); page.waitForFunction = (fn, ...rest) => { assert.notEqual(fn?.constructor?.name, 'AsyncFunction', 'waitForFunction does not wait for an async function'); return until(fn, ...rest); };
  const close = ctx.close.bind(ctx); ctx.close = async () => { lastScene = await Promise.race([page.evaluate(sceneOf).catch(() => ''), new Promise((r) => setTimeout(r, 2000, ''))]); await close(); };
  // some guards read the space's address from the page's own requests; the browser keeps 250 of them, fewer than a dev page's modules
  await page.addInitScript(() => performance.setResourceTimingBufferSize(5000));
  // in a right-to-left page Safari's engine on Linux keeps the window's bar on the left, and a test's mouse is placed from the window's edge, not the page's:
  // it would be one bar beside where the test says. A real mouse has no such gap: the page is told the place the pointer is over
  if (SAFARI && !mobile) { const move = page.mouse.move.bind(page.mouse); page.mouse.move = async (x, y, how) => move(x + await page.evaluate(() => innerWidth - document.documentElement.clientWidth), y, how); }
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.getByText(/^خانه: /).waitFor();
  return { ctx, page };
};
const sample = async (page) => {
  if (!(await page.getByText('خانه: قهوهٔ تخصصی آنلاین').count())) {
    await page.getByRole('button', { name: /^فضا: / }).first().click();
    await page.getByRole('menuitem', { name: 'بازسازی فضای نمونه' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'بازنشانی' }).click({ timeout: 1500 }).catch(() => {});
    await page.getByText('خانه: قهوهٔ تخصصی آنلاین').waitFor();
  }
  await page.locator('.mb-toast button').first().click({ timeout: 500 }).catch(() => {});
};
const toStudio = async (page) => {
  if (!(await page.getByText('خانه: استودیو استراتژی استایلوجیکس').count())) {
    await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: /استودیو استراتژی/ }).first().click();
    await page.getByText('خانه: استودیو استراتژی استایلوجیکس').waitFor();
  }
  await settled(page);
};
/** a guard that makes a space of its own puts it away when done: a person has a cap of live spaces (LIMITS.workspaces), and all guards share one person */
const putAway = (page, names) => page.evaluate(async (names) => {
  const headers = { 'content-type': 'application/json', 'x-mabda-user': localStorage.getItem('mabda_user_id') };
  const { workspaces } = await (await fetch('/api/workspaces', { headers })).json();
  for (const w of workspaces.filter((x) => names.includes(x.name))) { const r = await fetch(`/api/workspaces/${w.id}/archive`, { method: 'POST', headers, body: '{}' }); if (!r.ok) throw new Error(`space not put away: ${r.status}`); }
}, names);
const nav = async (page, name) => {
  await page.evaluate((n) => { const bs = [...document.querySelectorAll('nav button')].filter((b) => b.textContent.includes(n)); (bs.find((b) => b.offsetParent) ?? bs[0])?.click(); }, name);
  await page.waitForFunction((n) => [...document.querySelectorAll('nav button[aria-current=page]')].some((b) => b.textContent.includes(n)), name);
  // the bar answers on the press; the page itself arrives when it is built (a transition, src/ui/pageTransition.ts): wait for its title
  await page.waitForFunction((n) => (document.querySelector('main h1')?.textContent ?? '').startsWith(`${n}:`), name);
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(() => !document.querySelector('main')?.innerText.includes('در حال بار شدن')); await settled(page);
};
/** a note is its first words in the list; its text, and everything done to it, is in the window it opens (§۱۷۴) */
const noteWindow = (page) => page.getByRole('dialog').filter({ has: page.getByTestId('note-reader') });
/** the note reader that is open now; a copy still leaving is not a second reader */
const currentNoteReader = (page) => page.locator('.mb-dialog-layer:not([data-state=closed])').getByTestId('note-reader');
const oneNoteReader = async (page) => {
  await page.waitForFunction(() => document.querySelectorAll('.mb-dialog-layer[data-state=closed] [data-testid=note-reader]').length === 0 && document.querySelectorAll('.mb-dialog-layer:not([data-state=closed]) [data-testid=note-reader]').length === 1);
  const reader = currentNoteReader(page);
  await reader.waitFor();
  return reader;
};
/** an existing item opens to read; the form is one «ویرایش» away */
const beginEdit = async (page) => {
  const box = page.locator('#context-content');
  if (await box.isVisible().catch(() => false)) return;
  const edit = page.getByRole('dialog').getByRole('button', { name: 'ویرایش', exact: true }).first();
  await edit.waitFor(); await edit.click(); await box.waitFor();
};
const openNote = async (page, row) => { if (!(await noteWindow(page).count())) await row.locator('[role=button]').first().click(); const w = noteWindow(page); await w.waitFor(); return w; };
/** which of the four «افزودن» is on (§۱۷۸), and changing it as she does */
const kindOf = (d) => { const key = (n) => d.getByRole('radio', { name: n, exact: true }); return { on: async (n) => (await key(n).getAttribute('aria-checked')) === 'true', pick: async (n) => { await key(n).evaluate((r) => r.click()); await d.page().waitForFunction((n) => [...document.querySelectorAll('[role=dialog] [role=radio][aria-checked=true]')].some((r) => r.textContent.trim() === n), n); } }; };
/** the way from one text to several items, and the way an answer comes in (§۱۸۵، §۱۸۶) */
const CUT = 'جدا کردن به چند مورد', ANSWER = 'ثبت پاسخ';
const openAdd = async (page) => { await page.evaluate(() => scrollTo(0, 0)); await page.getByRole('button', { name: 'افزودن', exact: true }).locator('visible=true').first().click(); await page.getByRole('dialog').locator('textarea').first().waitFor(); };
/** a long tree opens folded, and a sectionless draft shows only «بی‌بخش» and the root: search reaches the section she means */
const pickSection = async (page, name) => {
  const search = page.getByRole('textbox', { name: 'جستجوی بخش' });
  if (await search.count()) await search.fill(name);
  await page.getByRole('treeitem', { name: new RegExp(name) }).first().click();
};
/** the form of «مبنا» on words that have no section asks for one (§۱۹۰); where it already has one, this does nothing */
const givePlace = async (page) => {
  const chip = page.locator('#context-place button');
  if (!(await chip.innerText()).includes('بی‌بخش')) return;
  await chip.click(); const tree = page.getByRole('tree', { name: 'کجا برود؟' }); await tree.getByRole('treeitem').first().click(); await tree.waitFor({ state: 'detached' });
};
const addNote = async (page, text) => {
  await page.getByRole('button', { name: 'افزودن', exact: true }).first().click(); const d = page.getByRole('dialog'), kind = kindOf(d);
  await d.getByRole('radio', { name: 'یادداشت', exact: true }).waitFor(); if (!(await kind.on('یادداشت'))) await kind.pick('یادداشت');
  await page.getByLabel('متن یادداشت').fill(text); await d.getByRole('button', { name: 'افزودن یادداشت' }).click(); await d.waitFor({ state: 'hidden' });
};
const closeNote = async (page) => { await noteWindow(page).getByRole('button', { name: 'بستن' }).first().click(); await noteWindow(page).waitFor({ state: 'detached' }); };
const radio = async (page, name) => {
  const r = page.locator('[role=radio]').filter({ hasText: new RegExp(`^${name}(?: \\([۰-۹٬]+\\))?$`) }).first();
  await r.evaluate((n) => n.click());
  await page.waitForFunction((el) => el.getAttribute('aria-checked') === 'true', await r.elementHandle());
  // the key answers on the press; the view arrives when it is built (a transition): wait until no transition is still pending
  await page.waitForFunction(() => !document.querySelector('main .mb-seg[data-pending]'));
  await page.waitForLoadState('networkidle'); await settled(page);
};
/** «منتظر تو» of Home (§۱۸۱): the things of one kind, wherever they stand in the queue; `whole` opens the rest, so every one is on the page */
const asked = (page, group) => page.locator(`[data-wait-item^="${group}:"]`);
const whole = async (page) => { await page.getByTestId('waiting-queue').waitFor(); const b = page.locator('[data-wait-rest] button').first(); if (await b.count() && (await b.getAttribute('aria-expanded')) === 'false') { await b.click(); await page.waitForFunction(() => document.querySelector('[data-wait-rest] button')?.getAttribute('aria-expanded') === 'true'); await settled(page); } };
/**
 * Scroll, and wait until the page is there and stays. One jump is not enough: a page still being built is shorter than it will be, so the jump
 * stops early and the place moves on without it; and Safari's engine can put the page back where its own smooth scroll had left it, about 100ms
 * after the jump. The loop is here and not in waitForFunction: that takes the promise of an async question for a yes, and never asks again.
 */
const scrollTo = async (page, y) => {
  let at;
  for (const until = Date.now() + 10000; Date.now() < until;) {
    at = await page.evaluate(async (v) => {
      const now = () => [Math.round(scrollY), document.scrollingElement.scrollHeight].join(' of ');
      window.scrollTo({ top: v, behavior: 'instant' }); const was = now(); await new Promise((r) => setTimeout(r, 150));
      return { now: now(), there: now() === was && Math.abs(scrollY - Math.min(v, document.scrollingElement.scrollHeight - innerHeight)) < 2 };
    }, y);
    if (at.there) return settled(page);
  }
  assert.fail(`the page does not reach ${y}, or does not stay there: ${at.now}`);
};
const box = (page, sel) => page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { top: r.top + scrollY, bottom: r.bottom + scrollY, left: r.left, right: r.right }; });

try {
  for (let i = 0; i < 80; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* retry */ } await wait(250); }
  browser = await launch();

  step('§۱۸۱ to §۱۸۴ · Home: one queue in one order, three first, and nothing moves under the hand');
  for (const width of [390, 1280]) {
    const NAME = `صف ${width}`, wid = `ws_queue_${width}`;
    const { api, ids } = await homeSpace(BASE, wid, NAME, 'mid');
    const { ctx, page } = await open(width);
    const latin = (t) => Number((t.match(/[۰-۹]+/)?.[0] ?? '0').replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
    const total = async () => latin(await page.locator('#home-waiting').innerText());
    const becomes = (n) => page.waitForFunction((x) => document.querySelector('#home-waiting')?.textContent.includes(`(${x.toLocaleString('fa')})`), n);
    const order = () => page.locator('[data-wait-item]').evaluateAll((els) => els.filter((e) => !e.closest('[inert]')).map((e) => e.dataset.waitItem));
    const focused = () => page.evaluate(() => document.activeElement?.closest('[data-wait-item]')?.dataset.waitItem ?? document.activeElement?.textContent?.trim());
    const refuse = async (method) => { const at = new RegExp(`/workspaces/${wid}/`); await page.route(at, (r) => (r.request().method() === method ? r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'guard', message: 'سرور این بار نپذیرفت (آزمون)' } }) }) : r.continue())); return () => page.unroute(at); };
    try {
      await page.evaluate((w) => sessionStorage.setItem(`mabda.quickDraft.${w}`, 'از مشتری یک جمله نظر بگیریم'), wid); await page.reload({ waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: new RegExp(NAME) }).first().click(); await page.getByText(`خانه: ${NAME}`).waitFor(); await page.getByTestId('waiting-queue').waitFor();
      await guard(`[${width}] §۱۸۱ contradiction, then the days that came, oldest first; three rows, and the numbers on the page agree`, async () => {
        const groups = await page.getByTestId('waiting-row').evaluateAll((els) => els.map((e) => e.dataset.group)); assert.deepEqual(groups, ['contradictions', 'outcomes', 'numbers']);
        const all = await total(), more = latin(await page.locator('[data-wait-rest] button').innerText()), four = latin(await page.getByTestId('waiting-numbers').innerText());
        assert.equal(four, 4, 'the numbers whose day came are not one row'); assert.equal(1 + 1 + four + more, all);
        const kinds = (await page.getByTestId('waiting-kinds').innerText()).split('، ').map(latin); assert.equal(kinds.reduce((a, b) => a + b, 0), more, 'the kinds do not add up to the rest'); assert.deepEqual(kinds, [...kinds].sort((a, b) => b - a));
        assert.equal(await page.locator('main .mb-btn--primary').count(), 0);
        await whole(page); await page.getByRole('button', { name: 'ثبت عددها' }).click();
        assert.equal((await order()).length, all, 'something counted has no place on the page');
        await page.getByRole('button', { name: 'بستن عددها' }).click();
      });
      await guard(`[${width}] §۱۸۱ three rows at a glance, one form of row, and nothing optional or long open before she asks`, async () => {
        const rows = page.getByTestId('waiting-row'), third = await rows.nth(2).evaluate((e) => e.getBoundingClientRect().top + scrollY); const seen = await page.evaluate(() => innerHeight - (innerWidth < 768 ? 64 : 0));
        assert.ok(third < seen, `the third row begins at ${third}, past the first screen (${seen})`);
        const queue = page.getByTestId('waiting-queue'); assert.equal(await queue.getByRole('textbox').count(), 0, 'a text box is open before anyone asked');
        const conflict = asked(page, 'contradictions'); assert.equal(await conflict.getByRole('button', { name: 'نگه داشتن این' }).count(), 0, 'a side can be kept before the two are seen');
        await conflict.getByRole('button', { name: 'مقایسه' }).click(); assert.equal(await conflict.getByRole('button', { name: 'نگه داشتن این' }).count(), 2); const said = await conflict.innerText(); assert.equal(said.split('خط قرمز می‌گوید').length, 2, 'the reason is said twice');
        await nav(page, 'فکر'); await nav(page, 'خانه'); assert.equal(await conflict.getByRole('button', { name: 'نگه داشتن این' }).count(), 2, 'the comparison closed while she was away'); await conflict.getByRole('button', { name: 'بستن مقایسه' }).click();
        const result = asked(page, 'outcomes'); await result.getByRole('button', { name: /^افزودن توضیح/ }).click(); await page.waitForFunction(() => document.activeElement?.tagName === 'TEXTAREA'); assert.equal(await result.getByRole('button', { name: 'نیمه' }).isEnabled(), true); await result.getByRole('button', { name: /^بستن نوشته/ }).click(); assert.equal(await queue.getByRole('textbox').count(), 0);
        await whole(page); assert.equal(await queue.getByRole('textbox').count(), 0);
        const forms = await page.locator('.mb-waitlist :is(.mb-waitrow, .mb-knowledge)').evaluateAll((els) => [...new Set(els.map((e) => { const c = getComputedStyle(e), b = e.closest('li[data-group]').getBoundingClientRect(), r = e.getBoundingClientRect(); return [c.backgroundColor, c.paddingInlineStart, c.paddingInlineEnd, c.paddingBlockStart, c.borderTopWidth, Math.round(b.width - r.width)].join(' '); }))]);
        assert.equal(forms.length, 1, `the rows of one queue have ${forms.length} forms: ${forms.join(' | ')}`);
        const long = asked(page, 'proposals').filter({ hasText: 'رنگ بسته' }), more = long.getByRole('button', { name: /^دیدن همهٔ متن/ }), tall = async () => (await long.boundingBox()).height; const short = await tall(); assert.ok(await long.getByRole('button', { name: 'تأیید', exact: true }).isVisible());
        await more.click(); assert.ok(await tall() > short + 40, 'the rest of the long text did not open'); await long.getByRole('button', { name: /^بستن متن/ }).click();
      });
      await guard(`[${width}] §۱۸۱ what waits for another stands after it, folded, and names it; what is decided together stays together`, async () => {
        const now = await order(); const at = (id) => now.findIndex((x) => x.endsWith(id)); assert.ok(at(ids.chain[0]) >= 0 && at(ids.chain[0]) < at(ids.chain[1]));
        const later = page.locator(`[data-wait-item$="${ids.chain[1]}"]`); assert.match(await later.innerText(), /منتظر «/); assert.equal(await later.getByRole('button', { name: /^تأیید/ }).count(), 0);
        const pair = await page.getByTestId('concurrent-unit').locator('xpath=..').locator('[data-wait-item]').evaluateAll((els) => els.map((e) => e.dataset.waitItem.split(':')[1])); assert.deepEqual([...pair].sort(), [...ids.unit].sort());
      });
      await guard(`[${width}] §۱۸۲ a number that is refused keeps what she typed and says why there; then it alone leaves, and the next takes the focus`, async () => {
        const all = await total(); await page.getByRole('button', { name: 'ثبت عددها' }).click();
        const mine = asked(page, 'numbers').first(), id = await mine.getAttribute('data-wait-item'), next = await asked(page, 'numbers').nth(1).getAttribute('data-wait-item'); const was = await order();
        const again = await refuse('POST'); await mine.getByRole('textbox').fill('۷۵۰'); await mine.getByRole('button', { name: 'ثبت عدد' }).click();
        await mine.locator('[data-wait-failed]').getByText('سرور این بار نپذیرفت (آزمون)').waitFor(); assert.equal(await mine.getByRole('textbox').inputValue(), '۷۵۰'); assert.equal(await total(), all); assert.deepEqual(await order(), was);
        await again(); await mine.getByRole('button', { name: 'دوباره' }).click(); await becomes(all - 1);
        await page.waitForFunction((n) => document.activeElement?.closest('[data-wait-item]')?.dataset.waitItem === n, next, { timeout: 4000 }).catch(async () => assert.fail(`the focus is on ${await focused()}`));
        assert.deepEqual(await order(), was.filter((x) => x !== id), 'something else moved'); assert.equal(latin(await page.getByTestId('waiting-numbers').innerText()), 3);
        assert.equal(await page.locator('[data-wait-rest] button').first().getAttribute('aria-expanded'), 'true', 'the rest closed by itself');
        await page.getByRole('button', { name: 'بستن عددها' }).click();
      });
      await guard(`[${width}] §۱۸۲ a suggestion refused stays with the reason beside it; approved, it alone leaves, and the result offers no «واگرد»`, async () => {
        const all = await total(), was = await order(); const mine = page.locator(`[data-wait-item="proposals:${ids.chain[0]}"]`);
        const again = await refuse('PATCH'); await mine.getByRole('button', { name: 'تأیید', exact: true }).click(); await mine.locator('[data-wait-failed]').waitFor(); assert.equal(await total(), all); assert.deepEqual(await order(), was); await again();
        await mine.locator('[data-wait-failed]').getByRole('button', { name: 'دوباره' }).click(); await becomes(all - 1); await mine.waitFor({ state: 'detached' }); assert.deepEqual(await order(), was.filter((x) => !x.endsWith(ids.chain[0])));
        // an undo without the seen version put a later edit back to a proposal, so the result says what happened and offers no way back
        assert.equal(await page.locator('.mb-toast').getByRole('button', { name: 'واگرد' }).count(), 0, 'confirming a proposal offered «واگرد»');
        assert.equal(await total(), all - 1);
      });
      await guard(`[${width}] §۱۸۲ she goes and comes back: the rest is still open, at the same line; a form closed gives the focus back to its row`, async () => {
        const was = await order(); const out = asked(page, 'outputs').first(); await out.getByRole('button', { name: 'چه عوض شده؟' }).click(); await out.getByRole('button', { name: 'ویرایش' }).click();
        const form = page.getByRole('dialog', { name: 'ویرایش خروجی' }); await form.waitFor(); await page.keyboard.press('Escape'); await form.waitFor({ state: 'detached' }); assert.match(await focused(), /^outputs:/);
        await scrollTo(page, 1600); await nav(page, 'فکر'); await nav(page, 'خانه'); await page.getByTestId('waiting-queue').waitFor(); assert.deepEqual(await order(), was);
        await page.waitForFunction(() => Math.abs(scrollY - 1600) < 8, null, { timeout: 3000 }); assert.equal(await out.getByRole('button', { name: 'چه عوض شده؟' }).getAttribute('aria-expanded'), 'true');
      });
      await guard(`[${width}] §۱۸۱ one set: what is answered on a section's page is no longer on Home`, async () => {
        const all = await total(); const home = asked(page, 'drafts'); assert.equal(await home.count(), 1);
        await page.getByTestId(width < 768 ? 'home-sections' : 'section-tree').getByRole('button', { name: 'پول', exact: true }).click(); await page.getByTestId('waiting-decisions').waitFor();
        await page.locator('button[aria-controls=waiting-body-drafts]').click(); await page.locator('#waiting-body-drafts').getByRole('button', { name: 'جایگزینی' }).click(); await page.getByRole('dialog').or(page.getByRole('alertdialog')).last().getByRole('button', { name: /جایگزین/ }).first().click(); await page.locator('#waiting-body-drafts').waitFor({ state: 'detached' });
        await nav(page, 'خانه'); await becomes(all - 1); assert.equal(await home.count(), 0);
      });
      await guard(`[${width}] §۱۸۳ «ادامهٔ کار»: the latest in front, the others in place, each opens the very thing`, async () => {
        const at = page.getByTestId('home-resume'), rows = at.locator('.mb-li__row'); await rows.filter({ hasText: 'یک جمله نظر' }).waitFor(); assert.equal(await rows.count(), 1); assert.match(await rows.innerText(), /یک جمله نظر/);
        assert.ok(await page.evaluate(() => !!(document.querySelector('[data-testid=home-resume]').compareDocumentPosition(document.querySelector('[data-testid=waiting-queue]')) & 4)), 'the work stands under what waits');
        await at.getByRole('button', { name: '۱ کار دیگر' }).click(); assert.equal(await rows.count(), 2);
        await rows.nth(1).click(); await page.waitForFunction((id) => location.hash.includes(id), ids.session); await nav(page, 'خانه');
        await at.getByText(/یک جمله نظر/).click(); await page.waitForFunction(() => [...document.querySelectorAll('[role=dialog] textarea')].some((t) => t.value.includes('یک جمله نظر')), null, { timeout: 4000 });
      });
    } finally { await page.unrouteAll({ behavior: 'ignoreErrors' }); await ctx.close(); }
    await guard(`[${width}] §۱۸۱ a fourth suggestion does not hide the first three; the last answer leaves one line, with the focus on it`, async () => {
      const w = `ws_three_${width}`, three = `سه تا ${width}`; const h = await homeSpace(BASE, w, three, 'few'); const c = await open(width);
      try {
        const go = async () => { await c.page.getByRole('button', { name: /^فضا: / }).first().click(); await c.page.getByRole('menuitem', { name: new RegExp(three) }).first().click(); await c.page.getByText(`خانه: ${three}`).waitFor(); await c.page.getByTestId('waiting-queue').waitFor(); };
        const seen = () => c.page.locator('[data-wait-item]').evaluateAll((els) => els.map((e) => e.dataset.waitItem));
        await go(); const was = await seen(); assert.equal(was.length, 3); assert.equal(await c.page.locator('[data-wait-rest]').count(), 0);
        await h.api('POST', '/objects', { type: 'Fact', status: 'Proposed', provenance: 'Imported', title: 'چهارمی', content: 'یک چیز دیگر.', nodeId: h.sections.money });
        await c.page.reload({ waitUntil: 'networkidle' }); await c.page.getByRole('button', { name: 'دیدن ۱ پیشنهاد دیگر' }).waitFor(); assert.deepEqual(await seen(), was);
        for (let n = 4; n > 0; n--) { await c.page.locator('[data-wait-item]').first().getByRole('button', { name: 'تأیید', exact: true }).click(); await c.page.waitForFunction((x) => (x ? document.querySelector('#home-waiting')?.textContent.includes(`(${x.toLocaleString('fa')})`) : !!document.querySelector('#home-clear')), n - 1); await c.page.waitForFunction(() => !document.querySelector('main [inert]')); }
        await c.page.waitForFunction(() => document.activeElement?.id === 'home-clear', null, { timeout: 4000 });
      } finally { await c.ctx.close(); }
    });
    await api('DELETE', '', { confirmName: NAME });
  }

  step('§۱۰۹ · Home: one change is asked once, a line opens its own item, and each tab points at what needs her');
  for (const width of [390, 1280]) {
    const { ctx, page } = await open(width);
    await sample(page);
    const cards = asked(page, 'reviews');
    await guard(`[${width}] §۱۰۹ Home and «خروجی‌ها» agree on how many outputs are behind: what Home leaves out is said there`, async () => {
      const num = (t) => Number((t.match(/[۰-۹]+/)?.[0] ?? '0').replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
      await whole(page); const home = await asked(page, 'outputs').count();
      await nav(page, 'خروجی‌ها');
      await page.getByTestId('outputs-behind').waitFor(); const detail = page.getByTestId('outputs-behind-detail');
      const elsewhere = await detail.count() ? num(await detail.innerText()) : 0;
      const here = num(await page.getByTestId('outputs-behind').innerText()); assert.equal(here, home + elsewhere, `«خروجی‌ها» says ${here}; Home ${home} and ${elsewhere} it leaves out`);
      await nav(page, 'خانه');
    });
    await guard(`[${width}] §۱۰۹ what only waits for the same answer is named on it, and leaves with it`, async () => {
      await whole(page); const said = await cards.count(); assert.ok(said > 0);
      const first = cards.filter({ has: page.getByTestId('review-behind') }).first();
      const behind = (await first.getByTestId('review-behind').innerText()).match(/«([^»]+)»/)[1];
      assert.equal(await cards.filter({ has: page.locator('.headline', { hasText: behind }) }).count(), 0, `«${behind}» is asked about beside the item it only waits for`);
      await first.getByRole('button', { name: 'هنوز درست است' }).click();
      await page.waitForFunction((n) => document.querySelectorAll('[data-wait-item^="reviews:"]').length < n, said);
      await wait(700);
      assert.ok(!(await page.locator('main').innerText()).includes(`«${behind}» یک نگاه می‌خواهد`)); assert.equal(await cards.count(), said - 1);
      assert.equal(await cards.filter({ has: page.locator('.headline', { hasText: behind }) }).count(), 0, `«${behind}» came back after the answer it waited for`);
    });
    await guard(`[${width}] §۱۰۹ a line of «آخرین تغییرهای مبنا» opens that item, one of «آخرین فکرها» its thought`, async () => {
      const line = page.locator('main button.mb-textrow:not([data-testid=waiting-queue] *)', { hasText: '» ' }).first();
      const name = (await line.innerText()).match(/«([^»]+)»/)[1].replace(/ …$/, '');
      await line.click();
      const dlg = page.getByRole('dialog'); await dlg.waitFor();
      assert.ok((await dlg.innerText()).includes(name), `«${name}» did not open`);
      await page.keyboard.press('Escape'); await dlg.waitFor({ state: 'detached' });
      const thought = page.locator('main button.mb-textrow:not([data-testid=waiting-queue] *)', { hasNotText: '»' }).first();
      const words = (await thought.innerText()).trim().slice(0, 14);
      await thought.click();
      const reader = page.getByTestId('thought-reader'); await reader.waitFor();
      assert.ok((await reader.innerText()).includes(words), `«${words}» did not open`);
      await page.keyboard.press('Escape'); await reader.waitFor({ state: 'detached' });
    });
    await guard(`[${width}] §۱۰۹ «خروجی‌ها» is one list; «N خروجی قدیمی شده» keeps those, and the last answer gives the list back`, async () => {
      await nav(page, 'خروجی‌ها');
      const rows = page.locator('main article'); const all = await rows.count();
      const only = page.getByTestId('outputs-behind');
      await only.click(); assert.equal(await only.getAttribute('aria-pressed'), 'true');
      let left = await rows.count(); assert.ok(left > 0 && left < all, `${left} of ${all}`);
      while (left > 0) { await rows.first().getByRole('button', { name: 'هنوز درست است' }).click(); left -= 1; await page.waitForFunction((n) => (n ? document.querySelectorAll('main article').length === n : !document.querySelector('[data-testid=outputs-behind]')), left); }
      assert.equal(await rows.count(), all, 'the whole list is not back');
    });
    await guard(`[${width}] §۱۰۹ «N مورد یک نگاه می‌خواهد» says what it is made of, and a suggestion opened from it is decided there`, async () => {
      await nav(page, 'مبنا');
      const num = (t) => Number(t.match(/[۰-۹]+/)[0].replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
      const line = page.getByTestId('truth-look'); const before = num(await line.innerText());
      const parts = (await page.getByTestId('truth-look-detail').innerText()).split('، ').map(num).reduce((a, b) => a + b, 0);
      assert.equal(parts, before, 'the parts do not add up to the number');
      await line.click();
      await page.getByTestId('truth-look-list').locator('[data-knowledge=proposed] .headline').first().click();
      const dlg = page.getByRole('dialog'); await dlg.getByRole('button', { name: 'رد کردن' }).click();
      await dlg.waitFor({ state: 'detached' });
      await page.waitForFunction((n) => !document.querySelector('[data-testid=truth-look]')?.textContent.includes(n), before.toLocaleString('fa'));
    });
    await ctx.close();
    await fetch(`${BASE}/api/demo/reset`, { method: 'POST' });
  }

  step('§۱۲۴ · what a concept can do follows from what it is: a day for any thought; an old output is judged beside what changed');
  for (const width of [390, 1280]) {
    const { ctx, page } = await open(width);
    await sample(page);
    const num = (t) => Number((t.match(/[۰-۹]+/)?.[0] ?? '0').replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
    const due = asked(page, 'due');
    await guard(`[${width}] §۱۲۴ a question given a day is asked about on Home when it comes; «هنوز زود است» moves it on, and can be undone`, async () => {
      await whole(page); const before = await due.count();
      await nav(page, 'فکر');
      const row = page.locator('li[id^=thought-]', { hasText: 'سؤال' }).first();
      const id = await row.getAttribute('id');
      await row.getByRole('button', { name: 'کارهای بیشتر برای فکر' }).click();
      await page.getByRole('menuitem', { name: 'ویرایش', exact: true }).click();
      const dlg = page.getByRole('dialog'); const day = dlg.getByLabel('تاریخ بازبینی (اختیاری)');
      await day.fill('۱ آذر ۱۴۰۴'); await day.press('Tab');
      await dlg.getByRole('button', { name: 'ذخیره' }).click(); await dlg.waitFor({ state: 'detached' });
      assert.match(await page.locator(`#${id}`).innerText(), /بازبینی ۱ آذر ۱۴۰۴/);
      // the button above the list only takes rows away (§۱۲۵), and says how many it leaves; it speaks of the open thoughts alone
      const ids = () => page.locator('main li[id^=thought-]').evaluateAll((els) => els.map((e) => e.id));
      const all = new Set(await ids()); const only = page.getByTestId('thinking-due');
      const said = num(await only.innerText()); await only.click(); await settled(page);
      const left = await ids(); assert.ok(left.includes(id) && left.every((x) => all.has(x))); assert.equal(left.length, said);
      await only.click(); await settled(page); assert.deepEqual(new Set(await ids()), all);
      await nav(page, 'خانه');
      await whole(page); assert.equal(await due.count(), before + 1);
      const mine = due.locator(`#${id}`);
      await mine.getByRole('button', { name: 'هنوز زود است' }).click();
      await mine.waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'واگرد' }).first().click();
      await mine.waitFor();
      await nav(page, 'فکر'); await only.waitFor();
      const other = page.locator('main li[id^=thought-]').filter({ hasNotText: 'بازبینی' }).first(); const gone = page.locator(`#${await other.getAttribute('id')}`);
      await gone.getByRole('button', { name: 'کارهای بیشتر برای فکر' }).click(); await page.getByRole('menuitem', { name: 'کنار گذاشتن', exact: true }).click(); await gone.waitFor({ state: 'detached' });
      await page.getByTestId('thinking-to-closed').first().click(); await page.getByTestId('thinking-to-open').waitFor(); assert.equal(await only.count(), 0, 'the button for open thoughts stands above the closed ones');
    });
    await guard(`[${width}] §۱۲۴ Home's old output shows what changed, and is corrected there in the dialog of «خروجی‌ها»`, async () => {
      await nav(page, 'خانه'); await whole(page); const outs = asked(page, 'outputs');
      if (await outs.count() === 0) { await nav(page, 'خروجی‌ها'); await page.getByTestId('outputs-behind').click(); }
      const words = page.getByTestId('stale-words').first();
      await words.getByRole('button', { name: 'چه عوض شده؟' }).click();
      assert.ok(await words.getByText('حالا', { exact: true }).count() > 0 || await words.getByTestId('diff-merged').count() > 0, 'the text of before and of today is not shown');
      if (await outs.count() === 0) return;
      await page.getByTestId('waiting-output').first().getByRole('button', { name: 'ویرایش' }).click();
      const dlg = page.getByRole('dialog', { name: 'ویرایش خروجی' }); await dlg.waitFor();
      assert.ok(await dlg.getByTestId('edit-matches').count() === 1);
      await page.keyboard.press('Escape'); await dlg.waitFor({ state: 'detached' });
      assert.match(await page.locator('main h1').innerText(), /خانه/, 'she is still on Home');
    });
    await ctx.close();
    await fetch(`${BASE}/api/demo/reset`, { method: 'POST' });
  }

  step('§۵۳ ۹ · one page frame: every page header has the same two edges, centred in the main area');
  for (const width of [768, 1280, 1920]) {
    const { ctx, page } = await open(width);
    await sample(page);
    const edges = {};
    for (const [tab, view] of [['خانه'], ['یادداشت'], ['فکر'], ['مبنا', 'سند'], ['مبنا', 'ساختار'], ['خروجی‌ها']]) {
      await nav(page, tab); if (view) await radio(page, view);
      edges[tab + (view ?? '')] = await page.evaluate(() => { const f = document.querySelector('main h1').closest('.mb-page-frame').getBoundingClientRect(); const m = document.querySelector('main'); const cs = getComputedStyle(m); const mr = m.getBoundingClientRect(); return { l: Math.round(f.left), r: Math.round(f.right), gapL: Math.round(f.left - mr.left - parseFloat(cs.paddingLeft)), gapR: Math.round(mr.right - parseFloat(cs.paddingRight) - f.right) }; });
    }
    await guard(`[${width}] the same frame on Home, Thinking, Truth (document, structure) and Outputs, centred`, async () => {
      const all = Object.values(edges);
      for (const [k, e] of Object.entries(edges)) {
        assert.ok(Math.abs(e.l - all[0].l) <= 1 && Math.abs(e.r - all[0].r) <= 1, `${k}: ${e.l}..${e.r} vs ${all[0].l}..${all[0].r}`);
        assert.ok(Math.abs(e.gapL - e.gapR) <= 2, `${k} is not centred (${e.gapL} / ${e.gapR})`);
      }
    });
    await ctx.close();
  }

  await guard('[1360] a box that opens over the page does not move it, on a short page and a long one; and no letter after a half-space is lost', async () => {
    // with the window's real bar: Playwright hides it in Chromium
    const hidden = browser; browser = await launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
    const { ctx, page } = await open(1360, 1000);
    try {
      await sample(page); await nav(page, 'فکر');
      const edge = () => page.evaluate(() => Math.round(document.querySelector('main h1').getBoundingClientRect().right)); const seen = {};
      for (const view of ['فکر', 'یادداشت']) {
        await nav(page, view); seen[view] = await edge();
        await page.getByRole('button', { name: 'افزودن' }).first().click(); await page.getByRole('dialog').waitFor(); await settled(page); seen[`${view} + box`] = await edge();
        await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'hidden' });
      }
      assert.equal(new Set(Object.values(seen)).size, 1, JSON.stringify(seen));
      // every letter after a half-space is drawn: the word is as wide as its two halves (src/ui/fonts.css)
      const [word, halves] = await page.evaluate(() => { const wide = (t) => { const s = document.createElement('span'); s.style.cssText = 'position:absolute;font-size:100px;white-space:nowrap'; s.textContent = t; document.body.append(s); const w = s.getBoundingClientRect().width; s.remove(); return w; }; return [wide('می\u200cرود'), wide('می') + wide('رود')]; });
      assert.ok(Math.abs(word - halves) < 5, `«می‌رود» is ${word} wide, its halves ${halves}`);
    } finally { await browser.close(); browser = hidden; }
  });

  step('§۵۳ ۶–۷ · Structure, whole tree: the outline bar shows in a one-root space, at every width, and names the path');
  for (const width of [390, 768, 1280]) {
    const { ctx, page } = await open(width);
    await sample(page);
    await nav(page, 'مبنا'); await radio(page, 'ساختار');
    await guard(`[${width}] «فهرست / اکنون» is pinned over the whole structure`, async () => {
      await page.locator('[data-testid=structure-outline]').waitFor({ timeout: 3000 });
      await scrollTo(page, 2400);
      const t = await page.locator('[data-testid=structure-outline]').evaluate((e) => ({ top: e.getBoundingClientRect().top, text: e.textContent }));
      assert.ok(t.top < 140, `pinned near the top (top ${t.top})`);
      // a section at the top level IS its whole path (no «›»); a deeper one names its branch (sectionPath, ContextTreeDocView)
      assert.match(t.text, /اکنون: \S/, `«اکنون» names the section being read: ${t.text}`);
    });
    await guard(`[${width}] «فهرست» lists every depth`, async () => {
      await page.locator('[data-testid=structure-outline] button', { hasText: 'فهرست' }).click();
      const n = await page.getByRole('menuitem').count();
      const sections = await page.locator('section h3[id^=node-]').count();
      assert.equal(n, sections, `menu ${n} vs sections ${sections}`);
      await page.keyboard.press('Escape');
    });
    await ctx.close();
  }

  step('§۵۳ ۵ · Document outline: «اکنون» is the section being read (the upper part of the readable window), and stays in the outline\'s view');
  {
    // the goal, not today's formula: the lit section is one the reader is in — it covers a point in the upper half of the window
    // under the pinned bars (at the very end of the page, any section whose heading is on screen, so the last one can be reached)
    const { ctx, page } = await open(1280, 900);
    await sample(page);
    await nav(page, 'مبنا'); await radio(page, 'سند');
    // with no section chosen («بخش: همهٔ بخش‌ها») the document is the whole source of truth
    await page.locator('nav.doc-outline [aria-current=location]').waitFor(); await settled(page);
    for (const y of [1200, 2600, 4000]) {
      await scrollTo(page, y);
      await guard(`[1280 @${y}] the lit outline item is the section being read`, async () => {
        const read = () => page.evaluate(() => {
          const s = getComputedStyle(document.documentElement);
          const pinned = (parseFloat(s.getPropertyValue('--sticky-top')) || 0) + (parseFloat(s.getPropertyValue('--sticky-secondary')) || 0);
          const el = document.scrollingElement; const atEnd = el.scrollTop >= el.scrollHeight - innerHeight - 2;
          const nav = document.querySelector('nav.doc-outline'); const cur = nav.querySelector('[aria-current=location]');
          const ids = [...nav.querySelectorAll('a')].map((a) => a.getAttribute('href').slice(1));
          const i = ids.indexOf(cur.getAttribute('href').slice(1));
          const top = document.getElementById(ids[i])?.getBoundingClientRect().top ?? 0;
          const next = i + 1 < ids.length ? document.getElementById(ids[i + 1])?.getBoundingClientRect().top ?? Infinity : Infinity;
          const upper = pinned + (innerHeight - pinned) / 2;
          const reading = (top <= upper && next > pinned) || (atEnd && top < innerHeight);
          const n = nav.getBoundingClientRect(), c = cur.getBoundingClientRect();
          return { reading, at: `${ids[i]} ${Math.round(top)}..${Math.round(next)} (window ${Math.round(pinned)}..${Math.round(upper)})`, inView: c.top >= n.top - 1 && c.bottom <= n.bottom + 1 };
        });
        // the spy may take a frame or two after the scroll: wait for it, but never for a fixed time
        let r = await read();
        for (let k = 0; k < 10 && !r.reading; k++) { await settled(page); r = await read(); }
        assert.ok(r.reading, `the lit section is not the one being read: ${r.at}`);
        assert.ok(r.inView, 'the lit item is visible inside the outline');
      });
    }
    await ctx.close();
  }

  step('§۵۳ ۸ · Canvas full screen on a phone: one row at the top with a named way out');
  for (const [w, h] of [[390, 844], [844, 390]]) {
    const { ctx, page } = await open(w, h);
    await sample(page);
    await nav(page, 'مبنا'); await radio(page, 'نمای کلی');
    const root = page.locator('[data-testid=canvas-root]');
    await root.waitFor();
    await page.locator('#canvas-fs').evaluate((b) => b.click());
    await page.waitForFunction((el) => el.getAttribute('data-fullscreen') === 'true', await root.elementHandle()); await settled(page);
    await guard(`[${w}×${h}] the bar is one row at the top, the board fits the window, and «بستن» leaves`, async () => {
      const r = await page.locator('[data-testid=canvas-toolbar]').evaluate((e) => { const b = e.getBoundingClientRect(); return { top: b.top, h: b.height }; });
      assert.ok(r.top < 24 && r.h <= 56, `bar at ${r.top}, ${r.h}px tall`);
      assert.equal((await page.locator('#canvas-fs').innerText()).trim(), 'بستن');
      const st = await page.locator('[data-testid=canvas-stage]').evaluate((e) => e.getBoundingClientRect().bottom);
      assert.ok(st <= h + 1, `the board ends at ${Math.round(st)}px, below the ${h}px window: part of it is unreachable`);
      await page.locator('#canvas-fs').click();
      await page.waitForFunction((el) => el.getAttribute('data-fullscreen') === 'false', await root.elementHandle(), { timeout: 3000 });
    });
    await ctx.close();
  }

  step('1B-2.3 · the phone\'s back leaves the canvas full screen first, not the page');
  {
    const { ctx, page } = await open(390, 844);
    await sample(page);
    await nav(page, 'مبنا'); await radio(page, 'نمای کلی');
    const root = page.locator('[data-testid=canvas-root]');
    await root.waitFor();
    await guard('[390] back closes the full screen and stays on the canvas; «بستن» leaves no extra step', async () => {
      const before = await page.evaluate(() => history.length);
      await page.locator('#canvas-fs').evaluate((b) => b.click());
      await page.waitForFunction((el) => el.getAttribute('data-fullscreen') === 'true', await root.elementHandle());
      await page.goBack();
      await page.waitForFunction((el) => el.getAttribute('data-fullscreen') === 'false', await root.elementHandle(), { timeout: 3000 });
      assert.ok(await root.isVisible(), 'back left the canvas view');
      await page.locator('#canvas-fs').evaluate((b) => b.click());
      await page.waitForFunction((el) => el.getAttribute('data-fullscreen') === 'true', await root.elementHandle());
      await page.locator('#canvas-fs').click();
      await page.waitForFunction((el) => el.getAttribute('data-fullscreen') === 'false', await root.elementHandle(), { timeout: 3000 });
      await page.waitForFunction(() => !history.state?.canvasFs, null, { timeout: 3000 });
      assert.ok((await page.evaluate(() => history.length)) <= before + 1, 'each visit to the full screen must not pile up a step');
    });
    await ctx.close();
  }

  step('2C-6.6 · the phone\'s back closes the open dialog first, not the page (platform standard)');
  {
    const { ctx, page } = await open(390, 844);
    await sample(page);
    await nav(page, 'مبنا');
    const dlg = page.getByRole('dialog', { name: 'قالب‌های بخش' });
    const openIt = async () => { await page.getByRole('button', { name: 'کارهای دیگر مبنا' }).click(); await page.getByRole('menuitem', { name: 'قالب‌های بخش' }).click(); await dlg.waitFor({ timeout: 3000 }); };
    await guard('[390] back closes the dialog and stays on the page; × leaves no extra step', async () => {
      const url = page.url();
      const before = await page.evaluate(() => history.length);
      await openIt();
      await page.goBack();
      await dlg.waitFor({ state: 'detached', timeout: 3000 });
      assert.equal(page.url(), url, 'back left the page');
      assert.ok(await page.getByRole('button', { name: 'کارهای دیگر مبنا' }).isVisible(), 'back left «حقیقت»');
      await openIt();
      await dlg.getByRole('button', { name: 'بستن' }).first().click();
      await dlg.waitFor({ state: 'detached', timeout: 3000 });
      await page.waitForFunction(() => !history.state?.mbOverlay, null, { timeout: 3000 });
      assert.ok((await page.evaluate(() => history.length)) <= before + 1, 'each dialog must not pile up a step');
    });
    await guard('[390] back from a page goes to «خانه», however many pages she went through', async () => {
      const here = (n) => page.waitForFunction((t) => (document.querySelector('.mb-bottomnav [aria-current=page]')?.textContent ?? '').includes(t), n, { timeout: 3000 });
      const go = async (n) => { await page.locator('.mb-bottomnav button', { hasText: n }).click(); await here(n); };
      await go('خانه');
      const before = await page.evaluate(() => history.length);
      await go('فکر'); await go('خروجی'); await go('مبنا');
      assert.ok((await page.evaluate(() => history.length)) <= before + 1, 'each page must not pile up a step');
      await page.goBack(); await here('خانه');
    });
    await ctx.close();
  }

  step('§۱۷۷ · inside «سند», choosing a section (the «بخش» control; the document has no tabs of its own since 93ce84c) narrows the reading only: she is still in «مبنا»');
  {
    const { ctx, page } = await open(1280);
    await sample(page);
    await nav(page, 'مبنا');
    await radio(page, 'سند');
    await guard('[1280] a section chosen to read is no section\'s page: the address is that of «مبنا», and it is gone when she comes back by the bar', async () => {
      const way = page.getByRole('button', { name: /^بخش: / }); const all = await way.getAttribute('aria-label') ?? await way.textContent(); await way.click();
      const target = page.locator('[role=treeitem][aria-selected=false][data-value]:not([data-value=""])').first(); await target.waitFor();
      const heads = () => page.locator('main').innerText().then((t) => t.length); const whole = await heads();
      await target.click(); await page.waitForFunction((n) => document.querySelector('main').innerText.length < n, whole, { timeout: 5000 });
      assert.ok((await page.locator('main h1').first().textContent()).startsWith('مبنا:')); assert.ok(!(await page.evaluate(() => location.hash)).includes('node='), 'the address says she is in a section');
      await nav(page, 'خانه'); await nav(page, 'مبنا'); await radio(page, 'سند'); assert.equal(await way.getAttribute('aria-label') ?? await way.textContent(), all, 'the section stayed on «مبنا»');
    });
    await ctx.close();
  }

  step('§۵۳ ۲ · an edit that loses to another tab keeps her text (409)');
  {
    const a = await open(1280); await sample(a.page);
    // a second tab of the same browser: the same person, the same space
    const bp = await a.ctx.newPage(); await bp.goto(BASE, { waitUntil: 'networkidle' }); await bp.getByText(/^خانه: /).waitFor();
    if (!(await bp.getByText('خانه: قهوهٔ تخصصی آنلاین').count())) { await bp.getByRole('button', { name: /^فضا: / }).first().click(); await bp.getByRole('menuitem', { name: /قهوهٔ تخصصی آنلاین/ }).first().click(); await bp.getByText('خانه: قهوهٔ تخصصی آنلاین').waitFor(); }
    for (const p of [a.page, bp]) { await nav(p, 'مبنا'); await radio(p, 'ساختار'); await p.getByRole('button', { name: /لحن پاسخ به مشتری/ }).first().click(); await beginEdit(p); }
    await a.page.locator('#context-content').fill('متن تب اول');
    await a.page.locator('button[form=context-detail-form]').click();
    await a.page.getByRole('dialog').waitFor({ state: 'detached', timeout: 5000 });
    await bp.locator('#context-content').fill('متن تب دوم که نباید گم شود');
    // if this one is ever red, the test's own typing did not arrive; if only the guard below is, the product lost her words
    await guard('the second tab\'s words are in the box before it is saved', async () => assert.equal(await bp.locator('#context-content').inputValue(), 'متن تب دوم که نباید گم شود'));
    await bp.locator('button[form=context-detail-form]').click();
    await guard('the second tab\'s dialog stays open with its text and says so', async () => {
      await bp.getByText('ذخیره نشد؛ متن تو همین‌جا مانده است').waitFor({ timeout: 5000 });
      const kept = await bp.locator('#context-content').inputValue(); assert.equal(kept, 'متن تب دوم که نباید گم شود', `the box holds «${kept.slice(0, 40)}»`);
    });
    await a.ctx.close();
  }

  step('§۱۵۹ · words written while an answer is on its way are never taken and then dropped (goal: what the box accepts is kept)');
  {
    const { ctx, page } = await open(1280); await sample(page); await nav(page, 'مبنا'); await radio(page, 'ساختار');
    const box = page.locator('#context-content'), row = (name) => page.getByRole('button', { name }).first();
    const ACT = /\/api\/workspaces\/[^/]+\/(objects|together)/, act = (r) => ACT.test(r.url()) && r.request().method() !== 'GET';
    const slow = (answer) => { let left = 1; return page.route(ACT, async (r) => { if (r.request().method() === 'GET' || left-- <= 0) return r.fallback(); await wait(1500); return answer ? answer(r) : r.continue(); }); };
    const newer = (r) => r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: { code: 'conflict', message: 'این مورد جای دیگری عوض شده است (آزمون)' } }) });
    await guard('written after «ذخیره» while the line is slow: the stored text is all that the box ever held', async () => {
      await row(/لحن پاسخ به مشتری/).click(); await beginEdit(page); await box.fill('متن پیش از ذخیره');
      const sent = page.waitForResponse(act, { timeout: 8000 }).then((r) => r.text(), () => ''); await slow();
      await page.locator('button[form=context-detail-form]').click(); await box.focus(); await page.keyboard.type(' و ادامه', { delay: 20 });
      const held = await box.inputValue(), stored = await sent;
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 5000 }); await page.unrouteAll();
      assert.ok(stored.includes(JSON.stringify(held)), `the box took words that were not stored, and closed over them: «${held}»`);
    });
    await guard('a decision that comes back «newer elsewhere» does not put another text over words written meanwhile', async () => {
      await row(/لحن پاسخ به مشتری/).click(); await beginEdit(page); await slow(newer);
      const was = await box.inputValue(); await page.getByRole('dialog').getByRole('button', { name: 'رد کردن' }).click(); await box.focus(); await page.keyboard.type('نوشتهٔ میان راه', { delay: 20 });
      const held = await box.inputValue(); await page.getByText('جای دیگری عوض شده است (آزمون)').first().waitFor({ timeout: 5000 }); await settled(page); await page.unrouteAll();
      assert.ok(held === was || (await box.inputValue()).includes('نوشتهٔ میان راه'), 'the words she wrote gave way to the stored text');
    });
    await guard('an answer that comes after the form was left does not close or change the next form', async () => {
      if (await page.getByRole('dialog').count()) { await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' }); }
      await row(/لحن پاسخ به مشتری/).click(); await beginEdit(page); await box.fill('متن فرم اول'); await slow();
      const sent = page.waitForResponse(act, { timeout: 8000 });
      await page.locator('button[form=context-detail-form]').click(); await page.keyboard.press('Escape'); await page.getByRole('button', { name: 'دور ریختن' }).click(); await page.getByRole('dialog').waitFor({ state: 'detached' });
      await page.locator('main .mb-items-host [class*=mb-card]').filter({ hasNotText: 'لحن پاسخ به مشتری' }).first().click(); await beginEdit(page); await box.fill('متن فرم دوم'); await sent; await wait(600); await page.unrouteAll();
      assert.equal(await box.count() ? await box.inputValue() : '(closed)', 'متن فرم دوم');
    });
    await guard('while it waits the box keeps the focus and its look; an answer that never comes sets the form free, with the words in it', async () => {
      if (await page.getByRole('dialog').count()) { await page.keyboard.press('Escape'); await page.getByRole('button', { name: 'دور ریختن' }).click(); await page.getByRole('dialog').waitFor({ state: 'detached' }); }
      await row(/لحن پاسخ به مشتری/).click(); await beginEdit(page); await box.fill('متنی که جوابش نمی‌آید'); await box.focus();
      const look = () => box.evaluate((e) => { const c = getComputedStyle(e); return [document.activeElement === e, e.selectionStart, c.backgroundColor, c.borderColor, c.color, e.offsetHeight].join(); });
      await wait(400); const was = await look(); await page.route(ACT, (r) => (r.request().method() === 'GET' ? r.fallback() : undefined)); // held for good
      await page.clock.install(); await page.keyboard.press('Control+Enter'); await page.waitForFunction(() => document.querySelector('#context-content').readOnly, null, { timeout: 3000 });
      await page.clock.runFor(1000); await page.getByRole('status').filter({ hasText: 'در انتظار جواب سرور' }).waitFor({ state: 'attached', timeout: 3000 }); assert.equal(await look(), was, 'the box moved, lost the focus or changed its look');
      for (let i = 0; i < 30 && await box.evaluate((e) => e.readOnly); i++) { await page.clock.runFor(10_000); await wait(60); }
      assert.equal(await box.evaluate((e) => e.readOnly), false, 'the form is still locked after five minutes'); assert.equal(await box.inputValue(), 'متنی که جوابش نمی‌آید');
      await page.getByText('معلوم نیست ذخیره شد').first().waitFor({ timeout: 5000 }); await page.clock.resume(); await page.unrouteAll({ behavior: 'ignoreErrors' });
    });
    await guard('a key that lands in the very moment after «ذخیره»: the box is still by then, in a note and in a form, and the answer closes it', async () => {
      if (await page.getByRole('dialog').count()) { await page.keyboard.press('Escape'); await page.getByRole('button', { name: 'دور ریختن' }).click(); await page.getByRole('dialog').waitFor({ state: 'detached' }); }
      // the press and the key in one go: between them only what the page does before it lets the next event in
      const pressAndType = (button, field) => button.evaluate(async (b, f) => { f.focus(); b.click(); for (let i = 0; i < 20; i++) await Promise.resolve(); const was = f.value; document.execCommand('insertText', false, ' و'); return f.value === was; }, field);
      await nav(page, 'یادداشت'); const notes = page.getByTestId('notes-list');
      await addNote(page, 'کلید دیررس');
      await notes.locator('li').filter({ hasText: 'کلید دیررس' }).first().locator('[role=button]').click(); const w = noteWindow(page); await w.getByRole('button', { name: 'ویرایش یادداشت' }).click();
      const field = w.getByRole('textbox', { name: 'ویرایش یادداشت' }); await field.fill('کلید دیررس، دوباره');
      const still = await pressAndType(w.getByRole('button', { name: 'ذخیره', exact: true }), await field.elementHandle());
      await field.waitFor({ state: 'detached', timeout: 5000 }); await closeNote(page); assert.ok(still, 'the note took a key after the press');
      await nav(page, 'مبنا'); await radio(page, 'ساختار'); await row(/لحن پاسخ به مشتری/).click(); await beginEdit(page); await box.fill('کلید دیررس در فرم'); await settled(page);
      assert.ok(await pressAndType(page.locator('button[form=context-detail-form]'), await box.elementHandle()), 'the form took a key after the press'); await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 5000 });
    });
    await guard('a note edited in its own place: the same, and the answer does not close another note she opened meanwhile', async () => {
      if (await page.getByRole('dialog').count()) { await page.keyboard.press('Escape'); await page.getByRole('button', { name: 'دور ریختن' }).click(); await page.getByRole('dialog').waitFor({ state: 'detached' }); }
      await nav(page, 'یادداشت'); const notes = page.getByTestId('notes-list');
      for (const n of ['یک', 'دو']) { await addNote(page, `کند ${n}`); }
      const row = (n) => notes.locator('li').filter({ hasText: `کند ${n}` }).first(), w = noteWindow(page), field = w.getByRole('textbox', { name: 'ویرایش یادداشت' });
      const late = () => { let left = 1; return page.route(/\/api\/workspaces\/[^/]+\/notes\//, async (r) => { if (r.request().method() === 'GET' || left-- <= 0) return r.fallback(); await wait(1500); return r.continue(); }); };
      const press = async () => { const answered = page.waitForResponse((r) => /\/notes\//.test(r.url()) && r.request().method() !== 'GET', { timeout: 8000 }); await w.getByRole('button', { name: 'ذخیره', exact: true }).click(); return { answered }; };
      const edit = async () => w.getByRole('button', { name: 'ویرایش یادداشت' }).click();
      await openNote(page, row('یک')); await edit(); await field.fill('کند یک، دوباره'); await late();
      const first = await press(); await field.focus(); await page.keyboard.type(' و ادامه', { delay: 20 }); const held = await field.inputValue();
      const stored = await (await first.answered).text(); await field.waitFor({ state: 'detached', timeout: 5000 }); await page.unrouteAll();
      assert.ok(stored.includes(JSON.stringify(held)), `the box took words that were not stored: «${held}»`);
      await edit(); await field.fill('کند یک، سوم'); await late();
      // left while the answer is on its way: the window asks once, and the answer finds another note open
      const second = await press(); await page.keyboard.press('Escape'); const ask = page.getByRole('alertdialog').getByRole('button', { name: 'دور ریختن' }); if (await ask.waitFor({ timeout: 600 }).then(() => true, () => false)) await ask.click(); await w.waitFor({ state: 'detached' }); await openNote(page, row('دو')); await edit(); await field.fill('نوشتهٔ یادداشت دوم'); await second.answered; await wait(500); await page.unrouteAll();
      assert.equal(await field.count() ? await field.inputValue() : '(closed)', 'نوشتهٔ یادداشت دوم');
    });
    await ctx.close();
  }

  step('§۱۷۰ · a page chosen in the very moment a window closes: the next «خانه» goes to «خانه», and back closes what is open');
  for (const width of [390, 1280]) await guard(`[${width}] close a window and press «خانه» at once, go to «مبنا», press «خانه»`, async () => {
    const { ctx, page } = await open(width);
    try {
      await sample(page); await nav(page, 'مبنا'); const depth = await page.evaluate(() => history.length);
      const item = page.locator('main .mb-items-host [class*=mb-card]').first(); await item.click(); await page.getByRole('dialog').waitFor();
      await page.evaluate(() => new Promise((done) => {
        document.querySelector('[role=dialog] button[aria-label="بستن"]').click();
        const look = () => { if (document.querySelector('.mb-dialog-layer:not([data-state=closed])')) return setTimeout(look); [...document.querySelectorAll('nav button')].find((b) => b.textContent.includes('خانه') && b.offsetParent).click(); done(); }; look();
      }));
      await page.waitForFunction(() => document.querySelector('main h1')?.textContent.startsWith('خانه:')); await wait(300);
      await nav(page, 'مبنا'); await nav(page, 'خانه'); await wait(500);
      assert.ok((await page.locator('main h1').textContent()).startsWith('خانه:'), '«خانه» bounced to another page');
      await nav(page, 'مبنا'); await item.click(); await page.getByRole('dialog').waitFor(); await page.goBack(); await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 5000 });
      assert.ok((await page.locator('main h1').textContent()).startsWith('مبنا:'), 'back left the page instead of closing the window'); assert.ok(await page.evaluate(() => history.length) <= depth + 1, 'stale steps were left behind');
    } finally { await ctx.close(); }
  });

  step('§۱۷۱ · «ثبت پشت‌سرهم»: the next one can be written the moment one is sent, and what is not stored stays by the box');
  for (const width of [390, 1280]) await guard(`[${width}] on a slow line; refused while the next is being written; three when the line is gone; no answer; left before the answer`, async () => {
    const { ctx, page } = await open(width);
    try {
      await sample(page); await nav(page, 'فکر'); const NOTES = /\/api\/workspaces\/[^/]+\/notes$/, sent = [];
      const refuse = (r) => r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { code: 'bad', message: 'متن پذیرفته نشد (آزمون)' } }) });
      const line = (answer) => page.route(NOTES, async (r) => { const { content } = r.request().postDataJSON(); await wait(1200); const other = answer?.(content); if (other) return other(r); sent.push(content); return r.continue(); });
      const add = () => (width < 768 ? page.getByTestId('quick-capture-fab') : page.getByRole('button', { name: 'افزودن' }).first()).click();
      const box = page.getByLabel('چه چیزی به ذهنت رسید؟'), dialog = page.getByRole('dialog'), press = () => dialog.getByRole('button', { name: /^افزودن فکر/ }).click();
      const alert = dialog.getByRole('alert'), rows = dialog.getByTestId('unsent-add'), again = dialog.getByRole('button', { name: 'دوباره', exact: true }), back = dialog.getByRole('button', { name: 'برگرداندن به کادر' });
      const toasts = () => page.locator('.mb-toast-stack .mb-toast:not([data-state=closed])').count();
      await add(); await box.waitFor(); await dialog.getByRole('checkbox', { name: 'ثبت پشت‌سرهم' }).click();
      await line(); await box.fill('پشت‌سرهم یک'); await press(); await page.keyboard.type('پشت‌سرهم دو', { delay: 15 });
      assert.equal(await box.inputValue(), 'پشت‌سرهم دو', 'keys pressed right after «افزودن» went nowhere'); await press();
      await dialog.getByText('۲ مورد ثبت شد.').waitFor({ timeout: 8000 }); assert.equal(sent.length, 2); await page.unrouteAll(); const quiet = await toasts();
      // refused: the reason stands by the box and nowhere else; the words begun since are not touched, and the old ones cannot go over them
      await line((t) => t.includes('سه') && refuse); await box.fill('پشت‌سرهم سه'); await press(); await page.keyboard.type('پشت‌سرهم چهار', { delay: 15 });
      await alert.getByText('این فکر ثبت نشد').waitFor({ timeout: 5000 }); await alert.getByText('متن پذیرفته نشد (آزمون)').waitFor(); assert.equal(await toasts(), quiet, 'the same thing is said twice');
      assert.equal(await rows.textContent(), '«پشت‌سرهم سه»'); assert.equal(await box.inputValue(), 'پشت‌سرهم چهار', 'the words begun since were touched'); assert.equal(await back.count(), 0, 'a text could be put over another');
      assert.equal(await again.count(), 0, '«دوباره» for words that are refused every time'); await alert.getByText('اول نوشتهٔ کادر را ثبت یا پاک کن').waitFor();
      await box.fill(''); await back.click(); assert.equal(await box.inputValue(), 'پشت‌سرهم سه'); assert.equal(await alert.count(), 0); await page.unrouteAll();
      // the line is gone for a while: one place for all, one press for all
      await ctx.setOffline(true); for (const t of ['زنگ به علی', 'خرید دانهٔ تازه', 'قرار با حسابدار برای آخر ماه']) { await box.fill(t); await press(); }
      await alert.getByText('۳ فکر ثبت نشد').waitFor({ timeout: 8000 }); assert.equal(await alert.count(), 1); assert.equal(await rows.count(), 3); assert.equal(await again.count(), 1);
      await ctx.setOffline(false); await again.click(); await alert.waitFor({ state: 'detached', timeout: 8000 }); await dialog.getByText('۵ مورد ثبت شد.').waitFor();
      // a thought and a note wait in the one box; words taken back come with their own kind (§۱۷۸)
      const kind = kindOf(dialog);
      await line(() => refuse); await box.fill('فکرِ مانده'); await press(); await kind.pick('یادداشت'); const noteBox = page.getByLabel('متن یادداشت');
      await noteBox.fill('یادداشتِ مانده'); await dialog.getByRole('button', { name: 'افزودن یادداشت' }).click(); await alert.getByText('۲ نوشته ثبت نشد').waitFor({ timeout: 8000 });
      await kind.pick('فکر'); await back.nth(1).click(); assert.equal(await noteBox.inputValue(), 'یادداشتِ مانده'); assert.equal(await kind.on('یادداشت'), true, 'a note came back as a thought');
      await noteBox.fill(''); await back.click(); assert.equal(await box.inputValue(), 'فکرِ مانده'); assert.equal(await kind.on('فکر'), true, 'a thought came back as a note'); await page.unrouteAll();
      // no answer is not a refusal
      await line(() => (r) => r.abort()); await box.fill('بی‌جواب'); await press(); await alert.getByText('معلوم نیست این فکر ثبت شد یا نه').waitFor({ timeout: 8000 });
      assert.equal(await alert.getByText('ثبت نشد').count(), 0, 'said as not stored, with no answer to say it from'); assert.equal(await back.count(), 0);
      await page.unrouteAll(); await again.click(); await alert.waitFor({ state: 'detached', timeout: 8000 });
      // left before the answer: said where she is, with the way back to it
      await line(() => refuse); await box.fill('پیش از رفتن'); await press(); await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' });
      await page.getByText('در «افزودن» مانده است').first().waitFor({ timeout: 6000 }); await page.unrouteAll(); await page.getByRole('button', { name: 'دیدن', exact: true }).last().click();
      await rows.waitFor(); assert.equal(await rows.textContent(), '«پیش از رفتن»'); await back.click(); assert.equal(await box.inputValue(), 'پیش از رفتن');
    } finally { await ctx.setOffline(false); await page.unrouteAll({ behavior: 'ignoreErrors' }); await ctx.close(); }
  });

  step('§۵۳ ۱۱ · a saved template has a way back');
  {
    const { ctx, page } = await open(1280); await sample(page);
    await nav(page, 'مبنا');
    await guard('Truth ⋯ opens «قالب‌های بخش»', async () => {
      await page.getByRole('button', { name: 'کارهای دیگر مبنا' }).click();
      await page.getByRole('menuitem', { name: 'قالب‌های بخش' }).click();
      await page.getByRole('dialog', { name: 'قالب‌های بخش' }).waitFor({ timeout: 3000 });
    });
    await ctx.close();
  }

  step('§۵۴ ۱۳ · the scrubber: one part per MAIN section (goal: a calm line that says «section k of n»), nothing after the content');
  {
    const { ctx, page } = await open(390); await sample(page);
    await nav(page, 'مبنا'); await radio(page, 'ساختار');
    await guard('[390] structure: parts = main sections', async () => {
      await page.locator('[data-testid=section-scrubber]').waitFor({ timeout: 3000 });
      const parts = await page.locator('[data-testid=section-scrubber] [data-part]').count();
      const main = await page.locator('[data-testid=section-scrubber]').getAttribute('aria-valuemax');
      const menuMain = await page.evaluate(() => document.querySelectorAll('#structure-tree > section, #structure-tree > * > section').length);
      assert.equal(String(parts), main);
      assert.ok(parts > 0 && parts <= Math.max(menuMain, 12), `${parts} parts`);
    });
    await ctx.close();
  }

  step('§۵۴ ۱۴ · the files list is an occasional task: opened from «⋯ › فایل‌ها», never a tail under the page');
  {
    const { ctx, page } = await open(1280); await sample(page);
    await nav(page, 'مبنا');
    await guard('no files list on the page; ⋯ › فایل‌ها opens it beside the page', async () => {
      assert.equal(await page.locator('main #source-files').count(), 0);
      await page.getByRole('button', { name: 'کارهای دیگر مبنا' }).click();
      const item = page.getByRole('menuitem', { name: /^فایل‌ها/ });
      if (await item.count()) { await item.click(); await page.getByRole('dialog', { name: /فایل‌ها/ }).waitFor({ timeout: 3000 }); }
      else await page.keyboard.press('Escape');
    });
    await ctx.close();
  }

  step('§۵۴ ۱۵ · selecting thoughts is not a mode: one tick shows what can be done with them');
  for (const width of [390, 1280]) {
    const { ctx, page } = await open(width); await sample(page);
    await nav(page, 'فکر');
    await guard(`[${width}] a tick on an open thought shows the actions, and «لغو انتخاب» clears`, async () => {
      const box = page.getByRole('checkbox', { name: /^انتخاب فکر/ }).first();
      const hit = await box.evaluate((b) => { const r = b.closest('label').getBoundingClientRect(); return Math.round(Math.min(r.width, r.height) * 64) / 64; });
      // (read in the browser's own layout step, 1/64px: a 32px box at a fractional offset measured 31.99998 and went red)
      // the floor is the context's own touch target (tokens: 44 on touch/coarse, 32 with a fine pointer, Fluent/GitHub): a phone is held to 44
      const floor = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--touch-target-min')));
      assert.ok(floor === 44 || width >= 768, `[${width}] a phone's touch target is ${floor}px, not 44`);
      // layout is in 1/64 px: a box laid out at 32 can measure 31.99998 at a fractional offset, so compare in layout units
      assert.ok(Math.round(hit * 64) >= floor * 64, `the box's hit area is ${hit}px, under the ${floor}px touch floor`);
      await box.evaluate((b) => b.click());
      await page.getByLabel('کار با فکرهای انتخاب‌شده').waitFor({ timeout: 2000 });
      // «درخواست برای ابزار دیگر» is on the bar itself (it was under ⋯), and so is «کنار گذاشتن»; the bar is one row, on a phone two (the acts in one of them), with nothing cut (§۱۷۵)
      const bar = page.getByLabel('کار با فکرهای انتخاب‌شده');
      assert.ok(await bar.getByRole('button', { name: 'درخواست برای ابزار دیگر' }).isEnabled(), 'the request for another tool is on the bar and works with one thought');
      const fit = await bar.evaluate((el) => { const bs = [...el.querySelectorAll('button')].map((x) => x.getBoundingClientRect()); return { rows: new Set(bs.map((r) => Math.round(r.top))).size, over: el.scrollWidth - el.clientWidth }; });
      assert.ok(fit.rows === (width < 768 ? 2 : 1) && fit.over <= 1, `[${width}] the selection bar is ${fit.rows} rows, ${fit.over}px over`);
      await page.getByRole('button', { name: 'لغو انتخاب' }).click();
      assert.equal(await page.getByLabel('کار با فکرهای انتخاب‌شده').count(), 0);
    });
    await ctx.close();
  }

  await guard('§۱۷۵ · several thoughts are set aside in one press and one «واگرد» brings all of them back; an assumption she works on holds the act and says why', async () => {
    for (const width of [390, 1280]) {
      const { ctx, page } = await open(width);
      try {
        await sample(page); await nav(page, 'فکر'); const id = Date.now(); const rows = (on) => page.locator('main li[data-knowledge]').filter({ hasText: `فکر گروهی` }).filter({ hasText: `${id}` }).filter(on ? { has: page.locator('input:checked') } : {});
        await page.evaluate(async (id) => {
          const headers = { 'Content-Type': 'application/json', 'x-mabda-user': localStorage.getItem('mabda_user_id') };
          const w = (await (await fetch('/api/workspaces', { headers })).json()).workspaces.find((x) => x.name === 'قهوهٔ تخصصی آنلاین');
          const node = (await (await fetch(`/api/workspaces/${w.id}/state`, { headers })).json()).nodes.find((n) => !n.parentId).id;
          for (let i = 1; i <= 3; i++) await fetch(`/api/workspaces/${w.id}/notes`, { method: 'POST', headers, body: JSON.stringify({ nodeId: node, content: `${i === 3 ? '[فرض]' : '[ایده]'} فکر گروهی ${i} ${id}` }) });
        }, id);
        await page.reload({ waitUntil: 'networkidle' }); await nav(page, 'فکر');
        const bar = page.getByLabel('کار با فکرهای انتخاب‌شده'); const act = bar.getByRole('button', { name: 'کنار گذاشتن', exact: true });
        const pick = async (i) => rows().filter({ hasText: `فکر گروهی ${i} ` }).locator('.think-pick input').evaluate((b) => b.click());
        for (const i of [1, 2, 3]) await pick(i);
        await act.click(); await page.locator('.mb-toast').getByText('۳ فکر کنار گذاشته شد؛ در «فکرهای بسته» می‌مانند.').waitFor(); assert.equal(await rows().count(), 0); assert.equal(await bar.count(), 0, 'the bar stayed with nothing picked');
        await page.locator('.mb-toast').getByRole('button', { name: 'واگرد' }).last().click(); await rows().nth(2).waitFor(); assert.equal(await rows().count(), 3);
        await rows().filter({ hasText: 'فکر گروهی 3 ' }).getByRole('button', { name: 'رویش کار می‌کنم' }).click(); const d = page.getByRole('dialog');
        if (await d.waitFor({ timeout: 1500 }).then(() => true, () => false)) await d.locator('.mb-dialog__foot .mb-btn--primary').click();
        await rows().filter({ hasText: 'فکر گروهی 3 ' }).filter({ hasText: 'رویش کار می‌کنم' }).getByRole('button', { name: /بازبینی/ }).waitFor();
        await pick(2); assert.ok(await act.isEnabled()); await pick(3); assert.ok(await act.isDisabled()); assert.match(await bar.innerText(), /با بازبینی‌اش بسته می‌شود/);
      } finally { await ctx.close(); }
    }
  });

  step('Context Replay (the product\'s core loop) · an output whose truth changes says «قدیمی»');
  {
    // the goal only: after a truth an output was built from changes, the outputs page counts that output as not up to date. How it
    // is shown (a tab, a badge) is free; which output and truth are picked comes from the data, not from fixed ids.
    const { ctx, page } = await open(1280); await sample(page);
    const staleCount = async () => {
      await nav(page, 'خروجی‌ها');
      const t = page.getByTestId('outputs-behind'); // the tab's own line, «N خروجی قدیمی شده» (§۱۰۹)
      if (!(await t.count())) return 0;
      return Number((await t.first().innerText()).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/\D/g, ''));
    };
    await guard('editing a truth an up-to-date output used makes one more output «قدیمی»', async () => {
      const before = await staleCount();
      const edited = await page.evaluate(async () => {
        const headers = { 'Content-Type': 'application/json', 'x-mabda-user': localStorage.getItem('mabda_user_id') };
        const get = async (u) => (await fetch(`/api${u}`, { headers })).json();
        const ws = (await get('/workspaces')).workspaces.find((w) => w.name === 'قهوهٔ تخصصی آنلاین');
        const st = await get(`/workspaces/${ws.id}/state`);
        const stale = new Set(st.stale.map((x) => x.deliverableId));
        for (const d of st.deliverables) {
          if (d.archivedAt || stale.has(d.id)) continue;
          const u = (d.usedContext ?? []).find((r) => st.objects.some((o) => o.id === r.id && o.version === r.version && o.status === 'Confirmed'));
          if (!u) continue;
          const o = st.objects.find((x) => x.id === u.id);
          const r = await fetch(`/api/workspaces/${ws.id}/objects/${o.id}`, { method: 'PATCH', headers, body: JSON.stringify({ content: `${o.content}\n(بازبینی نگهبان)` }) });
          return r.ok ? o.title : `PATCH ${r.status}`;
        }
        return 'no up-to-date output with a confirmed truth in the sample';
      });
      assert.ok(!/^(PATCH|no )/.test(edited), edited);
      // a fresh load reads the server again (and may open another space first: go back to the sample without rebuilding it)
      // (a reload keeps the page she was on: the tab lives in the history entry, so wait for any page's title, not Home's)
      await page.reload({ waitUntil: 'networkidle' }); await page.waitForFunction(() => /: /.test(document.querySelector('main h1')?.textContent ?? ''));
      if (!(await page.evaluate(() => document.querySelector('main h1')?.textContent.includes('قهوهٔ تخصصی آنلاین')))) { await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: /قهوهٔ تخصصی آنلاین/ }).first().click(); await page.waitForFunction(() => document.querySelector('main h1')?.textContent.includes('قهوهٔ تخصصی آنلاین')); }
      const after = await staleCount();
      assert.ok(after > before, `«${edited}» changed, but the outputs page still counts ${after} (was ${before})`);
    });
    await ctx.close();
  }

  step('§۵۵ ۶ · an unsent quick-capture draft belongs to its space: it never shows up in another, and waits in its own');
  {
    const { ctx, page } = await open(1280); await sample(page);
    const goTo = async (name) => {
      await page.getByRole('button', { name: /^فضا: / }).first().click();
      await page.getByRole('menuitem', { name: new RegExp(name) }).first().click();
      await page.getByText(`خانه: ${name}`).waitFor(); await page.waitForLoadState('networkidle'); await settled(page);
    };
    const capture = async () => { await page.keyboard.press('Control+KeyJ'); const t = page.getByRole('dialog').locator('textarea').first(); await t.waitFor(); return t; };
    // Ctrl+J again closes it (the draft stays: closing never loses it)
    const close = async () => { await page.keyboard.press('Control+KeyJ'); await page.getByRole('dialog').waitFor({ state: 'detached' }); };
    await guard('a draft typed in the sample is not in another space, and is back in the sample', async () => {
      const other = await page.evaluate(async () => {
        const headers = { 'x-mabda-user': localStorage.getItem('mabda_user_id') };
        return (await (await fetch('/api/workspaces', { headers })).json()).workspaces.map((w) => w.name).find((n) => n !== 'قهوهٔ تخصصی آنلاین');
      });
      assert.ok(other, 'needs a second space');
      const draft = 'فکر نیمه‌کارهٔ فضای نمونه';
      await (await capture()).fill(draft); await close();
      await goTo(other);
      assert.equal(await (await capture()).inputValue(), '', `the sample's draft showed up in «${other}»`);
      await close();
      await goTo('قهوهٔ تخصصی آنلاین');
      assert.equal(await (await capture()).inputValue(), draft, 'the draft did not wait in its own space');
      await close();
    });
    await ctx.close();
  }

  step('Session replay privacy (docs/current/operations/test-data.md §Clarity) · with the replay mask on, nothing a person wrote is readable');
  {
    // The rule Clarity applies (clarity-js 0.8, layout/dom.ts + core/scrub.ts), emulated over the real screens of the sample:
    // a text node is sent as it is only under the nearest `data-clarity-unmask` (a nearer `data-clarity-mask` wins); an
    // attribute is sent as it is unless it is dropped (title, alt, aria-label, …) or scrubbed (data-*, value, placeholder,
    // href, src under a mask); inputs are never sent. «A person's words» = every Persian string the API sent this page.
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'fa-IR' });
    await ctx.addInitScript(() => {
      const mask = () => document.documentElement?.setAttribute('data-clarity-mask', 'True');
      if (document.documentElement) mask(); else new MutationObserver((_, o) => { if (document.documentElement) { mask(); o.disconnect(); } }).observe(document, { childList: true });
      const seen = new Set();
      window.__personWords = seen;
      const walk = (v) => { if (typeof v === 'string') { const t = v.trim(); if (t.length >= 4 && /[؀-ۿ]/.test(t)) seen.add(t); } else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
      const f = window.fetch.bind(window);
      window.fetch = async (...a) => { const r = await f(...a); try { if (String(a[0]).includes('/api/') && (r.headers.get('content-type') ?? '').includes('json')) r.clone().json().then(walk, () => {}); } catch { /* not json */ } return r; };
    });
    const page = await ctx.newPage();
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByText(/^خانه: /).waitFor();
    await sample(page);
    const audit = () => page.evaluate(() => {
      const DROPPED = new Set(['title', 'alt', 'onload', 'onfocus', 'onerror', 'aria-label', 'integrity', 'crossorigin']);
      const SCRUBBED_UNDER_MASK = /^(data-.*|value|placeholder|href|src|srcset|class|style)$/;
      const open = (el) => { for (let n = el; n; n = n.parentElement) { if (n.hasAttribute('data-clarity-mask')) return false; if (n.hasAttribute('data-clarity-unmask')) return true; } return false; };
      const sent = [];
      const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let t = tw.nextNode(); t; t = tw.nextNode()) {
        const p = t.parentElement;
        if (!p || p.closest('input,textarea,select,script,style') || !t.data.trim()) continue;
        if (open(p)) sent.push(t.data.replace(/\s+/g, ' ').trim());
      }
      for (const el of document.body.querySelectorAll('*')) {
        const un = open(el);
        for (const a of el.attributes) {
          if (DROPPED.has(a.name) || (!un && SCRUBBED_UNDER_MASK.test(a.name)) || a.name.startsWith('data-clarity')) continue;
          if (/[؀-ۿ]/.test(a.value)) sent.push(`${a.name}=${a.value}`);
        }
      }
      const words = [...window.__personWords];
      const leaks = [];
      // a whole-word match: «یادداشت» (a label the server sends) inside the app's «یادداشت‌ها» is not a leak
      const letter = /[\p{L}\p{N}\u200c]/u;
      const within = (s, w) => { for (let i = s.indexOf(w); i >= 0; i = s.indexOf(w, i + 1)) if (!letter.test(s[i - 1] ?? ' ') && !letter.test(s[i + w.length] ?? ' ')) return true; return false; };
      for (const s of sent) for (const w of words) if (within(s, w) || (s.length >= 12 && within(w, s))) leaks.push(`«${w.slice(0, 40)}» in «${s.slice(0, 60)}»`);
      return { leaks: [...new Set(leaks)], readable: sent.length, words: words.length };
    });
    const check = async (where) => {
      await settled(page);
      const r = await audit();
      assert.ok(r.words > 20, `${where}: the sample's words were not seen (${r.words})`);
      assert.deepEqual(r.leaks, [], `${where}: a person's words would be readable in a replay: ${r.leaks.slice(0, 6).join(' | ')}`);
      return r;
    };
    await guard('[1280] Home, Thinking, Truth (document, structure, canvas), Outputs: only the app\'s words are readable', async () => {
      let readable = 0;
      for (const tab of ['خانه', 'یادداشت', 'فکر', 'مبنا', 'خروجی‌ها']) {
        await nav(page, tab);
        readable += (await check(tab)).readable;
        if (tab === 'مبنا') for (const view of ['سند', 'ساختار', 'بوم']) { if (await page.locator('[role=radio]').filter({ hasText: new RegExp(`^${view}$`) }).count()) { await radio(page, view); await check(`${tab} › ${view}`); } }
      }
      // the point of it: the app's own words ARE readable (buttons, navigation, titles)
      assert.ok(readable > 40, `too little is readable (${readable}): the app's own words should be`);
    });
    await guard('[1280] the add dialog, the space menu and the account menu: only the app\'s words', async () => {
      await nav(page, 'مبنا');
      await page.getByRole('button', { name: 'افزودن' }).first().click();
      await page.getByRole('dialog').first().waitFor();
      await check('add dialog');
      await page.keyboard.press('Escape'); await settled(page);
      await page.getByRole('button', { name: /^فضا: / }).first().click();
      await page.getByRole('menu').first().waitFor();
      await check('space menu');
      await page.keyboard.press('Escape'); await settled(page);
      await page.getByRole('button', { name: /^حساب کاربری/ }).first().click();
      await page.getByRole('menu').first().waitFor();
      await check('account menu');
      await page.keyboard.press('Escape'); await settled(page);
      // the section picker lists every section's name and, under a search, its path: names a person gave
      await page.getByRole('button', { name: /^بخش: / }).click();
      await page.getByRole('tree').waitFor();
      await check('section picker');
      await page.getByRole('textbox', { name: 'جستجوی بخش' }).fill('مشتری');
      await check('section picker, searched');
      await page.keyboard.press('Escape');
    });
    await ctx.close();
  }

  step('layout.md «چه چیزی بالا می‌ماند» · the app\'s bars stay on top of everything a page pins (goal: «خانه / حقیقت / …» and the top bar are always readable and tappable; a page bar sticks UNDER them)');
  for (const [w, h, rail] of [[390, 667, false], [390, 844, false], [1280, 900, true]]) {
    const { ctx, page } = await open(w, h);
    if (rail) { await page.evaluate(() => localStorage.setItem('mabda.sidebar', 'hidden')); await page.reload({ waitUntil: 'networkidle' }); await page.getByText(/^خانه: /).waitFor(); }
    await sample(page);
    const covered = () => page.evaluate(() => {
      const out = [];
      // by role and by name, so a bar that lost its pin mark is still checked
      const bars = [...new Set(document.querySelectorAll('[data-sticky=app], [data-sticky=app-bottom], .mb-bottomnav.is-fixed, [data-testid=rail-title]'))].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight; });
      for (const bar of bars) {
        const r = bar.getBoundingClientRect();
        for (let x = r.left + 4; x < r.right - 4; x += 12) {
          const hit = document.elementFromPoint(x, r.top + r.height / 2);
          if (hit && !bar.contains(hit)) { out.push(`«${(hit.closest('[data-sticky]')?.dataset.testid || hit.className || hit.tagName).toString().slice(0, 40)}» over ${bar.dataset.sticky}`); break; }
        }
      }
      // a page's own bar, once stuck, sits under the top app bars, never on them
      const top = Math.max(0, ...bars.filter((b) => getComputedStyle(b).insetBlockStart === '0px' && b.getBoundingClientRect().top < 1).map((b) => b.getBoundingClientRect().bottom));
      for (const sub of document.querySelectorAll('[data-sticky=secondary]')) {
        const r = sub.getBoundingClientRect();
        if (r.height && getComputedStyle(sub).position === 'sticky' && r.top < top - 1 && r.bottom > 0) out.push(`${sub.dataset.testid} sticks at ${Math.round(r.top)}, under the app bar's ${Math.round(top)}`);
      }
      return out;
    });
    await guard(`[${w}×${h}${rail ? ' rail' : ''}] Home, Thinking, Truth (structure, document), Outputs: nothing covers the app's bars, at the top and scrolled`, async () => {
      const found = [];
      // the first two screens in quarter-window steps (a page bar that has not stuck yet passes behind the bottom bar somewhere in
      // there, whatever the window's height), then deep in the page where the page bars are stuck
      const at = async (where) => {
        const { max, under } = await page.evaluate(() => ({
          max: document.documentElement.scrollHeight - innerHeight,
          // where each of the page's sticky things, still in the flow, would sit right behind the bottom bar
          under: [...document.querySelectorAll('main *')].filter((e) => getComputedStyle(e).position === 'sticky' && e.getBoundingClientRect().height > 0)
            .map((e) => Math.round(e.getBoundingClientRect().top + scrollY - innerHeight + 30)),
        }));
        const ys = [...new Set([0, 0.5, 1, 1.5, 2].map((k) => Math.round(k * h)).concat(under, Math.round(max * 0.6)).map((y) => Math.max(0, Math.min(max, y))))];
        for (const y of ys) {
          await page.evaluate((v) => window.scrollTo(0, v), y);
          // a page bar moving to its new place (a bar above came or went) is judged where it lands, not on the way
          const landed = () => page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished.catch(() => {}))));
          await settled(page); await settled(page); await landed(); await settled(page); await landed();
          for (const p of await covered()) found.push(`${where} @${y}: ${p}`);
        }
      };
      for (const tab of ['خانه', 'یادداشت', 'فکر', 'مبنا', 'خروجی‌ها']) {
        await nav(page, tab);
        if (tab === 'مبنا') for (const view of ['ساختار', 'سند']) { await radio(page, view); await at(`${tab} › ${view}`); }
        else await at(tab);
      }
      const uniq = [...new Set(found.map((f) => f.replace(/ @\d+:/, ':')))];
      assert.deepEqual(uniq, [], uniq.join(' | '));
    });
    await ctx.close();
  }

  step('layout.md «چه چیزی بالا می‌ماند» · the phone\'s top bar steps aside while reading down and is back on the first move up (goal: reading height; the space and search one small scroll away)');
  {
    const { ctx, page } = await open(390, 740); await sample(page);
    await nav(page, 'مبنا'); await radio(page, 'ساختار');
    const read = () => page.evaluate(() => ({ away: document.querySelector('header[data-sticky=app]').hasAttribute('data-away'), bar: Math.round(document.querySelector('header[data-sticky=app]').getBoundingClientRect().bottom), outline: Math.round(document.querySelector('[data-testid=structure-outline]').getBoundingClientRect().top) }));
    await guard('[390×740] down: the top bar is away and «فهرست» takes its place; up: the bar is back and «فهرست» is under it', async () => {
      await wheel(page, 1400);
      await page.waitForFunction(() => document.querySelector('header[data-sticky=app]')?.hasAttribute('data-away'));
      await page.waitForTimeout(400); // the bars travel together for duration-base
      let r = await read();
      assert.ok(r.bar <= 0 && r.outline === 0, `down: bar ends at ${r.bar}, «فهرست» at ${r.outline}`);
      await wheel(page, -120);
      await page.waitForFunction(() => !document.querySelector('header[data-sticky=app]')?.hasAttribute('data-away'));
      await page.waitForTimeout(400);
      r = await read();
      assert.ok(r.bar > 40 && Math.abs(r.outline - r.bar) <= 1, `up: bar ends at ${r.bar}, «فهرست» at ${r.outline}`);
    });
    await ctx.close();
  }

  step('motion.md «رفتن بین صفحه‌ها»، «قطع و ادامه»، «علت پیش از نتیجه» · audit round 4 (goal: a press answers within 100ms, a view never blanks behind «loading», a page she comes back to is where she left it, a press on «تأیید» shows at once and a refusal puts it back)');
  {
    const { ctx, page } = await open(390); await sample(page);
    await page.waitForLoadState('networkidle'); await page.waitForTimeout(1500); // pages and views load ahead while idle (warmChunks)
    const cdp = SAFARI ? undefined : await ctx.newCDPSession(page); await cdp?.send('Emulation.setCPUThrottlingRate', { rate: 4 }); // a mid-range phone (only Chromium can be slowed down)
    await guard('[390, CPU ×4] the bottom bar marks «حقیقت» on the press (≤150ms in the dev build), before the page is built', async () => {
      const r = await page.evaluate(() => new Promise((done) => {
        const b = [...document.querySelectorAll('nav[aria-label="منوی پایینی موبایل"] button')].find((x) => x.textContent.includes('مبنا'));
        const t0 = performance.now(); let marked = null; let page = null;
        b.click();
        const tick = () => {
          const t = performance.now() - t0;
          if (marked === null && b.getAttribute('aria-current') === 'page') marked = t;
          if (page === null && (document.querySelector('main h1')?.textContent ?? '').startsWith('مبنا:')) page = t;
          if ((marked === null || page === null) && t < 4000) requestAnimationFrame(tick); else done({ marked, page });
        };
        requestAnimationFrame(tick);
      }));
      // the goal is 100ms (motion.md «پاسخ به لمس زیر ۱۰۰»; the production build measured 24ms at ×4). This server runs React's development
      // build, about twice as slow, on a machine that may be busy: the tolerance is 150, the order below is the real invariant
      assert.ok(r.marked !== null && r.marked <= 150, `marked after ${Math.round(r.marked)}ms`);
      assert.ok(r.page !== null && r.marked <= r.page, `the page (${Math.round(r.page)}ms) came before the mark (${Math.round(r.marked)}ms)`);
    });
    await cdp?.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await page.waitForFunction(() => (document.querySelector('main h1')?.textContent ?? '').startsWith('مبنا:'));
    await guard('[390] the views of «حقیقت» and «فکر», each opened for the first time: no frame with «در حال بار شدن» and never an empty page', async () => {
      const watch = (label) => page.evaluate((label) => new Promise((done) => {
        const btn = [...document.querySelectorAll('main .mb-seg [role=radio]')].find((x) => x.textContent.trim().replace(/ \([۰-۹٬]+\)$/, '') === label);
        const t0 = performance.now(); let blank = 0;
        btn.click();
        const tick = () => {
          const m = document.querySelector('main');
          if (/در حال بار شدن/.test(m.innerText) || m.innerText.trim().length < 80) blank++;
          if (performance.now() - t0 < 900) requestAnimationFrame(tick); else done(blank);
        };
        requestAnimationFrame(tick);
      }), label);
      for (const v of ['سند', 'جدول', 'نمای کلی', 'ساختار']) assert.equal(await watch(v), 0, `«${v}»: frames with a placeholder or a blank page`);
      await nav(page, 'فکر');
      for (const v of ['بوم', 'فهرست']) assert.equal(await watch(v), 0, `«${v}»: frames with a placeholder or a blank page`);
    });
    await guard('[390] a page she comes back to from the bar opens where she left it; pressing the page she is on takes her to its top', async () => {
      await nav(page, 'فکر'); // wherever the guard before this one ended
      // a place well inside the page, whatever its length (§۸۳ made «فکر» shorter: the decisions are on Home)
      const at = await page.evaluate(() => Math.min(900, Math.floor((document.documentElement.scrollHeight - innerHeight) * 0.7)));
      assert.ok(at > 200, `«فکر» in the sample is too short to scroll (${at})`);
      await scrollTo(page, at);
      await nav(page, 'مبنا'); await nav(page, 'فکر');
      // the same place, not the same number: the page is built in parts, and the browser's scroll anchoring keeps the content she was
      // reading still when a part above it settles a few px taller (a few px, never a screen)
      await page.waitForFunction((y) => Math.abs(scrollY - y) < 8, at, { timeout: 2000 }).catch(() => {});
      assert.ok(Math.abs(await page.evaluate(() => scrollY) - at) < 8, `back on «فکر» at ${await page.evaluate(() => scrollY)}, left at ${at}`);
      await page.evaluate(() => [...document.querySelectorAll('nav[aria-label="منوی پایینی موبایل"] button')].find((x) => x.textContent.includes('فکر')).click());
      await page.waitForFunction(() => scrollY < 2, null, { timeout: 3000 });
    });
    await ctx.close();
  }
  {
    const { ctx, page } = await open(1280); await sample(page);
    await nav(page, 'خانه'); // §۸۳: suggestions are decided on Home
    await whole(page);
    await guard('[1280] «تأیید» shows on the press; when the server refuses, the item is back and the reason is shown', async () => {
      const approve = page.locator('main button', { hasText: /^تأیید$/ });
      const before = await approve.count();
      assert.ok(before > 0, 'no proposal to approve in the sample');
      await page.route(/\/objects\/[^/]+$/, (r) => (['PATCH', 'PUT'].includes(r.request().method()) ? wait(500).then(() => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'guard', message: 'سرور این بار نپذیرفت (آزمون)' } }) })) : r.continue()));
      await approve.first().evaluate((b) => b.click());
      // shown = its dot settles on the press (motion.md «تأیید»), while the row waits for the answer in its place (§۱۸۲)
      await page.waitForFunction(() => document.querySelector('[data-testid=waiting-queue] [data-knowledge=truth]'), null, { timeout: 300 });
      await page.getByText('سرور این بار نپذیرفت (آزمون)').first().waitFor({ timeout: 3000 });
      await page.waitForFunction((n) => [...document.querySelectorAll('main button')].filter((b) => b.textContent.trim() === 'تأیید' && !b.closest('[inert]')).length === n, before, { timeout: 2000 });
      assert.equal(await page.locator('[data-testid=waiting-queue] [data-knowledge=truth]').count(), 0, 'it still looks approved');
      await page.unroute(/\/objects\/[^/]+$/);
    });
    // a segmented control's raised key rests on its choice: measured while a dialog still opens from 96% (`mb-pop`), it rested short
    // and off its choice (2–8px, growing with the distance) until the next change
    await guard('[1280] the kind control in an item\'s form: the raised key rests exactly on the chosen kind after the dialog opens', async () => {
      await nav(page, 'مبنا');
      await page.locator('main .mb-items-host [class*=mb-card]').first().click();
      await beginEdit(page);
      const off = () => page.evaluate(() => {
        const g = document.querySelector('[role=dialog] [role=radiogroup][aria-label="نوع"] > .mb-tab-glide');
        const c = document.querySelector('[role=dialog] [role=radiogroup][aria-label="نوع"] > [aria-checked=true]');
        if (!g || !c) return null;
        const a = g.getBoundingClientRect(), b = c.getBoundingClientRect();
        return Math.max(Math.abs(a.left - b.left), Math.abs(a.right - b.right));
      });
      await page.locator('[role=dialog] [role=radiogroup][aria-label="نوع"]').waitFor({ timeout: 10_000 }); // the first opening brings the form's modules from the dev server, one by one
      await wait(1200); // the opening has ended: what is measured now is where it rests
      const d = await off();
      assert.ok(d !== null && d < 1, `the key rests ${d}px off the chosen kind`);
      await page.keyboard.press('Escape');
    });
    await ctx.close();
  }

  step('§۵۹ · a new space: the kind picks which templates are offered, the template picks the tree (live preview), examples land in their own branch');
  {
    const { ctx, page } = await open(390, 844);
    await page.getByRole('button', { name: /^فضا: / }).first().click();
    await page.getByRole('menuitem', { name: 'فضای تازه…' }).click();
    const dlg = page.getByRole('dialog', { name: 'فضای تازه' });
    const preview = () => dlg.locator('[data-testid=space-start] ul li').allTextContents();
    await guard('[390] personal is offered personal templates only, with its default chosen and its preview shown', async () => {
      assert.ok((await preview()).includes('دربارهٔ من'));
      assert.equal(await dlg.getByRole('radio', { name: /فروشگاه آنلاین/ }).count(), 0, 'a shop offered in a personal space');
      assert.ok(await dlg.getByRole('radio', { name: /^خالی/ }).isChecked() === false);
    });
    await guard('[390] work → «فروشگاه آنلاین» changes the preview; its examples go to «ارسال و پرداخت», not the first section', async () => {
      await dlg.getByRole('radio', { name: 'کسب‌وکار' }).click();
      await dlg.getByRole('radio', { name: /فروشگاه آنلاین/ }).click();
      const p = await preview();
      assert.ok(p.includes('کالاها') && p.includes('ارسال و پرداخت'), p.join('،'));
      await dlg.getByRole('checkbox', { name: /نمونهٔ خاکستری/ }).check();
      await dlg.getByLabel('نام فضا', { exact: true }).fill('فروشگاه آزمون');
      await page.getByRole('button', { name: 'افزودن فضا' }).click();
      await page.getByText('خانه: فروشگاه آزمون').waitFor({ timeout: 8000 });
      const st = await page.evaluate(async () => { const headers = { 'x-mabda-user': localStorage.getItem('mabda_user_id') }; const w = (await (await fetch('/api/workspaces', { headers })).json()).workspaces.find((x) => x.name === 'فروشگاه آزمون'); return (await fetch(`/api/workspaces/${w.id}/state`, { headers })).json(); });
      const ship = st.samples.find((o) => o.title === 'ارسال');
      assert.equal(st.nodes.find((n) => n.id === ship.nodeId)?.label, 'ارسال و پرداخت');
    });
    await guard('[390] §۵۹ب «قالب‌های بخش»: a ready template of another kind comes in as ONE new top section, not under the first one', async () => {
      await nav(page, 'مبنا');
      await page.getByRole('button', { name: 'کارهای دیگر مبنا' }).click();
      await page.getByRole('menuitem', { name: 'قالب‌های بخش' }).click();
      const td = page.getByRole('dialog', { name: 'قالب‌های بخش' });
      await td.waitFor({ timeout: 3000 });
      assert.ok(await td.getByRole('button', { name: /کجا بیاید؟، بخش اصلی تازه/ }).isVisible(), 'the place is a new top section by default');
      await td.getByRole('radio', { name: 'شخصی' }).click();
      await td.getByRole('radio', { name: /سلامت و درمان/ }).click();
      await td.getByRole('button', { name: 'افزودن «سلامت و درمان»' }).click();
      await page.getByText('بخش‌ها آمدند.').first().waitFor({ timeout: 5000 });
      const st = await page.evaluate(async () => { const headers = { 'x-mabda-user': localStorage.getItem('mabda_user_id') }; const w = (await (await fetch('/api/workspaces', { headers })).json()).workspaces.find((x) => x.name === 'فروشگاه آزمون'); return (await fetch(`/api/workspaces/${w.id}/state`, { headers })).json(); });
      const h = st.nodes.find((n) => n.label === 'سلامت و درمان');
      assert.ok(h && !h.parentId, 'a new top section');
      assert.equal(st.nodes.filter((n) => n.parentId === h.id).length, 4);
    });
    await ctx.close();
  }

  step('layout.md «اسکرول و نوار اسکرول» · one bar at a time (goal: a bar says where THIS box is; scrolling one box never lights another), and a box\'s track never runs beside a head pinned inside it');
  {
    const { ctx, page } = await open(1280, 720);
    await sample(page);
    await nav(page, 'مبنا');
    await radio(page, 'سند');
    await guard('scrolling the page lights the page\'s bar only, not the document outline\'s', async () => {
      await page.waitForFunction(() => { const o = document.querySelector('.doc-outline'); return o && !o.hasAttribute('data-scrolling'); }, null, { timeout: 4000 });
      await page.mouse.move(300, 400); await page.mouse.wheel(0, 400);
      await page.waitForFunction(() => document.documentElement.hasAttribute('data-scrolling'));
      // a bar is drawn when its box is marked, or (any engine that colours bars by inheritance) when its colour is not transparent
      const lit = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('.doc-outline, .mb-sidebar__nav')].filter((e) => e.matches('[data-scrolling], [data-scroll-near]') || !/^(auto|rgba\(0, 0, 0, 0\)|transparent)/.test(getComputedStyle(e).scrollbarColor)).map((e) => e.tagName + '.' + e.className));
      assert.deepEqual(lit, ['HTML.'], `lit: ${lit.join(', ')}`);
    });
    await page.getByRole('button', { name: 'افزودن' }).first().click();
    await page.getByRole('dialog').locator('button[aria-haspopup=dialog]').first().click();
    const p = page.locator('.mb-anchored').first();
    await p.waitFor();
    for (let i = 0; i < 10 && !(await p.evaluate((e) => e.scrollHeight > e.clientHeight + 1)); i++) {
      const tw = p.locator('[role=treeitem][aria-expanded=false] .mb-nodepicker__twisty').first();
      if (!(await tw.count())) break;
      await tw.click(); await settled(page);
    }
    await guard('a picker that scrolls: only its bar shows, its track and keyboard stops start under its pinned search', async () => {
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-scrolling'), null, { timeout: 4000 });
      const b = await p.boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height - 30); await page.mouse.wheel(0, 120);
      await page.waitForFunction((e) => e.hasAttribute('data-scrolling'), await p.elementHandle());
      const r = await p.evaluate((e) => ({ page: document.documentElement.hasAttribute('data-scrolling'), track: parseFloat(e.style.getPropertyValue('--track-start')), pad: parseFloat(e.style.scrollPaddingBlockStart), head: e.querySelector('.mb-nodepicker__search').getBoundingClientRect().bottom - e.getBoundingClientRect().top - e.clientTop }));
      assert.equal(r.page, false, 'the page\'s bar lit while the picker scrolled');
      assert.ok(Math.abs(r.track - r.head) <= 1 && Math.abs(r.pad - r.head) <= 1, `track ${r.track}, scroll-padding ${r.pad}, head ${r.head}`);
    });
    await ctx.close();
  }

  step('§۸۴ and §۱۷۷ · a section of «مبنا» shows «N یادداشت», and it lands on exactly those notes, on that section\'s own page');
  await guard('«N یادداشت» opens that section\'s notes; «افزودن ← یادداشت» of a section opens the note box for it, where she is', async () => {
    const { ctx, page } = await open(1280);
    try {
      await sample(page);
      // a note of its own in a known section, through the API (what is shown is checked, not how it got there)
      const at = await page.evaluate(async () => {
        const headers = { 'Content-Type': 'application/json', 'x-mabda-user': localStorage.getItem('mabda_user_id') };
        const ws = (await (await fetch('/api/workspaces', { headers })).json()).workspaces;
        const w = ws.find((x) => x.name === 'قهوهٔ تخصصی آنلاین');
        const st = await (await fetch(`/api/workspaces/${w.id}/state`, { headers })).json();
        const node = st.nodes.find((n) => !n.parentId);
        await fetch(`/api/workspaces/${w.id}/notes`, { method: 'POST', headers, body: JSON.stringify({ nodeId: node.id, content: 'یادداشت نگهبان ۸۴' }) });
        // the notes she wrote as notes (§۱۰۶): the row a thought is kept in is not one
        const own = st.notes.filter((n) => n.nodeId === node.id && !(n.asThought ?? n.content.split('\n').every((l) => /^\s*[-*•]?\s*\[(ایده|سؤال|فرض|تصمیم باز|فکر)\]/.test(l))));
        return { label: node.label, count: own.length + 1 };
      });
      await page.reload({ waitUntil: 'networkidle' }); await page.getByText(/^خانه: /).waitFor();
      await nav(page, 'مبنا');
      const head = page.locator(`[aria-label="فکر و یادداشتِ ${at.label}"]`).first();
      await head.getByTestId('open-notes').click();
      await page.getByTestId('section-page').waitFor(); await page.waitForFunction((l) => (document.querySelector('main h1')?.textContent ?? '').startsWith(`یادداشت‌های خود ${l}`), at.label);
      const notes = page.getByTestId('notes-list');
      await notes.getByText('یادداشت نگهبان ۸۴').waitFor();
      assert.equal(await notes.locator('ul[aria-label="یادداشت‌ها"] > li').count(), at.count, 'exactly that section\'s notes');
      // «یادداشت» in the bar is every note, with no section left on it (§۱۷۶)
      await nav(page, 'یادداشت'); assert.ok(await notes.locator('ul[aria-label="یادداشت‌ها"] > li').count() >= at.count); await nav(page, 'فکر');
      await page.locator('main [aria-label="فکرهای باز"]').waitFor();
      // every way that used to open the notes filter lands on the notes view: Home's count and the search's command (§۱۲۵; no address ever named the filter)
      await nav(page, 'خانه'); await page.locator('main').getByRole('button', { name: /[۰-۹]+ یادداشت/ }).first().click(); await notes.waitFor();
      await nav(page, 'خانه'); await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').locator('input').first().fill('رفتن به یادداشت');
      await page.getByRole('option', { name: 'رفتن به یادداشت‌ها' }).first().click(); await notes.waitFor(); await nav(page, 'خانه');
      // the section menu's «افزودن ← یادداشت» (§۱۱۰): the note box, for that section, without leaving «مبنا»
      await nav(page, 'مبنا');
      await page.getByRole('button', { name: `کارهای بخش ${at.label}` }).first().click();
      await page.getByRole('menuitem', { name: 'یادداشت', exact: true }).click();
      const box = page.getByRole('dialog', { name: 'افزودن یادداشت' }); await box.waitFor();
      assert.equal(await box.getByRole('radiogroup').count(), 0, 'the section already said «یادداشت»: no kinds to choose');
      await box.getByText(at.label).first().waitFor();
      assert.ok((await page.locator('main h1').first().textContent()).startsWith('مبنا'));
    } finally { await ctx.close(); }
  });

  step('a save keeps its promise · what «افزودن» saves, with every kind of thought and with none, is in the place its message names');
  await guard('promise: every thought saved through «افزودن» (no kind and each kind) is listed in «فکر»', async () => {
    const { ctx, page } = await open(1280);
    try {
      await sample(page);
      for (const kind of [null, 'ایده', 'سؤال', 'فرض', 'تصمیم باز']) {
        const text = `نگهبان وعده ${kind ?? 'بی‌نوع'} ${Date.now()}`;
        await nav(page, 'خانه');
        await page.getByRole('button', { name: 'افزودن' }).first().click();
        const dialog = page.getByRole('dialog').first();
        await dialog.waitFor();
        const thoughtTab = dialog.locator('[role=radio], [role=tab]').filter({ hasText: /^فکر$/ }).first();
        if (await thoughtTab.count()) await thoughtTab.click();
        await dialog.getByLabel('چه چیزی به ذهنت رسید؟').fill(text);
        if (kind) await dialog.getByTestId('thought-kind').getByText(kind, { exact: true }).click();
        await dialog.getByRole('button', { name: 'افزودن فکر' }).click();
        await page.locator('.mb-toast').filter({ hasText: 'فکر ثبت شد.' }).getByRole('button', { name: 'دیدن' }).last().click();
        await page.waitForFunction(() => (document.querySelector('main h1')?.textContent ?? '').startsWith('فکر:'));
        await page.locator('main').getByText(text).first().waitFor({ timeout: 5000 }).catch(() => { throw new Error(`«${kind ?? 'بدون نوع'}»: the message names «فکر» but the thought is not listed there`); });
      }
    } finally { await ctx.close(); }
  });

  await guard('§۱۴۶ · the notes are one list, the newest written first: a new one is on top, an edit moves nothing, and each says its section unless the filter does', async () => {
    for (const width of [1280, 390]) {
      const { ctx, page } = await open(width);
      try {
        await sample(page); const id = Date.now();
        // two notes in two sections, written one after the other
        const labels = await page.evaluate(async ({ id }) => {
          const headers = { 'Content-Type': 'application/json', 'x-mabda-user': localStorage.getItem('mabda_user_id') };
          const w = (await (await fetch('/api/workspaces', { headers })).json()).workspaces.find((x) => x.name === 'قهوهٔ تخصصی آنلاین');
          const st = await (await fetch(`/api/workspaces/${w.id}/state`, { headers })).json();
          const two = [st.nodes[0], st.nodes.at(-1)];
          for (const [i, n] of two.entries()) { await fetch(`/api/workspaces/${w.id}/notes`, { method: 'POST', headers, body: JSON.stringify({ nodeId: n.id, content: `ترتیب ${i} نگهبان ${id}` }) }); await new Promise((r) => setTimeout(r, 20)); }
          return two.map((n) => n.label);
        }, { id });
        await page.reload({ waitUntil: 'networkidle' }); await nav(page, 'یادداشت');
        const box = page.getByTestId('notes-list'); const rows = box.locator('ul[aria-label="یادداشت‌ها"] > li');
        const mine = async () => (await rows.allTextContents()).slice(0, 2).map((t) => /ترتیب ([01]) /.exec(t)?.[1]);
        await rows.filter({ hasText: `ترتیب 1 نگهبان ${id}` }).waitFor();
        assert.deepEqual(await mine(), ['1', '0'], 'the last written is first, whatever its section');
        for (const [i, label] of [labels[1], labels[0]].entries()) assert.ok((await rows.nth(i).textContent()).includes(label), 'each says its section');
        const w = await openNote(page, rows.nth(1)); await w.getByRole('button', { name: 'ویرایش یادداشت' }).click();
        await w.getByRole('textbox', { name: 'ویرایش یادداشت' }).fill(`ترتیب 0 نگهبان ${id} ویرایش‌شده`); await w.getByRole('button', { name: 'ذخیره', exact: true }).click(); await w.getByRole('button', { name: 'ویرایش یادداشت' }).waitFor(); await closeNote(page);
        await rows.filter({ hasText: 'ویرایش‌شده' }).waitFor();
        assert.deepEqual(await mine(), ['1', '0'], 'an edit does not move a note');
        // one line is the whole note: one «⋯», with the line's way to «مبنا» in it; a second line brings the lines their own
        await openNote(page, rows.nth(0)); await w.getByRole('button', { name: 'کارهای یادداشت' }).click(); await page.getByRole('menuitem', { name: 'به مبنا…' }).waitFor(); await page.getByRole('menuitem', { name: 'تبدیل به فکر' }).waitFor(); await page.keyboard.press('Escape');
        assert.equal(await w.locator('.note-mark').count(), 0, 'two «⋯» for one line'); await closeNote(page);
        await openNote(page, rows.nth(1)); await w.getByRole('button', { name: 'ویرایش یادداشت' }).click();
        await w.getByRole('textbox', { name: 'ویرایش یادداشت' }).fill(`ترتیب 0 نگهبان ${id}\nخط دوم`); await w.getByRole('button', { name: 'ذخیره', exact: true }).click();
        await w.locator('.note-mark').nth(1).waitFor(); assert.equal(await w.locator('.note-mark').count(), 2); await closeNote(page); // (the words alone are in the open box too)
        // written from here: on top, in sight
        await addNote(page, `تازه‌ترین ${id}`);
        await rows.filter({ hasText: `تازه‌ترین ${id}` }).waitFor();
        assert.ok((await rows.first().textContent()).includes(`تازه‌ترین ${id}`));
        // one section: the same list, with no box of its own; «افزودن» there is a note for that section (not the first one, which is the place anywhere), and it lands on top
        await nav(page, 'مبنا'); await page.getByTestId('open-notes').last().click(); await page.getByTestId('section-page').waitFor(); await rows.first().waitFor();
        assert.equal(await box.locator('textarea').count(), 0, 'a second way to write a note stands over the list');
        const section = (await page.evaluate(() => document.querySelector('main h1').textContent)).replace(/^یادداشت‌های /, '').replace(/^خود /, '').replace(/ و زیربخش‌ها$/, '').trim();
        await page.evaluate(() => window.scrollTo(0, 0)); await (width < 768 ? page.getByTestId('quick-capture-fab') : page.getByRole('button', { name: 'افزودن' }).first()).click(); const d = page.getByRole('dialog'); await d.waitFor();
        assert.ok((await d.innerText()).includes(section), `the place in front of her is not «${section}»`);
        await d.getByLabel('متن یادداشت').fill(`از همین بخش ${id}`); await d.getByRole('button', { name: 'افزودن یادداشت' }).click(); await d.waitFor({ state: 'hidden' });
        await rows.filter({ hasText: `از همین بخش ${id}` }).waitFor();
        assert.ok((await rows.first().textContent()).includes(`از همین بخش ${id}`));
      } finally { await ctx.close(); }
    }
  });

  await guard('§۱۱۷ · an edited note keeps what it said: «واگرد» right after the save, and «نسخه‌های قبلی» later; two edits lose neither text', async () => {
    for (const width of [1280, 390]) {
      const { ctx, page } = await open(width);
      try {
        await sample(page); await nav(page, 'یادداشت');
        const box = page.getByTestId('notes-list'); const id = Date.now(); const say = (n) => `متن ${n} نگهبان ${id}`;
        await addNote(page, say('اول'));
        const note = box.locator('li').filter({ hasText: `نگهبان ${id}` }).last(); await note.getByText(say('اول')).waitFor();
        const edit = async (text) => {
          const w = await openNote(page, note); await w.getByRole('button', { name: 'ویرایش یادداشت' }).click();
          await w.getByRole('textbox', { name: 'ویرایش یادداشت' }).fill(text); await w.getByRole('button', { name: 'ذخیره', exact: true }).click(); await w.getByRole('button', { name: 'ویرایش یادداشت' }).waitFor(); await closeNote(page);
          await note.getByText(text).waitFor();
        };
        await edit(say('دوم')); await page.getByRole('button', { name: 'واگرد', exact: true }).last().click(); await note.getByText(say('اول')).waitFor();
        await edit(say('سوم'));
        // counted once the new message is up and the one before has finished leaving (it fades out in the page for a moment)
        await page.getByText('یادداشت ذخیره شد.').last().waitFor();
        await page.waitForFunction(() => !document.querySelector('.mb-toast-stack [data-state="closed"]'));
        // the message in sight can still be the first save's: what must hold is where it settles, one way back and no more
        const ways = page.getByRole('button', { name: 'واگرد', exact: true }); let backs = await ways.count();
        for (let i = 0; i < 20 && backs !== 1; i++) { await page.waitForTimeout(100); backs = await ways.count(); }
        assert.equal(backs, 1, `one way back at a time, that of the last save: ${backs}`);
        await (await openNote(page, note)).getByRole('button', { name: 'کارهای یادداشت' }).click(); await page.getByRole('menuitem', { name: 'نسخه‌های قبلی' }).click();
        const list = page.getByTestId('text-versions'); await list.waitFor();
        assert.equal(await list.locator(':scope > div').count(), 2, 'both earlier texts are there, and not the one of today');
        const heads = await list.locator(':scope > div > button').allTextContents();
        assert.equal(new Set(heads).size, 2, `texts of one minute are told apart while closed: ${heads}`);
        await page.getByRole('dialog').getByRole('button', { name: 'برگرداندن' }).first().click();
        await list.waitFor({ state: 'detached' });
        await note.getByText(say('سوم')).waitFor({ state: 'detached' });
        await (await openNote(page, note)).getByRole('button', { name: 'کارهای یادداشت' }).click(); await page.getByRole('menuitem', { name: 'نسخه‌های قبلی' }).click(); await list.waitFor();
        assert.equal(await list.locator(':scope > div').count(), 2, 'the text of today joined the list');
        // «پاک کردن نسخه‌ها» says how many went, and its «واگرد» puts every one back
        await page.getByRole('dialog').getByRole('button', { name: 'پاک کردن نسخه‌ها' }).click(); await page.getByText('۲ نسخهٔ قبلی پاک شد.').first().waitFor();
        await page.getByRole('button', { name: 'واگرد', exact: true }).last().click();
        await page.waitForTimeout(600); await (await openNote(page, note)).getByRole('button', { name: 'کارهای یادداشت' }).click(); await page.getByRole('menuitem', { name: 'نسخه‌های قبلی' }).click(); await list.waitFor();
        assert.equal(await list.locator(':scope > div').count(), 2, 'the way back of the clear');
      } finally { await ctx.close(); }
    }
  });

  await guard('§۱۲۰ · one history: edits in a row are one row, an open thought takes a text back from it, and the item it became keeps it as a closed earlier life', async () => {
    for (const width of [1280, 390]) {
      const { ctx, page } = await open(width);
      try {
        await sample(page); await nav(page, 'فکر');
        const id = Date.now(); const say = (n) => `فکر ${n} نگهبان ${id}`;
        // made and edited through the page's own server, then read in the page as she would find it
        await page.evaluate(async ({ first, second, third }) => {
          const ask = async (method, path, body) => (await fetch(`/api${path}`, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
          const ws = (await ask('GET', '/workspaces')).workspaces.find((w) => w.isDemo); const node = (await ask('GET', `/workspaces/${ws.id}/state`)).nodes.find((n) => !n.parentId).id;
          const t = (await ask('POST', `/workspaces/${ws.id}/notes`, { nodeId: node, content: `[ایده] ${first}` })).thoughts.find((x) => x.text === first);
          for (const text of [second, third]) await ask('POST', `/workspaces/${ws.id}/thoughts/${t.id}/revise`, { text });
        }, { first: say('اول'), second: say('دوم'), third: say('سوم') });
        await page.reload({ waitUntil: 'networkidle' }); await nav(page, 'فکر');
        const row = (text) => page.locator('main [data-knowledge]').filter({ hasText: text }).first();
        await row(say('سوم')).waitFor();
        await row(say('سوم')).getByRole('button', { name: /کارهای|بیشتر/ }).first().click(); await page.getByRole('menuitem', { name: /تاریخچه/ }).click();
        const path = page.getByTestId('thought-path'); await path.waitFor();
        assert.equal(await path.locator(':scope > ol > li').count(), 2, 'two edits in a row are one step, after «ثبت شد»');
        await path.getByRole('button', { name: /^ثبت شد/ }).click(); await path.getByText(`متنی که از آن آمد: «${say('اول')}»`).waitFor(); // the first words are never lost to an edit
        await path.getByRole('button', { name: /^ثبت شد/ }).click();
        assert.equal(await path.getByTestId('diff-summary').count(), 0, 'one line per event: no text until a row is opened');
        await path.getByRole('button', { name: /^متنش ۲ بار عوض شد/ }).click();
        await path.getByRole('button', { name: /^متنش عوض شد/ }).last().click();
        await path.getByRole('button', { name: 'برگرداندن متن قبلی' }).last().click();
        await path.waitFor({ state: 'detached' }); await row(say('اول')).waitFor();
        await row(say('اول')).getByRole('button', { name: 'به مبنا' }).click(); await page.getByRole('menuitem', { name: /^تصمیم در/ }).click(); await row(say('اول')).waitFor({ state: 'detached' });
        await nav(page, 'مبنا'); await page.locator('main h1').filter({ hasText: 'مبنا' }).waitFor();
        const item = page.locator('main').getByText(say('اول')).first(); const all = page.getByRole('button', { name: /^همهٔ [۰-۹]+ مورد/ }).first();
        await item.or(all).first().waitFor(); if (!(await item.count())) await all.click(); await item.click();
        const dlg = page.getByRole('dialog').last(); await dlg.getByRole('tab', { name: 'تاریخچه' }).click();
        const life = dlg.getByRole('button', { name: new RegExp(`^پیش از این، فکر «${say('اول')}»`) });
        assert.equal(await life.getAttribute('aria-expanded'), 'false', 'an earlier life is closed until asked for');
        await life.click(); await dlg.getByTestId('thought-path').waitFor();
        assert.equal(await dlg.getByRole('button', { name: 'برگرداندن متن قبلی' }).count(), 0, 'the past of an item is read there, not changed');
      } finally { await ctx.close(); }
    }
  });

  await guard('§۱۱۰ · minutes written in the thought box become a note without retyping; its «؟» is no thought; a thought of words alone (its «؟» made it a question) can become a note and come back', async () => {
    for (const width of [1280, 390]) {
      const { ctx, page } = await open(width);
      try {
        await sample(page); await nav(page, 'فکر');
        const thoughts = async () => (await page.locator('main [aria-label="فکرهای باز"] h2').textContent()).trim();
        const before = await thoughts();
        const id = Date.now(); const minutes = `صورت‌جلسهٔ نگهبان ${id}\nقیمت بعدی کی می‌آید؟`;
        const add = () => (width < 768 ? page.getByTestId('quick-capture-fab') : page.getByRole('button', { name: 'افزودن' }).first()).click();
        await add();
        await page.getByLabel('چه چیزی به ذهنت رسید؟').fill(minutes);
        await kindOf(page.getByRole('dialog')).pick('یادداشت');
        const field = page.getByLabel('متن یادداشت'); await field.waitFor();
        assert.equal(await field.inputValue(), minutes, 'the words stay when the kind changes');
        await page.getByRole('dialog').getByRole('button', { name: 'افزودن یادداشت' }).click();
        // the notes are a place of their own, and the news leads there (§۱۷۶)
        await page.getByRole('button', { name: 'دیدن', exact: true }).click();
        await page.getByTestId('notes-list').getByText(`صورت‌جلسهٔ نگهبان ${id}`).waitFor();
        await nav(page, 'فکر');
        assert.equal(await thoughts(), before, 'a question in the minutes was put on the list of thoughts');
        // found by its own name from Home, without knowing the tab that holds it
        await nav(page, 'خانه'); await page.getByTestId('state-tally').getByRole('button', { name: /یادداشت/ }).click();
        await page.getByTestId('notes-list').getByText(`صورت‌جلسهٔ نگهبان ${id}`).waitFor();
        await nav(page, 'فکر');
        const text = `فکر نگهبان ${id} چه شد؟`;
        await add(); await page.getByLabel('چه چیزی به ذهنت رسید؟').fill(text);
        await page.getByRole('dialog').getByRole('button', { name: 'افزودن فکر' }).click();
        const row = page.locator('main li[data-knowledge]').filter({ hasText: text }); await row.waitFor();
        await page.getByRole('dialog').waitFor({ state: 'hidden' });
        await row.getByRole('button', { name: 'کارهای بیشتر برای فکر' }).click();
        await page.getByRole('menuitem', { name: 'تبدیل به یادداشت' }).click();
        await row.waitFor({ state: 'detached' });
        await page.getByRole('button', { name: 'واگرد', exact: true }).last().click();
        await row.waitFor();
      } finally { await ctx.close(); }
    }
  });
  await guard('§۱۷۸ · «افزودن» has four peers: it starts with the kind of the list in front of her, changing the kind loses nothing, one line is kept as a note in one press, and an output is written with no thought and no «مبنا»', async () => {
    for (const width of [1280, 390]) {
      const { ctx, page } = await open(width);
      try {
        await sample(page); const box = page.getByRole('dialog'), kind = kindOf(box), id = Date.now();
        // on a phone «+» steps aside while she reads down (§۱۷۶): it is there again at the top
        const add = async () => { await scrollTo(page, 0); await page.getByRole('button', { name: 'افزودن', exact: true }).first().click(); };
        const shut = async () => { await page.keyboard.press('Escape'); await box.waitFor({ state: 'hidden' }); };
        for (const [name, is] of [['خانه', 'فکر'], ['یادداشت', 'یادداشت'], ['مبنا', 'مبنا'], ['خروجی‌ها', 'خروجی'], ['فکر', 'فکر']]) {
          await nav(page, name); await add(); await box.waitFor(); assert.equal(await kind.on(is), true, `from «${name}» it does not start with «${is}»`); await shut();
        }
        // a long paste: the way to a note stays in sight above a phone's keyboard
        await add(); await box.waitFor(); const long = Array.from({ length: 30 }, (_, i) => `خط ${i + 1} از ${id}`).join('\n'); await box.locator('textarea').fill(long);
        const keep = box.getByRole('button', { name: 'ذخیره به‌عنوان یادداشت' });
        if (width < 768) await page.setViewportSize({ width, height: 480 });
        assert.ok(await page.waitForFunction((t) => { const r = t.getBoundingClientRect(); return t.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }, await keep.elementHandle(), { timeout: 5000 }).then(() => true, () => false), '«ذخیره به‌عنوان یادداشت» is not in sight');
        if (width < 768) await page.setViewportSize({ width, height: 844 });
        // the place she chose goes with the words through every kind (§۱۸۵)
        const place = box.getByRole('button', { name: /^در: / }); await place.click(); await pickSection(page, 'محصول و خدمت'); const chosen = (await place.innerText()).trim();
        await kind.pick('یادداشت'); await box.getByLabel('متن یادداشت').waitFor(); assert.equal(await box.getByTestId('thought-kind').count(), 0, 'a note is asked the questions of a thought'); assert.equal((await place.innerText()).trim(), chosen, 'the place changed with the kind');
        // through «مبنا» and «خروجی» and back
        await kind.pick('مبنا'); await box.locator('#context-content').waitFor(); assert.equal(await box.locator('#context-content').inputValue(), long);
        await kind.pick('خروجی'); await box.getByLabel('متن', { exact: true }).waitFor(); assert.equal(await box.getByLabel('متن', { exact: true }).inputValue(), long);
        await kind.pick('یادداشت'); await box.getByLabel('متن یادداشت').waitFor(); assert.equal(await box.locator('textarea').inputValue(), long);
        // a refresh: the words wait, still a note, and Home says so
        await page.waitForTimeout(200); await page.reload({ waitUntil: 'networkidle' }); await nav(page, 'خانه');
        await page.getByTestId('home-resume').getByRole('button', { name: new RegExp(`خط 1 از ${id}`) }).click(); await box.waitFor(); assert.equal(await kind.on('یادداشت'), true, 'the draft forgot it is a note');
        // closing with words has three answers; «نگه داشتن برای بعد» keeps them
        await page.keyboard.press('Escape'); await page.getByRole('alertdialog').getByRole('button', { name: 'نگه داشتن برای بعد' }).click(); await box.waitFor({ state: 'hidden' });
        await page.getByTestId('home-resume').getByRole('button', { name: new RegExp(`خط 1 از ${id}`) }).waitFor(); await add(); await box.waitFor(); await box.locator('textarea').fill(''); await shut();
        // one line, kept as a note from the thought box in one press, with its «؟» and all
        await add(); await box.waitFor(); await kind.pick('فکر'); await box.locator('textarea').fill(`یک خط ${id}؟`); await keep.click(); await box.waitFor({ state: 'hidden' });
        await nav(page, 'یادداشت'); await page.getByTestId('notes-list').getByText(`یک خط ${id}؟`).waitFor();
        // an output of her own: a text is enough, and nothing is claimed about where it came from
        await nav(page, 'خروجی‌ها'); await add(); await box.waitFor(); await box.getByLabel('متن', { exact: true }).fill(`بنر ${id}\nارسال رایگان تا پنجشنبه`);
        await box.locator('.mb-dialog__foot .mb-btn--primary').click(); await box.waitFor({ state: 'hidden' });
        const out = page.locator('main article').filter({ hasText: `بنر ${id}` }).first(); await out.waitFor(); await out.getByText('به موردی وصل نیست').first().waitFor();
      } finally { await ctx.close(); }
    }
  });
  await guard('§۱۸۵ · thought-kind: a choice before typing is stored, and the next capture starts without it', async () => {
    const { ctx, page } = await open(1280);
    try {
      await nav(page, 'فکر'); await openAdd(page);
      const box = page.getByRole('dialog'), field = box.getByLabel('چه چیزی به ذهنت رسید؟');
      const picker = box.getByTestId('thought-kind'), save = box.getByRole('button', { name: 'افزودن فکر', exact: true });
      const first = `فرض پیش از نوشتن ${Date.now()}؟`, next = `فکر بعد از ${first.slice(0, -1)}`;
      const row = (text) => page.locator('main li[data-knowledge]').filter({ has: page.getByText(text, { exact: true }) });
      assert.equal(await field.inputValue(), '');
      await picker.getByRole('button', { name: 'فرض', exact: true }).click();
      await field.fill(first); await save.click(); await box.waitFor({ state: 'hidden' });
      await row(first).getByRole('button', { name: 'کارهای بیشتر برای فکر' }).click();
      await page.getByRole('menuitem', { name: 'ویرایش', exact: true }).click();
      await page.getByRole('dialog', { name: 'ویرایش فکر' }).waitFor();
      assert.deepEqual(await picker.getByRole('button', { pressed: true }).allTextContents(), ['فرض']);
      await page.keyboard.press('Escape'); await box.waitFor({ state: 'hidden' });

      await openAdd(page);
      await box.getByRole('checkbox', { name: 'ثبت پشت‌سرهم' }).check();
      await field.fill(next); await picker.getByRole('button', { name: 'فرض', exact: true }).click(); await save.click();
      assert.equal(await field.inputValue(), '');
      assert.equal(await picker.getByRole('button', { pressed: true }).count(), 0);
      await field.fill(`${next}؟`); await save.click();
      await box.getByText('۲ مورد ثبت شد.', { exact: true }).waitFor();
      await box.getByRole('checkbox', { name: 'ثبت پشت‌سرهم' }).uncheck();
      await page.keyboard.press('Escape'); await box.waitFor({ state: 'hidden' });
      // the kind sits beside the screen-reader label «نوع:», so the facts line is the proof, not a node whose whole text is the kind
      await row(next).getByTestId('facts').getByText('فرض').waitFor();
      await row(`${next}؟`).getByTestId('facts').getByText('سؤال').waitFor();
      assert.equal(await row(next).getByText('بخش حذف‌شده').count(), 0, 'a sectionless thought is shown as a deleted section');
    } finally { await ctx.close(); }
  });
  await guard('§۱۸۵ · thought-kind: editing, temporary deletion, and draft recovery keep the explicit choice', async () => {
    const { ctx, page } = await open(1280);
    try {
      await sample(page); await nav(page, 'فکر'); await openAdd(page);
      const box = page.getByRole('dialog'), field = box.getByLabel('چه چیزی به ذهنت رسید؟');
      const picker = box.getByTestId('thought-kind'), selected = picker.getByRole('button', { pressed: true });
      const idea = picker.getByRole('button', { name: 'ایده', exact: true });
      const place = box.getByRole('button', { name: /^در: / });
      const text = `متن پیش‌نویس ${Date.now()}؟`, edited = `${text} دوباره؟`;
      await place.click(); await pickSection(page, 'محصول و خدمت');
      const chosen = (await place.innerText()).trim();
      await field.fill(text); await idea.click();
      assert.equal(await field.inputValue(), text);
      assert.equal((await place.innerText()).trim(), chosen);
      await field.fill('');
      assert.deepEqual(await selected.allTextContents(), ['ایده']);
      await field.fill(text);
      assert.deepEqual(await selected.allTextContents(), ['ایده']);
      await idea.click();
      assert.equal(await field.inputValue(), text);
      await field.fill(edited);
      assert.equal(await selected.count(), 0);
      await page.keyboard.press('Escape');
      await page.getByRole('alertdialog').getByRole('button', { name: 'نگه داشتن برای بعد' }).click();
      await box.waitFor({ state: 'hidden' });
      await page.reload({ waitUntil: 'networkidle' }); await nav(page, 'فکر'); await openAdd(page);
      assert.equal(await field.inputValue(), edited);
      assert.equal((await place.innerText()).trim(), chosen);
      assert.equal(await selected.count(), 0);
      await box.getByRole('button', { name: 'ذخیره به‌عنوان یادداشت' }).click();
      await box.waitFor({ state: 'hidden' }); await nav(page, 'یادداشت');
      await page.getByTestId('notes-list').getByText(edited, { exact: true }).waitFor();
    } finally { await ctx.close(); }
  });
  await guard('§۱۸۵ · thought-kind: clearing a typed label does not bring back the question guess', async () => {
    const { ctx, page } = await open(1280);
    try {
      await nav(page, 'فکر'); await openAdd(page);
      const box = page.getByRole('dialog'), field = box.getByLabel('چه چیزی به ذهنت رسید؟');
      const picker = box.getByTestId('thought-kind'), selected = picker.getByRole('button', { pressed: true });
      await field.fill('فرض: سفارش‌ها صبح می‌رسند؟');
      assert.deepEqual(await selected.allTextContents(), ['فرض']);
      await picker.getByRole('button', { name: 'فرض', exact: true }).click();
      assert.equal(await field.inputValue(), 'سفارش‌ها صبح می‌رسند؟');
      await field.fill('سفارش‌ها صبح می‌رسند؟ هنوز معلوم نیست؟');
      assert.equal(await selected.count(), 0);
      await page.keyboard.press('Escape');
      await page.getByRole('alertdialog').getByRole('button', { name: 'دور ریختن' }).click();
      await box.waitFor({ state: 'hidden' }); await openAdd(page);
      await field.fill('مورد تازه چه شد؟');
      assert.deepEqual(await selected.allTextContents(), ['سؤال']);
    } finally { await ctx.close(); }
  });
  await guard('§۱۸۶ · minutes of a meeting become several items: she merges two, a merge of two kinds asks, going back and a refresh keep her arrangement, and cutting again asks first', async () => {
    for (const width of [1280, 390]) {
      const { ctx, page } = await open(width);
      try {
        await sample(page); await nav(page, 'خانه'); await openAdd(page); const box = page.getByRole('dialog'), id = Date.now(), field = box.locator('textarea').first();
        const parts = [`قیمت ${id} ثابت می‌ماند`, 'تا آخر فصل', 'فرم سفارش کوتاه‌تر شود', 'هر هفته یک خبرنامه'], text = parts.join('\n\n'); await field.fill(text);
        await box.getByRole('button', { name: CUT }).click(); const row = box.getByTestId('answer-block'), kindOfRow = (i) => row.nth(i).getByLabel('چیست؟');
        await row.nth(3).waitFor(); assert.equal(await box.getByRole('button', { name: 'ثبت ۴ مورد' }).count(), 1);
        await box.getByRole('button', { name: /^ادغام با قبلی/ }).first().click(); await box.getByText('همهٔ ۳ مورد', { exact: true }).waitFor();
        assert.match(await row.first().innerText(), new RegExp(`${parts[0]}[\\s\\S]*${parts[1]}`), 'the words or their order changed');
        // one kind for all of them, and back as they were
        const every = box.getByTestId('for-all').getByLabel('نوع همه'); await every.selectOption('note'); assert.deepEqual([await kindOfRow(0).inputValue(), await kindOfRow(2).inputValue()], ['note', 'note']);
        await box.getByRole('button', { name: 'برگرداندن نوع قبلی' }).click(); assert.equal(await kindOfRow(2).inputValue(), 'thought', 'what she set for all is not taken back');
        // two kinds: nothing is merged until she says which
        await kindOfRow(1).selectOption('note'); await kindOfRow(2).selectOption('decision');
        await box.getByRole('button', { name: /^ادغام با قبلی/ }).last().click(); const ask = box.getByTestId('merge-ask'); await ask.waitFor(); assert.equal(await row.count(), 3, 'one kind won by itself');
        await ask.getByRole('button', { name: 'انصراف' }).click();
        // back to the text and in again; then the text is changed: the rows are still hers
        const kinds = async () => [await row.count(), await kindOfRow(0).inputValue(), await kindOfRow(1).inputValue(), await kindOfRow(2).inputValue()], was = await kinds(), into = async () => { await box.getByRole('button', { name: 'برگشت به مرور' }).click(); await row.nth(2).waitFor(); };
        await box.getByRole('button', { name: 'برگشت به متن' }).click(); await field.waitFor(); assert.equal(await field.inputValue(), text); await into(); assert.deepEqual(await kinds(), was);
        await box.getByRole('button', { name: 'برگشت به متن' }).click(); await field.fill(`${text}\n\nیک بند دیگر`); await into(); assert.deepEqual(await kinds(), was, 'a change of the text took her rows');
        await box.getByText('هر خط یک مورد', { exact: true }).click(); await box.getByText(/موردهایی را که چیده‌ای/).waitFor(); assert.deepEqual(await kinds(), was, 'it was cut again unasked'); await box.getByRole('button', { name: 'همین بماند' }).click();
        await page.waitForTimeout(200); await page.reload({ waitUntil: 'networkidle' }); await scrollTo(page, 0); await page.getByRole('button', { name: 'افزودن', exact: true }).locator('visible=true').first().click(); await row.nth(2).waitFor(); assert.deepEqual(await kinds(), was, 'a refresh took her rows');
        await box.getByRole('button', { name: 'ثبت ۳ مورد' }).click(); await box.getByRole('button', { name: 'تمام', exact: true }).waitFor(); assert.equal(await box.getByTestId('stored-rows').locator('li').count(), 3);
        assert.match(await box.getByTestId('stored-rows').innerText(), /پیشنهاد/, 'an item of «مبنا» from a text is a proposal, and says so');
      } finally { await ctx.close(); }
    }
  });
  await guard('§۱۸۹ · from a section an output is written on its own and lands there; with a phone\'s keyboard up, the words, the kind, the place and the save button are all in reach in every kind', async () => {
    for (const width of [1280, 390]) {
      const { ctx, page } = await open(width);
      try {
        await sample(page); await page.evaluate(() => window.dispatchEvent(new CustomEvent('mabda:add', { detail: {} }))); const box = page.getByRole('dialog'), kind = kindOf(box);
        // a long text is read in the free room before it is cut; the way to cut it and the save button stay in sight
        await box.locator('textarea').first().waitFor(); await settled(page); const words = box.locator('textarea').first(), tall = async () => (await words.boundingBox()).height, one = await tall(); await words.fill(Array.from({ length: 60 }, (_, i) => `خط ${i}`).join('\n')); await settled(page);
        assert.ok(await tall() > one * 1.25, 'the box does not take the free room'); assert.ok(await box.evaluate((d) => { const b = d.querySelector('.mb-dialog__body'); return b.scrollHeight <= b.clientHeight + 1; }), 'the box pushes what follows it out of sight');
        await words.fill('یک جمله'); await settled(page); assert.ok(Math.abs(await tall() - one) < 2, 'the box stays tall over one sentence');
        if (width < 768) {
          await page.setViewportSize({ width, height: 460 });
          for (const k of ['فکر', 'یادداشت', 'مبنا', 'خروجی']) {
            await kind.pick(k); await settled(page);
            const out = await box.evaluate((d) => { const see = (e) => { if (!e) return false; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height, 60) / 2); return !!hit && (e.contains(hit) || hit.contains(e)); }; const place = [...d.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('در:') || (b.getAttribute('aria-label') || '').startsWith('بخش')); return { words: see(d.querySelector('textarea')), kind: see(d.querySelector('[role=radiogroup]')), place: see(place), save: see(d.querySelector('.mb-dialog__foot .mb-btn--primary')) }; });
            assert.deepEqual(out, { words: true, kind: true, place: true, save: true }, k);
          }
          await page.setViewportSize({ width, height: 844 });
        }
        await box.locator('textarea').first().fill(''); await page.keyboard.press('Escape'); await box.waitFor({ state: 'hidden' });
        await nav(page, 'مبنا'); await page.getByTestId('open-notes').last().click(); await page.getByTestId('section-page').waitFor(); await openAdd(page); const id = Date.now();
        const here = (await box.getByRole('button', { name: /^در: / }).innerText()).replace(/^در:\s*/, '').trim(); await kind.pick('خروجی'); await box.getByLabel('متن', { exact: true }).fill(`متن فروش ${id}`);
        assert.equal(await box.getByRole('button', { name: `برداشتن از ${here}` }).count(), 1, 'the output leaves the section she is in');
        await box.locator('.mb-dialog__foot .mb-btn--primary').click(); await box.waitFor({ state: 'hidden' }); await nav(page, 'خروجی‌ها');
        const out = page.locator('main article').filter({ hasText: `متن فروش ${id}` }).first(); await out.waitFor(); await out.getByText('به موردی وصل نیست').first().waitFor();
      } finally { await ctx.close(); }
    }
  });
  await guard('§۱۷۶ and §۱۷۷ · a destination is always the whole space; a section is a place with the same lists, its reach said in the title, and back, refresh and the bar all keep that apart', async () => {
    for (const width of [1280, 390]) {
      const { ctx, page } = await open(width);
      try {
        await sample(page); const title = async () => (await page.locator('main h1').first().textContent()).replace(/\s+/g, ' ').trim();
        const says = (t) => page.waitForFunction((t) => (document.querySelector('main h1')?.textContent ?? '').replace(/\s+/g, ' ').trim().startsWith(t), t, { timeout: 5000 }).catch(async () => assert.fail(`the title is «${await title()}», not «${t}»`));
        const outputs = async () => { await nav(page, 'خروجی‌ها'); await says('خروجی‌ها:'); await page.locator('main article').first().waitFor(); return page.locator('main article').count(); }; const whole = await outputs();
        // into «محصول و خدمت»: from the tree at the side, or from «خانه» where there is none
        await nav(page, 'خانه');
        await page.getByTestId(width < 768 ? 'home-sections' : 'section-tree').getByRole('button', { name: 'محصول و خدمت', exact: true }).click(); await page.getByTestId('section-page').waitFor(); await says('محصول و خدمت');
        assert.equal(await page.locator('nav button[aria-current=page]').filter({ hasText: /^(خانه|یادداشت|فکر|مبنا|خروجی‌ها)/ }).locator('visible=true').count(), 0, 'a destination is lit while she is inside a section');
        // what holds and what is open are read before the ways further in
        assert.equal(await page.evaluate(() => { const [here, open, subs] = ['here', 'thoughts', 'subs'].map((x) => document.querySelector(`[data-testid=summary-${x}]`)); const before = (a, b) => !!(a.compareDocumentPosition(b) & 4); return before(here, open) && before(open, subs); }), true, 'the sub-sections stand before what the section holds');
        // the same record from here and from the whole list: its lists, with the reach named
        for (const [view, name] of [['یادداشت', 'یادداشت‌های'], ['فکر', 'فکرهای'], ['مبنا', 'مبنای'], ['خروجی', 'خروجی‌های']]) { await radio(page, view); await says(`${name} محصول و خدمت و زیربخش‌ها`); }
        // sample outputs have no explicit section: a support is not a place. One output written here is what the section list must show
        await openAdd(page); const placed = page.getByRole('dialog'), mark = `خروجی بخش ${Date.now()}`;
        await placed.getByRole('radio', { name: 'خروجی', exact: true }).click(); await placed.getByLabel('متن', { exact: true }).fill(mark);
        await placed.locator('.mb-dialog__foot .mb-btn--primary').click(); await placed.waitFor({ state: 'hidden' });
        await radio(page, 'خروجی'); await says('خروجی‌های محصول و خدمت و زیربخش‌ها');
        await page.locator('main article').filter({ hasText: mark }).waitFor(); const inside = await page.locator('main article').count(); assert.ok(inside < whole + 1, 'the outputs of a section are those of the space');
        await page.getByRole('checkbox', { name: 'با زیربخش‌ها' }).evaluate((c) => c.click()); await page.waitForFunction(() => !document.querySelector('main h1').textContent.includes('زیربخش')); assert.ok(await page.locator('main article').count() <= inside);
        // the same view and reach after a refresh
        const was = await title(); await page.reload({ waitUntil: 'networkidle' }); await says(was);
        // the tab of the bar is the whole space again; back from it is the section as it was
        assert.equal(await outputs(), whole + 1, 'the section came along to «خروجی‌ها»');
        await page.goBack(); await says(was);
        for (const name of ['خانه', 'یادداشت', 'فکر', 'مبنا']) { await nav(page, name); await says(`${name}:`); assert.equal(await page.getByTestId('thinking-active-filters').count(), 0, `«${name}» is narrowed`); }
      } finally { await ctx.close(); }
    }
  });
  await guard('§۱۹۳ · back brings a list as it was left, filter and all, from a session and from another page; a press on a destination starts whole', async () => {
    for (const width of [1280, 390]) {
      const { ctx, page } = await open(width);
      try {
        await sample(page);
        const on = (of) => page.getByTestId(`${of}-active-filters`); const words = async (of) => (await on(of).count() ? (await on(of).innerText()).replace(/\s+/g, ' ').trim() : '');
        const title = (t) => page.waitForFunction((t) => (document.querySelector('main h1')?.textContent ?? '').trim().startsWith(t), t, { timeout: 5000 });
        const close = async () => { if (width < 768) await page.getByRole('button', { name: /^نمایش/ }).click(); else await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' }); };
        const toSection = async () => { await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').locator('input').first().fill('محصول و خدمت'); await page.getByRole('group', { name: 'بخش‌ها' }).getByRole('option').first().click(); await title('محصول و خدمت'); };
        const kept = async (of, t, was) => { await page.goBack(); await title(t); await on(of).waitFor({ timeout: 5000 }).catch(() => assert.fail(`«${t}» came back whole at ${width}: «${was}» is gone`)); assert.equal(await words(of), was); };

        await nav(page, 'فکر'); await page.getByTestId('thinking-filter-button').click();
        await page.getByRole('group', { name: 'کدام نوع فکر؟' }).getByRole('checkbox').first().evaluate((e) => e.click()); await close(); await on('thinking').waitFor(); const kinds = await words('thinking');
        await toSection(); await kept('thinking', 'فکر:', kinds);
        await page.locator('main li[data-knowledge]').first().getByRole('button', { name: 'کارهای بیشتر برای فکر' }).click(); await page.getByRole('menuitem', { name: 'کار در نشست' }).click(); await page.getByTestId('session-page').waitFor();
        await kept('thinking', 'فکر:', kinds);
        // the same page opened again from the bar is another visit: whole, and the first one is still under it as it was left
        await page.evaluate(() => scrollTo(0, 300)); await toSection(); await nav(page, 'فکر'); assert.equal(await words('thinking'), '', 'a press on «فکر» opened it narrowed');
        assert.equal(await page.evaluate(() => scrollY), 0, 'the whole list opened at a line of the narrowed one');
        await page.goBack(); await title('محصول و خدمت'); await kept('thinking', 'فکر:', kinds);

        await nav(page, 'مبنا'); await page.getByTestId('truth-filter-button').click(); await page.getByLabel('کدام برچسب؟').selectOption({ index: 1 }); await close(); await on('truth').waitFor(); const label = await words('truth');
        await toSection(); await kept('truth', 'مبنا:', label);
        await radio(page, 'جدول'); await page.getByRole('region', { name: 'جدول مبنا' }).getByLabel('جستجو').fill('قیمت'); await settled(page);
        await toSection(); await page.goBack(); await title('مبنا:'); assert.equal(await page.getByRole('region', { name: 'جدول مبنا' }).getByLabel('جستجو').inputValue(), 'قیمت', 'the words looked for in the table are gone');
        await radio(page, 'ساختار');
        for (const name of ['فکر', 'مبنا']) { await nav(page, name); assert.equal(await words(name === 'فکر' ? 'thinking' : 'truth'), ''); }
      } finally { await ctx.close(); }
    }
  });
  await guard('§۱۷۷ · the address of a section that is not in this space opens «خانه» and says so', async () => {
    const { ctx, page } = await open(390);
    try {
      const says = async (at) => { await at.locator('.mb-toast').getByText('این بخش دیگر در این فضا نیست.').waitFor(); await at.getByText(/^خانه: /).waitFor(); assert.equal(new URL(at.url()).hash, '', 'the address still names the section'); };
      // typed in the page that is open, and opened by itself. Not a refresh after the first: by then the address is «خانه»'s own, and there is nothing to say
      await page.evaluate(() => { location.hash = '#node=gone'; }); await says(page);
      const fresh = await ctx.newPage(); await fresh.goto(`${BASE}/#node=gone`); await says(fresh);
    } finally { await ctx.close(); }
  });
  await guard('§۱۸۳ · a page only looked at is not work left undone; an empty search has the main sections and the last places', async () => {
    for (const width of [1280, 390]) {
      const { ctx, page } = await open(width);
      try {
        await sample(page); await nav(page, 'خانه');
        await page.getByTestId(width < 768 ? 'home-sections' : 'section-tree').getByRole('button', { name: 'محصول و خدمت', exact: true }).click(); await radio(page, 'فکر');
        await nav(page, 'خانه'); await page.getByTestId('waiting-queue').waitFor(); assert.equal(await page.getByTestId('home-resume').count(), 0, 'a section she only opened stands in «ادامهٔ کار»');
        if (width < 768) assert.ok(await page.evaluate(() => { const at = (s) => document.querySelector(`[data-testid=${s}]`); return !!(at('waiting-queue').compareDocumentPosition(at('home-sections')) & 4); }), 'the sections do not stand under what waits');
        await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').getByRole('option', { name: /برند و پیام/ }).first().click();
        await page.waitForFunction(() => (document.querySelector('main h1')?.textContent ?? '').includes('برند و پیام'), null, { timeout: 5000 });
      } finally { await ctx.close(); }
    }
  });
  await guard('§۱۸۰ · a session holds one question, its sources and a draft: saved by itself, back after a refresh, a changed item keeps the version she had, only what she picked goes in the request, and a change of «مبنا» is only proposed', async () => {
    for (const width of [1280, 390]) {
      const { ctx, page } = await open(width);
      try {
        await sample(page); const id = Date.now(), q = `ارسال رایگان ${id} بماند؟`, item = `هزینهٔ پیک ${id}`;
        const api = (method, path, body) => page.evaluate(async ([method, path, body]) => {
          const headers = { 'content-type': 'application/json', 'x-mabda-user': localStorage.getItem('mabda_user_id') };
          window.__wid ??= (await (await fetch('/api/workspaces', { headers })).json()).workspaces.find((x) => x.name === 'قهوهٔ تخصصی آنلاین').id;
          const r = await fetch(`/api/workspaces/${window.__wid}${path}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) }); if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`); return r.json();
        }, [method, path, body]);
        const node = (await api('GET', '/state')).nodes.find((n) => n.label === 'محصول و خدمت').id;
        const fact = (await api('POST', '/objects', { type: 'Fact', title: item, content: 'پیک چهل هزار تومان است.', status: 'Confirmed', provenance: 'User Input', nodeId: node })).object;
        const other = (await api('POST', '/objects', { type: 'Fact', title: `مورد نابرگزیده ${id}`, content: 'این را انتخاب نکرده است.', status: 'Confirmed', provenance: 'User Input', nodeId: node })).object;
        await api('POST', '/notes', { nodeId: node, content: `[سؤال] ${q}` });
        const mine = async () => (await api('GET', '/state')).thoughts.find((t) => t.text === q); const thought = await mine();
        await page.reload({ waitUntil: 'networkidle' }); await nav(page, 'فکر');
        const row = page.locator(`#thought-${thought.id}`); await row.getByRole('button', { name: 'کارهای بیشتر برای فکر' }).click(); await page.getByRole('menuitem', { name: 'کار در نشست' }).click();
        const s = page.getByTestId('session-page'); await s.waitFor(); assert.equal(await s.getByTestId('session-source').count(), 0, 'something was chosen for her');
        const draft = s.getByLabel('پیش‌نویس', { exact: true }).last(); const saved = () => s.getByText('ذخیره شد', { exact: true }).waitFor({ timeout: 8000 });
        await s.getByRole('button', { name: 'انتخاب منبع' }).click(); const pick = page.getByRole('dialog'); await pick.getByRole('searchbox').or(pick.locator('input[type=text], input[type=search]')).first().fill(item);
        await pick.getByRole('checkbox').first().waitFor(); await pick.getByRole('checkbox').first().evaluate((c) => c.click()); await pick.getByRole('button', { name: 'ذخیرهٔ انتخاب' }).click(); await pick.waitFor({ state: 'detached' });
        await draft.fill('فقط بالای پانصد هزار تومان.'); await saved();
        assert.deepEqual((await mine()).session.sources, [{ kind: 'object', id: fact.id, version: fact.version }]);
        // a line that is gone: said, the words stay over a refresh, and go when it is back
        await page.route('**/thoughts/*/session', (r) => r.abort()); await draft.fill('فقط بالای پانصد هزار تومان. و پیک جدا.'); await s.getByRole('button', { name: 'دوباره' }).waitFor({ timeout: 8000 });
        await page.reload({ waitUntil: 'networkidle' }); await s.waitFor(); assert.equal(await draft.inputValue(), 'فقط بالای پانصد هزار تومان. و پیک جدا.', 'the words were lost with the line');
        // the page tries by itself after a refresh; the line comes back only once it has given up, else there is rightly nothing to press
        await s.getByRole('button', { name: 'دوباره' }).waitFor({ timeout: 15000 });
        await page.unroute('**/thoughts/*/session'); await s.getByRole('button', { name: 'دوباره' }).click(); await saved();
        // written meanwhile on another device: she says which one stays, and it stays
        const now = (await mine()).session; await api('PUT', `/thoughts/${thought.id}/session`, { session: { sources: now.sources, draft: 'از دستگاه دیگر' }, seen: now.at });
        await draft.fill('از این‌جا'); await s.getByRole('button', { name: 'همین بماند' }).click({ timeout: 8000 }); await saved(); assert.equal((await mine()).session.draft, 'از این‌جا');
        // the item changes: here it is still the one she had, and both can be read; nothing moves until she takes it
        await api('PATCH', `/objects/${fact.id}`, { content: 'پیک شصت هزار تومان است.' }); await page.reload({ waitUntil: 'networkidle' }); await s.waitFor();
        const source = s.getByTestId('session-source').filter({ hasText: item }); assert.equal(await source.getAttribute('data-state'), 'changed');
        await source.getByRole('button', { name: `متن ${item}` }).click(); assert.match(await source.innerText(), /چهل/); assert.match(await source.innerText(), /شصت/); assert.equal((await mine()).session.sources[0].version, fact.version);
        // looking at a section is not sending it: the request has the question and the item, not its neighbour
        await s.getByRole('button', { name: 'درخواست برای ابزار دیگر' }).click(); const ask = page.getByRole('dialog'); await ask.getByRole('checkbox', { name: /^فقط همین‌هایی که انتخاب کرده‌ام/ }).waitFor();
        const sent = async () => { const [r] = await Promise.all([page.waitForResponse((r) => r.request().method() === 'POST' && /ai-requests|packs/.test(r.url()) && r.request().postData()?.includes('"only":true'), { timeout: 8000 }), ask.locator('.mb-dialog__foot').getByRole('button', { name: /^کپی/ }).click()]); return r.text(); };
        await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied = t; } } }); });
        await sent(); const text = await page.evaluate(() => window.__copied); assert.ok(text.includes(q) && text.includes('شصت هزار'), 'the question or the item did not go'); assert.ok(!text.includes(other.title), 'the rest of the section went along');
        while (await page.getByRole('dialog').count()) { await page.keyboard.press('Escape'); await settled(page); }
        // a new text for the item is a proposal: today's stays until she says yes
        await source.getByRole('button', { name: `کارهای ${item}` }).click(); await page.getByRole('menuitem', { name: 'پیشنهاد متن تازه…' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'ثبت پیشنهاد' }).click(); await page.getByRole('dialog').waitFor({ state: 'detached' });
        const o = (await api('GET', '/state')).objects.find((x) => x.id === fact.id); assert.equal(o.content, 'پیک شصت هزار تومان است.', '«مبنا» changed without her yes'); assert.equal(o.draft?.content, 'از این‌جا');
        // the result, as an output, stands on the version she had; the session is still here, and Home leads back to it
        await s.getByRole('button', { name: 'ثبت نتیجه' }).click(); await page.getByRole('menuitem', { name: 'خروجی' }).click(); await page.getByRole('dialog').locator('.mb-dialog__foot .mb-btn--primary').click(); await page.getByRole('dialog').waitFor({ state: 'detached' });
        const used = (await api('GET', '/state')).deliverables.find((d) => d.content === 'از این‌جا').usedContext; assert.deepEqual(used.map((u) => [u.id, u.version]), [[fact.id, fact.version]]);
        await nav(page, 'خانه'); await page.getByTestId('home-resume').getByRole('button', { name: new RegExp(`ارسال رایگان ${id}`) }).first().click(); await s.waitFor(); assert.equal(await draft.inputValue(), 'از این‌جا');
      } finally { await page.unrouteAll({ behavior: 'ignoreErrors' }); await ctx.close(); }
    }
  });
  await guard('«افزودن» pressed while a closed box is still leaving opens the box, also after two boxes in a row (the leaving copy is never taken for an open dialog); and with every box closed the page is free', async () => {
    for (const width of [1360, 390]) { // not 1280: in Safari's engine the side menu may change there while a box is open (layout.md)
      const { ctx, page } = await open(width);
      try {
        await sample(page); await nav(page, 'فکر');
        const add = () => (width < 768 ? page.getByTestId('quick-capture-fab') : page.getByRole('button', { name: 'افزودن' }).first());
        await add().click(); await page.getByRole('dialog').waitFor(); await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'hidden' }); // its code is here
        const r = await (await add().elementHandle()).evaluate(async (btn) => {
          const frames = async (n) => { for (let i = 0; i < n; i++) await new Promise((f) => requestAnimationFrame(f)); };
          const real = () => [...document.querySelectorAll('[role=dialog]')].filter((d) => !d.closest('[aria-hidden=true]')).length;
          const until = async (n) => { for (let i = 0; i < 120 && real() !== n; i++) await frames(1); await frames(2); };
          // the exit is held on screen, so the presses fall inside it on any machine
          const slow = document.createElement('style'); slow.textContent = '.mb-dialog-layer[data-state=closed] .mb-dialog { animation-duration: 20s !important; }'; document.head.append(slow);
          for (let i = 0; i < 2; i++) { btn.click(); await until(1); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await until(0); }
          const leaving = [...document.querySelectorAll('.mb-dialog-layer[data-state=closed]')]; const reachable = leaving.filter((l) => !l.hasAttribute('inert')).length;
          btn.click(); await until(1); const opened = real(); slow.remove();
          return { leaving: leaving.length, reachable, opened };
        });
        assert.ok(r.leaving >= 2, `the exits were not on screen: ${r.leaving}`); assert.equal(r.reachable, 0, 'a leaving copy can be reached'); assert.equal(r.opened, 1, 'the third press opened nothing');
        // two boxes at once: words in the box, so closing asks first, and «دور ریختن» closes the question and the box under it together
        const box = page.getByRole('dialog'); await box.locator('textarea').fill('الف'); await page.keyboard.press('Escape');
        await page.getByRole('alertdialog').getByRole('button', { name: 'دور ریختن' }).click(); await box.waitFor({ state: 'hidden' });
        await page.waitForFunction(() => !document.querySelector('.mb-dialog-layer'));
        assert.deepEqual(await page.evaluate(() => [document.querySelectorAll('body > [inert]').length, document.body.style.overflow]), [0, ''], 'the page was left locked');
      } finally { await ctx.close(); }
    }
  });
  await guard('§۱۱۰ · a pasted letter can be kept whole as a note; a line of it goes to «مبنا» as any of the five kinds and the note stays; the whole note becomes a thought and comes back', async () => {
    for (const width of [1280, 390]) {
      const { ctx, page } = await open(width);
      try {
        await sample(page); await nav(page, 'فکر');
        const id = Date.now(); const line = `شمارهٔ دفتر ${id} است`; const letter = `## سلام، نامهٔ ${id}\n${line}\nکی می‌رسد؟`;
        await (width < 768 ? page.getByTestId('quick-capture-fab') : page.getByRole('button', { name: 'افزودن' }).first()).click();
        const dlg = page.getByRole('dialog'); await dlg.locator('textarea').fill(letter);
        assert.equal(await dlg.getByTestId('answer-block').count(), 0, 'a pasted text was cut by itself');
        await dlg.getByRole('button', { name: 'ذخیره به‌عنوان یادداشت' }).click(); await dlg.waitFor({ state: 'hidden' }); await nav(page, 'یادداشت');
        const row = page.getByTestId('notes-list').locator('li').filter({ hasText: `نامهٔ ${id}` }); await row.waitFor(); const note = await openNote(page, row);
        await note.getByRole('button', { name: /علامت‌گذاری: شمارهٔ دفتر/ }).click();
        await page.getByRole('menuitem', { name: 'به مبنا…' }).click();
        assert.equal(await page.locator('#context-content').inputValue(), line);
        const kinds = page.getByRole('dialog').getByRole('radiogroup', { name: 'نوع' });
        for (const k of ['واقعیت', 'مشاهده', 'تصمیم', 'اصل', 'خط قرمز']) assert.equal(await kinds.getByText(k, { exact: true }).count(), 1, k);
        await kinds.getByText('خط قرمز', { exact: true }).click();
        assert.match(await page.getByTestId('reach-sentence').innerText(), /همه/, 'a red line starts where every new one does');
        await kinds.getByText('واقعیت', { exact: true }).click(); await givePlace(page);
        await page.locator('.mb-dialog__foot .mb-btn--primary').last().click();
        await note.getByRole('button', { name: 'در مبنا' }).waitFor();
        // the news of that second window stands above the first one's footer, never on its buttons (overlays.md «پیام گذرا»)
        await page.locator('.mb-toast').getByRole('button', { name: 'واگرد' }).waitFor();
        assert.ok(await page.evaluate(() => { const toast = document.querySelector('.mb-toast-slot:not([data-state=closed]) .mb-toast').getBoundingClientRect(); const foot = [...document.querySelectorAll('.mb-dialog__foot')].at(-1).getBoundingClientRect(); return toast.bottom <= foot.top || toast.top >= foot.bottom; }), 'the news lies over the footer of the window under it');
        assert.equal(await note.getByTestId('note-lines').locator('[data-line]').count(), 3, 'the note lost a line');
        // §۱۳۲: a heading is read as a heading, and its line keeps its own «⋯»
        await note.getByTestId('note-lines').getByRole('heading', { name: `سلام، نامهٔ ${id}`, exact: true }).waitFor();
        assert.ok(!(await note.getByTestId('note-lines').innerText()).includes('##'), 'the mark is shown raw');
        await note.getByRole('button', { name: `علامت‌گذاری: سلام، نامهٔ ${id}`, exact: true }).waitFor();
        await note.getByRole('button', { name: 'کارهای یادداشت' }).click();
        await page.getByRole('menuitem', { name: 'تبدیل به فکر' }).click();
        await note.waitFor({ state: 'detached' }); await row.waitFor({ state: 'detached' });
        await page.locator('.mb-toast').getByRole('button', { name: 'واگرد' }).last().click();
        await row.waitFor();
      } finally { await ctx.close(); }
    }
  });
  await guard('§۱۱۰ · the kinds of «افزودن» fit at 320 and with text at 200%: every word whole, inside its box, and the box does not scroll sideways', async () => {
    for (const [width, scale] of [[320, 1], [390, 2], [1280, 2]]) {
      const { ctx, page } = await open(width);
      try {
        await sample(page);
        if (scale > 1) await page.addStyleTag({ content: `html{font-size:${scale * 100}% !important}` });
        await (width < 768 ? page.getByTestId('quick-capture-fab') : page.getByRole('button', { name: 'افزودن' }).first()).click();
        const kinds = page.getByRole('dialog').getByRole('radiogroup', { name: 'چه چیزی اضافه می‌کنی؟' }); await kinds.waitFor(); await page.waitForTimeout(400);
        const bad = await kinds.evaluate((g) => {
          const box = g.getBoundingClientRect(); const dlg = g.closest('[role=dialog]').getBoundingClientRect();
          const out = [...g.querySelectorAll('*')].filter((e) => e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
            .filter((e) => { const r = document.createRange(); r.selectNodeContents(e); const t = r.getBoundingClientRect(); return t.left < box.left - 1 || t.right > box.right + 1 || e.scrollWidth > e.clientWidth + 1; }).map((e) => e.textContent);
          return { out, wide: box.left < dlg.left || box.right > dlg.right, rows: g.scrollWidth - g.clientWidth };
        });
        assert.deepEqual(bad, { out: [], wide: false, rows: 0 }, `${width} × ${scale}`);
      } finally { await ctx.close(); }
    }
  });
  await guard('§۱۰۶ · a thought is in «فکر» once: written with no kind, then called an idea, it is never a note too; set aside, it is still readable', async () => {
    const { ctx, page } = await open(1280);
    try {
      await sample(page);
      await nav(page, 'فکر');
      const noteLink = async () => { await nav(page, 'یادداشت'); const n = (await page.getByTestId('notes-list').getByRole('heading', { level: 2 }).textContent()).trim(); await nav(page, 'فکر'); return n; };
      const notesBefore = await noteLink();
      const text = `نگهبان یک‌بار ${Date.now()}`;
      await page.getByRole('button', { name: 'افزودن' }).first().click();
      const dialog = page.getByRole('dialog').first(); await dialog.waitFor();
      await dialog.getByLabel('چه چیزی به ذهنت رسید؟').fill(text);
      await dialog.getByRole('button', { name: 'افزودن فکر' }).click();
      const row = page.locator('main li[data-knowledge]').filter({ hasText: text });
      await row.waitFor(); await dialog.waitFor({ state: 'hidden' });
      assert.equal(await noteLink(), notesBefore, 'a new thought was counted as a note');
      const menu = async (name) => { await row.getByRole('button', { name: 'کارهای بیشتر برای فکر' }).click(); await page.getByRole('menuitem', { name, exact: true }).click(); };
      assert.ok(!(await row.getByTestId('facts').allInnerTexts()).join(' ').includes('فکر'), 'a kindless row says «فکر» in the list of thoughts');
      await menu('ویرایش');
      await page.getByRole('dialog').getByTestId('thought-kind').getByText('ایده', { exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'ذخیره' }).click();
      await row.getByTestId('facts').getByText('ایده').waitFor();
      assert.equal(await noteLink(), notesBefore, 'a kind made it a note');
      await menu('کنار گذاشتن');
      await row.waitFor({ state: 'detached' });
      assert.equal(await noteLink(), notesBefore, 'setting it aside made it a note');
      // beside the open ones' name, in sight without scrolling (§۱۲۵); a thought with no kind says no kind here, and the way back is in the same spot
      const toClosed = page.getByTestId('thinking-to-closed'); await page.evaluate(() => scrollTo(0, 0)); const at = await toClosed.boundingBox();
      assert.ok(at.y + at.height <= page.viewportSize().height, 'nobody finds the closed thoughts'); await toClosed.click();
      assert.equal(await page.locator('main [aria-label="فکرهای باز"]').count(), 0); await page.getByTestId('thinking-to-open').waitFor();
      const closed = page.getByTestId('thinking-closed').locator('li').filter({ hasText: text });
      await closed.waitFor();
      await closed.getByText(/کنار گذاشته شد/).waitFor(); // the row says how it was closed
      await closed.getByRole('button', { name: 'تاریخچه' }).click();
      await page.getByRole('dialog').getByTestId('thought-path').waitFor(); await page.getByRole('dialog').getByText(text).first().waitFor(); // her words, whole
      await page.getByRole('dialog').getByRole('button', { name: 'بستن' }).last().click();
      await closed.getByRole('button', { name: 'باز کردن دوباره' }).click();
      await closed.waitFor({ state: 'detached' });
    } finally { await ctx.close(); }
  });

  await guard('the review of several items on a phone: after «ثبت N مورد» the row that stayed says why and is on screen, the others are saved', async () => {
    const { ctx, page } = await open(390); await sample(page);
    try {
      await nav(page, 'خروجی‌ها');
      await page.getByTestId('quick-capture-fab').click();
      const dialog = page.getByRole('dialog').last();
      const facts = ['یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه', 'ده'].map((n) => `## واقعیت: آزمون ماندن ردیف ${n}\nمتن آزمایشی شمارهٔ ${n} برای همین نگهبان.`);
      await dialog.locator('textarea').first().fill([...facts, '## مشاهده: دیدار آزمایشی نگهبان\nسه نفر یک پرسش مشترک داشتند.'].join('\n\n'));
      await dialog.getByRole('button', { name: CUT }).click();
      await dialog.getByRole('button', { name: /^ثبت ۱۱ مورد$/ }).click();
      const why = dialog.getByText('روز این مشاهده را بگو');
      await why.waitFor(); await page.waitForLoadState('networkidle'); await settled(page);
      assert.equal(await dialog.getByTestId('stored-rows').locator('li').count(), 10, 'the other rows are saved');
      const at = await why.evaluate((e) => { const r = e.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { top: r.top, bottom: r.bottom, h: innerHeight, seen: !!hit && (hit === e || e.contains(hit) || hit.contains(e)) }; });
      assert.ok(at.top >= 0 && at.bottom <= at.h && at.seen, `the reason is off screen: ${JSON.stringify(at)}`);
    } finally { await ctx.close(); }
  });
  step('§۹۸ · her own things before the template\'s; a link\'s scope ends with its errand; an answer comes back as an output');
  /** a new space with one thought in it, on its Home */
  const freshSpace = async (page, name, thought) => {
    await page.getByRole('button', { name: /^فضا: / }).first().click();
    await page.getByRole('menuitem', { name: /فضای تازه/ }).first().click();
    await page.getByLabel('نام فضا', { exact: true }).fill(name);
    await page.getByRole('button', { name: 'افزودن فضا' }).click();
    await page.getByRole('button', { name: 'نوشتن اولین فکر' }).click();
    await page.getByRole('dialog').getByLabel('چه چیزی به ذهنت رسید؟').fill(thought);
    await page.getByRole('dialog').getByRole('button', { name: 'افزودن فکر' }).click();
    await page.locator('#home-first').waitFor();
  };
  await guard('§۹۸ a space made from «مبنا» opens its Home; the first thought leads Home, and no template question stands beside it', async () => {
    for (const width of [1280, 390]) {
      const { ctx, page } = await open(width);
      try {
        await nav(page, 'مبنا');
        await freshSpace(page, `نگهبان ${width}`, 'اجارهٔ خانه این ماه ۱۸ میلیون است');
        const at = await page.evaluate(() => { const y = (e) => e.getBoundingClientRect().top; const own = [...document.querySelectorAll('main *')].filter((e) => !e.children.length && e.textContent.includes('اجارهٔ خانه')); return { first: y(document.getElementById('home-first')), own: own.map(y) }; });
        assert.equal(at.own.length, 1, 'her thought is on Home once, not again in the margin');
        assert.ok(at.first < at.own[0], `[${width}] ${JSON.stringify(at)}`);
        const main = await page.locator('main').innerText();
        assert.deepEqual([/۰ مورد/.test(main), main.match(/۱ فکر باز/g)?.length], [false, 1], `[${width}] a zero, or one count said twice`);
      } finally { await ctx.close(); }
    }
  });
  await guard('§۱۲۹ Home asks nothing of a template\'s own; a picked section that holds nothing is said in the request, in the window and in the text', async () => {
    for (const width of [1280, 390]) {
      const { ctx, page } = await open(width);
      try {
        await freshSpace(page, `نگهبان خالی ${width}`, 'یک فکر');
        const { bare, held } = await page.evaluate(async (name) => {
          const headers = { 'content-type': 'application/json', 'x-mabda-user': localStorage.getItem('mabda_user_id') };
          const w = (await (await fetch('/api/workspaces', { headers })).json()).workspaces.find((x) => x.name === name);
          const { nodes } = await (await fetch(`/api/workspaces/${w.id}/state`, { headers })).json();
          const [a, b] = nodes.filter((n) => !nodes.some((k) => k.parentId === n.id));
          await fetch(`/api/workspaces/${w.id}/objects`, { method: 'POST', headers, body: JSON.stringify({ type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'یک واقعیت', content: 'متنی', nodeId: b.id }) });
          return { bare: a.label, held: b.label };
        }, `نگهبان خالی ${width}`);
        await page.reload({ waitUntil: 'networkidle' }); await page.locator('main h1').first().waitFor();
        await nav(page, 'خانه');
        assert.doesNotMatch(await page.locator('main').innerText(), /کم است|؟/, `[${width}] Home asks for something she never set`);
        await page.getByRole('button', { name: 'درخواست برای ابزار دیگر' }).first().click();
        const d = page.getByRole('dialog');
        await d.getByRole('button', { name: /^تغییر بخش/ }).click();
        await d.getByRole('checkbox', { name: held, exact: true }).first().check({ force: true });
        await d.getByRole('checkbox', { name: bare, exact: true }).first().check({ force: true });
        const line = d.getByTestId('request-empty'); await line.waitFor();
        const said = await line.innerText();
        assert.ok(said.includes(`«${bare}»`) && !said.includes(`«${held}»`), `[${width}] ${said}`);
        await d.getByRole('button', { name: /جزئیات$/ }).click(); await d.getByRole('button', { name: 'متن کامل' }).click();
        const text = await d.locator('textarea[readonly]').inputValue();
        assert.match(text.slice(text.indexOf('## بخش‌های خالی')), new RegExp(`- .*${bare}`), 'the text says the same');
        await putAway(page, [`نگهبان خالی ${width}`]);
      } finally { await ctx.close(); }
    }
  });
  await guard('§۹۸ the news of a copy is not left over the answer she is pasting; a request with no item behind it promises no tie', async () => {
    const { ctx, page } = await open(390);
    try {
      await freshSpace(page, 'نگهبان جواب', 'قرارداد را تمدید کنم یا نه');
      await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => {} } }); });
      await page.getByRole('button', { name: 'درخواست برای ابزار دیگر' }).first().click();
      await page.getByRole('dialog').getByRole('button', { name: 'کپی', exact: true }).click();
      const news = page.locator('.mb-toast').filter({ hasText: 'کپی شد' });
      await news.waitFor();
      // she closes the request, and the message lies under her resting pointer in the very moment she goes on: that keeps it only while it does
      await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' }); await settled(page); await news.hover(); await page.waitForTimeout(1600);
      await page.getByRole('main').getByRole('button', { name: ANSWER }).first().evaluate((b) => b.click());
      const box = page.getByRole('dialog').getByLabel('متن', { exact: true });
      await box.waitFor(); await page.mouse.move(5, 5);
      await news.waitFor({ state: 'detached', timeout: 1500 }).catch(() => { throw new Error('the news of the copy is still over the paste'); });
      await box.fill('یک سال تمدید کن.\n\nبازار تا تابستان روشن نیست.');
      await page.getByTestId('request-field').waitFor();
      assert.doesNotMatch(await page.getByRole('dialog').innerText(), /وصل می‌ماند|۰ مورد|بر اساس ساختار/);
    } finally { await ctx.close(); }
  });
  await guard('§۹۸ a thought on its way to «مبنا» as an observation shows its day first; saving closes the thought, «واگرد» opens it again', async () => {
    const { ctx, page } = await open(390);
    try {
      await freshSpace(page, 'نگهبان مشاهده', 'دیروز دیدم در پارکینگ شکسته است');
      await nav(page, 'فکر');
      const act = page.getByRole('button', { name: 'به مبنا', exact: true });
      await act.first().click();
      await page.getByRole('menuitem', { name: 'مشاهده…' }).click();
      const form = page.getByRole('dialog');
      await form.getByText('کی؟', { exact: true }).waitFor();
      assert.equal(await page.locator('#context-content').inputValue(), 'دیروز دیدم در پارکینگ شکسته است');
      // it was written on Home, in no section: none is filled in for her, and the press says what is missing
      await page.locator('.mb-dialog__foot .mb-btn--primary').last().click(); await form.getByRole('alert').getByText('بخشش را انتخاب کن.').waitFor(); await givePlace(page);
      await page.locator('.mb-dialog__foot .mb-btn--primary').last().click();
      await page.locator('.mb-toast').getByRole('button', { name: 'واگرد' }).waitFor();
      assert.equal(await act.count(), 0, 'the thought is closed');
      await page.locator('.mb-toast').getByRole('button', { name: 'واگرد' }).click();
      await act.first().waitFor();
    } finally { await ctx.close(); }
  });
  await guard('§۹۸ a long note goes from the canvas to the form of an observation whole; closing, saving and «واگرد» leave the note as it was', async () => {
    const { ctx, page } = await open(1280);
    try {
      let wid;
      page.on('request', (r) => { wid = r.url().match(/workspaces\/([^/]+)\/state/)?.[1] ?? wid; });
      await freshSpace(page, 'نگهبان یادداشت', 'یک فکر');
      const api = (method, path, data) => page.evaluate(async ([m, u, b]) => (await fetch(`/api/workspaces/${u}`, { method: m, headers: { 'content-type': 'application/json', 'x-mabda-kinds': '2' }, body: b ? JSON.stringify(b) : undefined })).json(), [method, `${wid}/${path}`, data]);
      const text = ['آنچه در بازدید دیدم:', ...Array.from({ length: 8 }, (_, i) => `- نکتهٔ ${i + 1}: دیوار اتاق پشتی نم دارد و رنگش از پایین پوسته شده است.`), '', 'پایان یادداشت.'].join('\n');
      assert.ok(text.length > 400);
      const { note } = await api('POST', 'canvas/free/notes', { content: text });
      await api('PUT', `canvas/free/items/${note.id}`, { x: 60, y: 60 });
      const now = async () => { const s = await api('GET', 'state'); return [s.notes.find((n) => n.id === note.id)?.content, s.objects.filter((o) => o.source?.noteId === note.id && o.status !== 'Archived').map((o) => o.content)]; };
      await page.reload({ waitUntil: 'networkidle' });
      await nav(page, 'فکر'); await radio(page, 'بوم');
      const toForm = async () => {
        await page.getByRole('button', { name: /متناسب/ }).first().click(); await settled(page);
        await page.getByText('آنچه در بازدید دیدم').first().click({ button: 'right' });
        await page.getByRole('menuitem', { name: 'به مبنا…' }).click();
        await page.getByRole('dialog').getByRole('button', { name: 'مشاهده…' }).click();
        await page.locator('#context-content').waitFor();
      };
      await toForm();
      assert.equal(await page.locator('#context-content').inputValue(), text);
      await page.keyboard.press('Escape'); await page.locator('#context-content').waitFor({ state: 'detached' });
      assert.deepEqual(await now(), [text, []], 'closed without saving');
      await toForm(); await givePlace(page);
      await page.locator('.mb-dialog__foot .mb-btn--primary').last().click();
      const undo = page.locator('.mb-toast').getByRole('button', { name: 'واگرد' });
      await undo.waitFor({ timeout: 5000 });
      assert.deepEqual(await now(), [text, [text]], 'saved');
      await undo.click(); await page.locator('.mb-toast').filter({ hasText: 'برگشت' }).waitFor();
      assert.deepEqual(await now(), [text, []], 'taken back');
    } finally { await ctx.close(); }
  });
  await guard('§۱۲۶ a thought offers the same acts whatever its kind, and its card on the canvas offers them by the same names and carries them out', async () => {
    const { ctx, page } = await open(1280);
    try {
      let wid;
      page.on('request', (r) => { wid = r.url().match(/workspaces\/([^/]+)\/state/)?.[1] ?? wid; });
      await freshSpace(page, 'نگهبان منوها', 'یک فکر');
      const api = (method, path, data) => page.evaluate(async ([m, u, b]) => (await fetch(`/api/workspaces/${u}`, { method: m, headers: { 'content-type': 'application/json', 'x-mabda-kinds': '2' }, body: b ? JSON.stringify(b) : undefined })).json(), [method, `${wid}/${path}`, data]);
      const kinds = { 'جعبهٔ چوبی بهتر است': 'ایده', 'چند نفر برمی‌گردند': 'سؤال', 'مشتری صبر می‌کند': 'فرض', 'روزانه یا هفتگی': 'تصمیم باز' };
      for (const [t, k] of Object.entries(kinds)) await api('POST', 'notes', { nodeId: (await api('GET', 'state')).nodes[0].id, content: `[${k}] ${t}` });
      const card = await api('POST', 'canvas/free/notes', { content: '[ایده] کارت روی بوم' });
      await api('PUT', `canvas/free/items/${card.note.id}`, { x: 60, y: 60 });
      await page.reload({ waitUntil: 'networkidle' });
      await nav(page, 'فکر');
      const names = async () => { await page.getByRole('menuitem').first().waitFor(); return (await page.getByRole('menuitem').allInnerTexts()).map((x) => x.trim()); };
      const listed = {};
      for (const t of Object.keys(kinds)) {
        await page.locator('li[id^=thought-]', { hasText: t }).getByRole('button', { name: 'کارهای بیشتر برای فکر' }).click();
        listed[t] = await names(); await page.keyboard.press('Escape'); await page.getByRole('menu').waitFor({ state: 'detached' });
      }
      const [idea, ...rest] = Object.values(listed);
      // where it belongs is an act of the thing, so a note has it in its own view too, and it is taken back by one press
      const { nodes } = await api('GET', 'state'); const kept = (await api('POST', 'notes', { nodeId: nodes[0].id, content: 'صورت‌جلسهٔ دیروز', as: 'note' })).note;
      await api('POST', 'nodes', { label: 'بخش دیگر' }); await page.reload({ waitUntil: 'networkidle' }); await nav(page, 'یادداشت');
      const placeOf = async () => (await api('GET', 'state')).notes.find((n) => n.id === kept.id).nodeId;
      await (await openNote(page, page.locator('li', { hasText: 'صورت‌جلسهٔ دیروز' }))).getByRole('button', { name: 'کارهای یادداشت' }).click(); await page.getByRole('menuitem', { name: 'تغییر بخش…' }).click();
      const m = page.getByRole('dialog', { name: 'تغییر بخش' }); await m.getByRole('button', { name: /دربارهٔ من|بخش/ }).first().click();
      await page.getByRole('option', { name: /بخش دیگر/ }).or(page.getByRole('treeitem', { name: /بخش دیگر/ })).or(page.getByRole('button', { name: 'بخش دیگر', exact: true })).last().click();
      await m.getByRole('button', { name: 'تغییر بخش', exact: true }).click();
      const back = page.locator('.mb-toast').getByRole('button', { name: 'واگرد' }); await back.waitFor(); assert.notEqual(await placeOf(), kept.nodeId);
      await back.click(); await page.locator('.mb-toast').filter({ hasText: 'برگشت' }).waitFor(); assert.equal(await placeOf(), kept.nodeId);
      assert.ok(idea.includes('ویرایش') && idea.includes('کنار گذاشتن'), idea.join(' · '));
      for (const other of rest) assert.deepEqual(other, idea);
      // and an item of «مبنا», from the menu of its own window: the window gives way to the same small one
      const item = (await api('POST', 'objects', { type: 'Fact', title: 'ساعت کار', content: 'هشت تا چهار', status: 'Confirmed', provenance: 'User Input', nodeId: nodes[0].id })).object;
      await page.reload({ waitUntil: 'networkidle' }); await nav(page, 'مبنا'); await page.getByText('ساعت کار', { exact: true }).locator('visible=true').first().click();
      await page.getByRole('dialog').getByRole('button', { name: 'بیشتر', exact: true }).click(); await page.getByRole('menuitem', { name: 'تغییر بخش…' }).click();
      await m.waitFor(); assert.equal(await page.getByRole('dialog').count(), 1); await m.getByRole('button', { name: /دربارهٔ من|بخش/ }).first().click();
      await page.getByRole('option', { name: /بخش دیگر/ }).or(page.getByRole('treeitem', { name: /بخش دیگر/ })).or(page.getByRole('button', { name: 'بخش دیگر', exact: true })).last().click();
      await m.getByRole('button', { name: 'تغییر بخش', exact: true }).click(); await page.locator('.mb-toast').filter({ hasText: 'محل نگهداری به' }).getByRole('button', { name: 'واگرد' }).waitFor();
      assert.notEqual((await api('GET', 'state')).objects.find((o) => o.id === item.id).nodeId, item.nodeId);
      await nav(page, 'فکر');
      await radio(page, 'بوم'); await page.getByRole('button', { name: /متناسب/ }).first().click(); await settled(page);
      const onCard = async (row) => { await page.locator('.canvas-card', { hasText: 'کارت' }).first().click({ button: 'right' }); const all = await names(); if (row) await page.getByRole('menuitem', { name: row, exact: true }).click(); return all; };
      const cardRows = await onCard('ویرایش');
      assert.deepEqual(cardRows.filter((x) => idea.includes(x)), idea, cardRows.join(' · '));
      const d = page.getByRole('dialog', { name: 'ویرایش فکر' }); await d.waitFor();
      await d.getByRole('textbox').first().fill('کارت تازه روی بوم'); await d.getByRole('button', { name: 'ذخیره', exact: true }).click(); await d.waitFor({ state: 'detached' });
      await page.locator('.canvas-card', { hasText: 'کارت تازه روی بوم' }).first().waitFor();
      await onCard('تغییر بخش…'); await page.getByRole('dialog').getByRole('button', { name: 'تغییر بخش', exact: true }).waitFor(); await settled(page);
      await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' });
      await onCard('کنار گذاشتن'); await page.locator('.canvas-card', { hasText: 'کارت تازه روی بوم' }).waitFor({ state: 'detached' });
      assert.equal((await api('GET', 'state')).thoughts.find((t) => t.text === 'کارت تازه روی بوم')?.status === 'open', false);
      assert.ok((await api('DELETE', '', { confirmName: 'نگهبان منوها' })).workspaces); // a person has room for LIMITS.workspaces spaces, and later guards make their own
    } finally { await ctx.close(); }
  });
  await guard('§۱۲۲ «متناسب‌سازی» keeps the cards\' names, every «بزرگ‌نمایی» after it keeps a whole card on the stage, and bare board offers the way back', async () => {
    const { ctx, page } = await open(1280);
    try {
      let wid;
      page.on('request', (r) => { wid = r.url().match(/workspaces\/([^/]+)\/state/)?.[1] ?? wid; });
      await freshSpace(page, 'نگهبان زوم بوم', 'یک فکر');
      const api = (method, path, data) => page.evaluate(async ([m, u, b]) => (await fetch(`/api/workspaces/${u}`, { method: m, headers: { 'content-type': 'application/json', 'x-mabda-kinds': '2' }, body: JSON.stringify(b) })).json(), [method, `${wid}/${path}`, data]);
      // an L: a column at the start edge and a row beside its top; the middle of the whole is bare board
      const spots = [...Array.from({ length: 17 }, (_, i) => [1200, 60 + i * 150]), [60, 60], [440, 60], [820, 60]];
      for (const [n, [x, y]] of spots.entries()) { const { note } = await api('POST', 'canvas/free/notes', { content: `یادداشت شمارهٔ ${n + 1} روی بوم` }); await api('PUT', `canvas/free/items/${note.id}`, { x, y }); }
      await page.reload({ waitUntil: 'networkidle' });
      await nav(page, 'فکر'); await radio(page, 'بوم');
      const stage = page.getByTestId('canvas-stage');
      const cards = () => stage.evaluate((s) => { const b = s.getBoundingClientRect(); const r = [...s.querySelectorAll('[data-item-id]')].map((e) => e.getBoundingClientRect()); return { seen: r.filter((c) => c.right > b.left && c.left < b.right && c.bottom > b.top && c.top < b.bottom).length, whole: r.filter((c) => c.left >= b.left - 1 && c.right <= b.right + 1 && c.top >= b.top - 1 && c.bottom <= b.bottom + 1).length }; });
      await page.getByRole('button', { name: /متناسب/ }).first().click(); await settled(page);
      assert.ok(await stage.locator('[data-card-title]').count() > 0, 'the whole shows shapes without a name');
      const more = page.getByRole('button', { name: 'بزرگ‌نمایی', exact: true });
      for (let i = 0; i < 10 && await more.isEnabled(); i++) { await more.click(); await settled(page); assert.ok((await cards()).whole > 0, `zoom step ${i + 1}: no whole card on the stage`); }
      const b = await stage.boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.wheel(-6000, 0); await page.mouse.wheel(0, 6000);
      const back = page.getByTestId('canvas-nearest');
      await back.waitFor(); assert.equal((await cards()).seen, 0);
      await back.click(); await back.waitFor({ state: 'detached' });
      assert.ok((await cards()).whole > 0, 'back on a card');
    } finally { await ctx.close(); }
  });
  await guard('§۱۵۴ tidying a board is one act: refused in the middle, no card has moved; done, «واگرد» takes all of them back', async () => {
    const { ctx, page } = await open(1280);
    try {
      let wid;
      page.on('request', (r) => { wid = r.url().match(/workspaces\/([^/]+)\/state/)?.[1] ?? wid; });
      await freshSpace(page, 'نگهبان مرتب کردن', 'یک فکر');
      const api = (method, path, data) => page.evaluate(async ([m, u, b]) => (await fetch(`/api/workspaces/${u}`, { method: m, headers: { 'content-type': 'application/json', 'x-mabda-kinds': '2' }, body: b ? JSON.stringify(b) : undefined })).json(), [method, `${wid}/${path}`, data]);
      const ids = [];
      for (const [n, [x, y]] of [[37, 500], [61, 41], [700, 333]].entries()) { const { note } = await api('POST', 'canvas/free/notes', { content: `یادداشت پراکندهٔ ${n + 1}` }); ids.push(note.id); await api('PUT', `canvas/free/items/${note.id}`, { x, y }); }
      const places = async () => { const { canvas } = await api('GET', 'state'); return ids.map((id) => canvas.free.find((i) => i.itemRef === `note:${id}`)).map((i) => [i.x, i.y]); };
      const was = await places();
      await page.reload({ waitUntil: 'networkidle' });
      await nav(page, 'فکر'); await radio(page, 'بوم');
      const onPage = () => page.evaluate(() => [...document.querySelectorAll('[data-testid=canvas-stage] [data-item-id]')].map((e) => [e.dataset.itemId, e.style.transform || `${e.style.left},${e.style.top}`]).sort());
      await page.locator('[data-testid=canvas-stage] [data-item-id]').nth(ids.length - 1).waitFor();
      let seen = await onPage(); for (let k = 0; k < 20; k++) { await wait(100); const now = await onPage(); if (JSON.stringify(now) === JSON.stringify(seen)) break; seen = now; } // the board is where it settles
      const tidy = async () => { await page.getByTestId('canvas-toolbar').getByRole('button', { name: 'بیشتر' }).click(); await page.getByRole('menuitem', { name: 'مرتب کردن' }).click(); };
      // the second act of the list is for a note that is not there: the refusal is the server's own
      await page.route('**/together', async (route) => { const sent = route.request().postDataJSON(); assert.ok(sent.acts.length > 1); sent.acts[1].path = sent.acts[1].path.replace(/[^/]+$/, 'gone'); await route.continue({ postData: JSON.stringify(sent) }); }, { times: 1 });
      await tidy();
      await page.getByText(/هیچ‌کدام از موردها ذخیره نشد/).first().waitFor();
      assert.deepEqual(await places(), was, 'a part of the board moved'); await settled(page); assert.deepEqual(await onPage(), seen, 'the page shows a move that was not stored');
      await tidy();
      await page.getByText('مرتب شد: هر بخش').first().waitFor();
      assert.notDeepEqual(await places(), was);
      await page.locator('.mb-toast').getByRole('button', { name: 'واگرد' }).click();
      await page.getByText('برگشت: مرتب کردن بوم').first().waitFor();
      assert.deepEqual(await places(), was, '«واگرد» left a card behind');
    } finally { await ctx.close(); }
  });
  await guard('§۱۲۲ «نمای کلی» on a phone: from the whole, every «بزرگ‌نمایی» leaves a whole card beside the section names, none of them under a name', async () => {
    const { ctx, page } = await open(390);
    try {
      await sample(page);
      await nav(page, 'مبنا'); await radio(page, 'نمای کلی');
      await page.getByRole('button', { name: /متناسب/ }).first().click(); await settled(page);
      for (let i = 0; i < 6; i++) {
        await page.getByTestId('canvas-toolbar').getByRole('button', { name: 'بیشتر' }).click();
        const more = page.getByRole('menuitem', { name: 'بزرگ‌نمایی' });
        if (!await more.isEnabled()) { await page.keyboard.press('Escape'); break; }
        await more.click(); await settled(page);
        const seen = await page.getByTestId('canvas-stage').evaluate((s) => {
          const b = s.getBoundingClientRect(), of = (q) => [...s.querySelectorAll(q)].map((e) => e.getBoundingClientRect());
          const cards = of('[data-item-id]').filter((c) => c.right > b.left && c.left < b.right && c.bottom > b.top && c.top < b.bottom), names = of('[data-testid="row-rail"]');
          return { whole: cards.filter((c) => c.left >= b.left - 1 && c.right <= b.right + 1 && c.top >= b.top - 1 && c.bottom <= b.bottom + 1).length, under: cards.filter((c) => names.some((n) => c.right > n.left + 1 && c.left < n.right - 1 && c.bottom > n.top + 1 && c.top < n.bottom - 1)).length };
        });
        assert.ok(seen.whole > 0 && seen.under === 0, `step ${i + 1}: ${JSON.stringify(seen)}`);
      }
    } finally { await ctx.close(); }
  });
  await guard('§۱۷۷ what waits in one section is answered on that section\'s page; Home is always the whole space', async () => {
    const { ctx, page } = await open(1280);
    try {
      await sample(page); const shown = () => page.getByTestId('waiting-queue').locator('#home-waiting').innerText(); const all = await shown();
      await nav(page, 'مبنا');
      await page.locator('main').getByRole('button', { name: /منتظر تو/ }).first().click();
      await page.getByTestId('section-page').waitFor(); await page.getByTestId('waiting-decisions').waitFor();
      await nav(page, 'خروجی‌ها'); await nav(page, 'خانه'); assert.equal(await shown(), all);
    } finally { await ctx.close(); }
  });
  await guard('§۹۸ the answer pasted right after copying a request is one output; two plain lines can be cut in one press', async () => {
    const { ctx, page } = await open(1280);
    try {
      await sample(page);
      await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => {} } }); });
      await page.getByRole('button', { name: 'درخواست برای ابزار دیگر' }).first().click();
      await page.getByRole('dialog').getByRole('button', { name: 'کپی', exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: ANSWER }).click();
      const box = page.getByRole('dialog').getByLabel('متن', { exact: true });
      await box.fill('قیمت را نگه دار.\n\nدلیل دارد: مشتری تازه است.\n\nچه زمانی دوباره بسنجیم؟');
      // the answer to a request of hers is one output, and the request is in front of her; the pieces are one press away
      assert.equal(await kindOf(page.getByRole('dialog')).on('خروجی'), true); assert.notEqual(await page.getByTestId('request-field').locator('select').inputValue(), '', 'the request is not shown');
      await page.getByRole('dialog').getByRole('button', { name: CUT }).click();
      await page.waitForFunction(() => document.querySelectorAll('[data-testid="block-mapping"]').length > 1);
    } finally { await ctx.close(); }
    const two = await open(1280);
    try {
      await sample(two.page);
      await two.page.getByRole('button', { name: 'افزودن' }).first().click();
      await two.page.getByRole('dialog').locator('textarea').fill('اجاره ۱۸ میلیون است\nقرارداد تا مهر است');
      await two.page.getByRole('dialog').getByRole('button', { name: CUT }).click();
      await two.page.waitForFunction(() => document.querySelectorAll('[data-testid="block-mapping"]').length === 2);
    } finally { await two.ctx.close(); }
  });
  await guard('promise: an untyped paragraph of a cut text is saved as a thought with no kind and is listed in «فکر»', async () => {
    const { ctx, page } = await open(1280);
    try {
      await sample(page);
      const text = `بند بی‌نوع نگهبان ${Date.now()} که فقط یک جمله است`, other = `بند دوم ${Date.now()}`;
      await page.getByRole('button', { name: 'افزودن' }).first().click();
      const dialog = page.getByRole('dialog').first();
      await dialog.waitFor();
      await dialog.locator('textarea').fill(`${text}\n\n${other}`);
      await page.getByRole('dialog').getByRole('button', { name: CUT }).click();
      const kind = page.getByRole('dialog').getByLabel('چیست؟').first();
      await kind.waitFor();
      assert.equal(await kind.inputValue(), 'thought', 'an untyped paragraph claims no kind («فکر (بدون نوع)»), not «ایده»');
      await page.getByRole('dialog').getByRole('button', { name: /^ثبت ۲ مورد$/ }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'دیدن فکرها' }).waitFor();
      await page.keyboard.press('Escape'); await settled(page);
      await nav(page, 'فکر');
      await page.locator('main').getByText(text).first().waitFor({ timeout: 5000 }).catch(() => { throw new Error('the block says «به «فکر» رفت» but the thought is not listed in «فکر»'); });
      const stored = await page.evaluate(async (t) => {
        const headers = { 'Content-Type': 'application/json', 'x-mabda-user': localStorage.getItem('mabda_user_id') };
        const ws = (await (await fetch('/api/workspaces', { headers })).json()).workspaces;
        const w = ws.find((x) => x.name === 'قهوهٔ تخصصی آنلاین');
        const st = await (await fetch(`/api/workspaces/${w.id}/state`, { headers })).json();
        return st.thoughts.find((x) => x.text.includes(t))?.kind;
      }, text);
      assert.equal(stored, null, 'stored with no kind');
    } finally { await ctx.close(); }
  });

  step('a link from one item to another: never carries text over, never drops it unasked');
  await guard('every way from an open item to another one shows THAT item\'s text; anything unsaved asks first', async () => {
    const { ctx, page } = await open(1280);
    try {
      await toStudio(page);
      // two items that name each other in «اطراف این مورد» (a dependency), read from the server: the form is compared with what is stored
      const [a, b] = await page.evaluate(async () => {
        const headers = { 'Content-Type': 'application/json', 'x-mabda-user': localStorage.getItem('mabda_user_id') };
        const w = (await (await fetch('/api/workspaces', { headers })).json()).workspaces.find((x) => x.name === 'استودیو استراتژی استایلوجیکس');
        const st = await (await fetch(`/api/workspaces/${w.id}/state`, { headers })).json();
        const live = new Map(st.objects.filter((o) => o.status === 'Confirmed' && st.objects.filter((x) => x.title === o.title).length === 1).map((o) => [o.id, o]));
        const r = st.relationships.find((x) => x.type === 'depends_on' && live.has(x.sourceId) && live.has(x.targetId));
        return [live.get(r.sourceId), live.get(r.targetId)].map((o) => ({ title: o.title, content: o.content }));
      });
      const field = page.locator('#context-content');
      const shows = async (o, why) => { await page.getByRole('dialog').getByText(o.content.trim(), { exact: false }).first().waitFor({ timeout: 3000 }).catch(async () => { throw new Error(`${why}: «${o.title}» is open without its text`); }); };
      const search = async (o) => { await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').last().locator('input').first().fill(o.title); await page.getByRole('option', { name: o.title }).first().click(); };
      const around = async (o) => { await page.getByRole('tab', { name: 'اطراف این مورد' }).click(); await page.getByTestId('around').locator('li').filter({ hasText: o.title }).getByRole('button', { name: 'باز کردن' }).first().click(); };
      const influence = async (o) => { await page.getByRole('tab', { name: 'اطراف این مورد' }).click(); await page.getByRole('dialog').getByRole('button', { name: o.title, exact: true }).first().click(); };
      const asked = page.getByText('تغییرها دور ریخته شود؟');
      const edit = async () => { await beginEdit(page); };
      await search(a); await shows(a, 'first open');
      for (const [name, way] of [['«اطراف این مورد»', around], ['what it stands on and what stands on it', influence], ['search over the form', search]]) {
        // nothing unsaved: there and back, no question
        await way(b); await shows(b, name); await way(a); await shows(a, name);
        // unsaved text: asked; «ادامهٔ ویرایش» keeps it, «دور ریختن» opens the other item with its own text
        await edit(); await field.fill('متن نیمه‌کاره');
        await way(b); await asked.waitFor({ timeout: 2000 }).catch(() => { throw new Error(`${name}: unsaved text was not asked about`); });
        await page.getByRole('button', { name: 'ادامهٔ ویرایش' }).click(); await asked.waitFor({ state: 'detached' });
        assert.equal(await field.inputValue(), 'متن نیمه‌کاره', `${name}: the unsaved text is gone`);
        await way(b); await page.getByRole('button', { name: 'دور ریختن' }).click(); await shows(b, name);
        await way(a); await shows(a, name);
      }
      // not only the text: another kind chosen and not saved is asked about too
      await edit(); await page.locator('#context-detail-form').getByRole('radio', { name: 'اصل', exact: true }).click();
      await around(b); await asked.waitFor({ timeout: 2000 }).catch(() => { throw new Error('an unsaved change of kind was not asked about'); });
      await page.getByRole('button', { name: 'دور ریختن' }).click(); await shows(b, 'after the change of kind');
      // a button that acts at once and closes the form asks too: «بایگانی» does not take unsaved writing with it
      await edit(); await field.fill('متن نیمه‌کاره');
      await page.getByRole('dialog').getByRole('button', { name: /بیشتر|کارهای دیگر/ }).last().click(); await page.getByRole('menuitem', { name: 'بایگانی' }).click();
      await asked.waitFor({ timeout: 2000 }).catch(() => { throw new Error('«بایگانی» closed the form over unsaved text'); });
      await page.getByRole('button', { name: 'ادامهٔ ویرایش' }).click(); assert.equal(await field.inputValue(), 'متن نیمه‌کاره');
      await asked.waitFor({ state: 'detached' });
      // «بستن» on «اطراف این مورد» leaves the same form: it asks too
      await page.getByRole('tab', { name: 'اطراف این مورد' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'بستن', exact: true }).last().click();
      await asked.waitFor({ timeout: 2000 }).catch(() => { throw new Error('«بستن» on «اطراف این مورد» dropped the unsaved text'); });
    } finally { await ctx.close(); }
  });

  step('§۹۴ · an item says what else she keeps under the same title, on its own page');
  await guard('the other item under the same title is named on the page and opens from there', async () => {
    const { ctx, page } = await open(1280);
    try {
      await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: /زندگی من/ }).first().click();
      await page.getByText('خانه: زندگی من').waitFor(); await settled(page);
      await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').locator('input').first().fill('اجارهٔ ماهانه');
      await page.getByRole('option', { name: /اجارهٔ ماهانه/ }).first().click();
      const open = page.locator('.mb-dialog-layer:not([data-state=closed])');
      const link = open.getByTestId('same-title').getByRole('button');
      const first = (await open.getByTestId('record-read').innerText()).trim(), other = (await link.innerText()).trim();
      assert.ok(!first.includes(other), 'the other item is named, not shown as this one');
      await link.click();
      await open.getByTestId('record-read').getByText(other, { exact: false }).waitFor({ timeout: 3000 });
      assert.ok((await open.getByTestId('same-title').innerText()).includes(first.split('\n').find((l) => l.trim()) ?? first), 'it names the one she came from');
    } finally { await ctx.close(); }
  });

  step('§۹۵ · the red lines that apply are seen while deciding, whether or not the rule can prove anything');
  await guard('red lines are seen where a decision is made; a fact has them one tap away; a red line is not measured by them', async () => {
    const { ctx, page } = await open(1280);
    try {
      await toStudio(page);
      await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').locator('input').first().fill('ثبت'); await page.getByRole('option', { name: 'افزودن به مبنا' }).first().click();
      const form = page.locator('#context-detail-form'), lines = page.getByTestId('governing-red-lines');
      const kind = (n) => form.getByRole('radio', { name: n, exact: true }).click();
      await page.locator('#context-content').fill('کار تازه را همین هفته شروع می‌کنیم.');
      await kind('تصمیم'); await lines.getByRole('listitem').first().waitFor({ timeout: 2000 });
      assert.equal(await page.getByTestId('red-line-broken').count(), 0, 'nothing is proven, so nothing is claimed');
      await kind('واقعیت'); assert.equal(await lines.getByRole('listitem').count(), 0); await lines.getByRole('button').click(); await lines.getByRole('listitem').first().waitFor({ timeout: 2000 });
      await kind('خط قرمز'); await lines.waitFor({ state: 'detached', timeout: 2000 });
    } finally { await ctx.close(); }
  });

  step('§۹۷ · a living figure pushes nothing down, plays once, holds still under a dialog, and is at rest with «کاهش حرکت»');
  for (const width of [390, 768, 1280]) await guard(`living figure at ${width}: the words stay where they were, one play, still under a dialog`, async () => {
    const { ctx, page } = await open(width);
    try {
      await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: 'فضای تازه…' }).first().click();
      await page.getByLabel('نام فضا', { exact: true }).fill(`طرح زنده ${width}`); await page.getByRole('button', { name: 'افزودن فضا' }).click();
      await page.getByRole('dialog').waitFor({ state: 'detached' }); await nav(page, 'فکر');
      const fig = page.locator('main .mb-figure'); await fig.waitFor();
      // the same words with the plain dot: the title may not sit lower with the figure
      const [withFigure, plain] = await fig.evaluate((f) => {
        const e = f.closest('.mb-empty'), top = () => e.querySelector('.mb-empty__title').getBoundingClientRect().top - e.getBoundingClientRect().top;
        const a = top(); f.style.display = 'none'; e.classList.remove('mb-empty--figure'); const b = top();
        f.style.display = ''; e.classList.add('mb-empty--figure'); return [a, b];
      });
      assert.ok(withFigure <= plain + 1, `title at ${withFigure}, ${plain} without the figure`);
      // in every empty place it is clear of the words, the buttons and the edges of the page
      const clear = (place) => fig.evaluate(async (f, [name, w]) => {
        for (let e = f.parentElement; e; e = e.parentElement) await Promise.allSettled(e.getAnimations().map((a) => a.finished)); // the view slides in: where it stands is the question
        const r = f.getBoundingClientRect(); if (!r.width) return;
        if (r.left < 0 || r.right > w) throw new Error(`${name}: outside the page`);
        for (const o of document.querySelectorAll('main :is(h1,p,button,a)')) { const q = o.getBoundingClientRect(); if (q.width && !(q.right <= r.left || q.left >= r.right || q.bottom <= r.top || q.top >= r.bottom)) throw new Error(`${name}: over «${o.textContent.slice(0, 30)}»`); }
      }, [place, width]);
      await clear('فکر');
      // does anything in it move over the next few frames?
      const moves = () => fig.evaluate(async (f) => { const at = () => [...f.querySelectorAll('[data-body]')].map((g) => g.getAttribute('transform')).join(); await new Promise((ok) => setTimeout(ok, 300)); const a = at(); await new Promise((ok) => setTimeout(ok, 400)); return a !== at(); });
      await page.waitForFunction(() => document.querySelector('main .mb-figure')?.dataset.play === 'run'); await page.waitForTimeout(500); assert.ok(await moves(), 'it does not play');
      await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').waitFor(); assert.ok(!(await moves()), 'it moves under a dialog');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => document.querySelector('main .mb-figure')?.dataset.play === 'rest', null, { timeout: 8000 });
      await nav(page, 'خانه'); await fig.waitFor(); await clear('خانه'); await nav(page, 'فکر'); assert.notEqual(await fig.getAttribute('data-play'), 'run', 'it plays again on every visit'); await page.waitForFunction(() => document.querySelector('main .mb-figure')?.dataset.play === 'rest', null, { timeout: 1500 });
      // the picture belongs to the place, not to one of its views; a table with nothing in it does not blame filters nobody set
      const view = (name) => radio(page, name);
      await view('بوم'); await page.getByText('بوم خالی است').waitFor(); assert.equal(await fig.getAttribute('data-figure'), 'thinking'); await clear('بوم فکر');
      await nav(page, 'مبنا');
      for (const v of ['نمای کلی', 'جدول']) { await view(v); await page.locator('main .mb-figure[data-figure=basis]').waitFor(); await clear(v); }
      assert.equal(await page.getByText('با این فیلترها چیزی نیست').count(), 0);
      await nav(page, 'خروجی‌ها'); await page.getByText('خروجی‌ای نداری').waitFor(); assert.ok(await fig.isVisible(), 'outputs: no figure'); await clear('خروجی‌ها');
      await nav(page, 'یادداشت'); await page.getByText('یادداشتی این‌جا نیست').waitFor(); assert.equal(await fig.getAttribute('data-figure'), 'notes'); await clear('یادداشت'); await nav(page, 'فکر');
      await page.emulateMedia({ reducedMotion: 'reduce' }); await page.reload({ waitUntil: 'networkidle' }); await nav(page, 'فکر');
      assert.equal(await fig.getAttribute('data-play'), 'rest'); assert.ok(!(await moves()));
    } finally { await ctx.close(); }
  });

  step('§۱۰۳, §۱۰۸ and §۱۹۴ · one place for the figure on every page, a size that follows the room; in the hand it stays under the hand');
  for (const width of [390, 768, 1280]) await guard(`living figure at ${width}: one place on the five pages; in the hand, under the hand, no wall on the paper, and never a jump`, async () => {
    const { ctx, page } = await open(width);
    try {
      await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: 'فضای تازه…' }).first().click();
      await page.getByLabel('نام فضا', { exact: true }).fill(`جای طرح ${width}`); await page.getByRole('button', { name: 'افزودن فضا' }).click();
      await page.getByRole('dialog').waitFor({ state: 'detached' });
      const fig = page.locator('main .mb-figure'), at = [];
      const rest = () => page.waitForFunction(() => document.querySelector('main .mb-figure')?.dataset.play === 'rest', null, { timeout: 9000 });
      const instrument = { خانه: 'pencil', یادداشت: 'front', فکر: 'last', مبنا: 'compass', 'خروجی‌ها': 'square' };
      for (const [name, part] of Object.entries(instrument)) {
        await nav(page, name); if (name === 'مبنا') await radio(page, 'جدول');
        await page.locator(`main .mb-figure [data-body=${part}]`).waitFor();
        at.push(await fig.evaluate((f) => {
          const e = f.closest('.mb-empty'), r = (x) => x.getBoundingClientRect(), t = r(e.querySelector('.mb-empty__title')), w = r(f);
          // a title that takes two lines breaks evenly, whatever the width of the phone: no word is left alone on the last line
          const title = e.querySelector('.mb-empty__title'), text = document.createRange(); text.selectNodeContents(title);
          title.style.whiteSpace = 'nowrap'; const whole = text.getBoundingClientRect().width; title.style.whiteSpace = '';
          title.style.maxInlineSize = `${whole - 2}px`; const lines = [...new Map([...text.getClientRects()].map((x) => [Math.round(x.top), Math.round(x.width)])).values()]; title.style.maxInlineSize = '';
          if (lines.length !== 2 || Math.min(...lines) < Math.max(...lines) * 0.4) throw new Error(`${f.dataset.figure}: the title breaks at ${lines}`);
          return { name: f.dataset.figure, line: Math.round(w.top - t.top), words: Math.round(t.width), gone: w.width === 0, side: w.right <= t.left };
        }));
        await rest();
        // taken anywhere, it stays under the hand; let go, it stays where it stops (a note, hung from its clip, comes back as it was); a tap brings it back without a jump
        const grab = { pencil: [170, 130], front: [120, 150], last: [180, 120], compass: [84, -53], square: [130, 173] }[part], way = { pencil: [30, 20], front: [-20, -3], last: [-30, -25], compass: [-120, -60], square: [0, -70] }[part];
        const place = (x, y) => fig.evaluate((f, [x, y]) => { const q = new DOMPoint(x, y).matrixTransform(f.getScreenCTM()); return [q.x, q.y]; }, [x, y]);
        const [x0, y0] = await place(...grab), [x1, y1] = await place(grab[0] + way[0], grab[1] + way[1]);
        await page.mouse.move(x0, y0); await page.mouse.down();
        await page.evaluate(([p, x, y]) => {
          const e = window.__body = document.querySelector(`main [data-body=${p}]`), own = window.__own = new DOMPoint(x, y).matrixTransform(e.getScreenCTM().inverse()), seen = window.__seen = [];
          const arc = document.querySelector('main [data-arc]');
          const go = (now) => { const q = own.matrixTransform(e.getScreenCTM()); seen.push([now, q.x, q.y, arc?.getAttribute('d') ? arc.getTotalLength() : 0]); window.__frame = requestAnimationFrame(go); }; go(performance.now());
        }, [part, x0, y0]);
        const where = () => page.evaluate(() => { const q = window.__own.matrixTransform(window.__body.getScreenCTM()); return [q.x, q.y]; });
        const fixed = { compass: [0, 0], front: [146, 34] }[part], pivot = await place(...(fixed ?? [0, 0]));
        for (let i = 1; i <= 24; i++) {
          const x = x0 + (x1 - x0) * i / 24, y = y0 + (y1 - y0) * i / 24; await page.mouse.move(x, y); await page.waitForTimeout(16);
          if (i % 6 === 0) { await page.waitForTimeout(40); await settled(page); const [qx, qy] = await where(); // what turns about a fixed point is under the hand by its direction
            const off = fixed ? Math.abs(Math.sin(Math.atan2(qy - pivot[1], qx - pivot[0]) - Math.atan2(y - pivot[1], x - pivot[0]))) * 90 : Math.hypot(qx - x, qy - y);
            assert.ok(off < 3, `${name}: ${Math.round(off)}px away from the hand`); }
        }
        await page.waitForTimeout(150); await page.mouse.up(); await rest(); const left = await where(), stays = Math.hypot(left[0] - x0, left[1] - y0);
        if (part === 'front') assert.ok(stays < 2, 'یادداشت: a kept sheet does not hang as it was'); else assert.ok(stays > 15, `${name}: it springs back when let go`);
        const before = await page.evaluate(() => window.__seen.length);
        await page.mouse.move(...left); await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(100); await rest();
        const back = await where(); assert.ok(Math.hypot(back[0] - x0, back[1] - y0) < 2, `${name}: a tap does not bring it back`);
        const jump = await page.evaluate(() => { cancelAnimationFrame(window.__frame); const s = window.__seen; return Math.max(...s.slice(1).map((q, i) => Math.hypot(q[1] - s[i][1], q[2] - s[i][2]) / Math.max(1, (q[0] - s[i][0]) / 16.7))); });
        // what was drawn is taken up by the instrument going back over it; it does not vanish
        if (part === 'compass') {
          const arcs = (await page.evaluate((from) => window.__seen.slice(from), before)).map((q) => q[3]), most = Math.max(...arcs), kept = arcs.slice(0, arcs.indexOf(Math.min(...arcs)) + 1);
          assert.ok(kept.filter((a) => a > most * 0.05 && a < most * 0.95).length >= 6, `the arc vanishes: ${kept.map(Math.round).join(' ')}`);
        }
        // there is no wall on the paper: the pencil writes on the sheet farthest from it
        if (name === 'فکر') {
          const [[ax, ay], ...to] = await Promise.all([[180, 178], [250, 84], [290, 120], [262, 150]].map((q) => place(...q))); // held by its middle, its tip is 60 and 32 away
          await page.mouse.move(ax, ay); await page.mouse.down(); for (const q of to) { await page.mouse.move(...q, { steps: 8 }); await page.waitForTimeout(40); } await page.mouse.up(); await rest();
          assert.ok(await page.locator('main [data-body=first] [data-trail][d]').count(), 'the pencil does not reach the sheet beside it');
        }
        const wide = (await fig.boundingBox()).width; assert.ok(jump < wide * 0.12, `${name}: it jumps ${Math.round(jump)}px in a frame`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: it widens the page`);
      }
      assert.ok(at.every((x) => x.side && !x.gone && Math.abs(x.line) <= 1 && x.words === at[0].words), JSON.stringify(at));
    } finally { await ctx.close(); }
  });

  step('§۱۳۱ and §۱۹۴ · a page ends with its own small drawing: seen only by going there, clear of everything, and never in the way of a finger');
  for (const [width, height] of [[390, 844], [1280, 900]]) await guard(`the end of a page at ${width}`, async () => {
    const { ctx, page } = await open(width, height), opened = page.viewportSize(); // in Safari's engine wider than `width`, for its bar (see `open`)
    try {
      await sample(page);
      const end = page.locator('main .mb-page-end .mb-figure'), played = new Set();
      for (const [name, view] of [['خانه'], ['فکر', 'فهرست'], ['یادداشت'], ['فکر', 'بوم'], ['مبنا', 'ساختار'], ['مبنا', 'سند'], ['مبنا', 'نمای کلی'], ['خروجی‌ها']]) {
        await nav(page, name); if (view) await radio(page, view); await page.waitForTimeout(700); // `radio` waits for the view itself: on a slow machine 700ms was still the view before it
        const long = await page.evaluate(() => { const e = document.querySelector('.mb-page-end'); const p = document.querySelector('.mb-page'); return p.getBoundingClientRect().top + scrollY + p.offsetHeight - parseFloat(getComputedStyle(p).paddingBottom) - (e?.offsetHeight ?? 0) >= document.documentElement.clientHeight; });
        assert.equal(await end.count(), !['خانه', 'بوم', 'نمای کلی'].includes(view ?? name) && long ? 1 : 0, `${name}: long = ${long}`);
        if (!(await end.count())) continue;
        assert.ok(await end.evaluate((f) => f.getBoundingClientRect().top > innerHeight), `${name}: it is seen without going there`);
        assert.equal(await end.getAttribute('data-play'), played.has(name) ? 'rest' : 'wait', `${name}: it plays once, and not before she is there`);
        await scrollTo(page, 1e7);
        if (!played.has(name)) await page.waitForFunction(() => document.querySelector('.mb-page-end .mb-figure')?.dataset.play === 'run', null, { timeout: 3000 });
        played.add(name);
        await end.evaluate((f, n) => {
          const r = f.getBoundingClientRect(), bar = document.querySelector('.mb-bottomnav')?.getBoundingClientRect();
          if (r.bottom > (bar?.height ? bar.top : innerHeight)) throw new Error(`${n}: under the bottom bar`);
          for (const o of document.querySelectorAll('.mb-page :is(h1,h2,h3,p,button,a)')) { const q = o.getBoundingClientRect(); if (q.width && !(q.right <= r.left || q.left >= r.right || q.bottom <= r.top || q.top >= r.bottom)) throw new Error(`${n}: over «${o.textContent.slice(0, 30)}»`); }

        }, name);
        // §۱۴۵: the drawing that stands in an empty place, with the same answer to a hand; only a finger that goes up or down is the page's
        await page.waitForFunction(() => document.querySelector('.mb-page-end .mb-figure')?.dataset.play === 'rest', null, { timeout: 8000 });
        const body = end.locator('[data-body]').last();
        const poses = () => end.evaluate((f) => [...f.querySelectorAll('[data-body]')].map((b) => b.getAttribute('transform') ?? b.style.transform).join());
        const middle = async () => { const r = await body.boundingBox(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
        await scrollTo(page, 1e7); const was = await poses(); let at = await middle();
        if (width > 768) {
          await page.mouse.move(at.x, at.y); await page.mouse.down(); for (let i = 1; i <= 6; i++) { await page.mouse.move(at.x + 4 * i, at.y + 40 * i / 6); await settled(page); } // as slow as a hand: a frame between two moves
          assert.notEqual(await poses(), was, `${name}: it looks like the one in an empty place and does not answer`); await page.mouse.up(); await page.mouse.move(2, 2);
        } else {
          const send = await finger(ctx, page);
          const swipe = async (dx, dy) => {
            await send('touchStart', at.x, at.y); for (let i = 1; dx || dy ? i <= 8 : false; i++) { await send('touchMove', at.x + dx * i / 8, at.y + dy * i / 8); await settled(page); } await send('touchEnd');
          };
          const top = await page.evaluate(() => scrollY); await swipe(0, 120);
          if (!SAFARI) await page.waitForFunction((t) => scrollY < t - 40, top, { timeout: 3000 });
          assert.equal(await poses(), was, `${name}: a finger that scrolls moved it`);
          await scrollTo(page, 1e7); at = await middle();
          await swipe(0, 0); await page.waitForFunction(() => document.querySelector('.mb-page-end .mb-figure')?.dataset.play !== 'rest', null, { timeout: 3000 });
        }
      }
      // it says «that is all of it»: a list with something left out has none, however long
      await nav(page, 'فکر'); await radio(page, 'فهرست');
      await page.getByTestId('thinking-filter-button').click(); await page.getByRole('group', { name: 'کدام نوع فکر؟' }).getByRole('checkbox').first().evaluate((e) => e.click()); await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' });
      await page.setViewportSize({ ...opened, height: 90 }); await settled(page);
      assert.ok(await page.evaluate(() => document.querySelector('.mb-page').offsetHeight >= 2 * document.documentElement.clientHeight), 'the narrowed list is not long enough to say anything');
      assert.equal(await end.count(), 0, 'a narrowed list ends as if it were all of it');
      await page.getByTestId('thinking-active-filters').getByRole('button').first().evaluate((e) => e.click()); await end.waitFor({ state: 'attached' });
      // a section's own page holds a part of each place, with no filter to say so
      await page.setViewportSize(opened); await nav(page, 'خانه');
      await page.getByTestId(width < 768 ? 'home-sections' : 'section-tree').getByRole('button', { name: 'محصول و خدمت', exact: true }).click(); await page.getByTestId('section-page').waitFor();
      await page.setViewportSize({ ...opened, height: 90 });
      for (const view of ['یادداشت', 'فکر', 'مبنا', 'خروجی']) {
        await radio(page, view);
        assert.ok(await page.evaluate(() => document.querySelector('.mb-page').offsetHeight > document.documentElement.clientHeight), `${view}: the page of a section is not long enough to say anything`);
        assert.equal(await end.count(), 0, `${view}: the page of a section ends as if it were all of the place`);
      }
    } finally { await ctx.close(); }
  });

  step('§۱۰۲ · the sections of a template are there in every view of «مبنا», each filled from where it is seen; the text handed on has only what is written');
  for (const width of [390, 1280]) await guard(`template sections in every view at ${width}`, async () => {
    const { ctx, page } = await open(width);
    const make = async (name, kind) => {
      await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: 'فضای تازه…' }).first().click();
      if (kind) await page.getByRole('dialog').getByRole('radio', { name: kind }).first().click();
      await page.getByLabel('نام فضا', { exact: true }).fill(name); await page.getByRole('button', { name: 'افزودن فضا' }).click();
      await page.getByRole('dialog').waitFor({ state: 'detached' }); await nav(page, 'مبنا');
    };
    const view = (name) => radio(page, name);
    const figure = page.locator('main .mb-figure');
    try {
      await make(`قالب ${width}`);
      // a tree is drawn a few sections at a time: read the names once more than three are there
      await page.locator('main h3[id^=node-]').nth(3).waitFor();
      const names = (await page.locator('main h3[id^=node-]').allInnerTexts()).map((s) => s.trim()); assert.ok(names.length > 3);
      await view('سند'); const doc = page.locator('#doc-body'); await doc.waitFor();
      for (const n of names) await doc.getByRole('heading', { name: n, exact: true }).waitFor();
      assert.equal(await figure.count(), 0, 'the document shows its sections, not a picture in their place');
      for (const v of ['نمای کلی', 'جدول']) { await view(v); await figure.waitFor(); for (const n of names) await page.getByTestId('basis-starts').getByRole('button', { name: n, exact: true }).waitFor(); }
      await page.getByTestId('basis-starts').getByRole('button', { name: names[1], exact: true }).click(); await page.getByRole('dialog').waitFor(); await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' });
      await view('سند'); await page.getByRole('button', { name: `افزودن به مبنا در ${names[2]}` }).click();
      const dialog = page.getByRole('dialog'); await dialog.waitFor(); await dialog.locator('textarea').first().fill('اجاره ماهی ۲۵ میلیون تومان است');
      await dialog.getByRole('button', { name: 'افزودن به مبنا' }).click(); await dialog.waitFor({ state: 'detached' });
      await doc.getByRole('heading', { name: /اجاره ماهی/ }).waitFor();
      assert.equal(await page.getByRole('button', { name: `افزودن به مبنا در ${names[2]}` }).count(), 0, 'a filled section is read, not asked for');
      await doc.getByRole('heading', { name: names[0], exact: true }).waitFor();
      // the Markdown is not a view (§۱۳۰): it is taken from the document's «⋯», here as the downloaded file
      await page.getByRole('button', { name: 'بیشتر دربارهٔ سند' }).click();
      const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'دانلود .md' }).first().click()]);
      const text = readFileSync(await file.path(), 'utf8'); assert.ok(text.includes(names[2]) && !text.includes(names[0]), text);
      // one section only: no shape to show, so every view but the structure is the empty place itself
      await make(`بی‌قالب ${width}`, 'دیگر');
      for (const v of ['نمای کلی', 'سند', 'جدول']) { await view(v); await page.locator('main .mb-figure[data-figure=basis]').waitFor(); assert.equal(await page.getByTestId('basis-starts').count(), 0); }
      // a thought is not an item of the basis: its map stays the empty place, not a board with nothing on it
      await nav(page, 'خانه'); await page.getByRole('button', { name: 'نوشتن اولین فکر' }).click(); await dialog.waitFor(); await dialog.locator('textarea').first().fill('شاید خانه را عوض کنیم');
      await dialog.getByRole('button', { name: 'افزودن فکر' }).click(); await dialog.waitFor({ state: 'detached' });
      await nav(page, 'مبنا'); await view('نمای کلی'); await page.locator('main .mb-figure[data-figure=basis]').waitFor();
      await putAway(page, [`قالب ${width}`, `بی‌قالب ${width}`]);
    } finally { await ctx.close(); }
  });

  step('one layer at a time · the first-visit walk never covers an open search or dialog; it waits until that closes');
  await guard('walk asked for while search is open shows only after search closes', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'fa-IR' });
    // a first visit as a person makes it (automation is otherwise never offered the walk)
    await ctx.addInitScript(() => { Object.defineProperty(navigator, 'webdriver', { get: () => false }); if (!sessionStorage.getItem('g')) { localStorage.removeItem('mabda:tour'); sessionStorage.setItem('g', '1'); } });
    const page = await ctx.newPage();
    try {
      await page.goto(BASE, { waitUntil: 'domcontentloaded' });
      await page.getByText(/^خانه: /).waitFor();
      await page.keyboard.press('Control+KeyK');
      await page.locator('[role=dialog]').first().waitFor();
      await wait(1600); // the walk is due 900 ms after load
      assert.equal(await page.locator('[aria-labelledby=mb-tour-title]').count(), 0, 'the walk opened over the open search');
      await page.keyboard.press('Escape');
      await page.locator('[aria-labelledby=mb-tour-title]').waitFor({ timeout: 2000 });
    } finally { await ctx.close(); }
  });

  step('§۵۳ PWA · installable');
  await guard('manifest and icons are served', async () => {
    const m = await (await fetch(`${BASE}/manifest.webmanifest`)).json();
    assert.equal(m.dir, 'rtl'); assert.equal(m.display, 'standalone');
    for (const i of m.icons) assert.equal((await fetch(BASE + i.src)).status, 200, i.src);
    assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
    assert.equal((await fetch(`${BASE}/sw.js`)).status, 200);
  });

  step('§۱۰۰ a date that cannot be read is no date');
  await guard('§۱۰۰ a day that cannot be read is never saved as the day from before: it stays as written, with its reason, and nothing is saved until it is a day', async () => {
    const { ctx, page } = await open(390);
    try {
      const sent = [];
      page.on('request', (r) => { if (r.method() === 'POST' && /\/(objects|together)$/.test(r.url())) sent.push(r.postDataJSON()); });
      await page.getByRole('button', { name: 'افزودن', exact: true }).first().click();
      const form = page.getByRole('dialog');
      await form.getByText('مبنا', { exact: true }).first().click();
      await form.getByText('مشاهده', { exact: true }).first().click();
      await form.locator('#context-content').fill('در پارکینگ شکسته است');
      const day = form.getByLabel('کی؟');
      const save = page.locator('.mb-dialog__foot .mb-btn--primary').last();
      for (const [text, why, press] of [['هفتهٔ پیش', /خوانده نشد/, () => save.click()], ['هفتهٔ پیش', /خوانده نشد/, () => day.press('Control+Enter')], ['فردا', /هنوز نیامده/, () => save.click()], ['', /لازم است/, () => save.click()]]) {
        await day.fill(text);
        await press();
        await form.locator('.mb-field__error').filter({ hasText: why }).waitFor();
        await wait(300);
        assert.deepEqual([await day.inputValue(), sent.length], [text, 0], `«${text}»: what is typed stays and nothing is saved`);
        assert.ok(await day.evaluate((e) => e === document.activeElement), 'she is taken to the day');
      }
      // the same rule for a day that may be empty, on another kind; folding it away does not lose it
      await form.getByText('تصمیم', { exact: true }).first().click();
      await form.getByRole('button', { name: 'جزئیات بیشتر' }).click();
      const until = form.getByLabel('اعتبار تا (اختیاری)');
      await until.fill('آخر سال');
      await form.getByRole('button', { name: 'جزئیات بیشتر' }).click();
      assert.equal(await until.inputValue(), 'آخر سال');
      await save.click();
      await wait(300);
      assert.equal(sent.length, 0);
      await until.fill('');
      await form.getByText('مشاهده', { exact: true }).first().click();
      await day.fill('دیروز');
      await day.press('Control+Enter'); // no blur before it: the typed day is what is saved
      await form.waitFor({ state: 'detached' });
      const y = new Date(Date.now() + 3.5 * 3600e3 - 86400e3).toISOString().slice(0, 10);
      assert.deepEqual([sent.length, JSON.stringify(sent[0]).includes(`"observedOn":"${y}"`)], [1, true], JSON.stringify(sent));
    } finally { await ctx.close(); }
  });

  await guard('§۱۰۰ the review day of an assumption: an empty or unread day says why and saves nothing (the button is never just dead)', async () => {
    const { ctx, page } = await open(390);
    try {
      let sent = 0;
      page.on('request', (r) => { if (r.method() !== 'GET' && /\/working$/.test(r.url())) sent += 1; });
      await page.getByRole('button', { name: 'افزودن', exact: true }).first().click();
      const box = page.getByRole('dialog');
      await box.getByLabel('چه چیزی به ذهنت رسید؟').fill('فرض: مشتری‌ها بیشتر صبح می‌آیند');
      await page.locator('.mb-dialog__foot .mb-btn--primary').last().click();
      await box.waitFor({ state: 'detached' });
      await nav(page, 'فکر');
      const row = page.locator('article, li').filter({ hasText: 'مشتری‌ها بیشتر صبح می‌آیند' }).last();
      const say = async (text, why) => {
        if (text !== null) await box.getByRole('textbox').fill(text);
        await page.locator('.mb-dialog__foot .mb-btn--primary').last().click();
        await box.locator('.mb-field__error').filter({ hasText: why }).waitFor();
      };
      await row.getByRole('button', { name: 'رویش کار می‌کنم' }).click();
      await say('هفتهٔ بعد', 'خوانده نشد');
      assert.equal(sent, 0);
      await box.getByRole('textbox').fill(''); // optional here: empty goes through
      await page.locator('.mb-dialog__foot .mb-btn--primary').last().click();
      await box.waitFor({ state: 'detached' });
      assert.equal(sent, 1);
      await row.getByRole('button', { name: 'بازبینی', exact: true }).click();
      await page.getByRole('menuitem', { name: 'تاریخ بازبینی…' }).click();
      await box.getByRole('textbox').waitFor();
      assert.equal(await box.locator('.mb-field__error').count(), 0, 'no complaint before she does anything');
      await say(null, 'روز لازم است');
      await say('بعداً', 'خوانده نشد');
      assert.equal(sent, 1);
    } finally { await ctx.close(); }
  });

  step('§۱۰۱ the title does not stay behind the text');
  await guard('§۱۰۱ the text\'s own title follows an edited text; one left from an earlier text is said and follows in one press; hers never moves', async () => {
    const { ctx, page } = await open(390);
    try {
      const api = (path, method, body) => page.evaluate(async ([p, m, b]) => {
        const r = await fetch(`/api${p}`, { method: m, headers: { 'content-type': 'application/json', 'x-mabda-kinds': '2' }, body: b ? JSON.stringify(b) : undefined });
        return r.json();
      }, [path, method, body]);
      // the space on screen, as the page itself asked for it
      const wid = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => /\/workspaces\/([^/]+)\/state/.exec(e.name)?.[1]).filter(Boolean).pop());
      const nodeId = (await api(`/workspaces/${wid}/state`, 'GET')).nodes[0].id;
      const make = async (title, content) => (await api(`/workspaces/${wid}/objects`, 'POST', { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title, content, nodeId })).object;
      const was = (what) => `${what} ۸۰۰ هزار تومان است`, now = (what) => `${what} ۹۰۰ هزار تومان است`;
      await make(was('نرخ مشاوره'), `${was('نرخ مشاوره')}.`);
      await make('نام خودم', `${was('نرخ تمدید')}.`);
      const left = await make(was('نرخ بازدید'), `${was('نرخ بازدید')}.`);
      await api(`/workspaces/${wid}/objects/${left.id}`, 'PATCH', { content: `${now('نرخ بازدید')}.` });
      await page.reload({ waitUntil: 'networkidle' });
      const openItem = async (title) => {
        await page.keyboard.press('Control+KeyK');
        const find = page.getByRole('dialog');
        await find.locator('input').first().fill(title);
        await find.getByRole('option').filter({ hasText: title }).first().waitFor();
        await page.keyboard.press('Enter');
        await beginEdit(page);
      };
      const form = page.getByRole('dialog');
      const title = form.getByLabel('عنوان', { exact: true });
      const says = form.getByTestId('title-stays');
      // the title is drawn one step after the text: wait for it, a slow machine shows the step
      const titleIs = (v) => page.waitForFunction((x) => [...document.querySelectorAll('[role=dialog] input')].some((e) => e.value === x), v, { timeout: 3000 }).then(() => title.inputValue()).then((x) => assert.equal(x, v));

      await openItem(was('نرخ مشاوره'));
      await page.locator('#context-content').fill(`${now('نرخ مشاوره')}.`);
      await titleIs(now('نرخ مشاوره'));
      assert.equal(await says.count(), 0);
      await form.getByText('همین حالا جایگزین شود').click();
      await page.locator('.mb-dialog__foot .mb-btn--primary').last().click();
      await form.waitFor({ state: 'detached' });
      const kept = (await api(`/workspaces/${wid}/state`, 'GET')).objects.find((o) => o.content === `${now('نرخ مشاوره')}.`);
      assert.equal(kept.title, now('نرخ مشاوره'));

      await openItem(was('نرخ بازدید'));
      await says.getByText('این عنوان از متن قبلی مانده است.').waitFor();
      assert.equal(await title.inputValue(), was('نرخ بازدید'), 'said, not changed');
      await says.getByRole('button', { name: 'عنوان از متن' }).click();
      await titleIs(now('نرخ بازدید'));
      await form.getByText('همین حالا جایگزین شود').click();
      await page.locator('.mb-dialog__foot .mb-btn--primary').last().click();
      await form.waitFor({ state: 'detached' });

      await openItem('نام خودم');
      assert.equal(await says.count(), 0, 'nothing is said about her title until the text moves');
      await page.locator('#context-content').fill(`${now('نرخ تمدید')}.`);
      assert.equal(await title.inputValue(), 'نام خودم');
      await says.getByText('عنوان با متن عوض نمی‌شود.').waitFor();
    } finally { await ctx.close(); }
  });

  await guard('§۱۰۱ a title and its text are never of two versions: together in the draft, together on approval, together when refused, together in «تصمیم همزمان»', async () => {
    const { ctx, page } = await open(1280);
    try {
      const wid = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => /\/workspaces\/([^/]+)\/state/.exec(e.name)?.[1]).filter(Boolean).pop());
      const api = (path, method, body) => page.evaluate(async ([p, m, b]) => {
        const r = await fetch(`/api/workspaces/${p}`, { method: m, headers: { 'content-type': 'application/json', 'x-mabda-kinds': '2' }, body: b ? JSON.stringify(b) : undefined });
        return r.json();
      }, [`${wid}${path}`, method, body]);
      const nodeId = (await api('/state', 'GET')).nodes[0].id;
      const make = async (words, type = 'Fact', status = 'Confirmed') => (await api('/objects', 'POST', { type, status, provenance: 'User Input', title: words, content: `${words}.`, nodeId })).object;
      const now = async (id) => { const o = (await api('/state', 'GET')).objects.find((x) => x.id === id); return [o.title, o.content, o.draft?.title, o.draft?.content]; };
      const both = (w) => [w, `${w}.`];
      const nothing = [undefined, undefined];
      const yes = await make('کرایهٔ دفتر هشتصد تومان است'), no = await make('کرایهٔ انبار هشتصد تومان است');
      const a = await make('میز کنار پنجره بماند', 'Decision', 'Proposed'), b = await make('صندلی کنار میز بماند', 'Decision', 'Proposed');
      await api(`/objects/${a.id}/dependencies`, 'PUT', { dependsOn: [b.id] });
      await api(`/objects/${b.id}/dependencies`, 'PUT', { dependsOn: [a.id] });
      const openItem = async (title) => {
        await page.reload({ waitUntil: 'networkidle' });
        await page.keyboard.press('Control+KeyK');
        const find = page.getByRole('dialog');
        await find.locator('input').first().fill(title);
        await find.getByRole('option').filter({ hasText: title }).first().waitFor();
        await page.keyboard.press('Enter');
        await beginEdit(page);
      };
      const form = page.getByRole('dialog');
      for (const [o, act] of [[yes, 'جایگزینی'], [no, 'رد کردن']]) {
        const next = o.title.replace('هشتصد', 'نهصد');
        await openItem(o.title);
        await page.locator('#context-content').fill(`${next}.`); // «پیش‌نویس بماند» is the default
        await form.getByTestId('draft-choice').getByText('تا تأیید نکنی، همه‌جا متن و عنوان فعلی به کار می‌رود').waitFor();
        await page.locator('.mb-dialog__foot .mb-btn--primary').last().click();
        await form.waitFor({ state: 'detached' });
        assert.deepEqual(await now(o.id), [...both(o.title), ...both(next)], 'nothing in force moved; the draft holds both');
        await openItem(o.title);
        await form.getByRole('button', { name: act, exact: true }).click();
        if (act === 'جایگزینی') await form.filter({ hasText: 'جایگزین «' }).last().locator('.mb-dialog__foot .mb-btn--primary').click(); // it asks first
        for (let i = 0; i < 40 && (await form.count()); i += 1) await wait(100);
        assert.deepEqual(await now(o.id), [...both(act === 'جایگزینی' ? next : o.title), ...nothing]);
      }
      // «واگرد» of the refusal brings the draft back whole
      await page.locator('.mb-toast').getByRole('button', { name: 'واگرد' }).click();
      await wait(600);
      assert.deepEqual(await now(no.id), [...both(no.title), ...both(no.title.replace('هشتصد', 'نهصد'))]);

      await openItem(a.title);
      await form.getByRole('button', { name: 'باز کردن', exact: true }).first().click();
      const unit = page.getByRole('dialog').filter({ hasText: 'تصمیم همزمان' }).last();
      await unit.getByTestId('together-member').first().waitFor();
      // this space is not the sample: choose a section it actually has, and only the choice the dialog still asks for
      const pickHere = async () => {
        const items = page.getByRole('treeitem');
        await items.first().waitFor();
        const names = (await items.allInnerTexts()).map((s) => s.trim()).filter((s) => s && s !== 'بی‌بخش');
        await page.getByRole('treeitem', { name: names[0], exact: true }).first().click();
      };
      for (const member of await unit.getByTestId('together-member').all()) {
        const section = member.getByRole('button', { name: /^بخش نگهداری/ });
        if (await section.count()) { await section.click(); await pickHere(); }
        const scope = member.getByRole('button', { name: /^کجا اعمال شود/ });
        if (await scope.count()) { await scope.click(); await pickHere(); }
      }
      await unit.getByTestId('together-member').filter({ hasText: a.content }).getByRole('button', { name: 'ویرایش' }).click();
      const text = unit.getByLabel('متن', { exact: true });
      await text.fill('');
      await text.fill('میز وسط اتاق بماند.');
      await wait(200);
      assert.equal(await unit.getByLabel('عنوان', { exact: true }).inputValue(), 'میز وسط اتاق بماند');
      for (let i = 0; i < 4 && (await unit.count()); i += 1) { await unit.getByRole('button', { name: 'تأیید با هم' }).click(); await wait(900); }
      assert.deepEqual([await now(a.id), await now(b.id)], [[...both('میز وسط اتاق بماند'), ...nothing], [...both(b.title), ...nothing]]);
    } finally { await ctx.close(); }
  });

  step('§۱۰۴ · «خروجی‌ها» is a list to choose from: rows, one tap to the text, and a replaced text is never lost');
  for (const width of [390, 1280]) {
    const { ctx, page } = await open(width); await sample(page);
    try {
      await guard(`outputs at ${width}: closed rows say what they are, the opening words open the text, the earlier text comes back`, async () => {
        const put = (over) => page.evaluate(async (o) => {
          const headers = { 'Content-Type': 'application/json', 'x-mabda-user': localStorage.getItem('mabda_user_id') };
          const ws = (await (await fetch('/api/workspaces', { headers })).json()).workspaces.find((w) => w.name === 'قهوهٔ تخصصی آنلاین');
          const d = { id: `guard104-${innerWidth}`, workspaceId: ws.id, workstreamId: 'external', deliverableId: 'guard104', title: 'متن نگهبان', executionMode: 'auto', usedContext: [], rebuildCount: 0, createdAt: new Date(Date.now() - 9 * 864e5).toISOString(), ...o };
          const r = await fetch(`/api/workspaces/${ws.id}/deliverables/${d.id}`, { method: 'PUT', headers, body: JSON.stringify(d) });
          if (!r.ok) throw new Error(`PUT ${r.status}`);
        }, over);
        const body = (n) => `متن ${n} نگهبان.\n\n${'یک جملهٔ میانی که متن را بلند می‌کند. '.repeat(9)}\n\nپاراگراف پایانی ${n}.`;
        await put({ content: body('اول') });
        await put({ id: `guard106-${width}`, title: 'متن کوتاه نگهبان', content: 'یک جمله، همین.' });
        // an answer to «درخواست دوباره»: the same output, a new text
        await put({ content: body('دوم'), rebuildCount: 1, source: { kind: 'paste', at: new Date().toISOString() } });
        await page.reload({ waitUntil: 'networkidle' });
        await nav(page, 'خروجی‌ها');
        const card = page.getByRole('article', { name: 'متن نگهبان', exact: true });
        await card.waitFor();
        assert.equal(await card.locator('.mb-output-preview').count(), 0, 'with several outputs a long one is closed');
        // §۱۰۷: a text that fits stands whole in its row, with no control that would open the same words again
        const short = page.getByRole('article', { name: 'متن کوتاه نگهبان', exact: true });
        await short.locator('.mb-output-preview').getByText('یک جمله، همین.').waitFor();
        assert.equal(await short.locator('.mb-output-toggle').count(), 0, 'a short text has nothing to open');
        await card.getByText('به موردی وصل نیست').waitFor();
        // the row opens by its words; its own buttons stay its buttons
        await card.getByRole('button', { name: 'ویرایش', exact: true }).waitFor();
        await card.getByRole('button', { name: 'بیشتر دربارهٔ متن نگهبان' }).click(); await page.getByRole('menuitem', { name: 'نسخه‌های قبلی' }).waitFor(); await page.keyboard.press('Escape');
        await page.getByRole('menuitem', { name: 'نسخه‌های قبلی' }).waitFor({ state: 'detached' });
        assert.equal(await card.locator('.mb-output-preview').count(), 0, 'its menu does not open the text');
        await card.scrollIntoViewIfNeeded();
        const at = await card.getByTestId('output-excerpt').boundingBox();
        await page.mouse.click(at.x + at.width - 8, at.y + at.height / 2); // the words, not only the name
        await card.locator('.mb-output-preview').getByText('پاراگراف پایانی دوم.').waitFor();
        await card.getByRole('button', { name: 'بیشتر دربارهٔ متن نگهبان' }).click();
        // §۱۱۷: what it said before is kept; bringing it back keeps the text of today, and «واگرد» is one more save
        await page.getByRole('menuitem', { name: 'نسخه‌های قبلی' }).click();
        const dlg = page.getByRole('dialog');
        await dlg.getByText('پاراگراف پایانی اول.').waitFor();
        await dlg.getByRole('button', { name: 'برگرداندن' }).click();
        await card.locator('.mb-output-preview').getByText('پاراگراف پایانی اول.').waitFor();
        await dlg.waitFor({ state: 'detached' });
        await page.getByRole('button', { name: 'واگرد' }).click();
        await card.locator('.mb-output-preview').getByText('پاراگراف پایانی دوم.').waitFor();
        await card.getByRole('button', { name: 'بیشتر دربارهٔ متن نگهبان' }).click();
        await page.getByRole('menuitem', { name: 'نسخه‌های قبلی' }).click();
        await page.getByRole('dialog').getByText('پاراگراف پایانی اول.').waitFor();
      });
    } finally { await ctx.close(); }
  }

  step('§۱۱۶ · a piece of an output goes to «مبنا» in one form, with what it rests on, and «واگرد» takes all of it back');
  for (const width of [390, 1280]) {
    const { ctx, page } = await open(width); await sample(page);
    try {
      await guard(`output to «مبنا» at ${width}: nothing is picked for her, the text stays, the piece says «در مبنا», undo is whole`, async () => {
        const name = 'برنامهٔ نگهبان';
        const state = () => page.evaluate(async (id) => {
          const headers = { 'x-mabda-user': localStorage.getItem('mabda_user_id') };
          const ws = (await (await fetch('/api/workspaces', { headers })).json()).workspaces.find((w) => w.name === 'قهوهٔ تخصصی آنلاین');
          const st = await (await fetch(`/api/workspaces/${ws.id}/state`, { headers })).json();
          const o = st.objects.find((x) => x.source?.outputId === id);
          return { ws: ws.id, used: st.objects.filter((x) => x.status === 'Confirmed').slice(0, 9).map((x) => ({ id: x.id, version: x.version })), made: o && { content: o.content, status: o.status, on: st.relationships.filter((r) => r.type === 'depends_on' && r.sourceId === o.id).length, goesBy: st.deliverables.find((d) => d.id === id)?.usedContext.some((u) => u.id === o.id && u.takenAt) }, text: st.deliverables.find((d) => d.id === id)?.content };
        }, `guard116-${width}`);
        const first = await state();
        const content = 'مقدمه‌ای که چیزی را معلوم نمی‌کند.\n\n## قرارها\n\n- رونمایی ۱۵ بهمن است.\n- هر هفته سه پست.\n\n| روز | کار |\n| --- | --- |\n| شنبه | معرفی |';
        await page.evaluate(async ({ ws, id, title, content, used }) => {
          const headers = { 'Content-Type': 'application/json', 'x-mabda-user': localStorage.getItem('mabda_user_id') };
          const r = await fetch(`/api/workspaces/${ws}/deliverables/${id}`, { method: 'PUT', headers, body: JSON.stringify({ id, workspaceId: ws, workstreamId: 'external', deliverableId: id, title, content, executionMode: 'auto', usedContext: used, rebuildCount: 0, createdAt: new Date().toISOString() }) });
          if (!r.ok) throw new Error(`PUT ${r.status}`);
        }, { ws: first.ws, id: `guard116-${width}`, title: name, content, used: first.used });
        await page.reload({ waitUntil: 'networkidle' }); await nav(page, 'خروجی‌ها');
        const pick = async () => { await page.getByRole('button', { name: `بیشتر دربارهٔ ${name}` }).click(); await page.getByRole('menuitem', { name: 'به مبنا…' }).click(); await page.getByTestId('output-parts').waitFor(); };
        await pick();
        const parts = page.getByTestId('output-parts');
        assert.equal(await parts.getByRole('checkbox', { checked: true }).count(), 0, 'nothing is picked for her');
        await parts.getByRole('checkbox', { name: /رونمایی/ }).evaluate((e) => e.click());
        await page.getByRole('dialog').getByRole('button', { name: 'ادامه' }).click();
        const offer = page.getByTestId('basis-offer'); await offer.waitFor();
        assert.equal(await offer.getByRole('checkbox', { checked: true }).count(), 0, 'no dependency is assumed');
        await offer.getByRole('checkbox').first().evaluate((e) => e.click());
        const kinds = page.getByRole('radiogroup', { name: 'نوع' });
        assert.equal(await kinds.getByRole('radio', { checked: true }).count(), 0, 'no kind is assumed');
        await page.getByRole('dialog').getByRole('button', { name: 'افزودن به مبنا' }).click();
        await page.getByText('نوعش را انتخاب کن.').waitFor();
        await kinds.getByRole('radio', { name: 'تصمیم' }).click(); await givePlace(page);
        await page.getByRole('dialog').getByRole('button', { name: 'افزودن به مبنا' }).click();
        await page.getByRole('dialog').waitFor({ state: 'detached' });
        const after = await state();
        assert.deepEqual(after.made, { content: 'رونمایی ۱۵ بهمن است.', status: 'Confirmed', on: 1, goesBy: true });
        assert.equal(after.text, content, 'the output is as it was');
        await page.getByRole('button', { name: 'واگرد' }).click();
        await page.waitForFunction(() => !document.querySelector('.mb-toast')?.textContent.includes('به مبنا رفت'));
        for (let i = 0; i < 20 && (await state()).made; i++) await wait(150);
        assert.equal((await state()).made, undefined, 'the item and its link went together');
        await pick(); assert.equal(await parts.getByRole('button', { name: 'در مبنا' }).count(), 0);
      });
    } finally { await ctx.close(); }
  }

  for (const width of [390, 1280]) await guard(`an answer's item at ${width} asks what it rests on, ticks nothing, and is saved with what she ticked (§۱۱۶)`, async () => {
    const { ctx, page } = await open(width); await sample(page);
    try {
      const state = () => page.evaluate(async () => {
        const headers = { 'Content-Type': 'application/json', 'x-mabda-user': localStorage.getItem('mabda_user_id') };
        const ws = (await (await fetch('/api/workspaces', { headers })).json()).workspaces.find((w) => w.name === 'قهوهٔ تخصصی آنلاین');
        const st = await (await fetch(`/api/workspaces/${ws.id}/state`, { headers })).json();
        const mine = st.objects.filter((o) => o.title.startsWith('نگهبان وابستگی'));
        return { ws: ws.id, links: mine.map((o) => [o.title, st.relationships.filter((r) => r.type === 'depends_on' && r.sourceId === o.id).length]).sort() };
      });
      const { ws } = await state();
      const pack = await page.evaluate(async (id) => (await (await fetch(`/api/workspaces/${id}/packs`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-mabda-user': localStorage.getItem('mabda_user_id') }, body: '{}' })).json()).id, ws);
      await nav(page, 'خروجی‌ها');
      await openAdd(page);
      const dialog = page.getByRole('dialog').last();
      await dialog.locator('textarea').first().fill(`<!-- mabda-pack:${pack} -->\n\n## تصمیم: نگهبان وابستگی یک\nهر هفته یک خبرنامه می‌فرستیم.\n\n## تصمیم: نگهبان وابستگی دو\nخبرنامه روز سه‌شنبه می‌رود.`);
      await dialog.getByRole('button', { name: CUT }).click();
      const ask = dialog.getByRole('button', { name: 'به کدام وابسته است؟' });
      await ask.first().waitFor();
      assert.equal(await ask.count(), 2, 'one closed question on each');
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/import-basis-${width}-closed.png` });
      await ask.first().click();
      const offer = dialog.getByTestId('basis-offer');
      assert.equal(await offer.count(), 1);
      assert.equal(await offer.getByRole('checkbox', { checked: true }).count(), 0, 'nothing is assumed');
      await settled(page);
      const low = await offer.evaluate((e) => ({ bottom: e.getBoundingClientRect().bottom, h: innerHeight }));
      assert.ok(low.bottom <= low.h, `the choices open off screen: ${JSON.stringify(low)}`);
      const under = await dialog.getByText('هر هفته یک خبرنامه می‌فرستیم.').evaluate((e) => !!(e.compareDocumentPosition(document.querySelector('[data-testid="block-mapping"]')) & Node.DOCUMENT_POSITION_FOLLOWING));
      assert.ok(under, 'she reads the words before the choices about them');
      // a whole space went with the request: found by a word, not by scrolling past every name
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/import-basis-${width}-opened.png` });
      const all = await offer.getByRole('checkbox').count();
      await offer.getByPlaceholder('جستجو').fill('روز ارسال');
      await page.waitForFunction((n) => { const c = document.querySelectorAll('[data-testid="basis-offer"] input[type=checkbox]').length; return c > 0 && c !== n; }, all);
      await offer.getByRole('checkbox').first().evaluate((e) => e.click());
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/import-basis-${width}.png` });
      await dialog.getByRole('button', { name: /^ثبت ۲ مورد$/ }).click();
      await dialog.getByRole('button', { name: 'تمام' }).waitFor();
      assert.deepEqual((await state()).links, [['نگهبان وابستگی دو', 0], ['نگهبان وابستگی یک', 1]]);
    } finally { await ctx.close(); }
  });

  step('§۱۱۹ · an output is corrected by hand; whether it matches today is her answer, and no text is lost');
  for (const width of [390, 1280]) await guard(`an output corrected by hand at ${width}: saving is no answer, a tick is, «واگرد» brings both back, and a text saved elsewhere is not lost`, async () => {
    const { ctx, page } = await open(width); await sample(page);
    const shot = async (n) => (process.env.SHOTS ? (await page.waitForTimeout(500), page.screenshot({ path: `${process.env.SHOTS}/edit-${width}-${n}.png` })) : null);
    try {
      await nav(page, 'خروجی‌ها');
      const card = page.locator('article').filter({ has: page.getByTestId('output-again') }).first();
      await card.waitFor();
      const name = await card.getAttribute('aria-label');
      const row = page.getByRole('article', { name, exact: true });
      const dialog = page.getByRole('dialog');
      await row.scrollIntoViewIfNeeded(); await shot('1row');
      const edit = async () => { await row.getByTestId('output-again').getByRole('button', { name: 'ویرایش' }).click(); await dialog.getByTestId('edit-matches').waitFor(); };
      const text = dialog.getByRole('textbox', { name: 'متن', exact: true });
      await edit();
      assert.equal(await dialog.getByRole('checkbox', { checked: true }).count(), 0, 'nothing is answered for her');
      await page.waitForTimeout(500); // the sheet has come up
      const q = await dialog.getByTestId('edit-matches').boundingBox(), b = await dialog.getByRole('button', { name: 'ذخیره' }).boundingBox();
      const seen = { bottom: q.y + q.height, save: b.y };
      assert.ok(seen.bottom <= seen.save, `the question is seen before «ذخیره»: ${JSON.stringify(seen)}`);
      assert.equal(await text.evaluate((e) => e === document.activeElement), width === 1280, 'writing starts in the text; a phone keeps its keyboard down, the changes are read first');
      await shot('2open');
      const before = await text.inputValue();
      // the words behind a change, read here: the draft stays
      await text.fill('پیش‌نویس.');
      await dialog.getByTestId('edit-matches').getByRole('button', { name: /^متن «/ }).first().click();
      await dialog.getByRole('group', { name: 'قبلاً و حالا' }).or(dialog.getByTestId('diff-merged')).first().waitFor({ state: 'attached' });
      assert.equal(await text.inputValue(), 'پیش‌نویس.');
      await shot('2words');
      await text.fill(`${before}\n\nجملهٔ نگهبان.`);
      await dialog.getByRole('button', { name: 'ذخیره' }).click(); await dialog.waitFor({ state: 'detached' });
      await row.getByText(/ویرایش .*۱۴/).waitFor();
      assert.equal(await row.getByTestId('output-again').count(), 1, 'saving alone does not make it current');
      await edit();
      for (const box of await dialog.getByTestId('edit-matches').getByRole('checkbox').all()) await box.evaluate((e) => e.click());
      await settled(page); await dialog.getByTestId('edit-matches').scrollIntoViewIfNeeded(); await shot('3ticked');
      await dialog.getByRole('button', { name: 'ذخیره' }).click(); await dialog.waitFor({ state: 'detached' });
      await row.getByTestId('output-again').waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'واگرد' }).click();
      await row.getByTestId('output-again').waitFor();
      // another tab saves another text while she writes
      await edit(); await text.fill('متن من.');
      await page.evaluate(async (title) => {
        const headers = { 'Content-Type': 'application/json', 'x-mabda-user': localStorage.getItem('mabda_user_id') };
        const ws = (await (await fetch('/api/workspaces', { headers })).json()).workspaces.find((w) => w.name === 'قهوهٔ تخصصی آنلاین');
        const d = (await (await fetch(`/api/workspaces/${ws.id}/state`, { headers })).json()).deliverables.find((x) => x.title === title);
        await fetch(`/api/workspaces/${ws.id}/deliverables/${d.id}`, { method: 'PUT', headers, body: JSON.stringify({ ...d, content: 'متن آن یکی.' }) });
      }, name);
      await dialog.getByRole('button', { name: 'ذخیره' }).click();
      await dialog.getByText('متن این خروجی جای دیگری هم عوض شده بود').waitFor();
      assert.equal(await text.inputValue(), 'متن من.', 'her words stay');
      await shot('4clash');
      await dialog.getByRole('button', { name: 'ذخیره' }).click(); await dialog.waitFor({ state: 'detached' });
      await row.getByText('متن من.').waitFor();
      await row.getByRole('button', { name: `بیشتر دربارهٔ ${name}` }).click(); await page.getByRole('menuitem', { name: 'نسخه‌های قبلی' }).click();
      await dialog.getByText('متن آن یکی.').first().waitFor();
    } finally { await ctx.close(); }
  });

  step('§۱۰۷ · at rest, with no pointer over a row, every step of it is there');
  {
    const { ctx, page } = await open(1280); await sample(page);
    try {
      await guard('a thought\'s box and a note line\'s «⋯» are seen at 1280 without hovering', async () => {
        await nav(page, 'فکر');
        const seen = (sel) => page.locator(sel).first().evaluate((el) => { let o = 1; for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o; });
        await page.locator('.think-pick').first().waitFor(); await page.mouse.move(2, 450); await page.waitForTimeout(400);
        assert.equal(await seen('.think-pick'), 1);
        const lefts = await page.locator('.think-pick').evaluateAll((els) => [...new Set(els.map((e) => Math.round(e.getBoundingClientRect().left)))]);
        assert.equal(lefts.length, 1, `the boxes are one column, not ${lefts}`);
        await nav(page, 'یادداشت');
        // a note of several lines: one of a single line has its acts in one place, and no «⋯» on the line
        await addNote(page, 'خط یک\nخط دو'); await openNote(page, page.getByTestId('notes-list').locator('li').filter({ hasText: 'خط یک' }).first());
        await page.locator('.note-mark').first().waitFor(); await page.mouse.move(2, 450); await page.waitForTimeout(400);
        assert.equal(await seen('.note-mark'), 1);
      });
    } finally { await ctx.close(); }
  }

  for (const width of [390, 1280]) {
    const { ctx, page } = await open(width); await sample(page);
    try {
      await guard(`rows at ${width}: «درخواست دوباره» is the last line of a row out of date; a line between every two facts, none before the first of a line`, async () => {
        await nav(page, 'خروجی‌ها');
        const again = page.getByTestId('output-again'); await again.first().waitFor();
        assert.ok(await again.evaluateAll((els) => els.every((e) => e === e.closest('article').lastElementChild)));
        await nav(page, 'فکر'); await page.getByTestId('facts').first().waitFor();
        const bad = await page.getByTestId('facts').evaluateAll((els) => els.flatMap((box) => {
          const edge = box.getBoundingClientRect().right;
          return [...box.querySelectorAll('.mb-fact')].filter((f, i, all) => {
            const first = !i || f.getBoundingClientRect().top > all[i - 1].getBoundingClientRect().bottom - 2;
            return first !== f.getBoundingClientRect().right > edge + 1; // the first of a line has its rule outside the box, where it is clipped
          }).map((f) => f.textContent);
        }));
        assert.deepEqual(bad, []);
      });
    } finally { await ctx.close(); }
  }

  step('§۱۲۷ · a saved request is found where a request is made; «مقایسهٔ مبنا» is one tap from Home');
  for (const width of [390, 1280]) {
    const { ctx, page } = await open(width); await sample(page);
    try {
      await guard(`saved requests at ${width}: over the request, what she wrote waits under them, and one of them can start it`, async () => {
        await nav(page, 'خانه');
        await page.getByRole('main').getByRole('button', { name: 'درخواست برای ابزار دیگر' }).first().click();
        const line = page.locator('#ai-request-line'); await line.fill('نوشتهٔ خودم');
        await page.getByRole('dialog').first().getByRole('button', { name: 'بیشتر', exact: true }).click(); await page.getByRole('menuitem', { name: 'ذخیرهٔ درخواست' }).click();
        const way = page.getByRole('button', { name: /^درخواست‌های ذخیره‌شده/ }); await way.waitFor(); await way.click();
        const list = page.getByRole('list', { name: 'درخواست‌های ذخیره‌شده' }); await list.waitFor();
        await page.keyboard.press('Escape'); await list.waitFor({ state: 'detached' });
        assert.equal(await line.inputValue(), 'نوشتهٔ خودم', 'closing the list lost what she wrote');
        await line.fill(''); await way.click(); await list.waitFor();
        await list.getByRole('button', { name: /^باز کردن درخواست «.*نوشتهٔ خودم/ }).click(); await list.waitFor({ state: 'detached' });
        assert.equal(await line.inputValue(), 'نوشتهٔ خودم', 'the saved request did not start this one');
        await page.keyboard.press('Escape');
      });
      await guard(`compare at ${width}: from Home and back to Home`, async () => {
        await nav(page, 'خانه');
        await page.getByRole('main').getByRole('button', { name: 'مقایسهٔ مبنا' }).first().click();
        await page.getByTestId('compare-range').waitFor(); await page.waitForTimeout(300); await page.keyboard.press('Escape');
        await page.waitForTimeout(400); assert.equal(await page.getByRole('dialog').count(), 0);
      });
    } finally { await ctx.close(); }
  }

  step('§۱۳۳ · «خواندن با هم»: one label or section as one text; what is not settled stands apart; back is where she was');
  for (const width of [390, 1280]) {
    const { ctx, page } = await open(width); await sample(page);
    try {
      await guard(`read together at ${width}: from a label that is on, and back to it with the filter still on`, async () => {
        await nav(page, 'مبنا');
        const read = page.getByTestId('read-together'); const settled = read.getByRole('heading', { name: 'مبنا', exact: true });
        // the first label of the sample that has something settled: one with only proposals says so and has no text
        for (let i = 1; !(await settled.count()); i++) {
          if (await read.count()) { await read.getByRole('button', { name: 'برگشت', exact: true }).click(); await read.waitFor({ state: 'detached' }); }
          await page.getByTestId('truth-filter-button').click(); await page.getByLabel('کدام برچسب؟').selectOption({ index: i });
          if (width < 768) await page.getByRole('button', { name: /^نمایش/ }).click(); else await page.keyboard.press('Escape');
          await page.getByTestId('truth-active-filters').getByRole('button', { name: 'خواندن با هم' }).click(); await read.waitFor();
        }
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'the page scrolls sideways');
        await read.getByRole('button', { name: 'برگشت', exact: true }).click(); await read.waitFor({ state: 'detached' });
        assert.equal(await page.getByTestId('truth-active-filters').count(), 1, 'the filter was lost');
      });
      await guard(`read together at ${width}: open thoughts come after everything settled, under words that say so; the browser's back leaves the page`, async () => {
        await page.getByTestId('truth-active-filters').getByRole('button', { name: 'خواندن با هم' }).click();
        const read = page.getByTestId('read-together'); await read.waitFor();
        await read.getByRole('button', { name: /^برچسب: / }).click();
        const rows = page.getByRole('menuitem'); const n = await rows.count(); await page.keyboard.press('Escape');
        const apart = read.getByTestId('read-open');
        for (let i = 0; i < n && !(await apart.count()); i++) { await read.getByRole('button', { name: /^(برچسب|بخش): / }).click(); await rows.nth(i).click(); await page.waitForTimeout(200); }
        assert.ok(await apart.count(), 'no set of the sample has an open thought');
        assert.match(await apart.innerText(), /هنوز تأیید نشده‌اند/);
        assert.equal(await read.evaluate((el) => { const open = el.querySelector('[data-testid=read-open]'); return [...el.querySelectorAll('#doc-body [id^="o-"], #doc-body [id^="r-"]')].every((h) => h.compareDocumentPosition(open) & Node.DOCUMENT_POSITION_FOLLOWING); }), true, 'something settled is under the open thoughts');
        await page.goBack(); await read.waitFor({ state: 'detached' });
      });
    } finally { await ctx.close(); }
  }

  step('§۱۱۴ · an item opened from a list goes back to it; one order for what waits on another; every question is in «منتظر تو»');
  for (const width of [390, 1280]) {
    const { ctx, page } = await open(width); await sample(page);
    try {
      await guard(`return at ${width}: an item closed is the list again, at the same line; the comparison opened from it too`, async () => {
        await nav(page, 'خانه');
        await page.getByRole('button', { name: 'همهٔ تغییرهای مبنا' }).first().click();
        const list = page.getByTestId('all-changes'); await list.waitFor();
        const row = list.locator('li button').last(); await row.scrollIntoViewIfNeeded();
        const top = () => list.evaluate((e) => e.closest('.mb-dialog__body').scrollTop); const was = await top();
        await row.click(); await list.waitFor({ state: 'detached' });
        await page.getByRole('dialog').waitFor(); await page.keyboard.press('Escape');
        await list.waitFor(); await page.waitForTimeout(300);
        assert.ok(Math.abs(await top() - was) < 3, 'the list came back at another line');
        assert.ok(await row.evaluate((e) => e === document.activeElement), 'the line she pressed holds the focus');
        await page.getByRole('dialog').getByRole('button', { name: 'مقایسهٔ مبنا' }).click(); await list.waitFor({ state: 'detached' });
        await page.waitForTimeout(300); await page.keyboard.press('Escape'); await list.waitFor();
        await page.waitForTimeout(300); await page.keyboard.press('Escape'); await list.waitFor({ state: 'detached' });
        await page.waitForTimeout(300); assert.equal(await page.getByRole('dialog').count(), 0);
      });
      await guard(`order at ${width}: an open decision told to rest on another stands after it, in one run, and the other is named`, async () => {
        await nav(page, 'فکر');
        const add = async (text) => {
          await scrollTo(page, 0); await page.getByRole('button', { name: 'افزودن' }).first().click();
          const dialog = page.getByRole('dialog').first(); await dialog.getByLabel('چه چیزی به ذهنت رسید؟').fill(text);
          await dialog.getByRole('button', { name: 'افزودن فکر' }).click();
          const row = page.locator('main li[data-knowledge]').filter({ has: page.getByText(text, { exact: true }) }); await row.waitFor(); await dialog.waitFor({ state: 'hidden' });
          return row;
        };
        const revise = async (row) => { await row.getByRole('button', { name: 'کارهای بیشتر برای فکر' }).click(); await page.getByRole('menuitem', { name: 'ویرایش', exact: true }).click(); await page.getByRole('dialog').getByTestId('thought-kind').getByText('تصمیم باز', { exact: true }).click(); };
        const save = async () => { await page.getByRole('dialog').getByRole('button', { name: 'ذخیره' }).click(); await page.getByRole('dialog').waitFor({ state: 'detached' }); };
        const a = `اول ${width} کدام محله`; const b = `بعد ${width} کدام مدرسه`;
        const first = await add(a); await revise(first); await save();
        const second = await add(b); await revise(second);
        const rest = page.getByRole('group', { name: 'بر چه تکیه دارد؟' });
        await rest.getByRole('button').last().click();
        await rest.getByRole('searchbox').or(rest.getByRole('textbox')).or(rest.getByRole('combobox')).first().fill(a);
        await rest.getByRole('checkbox').first().check(); await save();
        await second.getByText(`منتظر تصمیم باز «${a}»`).waitFor();
        const order = await page.locator('main li').evaluateAll((els, names) => els.map((e) => (e.dataset.testid === 'decision-run' ? 'run' : e.dataset.testid === 'decision-stage' ? 'stage' : names.findIndex((n) => e.dataset.knowledge && e.textContent.includes(n)))).filter((x) => x !== -1), [a, b]);
        const at = order.indexOf('run'); assert.deepEqual(order.slice(at, at + 5).slice(0, 4), ['run', 'stage', 0, 'stage'], JSON.stringify(order));
      });
    } finally { await ctx.close(); }
    await fetch(`${BASE}/api/demo/reset`, { method: 'POST' });
  }

  for (const width of [390, 1280]) {
    const { ctx, page } = await open(width); await sample(page);
    const view = (name) => radio(page, name);
    try {
      await guard(`«مبنا» at ${width}: one filter in the four views (§۱۱۳): it stays when the view changes, and the document says it is a part`, async () => {
        await nav(page, 'مبنا'); await view('سند'); // the labels that something in the document has
        await page.getByTestId('truth-filter-button').click();
        const field = page.getByLabel('کدام برچسب؟'); await field.waitFor();
        const label = await field.locator('option').nth(1).getAttribute('value');
        await field.selectOption(label);
        if (width < 768) await page.getByRole('button', { name: /^نمایش/ }).click(); else await page.keyboard.press('Escape');
        for (const name of ['سند', 'ساختار', 'نمای کلی', 'جدول']) {
          await view(name); await page.waitForTimeout(500);
          assert.ok(await page.getByTestId('truth-active-filters').getByText(`برچسب: ${label}`).isVisible(), name);
          if (name === 'سند') await page.getByText(`فقط برچسب: ${label}`).first().waitFor();
        }
      });
      await guard(`«مبنا» at ${width}: several labelled at once, all or none, and one press takes it back (§۱۱۳)`, async () => {
        await page.getByTestId('truth-active-filters').getByRole('button').first().click();
        const boxes = page.getByRole('checkbox', { name: /^انتخاب «/ }).locator('visible=true');
        await boxes.nth(0).check({ force: true }); await boxes.nth(1).check({ force: true });
        await page.getByTestId('arrange-bar').getByRole('button', { name: /^برچسب زدن/ }).click();
        await page.getByRole('dialog').getByLabel('برچسب', { exact: true }).fill('نگهبان');
        await page.getByRole('button', { name: 'ذخیره', exact: true }).click();
        const tagged = page.getByTestId('facts').filter({ hasText: 'نگهبان' }).locator('visible=true');
        await tagged.nth(1).waitFor(); assert.equal(await tagged.count(), 2);
        await page.getByRole('button', { name: 'واگرد' }).click();
        await tagged.first().waitFor({ state: 'detached' }); assert.equal(await tagged.count(), 0);
      });
      await guard(`«مبنا» at ${width}: moving several changes where they are kept and leaves their effect, and «واگرد» takes the move back (§۱۱۳)`, async () => {
        await page.getByLabel('جستجو').locator('visible=true').last().fill('قیمت اشتراک');
        const boxes = page.getByRole('checkbox', { name: /^انتخاب «قیمت اشتراک ماهانه/ }).locator('visible=true');
        // on a phone the lower row sits under the bottom bar until it is brought to the middle
        for (const box of [boxes.nth(0), boxes.nth(1)]) {
          await box.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
          await box.check({ force: true });
          assert.equal(await box.isChecked(), true, 'the row was not selected');
        }
        const before = await page.evaluate(async () => {
          const headers = { 'x-mabda-user': localStorage.getItem('mabda_user_id') };
          const w = (await (await fetch('/api/workspaces', { headers })).json()).workspaces.find((x) => x.name.includes('قهوه'));
          return (await (await fetch(`/api/workspaces/${w.id}/state`, { headers })).json()).objects.filter((o) => o.title === 'قیمت اشتراک ماهانه').map((o) => ({ id: o.id, nodeId: o.nodeId, alsoIn: o.alsoIn, effectNodeIds: o.effectNodeIds, reach: o.reach }));
        });
        await page.getByRole('button', { name: /^تغییر بخش/ }).click();
        await pickSection(page, 'کارگاه برشته‌کاری');
        // storage moved and effect stayed, so no red line begins to hold and the move is not asked again
        await page.locator('.mb-toast').getByText(/مورد به «کارگاه برشته‌کاری» رفت/).waitFor();
        assert.equal(await page.getByTestId('move-effect').count(), 0, 'a storage move claimed a red line began to hold');
        const read = () => page.evaluate(async () => {
          const headers = { 'x-mabda-user': localStorage.getItem('mabda_user_id') };
          const w = (await (await fetch('/api/workspaces', { headers })).json()).workspaces.find((x) => x.name.includes('قهوه'));
          return (await (await fetch(`/api/workspaces/${w.id}/state`, { headers })).json()).objects.filter((o) => o.title === 'قیمت اشتراک ماهانه').map((o) => ({ id: o.id, nodeId: o.nodeId, alsoIn: o.alsoIn, effectNodeIds: o.effectNodeIds, reach: o.reach }));
        });
        const places = (o) => o.effectNodeIds ?? [o.nodeId, ...(o.alsoIn ?? [])].filter(Boolean);
        const after = await read();
        const workshop = await page.evaluate(async () => {
          const headers = { 'x-mabda-user': localStorage.getItem('mabda_user_id') };
          const w = (await (await fetch('/api/workspaces', { headers })).json()).workspaces.find((x) => x.name.includes('قهوه'));
          return (await (await fetch(`/api/workspaces/${w.id}/state`, { headers })).json()).nodes.find((n) => n.label === 'کارگاه برشته‌کاری')?.id;
        });
        assert.equal(before.length, 2, 'the two subscription prices were not both there');
        for (const was of before) {
          const now = after.find((o) => o.id === was.id);
          assert.equal(now?.nodeId, workshop, `«${was.id}» did not move to the chosen section`);
          assert.deepEqual([places(now), now.reach ?? null], [places(was), was.reach ?? null], `moving storage changed the effect of «${was.id}»`);
        }
        await page.locator('.mb-toast').getByRole('button', { name: 'واگرد' }).click();
        let undone = await read();
        for (let i = 0; i < 20 && !before.every((b) => undone.find((o) => o.id === b.id)?.nodeId === b.nodeId); i += 1) { await wait(150); undone = await read(); }
        for (const was of before) assert.equal(undone.find((o) => o.id === was.id)?.nodeId, was.nodeId, `«واگرد» did not put «${was.id}» back`);
      });
    } finally { await ctx.close(); }
  }

  for (const width of [320, 390, 1280]) {
    const { ctx, page } = await open(width, 900);
    try {
      await sample(page);
      await guard(`Home at ${width}: every sign of a row is level with the row's first line (§۱۲۱)`, async () => {
        await page.locator('.mb-waitrow').first().waitFor();
        const queue = await page.evaluate(() => [...document.querySelectorAll('.mb-waitrow')].filter((r) => r.querySelector('.headline:not(.mb-lead)')).map((r) => { const g = document.createRange(); g.selectNodeContents(r.querySelector('.headline:not(.mb-lead)')); const line = g.getClientRects()[0], b = r.querySelector('.mb-waitrow__sign').firstElementChild.getBoundingClientRect(); return Math.abs(b.top + b.height / 2 - line.top - line.height / 2); }));
        assert.ok(queue.length > 0 && Math.max(...queue) <= 1.5, `the queue: ${queue.map((x) => x.toFixed(1))}`);
        await nav(page, 'مبنا'); await page.locator('main').getByRole('button', { name: /منتظر تو/ }).first().click(); await page.locator('.mb-li__row').first().waitFor();
        const off = await page.evaluate(() => [...document.querySelectorAll('.mb-li__row')].filter((r) => r.offsetParent && r.querySelector('.mb-li__desc')).flatMap((row) => {
          const g = document.createRange(); g.selectNodeContents(row.querySelector('.mb-li__title')); const line = g.getClientRects()[0];
          return [...row.querySelectorAll('.mb-li__lead svg, .mb-li__chev')].map((x) => { const b = x.getBoundingClientRect(); return Math.abs(b.top + b.height / 2 - line.top - line.height / 2); });
        }));
        assert.ok(off.length > 0, 'no two-line row to measure'); assert.ok(Math.max(...off) <= 1.5, `${Math.max(...off).toFixed(1)}px from the first line`);
      });
      await guard(`page heads at ${width}: «فیلترها» stands with the controls at the end edge on every page, and nothing leaves the screen (§۱۲۱)`, async () => {
        for (const [tab, view] of [['فکر', 'فهرست'], ['مبنا', 'ساختار'], ['خروجی‌ها']]) {
          await nav(page, tab); if (view) await radio(page, view);
          const f = page.getByRole('button', { name: /^فیلترها/ }).locator('visible=true').first(); await f.waitFor();
          const head = await page.evaluate(() => { const bs = [...document.querySelectorAll('.mb-page-head button')].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect()); return { left: Math.min(...bs.map((b) => b.left)), h1: document.querySelector('main h1').getBoundingClientRect().left, all: bs.map((b) => b.right) }; });
          const b = await f.boundingBox();
          assert.ok(head.left >= 0, `${tab}: a control is cut at the screen's edge (${head.left})`);
          // in RTL the next control toward the end edge is the one on its left; the last one has only the page's padding after it
          const next = Math.max(...head.all.filter((r) => r <= b.x + 1), 0);
          assert.ok(b.x - next <= 40, `${tab}: ${Math.round(b.x - next)}px between «فیلترها» and the next control`);
        }
      });
      await guard(`«جدول» at ${width} is a table: with no room it scrolls inside its own frame, the name stays in sight, its rows open and are picked (§۱۲۵)`, async () => {
        await nav(page, 'مبنا'); await radio(page, 'جدول');
        const wrap = page.locator('.mb-table-wrap'); await wrap.waitFor();
        const names = () => wrap.evaluate((w) => [...w.querySelectorAll('thead th')].map((h) => h.innerText.trim()));
        assert.equal((await names()).length, 5, 'every column is there at every width'); // one fewer since §۱۶۴: where a text came from is not said
        const sizes = await wrap.evaluate((w) => { const c = (s) => w.querySelector(s).offsetWidth; return { name: c('td.is-name'), one: w.querySelectorAll('thead th')[3].offsetWidth, more: w.scrollWidth - w.clientWidth, page: document.documentElement.scrollWidth - innerWidth }; });
        assert.ok(sizes.page <= 0, 'the page scrolls sideways');
        if (width >= 1280) { assert.ok(sizes.more <= 1, 'a wide page scrolls its table'); assert.ok(sizes.name > sizes.one); }
        else {
          assert.ok(sizes.more > 40, 'nothing to scroll to'); assert.ok(sizes.name >= 100, `the name has ${sizes.name}px`);
          // at rest the state is whole beside the name, and box and chevron are on one line
          const rest = await wrap.evaluate((w) => { const f = w.getBoundingClientRect(); const mid = (e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; };
            const cut = [...w.querySelectorAll('td.is-state')].filter((t) => { const r = document.createRange(); r.selectNodeContents(t); return r.getBoundingClientRect().left < f.left; }).length;
            const off = [...w.querySelectorAll('tbody tr')].filter((r) => r.querySelector('.mb-check__box')).map((r) => Math.abs(mid(r.querySelector('.mb-check__box')) - mid(r.querySelector('.mb-li__chev')))); return { cut, off: Math.max(...off) }; });
          assert.equal(rest.cut, 0, 'a state is cut'); assert.ok(rest.off <= 1.5, `${rest.off}px between box and chevron`);
          // down a long table its column names stay in sight
          await page.evaluate(() => scrollTo(0, 900)); await page.waitForTimeout(400);
          const head = await wrap.evaluate((w) => { const h = w.querySelector('thead th.is-name').getBoundingClientRect(); return { top: h.top, frame: w.getBoundingClientRect().top }; });
          assert.ok(head.frame < -100 && head.top >= -1 && head.top < 120, `the column names are at ${head.top}`); await page.evaluate(() => scrollTo(0, 0));
          await wrap.focus(); await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(400); assert.ok(await wrap.evaluate((w) => w.scrollLeft < 0), 'the arrow keys do not move it');
          await wrap.evaluate((w) => { w.scrollLeft = -w.scrollWidth; }); await settled(page);
          const held = await wrap.evaluate((w) => { const f = w.getBoundingClientRect(); const n = w.querySelector('td.is-name').getBoundingClientRect(); const last = [...w.querySelectorAll('tbody tr:first-child td')].at(-1).getBoundingClientRect(); return { name: n.right <= f.right + 1 && n.left >= f.left, last: last.left >= f.left - 1 && last.right <= n.left + 1 }; });
          assert.deepEqual(held, { name: true, last: true });
        }
        await wrap.getByRole('button', { name: 'عنوان' }).click();
        assert.equal(await wrap.locator('th[aria-sort=ascending]').innerText(), 'عنوان');
        await wrap.getByRole('checkbox', { name: 'انتخاب همه' }).check({ force: true }); await page.getByTestId('arrange-bar').waitFor();
        await page.getByRole('button', { name: 'لغو انتخاب' }).click();
      });
      await guard(`a filter only takes away at ${width}: no choice of «فکر» or «مبنا» shows a row the unfiltered list does not have (§۱۲۵)`, async () => {
        const num = (t) => Number((t.match(/[۰-۹]+/g) ?? ['0']).at(-1).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
        await nav(page, 'فکر');
        const ids = () => page.locator('main li[data-knowledge]').evaluateAll((els) => els.map((e) => e.id || e.textContent.slice(0, 60)));
        const all = new Set(await ids());
        await page.getByTestId('thinking-filter-button').click();
        const boxes = page.getByRole('group', { name: 'کدام نوع فکر؟' }).getByRole('checkbox'); const n = await boxes.count(); assert.ok(n > 1);
        let sum = 0;
        for (let i = 0; i < n; i += 1) {
          sum += num(await boxes.nth(i).evaluate((e) => e.closest('label').textContent));
          await boxes.nth(i).evaluate((e) => e.click()); await settled(page);
          const left = await ids(); assert.ok(left.length > 0 && left.every((x) => all.has(x)), 'a choice added a row');
          await boxes.nth(i).evaluate((e) => e.click()); await settled(page);
        }
        assert.equal(sum, all.size, 'the kinds do not add up to the list: a thought has no choice of its own');
        await page.keyboard.press('Escape'); await page.waitForTimeout(400);
        // the map draws no suggestion at rest, so it offers no filter that would bring one
        await nav(page, 'مبنا'); await radio(page, 'نمای کلی');
        await page.getByTestId('truth-filter-button').click();
        const states = page.getByLabel('کدام وضعیت؟'); if (await states.count()) assert.ok(!(await states.innerText()).includes('پیشنهاد'));
        await page.keyboard.press('Escape'); await page.waitForTimeout(400); await radio(page, 'ساختار');
      });
    } finally { await ctx.close(); }
  }
  { // what the product says at the moment something happens is the whole truth, and one question has one answer everywhere (§۱۲۳)
    const api = async (method, path, body) => { const r = await fetch(`${BASE}/api/workspaces/ws_words${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); assert.ok(r.ok, `${method} ${path} ${r.status}`); return r.json(); };
    const NAME = 'فضای جمله‌ها';
    await api('PUT', '', { id: 'ws_words', name: NAME, slug: 'words', description: '', purpose: 'work', startTemplate: 'work', enabledSpecIds: [], todayChatCount: 0, createdAt: new Date().toISOString() });
    const nodeId = (await api('GET', '/state')).nodes[0].id;
    const put = async (o) => (await api('POST', '/objects', { status: 'Confirmed', provenance: 'User Input', nodeId, ...o })).object;
    const buyers = await put({ type: 'Fact', title: 'مخاطب اصلی', content: 'دانشجوها' }); const channel = await put({ type: 'Decision', title: 'کانال فروش', content: 'فقط حضوری' });
    await api('PUT', `/objects/${channel.id}/dependencies`, { dependsOn: [buyers.id] });
    for (let i = 0; i < 2; i++) await api('POST', '/ai-requests', { kind: 'draft', request: 'متن معرفی', scopeNodeId: nodeId, withChildren: true, record: true });
    const { ctx, page } = await open(390);
    try {
      await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: new RegExp(NAME) }).first().click(); await page.getByText(`خانه: ${NAME}`).waitFor();
      await guard('the add form says that «بر چه تکیه دارد؟» waits in its closed part (§۱۲۳)', async () => {
        await nav(page, 'مبنا'); await page.getByRole('button', { name: /^افزودن/ }).locator('visible=true').first().click();
        const d = page.getByRole('dialog').first(); await d.waitFor(); await d.getByRole('tab', { name: /مبنا/ }).or(d.getByRole('radio', { name: /مبنا/ })).first().click();
        await d.getByText(/^بر چه تکیه دارد؟.*|.*، بر چه تکیه دارد؟.*/).first().waitFor();
        await page.keyboard.press('Escape'); await d.waitFor({ state: 'detached' });
      });
      await guard('replacing an item says at once which item now needs a look (§۱۲۳)', async () => {
        await page.getByText('مخاطب اصلی', { exact: true }).locator('visible=true').first().click(); const d = page.getByRole('dialog').first(); await d.waitFor();
        await beginEdit(page);
        await d.getByRole('textbox', { name: 'متن', exact: true }).first().fill('دانشجوها و استادها');
        await d.getByText('همین حالا جایگزین شود').click(); await d.getByRole('button', { name: /ذخیره|جایگزینی/ }).last().click();
        await page.locator('.mb-toast').getByText(/«کانال فروش» به این تکیه دارد و قدیمی شد/).waitFor();
      });
      await guard('with only an old item waiting there is no preview of confirming: it would say nothing (§۱۲۳)', async () => {
        await nav(page, 'خانه'); await asked(page, 'reviews').first().waitFor();
        assert.equal(await page.getByRole('button', { name: /پیش‌نمایش تأیید/ }).count(), 0);
      });
      await guard('two requests of one day and one kind can be told apart when an answer is pasted (§۱۲۳)', async () => {
        await page.keyboard.press('Control+k'); await page.getByRole('combobox', { name: 'جستجو' }).fill('پاسخ یک درخواست'); await page.getByRole('option').first().waitFor(); await page.keyboard.press('Enter');
        const s = page.getByTestId('request-field').locator('select'); await s.waitFor(); const names = await s.locator('option').allInnerTexts();
        assert.equal(new Set(names).size, names.length, names.join(' | '));
      });
    } finally { await ctx.close(); }
  }

  step('§۱۲۸ · a red line set aside from its own form: it says its sub-sections, the way to an exception, and the exception by name');
  // the guards above leave their spaces behind and the product holds 20 (src/core/limits.ts): the finished ones are archived, as it asks
  for (const w of (await (await fetch(`${BASE}/api/workspaces`)).json()).workspaces) {
    if (['قهوهٔ تخصصی آنلاین', 'استودیو استراتژی استایلوجیکس'].includes(w.name) || w.archivedAt) continue;
    await fetch(`${BASE}/api/workspaces/${w.id}/archive`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archive: true }) });
  }
  for (const width of [1280, 390]) {
    const wid = `ws_reach_${width}`, NAME = `کافهٔ من ${width}`;
    const api = async (method, path, body) => { const r = await fetch(`${BASE}/api/workspaces/${wid}${path}`, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }); if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`); return r.json(); };
    await guard(`at ${width}: a red line of «فروش» is set aside in «عمده», and every place says so`, async () => {
      await api('PUT', '', { id: wid, name: NAME, slug: `reach${width}`, description: '', purpose: 'work', startTemplate: 'work', enabledSpecIds: [], todayChatCount: 0, createdAt: new Date().toISOString() });
      const add = async (label, parentId) => { const r = await api('POST', '/nodes', { label, ...(parentId ? { parentId } : {}) }); return (r.nodes ?? (await api('GET', '/state')).nodes).find((n) => n.label === label).id; };
      const sales = await add('فروش'), bulk = await add('عمده', sales), shop = await add('مغازه', sales);
      const put = async (o) => (await api('POST', '/objects', { status: 'Confirmed', provenance: 'User Input', ...o })).object;
      await put({ type: 'Constraint', title: 'بدون تخفیف', content: 'تخفیف نمی‌دهیم.', nodeId: sales, reach: 'position' });
      await put({ type: 'Decision', title: 'سفارش بالای صد عدد', content: 'سفارش بالای صد عدد ده درصد ارزان‌تر است.', nodeId: bulk });
      const { ctx, page } = await open(width);
      const shot = async (n) => (process.env.SHOTS ? (await page.waitForTimeout(500), page.screenshot({ path: `${process.env.SHOTS}/reach-${width}-${n}.png` })) : null);
      try {
        await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: new RegExp(NAME) }).first().click(); await page.getByText(`خانه: ${NAME}`).waitFor();
        await nav(page, 'مبنا');
        // an empty section under a red line: nothing of its own is not «nothing applies here»
        const empty = page.getByText('چیزی از مبنا در این بخش نیست.').locator('visible=true').last().locator('..');
        const applies = empty.getByRole('button', { name: '۱ چیز این‌جا به کار می‌رود' }); await applies.scrollIntoViewIfNeeded(); await shot('1-page');
        await applies.click(); await page.getByText('آنچه در «مغازه» اثر دارد').waitFor(); await page.getByRole('dialog').first().getByRole('button', { name: 'بستن', exact: true }).last().click();
        assert.equal(await page.getByText('چیزی از مبنا در این بخش نیست.').locator('visible=true').first().locator('..').getByRole('button').count(), 0, 'said only where something applies');
        await page.getByText('بدون تخفیف', { exact: true }).locator('visible=true').first().click();
        await beginEdit(page);
        const form = page.locator('#context-detail-form'); await form.waitFor();
        const said = form.getByTestId('reach-sentence');
        assert.equal(await said.innerText(), 'در «فروش» و زیربخش‌هایش به کار می‌رود.'); await said.scrollIntoViewIfNeeded(); await shot('2-form');
        const pick = async (label) => { await form.getByRole('button', { name: /به کار نرفتن در یک بخش/ }).click(); await page.getByRole('treeitem', { name: new RegExp(`^${label}`) }).or(page.getByRole('option', { name: new RegExp(`^${label}`) })).first().click(); };
        // a section with nothing of its own: it says what is missing, and closing goes back to the red line
        await pick('مغازه'); await page.getByTestId('aside-needs-item').waitFor(); await shot('3-empty');
        await page.getByRole('dialog').first().getByRole('button', { name: 'بستن', exact: true }).last().click(); await beginEdit(page); await form.waitFor();
        await pick('عمده'); const ask = page.getByRole('group', { name: 'کنار گذاشتن برای این بخش' }); await ask.waitFor(); await shot('4-ask');
        // it comes into sight by itself (the sheet is still rising when the question is first there)
        const inSight = (e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; };
        await page.waitForFunction(inSight, await ask.elementHandle(), { timeout: 5000 }).catch(() => assert.fail('the question is out of sight'));
        await ask.getByLabel(/دلیل/).fill('عمده حاشیهٔ سود جدا دارد'); await ask.getByRole('button', { name: 'کنار گذاشتن', exact: true }).click();
        await ask.waitFor({ state: 'detached' }); await page.getByRole('dialog').first().getByRole('button', { name: 'بستن', exact: true }).last().click();
        await beginEdit(page); await form.waitFor(); await said.getByText('جز در').waitFor(); assert.equal(await said.innerText(), 'در «فروش» و زیربخش‌هایش به کار می‌رود، جز در «عمده».'); await said.scrollIntoViewIfNeeded(); await shot('5-form-after');
        assert.ok(shop);
      } finally { await ctx.close(); }
    });
    await guard(`at ${width}: a proposal says what it will set aside, and its approval says it did`, async () => {
      const st = await api('GET', '/state'), bulk = st.nodes.find((n) => n.label === 'عمده').id, line = st.objects.find((o) => o.title === 'بدون تخفیف'), by = st.objects.find((o) => o.title === 'سفارش بالای صد عدد');
      await api('PATCH', `/objects/${by.id}`, { status: 'Proposed' });
      const { ctx, page } = await open(width);
      const shot = async (n) => (process.env.SHOTS ? (await page.waitForTimeout(500), page.screenshot({ path: `${process.env.SHOTS}/reach-${width}-${n}.png` })) : null);
      try {
        await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: new RegExp(NAME) }).first().click(); await page.getByText(`خانه: ${NAME}`).waitFor();
        await whole(page);
        const card = page.locator('[data-knowledge=proposed]').filter({ hasText: 'سفارش بالای صد عدد' }).first();
        await card.getByTestId('waiting-exception').getByText('بدون تخفیف').waitFor(); await card.scrollIntoViewIfNeeded(); await shot('6-proposal');
        // its own form can approve it too, so it says the same before the press (§۱۳۴)
        if (width < 640) { await card.getByRole('button', { name: /کارهای دیگر|بیشتر/ }).first().click(); await page.getByRole('menuitem', { name: 'ویرایش' }).click(); } else await card.getByRole('button', { name: 'ویرایش', exact: true }).click();
        const own = page.getByRole('dialog').last().getByTestId('waiting-exception'); await own.getByText('بدون تخفیف').waitFor(); await own.scrollIntoViewIfNeeded(); await shot('6b-own-form');
        await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' });
        await card.getByRole('button', { name: /^تأیید/ }).first().click();
        await page.locator('.mb-toast').getByText(/«بدون تخفیف» در «عمده» کنار رفت/).waitFor(); await shot('7-approved');
        assert.ok(line && bulk);
      } finally { await ctx.close(); }
    });
  }

  { // where she is stays readable, a document is only read, and what is under what is seen (§۱۳۰)
    const api = async (method, path, body) => { const r = await fetch(`${BASE}/api/workspaces/ws_path${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); assert.ok(r.ok, `${method} ${path} ${r.status}`); return r.json(); };
    const NAME = 'فضای مسیر';
    await api('PUT', '', { id: 'ws_path', name: NAME, slug: 'path', description: '', purpose: 'work', startTemplate: 'work', enabledSpecIds: [], todayChatCount: 0, createdAt: new Date().toISOString() });
    let at = (await api('GET', '/state')).nodes.find((n) => !n.parentId).id;
    const names = ['خدمت‌های اشتراکی قهوهٔ تخصصی', 'اشتراک ماهانه و فصلی', 'ارسال و بسته‌بندی Logistics & SEO', 'پیک شهری با دوچرخه برای محله‌های مرکزی'];
    for (const label of names) {
      at = (await api('POST', '/nodes', { parentId: at, label })).node.id;
      await api('POST', '/objects', { type: 'Fact', status: 'Confirmed', provenance: 'User Input', nodeId: at, title: `دربارهٔ ${label.slice(0, 6)}`, content: `${'متنی که صفحه را بلند می‌کند. '.repeat(30)}\n\n## جزئیات\n\nیک خط.` });
    }
    const { ctx, page } = await open(320);
    try {
      await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: new RegExp(NAME) }).first().click(); await page.getByText(`خانه: ${NAME}`).waitFor();
      await nav(page, 'مبنا'); await radio(page, 'سند'); await page.locator('#doc-body h2').first().waitFor();
      await guard('the document has no «خوانا / Markdown» switch: it is only read (§۱۳۰)', async () => {
        assert.equal(await page.getByRole('radio', { name: /خوانا|Markdown/ }).count(), 0);
      });
      await guard('a section, an item and a heading inside its text look different, and sections are numbered (§۱۳۰)', async () => {
        const look = (sel) => page.locator(`#doc-body ${sel}`).first().evaluate((e) => { const s = getComputedStyle(e.querySelector('span') ?? e); return `${s.fontSize} ${s.fontWeight} ${s.color} ${getComputedStyle(e).borderBottomWidth}`; });
        const looks = [await look(`[data-kind=node]#n-${at}`), await look('[data-kind=object]'), await look(':is(h3,h4,h5,h6):not([data-kind])')];
        assert.equal(new Set(looks).size, 3, looks.join(' | '));
        assert.match(await page.locator(`#n-${at}`).getAttribute('data-num'), /^[۰-۹]+\.([۰-۹]+\.)+$/);
      });
      await guard('the section being read stays whole in «اکنون» on the narrowest phone (§۱۳۰)', async () => {
        await page.locator(`#n-${at}`).evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + scrollY));
        await page.locator(`#n-${at} ~ [data-kind=object]`).first().evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + scrollY + 40));
        const p = page.getByTestId('section-scrubber').locator('[data-path]');
        await page.waitForFunction(() => document.querySelector('[data-testid=section-scrubber] [data-path]')?.textContent.includes('پیک شهری'));
        assert.ok(await p.evaluate((e) => e.getBoundingClientRect().left >= e.closest('.mb-path').getBoundingClientRect().left - 1), 'the line holds it');
        assert.ok((await page.getByTestId('section-scrubber').getAttribute('aria-valuetext')).includes(names[1]), 'the whole path is read out');
        assert.ok(!(await p.innerText()).includes('دربارهٔ'), 'the path ends at the section, not at an item in it');
      });
      await guard('a jump lands the whole heading row below the bar, and the bar keeps one height while she reads (§۱۳۰)', async () => {
        await radio(page, 'ساختار');
        const bar = page.getByTestId('structure-outline'); await bar.waitFor();
        const height = () => bar.evaluate((e) => Math.round(e.getBoundingClientRect().height));
        const before = await height();
        await bar.getByRole('button', { name: 'فهرست' }).click();
        await page.getByRole('menuitem', { name: new RegExp(names[3]) }).first().click();
        await page.waitForTimeout(900);
        const [rowTop, barBottom] = await page.locator(`#node-${at}`).evaluate((e) => [e.closest('.mb-section-head').getBoundingClientRect().top, document.querySelector('[data-testid=structure-outline]').getBoundingClientRect().bottom]);
        assert.ok(rowTop >= barBottom - 1, `the row starts at ${rowTop}, the bar ends at ${barBottom}`);
        assert.equal(await height(), before);
      });
    } finally {
      await ctx.close();
      // its room is given back: spaces are capped per person, and a later guard makes its own
      await fetch(`${BASE}/api/workspaces/ws_path`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirmName: NAME }) });
    }
  }

  step('§۱۳۴ · two copies, answers in reverse, asked again, a section that is gone: each output rests on its own request');
  for (const [width, scheme] of (process.env.SHOTS ? [[390, 'light'], [1280, 'light'], [390, 'dark'], [1280, 'dark']] : [[390, 'light'], [1280, 'dark']])) {
    await guard(`the whole loop of a request at ${width}: every copy keeps its own basis, and a section that is gone never becomes everything (§۱۳۴)`, async () => {
      const wid = `ws_loop_${width}`, NAME = `کافهٔ ${width === 390 ? 'کوچک' : 'بزرگ'}`;
      const api = async (method, path, body) => { const r = await fetch(`${BASE}/api/workspaces/${wid}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); assert.ok(r.ok, `${method} ${path} ${r.status}`); return r.json(); };
      await api('PUT', '', { id: wid, name: NAME, slug: 'loop', description: '', purpose: 'work', startTemplate: 'blank', enabledSpecIds: [], todayChatCount: 0, createdAt: new Date().toISOString() });
      const section = async (label) => (await api('POST', '/nodes', { label })).node.id;
      const fact = async (nodeId, title, content) => (await api('POST', '/objects', { type: 'Fact', status: 'Confirmed', provenance: 'User Input', nodeId, title, content })).object;
      const menu = await section('منو'), team = await section('تیم'), old = await section('حقوق');
      await api('POST', '/objects', { type: 'Fact', status: 'Proposed', provenance: 'User Input', nodeId: menu, title: 'قیمت چای', content: 'چای ۴۴ هزار تومان است.' });
      const price = await fact(menu, 'قیمت قهوه', 'قهوه ۸۰ هزار تومان است.'); const shift = await fact(team, 'شیفت کار', 'دو شیفت داریم.');
      await api('POST', '/saved-packs', { name: 'برای حقوق', kind: 'draft', template: 'حقوق را خلاصه کن', selection: { nodeIds: [old], withChildren: true } });
      await api('DELETE', `/nodes/${old}`);
      const { ctx, page } = await open(width); await page.emulateMedia({ colorScheme: scheme });
      const shot = async (n) => { if (process.env.SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: join(process.env.SHOTS, `${width}-${scheme}-${n}.png`) }); } };
      const dialog = () => page.getByRole('dialog').last();
      // what the page puts on the clipboard, whatever the browser allows
      await page.evaluate(() => { const c = navigator.clipboard ?? {}; window.__copied = []; const keep = async (t) => { window.__copied.push(t); }; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { ...c, writeText: keep, write: async (items) => { for (const i of items) await keep(await (await i.getType('text/plain')).text()); } } }); });
      const copied = async (n) => { await page.waitForFunction((k) => window.__copied.length >= k, n); return page.evaluate((k) => window.__copied[k - 1], n); };
      const outputs = async () => (await api('GET', '/state')).deliverables;
      const idsOf = (d) => d.usedContext.map((u) => `${u.id}@${u.version}`).join();
      let pasted = false;
      const bring = async (request, text) => {
        if (!pasted) { // she pastes first and looks for the way afterwards: while a request waits, it is in sight beside the cut
          pasted = true; await page.evaluate(() => window.dispatchEvent(new CustomEvent('mabda:add', { detail: { kind: 'thought', fresh: true } }))); await dialog().locator('textarea').first().fill('یک\nدو');
          await dialog().getByRole('button', { name: 'پاسخ یک درخواست', exact: true }).waitFor(); await dialog().getByRole('button', { name: CUT }).waitFor(); await dialog().locator('textarea').first().fill(''); await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' });
        }
        await page.getByRole('main').getByRole('button', { name: ANSWER }).first().click(); // «ثبت پاسخ», beside the copied request
        await dialog().locator('textarea').first().fill(`${request.match(/<!-- mabda-pack:\S+ -->/)[0]}\n## خروجی: ${text}\n${text}`);
        await dialog().getByTestId('request-field').waitFor();
      };
      const keep = async () => { const n = (await outputs()).map((d) => d.content).join(); await dialog().getByRole('button', { name: /^(ثبت|ذخیره|به‌روز|افزودن|جایگزین)/ }).last().click(); for (let i = 0; i < 50 && (await outputs()).map((d) => d.content).join() === n; i++) await wait(100); await page.getByRole('dialog').waitFor({ state: 'detached' }); };
      try {
        await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: new RegExp(NAME) }).first().click(); await page.getByText(`خانه: ${NAME}`).waitFor();
        // two copies from one window, about two sections
        await page.getByRole('main').getByRole('button', { name: 'درخواست برای ابزار دیگر' }).first().click();
        await dialog().getByRole('button', { name: /^تغییر بخش/ }).click();
        const list = page.getByTestId('ai-scope-list');
        await list.getByLabel('منو').check(); await dialog().getByText('با ۱ مورد از مبنایت').waitFor();
        await dialog().getByRole('button', { name: 'کپی', exact: true }).click(); const first = await copied(1); await shot('1-copied');
        await list.getByLabel('منو').uncheck(); await list.getByLabel('تیم').check();
        await dialog().getByRole('button', { name: 'کپی', exact: true }).waitFor(); await page.waitForTimeout(600);
        await dialog().getByRole('button', { name: 'کپی', exact: true }).click(); const second = await copied(2);
        assert.ok(first.includes('۸۰ هزار') && second.includes('دو شیفت') && !second.includes('۸۰ هزار'));
        assert.ok(!first.includes('چای'), 'a suggestion nobody approved went out as her knowledge');
        await page.keyboard.press('Escape');
        // the answers, the second one first
        await nav(page, 'خروجی‌ها');
        await bring(second, 'متن تیم'); await shot('2-answer'); await keep();
        await bring(first, 'متن منو'); await keep();
        const made = await outputs();
        assert.equal(idsOf(made.find((d) => d.content.includes('متن منو'))), `${price.id}@1`);
        assert.equal(idsOf(made.find((d) => d.content.includes('متن تیم'))), `${shift.id}@1`);
        // the basis changes, it is asked again, and the answer is the next text of the same output
        await api('PATCH', `/objects/${price.id}`, { content: 'قهوه ۹۵ هزار تومان است.' });
        await page.reload({ waitUntil: 'networkidle' }); await page.getByText(new RegExp(NAME)).first().waitFor(); await nav(page, 'خروجی‌ها');
        await page.evaluate(() => { window.__copied = []; const keep = async (t) => { window.__copied.push(t); }; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: keep, write: async (items) => { for (const i of items) await keep(await (await i.getType('text/plain')).text()); } } }); });
        await shot('3-stale');
        // its request cannot be read just now: said, and no other request opens in its place
        await page.route('**/packs/rq_*', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'internal', message: 'انجام نشد؛ دوباره امتحان کن.' } }) }));
        const again = page.getByRole('main').getByRole('button', { name: /^درخواست دوباره/ }).first();
        await again.click(); await page.locator('.mb-toast').getByText('درخواست قبلی این خروجی خوانده نشد').first().waitFor(); assert.equal(await page.getByRole('dialog').count(), 0, 'a request opened though its record was not read'); await shot('4-not-read');
        await page.unroute('**/packs/rq_*');
        await again.click(); await page.getByTestId('request-basis').waitFor(); await dialog().getByText('با ۱ مورد از مبنایت').waitFor();
        await dialog().getByRole('button', { name: 'کپی', exact: true }).click(); const third = await copied(1); assert.ok(third.includes('۹۵ هزار')); await shot('5-asked-again');
        await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' });
        await bring(third, 'متن تازهٔ منو'); await keep();
        const after = await outputs(); const same = after.find((d) => d.content.includes('متن تازهٔ منو'));
        assert.equal(after.length, 2); assert.equal(idsOf(same), `${price.id}@2`); assert.equal(same.earlierTexts, 1);
        assert.equal((await api('GET', '/state')).stale.length, 0);
        // a saved request about a section that is gone
        await page.getByRole('main').getByRole('button', { name: 'درخواست برای ابزار دیگر' }).first().click();
        await page.getByRole('button', { name: /^درخواست‌های ذخیره‌شده/ }).click();
        await page.getByTestId('pack-scope-missing').waitFor(); await shot('6-saved-gone');
        const row = page.getByRole('list', { name: 'درخواست‌های ذخیره‌شده' });
        assert.ok(await row.getByRole('button', { name: 'کپی', exact: true }).isDisabled());
        await row.getByRole('button', { name: /^باز کردن/ }).click();
        await dialog().getByText(/دیگر نیست\. بخش دیگری را انتخاب کن/).waitFor(); await dialog().getByText(/دیگر نیست\. بخش دیگری/).scrollIntoViewIfNeeded(); await shot('7-request-gone');
        assert.ok(await dialog().getByRole('button', { name: 'کپی', exact: true }).isDisabled());
        await dialog().getByRole('button', { name: 'کل فضا', exact: true }).click(); await dialog().getByText('با ۲ مورد از مبنایت').waitFor();
        assert.ok(await dialog().getByRole('button', { name: 'کپی', exact: true }).isEnabled(), 'her own choice of the whole space opens the copy');
      } catch (e) { await shot('failed'); throw e; } finally { await ctx.close(); await fetch(`${BASE}/api/workspaces/${wid}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirmName: NAME }) }); }
    });
  }

  step('§۱۳۴ · every place a proposal is approved names the rule it sets aside; a request about a section that is gone, one of two or all');
  for (const [width, scheme] of (process.env.SHOTS ? [[390, 'light'], [1280, 'light'], [390, 'dark'], [1280, 'dark']] : [[390, 'light'], [1280, 'dark']])) {
    await guard(`at ${width}, ${scheme}: Home, its own form, «تصمیم همزمان» and the canvas say what is set aside; the request says what is gone (§۱۳۴)`, async () => {
      const wid = `ws_aside_${width}_${scheme}`, NAME = `فروشگاه ${{ 390: 'کوچک', 1280: 'بزرگ' }[width]} ${{ light: 'روز', dark: 'شب' }[scheme]}`;
      const api = async (method, path, body) => { const r = await fetch(`${BASE}/api/workspaces/${wid}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); assert.ok(r.ok, `${method} ${path} ${r.status}`); return r.json(); };
      await api('PUT', '', { id: wid, name: NAME, slug: 'aside', description: '', purpose: 'work', startTemplate: 'blank', enabledSpecIds: [], todayChatCount: 0, createdAt: new Date().toISOString() });
      const section = async (label, parentId) => (await api('POST', '/nodes', { label, ...(parentId ? { parentId } : {}) })).node.id;
      const item = async (type, status, nodeId, title, content) => (await api('POST', '/objects', { type, status, provenance: 'User Input', nodeId, title, content })).object;
      const sales = await section('فروش'), bulk = await section('عمده', sales), menu = await section('منو'), team = await section('تیم'), old = await section('حقوق');
      const line = await item('Constraint', 'Confirmed', sales, 'بدون تخفیف', 'به هیچ‌کس تخفیف نمی‌دهیم.');
      const by = await item('Decision', 'Proposed', bulk, 'تخفیف عمده', 'خرید بالای صد عدد ده درصد ارزان‌تر است.'), pair = await item('Decision', 'Proposed', bulk, 'کف سفارش', 'سفارش عمده از صد عدد شروع می‌شود.');
      await item('Fact', 'Confirmed', menu, 'قیمت قهوه', 'قهوه ۸۰ هزار تومان است.');
      await api('POST', `/objects/${by.id}/overrides`, { targetId: line.id, reason: 'مشتری عمده فرق دارد' });
      const packs = {}; for (const [name, nodeIds] of [['منو و تیم', [menu, team]], ['حقوق', [old]]]) packs[name] = await api('POST', '/saved-packs', { name, kind: 'draft', template: 'خلاصه کن', selection: { nodeIds, withChildren: true } });
      await api('DELETE', `/nodes/${team}`); await api('DELETE', `/nodes/${old}`);
      const { ctx, page } = await open(width); await page.emulateMedia({ colorScheme: scheme });
      const shot = async (n) => { if (process.env.SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: join(process.env.SHOTS, `approve-${width}-${scheme}-${n}.png`) }); } };
      const dialog = () => page.getByRole('dialog').last();
      const says = async (where) => { const w = where.getByTestId('waiting-exception').first(); await w.waitFor(); await w.scrollIntoViewIfNeeded(); assert.match(await w.innerText(), /خط قرمز «بدون تخفیف».*در «عمده»/s); };
      const close = async () => { await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' }); };
      try {
        await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: new RegExp(NAME) }).first().click(); await page.getByText(`خانه: ${NAME}`).waitFor();
        await whole(page);
        const card = page.locator('[data-knowledge=proposed]').filter({ hasText: 'تخفیف عمده' }).first();
        await says(card); await shot('1-home');
        if (width < 640) { await card.getByRole('button', { name: /^کارهای بیشتر/ }).first().click(); await page.getByRole('menuitem', { name: 'ویرایش' }).click(); } else await card.getByRole('button', { name: 'ویرایش', exact: true }).click();
        await says(dialog()); await shot('2-own-form'); await close();
        await nav(page, 'فکر'); await radio(page, 'بوم');
        if (width > 640) { await page.getByRole('button', { name: /متناسب/ }).first().click(); await settled(page); }
        const onBoard = page.locator('.canvas-card', { hasText: 'تخفیف عمده' }).first(); await onBoard.scrollIntoViewIfNeeded();
        if (width > 640) await onBoard.click({ button: 'right' });
        else { // a finger held on the card
          const b = await onBoard.boundingBox(), send = await finger(ctx, page);
          await send('touchStart', b.x + b.width / 2, b.y + b.height / 2); await wait(900); await send('touchEnd');
          if (SAFARI) await wait(800); // the finger here is told, not real: no click of its own follows, so the moment in which the board drops one must pass
        }
        await page.getByRole('menuitem', { name: /^تأیید/ }).click();
        await says(dialog()); await shot('3-canvas'); await close();
        // the two rest on each other: approved together, the same is said
        await api('PUT', `/objects/${by.id}/dependencies`, { dependsOn: [pair.id] }); await api('PUT', `/objects/${pair.id}/dependencies`, { dependsOn: [by.id] });
        await page.reload({ waitUntil: 'networkidle' }); await nav(page, 'خانه');
        await whole(page);
        await page.getByRole('button', { name: /^تأیید…/ }).first().click();
        await says(dialog()); await shot('4-together'); await close();
        // one of two sections is gone: said, and the rest can be copied; all gone: nothing to copy until she chooses
        for (const [name, n, words, open_] of [['منو و تیم', '5-some-gone', /۱ بخش از بخش‌های این درخواست دیگر نیست؛ فقط بقیه خوانده می‌شود/, true], ['حقوق', '6-all-gone', /دیگر نیست\. بخش دیگری را انتخاب کن/, false]]) {
          await page.getByRole('main').getByRole('button', { name: 'درخواست برای ابزار دیگر' }).first().click();
          await dialog().getByLabel(/^شروع از/).selectOption({ label: name });
          const said = dialog().getByText(words); await said.waitFor(); await said.scrollIntoViewIfNeeded(); await page.waitForTimeout(500); await shot(n);
          assert.equal(await dialog().getByRole('button', { name: 'کپی', exact: true }).isEnabled(), open_, name); assert.equal(await dialog().getByText(/^با .* مورد از مبنایت/).count(), open_ ? 1 : 0); await close();
        }
      } catch (e) { await shot('failed'); throw e; } finally { await ctx.close(); await fetch(`${BASE}/api/workspaces/${wid}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirmName: NAME }) }); }
    });
  }

  { // a lost answer is not a failure, and a decision is about the text she read (§۱۳۵)
    const WID = 'ws_lost', NAME = 'فضای جواب گم‌شده';
    const api = async (method, path, body) => { const r = await fetch(`${BASE}/api/workspaces/${WID}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); assert.ok(r.ok, `${method} ${path} ${r.status}`); return r.json(); };
    await api('PUT', '', { id: WID, name: NAME, slug: 'lost', description: '', purpose: 'work', startTemplate: 'work', enabledSpecIds: [], todayChatCount: 0, createdAt: new Date().toISOString() });
    const nodeId = (await api('GET', '/state')).nodes.find((n) => !n.parentId).id;
    const { ctx, page } = await open(1280);
    try {
      await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: new RegExp(NAME) }).first().click(); await page.getByText(`خانه: ${NAME}`).waitFor();
      const notes = async () => (await api('GET', '/state')).notes;
      /** the server gets the act and stores it; its answer is dropped on the way, `times` times */
      const loseAnswers = async (path, times) => { let left = times; await page.route(path, async (route) => { if (route.request().method() === 'GET' || left <= 0) return route.continue(); left -= 1; await route.fetch(); await route.abort('connectionreset'); }); };
      const writeNote = async (text) => {
        await page.getByRole('button', { name: 'افزودن', exact: true }).first().click();
        const box = page.getByRole('dialog');
        await kindOf(box).pick('یادداشت');
        await box.getByRole('textbox').first().fill(text);
        return box;
      };
      const save = (box) => box.getByRole('button', { name: /^(ثبت|ذخیره|افزودن)/ }).last().click();
      await guard('an answer lost once: she sees the result, and it is stored once (§۱۳۵)', async () => {
        await loseAnswers('**/notes', 1);
        const box = await writeNote('جواب یک بار گم شد'); await save(box);
        await page.getByText('یادداشت ثبت شد.').first().waitFor();
        assert.equal((await notes()).filter((n) => n.content.includes('یک بار گم شد')).length, 1);
        await page.unroute('**/notes');
      });
      await guard('an answer lost twice: said as unknown, her text stays, and the next press does not make a second one (§۱۳۵)', async () => {
        await loseAnswers('**/notes', 2);
        const box = await writeNote('جواب دو بار گم شد'); await save(box);
        await page.getByText('نوشته‌ات سر جایش است؛ دوباره بزن').first().waitFor();
        assert.equal(await box.getByRole('textbox').first().inputValue(), 'جواب دو بار گم شد');
        await save(box);
        await box.waitFor({ state: 'hidden' });
        // the question has its answer, so what said «معلوم نیست» is not true any more: it goes at once, not after its reading time
        await page.locator('.mb-toast-slot', { hasText: 'معلوم نیست ذخیره شد' }).first().waitFor({ state: 'hidden', timeout: 1500 });
        assert.equal((await notes()).filter((n) => n.content.includes('دو بار گم شد')).length, 1);
        await page.unroute('**/notes');
      });
      await guard('several items of one text, one refused and one with its answer lost: each is said, and the next press makes no second one, also after a refresh (§۱۸۷)', async () => {
        const words = ['گروهی یک', 'گروهی دو', 'گروهی سه', 'گروهی چهار'], stored = async () => (await notes()).map((n) => n.content).filter((t) => t.startsWith('گروهی')).sort();
        // the second one is refused; the fourth is stored and its answer dropped, every time it is asked
        await page.route('**/notes', async (route) => { if (route.request().method() !== 'POST') return route.continue(); const sent = route.request().postDataJSON(); if (sent.content === words[1]) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { code: 'bad', message: 'پذیرفته نشد (آزمون)' } }) }); if (sent.content !== words[3]) return route.continue(); await route.fetch(); return route.abort('connectionreset'); });
        const box = await writeNote(words.join('\n')); await box.getByRole('button', { name: CUT }).click(); await box.getByText('هر خط یک مورد', { exact: true }).click();
        // with no way to the server the first one says so and the others are not even tried
        let asked = 0; const down = async (route) => { if (route.request().method() !== 'POST') return route.fallback(); asked += 1; return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'busy', message: 'سرور شلوغ است (آزمون)' } }) }); };
        await page.route('**/notes', down); await box.getByRole('button', { name: 'ثبت ۴ مورد' }).click(); await box.getByText('سرور شلوغ است (آزمون)').waitFor(); await box.getByRole('button', { name: 'ثبت ۴ مورد' }).waitFor(); assert.equal(asked, 1, 'every item is sent into the same trouble'); await page.unroute('**/notes', down);
        await box.getByRole('button', { name: 'ثبت ۴ مورد' }).click(); await box.locator('[data-state=unknown]').waitFor({ timeout: 20000 });
        const row = box.getByTestId('answer-block'); assert.equal(await row.count(), 2, `only what is not stored for sure stays: ${(await box.innerText()).replace(/\s+/g, ' ')}`); assert.equal(await row.first().getByRole('alert').count(), 1, 'the refused one does not say why');
        assert.deepEqual(await stored(), [words[0], words[2], words[3]].sort());
        await page.unrouteAll({ behavior: 'ignoreErrors' }); await wait(300); await page.reload(); await page.getByText(`خانه: ${NAME}`).waitFor();
        await page.getByRole('button', { name: 'افزودن', exact: true }).first().click();
        const again = page.getByRole('dialog'); await again.getByTestId('answer-block').nth(1).waitFor(); // it opens where she was
        await again.locator('[data-state=unknown]').getByRole('button', { name: 'دوباره', exact: true }).click(); await again.locator('[data-state=unknown]').waitFor({ state: 'detached' });
        await again.getByRole('button', { name: 'ثبت ۱ مورد' }).click(); await again.getByRole('button', { name: 'تمام', exact: true }).click(); await again.waitFor({ state: 'hidden' });
        assert.deepEqual(await stored(), [...words].sort(), 'something is missing, or was made twice');
      });
      for (const [width, title] of [[1280, 'قیمت پایه'], [390, 'قیمت گوشی']]) await guard(`a draft replaced in another tab is not approved from an old dialog; the dialog then shows the new one, its choices in sight (${width}, §۱۳۵)`, async () => {
        const o = (await api('POST', '/objects', { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title, content: 'صد تومان', nodeId })).object;
        const first = (await api('PATCH', `/objects/${o.id}`, { content: 'دویست تومان', asDraft: true })).object;
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.reload(); await page.getByText(`خانه: ${NAME}`).waitFor();
        // 830: the first text field is only partly in sight, so putting the focus in it would scroll the new text away
        await page.setViewportSize({ width, height: width === 390 ? 844 : 830 });
        await whole(page); await asked(page, 'drafts').filter({ hasText: title }).getByRole('button', { name: 'ویرایش', exact: true }).click();
        const box = page.getByRole('dialog').first();
        await box.getByText('دویست تومان').first().waitFor();
        await api('PATCH', `/objects/${o.id}`, { content: 'سیصد تومان', asDraft: true, expectedUpdatedAt: first.updatedAt });
        // the tab was away and came back: what is behind the dialog is read again, the dialog still shows what she was reading
        const readAgain = page.waitForResponse((r) => r.url().endsWith('/state')); // listened for before it is asked: the answer can come before the next line
        await page.evaluate(() => { const real = Date.now; const flip = (v) => { Object.defineProperty(document, 'visibilityState', { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }; flip('hidden'); Date.now = () => real() + 60_000; flip('visible'); Date.now = real; });
        await readAgain;
        await box.getByRole('button', { name: 'جایگزینی' }).first().click();
        await page.getByRole('alertdialog').or(page.getByRole('dialog').last()).getByRole('button', { name: 'جایگزینی' }).last().click();
        await page.getByText('پس چیزی تأیید یا رد نشد').first().waitFor();
        const now = (await api('GET', '/state')).objects.find((x) => x.id === o.id);
        assert.equal(now.content, 'صد تومان', 'the text she had not read is not approved');
        await page.getByRole('dialog').first().getByText('سیصد تومان').first().waitFor();
        // the message asks her to read again and decide: the choices are on the screen and nothing of the dialog lies under the message
        const under = await page.waitForFunction(() => {
          // the old copy of the sheet has gone and the new one stands still
          if (document.querySelector('.mb-dialog-layer[data-state=closed]') || document.getAnimations().some((a) => a.playState === 'running' && a.effect?.target?.closest?.('.mb-dialog-layer'))) return false;
          const toast = [...document.querySelectorAll('.mb-toast')].map((t) => t.getBoundingClientRect());
          const sheet = document.querySelector('.mb-dialog-layer:not([data-state=closed]) .mb-dialog');
          const seen = (e) => { const r = e.getBoundingClientRect(), clip = e.closest('.mb-dialog__body')?.getBoundingClientRect(); return r.height > 0 && (!clip || (r.top >= clip.top && r.bottom <= clip.bottom + 1)); };
          const hit = (e) => { const r = e.getBoundingClientRect(), clip = e.closest('.mb-dialog__body')?.getBoundingClientRect(), top = Math.max(r.top, clip?.top ?? r.top), bottom = Math.min(r.bottom, clip?.bottom ?? r.bottom); return toast.some((t) => top < t.bottom && bottom > t.top && r.left < t.right && r.right > t.left && bottom > top); };
          const all = [...sheet.querySelectorAll('button')];
          const choices = all.filter((e) => /^(جایگزینی|رد کردن|ادامهٔ ویرایش)/.test(e.textContent.trim()));
          const text = [...sheet.querySelectorAll('[data-decide] *')].find((e) => !e.children.length && e.textContent.includes('سیصد'));
          return toast.length && choices.length >= 3 && choices.every(seen) && text && seen(text) && !all.some(hit);
        }, undefined, { timeout: 5000 }).then(() => true, () => false);
        if (process.env.SHOT_135) await page.screenshot({ path: `${process.env.SHOT_135}/newer-draft-${width}.png` });
        assert.ok(under, 'the new text and the choices are in sight, and nothing of the dialog is under the message');
        // the draft is settled, so the next width starts from a clean list
        await page.keyboard.press('Escape');
        await api('PATCH', `/objects/${o.id}`, { content: 'صد تومان', asDraft: true });
      });
      await guard('one save asks for nothing more: the whole space is not read again because a message was shown (§۱۵۵)', async () => {
        await page.reload(); await page.getByText(`خانه: ${NAME}`).waitFor(); await settled(page);
        let read = 0; const count = (r) => { if (r.method() === 'GET' && r.url().endsWith(`/${WID}/state`)) read += 1; };
        page.on('request', count);
        const box = await writeNote('یک بار ذخیره، یک درخواست'); await save(box);
        await page.getByText('یادداشت ثبت شد.').first().waitFor(); await wait(800);
        page.off('request', count);
        assert.equal(read, 0);
      });
      await guard('a phone whose clock is wrong says «قدیمی» as the server does, and a server of an older build is read again after each act (§۱۵۵)', async () => {
        const o = (await api('POST', '/objects', { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'نرخ ارز ماه پیش', content: 'صد', nodeId, validUntil: new Date(Date.now() - 3 * 86400e3).toISOString().slice(0, 10) })).object;
        await api('PUT', '/deliverables/out_clock', { id: 'out_clock', workspaceId: WID, workstreamId: 'external', deliverableId: 'out_clock', title: 'متن با نرخ ماه پیش', content: 'سلام', executionMode: 'auto', usedContext: [{ id: o.id, version: o.version }], rebuildCount: 0, createdAt: new Date(Date.now() - 20 * 86400e3).toISOString() });
        const other = await ctx.newPage();
        await other.clock.setFixedTime(new Date(Date.now() - 10 * 86400e3));
        // an older build: it names no rows and gives its readings no number
        await other.route(`**/api/workspaces/${WID}/**`, async (route) => { const res = await route.fetch(); const body = await res.json(); delete body.seq; delete body.changed?.space; await route.fulfill({ response: res, json: body }); });
        await other.goto(BASE); await other.getByText(`خانه: ${NAME}`).waitFor();
        await nav(other, 'خروجی‌ها');
        await other.getByText(/اعتبار.*(گذشت|تمام)/).first().waitFor();
        await api('PUT', '/deliverables/out_other', { id: 'out_other', workspaceId: WID, workstreamId: 'external', deliverableId: 'out_other', title: 'متن از دستگاه دیگر', content: 'سلام', executionMode: 'auto', usedContext: [], rebuildCount: 0, createdAt: new Date().toISOString() });
        await other.getByRole('button', { name: 'افزودن', exact: true }).first().click();
        const box = other.getByRole('dialog');
        await kindOf(box).pick('فکر'); await box.getByLabel('چه چیزی به ذهنت رسید؟').fill('از همین گوشی'); await save(box);
        await box.waitFor({ state: 'hidden' });
        await other.getByText('متن از دستگاه دیگر').first().waitFor();
        await other.close();
      });
    } finally {
      await ctx.close();
      await fetch(`${BASE}/api/workspaces/${WID}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirmName: NAME }) });
    }
  }
  { // an answer belongs to the space its act began in, however late it comes (docs/current/flows/saving-and-offline.md)
    const A = { id: 'ws_late_a', name: 'فضای اول' }, B = { id: 'ws_late_b', name: 'فضای دوم' };
    const api = async (wid, method, path, body) => { const r = await fetch(`${BASE}/api/workspaces/${wid}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); assert.ok(r.ok, `${method} ${path} ${r.status}`); return r.json(); };
    const root = {};
    for (const w of [A, B]) {
      await api(w.id, 'PUT', '', { id: w.id, name: w.name, slug: w.id, description: '', purpose: 'work', startTemplate: 'work', enabledSpecIds: [], todayChatCount: 0, createdAt: new Date().toISOString() });
      root[w.id] = (await api(w.id, 'GET', '/state')).nodes.find((n) => !n.parentId).id;
    }
    await api(A.id, 'POST', '/notes', { nodeId: root[A.id], content: '[ایده] دفتر سبز بخرم' });
    await api(A.id, 'POST', '/notes', { nodeId: root[A.id], content: '[ایده] دفتر آبی بخرم' });
    await api(B.id, 'POST', '/notes', { nodeId: root[B.id], content: '[ایده] چراغ راهرو' });
    const { ctx, page } = await open(1280);
    const go = async (w) => { await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: new RegExp(w.name) }).first().click(); await page.getByRole('button', { name: `فضا: ${w.name}` }).first().waitFor(); };
    /** her next act in the first space (the one that speaks of `about`) is stored; its answer waits until `release()`. Whatever address the
     *  page sends it to: an act on its own and several in one press go different ways (§۱۵۴), and that is not what these guards are about */
    const holdAnswer = async (about = '') => {
      let release, came, held; const gate = new Promise((r) => { release = r; }), stored = new Promise((r) => { came = r; });
      const here = `**/api/workspaces/${A.id}/**`;
      const hold = async (route) => {
        const q = route.request();
        if (held || q.method() === 'GET' || !`${q.url()} ${q.postData() ?? ''}`.includes(about)) return route.fallback();
        held = q; const response = await route.fetch(); came(); await gate; await route.fulfill({ response });
      };
      await page.route(here, hold);
      return { stored, release: async () => { const done = page.waitForResponse((r) => r.request() === held); release(); await done; await page.unroute(here, hold); } };
    };
    try {
      await go(A); await nav(page, 'فکر');
      await guard('an answer that comes after she left the space changes nothing in the other one, and says which space it was', async () => {
        const held = await holdAnswer('set-aside');
        const row = page.getByRole('listitem').filter({ hasText: 'دفتر سبز' }).first();
        await row.getByRole('button', { name: 'کارهای بیشتر برای فکر' }).click();
        await page.getByRole('menuitem', { name: 'کنار گذاشتن' }).click();
        await held.stored;
        await go(B); await page.getByText('چراغ راهرو').first().waitFor();
        await held.release();
        await page.getByText('کنار گذاشته شد').first().waitFor();
        assert.equal(await page.locator('main').getByText('دفتر آبی').count(), 0, 'a thought of the first space in the second');
        assert.ok(await page.getByText('در «فضای اول»: کنار گذاشته شد').count(), 'the message does not say which space');
        assert.ok(await page.locator('main').getByText('چراغ راهرو').count(), 'the second space keeps its own');
      });
      await guard('«واگرد» of the space she left goes there first, so what came back is seen', async () => {
        await page.getByRole('region', { name: 'اعلان‌ها' }).getByRole('button', { name: 'واگرد' }).first().click();
        await page.getByRole('button', { name: `فضا: ${A.name}` }).first().waitFor();
        await page.locator('main').getByText('دفتر سبز').first().waitFor();
        assert.equal(await page.locator('main').getByText('چراغ راهرو').count(), 0);
      });
      const news = page.getByRole('region', { name: 'اعلان‌ها' });
      // ── the space is read again while she works: an older read never puts back what was there before (docs/current/flows/saving-and-offline.md) ──
      /** back to the tab after a minute: the page asks for the space again */
      const comeBack = () => page.evaluate(() => {
        const real = Date.now; const as = (v) => { Object.defineProperty(document, 'visibilityState', { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); };
        as('hidden'); Date.now = () => real() + 60_000; as('visible'); Date.now = real;
      });
      /** the next read of the space is answered by the server now, and reaches the page only at `release()` (or fails then) */
      const holdRead = async (fails = false) => {
        let go; const gate = new Promise((r) => { go = r; }); let came; const asked = new Promise((r) => { came = r; }); let end; const done = new Promise((r) => { end = r; });
        await page.route('**/ws_late_a/state', async (route) => { const response = await route.fetch(); came(); await gate; await (fails ? route.abort('connectionreset') : route.fulfill({ response })); end(); }, { times: 1 });
        return { asked, release: async () => { go(); await done; await page.waitForLoadState('networkidle'); await settled(page); } };
      };
      const hours = (await api(A.id, 'POST', '/objects', { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'ساعت کار', content: 'از نه تا پنج', nodeId: root[A.id] })).object;
      const openHours = async () => {
        await page.keyboard.press('Control+KeyK');
        const box = page.getByRole('dialog'); await box.locator('input').first().fill(hours.title);
        await box.getByRole('option').filter({ hasText: hours.title }).first().waitFor(); await page.keyboard.press('Enter');
        await beginEdit(page);
        return box;
      };
      const saveNow = async (box) => { await box.getByText('همین حالا جایگزین شود').click(); await page.locator('.mb-dialog__foot .mb-btn--primary').last().click(); await box.waitFor({ state: 'detached' }); };
      const shows = async (text, not) => { await nav(page, 'مبنا'); await page.locator('main').getByText(text).first().waitFor(); assert.equal(await page.locator('main').getByText(not).count(), 0, `«${not}» came back`); };
      await go(B); await go(A); await page.waitForLoadState('networkidle');
      await guard('a save while the space is being read again: the older text does not come back', async () => {
        const read = await holdRead(); await comeBack(); await read.asked;
        const box = await openHours(); await page.locator('#context-content').fill('از نه تا شش'); await saveNow(box);
        await read.release();
        await shows('از نه تا شش', 'از نه تا پنج');
      });
      await guard('two reads that cross: the one asked last stays on the page', async () => {
        const read = await holdRead(); await comeBack(); await read.asked;
        await api(A.id, 'PATCH', `/objects/${hours.id}`, { content: 'از نه تا هفت' }); // the other device
        await comeBack();
        await shows('از نه تا هفت', 'از نه تا شش');
        await read.release();
        await shows('از نه تا هفت', 'از نه تا شش');
      });
      await guard('a read that fails after a save leaves the page as the save made it', async () => {
        const read = await holdRead(true); await comeBack(); await read.asked;
        const box = await openHours(); await page.locator('#context-content').fill('از نه تا هشت'); await saveNow(box);
        await read.release();
        await shows('از نه تا هشت', 'از نه تا هفت');
      });
      await guard('a save that a server of an older build stored, and whose reading again fails: the page stays, and says it may be behind', async () => {
        await api(A.id, 'PATCH', `/objects/${hours.id}`, { content: 'از نه تا هشت و نیم', asDraft: true });
        // the read itself is waited for: «networkidle» is already true when it has not been sent yet, and the form then opened without the draft
        const fresh = page.waitForResponse((r) => r.url().endsWith('/ws_late_a/state')); await comeBack(); await (await fresh).finished(); await settled(page);
        await openHours();
        // it does not say which rows changed, so the page reads them
        const older = async (route) => { const res = await route.fetch(); const body = await res.json(); delete body.changed?.space; await route.fulfill({ response: res, json: body }); };
        await page.route('**/ws_late_a/objects/**', older);
        const read = await holdRead(true);
        await page.getByRole('dialog').getByRole('button', { name: /^جایگزینی/ }).first().click();
        await page.getByRole('alertdialog').or(page.getByRole('dialog').last()).getByRole('button', { name: /جایگزین/ }).last().click();
        await read.asked; await read.release(); await page.unroute('**/ws_late_a/objects/**', older);
        await news.getByText('صفحه تازه نشد').first().waitFor();
        assert.equal(await page.getByText('این فضا باز نشد').count(), 0, 'the whole page gave way to an error after a save that was stored');
        await news.getByRole('button', { name: 'دوباره' }).first().click(); await page.waitForLoadState('networkidle');
        await page.keyboard.press('Escape');
        await shows('از نه تا هشت و نیم', 'از نه تا هفت');
      });
      await guard('an open form is not filled again by a read that comes meanwhile, older or newer', async () => {
        const read = await holdRead(); await comeBack(); await read.asked;
        const box = await openHours(); const text = page.locator('#context-content');
        await text.fill('جملهٔ نیمه‌کاره');
        await read.release();
        assert.equal(await text.inputValue(), 'جملهٔ نیمه‌کاره');
        await comeBack(); await page.waitForLoadState('networkidle'); await settled(page);
        assert.equal(await text.inputValue(), 'جملهٔ نیمه‌کاره');
        await saveNow(box);
        await shows('جملهٔ نیمه‌کاره', 'از نه تا هشت و نیم');
      });
      await nav(page, 'فکر');
      await guard('a change that the server made is in «همهٔ تغییرها» at once, without the log being read again; an older state that comes late does not take it away (§۱۴۰)', async () => {
        const made = (await api(A.id, 'POST', '/objects', { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'ساعت ناهار', content: '۹ تا ۵', nodeId: root[A.id] })).object;
        await page.reload({ waitUntil: 'networkidle' });
        await page.getByRole('button', { name: `فضا: ${A.name}` }).first().waitFor();
        let whole = 0; const count = (r) => { if (/\/changes\/log$/.test(r.url())) whole += 1; }; page.on('request', count);
        // the state is read again (back to the tab), and that older answer waits until after her edit
        let release; const gate = new Promise((r) => { release = r; }); let asked; const read = new Promise((r) => { asked = r; });
        await page.route('**/ws_late_a/state', async (route) => { const response = await route.fetch(); asked(); await gate; await route.fulfill({ response }); }, { times: 1 });
        await page.evaluate(() => {
          const real = Date.now; const as = (v) => { Object.defineProperty(document, 'visibilityState', { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); };
          as('hidden'); Date.now = () => real() + 60_000; as('visible'); Date.now = real;
        });
        await read;
        await page.keyboard.press('Control+KeyK');
        const box = page.getByRole('dialog'); await box.locator('input').first().fill(made.title);
        await box.getByRole('option').filter({ hasText: made.title }).first().waitFor();         await page.keyboard.press('Enter'); await beginEdit(page);
        await page.locator('#context-content').fill('۹ تا ۶');
        await box.getByText('همین حالا جایگزین شود').click();
        await page.locator('.mb-dialog__foot .mb-btn--primary').last().click();
        await box.waitFor({ state: 'detached' });
        const late = page.waitForResponse('**/ws_late_a/state'); release(); await late;
        await page.waitForLoadState('networkidle');
        await nav(page, 'مبنا');
        await page.locator('main').getByText('۹ تا ۶').first().waitFor();
        assert.equal(await page.locator('main').getByText('۹ تا ۵').count(), 0, 'the older text came back');
        await nav(page, 'خانه');
        await page.getByRole('button', { name: /همهٔ تغییرهای مبنا/ }).first().click();
        await page.getByRole('dialog').getByText('ساعت ناهار').first().waitFor();
        await page.getByRole('dialog').getByText('ویرایش').first().waitFor();
        assert.equal(whole, 0, 'the whole log was read again');
        page.off('request', count);
        await page.keyboard.press('Escape');
        await nav(page, 'فکر');
      });
      await guard('§۱۵۵ two answers that cross: the one of the earlier act does not bring back what the later act took away', async () => {
        for (const t of ['پیام اول شب', 'پیام آخر شب']) await api(A.id, 'POST', '/notes', { nodeId: root[A.id], content: `[ایده] ${t}` });
        await go(B); await go(A); await nav(page, 'فکر');
        const { thoughts } = await api(A.id, 'GET', '/state'), first = thoughts.find((t) => t.text.includes('پیام اول شب'));
        const aside = async (title) => { await page.getByRole('menu').waitFor({ state: 'detached' }); await page.getByRole('listitem').filter({ hasText: title }).first().getByRole('button', { name: 'کارهای بیشتر برای فکر' }).click(); await page.getByRole('menuitem', { name: 'کنار گذاشتن' }).click(); };
        const held = await holdAnswer(first.id);
        await aside('پیام اول شب'); await held.stored;
        await aside('پیام آخر شب'); await page.locator('main').getByRole('listitem').filter({ hasText: 'پیام آخر شب' }).waitFor({ state: 'detached' });
        await held.release();
        await page.locator('main').getByRole('listitem').filter({ hasText: 'پیام اول شب' }).waitFor({ state: 'detached' });
        assert.equal(await page.locator('main').getByRole('listitem').filter({ hasText: 'پیام آخر شب' }).count(), 0, 'the older answer put the list as it was over the newer one');
        await page.reload(); await page.locator('main').getByText('دفتر سبز').first().waitFor(); // its two messages would be in the way of the next guards
      });
      /** a thought of the first space set aside, answered only after she is in the second */
      const lateSetAside = async (title) => {
        await go(A); await nav(page, 'فکر');
        const held = await holdAnswer('set-aside');
        await page.getByRole('listitem').filter({ hasText: title }).first().getByRole('button', { name: 'کارهای بیشتر برای فکر' }).click();
        await page.getByRole('menuitem', { name: 'کنار گذاشتن' }).click();
        await held.stored; await go(B); await page.getByText('چراغ راهرو').first().waitFor(); await held.release();
        await page.getByText('در «فضای اول»: کنار گذاشته شد').first().waitFor();
      };
      await guard('«واگرد» of the space she left never takes her away from what she is writing', async () => {
        await lateSetAside('دفتر سبز');
        await page.keyboard.press('n');
        const field = page.getByRole('dialog').locator('textarea').first();
        await field.fill('جملهٔ نیمه‌کاره');
        await news.getByRole('button', { name: 'واگرد' }).first().click();
        await news.getByText('اول نوشته یا پنجرهٔ باز این‌جا').first().waitFor();
        assert.equal(await field.inputValue(), 'جملهٔ نیمه‌کاره');
        await page.getByRole('button', { name: `فضا: ${B.name}`, includeHidden: true }).first().waitFor({ state: 'attached' });
        await field.fill(''); await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'hidden' });
        await news.getByRole('button', { name: 'واگرد' }).last().click(); // still offered, and it works now
        await page.getByRole('button', { name: `فضا: ${A.name}` }).first().waitFor();
        await page.locator('main').getByText('دفتر سبز').first().waitFor();
      });
      await guard('«واگرد» of a space archived meanwhile says so and leaves her where she is', async () => {
        await lateSetAside('دفتر سبز');
        await api(A.id, 'POST', '/archive', {});
        await news.getByRole('button', { name: 'واگرد' }).last().click();
        await news.getByText('فضای «فضای اول» بایگانی شده است').first().waitFor();
        await page.getByRole('button', { name: `فضا: ${B.name}` }).first().waitFor();
        await page.locator('main').getByText('چراغ راهرو').first().waitFor();
        await api(A.id, 'POST', '/archive', { archive: false });
      });
      await guard('an approval answered late leaves the space she is in open to use', async () => {
        const o = (await api(A.id, 'POST', '/objects', { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'قیمت پایه', content: 'صد تومان', nodeId: root[A.id] })).object;
        await api(A.id, 'PATCH', `/objects/${o.id}`, { content: 'دویست تومان', asDraft: true });
        await page.reload(); await page.getByRole('button', { name: /^فضا: / }).first().waitFor(); await go(A); await nav(page, 'خانه');
        const held = await holdAnswer('draft/approve');
        await whole(page);
        await page.locator('main').getByRole('button', { name: 'جایگزینی' }).first().click();
        await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: 'جایگزینی' }).last().click();
        await held.stored;
        await go(B); await page.getByText(`خانه: ${B.name}`).waitFor();
        await held.release(); await wait(800);
        assert.equal(await page.locator('[inert][aria-busy="true"]').count(), 0, 'the page takes no click');
        await page.getByText(`خانه: ${B.name}`).waitFor();
      });
      await guard('«واگرد» of a space deleted meanwhile says so and leaves her where she is', async () => {
        await lateSetAside('دفتر آبی');
        await api(A.id, 'DELETE', '', { confirmName: A.name });
        await news.getByRole('button', { name: 'واگرد' }).last().click();
        await news.getByText('فضای «فضای اول» حذف شده است').first().waitFor();
        await page.locator('main').getByText('چراغ راهرو').first().waitFor();
      });
    } finally {
      await ctx.close();
      for (const w of [A, B]) await fetch(`${BASE}/api/workspaces/${w.id}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirmName: w.name }) });
    }
  }

  // ── the first record of every kind arrives, and the last one leaves, under every open view (docs/decisions §۱۵۰) ──
  // the class of fault this closes: a view drawn in one shape for «nothing yet» and in another for «something», that breaks at the change
  for (const width of [1280, 390]) {
    let n = 0, WID = '', NAME = ''; // a space of its own for each view: what was put away in one would make the next not empty
    const send = async (method, path, body) => { const r = await fetch(`${BASE}/api/workspaces/${WID}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); assert.ok(r.ok, `${method} ${path} ${r.status} ${r.ok ? '' : await r.text()}`); return r.json(); };
    const at = new Date().toISOString();
    const dropSpace = () => WID && fetch(`${BASE}/api/workspaces/${WID}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirmName: NAME }) });
    const freshSpace = async () => {
      const last = WID; const drop = last && { url: `${BASE}/api/workspaces/${last}`, name: NAME };
      n += 1; WID = `ws_first_${width}_${n}`; NAME = `فضای اولین ${width} ${n}`;
      await send('PUT', '', { id: WID, name: NAME, slug: WID, description: '', purpose: 'work', startTemplate: 'blank', enabledSpecIds: [], todayChatCount: 0, createdAt: at });
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: new RegExp(`${NAME}(?!\\d)`) }).first().click(); await page.getByRole('button', { name: `فضا: ${NAME}` }).first().waitFor();
      if (drop) await fetch(drop.url, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirmName: drop.name }) });
    };
    const state = () => send('GET', '/state');
    const { ctx, page } = await open(width);
    const thrown = []; page.on('pageerror', (e) => thrown.push(e.message.slice(0, 160)));
    // [the kind, how the first one comes, how it goes]; each stands on the ones before it, and they leave in the opposite order
    const gone = async (id) => { await send('PATCH', `/objects/${id}`, { status: 'Archived' }); const { impact } = await send('GET', `/objects/${id}/purge-impact`); await send('DELETE', `/objects/${id}/permanent`, { confirm: true, seen: impact.seen }); };
    const kinds = (() => { const made = {}; const node = async () => (made.node ??= (await state()).nodes[0]?.id ?? (await send('POST', '/nodes', { label: 'بخش اول' })).node.id); return [
      ['بخش', async () => { made.node = (await send('POST', '/nodes', { label: 'بخش اول' })).node.id; }, async () => { await send('DELETE', `/nodes/${made.node}`); made.node = undefined; }],
      ['یادداشت', async () => { made.note = (await send('POST', '/canvas/free/notes', { content: 'یادداشت آزاد', nodeId: await node(), x: 10, y: 10 })).note.id; }, () => send('DELETE', `/notes/${made.note}`)],
      ['فکر', async () => { await send('POST', '/notes', { nodeId: await node(), content: '[ایده] دفتر سبز بخرم' }); made.thought = (await state()).thoughts[0].id; }, () => send('POST', `/thoughts/${made.thought}/set-aside`, {})],
      ['پیشنهاد', async () => { made.proposal = (await send('POST', '/objects', { type: 'Decision', status: 'Proposed', provenance: 'User Input', title: 'ارسال رایگان', content: 'از فردا', nodeId: await node() })).object.id; }, () => gone(made.proposal)],
      ['مورد مبنا', async () => { made.item = (await send('POST', '/objects', { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'ساعت کار', content: 'از نه تا پنج', nodeId: await node() })).object.id; }, () => gone(made.item)],
      ['خط قرمز', async () => { made.line = (await send('POST', '/objects', { type: 'Constraint', status: 'Confirmed', provenance: 'User Input', title: 'کف قیمت', content: 'زیر ۱۰۰ نه', nodeId: await node() })).object.id; }, () => gone(made.line)],
      ['سنجه', async () => { made.metric = (await send('POST', '/metrics', { name: 'سفارش', unit: 'عدد', direction: 'up' })).metric.id; }, () => send('POST', `/metrics/${made.metric}/archive`, {})],
      ['خروجی', () => send('PUT', '/deliverables/first_out', { id: 'first_out', workspaceId: WID, workstreamId: 'external', deliverableId: 'first_out', title: 'متن معرفی', content: 'سلام', executionMode: 'auto', usedContext: [], rebuildCount: 0, createdAt: at }), () => send('DELETE', '/deliverables/first_out')],
    ]; })();
    /** back to the tab after a minute: the page reads the space again, and the change arrives under the open view */
    const arrives = async () => {
      const read = page.waitForResponse((r) => r.url().endsWith(`/${WID}/state`));
      await page.evaluate(() => { const real = Date.now; const as = (v) => { Object.defineProperty(document, 'visibilityState', { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }; as('hidden'); Date.now = () => real() + 60_000; as('visible'); Date.now = real; });
      await read; await settled(page);
    };
    const sound = async (what) => {
      assert.deepEqual(thrown, [], what);
      assert.equal(await page.locator('[data-fault]').count(), 0, `${what}: the fault screen`);
    };
    try {
      await freshSpace();
      for (const tab of ['خانه', 'یادداشت', 'فکر', 'مبنا', 'خروجی‌ها']) {
        await nav(page, tab);
        const views = await page.locator('main [role=radiogroup][aria-label^="نمای "] [role=radio]').allInnerTexts();
        for (const view of views.length ? views.map((v) => v.trim()) : ['']) {
          const place = view ? `${tab}، ${view}` : tab;
          await guard(`at ${width}: «${place}» stays whole when the first of each kind arrives and when the last one leaves (§۱۵۰)`, async () => {
            await freshSpace(); thrown.length = 0; await nav(page, tab);
            if (view) await radio(page, view);
            await arrives(); await sound('empty');
            const [[, addSection, removeSection], ...rest] = kinds;
            await addSection(); await arrives(); await sound('the first «بخش»');
            await removeSection(); await arrives(); await sound('the last «بخش» gone');
            for (const [kind, add] of rest) { await add(); await arrives(); await sound(`the first «${kind}»`); }
            for (const [kind, , remove] of [...rest].reverse()) { await remove(); await arrives(); await sound(`the last «${kind}» gone`); }
          });
        }
      }
    } finally {
      await ctx.close();
      await dropSpace();
    }
  }

  { // a part of the page that breaks says what is true and takes nothing with it (docs/decisions §۱۵۰, src/app/FaultBoundary.tsx)
    const part = /DocWorkspace\.tsx/;
    const visit = async (prepare, fn) => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'fa-IR' }); const page = await ctx.newPage();
      try { await prepare(page); await page.goto(BASE, { waitUntil: 'networkidle' }); await page.getByText(/^خانه: /).waitFor(); await fn(page); } finally { await ctx.close(); }
    };
    const fault = (page) => page.locator('[data-fault]');
    await guard('a view whose code did not arrive blames the network, and one that broke does not; the way to the others stays (§۱۵۰)', async () => {
      await visit((page) => page.route(part, (r) => r.abort()), async (page) => {
        await nav(page, 'مبنا'); await radio(page, 'سند'); await fault(page).waitFor();
        assert.match(await fault(page).innerText(), /بار نشد[\s\S]*اینترنت/);
        await page.unroute(part); await fault(page).getByRole('button', { name: 'تلاش دوباره' }).click(); await fault(page).waitFor({ state: 'detached' });
      });
      await visit((page) => page.route(part, (r) => r.fulfill({ contentType: 'text/javascript', body: 'export const DocWorkspace = () => { throw new TypeError("planted"); }' })), async (page) => {
        const report = page.waitForRequest('**/api/client-errors');
        await nav(page, 'مبنا'); await radio(page, 'سند'); await fault(page).waitFor(); await report;
        const said = await fault(page).innerText();
        assert.match(said, /درست نمایش داده نشد/); assert.doesNotMatch(said, /اینترنت/, 'our own fault, laid on her network');
        await radio(page, 'جدول'); assert.equal(await fault(page).count(), 0, 'the fault followed her to another view');
      });
    });
    await guard('when the whole page breaks, what she had written and not saved is given back (§۱۵۰)', async () => {
      await visit(async () => {}, async (page) => {
        const text = 'قیمت عمده از شنبه عوض شود';
        await page.getByRole('button', { name: 'افزودن' }).first().click();
        await page.locator('.mb-dialog-layer textarea').first().fill(text);
        await page.route('**/state', async (r) => { const res = await r.fetch(); const j = await res.json(); await r.fulfill({ json: { ...j, nodes: j.nodes.map((n) => ({ ...n, label: null })) } }); });
        await page.evaluate(() => { const real = Date.now; const as = (v) => { Object.defineProperty(document, 'visibilityState', { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }; as('hidden'); Date.now = () => real() + 60_000; as('visible'); Date.now = real; });
        await fault(page).waitFor();
        assert.equal(await fault(page).locator('textarea').inputValue(), text);
      });
    });
  }

  // what a person does every day, by its goal: the pieces have their own tests, these check that they still meet in the page. One space for all of them
  if (!process.env.ONLY || process.env.ONLY.includes('daily')) {
    step('daily acts: the keyboard, connecting, a layer on a phone, writing marks, erasing for good, a number, a due decision, the first questions');
    const wid = 'ws_daily', NAME = 'فضای روزمره';
    const api = async (method, path, body) => { const r = await fetch(`${BASE}/api/workspaces/${wid}${path}`, { method, headers: { 'content-type': 'application/json', 'x-mabda-kinds': '2' }, body: body && JSON.stringify(body) }); assert.ok(r.ok, `${method} ${path} ${r.status}`); return r.json(); };
    const state = () => api('GET', '/state');
    /** what is stored becomes what the act says; the act itself is a press, so the store answers a moment later */
    const becomes = async (say, ok) => { for (let i = 0; i < 60; i++) { if (ok(await state())) return; await wait(100); } assert.fail(say); };
    await api('PUT', '', { id: wid, name: NAME, slug: 'daily', description: '', purpose: 'work', startTemplate: 'blank', enabledSpecIds: [], todayChatCount: 0, createdAt: new Date().toISOString() });
    const inSpace = async (width, fn) => {
      const { ctx, page } = await open(width);
      try {
        await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: new RegExp(NAME) }).first().click(); await page.getByText(`خانه: ${NAME}`).waitFor(); await settled(page);
        await fn(page, ctx);
      } finally { await ctx.close(); }
    };
    const quiet = (page) => page.getByRole('dialog').last().evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));

    await guard('daily · an empty space is filled from a few questions: each answer is her knowledge, in her words', async () => {
      await inSpace(390, async (page) => {
        await page.getByRole('main').getByRole('button', { name: 'چند سؤال' }).click();
        const answers = ['طراحی هویت برند', 'استارتاپ‌های کوچک'];
        const fields = page.getByRole('dialog').getByRole('textbox'); await fields.nth(1).waitFor();
        for (const [i, a] of answers.entries()) await fields.nth(i).fill(a);
        await page.getByRole('dialog').getByRole('button', { name: 'ثبت جواب‌ها' }).click();
        await becomes('the answers are not in her basis', (st) => answers.every((a) => st.objects.some((o) => o.content.includes(a) && o.status === 'Confirmed')));
      });
    });

    const nodeId = (await api('POST', '/nodes', { label: 'فروش' })).node.id;
    const fact = async (title, content, more = {}) => (await api('POST', '/objects', { type: 'Fact', status: 'Confirmed', provenance: 'User Input', nodeId, title, content, ...more })).object;
    const price = await fact('قیمت اشتراک', 'ماهی ۲۰۰ هزار تومان'), student = await fact('تخفیف دانشجویی', 'سی درصد'), bulk = await fact('تخفیف عمده', 'از ده عدد به بالا');
    const secret = await fact('شمارهٔ کارت', 'شماره ۶۰۳۷-۹۹۷۱ است');

    await guard('daily · something is found and opened with the keyboard alone, and Escape gives the page back', async () => {
      await inSpace(1280, async (page) => {
        await page.keyboard.press('Control+KeyK'); await page.getByRole('combobox', { name: 'جستجو' }).waitFor();
        await page.keyboard.type('تخفیف'); const found = page.getByRole('dialog').getByRole('option');
        for (const o of [student, bulk]) await found.filter({ hasText: o.title }).first().waitFor();
        const at = async (o) => (await page.getByRole('dialog').locator('[role=option][aria-selected=true]').allInnerTexts()).join().includes(o.title);
        const wanted = (await at(student)) ? bulk : student; // the one that is not chosen already: only the arrows bring her to it
        for (let i = 0; i < 12 && !(await at(wanted)); i++) await page.keyboard.press('ArrowDown');
        assert.ok(await at(wanted), 'the arrows do not reach it');
        await page.keyboard.press('Enter');
        await page.getByRole('dialog').getByText(wanted.title, { exact: false }).first().waitFor();
        await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' });
      });
    });

    await guard('daily · two cards are connected by a drag, by two presses and by the keyboard; nothing is built before she says what it means, and undo takes it back', async () => {
      await inSpace(1280, async (page) => {
        for (const [o, x] of [[price, 80], [student, 620]]) await api('PUT', `/canvas/free/objects/${o.id}`, { x, y: 80 });
        await page.reload({ waitUntil: 'networkidle' }); await nav(page, 'فکر'); await radio(page, 'بوم');
        const stage = page.getByTestId('canvas-stage'); const card = (o) => stage.locator(`[data-object-id="${o.id}"]`).first();
        const joined = (st) => st.relationships.some((r) => [r.sourceId, r.targetId].sort().join() === [price.id, student.id].sort().join());
        const ways = {
          'two presses': async () => { await page.getByTestId('canvas-toolbar').getByRole('button', { name: /^وصل کردن/ }).click(); await card(student).click(); await card(price).click(); },
          keyboard: async () => { await stage.focus(); await page.keyboard.press('KeyC'); for (const o of [student, price]) { await card(o).focus(); await page.keyboard.press('Enter'); } },
          drag: async () => { await card(student).hover(); const from = await card(student).getByRole('button', { name: /^وصل کردن/ }).boundingBox(), to = await card(price).boundingBox(); await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2); await page.mouse.down(); await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 }); await page.mouse.up(); },
        };
        await card(price).waitFor();
        for (const [way, connect] of Object.entries(ways)) {
          await connect(); const asks = page.getByRole('dialog', { name: 'وصل کردن' }); await asks.waitFor();
          assert.match(await asks.innerText(), /تخفیف دانشجویی[\s\S]*قیمت اشتراک/, way); assert.ok(!joined(await state()), `${way}: built before the answer`);
          await quiet(page); await asks.getByRole('button', { name: 'وصل کردن' }).click(); await becomes(`${way}: not connected`, joined);
          await asks.waitFor({ state: 'detached' }); await page.keyboard.press('Escape'); await stage.focus(); await page.keyboard.press('Control+KeyZ'); await becomes(`${way}: undo left it`, (st) => !joined(st));
        }
      });
    });

    await guard('daily · on a phone, a tap outside a layer only closes it, and a sheet goes away when it is pulled down', async () => {
      await inSpace(390, async (page) => {
        const here = () => page.locator('nav [aria-current=page]').locator('visible=true').first().innerText();
        const other = await page.locator('nav button', { hasText: 'فکر' }).locator('visible=true').first().boundingBox(); const tap = () => page.touchscreen.tap(other.x + other.width / 2, other.y + other.height / 2);
        const was = await here();
        await page.getByRole('button', { name: /^فضا: / }).first().tap(); await page.getByRole('menu').waitFor();
        await tap(); await page.getByRole('menu').waitFor({ state: 'detached' }); await settled(page);
        assert.equal(await here(), was, 'the tap that closed the menu also pressed what was under it');
        await page.getByRole('button', { name: /^حساب کاربری/ }).locator('visible=true').first().tap(); const sheet = page.getByRole('dialog'); await sheet.waitFor(); await quiet(page);
        const pull = (dy) => page.locator('.mb-dialog__body').last().evaluate(async (el, [dy, safari]) => {
          const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + 40; const at = (yy) => ({ identifier: 1, target: el, clientX: x, clientY: yy });
          // Safari's engine lets no script make a touch: there it is a plain event that carries the same fingers
          const send = (type, touches) => el.dispatchEvent(safari ? Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches, changedTouches: touches, targetTouches: touches }) : new TouchEvent(type, { touches: touches.map((t) => new Touch(t)), bubbles: true, cancelable: true }));
          send('touchstart', [at(y)]); for (let i = 1; i <= 10; i++) { send('touchmove', [at(y + (dy * i) / 10)]); await new Promise((r) => requestAnimationFrame(r)); } send('touchend', []);
        }, [dy, SAFARI]);
        await pull(24); await wait(400); assert.equal(await sheet.count(), 1, 'a small slip of the finger closed it');
        await pull(400); await sheet.waitFor({ state: 'detached' }); assert.equal(await here(), was);
      });
    });

    await guard('daily · on a phone, pressing a mark of writing keeps the writing box open, and one undo takes the press back', async () => {
      await inSpace(390, async (page) => {
        await page.getByRole('button', { name: 'افزودن' }).locator('visible=true').first().tap(); const d = page.getByRole('dialog', { name: 'افزودن' }); await d.getByRole('radio', { name: 'مبنا', exact: true }).evaluate((e) => e.click());
        const box = d.locator('textarea').first(); await box.tap(); await page.keyboard.type('شیر');
        await box.evaluate((el) => { window.__left = 0; el.addEventListener('blur', () => { window.__left += 1; }); });
        for (const name of [/^پررنگ/, /^فهرست$/]) {
          const was = await box.inputValue(); await d.getByRole('button', { name }).first().tap();
          await page.waitForFunction((w) => document.activeElement?.tagName === 'TEXTAREA' && document.activeElement.value !== w, was);
          await page.keyboard.press('Control+KeyZ'); await page.waitForFunction((w) => document.activeElement?.value === w, was);
          assert.equal(await page.evaluate(() => window.__left), 0, `${name}: the box lost the writing for a moment, so the phone's keyboard goes down and up`);
        }
      });
    });

    await guard('daily · a number is recorded on the item it belongs to, and a decision whose day has come is judged from Home', async () => {
      const day = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
      const { metric } = await api('POST', '/metrics', { name: 'تعداد مشترک', unit: 'نفر', direction: 'up', objectId: price.id });
      const { object: choice } = await api('POST', '/objects', { type: 'Decision', status: 'Confirmed', provenance: 'User Input', nodeId, title: 'فروش ماهانه', content: 'فقط ماهانه می‌فروشیم.', record: { expectation: 'مشترک بیشتر', reviewOn: day } });
      await inSpace(1280, async (page) => {
        await nav(page, 'مبنا'); await radio(page, 'جدول'); await page.getByText(price.title, { exact: true }).locator('visible=true').first().click();
        await beginEdit(page);
        const panel = page.getByTestId('monitor-panel'); await panel.getByRole('textbox').first().fill('۱۱۸'); await panel.getByRole('button', { name: 'ثبت', exact: true }).click();
        await becomes('the number is not kept', (st) => st.measurements.some((m) => m.metricId === metric.id && m.value === 118 && m.status === 'Confirmed'));
        await panel.getByText(/۱۱۸/).first().waitFor(); await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' });
        await nav(page, 'خانه'); await whole(page);
        const due = asked(page, 'outcomes').filter({ hasText: choice.title }); await due.getByText(choice.title).first().waitFor(); assert.match(await due.innerText(), /مشترک بیشتر/, 'what she expected is not beside the question');
        await due.getByRole('button', { name: 'نیمه', exact: true }).click();
        await becomes('her verdict is not kept', (st) => st.changes.some((c) => c.objectId === choice.id && c.kind === 'outcome_noted' && c.after?.verdict === 'partial'));
        await due.getByText(choice.title).waitFor({ state: 'detached' }); // judged: it does not ask again
      });
    });

    await guard('daily · erasing for good says what goes and asks twice; after it neither the page nor the space has it', async () => {
      await api('PATCH', `/objects/${secret.id}`, { status: 'Archived' });
      await inSpace(1280, async (page) => {
        await page.getByRole('button', { name: /^حساب کاربری/ }).locator('visible=true').first().click(); await page.getByRole('menuitem', { name: 'بایگانی' }).click();
        const row = page.getByRole('dialog').getByTestId('archive-knowledge'); await row.getByText(secret.title).waitFor(); await row.getByRole('button', { name: /حذف دائمی/ }).first().click();
        const asks = page.getByRole('alertdialog'); await asks.getByTestId('purge-effects').waitFor(); assert.match(await asks.innerText(), new RegExp(secret.title));
        await asks.getByRole('button', { name: 'ادامه' }).click(); const last = asks.getByRole('button', { name: 'حذف دائمی' });
        assert.ok(await last.isDisabled() && (await state()).objects.some((o) => o.id === secret.id), 'gone before the last yes');
        await asks.getByRole('checkbox').last().evaluate((e) => e.click()); await last.click(); await asks.waitFor({ state: 'detached' });
        await becomes('still stored', (st) => !JSON.stringify(st).includes('۶۰۳۷-۹۹۷۱')); await page.getByRole('dialog').getByText(secret.title).waitFor({ state: 'detached' });
      });
    });

    await guard('daily · what was replaced can still be seen, and an item whose section is gone comes back to a section she can see', async () => {
      const was = await fact('ساعت کار', 'هشت تا چهار'); const next = await fact('ساعت کار', 'نه تا پنج', { status: 'Proposed' });
      await api('POST', `/objects/${next.id}/replace`, { replacesId: was.id, reason: 'زمستان' });
      const gone = (await api('POST', '/nodes', { label: 'کارگاه' })).node.id; const held = await fact('کارگاه در تهران', 'فقط در تهران', { nodeId: gone });
      await api('DELETE', `/nodes/${gone}?mode=archive&transferTo=${encodeURIComponent(nodeId)}`);
      await inSpace(1280, async (page) => {
        const main = page.getByRole('main'), old = main.getByText('هشت تا چهار').first();
        await nav(page, 'مبنا'); await radio(page, 'سند'); await main.getByText('نه تا پنج').first().waitFor(); assert.equal(await old.count(), 0, 'the past stands among what holds today');
        await radio(page, 'ساختار'); await old.waitFor(); await main.getByRole('button', { name: 'مقایسه', exact: true }).first().click(); const both = await page.getByRole('dialog').innerText();
        for (const t of ['هشت تا چهار', 'نه تا پنج']) assert.ok(both.includes(t), `the two are not side by side: ${t}`); await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' });
        await page.getByRole('button', { name: /^حساب کاربری/ }).locator('visible=true').first().click(); await page.getByRole('menuitem', { name: 'بایگانی' }).click();
        const row = page.getByTestId('archive-knowledge').locator('li', { hasText: held.title }); await row.getByText('برگرداندن به').first().waitFor(); await row.getByRole('button', { name: /^برگرداندن(?! به)/ }).last().click();
        await becomes('it did not come back to a living section', (st) => { const o = st.objects.find((x) => x.id === held.id); return o.status === 'Confirmed' && st.nodes.some((n) => n.id === o.nodeId); });
      });
    });

    await guard('daily · §۱۷۳ an empty board says so with its full stop at the left end, and offers the notes that are not on it; what was brought can be taken off', async () => {
      const were = (await state()).canvas.free; for (const i of were) await api('DELETE', `/canvas/free/${i.itemRef.startsWith('obj:') ? 'objects' : 'items'}/${i.itemRef.slice(i.itemRef.indexOf(':') + 1)}`);
      const notes = []; for (const t of ['نشانی فروشنده‌ها', 'فهرست خرید هفته']) notes.push((await api('POST', '/notes', { nodeId, content: t, as: 'note' })).note);
      const placed = async () => (await state()).canvas.free.map((i) => i.itemRef);
      for (const width of [1280, 390]) await inSpace(width, async (page) => {
        await nav(page, 'فکر'); await radio(page, 'بوم'); const stage = page.getByTestId('canvas-stage');
        // thoughts of the other guards may wait in the tray; then the board is not empty and the menu is the way
        const over = page.getByTestId('canvas-over'); assert.equal(await over.evaluate((e) => getComputedStyle(e).direction), 'rtl', `${width}: what is said over the board reads left to right`);
        const empty = stage.getByText('چیزی روی بوم نیست.');
        if (await empty.count()) await stage.getByRole('button', { name: 'آوردن یادداشت…' }).click();
        else { await page.getByRole('button', { name: /کارهای بیشتر|بیشتر/ }).last().click(); await page.getByRole('menuitem', { name: 'آوردن یادداشت…' }).click(); }
        const d = page.getByRole('dialog'); for (const n of notes) await d.getByRole('checkbox', { name: n.content }).check(); await d.getByRole('button', { name: 'گذاشتن روی بوم' }).click(); await d.waitFor({ state: 'detached' });
        const cards = notes.map((n) => stage.locator(`[data-item-id="note:${n.id}"]`)); const at = []; for (const c of cards) { await c.waitFor(); at.push(await c.boundingBox()); }
        assert.ok(at[0].x + at[0].width <= at[1].x + 1 || at[1].x + at[1].width <= at[0].x + 1 || at[0].y + at[0].height <= at[1].y + 1 || at[1].y + at[1].height <= at[0].y + 1, `${width}: one card covers the other`);
        const box = await stage.boundingBox(); for (const b of at) assert.ok(b.x < box.x + box.width && b.x + b.width > box.x && b.y < box.y + box.height, `${width}: a card brought is out of sight`);
        for (const n of notes) await cards[notes.indexOf(n)].focus().then(() => page.keyboard.press('Shift+F10')).then(() => page.getByRole('menuitem', { name: 'برداشتن از بوم' }).click()).then(() => cards[notes.indexOf(n)].waitFor({ state: 'detached' }));
        assert.deepEqual(await placed(), []); assert.equal((await state()).notes.filter((n) => notes.some((x) => x.id === n.id)).length, 2, 'taking a card off the board deleted the note');
      });
      for (const i of were) await api('PUT', `/canvas/free/${i.itemRef.startsWith('obj:') ? 'objects' : 'items'}/${i.itemRef.slice(i.itemRef.indexOf(':') + 1)}`, { x: i.x, y: i.y });
      for (const n of notes) await api('DELETE', `/notes/${n.id}`);
    });

    await guard('daily · §۱۷۲ a question goes to «مبنا» by its answer, from the list and from the board; the closed question says it, an older one claims none', async () => {
      const ask = async (words) => (await api('POST', '/notes', { nodeId, content: `[سؤال] ${words}` })).thoughts.find((t) => t.text === words);
      const first = await ask('دانه را آسیاب‌شده هم بفرستیم؟'), second = await ask('بسته‌بندی را چه کسی می‌زند؟');
      const items = async (t) => (await state()).objects.filter((o) => o.source?.thoughtId === t.id);
      const answerIt = async (page, q, words) => {
        const form = page.getByRole('dialog'); await form.getByTestId('asked').getByText(q.text).waitFor();
        assert.equal(await page.locator('#context-content').inputValue(), '', 'the question stands as its own answer');
        await page.locator('#context-content').fill(words); const save = page.locator('.mb-dialog__foot .mb-btn--primary').last(); await save.click();
        await page.locator('#context-kind-error').waitFor(); assert.equal((await items(q)).length, 0, 'a kind was chosen for her');
        await form.getByRole('radiogroup', { name: 'نوع' }).getByText('واقعیت', { exact: true }).click(); await save.click(); await form.waitFor({ state: 'detached' });
        await becomes('the answer is not what was stored', (st) => st.objects.some((o) => o.source?.thoughtId === q.id && o.content === words && o.status === 'Confirmed'));
      };
      await inSpace(390, async (page) => {
        await nav(page, 'فکر'); const row = page.locator('main [data-knowledge]').filter({ hasText: first.text }).first();
        await row.getByRole('button', { name: 'به مبنا', exact: true }).click(); await answerIt(page, first, 'فقط دانهٔ کامل می‌فرستیم');
        // taken back: the question is open, the item is gone, and her words are in the form, not lost; closing it asks first
        await page.locator('.mb-toast').getByRole('button', { name: 'واگرد' }).click(); await page.getByTestId('asked').waitFor();
        assert.deepEqual([(await items(first)).length, await page.locator('#context-content').inputValue()], [0, 'فقط دانهٔ کامل می‌فرستیم']);
        await page.keyboard.press('Escape'); await page.getByRole('alertdialog').waitFor(); await page.keyboard.press('Escape'); await page.getByRole('alertdialog').waitFor({ state: 'detached' });
        await page.locator('.mb-dialog__foot .mb-btn--primary').last().click(); await page.getByRole('dialog').waitFor({ state: 'detached' });
        await row.waitFor({ state: 'detached' }); await page.getByRole('button', { name: /^فکرهای بسته/ }).first().click();
        assert.match(await page.locator('main li').filter({ hasText: first.text }).getByTestId('answer').innerText(), /فقط دانهٔ کامل می‌فرستیم/);
      });
      // beside everything the guards before this one left on the board: at a fixed place it stood under a card of theirs, or out of sight
      await api('PUT', `/canvas/free/items/${second.sourceNoteId}`, { x: Math.max(0, ...(await state()).canvas.free.map((i) => i.x ?? 0)) + 300, y: 40 });
      await inSpace(1280, async (page) => {
        await nav(page, 'فکر'); await radio(page, 'بوم'); await page.getByRole('button', { name: /متناسب/ }).first().click(); await settled(page);
        await page.getByTestId('canvas-stage').locator(`[data-item-id*="${second.sourceNoteId}"]`).first().click({ button: 'right' }); await page.getByRole('menuitem', { name: 'به مبنا…' }).click();
        await answerIt(page, second, 'علی بسته‌بندی را می‌زند');
        // the closed question is no longer a card (it was called «یادداشت»): its answer stands where it stood (§۱۷۳)
        const answer = (await items(second))[0]; await page.getByTestId('canvas-stage').locator(`[data-item-id="o:${answer.id}"]`).waitFor();
        assert.equal(await page.getByTestId('canvas-stage').locator(`[data-item-id*="${second.sourceNoteId}"]`).count(), 0, 'the closed question stayed on the board');
      });
    });

    await guard('daily · §۵۸ an assumption she never worked on can be said wrong, and it is closed with that word', async () => {
      const words = 'مشتری‌ها عصر بیشتر می‌آیند'; const t = (await api('POST', '/notes', { nodeId, content: `[فرض] ${words}` })).thoughts.find((x) => x.text === words);
      await inSpace(390, async (page) => {
        await nav(page, 'فکر'); const row = page.locator('main [data-knowledge]').filter({ hasText: words }).first(); await row.getByRole('button', { name: 'بازبینی' }).click(); await page.getByRole('menuitem', { name: 'غلط بود…' }).click();
        const d = page.getByRole('dialog'); await d.getByLabel('چرا؟ (اختیاری)').fill('شمردیم؛ صبح بیشتر بود'); await d.getByRole('button', { name: 'ثبت: غلط بود' }).click(); await d.waitFor({ state: 'detached' });
        await row.waitFor({ state: 'detached' }); await page.getByRole('button', { name: /^فکرهای بسته/ }).first().click();
        assert.match(await page.locator('main li').filter({ hasText: words }).first().innerText(), /غلط بود/);
      });
      assert.equal((await state()).objects.filter((o) => o.source?.thoughtId === t.id).length, 0, 'a wrong assumption reached «مبنا»');
    });

    await guard('daily · two notes on the canvas become a section of their own', async () => {
      const ids = []; for (const [i, t] of ['سفر بهار', 'بودجهٔ سفر'].entries()) { const { note } = await api('POST', '/canvas/free/notes', { content: t }); ids.push(note.id); await api('PUT', `/canvas/free/items/${note.id}`, { x: 80 + i * 500, y: 700 }); }
      await inSpace(1280, async (page) => {
        await nav(page, 'فکر'); await radio(page, 'بوم'); await page.getByRole('button', { name: /متناسب/ }).first().click(); await settled(page);
        const card = (id) => page.getByTestId('canvas-stage').locator(`[data-item-id*="${id}"]`).first();
        await card(ids[0]).click(); await card(ids[1]).click({ modifiers: ['Shift'] });
        await page.getByRole('button', { name: 'ساخت بخش' }).first().click(); const d = page.getByRole('dialog'); await d.getByLabel('نام بخش').fill('سفر'); await d.getByRole('button', { name: 'ساخت بخش', exact: true }).click();
        await becomes('the section does not hold both', (st) => { const n = st.nodes.find((x) => x.label === 'سفر'); return !!n && ids.every((id) => st.notes.find((x) => x.id === id)?.nodeId === n.id); });
      });
    });

    await guard('daily · in an output, a heading is never smaller than its text, a lower heading never larger than the one above it', async () => {
      const at = new Date().toISOString(), title = 'برنامهٔ فروش';
      await api('PUT', '/deliverables/del_daily', { id: 'del_daily', workspaceId: wid, title, content: '# جمع‌بندی\nمتن اول.\n\n## کانال‌ها\nتلگرام.\n\n### بودجه\nماهی ده میلیون.', usedContext: [], createdAt: at });
      for (const width of [1280, 390]) await inSpace(width, async (page) => {
        await nav(page, 'خروجی‌ها'); const card = page.getByRole('article', { name: title }); await card.waitFor(); const text = card.getByText('ماهی ده میلیون.'); if (!(await text.count())) await card.getByRole('button', { name: title, exact: true }).click(); await text.waitFor();
        const [name, one, two, three, body] = await card.evaluate((c, words) => words.map((w) => { const of = [...c.querySelectorAll('*')].filter((e) => e.textContent.includes(w)).pop(); const s = getComputedStyle(of); return [parseFloat(s.fontSize), Number(s.fontWeight)]; }), [title, 'جمع‌بندی', 'کانال‌ها', 'بودجه', 'ماهی ده میلیون.']);
        const sizes = [name, one, two, three, body].map((x) => x[0]); assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a), `${width}: ${sizes}`);
        for (const h of [one, two, three]) assert.ok(h[0] > body[0] || h[1] > body[1], `${width}: a heading looks like its text`);
      });
    });
    await guard('record · opening a note or a basis item is reading; «ویرایش» is the way into the form, and a save that fails keeps her words', async () => {
      const note = (await api('POST', '/notes', { nodeId, content: 'صورت‌جلسهٔ رکورد نگهبان', as: 'note' })).note;
      const item = await fact('موجودی انبار', 'دوازده جعبه');
      await inSpace(390, async (page) => {
        await nav(page, 'یادداشت');
        const row = page.getByTestId('notes-list').locator('li').filter({ hasText: 'صورت‌جلسهٔ رکورد نگهبان' });
        const w = await openNote(page, row);
        assert.equal(await w.getByRole('textbox', { name: 'ویرایش یادداشت' }).count(), 0, 'opening a note started editing');
        assert.equal(await w.getByRole('button', { name: 'ذخیره', exact: true }).count(), 0, 'reading showed a save');
        await w.getByRole('button', { name: 'ویرایش یادداشت' }).click();
        await w.getByRole('textbox', { name: 'ویرایش یادداشت' }).waitFor();
        await w.getByRole('textbox', { name: 'ویرایش یادداشت' }).fill('صورت‌جلسهٔ عوض‌شده');
        await page.route('**/notes/**', (r) => r.request().method() === 'PATCH' ? r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { message: 'ذخیره نشد' } }) }) : r.continue());
        await w.getByRole('button', { name: 'ذخیره', exact: true }).click();
        await page.getByText(/ذخیره نشد|دوباره/).first().waitFor({ timeout: 5000 });
        assert.equal(await w.getByRole('textbox', { name: 'ویرایش یادداشت' }).inputValue(), 'صورت‌جلسهٔ عوض‌شده');
        await page.unrouteAll();
        await page.keyboard.press('Escape');
        const ask = page.getByRole('button', { name: 'دور ریختن' }); if (await ask.count()) await ask.click();
        await w.waitFor({ state: 'detached' });
        await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').locator('input').first().fill(item.title);
        await page.getByRole('option', { name: item.title }).first().click();
        const read = page.getByTestId('record-read'); await read.waitFor();
        assert.ok((await read.innerText()).includes('دوازده جعبه'));
        assert.equal(await page.locator('#context-content').isVisible(), false, 'opening a basis item started the form');
        assert.equal(await page.getByRole('dialog').getByRole('button', { name: /^ذخیره/ }).count(), 0, 'reading showed a save');
        assert.notEqual(await page.evaluate(() => document.activeElement?.tagName), 'TEXTAREA', 'opening a record raised the keyboard');
        await page.getByRole('dialog').getByRole('button', { name: 'ویرایش', exact: true }).click();
        await page.locator('#context-content').waitFor();
        await page.locator('#context-content').fill('سیزده جعبه');
        await page.route('**/together', (r) => r.request().method() === 'POST' ? r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { message: 'ذخیره نشد' } }) }) : r.continue());
        await page.locator('button[form=context-detail-form]').click();
        await page.getByText('ذخیره نشد؛ متن تو همین‌جا مانده است').waitFor({ timeout: 5000 });
        assert.equal(await page.locator('#context-content').inputValue(), 'سیزده جعبه');
        await page.unrouteAll();
      });
      assert.equal((await state()).notes.find((n) => n.id === note.id)?.content, 'صورت‌جلسهٔ رکورد نگهبان');
    });

    await guard('record · a proposal, a confirmed item, a waiting draft and a past item are told apart on opening', async () => {
      const proposal = (await api('POST', '/objects', { type: 'Fact', status: 'Proposed', provenance: 'User Input', nodeId, title: 'پیشنهاد رکورد', content: 'کانال تلگرام است' })).object;
      const incomplete = (await api('POST', '/objects', { type: 'Fact', status: 'Proposed', provenance: 'User Input', nodeId: '', title: 'پیشنهاد ناقص رکورد', content: 'هنوز جایش معلوم نیست' })).object;
      const live = await fact('مبنای زنده', 'متن معتبر');
      await api('PATCH', `/objects/${live.id}`, { content: 'متن پیش‌نویس', asDraft: true, expectedUpdatedAt: live.updatedAt });
      const past = await fact('مبنای گذشته', 'دیگر برقرار نیست');
      await api('PATCH', `/objects/${past.id}`, { status: 'Archived', expectedUpdatedAt: past.updatedAt });
      await inSpace(1280, async (page) => {
        const openTitle = async (title) => { await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').locator('input').first().fill(title); await page.getByRole('option').filter({ hasText: title }).first().click(); await page.getByRole('dialog').waitFor(); };
        await openTitle(proposal.title);
        await page.getByRole('dialog').getByText('پیشنهاد').first().waitFor();
        await page.getByRole('dialog').getByRole('button', { name: 'تأیید', exact: true }).waitFor();
        await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' });
        await openTitle(live.title);
        const liveRead = page.locator('.mb-dialog-layer:not([data-state=closed])');
        await liveRead.getByText('یک پیش‌نویس در انتظار تأیید داری').waitFor();
        await liveRead.getByText('متن معتبر', { exact: true }).first().waitFor();
        await liveRead.getByText('متن پیش‌نویس', { exact: true }).first().waitFor();
        await page.getByRole('dialog').getByRole('button', { name: 'ویرایش', exact: true }).waitFor();
        await beginEdit(page);
        await page.getByTestId('draft-choice').getByText('پیش‌نویس بماند').waitFor();
        await page.getByTestId('draft-choice').getByText('همین حالا جایگزین شود').waitFor();
        await page.locator('#context-content').fill('متن پیش‌نویس تازه');
        await page.locator('button[form=context-detail-form]').click();
        await page.getByRole('dialog').waitFor({ state: 'detached' });
        await becomes('keeping the draft changed the text in force', (st) => {
          const o = st.objects.find((x) => x.id === live.id);
          return o?.content === 'متن معتبر' && o?.draft?.content === 'متن پیش‌نویس تازه';
        });
        await page.getByRole('button', { name: /^حساب کاربری/ }).locator('visible=true').first().click(); await page.getByRole('menuitem', { name: 'بایگانی' }).click();
        const archived = page.getByTestId('archive-knowledge'); await archived.getByText(past.title).waitFor();
        await archived.getByRole('button', { name: `خواندن متن «${past.title}»` }).click();
        await archived.getByText('دیگر برقرار نیست').waitFor();
        await archived.getByText('گذشته (بایگانی)').waitFor();
        await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' });
        await openTitle(incomplete.title);
        await page.getByRole('dialog').getByRole('button', { name: 'تأیید', exact: true }).click();
        const held = page.getByRole('dialog', { name: 'تأیید پیشنهاد' }); await held.waitFor();
        assert.equal(await held.getByRole('button', { name: 'تأیید', exact: true }).isDisabled(), true, 'an incomplete proposal could be confirmed');
        await held.getByRole('button', { name: 'انصراف' }).click();
        await held.waitFor({ state: 'detached' });
        assert.equal((await state()).objects.find((o) => o.id === incomplete.id)?.status, 'Proposed');
        await page.getByRole('dialog').getByRole('button', { name: 'تأیید', exact: true }).click();
        await held.waitFor();
        await held.getByRole('button', { name: 'بخش نگهداری، انتخاب بخش' }).click();
        await page.getByRole('treeitem', { name: 'فروش', exact: true }).click();
        assert.equal(await held.getByRole('button', { name: 'تأیید', exact: true }).isDisabled(), true, 'a proposal without a scope could be confirmed');
        await held.getByRole('button', { name: 'کجا اعمال شود؟، انتخاب بخش' }).click();
        await page.getByRole('treeitem', { name: 'فروش', exact: true }).click();
        await held.getByRole('button', { name: 'تأیید', exact: true }).click();
        await becomes('the incomplete proposal did not become the same confirmed record', (st) => st.objects.some((o) => o.id === incomplete.id && o.status === 'Confirmed' && o.nodeId === nodeId && o.content === incomplete.content));
        await openTitle(proposal.title);
        await page.getByRole('dialog').getByRole('button', { name: 'تأیید', exact: true }).click();
        const ask = page.getByRole('dialog', { name: 'تأیید پیشنهاد' }); await ask.waitFor();
        assert.equal(await ask.getByRole('button', { name: 'تأیید', exact: true }).isDisabled(), false, 'a complete proposal asked again');
        await ask.getByRole('button', { name: 'تأیید', exact: true }).click();
        await becomes('the proposal did not become the same confirmed record', (st) => st.objects.some((o) => o.id === proposal.id && o.status === 'Confirmed' && o.content === proposal.content));
      });
    });

    await guard('record · a version conflict keeps her words and leaves the newer stored text untouched', async () => {
      const item = await fact('تعارض نسخهٔ رکورد', 'متن اول');
      await inSpace(1280, async (page) => {
        await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').locator('input').first().fill(item.title);
        await page.getByRole('option', { name: item.title }).first().click();
        await beginEdit(page);
        await page.locator('#context-content').fill('متن همین برگه');
        const now = (await state()).objects.find((o) => o.id === item.id);
        await api('PATCH', `/objects/${item.id}`, { content: 'متن تازه‌تر جای دیگر', expectedUpdatedAt: now.updatedAt });
        await page.locator('button[form=context-detail-form]').click();
        await page.getByText(/جای دیگری عوض شده|نسخه/).first().waitFor({ timeout: 5000 });
        assert.equal(await page.locator('#context-content').inputValue(), 'متن همین برگه');
        assert.equal((await state()).objects.find((o) => o.id === item.id)?.content, 'متن تازه‌تر جای دیگر');
      });
    });

    await guard('record · moving storage keeps the effect, and taking the last section leaves the output unsectioned', async () => {
      const ops = (await api('POST', '/nodes', { label: 'عملیات' })).node;
      const sales = (await api('POST', '/nodes', { label: 'فروش رکورد' })).node;
      const kept = (await api('POST', '/objects', { type: 'Fact', status: 'Confirmed', provenance: 'User Input', nodeId: ops.id, title: 'شیفت شب', content: 'از ده تا شش', reach: 'position', effectNodeIds: [ops.id] })).object;
      const out = { id: 'del_record_place', workspaceId: wid, title: 'برنامهٔ رکورد', content: 'متن برنامه', executionMode: 'auto', usedContext: [], createdAt: new Date().toISOString(), nodeIds: [nodeId] };
      await api('PUT', `/deliverables/${out.id}`, out);
      await inSpace(1280, async (page) => {
        await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').locator('input').first().fill(kept.title);
        await page.getByRole('option', { name: kept.title }).first().click();
        await page.getByRole('dialog').getByRole('button', { name: /بیشتر|کارهای دیگر/ }).last().click();
        await page.getByRole('menuitem', { name: 'تغییر بخش…' }).click();
        await page.getByRole('dialog', { name: 'تغییر بخش' }).getByRole('button', { name: /^بخش،/ }).click();
        await page.getByRole('treeitem', { name: new RegExp(`^${sales.label}`) }).or(page.getByRole('option', { name: new RegExp(`^${sales.label}`) })).first().click();
        await page.getByRole('dialog', { name: 'تغییر بخش' }).getByRole('button', { name: 'تغییر بخش', exact: true }).click();
        await page.locator('.mb-toast').getByText(/محل نگهداری به «فروش رکورد» منتقل شد؛ دامنهٔ اثر همچنان عملیات/).waitFor({ timeout: 5000 });
        const after = (await state()).objects.find((o) => o.id === kept.id);
        assert.equal(after.nodeId, sales.id); assert.deepEqual(after.effectNodeIds, [ops.id]);
        await nav(page, 'خروجی‌ها');
        const card = page.getByRole('article', { name: out.title }); await card.waitFor();
        await card.getByRole('button', { name: `بیشتر دربارهٔ ${out.title}` }).click();
        await page.getByRole('menuitem', { name: 'بخش و برچسب' }).click();
        await page.getByRole('button', { name: `برداشتن از فروش` }).click();
        await page.getByRole('dialog', { name: 'بخش و برچسب' }).getByRole('button', { name: 'ذخیره', exact: true }).click();
        await becomes('the last section left the output deleted or whole-space', (st) => {
          const d = st.deliverables.find((x) => x.id === out.id);
          return !!d && !d.archivedAt && Array.isArray(d.nodeIds) && d.nodeIds.length === 0;
        });
      });
    });

    await guard('record · §۱۹۰ · an item kept in one branch that applies in another is found in the section it applies in, named by where it is kept', async () => {
      const at = (await api('POST', '/nodes', { label: 'انبار' })).node, to = (await api('POST', '/nodes', { label: 'پشتیبانی' })).node;
      const kept = (await api('POST', '/objects', { type: 'Fact', status: 'Confirmed', provenance: 'User Input', nodeId: at.id, title: 'ساعت تحویل کالا', content: 'تا پنج عصر', reach: 'position', effectNodeIds: [to.id] })).object;
      for (const width of [1280, 390]) await inSpace(width, async (page) => {
        await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').locator('input').first().fill(to.label); await page.getByRole('group', { name: 'بخش‌ها' }).getByRole('option').first().click(); await page.getByTestId('section-page').waitFor();
        const from = page.getByTestId('summary-elsewhere'); const row = from.locator('li').filter({ hasText: kept.title }); await row.getByText('ثبت‌شده در «انبار»').waitFor({ timeout: 5000 });
        assert.equal(await page.getByTestId('summary-here').count(), 0, 'it stands among what is registered here');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the page scrolls sideways');
        await from.getByRole('button', { name: /^همهٔ/ }).click(); const why = page.getByRole('dialog'); await why.getByText('از «انبار».').waitFor(); assert.equal(await why.getByText('ثبت‌شده در همین بخش.').count(), 0, '«همه» calls it registered here');
        await page.keyboard.press('Escape'); await why.waitFor({ state: 'detached' }); await row.getByRole('button').click(); await page.getByRole('dialog').getByText('محل نگهداری: «انبار»').waitFor();
      });
      const now = (await state()).objects.filter((o) => o.title === kept.title); assert.deepEqual(now.map((o) => [o.id, o.nodeId, o.effectNodeIds]), [[kept.id, at.id, [to.id]]], 'looking at it changed it, or made a second one');
    });

    await guard('record · converting a plain note keeps the same id, and a thought with a session is refused', async () => {
      const note = (await api('POST', '/notes', { nodeId, content: 'کل این یادداشت یک فکر است', as: 'note' })).note;
      await inSpace(1280, async (page) => {
        await nav(page, 'خانه');
        await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').locator('input').first().fill('کل این یادداشت یک فکر است');
        await page.getByRole('option').filter({ hasText: 'کل این یادداشت یک فکر است' }).first().click();
        const opened = await oneNoteReader(page);
        await opened.getByText('کل این یادداشت یک فکر است').waitFor();
        await page.keyboard.press('Escape'); await opened.waitFor({ state: 'detached' });
        await page.waitForFunction(() => document.querySelectorAll('[data-testid=note-reader]').length === 0);
        await page.keyboard.press('Control+KeyK');
        await page.getByRole('group', { name: 'آخرین‌ها' }).getByRole('option').filter({ hasText: 'کل این یادداشت یک فکر است' }).first().waitFor();
        await page.keyboard.press('Escape'); await page.getByRole('dialog', { name: 'جستجو و فرمان‌ها' }).waitFor({ state: 'detached' });
        await nav(page, 'یادداشت');
        const row = page.getByTestId('notes-list').locator('li').filter({ hasText: 'کل این یادداشت یک فکر است' });
        const w = await openNote(page, row);
        await w.getByRole('button', { name: 'کارهای یادداشت' }).click();
        await page.getByRole('menuitem', { name: 'تبدیل به فکر' }).click();
        await w.waitFor({ state: 'detached' });
        await becomes('the note did not become a thought with the same id', (st) => st.thoughts.some((t) => t.id === note.id && t.status === 'open') && !st.notes.some((n) => n.id === note.id && n.asThought === false));
        await page.keyboard.press('Control+KeyK');
        const recent = page.getByRole('group', { name: 'آخرین‌ها' }); await recent.waitFor();
        await recent.getByRole('option').filter({ hasText: 'کل این یادداشت یک فکر است' }).first().click();
        await page.getByTestId('thought-reader').waitFor();
        await page.getByTestId('thought-reader').getByText('کل این یادداشت یک فکر است').waitFor();
        assert.equal(await currentNoteReader(page).count(), 0, 'the kept reference opened the old note form');
        await page.getByRole('dialog').getByRole('button', { name: 'کارهای بیشتر برای فکر' }).click();
        await page.getByRole('menuitem', { name: 'تبدیل به یادداشت' }).click();
        await becomes('the thought did not come back as the same note', (st) => st.notes.some((n) => n.id === note.id && n.content === 'کل این یادداشت یک فکر است') && !st.thoughts.some((t) => t.id === note.id && t.status === 'open'));
        await page.waitForFunction(() => document.querySelectorAll('.mb-dialog-layer:not([data-state=closed]) [data-testid=thought-reader]').length === 0);
        assert.equal(await currentNoteReader(page).count(), 0, 'conversion opened the note again with no press');
        await page.waitForFunction(() => document.querySelectorAll('.mb-dialog-layer[data-state=closed] [data-testid=note-reader]').length === 0);
        await page.keyboard.press('Control+KeyK');
        const again = page.getByRole('group', { name: 'آخرین‌ها' }); await again.waitFor();
        await again.getByRole('option').filter({ hasText: 'کل این یادداشت یک فکر است' }).first().click();
        const back = await oneNoteReader(page);
        await back.getByText('کل این یادداشت یک فکر است').waitFor();
        assert.equal(await page.locator('.mb-dialog-layer:not([data-state=closed])').getByTestId('thought-reader').count(), 0, 'the old thought form stayed active');
        assert.equal((await state()).notes.some((n) => n.id === note.id && n.content === 'کل این یادداشت یک فکر است'), true);
      });
      const held = (await api('POST', '/notes', { nodeId, content: '[فکر] نشست دارد برای تبدیل' })).note;
      const heldThought = (await state()).thoughts.find((t) => t.text === 'نشست دارد برای تبدیل' || t.id === held.id);
      await api('PUT', `/thoughts/${heldThought.id}/session`, { session: { sources: [], draft: 'پیش‌نویس نشست' } });
      await inSpace(1280, async (page) => {
        await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').locator('input').first().fill('نشست دارد برای تبدیل');
        await page.getByRole('option').filter({ hasText: 'نشست دارد برای تبدیل' }).first().click();
        await page.getByTestId('thought-reader').waitFor();
        assert.ok((await page.getByRole('dialog').count()) <= 2, 'more than two layers opened');
        await page.getByRole('dialog').getByRole('button', { name: 'ویرایش', exact: true }).click();
        await page.getByRole('dialog', { name: 'ویرایش فکر' }).waitFor();
        assert.ok((await page.getByRole('dialog').count()) <= 2, 'edit opened a third layer');
        await page.keyboard.press('Escape'); await page.getByRole('dialog', { name: 'ویرایش فکر' }).waitFor({ state: 'detached' });
        await page.getByRole('dialog').getByRole('button', { name: 'کارهای بیشتر برای فکر' }).click();
        await page.getByRole('menuitem', { name: 'تبدیل به یادداشت' }).click();
        await page.locator('.mb-toast').getByText('این فکر گزینه، برچسب، وابستگی، بازبینی یا نشست دارد که در یادداشت جا ندارد.').waitFor({ timeout: 4000 });
      });
      const still = (await state()).thoughts.find((t) => t.id === heldThought.id);
      assert.equal(still?.status, 'open'); assert.equal(still?.text, 'نشست دارد برای تبدیل'); assert.equal(still?.session?.draft, 'پیش‌نویس نشست');
    });

    await guard('record · an output says why it needs review, «هنوز درست است» keeps its text, and a removed support shows no content', async () => {
      const basis = await fact('پایهٔ خروجی رکورد', 'متن پایهٔ خروجی');
      const gone = await fact('تکیه‌گاه رفتنی', 'راز تکیه‌گاه حذف‌شدنی');
      const out = { id: 'del_record_review', workspaceId: wid, title: 'خروجی بازبینی رکورد', content: 'متن خروجی بازبینی', executionMode: 'auto', usedContext: [{ id: basis.id, version: basis.version }], createdAt: new Date().toISOString(), nodeIds: [nodeId] };
      const lost = { id: 'del_record_lost', workspaceId: wid, title: 'خروجی تکیه‌گاه رفته', content: 'متن خروجی بی‌تکیه‌گاه', executionMode: 'auto', usedContext: [{ id: gone.id, version: gone.version }], createdAt: new Date().toISOString(), nodeIds: [nodeId] };
      await api('PUT', `/deliverables/${out.id}`, out); await api('PUT', `/deliverables/${lost.id}`, lost);
      const newer = (await state()).objects.find((o) => o.id === basis.id);
      await api('PATCH', `/objects/${basis.id}`, { content: 'متن تازهٔ پایه', expectedUpdatedAt: newer.updatedAt });
      await api('PATCH', `/objects/${gone.id}`, { status: 'Archived', expectedUpdatedAt: gone.updatedAt });
      const impact = await api('GET', `/objects/${gone.id}/purge-impact`);
      await api('DELETE', `/objects/${gone.id}/permanent`, { confirm: true, seen: impact.impact.seen, copies: { notes: [], thoughts: [], sessions: [], deliverables: [], items: [] } });
      await inSpace(1280, async (page) => {
        await nav(page, 'خروجی‌ها');
        const card = page.getByRole('article', { name: out.title }); await card.waitFor();
        await card.getByText('«پایهٔ خروجی رکورد» از نسخهٔ ۱ به ۲ تغییر کرد.').waitFor();
        const before = (await state()).deliverables.find((d) => d.id === out.id);
        await card.getByRole('button', { name: 'هنوز درست است' }).click();
        await becomes('«هنوز درست است» changed the output text or its historic reference', (st) => {
          const d = st.deliverables.find((x) => x.id === out.id);
          return d?.content === before.content && JSON.stringify(d.usedContext) === JSON.stringify(before.usedContext) && !(st.stale ?? []).some((s) => s.id === out.id);
        });
        const goneCard = page.getByRole('article', { name: lost.title }); await goneCard.waitFor();
        if (!(await goneCard.getByText('متن خروجی بی‌تکیه‌گاه').count())) await goneCard.getByRole('button', { name: lost.title, exact: true }).click();
        await goneCard.getByText('تکیه‌گاه حذف شده است').waitFor();
        assert.equal(await goneCard.getByText('راز تکیه‌گاه حذف‌شدنی').count(), 0, 'the removed support’s words were shown');
        assert.equal(await goneCard.getByText(gone.title).count(), 0, 'the removed support’s title was shown');
      });
    });

    await guard('daily · closed thought from search and recents is read as itself over the same filtered list', async () => {
      const text = 'آیا سفارش پل سفید به مقصد رسید؟';
      const thought = (await api('POST', '/notes', { nodeId, content: `[سؤال] ${text}` })).thoughts.find((t) => t.text === text);
      await api('POST', `/thoughts/${thought.id}/set-aside`, {});
      const openIdea = (await api('POST', '/notes', { nodeId, content: '[ایده] زمان‌بندی نگهبان جست‌وجو' })).thoughts.find((t) => t.text === 'زمان‌بندی نگهبان جست‌وجو');
      const before = await state();
      const closed = before.thoughts.find((t) => t.id === thought.id);
      assert.equal(closed.status, 'resolved');
      assert.ok(!before.notes.some((n) => n.id === closed.id && !n.asThought), 'an active note has the thought’s id');
      const history = () => api('GET', `/thoughts/${closed.id}/history`);
      const earlier = await history();

      await inSpace(1280, async (page) => {
        await nav(page, 'فکر'); await radio(page, 'فهرست');
        await page.getByTestId('thinking-filter-button').click();
        const kinds = page.getByRole('group', { name: 'کدام نوع فکر؟' });
        await kinds.getByRole('checkbox', { name: /^ایده/ }).check();
        await page.keyboard.press('Escape'); await kinds.waitFor({ state: 'hidden' });
        const filter = page.getByTestId('thinking-active-filters').getByText('ایده', { exact: true });
        await filter.waitFor();
        const origin = page.url();

        const search = page.getByRole('dialog', { name: 'جستجو و فرمان‌ها' });
        const reader = page.getByTestId('thought-reader');
        const dialog = page.getByRole('dialog', { name: 'فکر', exact: true });
        const readAndClose = async (list) => {
          const result = list.getByRole('option').filter({ hasText: text });
          await result.waitFor();
          assert.match(await result.innerText(), /بسته/);
          await result.click();
          await reader.getByText(text, { exact: true }).waitFor();
          assert.equal(await reader.getAttribute('data-thought-id'), closed.id);
          await dialog.getByText('بسته', { exact: true }).waitFor();
          assert.equal(await page.getByRole('dialog', { name: 'ویرایش فکر' }).count(), 0);
          assert.equal(await dialog.getByRole('button', { name: /ویرایش|کار در نشست|تعیین بخش/ }).count(), 0);
          assert.equal(page.url(), origin, 'reading changed the destination');

          await dialog.getByRole('button', { name: 'کارهای بیشتر برای فکر' }).click();
          await page.getByRole('menuitem', { name: 'تاریخچه' }).waitFor();
          assert.equal(await page.getByRole('menuitem', { name: /ویرایش|کار در نشست|به مبنا|کنار گذاشتن|تبدیل به یادداشت/ }).count(), 0);
          await page.keyboard.press('Escape');
          await page.getByRole('menuitem', { name: 'تاریخچه' }).waitFor({ state: 'hidden' });
          await page.keyboard.press('Escape'); await reader.waitFor({ state: 'detached' });
          await search.waitFor({ state: 'detached' });
          assert.equal(page.url(), origin, 'closing changed the destination');
          assert.match(await page.locator('main h1').innerText(), /^فکر:/);
          await filter.waitFor();
          await page.locator(`#thought-${openIdea.id}`).waitFor();
        };

        await page.keyboard.press('Control+KeyK');
        await search.getByRole('combobox', { name: 'جستجو' }).fill(text);
        await readAndClose(search);
        await page.keyboard.press('Control+KeyK');
        await readAndClose(search.getByRole('group', { name: 'آخرین‌ها' }));
      });
      assert.deepEqual((await state()).thoughts.find((t) => t.id === closed.id), closed, 'reading changed the stored thought');
      assert.deepEqual(await history(), earlier, 'reading changed the thought’s history');
    });

    await guard('record · recording an output from a thought leaves the thought open, and closing returns to the same list', async () => {
      const thought = (await api('POST', '/notes', { nodeId, content: '[ایده] فکر ثبت نتیجهٔ رکورد' })).thoughts.find((t) => t.text === 'فکر ثبت نتیجهٔ رکورد');
      await inSpace(1280, async (page) => {
        await nav(page, 'خانه');
        await page.getByText('فکر ثبت نتیجهٔ رکورد').first().click();
        await page.getByTestId('thought-reader').waitFor();
        await page.keyboard.press('Escape'); await page.getByTestId('thought-reader').waitFor({ state: 'detached' });
        assert.match(await page.locator('main h1').innerText(), /^خانه:/);
        await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').locator('input').first().fill('فکر ثبت نتیجهٔ رکورد');
        await page.getByRole('option').filter({ hasText: 'فکر ثبت نتیجهٔ رکورد' }).first().click();
        await page.getByTestId('thought-reader').waitFor();
        await page.keyboard.press('Escape'); await page.getByTestId('thought-reader').waitFor({ state: 'detached' });
        assert.equal(await page.getByRole('dialog', { name: 'جستجو و فرمان‌ها' }).count(), 0, 'closing the record left search open');
        assert.match(await page.locator('main h1').innerText(), /^خانه:/);
        await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').locator('input').first().fill(price.title);
        await page.getByRole('option', { name: price.title }).first().click();
        await page.getByTestId('record-read').waitFor();
        await page.keyboard.press('Escape'); await page.getByTestId('record-read').waitFor({ state: 'detached' });
        assert.equal(await page.getByRole('dialog', { name: 'جستجو و فرمان‌ها' }).count(), 0, 'closing the basis item left search open');
        assert.match(await page.locator('main h1').innerText(), /^خانه:/);
        await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').locator('input').first().fill('صورت‌جلسهٔ رکورد نگهبان');
        await page.getByRole('option').filter({ hasText: 'صورت‌جلسهٔ رکورد نگهبان' }).first().click();
        const noteRead = await oneNoteReader(page);
        await page.keyboard.press('Escape'); await noteRead.waitFor({ state: 'detached' });
        await page.waitForFunction(() => document.querySelectorAll('[data-testid=note-reader]').length === 0);
        assert.equal(await page.getByRole('dialog', { name: 'جستجو و فرمان‌ها' }).count(), 0, 'closing the note left search open');
        assert.match(await page.locator('main h1').innerText(), /^خانه:/);
        await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').locator('input').first().fill('فکر ثبت نتیجهٔ رکورد');
        await page.getByRole('option').filter({ hasText: 'فکر ثبت نتیجهٔ رکورد' }).first().click();
        await page.getByTestId('thought-reader').waitFor();
        await page.getByRole('dialog').getByRole('button', { name: 'کارهای بیشتر برای فکر' }).click();
        await page.getByRole('menuitem', { name: 'کار در نشست' }).click();
        await page.getByTestId('thought-reader').waitFor({ state: 'detached' });
        const s = page.getByTestId('session-page'); await s.waitFor();
        await s.getByLabel('پیش‌نویس', { exact: true }).last().fill('نتیجهٔ ثبت‌شده از فکر');
        await s.getByText('ذخیره شد', { exact: true }).waitFor({ timeout: 8000 });
        await s.getByRole('button', { name: 'ثبت نتیجه' }).click(); await page.getByRole('menuitem', { name: 'خروجی' }).click();
        await page.getByRole('dialog').locator('.mb-dialog__foot .mb-btn--primary').click(); await page.getByRole('dialog').waitFor({ state: 'detached' });
        await becomes('recording an output closed the thought', (st) => st.thoughts.some((t) => t.id === thought.id && t.status === 'open') && st.deliverables.some((d) => d.content === 'نتیجهٔ ثبت‌شده از فکر'));
        await nav(page, 'فکر');
        await page.locator(`#thought-${thought.id}`).waitFor();
        await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').locator('input').first().fill(thought.text);
        await page.getByRole('option').filter({ hasText: thought.text }).first().click();
        await page.getByTestId('thought-reader').waitFor();
        await page.keyboard.press('Escape'); await page.getByTestId('thought-reader').waitFor({ state: 'detached' });
        assert.match(await page.locator('main h1').innerText(), /فکر/);
      });
      const placed = (await api('POST', '/notes', { nodeId, content: 'یادداشت فهرست بخش رکورد', as: 'note' })).note;
      await inSpace(1280, async (page) => {
        await page.getByTestId('section-tree').getByRole('button', { name: 'فروش', exact: true }).click();
        await page.getByTestId('section-page').waitFor();
        await radio(page, 'یادداشت');
        await page.waitForFunction(() => (document.querySelector('main h1')?.textContent ?? '').startsWith('یادداشت‌های فروش'));
        const row = page.getByTestId('notes-list').locator('li').filter({ hasText: placed.content });
        const w = await openNote(page, row);
        await w.getByText(placed.content).waitFor();
        await page.keyboard.press('Escape'); await w.waitFor({ state: 'detached' });
        assert.match(await page.locator('main h1').innerText(), /^یادداشت‌های فروش/);
      });
      const leaving = (await api('POST', '/notes', { nodeId, content: 'یادداشتی که از فهرست می‌رود', as: 'note' })).note;
      await inSpace(1280, async (page) => {
        await nav(page, 'یادداشت');
        const row = page.getByTestId('notes-list').locator('li').filter({ hasText: leaving.content });
        const w = await openNote(page, row);
        await w.getByRole('button', { name: 'کارهای یادداشت' }).click();
        await page.getByRole('menuitem', { name: 'تبدیل به فکر' }).click();
        await w.waitFor({ state: 'detached' });
        await becomes('the converted note stayed a note', (st) => st.thoughts.some((t) => t.id === leaving.id && t.status === 'open'));
        assert.match(await page.locator('main h1').innerText(), /^یادداشت:/);
        await page.getByTestId('notes-list').locator('li').filter({ hasText: leaving.content }).waitFor({ state: 'detached', timeout: 5000 });
      });
    });

    // the two packages met end to end (docs/current/guarantees.md): what the guards above prove one by one, walked as one way, and the edges between them
    const goSection = async (page, n, view = '') => { await page.evaluate((h) => { location.hash = h; }, `#node=${n.id}${view && `&view=${view}`}`); await page.getByTestId('section-page').waitFor(); await page.waitForFunction((l) => (document.querySelector('main h1')?.textContent ?? '').includes(l), n.label); await settled(page); };
    const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

    await guard('record · a deep section with a long name on a narrow phone: the five lists are whole and in reach, the way up is there, and nothing leaves the screen', async () => {
      const long = (x) => `${x} فروش اینترنتی و حضوری در همهٔ شهرهای جنوبی کشور`; let parentId, chain = [];
      for (const x of ['برنامهٔ', 'گزارش', 'بررسی', 'جزئیات']) { const { node } = await api('POST', '/nodes', { label: long(x), ...(parentId ? { parentId } : {}) }); parentId = node.id; chain.push(node); }
      const at = chain[2], up = chain[1];
      for (const width of [320, 360, 390]) await inSpace(width, async (page) => {
        await goSection(page, at);
        for (const view of ['خلاصه', 'یادداشت', 'فکر', 'مبنا', 'خروجی']) {
          await radio(page, view);
          const seen = await page.locator('main').getByRole('radiogroup', { name: `فهرست‌های ${at.label}` }).getByRole('radio').evaluateAll((rs) => rs.map((r) => { const b = r.getBoundingClientRect(), hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2), words = r.querySelector('.mb-tab__label') ?? r; return { name: r.textContent.trim(), inside: b.left >= 0 && b.right <= innerWidth, hit: !!hit && r.contains(hit), whole: words.scrollWidth <= words.clientWidth + 1 }; }));
          assert.equal(seen.length, 5, `${width} ${view}: ${seen.length} lists`); assert.deepEqual(seen.filter((x) => !x.inside || !x.hit || !x.whole), [], `${width} ${view}: a list is cut or covered`);
          assert.ok(await sideways(page) <= 0, `${width} ${view}: the page scrolls sideways`);
          assert.equal(await page.locator('.mb-bottomnav [aria-current=page]').count(), 0, `${width} ${view}: a destination is lit inside a section`);
        }
        const crumb = page.getByTestId('section-crumbs').getByRole('button', { name: up.label }); await crumb.click();
        await page.waitForFunction((l) => (document.querySelector('main h1')?.textContent ?? '').includes(l), up.label);
      });
    });

    await guard('record · unsaved words: back asks before it leaves, «ادامهٔ ویرایش» is the same form, and no other way out drops them', async () => {
      const item = await fact('نشانی انبار مرکزی', 'خیابان اول'), to = (await api('POST', '/nodes', { label: 'مقصد بی‌خبر' })).node;
      for (const width of [390, 1280]) await inSpace(width, async (page) => {
        const asks = page.getByText('تغییرها دور ریخته شود؟'), field = page.locator('#context-content'), words = `متن ذخیره‌نشده ${width}`;
        await nav(page, 'مبنا'); const where = page.url();
        await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').locator('input').first().fill(item.title); await page.getByRole('option', { name: item.title }).first().click();
        await beginEdit(page); await field.fill(words);
        for (const time of ['first', 'second']) {
          await page.goBack(); await asks.waitFor({ timeout: 5000 }).catch(() => assert.fail(`${width}: back did not ask (${time})`));
          await page.getByRole('button', { name: 'ادامهٔ ویرایش' }).click(); await asks.waitFor({ state: 'detached' });
          assert.equal(await field.inputValue(), words, `${width}: the words are gone after «ادامهٔ ویرایش»`); assert.equal(page.url(), where);
        }
        // a section chosen from the search over the form: the form asks, or stays with its words
        await page.keyboard.press('Control+KeyK'); await page.getByRole('dialog').last().locator('input').first().fill(to.label); await page.getByRole('group', { name: 'بخش‌ها' }).getByRole('option').first().click(); await settled(page); await wait(600);
        console.log('    ·', width, 'after a section picked over the form:', JSON.stringify({ asks: await asks.count(), form: await field.count(), title: await page.locator('main h1').innerText() }));
        if (await asks.count()) { await page.getByRole('button', { name: 'ادامهٔ ویرایش' }).click(); await asks.waitFor({ state: 'detached' }); }
        assert.equal(await field.inputValue({ timeout: 2000 }), words, `${width}: a section chosen from the search dropped the words`);
        // and the words can still be stored from there
        await page.getByText('همین حالا جایگزین شود').click(); await page.locator('button[form=context-detail-form]').click(); await page.getByRole('dialog').waitFor({ state: 'detached' });
        await becomes(`${width}: the words were not stored`, (st) => st.objects.some((o) => o.id === item.id && o.content === words));
      });
    });

    await guard('record · words kept in one section stay there: «افزودن» in another goes on with them as they were, and a new one starts where she is', async () => {
      const ops = (await api('POST', '/nodes', { label: 'کارگاه پیش‌نویس' })).node, sales = (await api('POST', '/nodes', { label: 'ویترین پیش‌نویس' })).node;
      for (const width of [1280, 390]) await inSpace(width, async (page) => {
        const box = page.getByRole('dialog'), place = box.getByRole('button', { name: /^در: / }), old = `ناتمام کارگاه ${width}`, fresh = `تازهٔ ویترین ${width}`;
        const keep = async () => { await page.keyboard.press('Escape'); await page.getByRole('alertdialog').getByRole('button', { name: 'نگه داشتن برای بعد' }).click(); await box.waitFor({ state: 'hidden' }); };
        await goSection(page, ops, 'thoughts'); await openAdd(page); assert.ok((await place.innerText()).includes(ops.label), `${width}: the section she is in is not shown`);
        await box.locator('textarea').first().fill(old); await keep();
        await goSection(page, sales, 'thoughts'); await openAdd(page); await box.getByTestId('resumed').waitFor();
        assert.equal(await box.locator('textarea').first().inputValue(), old); assert.ok((await place.innerText()).includes(ops.label), `${width}: the kept words were moved to the section she came to`);
        await box.getByRole('button', { name: 'نوشتهٔ تازه' }).click(); await page.waitForFunction(() => { const t = document.querySelector('.mb-dialog-layer:not([data-state=closed]) textarea'); return !!t && t.value === ''; });
        assert.ok((await place.innerText()).includes(sales.label), `${width}: the new one does not start where she is`);
        await box.locator('textarea').first().fill(fresh); await box.locator('.mb-dialog__foot .mb-btn--primary').click(); await box.waitFor({ state: 'hidden' });
        await becomes(`${width}: the new one is not in her section`, (st) => st.thoughts.some((t) => t.text === fresh && t.nodeId === sales.id));
        await nav(page, 'خانه'); await page.getByTestId('home-resume').getByRole('button', { name: new RegExp(old) }).click(); await box.waitFor();
        assert.equal(await box.locator('textarea').first().inputValue(), old); assert.ok((await place.innerText()).includes(ops.label));
        await box.locator('textarea').first().fill(''); await page.keyboard.press('Escape'); await box.waitFor({ state: 'hidden' });
        // from a whole destination no section is meant: it says so, and never «کل فضا»
        await nav(page, 'یادداشت'); await openAdd(page); assert.match(await place.innerText(), /بی‌بخش/); assert.doesNotMatch(await box.innerText(), /کل فضا/); await page.keyboard.press('Escape'); await box.waitFor({ state: 'hidden' });
      });
    });

    await guard('record · two spaces with a section of the same name, changed quickly: the name, the page and the data are of one space', async () => {
      const B = { id: 'ws_daily_twin', name: 'فضای همزاد' }, at = new Date().toISOString();
      const send = async (path, method, body) => { const r = await fetch(`${BASE}/api/workspaces/${B.id}${path}`, { method, headers: { 'content-type': 'application/json', 'x-mabda-kinds': '2' }, body: JSON.stringify(body) }); assert.ok(r.ok, `${method} ${path} ${r.status}`); return r.json(); };
      await send('', 'PUT', { id: B.id, name: B.name, slug: B.id, description: '', purpose: 'work', startTemplate: 'blank', enabledSpecIds: [], todayChatCount: 0, createdAt: at });
      const label = 'بخش هم‌نام', here = (await api('POST', '/nodes', { label })).node, there = (await send('/nodes', 'POST', { label })).node;
      await fact('راز فضای روزمره', 'مال فضای اول', { nodeId: here.id }); await send('/objects', 'POST', { type: 'Fact', status: 'Confirmed', provenance: 'User Input', nodeId: there.id, title: 'راز فضای همزاد', content: 'مال فضای دوم' });
      const go = async (page, name) => { await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: new RegExp(name) }).first().click(); };
      try {
        for (const width of [1280, 390]) await inSpace(width, async (page) => {
          const main = page.locator('main'); await goSection(page, here, 'basis'); await main.getByText('راز فضای روزمره').first().waitFor();
          await go(page, B.name); await page.getByText(`خانه: ${B.name}`).waitFor(); assert.equal(new URL(page.url()).hash, '', 'the section of the first space came along');
          await goSection(page, there, 'basis'); await main.getByText('راز فضای همزاد').first().waitFor(); assert.equal(await main.getByText('راز فضای روزمره').count(), 0);
          // there and back before the first answer: the slower space does not come over the one she is in, and while it is awaited the page still says whose it is
          await nav(page, 'مبنا'); await main.getByText('راز فضای همزاد').first().waitFor();
          await page.route(`**/${wid}/state`, async (r) => { const response = await r.fetch(); await wait(1500); await r.fulfill({ response }); }, { times: 1 });
          await go(page, NAME); await page.getByRole('button', { name: `فضا: ${NAME}` }).first().waitFor(); await settled(page);
          const named = () => main.locator('h1').evaluate((e) => e.getAttribute('aria-label') ?? e.textContent); // on a phone the bar above shows the space, the heading still says it
          const meanwhile = { title: await named(), twin: await main.getByText('راز فضای همزاد').count() };
          assert.ok(!(meanwhile.title.includes(NAME) && meanwhile.twin), `${width}: what is in «${B.name}» stands under «${meanwhile.title}» while the other space is read`);
          await go(page, B.name); await wait(1800);
          await main.getByText('راز فضای همزاد').first().waitFor(); assert.match(await named(), new RegExp(B.name)); assert.equal(await main.getByText('راز فضای روزمره').count(), 0, 'the data of the other space is shown under this name');
          // the address of a section of the other space is not opened here under the same name
          await page.evaluate((h) => { location.hash = h; }, `#node=${here.id}`); await page.locator('.mb-toast').getByText('این بخش دیگر در این فضا نیست.').waitFor();
        });
      } finally { await fetch(`${BASE}/api/workspaces/${B.id}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirmName: B.name }) }); }
    });

    await guard('record · «به مبنا» on a thought with no section asks for one: nothing is stored without it, and it lands where she said', async () => {
      for (const width of [390, 1280]) {
        const words = `تخفیف تلفنی نداریم ${width}`, to = (await api('POST', '/nodes', { label: `مقصد مبنا ${width}` })).node;
        const made = (st) => st.objects.find((o) => o.content === words);
        await api('POST', '/notes', { nodeId: '', content: `[فکر] ${words}` });
        await inSpace(width, async (page) => {
          await nav(page, 'فکر'); const row = page.locator('main [data-knowledge]').filter({ hasText: words }).first();
          await row.getByRole('button', { name: 'به مبنا', exact: true }).click(); await page.getByRole('menuitem', { name: 'خط قرمز…' }).click();
          const form = page.getByRole('dialog'), save = page.locator('.mb-dialog__foot .mb-btn--primary').last(); await form.waitFor();
          assert.equal(await page.locator('#context-content').inputValue(), words); assert.match(await page.locator('#context-place').innerText(), /بی‌بخش/);
          await save.click(); await form.getByRole('alert').getByText('بخشش را انتخاب کن.').waitFor(); assert.equal(made(await state()), undefined, `${width}: it was stored with no section said`);
          await page.locator('#context-place button').click(); await pickSection(page, to.label); await save.click(); await form.waitFor({ state: 'detached' });
          await becomes(`${width}: it did not land where she said`, (st) => made(st)?.status === 'Confirmed' && made(st).type === 'Constraint' && made(st).nodeId === to.id);
          await row.waitFor({ state: 'detached' });
        });
      }
    });

    await guard('record · «درست بود» on an assumption with no section asks where, and stores nothing before', async () => {
      const words = 'مشتری‌ها شنبه‌ها خرید می‌کنند', to = (await api('POST', '/nodes', { label: 'مقصد فرض' })).node;
      await api('POST', '/notes', { nodeId: '', content: `[فرض] ${words}` });
      await inSpace(390, async (page) => {
        await nav(page, 'فکر'); const row = page.locator('main [data-knowledge]').filter({ hasText: words }).first();
        await row.getByRole('button', { name: 'بازبینی', exact: true }).click(); await page.getByRole('menuitem', { name: 'درست بود…' }).click();
        const box = page.getByRole('dialog'), save = box.getByRole('button', { name: 'ثبت: درست بود' }); await save.click();
        await box.getByRole('alert').getByText('بخشش را انتخاب کن.').waitFor(); assert.equal((await state()).objects.some((o) => o.content === words), false, 'it was stored with no section said');
        await page.locator('#assumption-place button').click(); await pickSection(page, to.label); await save.click(); await box.waitFor({ state: 'detached' });
        await becomes('the assumption did not land where she said', (st) => st.objects.some((o) => o.content === words && o.nodeId === to.id && o.status === 'Confirmed'));
      });
    });

    await guard('§۱۹۵ · a section removed: the window says beforehand where the effect goes, that is what happens, and «واگرد» brings it back', async () => {
      for (const width of [1280, 390]) {
        const section = async (label, parentId) => (await api('POST', '/nodes', { label: `${label} ${width}`, ...(parentId ? { parentId } : {}) })).node;
        const parent = await section('پیش از حذف'), gone = await section('رفتنی', parent.id), other = await section('جای دیگر'), empty = await section('خالی', parent.id);
        const at = (n) => ({ reach: 'position', effectNodeIds: [n.id] });
        const own = await fact(`نگهداری در رفتنی ${width}`, 'الف', { nodeId: gone.id, ...at(gone) }), far = await fact(`نگهداری در جای دیگر ${width}`, 'ب', { nodeId: other.id, ...at(gone) }), lone = await fact(`فقط در خالی ${width}`, 'پ', { nodeId: other.id, ...at(empty) });
        const effects = (st) => [own, far].map((o) => st.objects.find((x) => x.id === o.id).effectNodeIds.join());
        await inSpace(width, async (page) => {
          const box = page.getByTestId('node-delete'), ask = async (n) => { await page.getByRole('button', { name: `کارهای بخش ${n.label}` }).first().click(); await page.getByRole('menuitem', { name: 'حذف' }).click(); await box.waitFor(); };
          await nav(page, 'مبنا'); await radio(page, 'ساختار');
          await ask(empty); assert.match(await box.innerText(), /موردهایی از جای دیگر در آن اثر دارند/); assert.ok((await box.innerText()).includes(`«${lone.title}» می‌ماند، ولی دیگر در هیچ بخشی اثر ندارد.`)); await page.keyboard.press('Escape'); await box.waitFor({ state: 'detached' });
          await ask(gone); assert.equal(await page.getByTestId('node-delete-moved').innerText(), `دامنهٔ اثر ۲ مورد از «${gone.label}» به «${parent.label}» می‌رود.`);
          for (const o of [own, far]) assert.ok((await page.getByTestId('node-delete-effect').innerText()).includes(o.title), `${width}: «${o.title}» is not named`);
          assert.ok(await sideways(page) <= 0);
          await page.getByRole('button', { name: 'حذف و بردن محتوا' }).click(); await box.waitFor({ state: 'detached' });
          await becomes(`${width}: the effect did not go where the content went`, (st) => effects(st).every((e) => e === parent.id));
          await page.locator('.mb-toast').getByRole('button', { name: 'واگرد' }).click();
          await becomes(`${width}: «واگرد» did not bring the effect back`, (st) => effects(st).every((e) => e === gone.id));
        });
      }
    });

    await guard('record · the whole way: Home, a section, an item, its edit, back to the same list, «افزودن» there, and the output that rests on it', async () => {
      const at = (await api('POST', '/nodes', { label: 'مسیر کامل' })).node;
      for (const width of [1280, 390]) {
        const item = await fact(`نرخ ارسال ${width}`, 'چهل هزار تومان', { nodeId: at.id, reach: 'position', effectNodeIds: [at.id] });
        const out = { id: `del_whole_${width}`, workspaceId: wid, title: `اعلان ارسال ${width}`, content: 'ارسال چهل هزار تومان است.', executionMode: 'auto', usedContext: [{ id: item.id, version: item.version }], createdAt: new Date().toISOString(), nodeIds: [at.id] };
        await api('PUT', `/deliverables/${out.id}`, out);
        await inSpace(width, async (page) => {
          const main = page.locator('main'), says = (t) => page.waitForFunction((t) => (document.querySelector('main h1')?.textContent ?? '').trim().startsWith(t), t);
          // Home on a phone names the first six; the rest are one press away, in «همهٔ بخش‌ها»
          if (width < 768) { await page.getByTestId('home-sections').getByRole('button', { name: /^همهٔ بخش‌ها/ }).click(); await pickSection(page, at.label); }
          else await page.getByTestId('section-tree').getByRole('button', { name: at.label, exact: true }).click();
          await page.getByTestId('section-page').waitFor();
          await radio(page, 'مبنا'); await says(`مبنای ${at.label}`); const where = page.url();
          await main.getByText(item.title).first().click(); await page.getByTestId('record-read').waitFor();
          assert.notEqual(await page.evaluate(() => document.activeElement?.tagName), 'TEXTAREA', `${width}: reading raised the keyboard`);
          await beginEdit(page); await page.locator('#context-content').fill('پنجاه هزار تومان');
          // the keyboard of a phone is up: the words, the main act and the way out are still in reach
          if (width < 768) {
            await page.setViewportSize({ width, height: 460 }); await settled(page);
            const reach = await page.getByRole('dialog').evaluate((d) => { const see = (e) => { if (!e) return false; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height, 60) / 2); return !!hit && (e.contains(hit) || hit.contains(e)); }; return { words: see(d.querySelector('#context-content')), save: see(d.querySelector('button[form=context-detail-form]')), close: see(d.querySelector('button[aria-label="بستن"]')) }; });
            assert.deepEqual(reach, { words: true, save: true, close: true }); await page.setViewportSize({ width, height: 844 });
          }
          await page.getByText('همین حالا جایگزین شود').click(); await page.locator('button[form=context-detail-form]').click(); await page.getByRole('dialog').waitFor({ state: 'detached' });
          assert.equal(page.url(), where, `${width}: saving took her somewhere else`); await says(`مبنای ${at.label}`);
          assert.ok(await page.evaluate(() => document.activeElement && document.activeElement !== document.body), `${width}: the focus was lost when the form closed`);
          await openAdd(page); const box = page.getByRole('dialog'); assert.equal(await kindOf(box).on('مبنا'), true); assert.ok((await box.innerText()).includes(at.label), `${width}: «افزودن» does not say the section she is in`);
          await page.keyboard.press('Escape'); await box.waitFor({ state: 'hidden' });
          await radio(page, 'خروجی'); await says(`خروجی‌های ${at.label}`); const card = page.getByRole('article', { name: out.title }); await card.getByText(/از نسخهٔ ۱ به ۲ تغییر کرد/).waitFor();
          await card.getByRole('button', { name: 'هنوز درست است' }).click();
          await becomes(`${width}: answering changed the output or the version it was built on`, (st) => { const d = st.deliverables.find((x) => x.id === out.id), o = st.objects.find((x) => x.id === item.id); return d.content === out.content && d.usedContext[0].version === 1 && (d.stillRight ?? []).length > 0 && o.version === 2 && o.nodeId === at.id && o.effectNodeIds.join() === at.id; });
          await page.goBack(); await says(at.label);
        });
      }
    });

    await fetch(`${BASE}/api/workspaces/${wid}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirmName: NAME }) });
  }


  for (const m of misfitsIn(join(dir, 'm.sqlite'))) { failures.push(m); console.log('  ✗ a right request was refused (§۱۵۶):', m); }
  if (failures.length) { console.log(`== guards: ${failures.length} FAILED`); process.exitCode = 1; } else console.log('== guards: OK');
} finally {
  await browser?.close();
  try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ }
  rmSync(dir, { recursive: true, force: true });
}
