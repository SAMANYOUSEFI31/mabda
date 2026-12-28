import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp } from './app.ts';
import { BUILD_FILE, readBuildInfo } from './buildInfo.ts';
import { openDatabase } from './db/database.ts';
import { SpeedLog } from './speed.ts';
import { commitOf } from '../scripts/buildInfo.ts';

const SHA = 'a'.repeat(40);

test('a kind of request is named only when it was slow, with how often and how long', () => {
  const said: string[] = [];
  const log = new SpeedLog(() => new Date('2026-12-28T10:00:00Z'), (l) => said.push(l));
  for (const ms of [20, 40, 1500]) log.add('PATCH /workspaces/:wid/objects/:id', ms);
  log.add('GET /workspaces', 5);
  assert.deepEqual(log.report(), {
    since: '2026-12-28T10:00:00.000Z', requests: 4, slowMs: 1000,
    slow: [{ name: 'PATCH /workspaces/:wid/objects/:id', count: 3, slow: 1, medianMs: 40, worstMs: 1500 }],
  });
  assert.deepEqual(said, ['[slow] PATCH /workspaces/:wid/objects/:id 1500 ms']);
});

test('what the owner sees holds the build and route templates; no id, title or text of anyone', async () => {
  const { app, repo } = createApp(openDatabase(':memory:'), { build: { commit: SHA } });
  const server = app.listen(0);
  const real = process.hrtime.bigint;
  const warn = console.warn; const said: string[] = [];
  try {
    const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
    const post = async (p: string, body: unknown) => fetch(at + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    // each look at the clock is two seconds later: every request is slow
    let t = 0n; process.hrtime.bigint = () => (t += 2_000_000_000n);
    console.warn = (l: string) => { said.push(l); };
    const now = new Date().toISOString();
    repo.saveWorkspace('local', { id: 'ws_mahram', name: 'فضای محرمانه', createdAt: now, updatedAt: now } as never);
    await post('/workspaces/ws_mahram/notes', { content: 'متن محرمانه' });
    const live = await (await fetch(`${at}/owner/live`)).json() as { build: { commit: string }; speed: { slow: Array<{ name: string }> } };
    assert.equal(live.build.commit, SHA);
    assert.ok(live.speed.slow.some((r) => r.name === 'POST /workspaces/:wid/notes'), JSON.stringify(live));
    for (const text of [JSON.stringify(live), said.join()]) for (const secret of ['محرمانه', 'ws_mahram']) assert.ok(!text.includes(secret), text);
  } finally { process.hrtime.bigint = real; console.warn = warn; server.close(); }
});

test('the commit of a build is read from the folder, or from MABDA_COMMIT, or is not said', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mabda-build-'));
  try {
    assert.equal(commitOf(dir, {}), undefined);
    fs.mkdirSync(path.join(dir, '.git/refs/heads'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.git/HEAD'), 'ref: refs/heads/main\n');
    assert.equal(commitOf(dir, {}), undefined);
    fs.writeFileSync(path.join(dir, '.git/packed-refs'), `# pack-refs\n${SHA} refs/heads/main\n`);
    assert.equal(commitOf(dir, {}), SHA);
    fs.writeFileSync(path.join(dir, '.git/refs/heads/main'), `${'b'.repeat(40)}\n`);
    assert.equal(commitOf(dir, {}), 'b'.repeat(40));
    fs.writeFileSync(path.join(dir, '.git/HEAD'), SHA);
    assert.equal(commitOf(dir, {}), SHA);
    assert.equal(commitOf(dir, { MABDA_COMMIT: '3648fe50' }), '3648fe50');
    assert.deepEqual(readBuildInfo(dir), {});
    fs.writeFileSync(path.join(dir, BUILD_FILE), JSON.stringify({ commit: '<b>', builtAt: 'x' }));
    assert.deepEqual(readBuildInfo(dir), {});
  } finally { fs.rmSync(dir, { recursive: true }); }
});
