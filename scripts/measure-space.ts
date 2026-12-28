/**
 * How long one request takes as a space grows, on either engine: `npx tsx scripts/measure-space.ts 1000 50 3000` (items, outputs, changes).
 * With `DATABASE_URL` it runs on Postgres, in a schema of its own that it drops at the end; without it, on SQLite in memory. The numbers in
 * docs/current/engineering/system-design.md come from here. The server is one process that answers one request at a time, so the time
 * printed is also how long everyone else waits.
 */
import type { AddressInfo } from 'node:net';
import { createApp } from '../server/app';
import { migrate } from '../server/db/migrations';
import { PostgresDatabase, postgresRoundTrips } from '../server/db/sql/postgres';
import { SqliteDatabase } from '../server/db/sql/sqlite';
import { LIMITS } from '../src/core/limits';

const [items = 1000, outputs = 50, changes = 3000] = process.argv.slice(2).map(Number);
if (items < 40 || items > LIMITS.maxObjects) throw new Error(`items: 40 to ${LIMITS.maxObjects}`);
const url = process.env.DATABASE_URL;
const schema = `measure_${process.pid}`;
const pg = url ? new PostgresDatabase(url, { schema }) : null;
const db = pg ?? SqliteDatabase.open(':memory:');
const runs = 5;

try {
  migrate(db);
  const { app, repo } = createApp(db);
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  let bytes = 0;
  const call = async (method: string, path: string, body?: unknown) => {
    // no kept connection: the process is busy for seconds in a large space, and a reused one may be closed meanwhile
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-mabda-kinds': '9', connection: 'close' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text.slice(0, 200)}`);
    bytes = Buffer.byteLength(text);
    return JSON.parse(text);
  };

  await call('POST', '/bootstrap', {});
  const { user_id: userId } = db.prepare('SELECT user_id FROM workspaces LIMIT 1').get() as { user_id: string };
  const s = { userId, workspaceId: 'ws_measure' }, space = `/workspaces/${s.workspaceId}`;
  await call('PUT', space, { id: s.workspaceId, name: 'سنجش', purpose: 'work', createdAt: new Date().toISOString() });
  const nodeId: string = (await call('GET', `${space}/state`)).nodes[0].id;
  const text = 'این یک متن نمونه برای سنجش است. '.repeat(10);
  const ids: string[] = [];
  repo.transaction(() => {
    for (let i = 0; i < items; i++) ids.push(repo.createObject(s, { type: i % 9 ? 'Fact' : 'Constraint', provenance: 'User Input', title: `مورد ${i}`, content: text + i, nodeId }).id);
    for (let i = 0; i < changes; i++) repo.recordChange(s, { objectId: ids[i % items], fromVersion: 1, toVersion: 1, kind: 'edited', before: { title: 'الف' }, after: { title: 'ب' } });
    for (let i = 1; i < items; i += 3) repo.importRelationship(s, { id: `rel_measure_${i}`, sourceId: ids[i], targetId: ids[i - 1], type: 'depends_on', createdAt: new Date().toISOString() });
    for (let i = 0; i < outputs; i++) repo.saveDeliverable(s, { id: `out_measure_${i}`, title: `خروجی ${i}`, content: text.repeat(20), createdAt: new Date().toISOString(), usedContext: ids.slice(i, i + 20).map((id) => ({ id, version: 1 })) } as Parameters<typeof repo.saveDeliverable>[1]);
  });

  let n = 0;
  const measure = async (name: string, act: () => Promise<unknown>) => {
    const times: number[] = [];
    let trips = 0;
    for (let i = 0; i < runs; i++) {
      const before = postgresRoundTrips(), at = performance.now();
      await act();
      times.push(performance.now() - at);
      trips = postgresRoundTrips() - before;
    }
    const median = times.sort((a, b) => a - b)[Math.floor(runs / 2)];
    console.log(`${name.padEnd(16)} ${median.toFixed(0).padStart(6)} ms${pg ? `  ${trips} round trips` : ''}  ${(bytes / 1024).toFixed(0)} KB`);
  };
  console.log(`${pg ? 'Postgres' : 'SQLite'}: ${items} items, ${outputs} outputs, ${changes} changes; median of ${runs}`);
  await measure('open the space', () => call('GET', `${space}/state`));
  await measure('edit an item', () => call('PATCH', `${space}/objects/${ids[5]}`, { content: `متن ${n++}` }));
  await measure('add an item', () => call('POST', `${space}/objects`, { type: 'Fact', provenance: 'User Input', title: `تازه ${n++}`, content: 'متن', nodeId }));
  await measure('add a thought', () => call('POST', `${space}/notes`, { nodeId, content: `ایده: ${n++}` }));
  await measure('label 20 items', () => call('POST', `${space}/objects/arrange`, { items: ids.slice(10, 30).map((id) => ({ id, facets: [`برچسب ${n++}`] })) }));
  server.close();
} finally {
  if (pg) pg.exec(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  db.close();
}
process.exit(0);
