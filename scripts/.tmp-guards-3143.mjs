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
import { limits } from './limits.mjs';
import { misfitsIn } from './misfits.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// no fixed sleeps between steps: each step waits for the state it needs (a selected tab, a scroll that landed, an attribute), so a
// slow machine is slower, never red. `settled` = two frames, for layout that follows a state change (scroll spies run in a frame).
const settled = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
const dir = mkdtempSync(join(tmpdir(), 'mabda-guards-'));
const PORT = 3143;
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
  const page = await ctx.newPage(); lastPage = page; page.setDefaultTimeout(9000);
  // an async question here would pass at once, whatever its answer (see `toEnd`): it is refused where it is written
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
const openNote = async (page, row) => { if (!(await noteWindow(page).count())) await row.locator('[role=button]').first().click(); const w = noteWindow(page); await w.waitFor(); return w; };
/** which of the four «افزودن» is on (§۱۷۸), and changing it as she does */
const kindOf = (d) => { const key = (n) => d.getByRole('radio', { name: n, exact: true }); return { on: async (n) => (await key(n).getAttribute('aria-checked')) === 'true', pick: async (n) => { await key(n).evaluate((r) => r.click()); await d.page().waitForFunction((n) => [...document.querySelectorAll('[role=dialog] [role=radio][aria-checked=true]')].some((r) => r.textContent.trim() === n), n); } }; };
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
/** scroll and wait until the page is really there (a pinned header or a lazy section can move it) */
const scrollTo = async (page, y) => { await page.evaluate((v) => window.scrollTo(0, v), y); await page.waitForFunction((v) => Math.abs(scrollY - Math.min(v, document.scrollingElement.scrollHeight - innerHeight)) < 2, y); await settled(page); };
const box = (page, sel) => page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { top: r.top + scrollY, bottom: r.bottom + scrollY, left: r.left, right: r.right }; });

