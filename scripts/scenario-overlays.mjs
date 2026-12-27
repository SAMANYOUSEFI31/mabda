#!/usr/bin/env node
/**
 * «هیچ لایه‌ای بیرون از صفحه» (overlays.md «جای لایه‌های شناور»): on a REAL server + temp SQLite with the long-use sample, at a small
 * phone, a phone, a phone with the keyboard up (the room it leaves), a phone on its side and a desktop, open every menu and popover
 * a page offers (each button that says it opens one), hold every canvas card in view (thinking «بوم», truth «نمای کلی») and
 * right-click it, open the add dialog, and check that every open layer lies wholly inside the visible window and clear of the
 * bottom bar. A finding names the layer, the trigger and the size.
 *   CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/scenario-overlays.mjs      (SHOTS=dir also saves a picture of each layer)
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'mabda-overlays-'));
const port = 3600 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${port}`;
const server = spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, PORT: String(port), MABDA_DB_PATH: join(dir, 'o.sqlite'), NODE_ENV: 'development' }, stdio: 'ignore', detached: true });
const stop = () => { try { process.kill(-server.pid); } catch { /* gone */ } };
process.on('exit', stop);
for (let i = 0; i < 120; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* retry */ } await wait(250); }
await fetch(`${BASE}/api/demo/life/reset`, { method: 'POST' });

const SIZES = [
  { name: '320', width: 320, height: 568, touch: true },
  { name: '390', width: 390, height: 844, touch: true },
  { name: '390-keyboard', width: 390, height: 420, touch: true }, // the room a phone leaves above its keyboard
  { name: '844l', width: 844, height: 390, touch: true },
  { name: '1280', width: 1280, height: 900 },
].filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(s.name));
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

