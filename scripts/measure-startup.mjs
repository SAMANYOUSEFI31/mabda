#!/usr/bin/env node
/**
 * Startup on a throttled phone-class network (default 4G: 1.6 Mbit/s down, 150 ms RTT): when the real navigation shows, when the
 * first page shows, how many bytes and API calls came before, and the order of the API calls. Serves the real production build
 * (`bun run build` first) from the real server in sign-in mode, for two visits:
 *   cold   — first visit, nothing cached, signs in with the link
 *   return — the same device after: cookie and last space known, the build's files cached (they are immutable)
 *   CHROMIUM_PATH=... WIDTHS=390,1280 RUNS=3 MBIT=1.6 RTT=150 node scripts/measure-startup.mjs
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'mabda-start-'));
const CODE = 'mabda-measure-owner-code-0123456789';
const port = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${port}`;
const child = spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, PORT: String(port), MABDA_DB_PATH: join(dir, 's.sqlite'), MABDA_SECRET: 's', NODE_ENV: 'production', MABDA_OWNER_CODE: CODE }, stdio: 'ignore', detached: true });
const stop = () => { try { process.kill(-child.pid); } catch { /* gone */ } };
for (let i = 0; i < 120; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* retry */ } await wait(250); }
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const MBIT = Number(process.env.MBIT ?? 1.6), RTT = Number(process.env.RTT ?? 150);
try {
  for (const width of (process.env.WIDTHS ?? '390,1280').split(',').map(Number)) {
    const mobile = width < 768, res = { cold: { nav: [], page: [], kb: [] }, return: { nav: [], page: [], kb: [] } }, order = {};
    const navSel = mobile ? 'nav[aria-label="منوی پایینی موبایل"] button:has-text("حقیقت")' : '.mb-sidebar__nav button:has-text("حقیقت"), .mb-rail__nav button:has-text("حقیقت")';
    for (let run = 0; run < Number(process.env.RUNS ?? 3); run++) {
      const ctx = await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, locale: 'fa-IR' });
      for (const visit of ['cold', 'return']) {
        const page = await ctx.newPage();
        const cdp = await ctx.newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.setCacheDisabled', { cacheDisabled: visit === 'cold' });
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: RTT, downloadThroughput: (MBIT * 1024 * 1024) / 8, uploadThroughput: (0.75 * 1024 * 1024) / 8 });
        const t0 = Date.now(), calls = []; let bytes = 0, closed = false;
        page.on('request', (r) => { const m = /\/api\/(session(?:\/join)?|bootstrap|workspaces\/[^/]+\/state)/.exec(r.url()); if (m) calls.push(`${m[1].replace(/workspaces\/[^/]+/, 'ws')}@${Date.now() - t0}`); });
        page.on('response', async (r) => { try { const b = await r.body(); if (!closed) bytes += b.length; } catch { /* redirect */ } });
        await page.goto(visit === 'cold' ? `${BASE}/#join=${CODE}` : BASE, { waitUntil: 'commit' });
        await page.locator(navSel).first().waitFor({ state: 'attached', timeout: 120000 }).then(() => res[visit].nav.push(Date.now() - t0));
        await page.getByText(/^خانه: /).first().waitFor({ timeout: 120000 }).then(() => { res[visit].page.push(Date.now() - t0); closed = true; res[visit].kb.push(Math.round(bytes / 1024)); });
        if (run === 0) order[visit] = calls.join(' ');
        await page.close();
      }
      await ctx.close();
    }
    for (const v of ['cold', 'return']) console.log(`[${width}] ${v}: nav ${median(res[v].nav)} ms · page ${median(res[v].page)} ms · ${median(res[v].kb)} KB · ${order[v]}`);
  }
} finally { await browser.close(); stop(); }