try {
  for (let i = 0; i < 80; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* retry */ } await wait(250); }
  browser = await launch();

  step('§۱۰۳ and §۱۰۸ · one place for the figure on every page, a size that follows the room; in the hand it stays under the hand');
  for (const width of [390, 768, 1280]) await guard(`living figure at ${width}: one place on the four pages; in the hand, under the hand, and never a jump`, async () => {
    const { ctx, page } = await open(width);
    try {
      await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.getByRole('menuitem', { name: 'فضای تازه…' }).first().click();
      await page.getByLabel('نام فضا', { exact: true }).fill(`جای طرح ${width}`); await page.getByRole('button', { name: 'افزودن فضا' }).click();
      await page.getByRole('dialog').waitFor({ state: 'detached' });
      const fig = page.locator('main .mb-figure'), at = [];
      const rest = () => page.waitForFunction(() => document.querySelector('main .mb-figure')?.dataset.play === 'rest', null, { timeout: 9000 });
      const instrument = { خانه: 'pen', فکر: 'last', مبنا: 'compass', 'خروجی‌ها': 'square' };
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
        // taken anywhere, it stays under the hand; let go, it stays where it stops; a tap brings it back without a jump
        const grab = { pen: [170, 130], last: [215, 150], compass: [84, -53], square: [130, 173] }[part], way = { pen: [30, 20], last: [-30, -25], compass: [-120, -60], square: [0, -70] }[part];
        const place = (x, y) => fig.evaluate((f, [x, y]) => { const q = new DOMPoint(x, y).matrixTransform(f.getScreenCTM()); return [q.x, q.y]; }, [x, y]);
        const [x0, y0] = await place(...grab), [x1, y1] = await place(grab[0] + way[0], grab[1] + way[1]);
        await page.mouse.move(x0, y0); await page.mouse.down();
        await page.evaluate(([p, x, y]) => {
          const e = window.__body = document.querySelector(`main [data-body=${p}]`), own = window.__own = new DOMPoint(x, y).matrixTransform(e.getScreenCTM().inverse()), seen = window.__seen = [];
          const go = (now) => { const q = own.matrixTransform(e.getScreenCTM()); seen.push([now, q.x, q.y]); window.__frame = requestAnimationFrame(go); }; go(performance.now());
        }, [part, x0, y0]);
        const where = () => page.evaluate(() => { const q = window.__own.matrixTransform(window.__body.getScreenCTM()); return [q.x, q.y]; });
        const pivot = await place(0, 0);
        for (let i = 1; i <= 24; i++) {
          const x = x0 + (x1 - x0) * i / 24, y = y0 + (y1 - y0) * i / 24; await page.mouse.move(x, y); await page.waitForTimeout(16);
          if (i % 6 === 0) { await page.waitForTimeout(40); await settled(page); const [qx, qy] = await where(); // the compass keeps its fixed point, so it is under the hand by its direction
            const off = part === 'compass' ? Math.abs(Math.sin(Math.atan2(qy - pivot[1], qx - pivot[0]) - Math.atan2(y - pivot[1], x - pivot[0]))) * 90 : Math.hypot(qx - x, qy - y);
            assert.ok(off < 3, `${name}: ${Math.round(off)}px away from the hand`); }
        }
        await page.waitForTimeout(150); await page.mouse.up(); await rest(); const left = await where(); assert.ok(Math.hypot(left[0] - x0, left[1] - y0) > 15, `${name}: it springs back when let go`);
        await page.mouse.move(...left); await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(100); await rest();
        const back = await where(); assert.ok(Math.hypot(back[0] - x0, back[1] - y0) < 2, `${name}: a tap does not bring it back`);
        const jump = await page.evaluate(() => { cancelAnimationFrame(window.__frame); const s = window.__seen; return Math.max(...s.slice(1).map((q, i) => Math.hypot(q[1] - s[i][1], q[2] - s[i][2]) / Math.max(1, (q[0] - s[i][0]) / 16.7))); });
        const wide = (await fig.boundingBox()).width; assert.ok(jump < wide * 0.12, `${name}: it jumps ${Math.round(jump)}px in a frame`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: it widens the page`);
      }
      assert.ok(at.every((x) => x.side && !x.gone && Math.abs(x.line) <= 1 && x.words === at[0].words), JSON.stringify(at));
    } finally { await ctx.close(); }
  });

  step('§۱۳۱ · a long page ends with its own small drawing: seen only by going there, clear of everything, and never in the way of a finger');
  for (const [width, height] of [[390, 844], [1280, 900]]) await guard(`the end of a page at ${width}`, async () => {
    const { ctx, page } = await open(width, height);
    try {
      await sample(page);
      const end = page.locator('main .mb-page-end .mb-figure'), played = new Set();
      // Safari's engine can put the page back where its own smooth scroll (the tab pressed again) had left it, about 100ms after this jump: there means there, and still.
      // The loop is here and not in waitForFunction: that takes the promise of an async question for a yes, and never asks again.
      const toEnd = async () => {
        for (const until = Date.now() + 5000; Date.now() < until;) if (await page.evaluate(async () => { scrollTo({ top: 1e7, behavior: 'instant' }); const at = () => { const r = document.querySelector('.mb-page-end .mb-figure').getBoundingClientRect(); return [document.documentElement.scrollHeight, Math.round(r.top), r.bottom <= innerHeight].join(); }; const was = at(); await new Promise((r) => setTimeout(r, 150)); return at() === was && was.endsWith('true'); })) return;
        assert.fail('the end of the page is not reached, or does not stay');
      };
      for (const [name, view] of [['خانه'], ['فکر', 'فهرست'], ['یادداشت'], ['فکر', 'بوم'], ['مبنا', 'ساختار'], ['مبنا', 'سند'], ['مبنا', 'نمای کلی'], ['خروجی‌ها']]) {
        await nav(page, name); if (view) await radio(page, view); await page.waitForTimeout(700); // `radio` waits for the view itself: on a slow machine 700ms was still the view before it
        const long = await page.evaluate(() => { const e = document.querySelector('.mb-page-end'); return document.querySelector('.mb-page').offsetHeight - (e?.offsetHeight ?? 0) >= 2 * document.documentElement.clientHeight; });
        assert.equal(await end.count(), !['خانه', 'بوم', 'نمای کلی'].includes(view ?? name) && long ? 1 : 0, `${name}: long = ${long}`);
        if (!(await end.count())) continue;
        assert.ok(await end.evaluate((f) => f.getBoundingClientRect().top > innerHeight), `${name}: it is seen without going there`);
        assert.equal(await end.getAttribute('data-play'), played.has(name) ? 'rest' : 'wait', `${name}: it plays once, and not before she is there`);
        await toEnd();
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
        await toEnd(); const was = await poses(); let at = await middle();
        if (width > 768) {
          await page.mouse.move(at.x, at.y); await page.mouse.down(); for (let i = 1; i <= 6; i++) { await page.mouse.move(at.x + 4 * i, at.y + 40 * i / 6); await settled(page); } await page.mouse.up(); // as slow as a hand: a frame between two moves
          await settled(page); assert.notEqual(await poses(), was, `${name}: it looks like the one in an empty place and does not answer`); await page.mouse.move(2, 2);
        } else {
          const send = await finger(ctx, page);
          const swipe = async (dx, dy) => {
            await send('touchStart', at.x, at.y); for (let i = 1; dx || dy ? i <= 8 : false; i++) { await send('touchMove', at.x + dx * i / 8, at.y + dy * i / 8); await settled(page); } await send('touchEnd');
          };
          const top = await page.evaluate(() => scrollY); await swipe(0, 120);
          if (!SAFARI) await page.waitForFunction((t) => scrollY < t - 40, top, { timeout: 3000 });
          assert.equal(await poses(), was, `${name}: a finger that scrolls moved it`);
          await toEnd(); at = await middle();
          await swipe(0, 0); await page.waitForFunction(() => document.querySelector('.mb-page-end .mb-figure')?.dataset.play !== 'rest', null, { timeout: 3000 });
        }
      }
      // it says «that is all of it»: a list with something left out has none, however long
      await nav(page, 'فکر');
      await page.getByTestId('thinking-filter-button').click(); await page.getByRole('group', { name: 'کدام نوع فکر؟' }).getByRole('checkbox').first().evaluate((e) => e.click()); await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' });
      await page.setViewportSize({ width, height: 90 }); await settled(page);
      assert.ok(await page.evaluate(() => document.querySelector('.mb-page').offsetHeight >= 2 * document.documentElement.clientHeight), 'the narrowed list is not long enough to say anything');
      assert.equal(await end.count(), 0, 'a narrowed list ends as if it were all of it');
      await page.getByTestId('thinking-active-filters').getByRole('button').first().evaluate((e) => e.click()); await end.waitFor({ state: 'attached' });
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
      await dialog.getByRole('button', { name: /^افزودن/ }).last().click(); await dialog.waitFor({ state: 'detached' });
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
      const make = async (title, content) => (await api(`/workspaces/${wid}/objects`, 'POST', { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title, content, nodeId: '' })).object;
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
        await page.locator('#context-content').waitFor();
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
      const make = async (words, type = 'Fact', status = 'Confirmed') => (await api('/objects', 'POST', { type, status, provenance: 'User Input', title: words, content: `${words}.`, nodeId: '' })).object;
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
        await page.locator('#context-content').waitFor();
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
        await card.getByRole('button', { name: 'بیشتر دربارهٔ متن نگهبان' }).click(); await page.getByRole('menuitem', { name: 'ویرایش' }).waitFor(); await page.keyboard.press('Escape');
        await page.getByRole('menuitem', { name: 'ویرایش' }).waitFor({ state: 'detached' });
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
        await kinds.getByRole('radio', { name: 'تصمیم' }).click();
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
      await page.locator('main').getByRole('button', { name: 'وارد کردن متن' }).first().click();
      const dialog = page.getByRole('dialog').last();
      await dialog.locator('textarea').first().fill(`<!-- mabda-pack:${pack} -->\n\n## تصمیم: نگهبان وابستگی یک\nهر هفته یک خبرنامه می‌فرستیم.\n\n## تصمیم: نگهبان وابستگی دو\nخبرنامه روز سه‌شنبه می‌رود.`);
      await dialog.getByRole('button', { name: 'جدا کردن موردها' }).click();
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
          await page.getByRole('button', { name: 'افزودن' }).first().click();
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
      await guard(`«مبنا» at ${width}: moving several says first which red line begins to hold, and cancel moves nothing (§۱۱۳)`, async () => {
        await page.getByLabel('جستجو').locator('visible=true').last().fill('قیمت');
        const boxes = page.getByRole('checkbox', { name: /^انتخاب «/ }).locator('visible=true');
        await boxes.nth(0).check({ force: true }); await boxes.nth(1).check({ force: true });
        await page.getByRole('button', { name: /^تغییر بخش/ }).click();
        await page.getByRole('textbox', { name: 'جستجوی بخش' }).fill('کارگاه برشته');
        await page.getByRole('treeitem', { name: /^کارگاه برشته‌کاری/ }).first().click();
        const said = page.getByTestId('move-effect');
        await said.waitFor(); assert.match(await said.innerText(), /خط قرمز «بازگشت وجه کارگاه» از این پس/);
        await page.keyboard.press('Escape'); await said.waitFor({ state: 'detached' });
        assert.equal(await page.getByTestId('arrange-bar').count(), 1);
      });
    } finally { await ctx.close(); }
  }

  for (const width of [320, 390, 1280]) {
    const { ctx, page } = await open(width, 900);
    try {
      await sample(page);
      await guard(`Home at ${width}: every sign of a row is level with the row's first line (§۱۲۱)`, async () => {
        await page.locator('.mb-li__row').first().waitFor();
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
        await d.getByRole('textbox', { name: 'متن', exact: true }).first().fill('دانشجوها و استادها');
        await d.getByText('همین حالا جایگزین شود').click(); await d.getByRole('button', { name: /ذخیره|جایگزینی/ }).last().click();
        await page.locator('.mb-toast').getByText(/«کانال فروش» به این تکیه دارد و قدیمی شد/).waitFor();
      });
      await guard('with only an old item waiting there is no preview of confirming: it would say nothing (§۱۲۳)', async () => {
        await nav(page, 'خانه'); await page.locator('#waiting-body-review, [aria-controls^=waiting-body]').first().waitFor();
        assert.equal(await page.getByRole('button', { name: /پیش‌نمایش تأیید/ }).count(), 0);
      });
      await guard('two requests of one day and one kind can be told apart when an answer is pasted (§۱۲۳)', async () => {
        await page.keyboard.press('Control+k'); await page.getByRole('combobox', { name: 'جستجو' }).fill('وارد کردن'); await page.getByRole('option').first().waitFor(); await page.keyboard.press('Enter');
        const s = page.getByLabel(/این متن برای کدام درخواست است/); await s.waitFor(); const names = await s.locator('option').allInnerTexts();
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
        const form = page.locator('#context-detail-form'); await form.waitFor();
        const said = form.getByTestId('reach-sentence');
        assert.equal(await said.innerText(), 'در «فروش» و زیربخش‌هایش به کار می‌رود.'); await said.scrollIntoViewIfNeeded(); await shot('2-form');
        const pick = async (label) => { await form.getByRole('button', { name: /به کار نرفتن در یک بخش/ }).click(); await page.getByRole('treeitem', { name: new RegExp(`^${label}`) }).or(page.getByRole('option', { name: new RegExp(`^${label}`) })).first().click(); };
        // a section with nothing of its own: it says what is missing, and closing goes back to the red line
        await pick('مغازه'); await page.getByTestId('aside-needs-item').waitFor(); await shot('3-empty');
        await page.getByRole('dialog').first().getByRole('button', { name: 'بستن', exact: true }).last().click(); await form.waitFor();
        await pick('عمده'); const ask = page.getByRole('group', { name: 'کنار گذاشتن برای این بخش' }); await ask.waitFor(); await shot('4-ask');
        // it comes into sight by itself (the sheet is still rising when the question is first there)
        const inSight = (e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; };
        await page.waitForFunction(inSight, await ask.elementHandle(), { timeout: 5000 }).catch(() => assert.fail('the question is out of sight'));
        await ask.getByLabel(/دلیل/).fill('عمده حاشیهٔ سود جدا دارد'); await ask.getByRole('button', { name: 'کنار گذاشتن', exact: true }).click();
        await ask.waitFor({ state: 'detached' }); await page.getByRole('dialog').first().getByRole('button', { name: 'بستن', exact: true }).last().click();
        await form.waitFor(); await said.getByText('جز در').waitFor(); assert.equal(await said.innerText(), 'در «فروش» و زیربخش‌هایش به کار می‌رود، جز در «عمده».'); await said.scrollIntoViewIfNeeded(); await shot('5-form-after');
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
        await page.locator('#waiting-row-proposals').click();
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

  for (const m of misfitsIn(join(dir, 'm.sqlite'))) { failures.push(m); console.log('  ✗ a right request was refused (§۱۵۶):', m); }
  if (failures.length) { console.log(`== guards: ${failures.length} FAILED`); process.exitCode = 1; } else console.log('== guards: OK');
} finally {
  await browser?.close();
  try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ }
  rmSync(dir, { recursive: true, force: true });
}