/** every open layer and whether it lies inside the visible window (and above a fixed bottom bar) */
const layers = () => {
  const vv = window.visualViewport;
  const top = vv ? vv.offsetTop : 0, left = vv ? vv.offsetLeft : 0, bottom = top + (vv ? vv.height : innerHeight), right = left + (vv ? vv.width : innerWidth);
  const nav = document.querySelector('.mb-bottomnav.is-fixed');
  const navTop = nav && nav.getBoundingClientRect().height ? nav.getBoundingClientRect().top : Infinity;
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const out = [];
  for (const e of document.querySelectorAll('[role=menu], [role=listbox], .is-portal, .mb-dialog, [role=dialog]')) {
    if (!vis(e) || e.closest('[data-testid=canvas-root]:not([data-fullscreen=true])') && !e.closest('.is-portal')) continue;
    if (e.matches('[data-testid=canvas-root]')) continue;
    if (e.parentElement?.closest('[role=menu], [role=listbox], .is-portal, .mb-dialog')) continue; // measured as its outer layer
    const r = e.getBoundingClientRect();
    const name = `${e.getAttribute('role') ?? 'panel'}${e.getAttribute('aria-label') ? ` «${e.getAttribute('aria-label').slice(0, 30)}»` : ''}`;
    const floating = e.matches('[role=menu], [role=listbox], .is-portal');
    const bad = [];
    if (r.left < left - 0.5) bad.push(`${Math.round(left - r.left)}px past the left`);
    if (r.right > right + 0.5) bad.push(`${Math.round(r.right - right)}px past the right`);
    if (r.top < top - 0.5) bad.push(`${Math.round(top - r.top)}px past the top`);
    if (r.bottom > bottom + 0.5) bad.push(`${Math.round(r.bottom - bottom)}px past the bottom`);
    if (floating && r.bottom > navTop + 0.5 && e.getBoundingClientRect().top < navTop) bad.push(`${Math.round(r.bottom - navTop)}px over the bottom bar`);
    // a layer opened from inside a dialog keeps within the dialog's sides (2026-12-07: the compare dialog's section picker ran past it)
    const dlg = floating && [...document.querySelectorAll('.mb-dialog')].filter(vis).pop();
    if (dlg) { const d = dlg.getBoundingClientRect(); if (r.left < d.left - 0.5) bad.push(`${Math.round(d.left - r.left)}px past its dialog's left`); if (r.right > d.right + 0.5) bad.push(`${Math.round(r.right - d.right)}px past its dialog's right`); }
    out.push({ name, bad, box: [r.left, r.top, r.right, r.bottom].map(Math.round) });
  }
  return out;
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const findings = [];
let checked = 0;
for (const size of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, locale: 'fa-IR', ...(size.touch ? { isMobile: true, hasTouch: true } : {}) });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  const mobile = size.width < 768;
  const record = async (where) => {
    const ls = await page.evaluate(layers);
    for (const l of ls) { checked++; if (l.bad.length) findings.push(`[${size.name}] ${where}: ${l.name} ${l.bad.join(', ')} ${JSON.stringify(l.box)}`); }
    if (SHOTS && ls.length) await page.screenshot({ path: join(SHOTS, `${size.name}-${checked}.png`) });
    return ls.length;
  };
  const closeAll = async (keepDialog = false) => {
    const sel = keepDialog ? '[role=menu], .is-portal' : '[role=menu], .is-portal, .mb-dialog';
    for (let i = 0; i < 3 && (await page.evaluate((sel) => !!document.querySelector(sel), sel)); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(250); }
  };
  const nav = async (label) => {
    const l = page.locator(mobile ? `nav[aria-label="منوی پایینی موبایل"] button:has-text("${label}")` : `nav[aria-label="بخش‌های اصلی نرم‌افزار"] button:has-text("${label}")`);
    if (!(await l.count())) return false;
    await l.first().evaluate((n) => n.click()); await page.waitForTimeout(900); return true;
  };
  const view = async (name) => { const r = page.locator('[role=radio]').filter({ hasText: new RegExp(`^${name}$`) }).first(); if (!(await r.count())) return false; await r.evaluate((n) => n.click()); await page.waitForTimeout(1200); return true; };
  /** every button on screen that says it opens a menu, a listbox or a dialog of its own */
  const triggers = async (where, inDialog = false) => {
    const scope = inDialog ? '.mb-dialog [aria-haspopup]:visible' : '[aria-haspopup]:visible';
    const n = await page.locator(scope).count();
    for (let i = 0; i < n; i++) {
      const t = page.locator(scope).nth(i);
      if (!(await t.count())) break;
      const label = ((await t.getAttribute('aria-label')) || (await t.innerText().catch(() => '')) || '?').trim().slice(0, 30);
      if (await t.evaluate((e) => !!e.closest('[inert]') || e.getAttribute('aria-disabled') === 'true' || e.disabled)) continue;
      await t.evaluate((e) => e.scrollIntoView({ block: 'nearest' }));
      await t.click({ timeout: 2000 }).catch(() => t.evaluate((e) => e.click()));
      await page.waitForTimeout(450);
      await record(`${where} ⟶ «${label}»`);
      await closeAll(inDialog);
    }
  };
  const hold = async (x, y) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await page.waitForTimeout(700);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(400);
  };
  /** every card in view: held (touch) or opened with the secondary button (mouse) — corners and edges included */
  const cards = async (where) => {
    // where a card is now (closing a menu gives the focus back to its card, and the board may move to show it): measured before each hold
    const pointOf = (id) => page.evaluate((id) => {
      const s = document.querySelector('[data-testid=canvas-stage]').getBoundingClientRect();
      const e = document.querySelector(`[data-testid=canvas-stage] [data-item-id="${CSS.escape(id)}"]`);
      if (!e) return null;
      const r = e.getBoundingClientRect();
      const x = Math.min(Math.max(r.left + r.width / 2, s.left + 4), s.right - 4), y = Math.min(Math.max(r.top + r.height / 2, s.top + 4), s.bottom - 4);
      const at = document.elementFromPoint(x, y);
      // a card's own button (link) is a tap, not a hold; a card under another layer is not in reach
      return at?.closest('[data-item-id]')?.getAttribute('data-item-id') === id && !at.closest('button') ? { x, y } : null;
    }, id);
    const ids = await page.locator('[data-testid=canvas-stage] [data-item-id]').evaluateAll((els) => els.map((e) => e.dataset.itemId));
    let held = 0;
    for (const id of ids) {
      if (held >= 8) break;
      const p = await pointOf(id);
      if (!p) continue;
      held++;
      if (size.touch) await hold(p.x, p.y); else { await page.mouse.click(p.x, p.y, { button: 'right' }); await page.waitForTimeout(300); }
      const n = await page.evaluate(() => document.querySelectorAll('[data-testid=context-menu]').length);
      if (!n) { findings.push(`[${size.name}] ${where}: card ${id} at ${Math.round(p.x)},${Math.round(p.y)} opened no menu`); if (SHOTS) await page.screenshot({ path: join(SHOTS, `${size.name}-nomenu-${id.replace(/\W/g, '_')}.png`) }); }
      await record(`${where} card ${id}`);
      await closeAll();
    }
  };

  await triggers('home');
  // the compare dialog («همهٔ تغییرهای مبنا» under Home's «آخرین تغییرهای مبنا», then «مقایسهٔ مبنا»): a picker under a field as wide as the dialog, «کجا؟»
  const cmp = page.getByRole('main').getByRole('button', { name: 'همهٔ تغییرهای مبنا', exact: true }).locator('visible=true').first();
  if (await cmp.count()) {
    await cmp.evaluate((e) => e.scrollIntoView({ block: 'center' })); await cmp.click(); await page.waitForTimeout(800); await record('all changes');
    await page.getByRole('dialog').getByRole('button', { name: 'مقایسهٔ مبنا', exact: true }).click(); await page.waitForTimeout(800);
    await record('compare dialog'); await triggers('compare dialog', true); await closeAll();
  } else findings.push(`[${size.name}] Home shows no «همهٔ تغییرهای مبنا» to open the compare dialog from`);
  if (await nav('فکر')) { await triggers('thinking'); if (await view('بوم')) { await cards('thinking canvas'); await triggers('thinking canvas'); } }
  if (await nav('مبنا')) { await triggers('truth'); if (await view('نمای کلی')) { await cards('truth overview'); await triggers('truth overview'); } }
  if (await nav('خروجی‌ها')) await triggers('outputs');
  // the add dialog from the bottom bar / header
  const add = page.getByRole('button', { name: 'افزودن', exact: true }).locator('visible=true').first();
  if (await add.count()) { await add.click(); await page.waitForTimeout(700); await record('add'); await triggers('add dialog'); await closeAll(); }
  await ctx.close();
}
await browser.close();
console.log(`${checked} open layers measured at ${SIZES.map((s) => s.name).join(', ')}`);
for (const f of findings) console.log('✗', f);
if (findings.length) { console.log(`${findings.length} finding(s)`); process.exit(1); }
console.log('✓ every layer inside the window');
process.exit(0);
