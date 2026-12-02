/**
 * Does a burst of sign-ins hold up everything else? N password checks at once (wrong passwords), while one small file is read.
 * Run: `N=20 npx tsx scripts/measure-scrypt.ts`. 2026-12-02, cloud container, before the cap (4 at once = the whole libuv pool):
 * N=20 → the file read waited 1042 ms, RSS peak 209 MB; N=40 → 2094 ms. After (SCRYPT_AT_ONCE=2): N=20 → 1 ms, peak 142 MB (the 20
 * checks take 2.3 s instead of 1.2 s); N=40 → 5 ms. Memory never grew with N even before: the pool itself was the cap.
 */
import { hashPassword, verifyPassword } from '../server/auth/password.ts';
import fs from 'node:fs/promises';
const h = await hashPassword('correct horse battery');
let peak = 0; const iv = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 5);
const base = process.memoryUsage().rss;
const N = Number(process.env.N ?? 20);
const t0 = Date.now();
let fsWait = 0;
const fsProbe = (async () => { const t = Date.now(); await fs.readFile('package.json'); fsWait = Date.now() - t; })();
await Promise.all([fsProbe, ...Array.from({ length: N }, () => verifyPassword('wrong password x', h))]);
const t1 = Date.now();
const one = Date.now(); await verifyPassword('x', h); const oneMs = Date.now() - one;
clearInterval(iv);
console.log({ N, totalMs: t1 - t0, oneMs, rssBaseMB: Math.round(base/1e6), rssPeakMB: Math.round(peak/1e6), fsReadWaitedMs: fsWait, threadpool: process.env.UV_THREADPOOL_SIZE ?? 4 });
