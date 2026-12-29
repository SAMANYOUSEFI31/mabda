/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// first: .env must be read before any module reads process.env (the database path is read at import)
import 'dotenv/config';
import { messageOf } from './server/diagnostics.ts';
import { scrubName } from './src/core/scrub.ts';
import express from 'express';
import compression from 'compression';
import fs from 'node:fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApp, proxyHopsFrom } from './server/app.ts';
import { DEFAULT_DB_PATH, databaseUrl, openDatabase } from './server/db/database.ts';
import { resolveAuthMode } from './server/auth/http.ts';
import { signInOptionsFromEnv } from './server/auth/signin.ts';
import { smsFromEnv } from './server/auth/sms.ts';
import { rescueAtStart } from './server/rescueCutNotes.ts';
import { backupDirFor, scheduleDailyBackups } from './server/backup.ts';
import { restoreIfAsked, restoreIntoIfAsked, restoreNote, restoresIntoOpenDatabase } from './server/restore.ts';
import { isDevelopment, missingBuild } from './server/runMode.ts';
import { readBuildInfo } from './server/buildInfo.ts';
import { decommissionLegacyByok } from './server/ai/decommission.ts';


const removedLegacyCredentials = decommissionLegacyByok();
if (removedLegacyCredentials) console.info('[ai] removed retired personal-key vault files');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

// sign-in: outside development the server refuses to start without MABDA_OWNER_CODE (docs/current/operations/deploy.md)
const auth = resolveAuthMode(process.env);
if ('fatal' in auth) { console.error(`[auth] ${auth.fatal}`); process.exit(1); }

const isDev = isDevelopment();
const distPath = path.resolve(__dirname, 'dist');
const noBuild = isDev ? null : missingBuild(distPath);
if (noBuild) { console.error(`[server] ${noBuild}`); process.exit(1); }

// which engine holds the data is one setting: DATABASE_URL = Postgres, otherwise SQLite on the disk (server/db/database.ts)
const onPostgres = !!databaseUrl();
const restoreAfterOpen = restoresIntoOpenDatabase(process.env, onPostgres);

// SQLite: a .sqlite backup named in MABDA_RESTORE_FROM replaces the database file once, before it is opened
if (!restoreAfterOpen) {
  const restore = await restoreIfAsked(DEFAULT_DB_PATH);
  if (restore.error) { console.error(`[backup] ${restore.error}`); process.exit(1); }
  if (restore.restored) console.log(`[backup] restored the database from ${restore.restored}${restoreNote(restore)}`);
}

const db = openDatabase();
console.log(`[db] ${db.dialect === 'postgres' ? 'Postgres (DATABASE_URL)' : `SQLite (${DEFAULT_DB_PATH})`}`);

// otherwise the same setting loads a dump — or, on Postgres, an old SQLite file (the move) — once, into the open database
if (restoreAfterOpen) {
  const restore = await restoreIntoIfAsked(db);
  if (restore.error) { console.error(`[backup] ${restore.error}`); process.exit(1); }
  if (restore.restored) console.log(`[backup] restored ${restore.rows} rows from ${restore.restored}${restoreNote(restore)}`);
}

const backupDir = backupDirFor(DEFAULT_DB_PATH);
let stopBackups = () => {};
// first what the oldest backups still hold (server/rescueCutNotes.ts, temporary), then today's backup, which drops the oldest
let stopping = false;
if (!isDev || process.env.MABDA_BACKUP_DIR) void rescueAtStart(db, backupDir).then(() => { if (!stopping) stopBackups = scheduleDailyBackups(db, backupDir); });
const publicOrigin = process.env.MABDA_PUBLIC_URL?.trim() || undefined;
const { app, aiSessions, errors } = createApp(db, { auth, build: isDev ? {} : readBuildInfo(distPath), backupDir, publicOrigin, proxyHops: proxyHopsFrom(process.env.MABDA_PROXY_HOPS), signIn: signInOptionsFromEnv(process.env, smsFromEnv(process.env)) });
console.log(`[auth] ${auth.mode === 'invite' ? `sign-in on: invite links + phone and password (sign-up ${signInOptionsFromEnv(process.env).signup ? 'open' : 'closed'}, SMS ${smsFromEnv(process.env) ? 'on' : 'off'})` : 'local mode: one person on this computer'}`);

