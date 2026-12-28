import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDevelopment, missingBuild } from './runMode.ts';
import { createApp } from './app.ts';
import { openDatabase } from './db/database.ts';

test('only the word «development» asks for development; unset, empty and unknown do not', () => {
  assert.equal(isDevelopment({ NODE_ENV: 'development' }), true);
  for (const env of [{}, { NODE_ENV: '' }, { NODE_ENV: 'production' }, { NODE_ENV: 'prod' }, { NODE_ENV: 'test' }]) assert.equal(isDevelopment(env), false, JSON.stringify(env));
});

test('`dev` asks for development and `start` does not', () => {
  const { scripts } = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };
  assert.match(scripts.dev, /^NODE_ENV=development /);
  assert.doesNotMatch(scripts.start, /development/);
});

test('missing built files are named, with what to run', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mabda-dist-'));
  assert.match(missingBuild(dir) ?? '', /bun run build/);
  mkdirSync(join(dir, 'd')); writeFileSync(join(dir, 'd', 'index.html'), '<html>');
  assert.equal(missingBuild(join(dir, 'd')), null);
});

test('the real server with NODE_ENV forgotten never starts open: it stops and says what is missing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mabda-start-'));
  const env = { ...process.env, NODE_ENV: '', MABDA_OWNER_CODE: '', DATABASE_URL: '', PORT: '0', MABDA_DB_PATH: join(dir, 'm.sqlite') };
  const run = spawnSync(process.execPath, ['--import', 'tsx', 'server.ts'], { env, encoding: 'utf8', timeout: 30_000 });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stderr, /MABDA_OWNER_CODE/);
  assert.equal(existsSync(join(dir, 'm.sqlite')), false, 'it stops before the database is touched');
});

test('with NODE_ENV forgotten, a request the server cannot read is answered without the server\'s own paths', async () => {
  const was = process.env.NODE_ENV; delete process.env.NODE_ENV;
  try {
    const { app } = createApp(openDatabase(':memory:'), { auth: { mode: 'local' } });
    const srv = app.listen(0); const { port } = srv.address() as { port: number };
    try {
      const res = await fetch(`http://127.0.0.1:${port}/not-api`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
      assert.doesNotMatch(await res.text(), /node_modules/);
    } finally { srv.close(); }
  } finally { if (was !== undefined) process.env.NODE_ENV = was; }
});