/** At start-up, verify the configured model ids against the managed key's model list. Never guesses. */
async function verifyManagedModels() {
  if (!aiSessions.managedEnabled) {
    console.log('[ai] managed AI is OFF (MABDA_MANAGED_AI). Platform AI requests are disabled.');
    return;
  }
  if (!aiSessions.managedKeyValid) {
    console.warn('[ai] MABDA_MANAGED_AI is on but GEMINI_API_KEY is missing/invalid.');
    return;
  }
  try {
    const s = await aiSessions.resolve('__startup__');
    for (const t of ['cheap', 'balanced', 'frontier'] as const) console.log(`[ai] ${t} -> ${s.modelFor(t)} (${s.verification.verified[t] ? 'verified' : 'UNVERIFIED'})`);
    for (const w of s.verification.warnings) console.warn(`[ai] warning: ${w}`);
  } catch (e) {
    console.warn('[ai] could not verify models:', (e as Error).message);
  }
}

// A fault outside any request (a timer, a promise nobody waited on) used to print a stack, or end the process, and reach nobody.
// Now it is one line in the host's log and a report the owner sees in «افراد آزمون», like a fault inside a request. An uncaught
// exception still ends the process (Node's own advice: its state is unknown) and the host starts it again.
const reportFault = (kind: string, err: unknown) => {
  const e = err as { name?: string; code?: unknown; message?: string; stack?: string };
  console.error(`[${kind}] ${scrubName(e?.name)}: ${messageOf(e ?? {})}`);
  try { errors.record('server', 'server', { name: e?.name, code: e?.code, message: e?.message, stack: e?.stack, path: `/${kind}` }); } catch { /* the database may be the fault */ }
};
process.on('unhandledRejection', (err) => reportFault('unhandled-rejection', err));
process.on('uncaughtException', (err) => { reportFault('uncaught-exception', err); process.exit(1); });

// Development mode with Vite middlewares OR Production static serving
async function startServer() {
  if (isDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // caching (docs/current/operations/deploy.md «به‌روزرسانی»): a page or the service worker is always asked of the server again (no-cache = revalidate,
    // so a new deploy is seen on the next open); built files carry their content hash in the name, so they never change and are
    // kept for a year. Old hashed names simply stop being referenced.
    // gzip for the page and the built files only (the API routes above are untouched): the build is ~1.4 MB of script, and a phone on a
    // slow network waited for all of it uncompressed (scripts/measure-startup.mjs). A host that compresses in front already sends `Content-Encoding`.
    app.use(compression());
    const noCache = (res: express.Response) => res.setHeader('Cache-Control', 'no-cache');
    app.use(express.static(distPath, {
      index: false,
      setHeaders: (res, file) => {
        if (file.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        else if (file.endsWith('.html') || file.endsWith('sw.js') || file.endsWith('.webmanifest')) noCache(res);
      },
    }));
    // a built file of an older deploy is gone: say so (404) instead of answering with the page, so the app sees a failed load and
    // picks up the new build (src/services/freshBuild.ts) rather than trying to run HTML as a script
    app.use('/assets', (_req, res) => { res.status(404).end(); });
    const rawHtml = fs.readFileSync(path.resolve(distPath, 'index.html'), 'utf8');
    app.get('*', (req, res) => {
      noCache(res);
      const proto = req.secure || req.get('x-forwarded-proto') === 'https' ? 'https' : req.protocol;
      // a header is the sender's text: only a plain host name (and port) may reach the page, never quotes or markup
      const rawHost = (req.get('x-forwarded-host') ?? req.get('host') ?? '').split(',')[0].trim();
      const host = /^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : '';
      const origin = (publicOrigin ?? (host ? `${proto}://${host}` : '')).replace(/\/+$/, '');
      const html = origin ? rawHtml.replaceAll('content="/og-image.png"', `content="${origin}/og-image.png"`) : rawHtml;
      res.type('html').send(html);
    });
  }

  await verifyManagedModels();
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Mabda server is running at http://0.0.0.0:${PORT} [mode: ${isDev ? 'dev' : 'prod'}]`);
  });

  // A host (Render, Liara, Docker…) stops the old process with SIGTERM on every deploy and restart. Stop taking new
  // requests, let the ones in flight finish, then close the database (SQLite writes its WAL back; the Postgres worker
  // ends its connection). A request that hangs does not hold the deploy: after 10 s the process exits anyway.
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`[server] ${signal}: finishing open requests, then closing the database`);
    stopBackups();
    const done = (code: number) => { try { db.close(); } catch (e) { console.error('[db] close failed:', (e as Error).message); } process.exit(code); };
    setTimeout(() => { console.warn('[server] requests still open after 10 s; closing anyway'); done(1); }, 10_000).unref();
    server.close(() => done(0));
    server.closeIdleConnections?.();
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

startServer();
