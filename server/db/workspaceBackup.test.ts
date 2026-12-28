import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteDatabase } from './sql/sqlite.ts';
import { PostgresDatabase } from './sql/postgres.ts';
import type { SqlDatabase } from './sql/types.ts';
import { migrate } from './migrations.ts';
import { Repo } from './repo.ts';
import { applyDemo } from './demo.ts';
import { exportWorkspace, restoreWorkspace, workspaceTables, POINTS, RESTORE_WORKSPACE_CAP, WORDS } from './workspaceBackup.ts';
import type { WorkspaceBackup } from './workspaceBackup.ts';
import { openDatabase } from './database.ts';

const NOW = new Date('2026-11-15T08:00:00Z');

/** a rich workspace: the showcase plus thoughts with revisions, a derived thought, a relation to a thought, the weekly mark */
function rich() {
  const db = openDatabase(':memory:');
  const repo = new Repo(db);
  const ws = applyDemo(repo, 'person_a_0001', NOW);
  const s = { userId: 'person_a_0001', workspaceId: ws.id };
  const t1 = repo.insertThought(s, { nodeId: 'business', kind: 'idea', text: 'ایدهٔ اول برای پشتیبان' });
  repo.reviseThought(s, t1.id, 'ایدهٔ اول، بازنویسی‌شده');
  repo.deriveThought(s, { parentIds: [t1.id], nodeId: 'business', kind: 'question', text: 'سؤالی از دل ایده' });
  repo.setThoughtAbout(s, t1.id, [{ kind: 'object', id: repo.listObjects(s)[0].id }, { kind: 'node', id: 'business' }]);
  repo.markWeeklyReview(s);
  return { db, repo, s };
}

/** every table's rows with the restore's id suffix taken off, sorted: what must be identical after a round trip */
function normalised(b: WorkspaceBackup, suffix = '') {
  const strip = (v: unknown): unknown => (typeof v === 'string' && suffix ? v.split(suffix).join('') : v);
  const out: Record<string, string[]> = {};
  for (const [t, rows] of Object.entries(b.tables)) out[t] = rows.map((r) => JSON.stringify(Object.fromEntries(Object.entries(r).sort().map(([k, v]) => [k, strip(v)])))).sort();
  return out;
}

test('workspace backup: complete by construction (every table of a workspace, from the schema), nothing of another person', () => {
  const { repo, s } = rich();
  const b = exportWorkspace(repo, s, NOW);
  const must = ['context_objects', 'context_object_versions', 'context_changes', 'context_relationships', 'tree_nodes', 'notes', 'thoughts', 'thought_revisions', 'thought_derivations', 'thought_about', 'thought_events', 'canvas_view_items', 'files', 'file_chunks', 'saved_packs', 'metrics', 'measurements', 'deliverables', 'specs'];
  for (const t of must) assert.ok(b.tables[t]?.length, `${t} is in the backup`);
  assert.ok(b.weeklyReview);
  for (const t of Object.keys(b.tables)) assert.ok(workspaceTables(repo).includes(t));
  // another person's showcase is not in it
  applyDemo(repo, 'person_b_0002', NOW);
  const again = exportWorkspace(repo, s, NOW);
  assert.deepEqual(normalised(again), normalised(b));
});

test('workspace backup → restore → backup: the same rows (ids renamed consistently), next to the original or in another account', () => {
  const { repo, s } = rich();
  const b = JSON.parse(JSON.stringify(exportWorkspace(repo, s, NOW))) as WorkspaceBackup; // through JSON, like a downloaded file

  // into another person's account
  const restored = restoreWorkspace(repo, 'person_c_0003', b, NOW);
  assert.match(restored.name, /برگردانده‌شده/);
  const sfx = restored.id.slice(b.workspace.id.length);
  assert.ok(sfx.startsWith('_r'));
  const back = exportWorkspace(repo, { userId: 'person_c_0003', workspaceId: restored.id }, NOW);
  assert.deepEqual(normalised(back, sfx), normalised(b));
  assert.equal(back.weeklyReview, b.weeklyReview);

  // what the app reads is whole: references point inside the restored copy
  const rs = { userId: 'person_c_0003', workspaceId: restored.id };
  const objIds = new Set(repo.listObjects(rs).map((o) => o.id));
  assert.equal(objIds.size, repo.listObjects(s).length);
  assert.ok(repo.listDeliverables(rs).every((d) => d.usedContext.every((u) => objIds.has(u.id))));
  assert.ok(repo.listRelationships(rs).every((r) => objIds.has(r.sourceId) || r.sourceId.startsWith('thought')));
  assert.equal(repo.listThoughts(rs, { includeResolved: true }).length, repo.listThoughts(s, { includeResolved: true }).length);

  // next to the original, in the same account: both stay whole, and removing the original leaves the copy
  const twin = restoreWorkspace(repo, s.userId, b, NOW);
  assert.notEqual(twin.id, s.workspaceId);
  const before = repo.listObjects({ userId: s.userId, workspaceId: twin.id }).length;
  repo.resetWorkspaceData(s);
  assert.equal(repo.listObjects({ userId: s.userId, workspaceId: twin.id }).length, before);
});

test('restore refuses what it cannot bring back whole, and changes nothing', () => {
  const { repo, s } = rich();
  const b = exportWorkspace(repo, s, NOW);
  const count = () => repo.listWorkspaces('person_d_0004').length;
  assert.throws(() => restoreWorkspace(repo, 'person_d_0004', { hello: 1 }, NOW), /پشتیبان/);
  assert.throws(() => restoreWorkspace(repo, 'person_d_0004', { ...b, schemaVersion: 9999 }, NOW), /تازه‌تر/);
  assert.throws(() => restoreWorkspace(repo, 'person_d_0004', { ...b, tables: { ...b.tables, accounts: [{ id: 'x' }] } }, NOW), /ناشناخته/);
  // a broken row: the transaction leaves nothing behind
  assert.throws(() => restoreWorkspace(repo, 'person_d_0004', { ...b, tables: { ...b.tables, notes: [{ id: 'n1' }] } }, NOW));
  assert.equal(count(), 0);
});

test('restore never stops at a plan (plans are frozen): a new person brings back a small-plan workspace several times; only a plain disk guard remains', () => {
  const { repo, s } = rich();
  const b = exportWorkspace(repo, s, NOW);
  const small = { ...b, workspace: { ...b.workspace, planId: 'starter' } };
  // before: the second restore was refused with «سقف فضا این پلن (1 عدد) پر شده است»
  for (let i = 0; i < 3; i++) restoreWorkspace(repo, 'person_e_0005', small, NOW);
  assert.equal(repo.listWorkspaces('person_e_0005').length, 3);
  for (let i = 3; i < RESTORE_WORKSPACE_CAP; i++) restoreWorkspace(repo, 'person_e_0005', small, NOW);
  assert.throws(() => restoreWorkspace(repo, 'person_e_0005', small, NOW), (e: Error) => /۲۰ فضا داری/.test(e.message) && !/بیش از/.test(e.message) && !/پلن/.test(e.message)); // at exactly 20, not «more than 20»
});

test('restore keeps a resolved contradiction resolved: the pair key and its order follow the new ids (LOGIC-05)', () => {
  const { repo, s } = rich();
  const [a, b] = repo.listObjects(s);
  repo.savePairJudgment(s, a, b, { conflict: true, reason: 'تناقض', resolution: 'kept' });
  const backup = JSON.parse(JSON.stringify(exportWorkspace(repo, s, NOW))) as WorkspaceBackup;
  const restored = restoreWorkspace(repo, 'person_e_0005', backup, NOW);
  const rs = { userId: 'person_e_0005', workspaceId: restored.id };
  const sfx = restored.id.slice(backup.workspace.id.length);
  const [ra, rb] = [a.id + sfx, b.id + sfx];
  const judged = repo.listPairJudgments(rs);
  assert.equal(judged.length, 1);
  assert.equal(judged[0].key, ra < rb ? `${ra}|${rb}` : `${rb}|${ra}`);
  assert.equal(judged[0].resolution, 'kept');
  const lo = ra < rb ? a : b; const hi = lo === a ? b : a;
  assert.deepEqual([judged[0].aVersion, judged[0].bVersion], [lo.version, hi.version]);
});

test('the backup file is named after the space in her words, with a plain fallback', async () => {
  const { backupDisposition } = await import('./routes/backup.ts');
  const h = backupDisposition('زندگی من', 'زندگی-من', '2026-11-30');
  assert.match(h, /filename="mabda-space-2026-11-30\.json"/);
  assert.ok(decodeURIComponent(h.split("filename*=UTF-8''")[1]) === 'مبدأ-زندگی من-2026-11-30.json');
  assert.match(backupDisposition('Shop/2', 'shop-2', '2026-11-30'), /filename="mabda-shop-2-2026-11-30\.json"/);
  assert.ok(decodeURIComponent(backupDisposition('a/b"c', undefined, 'd').split("''")[1]) === 'مبدأ-a b c-d.json');
});

test('the text an output had before its latest answer is in the backup, and comes back resting on the restored items (§۱۰۴)', () => {
  const { repo, s } = rich();
  const o = repo.listObjects(s)[0];
  const d = repo.listDeliverables(s)[0];
  repo.saveDeliverable(s, { ...d, previous: { content: 'متن پیش از جواب تازه', usedContext: [{ id: o.id, version: o.version }], createdAt: NOW.toISOString() } });
  const w = restoreWorkspace(repo, 'person_d_0004', JSON.parse(JSON.stringify(exportWorkspace(repo, s, NOW))), NOW);
  const rs = { userId: 'person_d_0004', workspaceId: w.id };
  const p = repo.listDeliverables(rs).find((x) => x.previous)!.previous!;
  assert.equal(p.content, 'متن پیش از جواب تازه');
  assert.ok(repo.listObjects(rs).some((x) => x.id === p.usedContext[0].id));
});

test('«هنوز درست است» on an output is in the backup, about the restored items (§۱۰۹)', () => {
  const { repo, s } = rich();
  const o = repo.listObjects(s)[0];
  const d = repo.listDeliverables(s)[0];
  repo.saveDeliverable(s, { ...d, stillRight: [{ ids: [o.id], state: 'version_changed@9@@' }, { bad: true } as never] });
  assert.equal(repo.getDeliverable(s, d.id)?.stillRight?.length, 1, 'only a well-formed answer is stored');
  const w = restoreWorkspace(repo, 'person_d_0005', JSON.parse(JSON.stringify(exportWorkspace(repo, s, NOW))), NOW);
  const rs = { userId: 'person_d_0005', workspaceId: w.id };
  const k = repo.listDeliverables(rs).find((x) => x.stillRight)!.stillRight![0];
  assert.ok(repo.listObjects(rs).some((x) => x.id === k.ids[0]));
  assert.equal(k.state, 'version_changed@9@@');
});

test('A18 · her words come back letter for letter: a text that is exactly an id, and a text that is JSON', () => {
  const { repo, s } = rich();
  const id = repo.listObjects(s)[0].id, node = repo.listNodes(s)[0].id;
  // spaces, a number too long for JavaScript, a repeated key: all lost when the text is read as JSON and written again
  const json = '{ "سفارش": 12345678901234567890,\n  "a": 1, "a": 2 }';
  const note = repo.createNote(s, node, id), code = repo.createNote(s, node, json);
  const t = repo.insertThought(s, { nodeId: node, kind: 'idea', text: id });
  repo.reviseThought(s, t.id, json);
  const o = repo.createObject(s, { type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: id, content: json, nodeId: node, facets: [id], record: { question: id, options: [{ title: id }] }, source: { kind: 'note', noteId: note.id, quote: id, at: NOW.toISOString() } });
  const d = repo.listDeliverables(s)[0];
  repo.saveDeliverable(s, { ...d, title: id, content: id });
  const w = restoreWorkspace(repo, 'person_f_0006', JSON.parse(JSON.stringify(exportWorkspace(repo, s, NOW))), NOW);
  const rs = { userId: 'person_f_0006', workspaceId: w.id }, sfx = w.id.slice(s.workspaceId.length);
  assert.equal(repo.getNote(rs, note.id + sfx)?.content, id);
  assert.equal(repo.getNote(rs, code.id + sfx)?.content, json);
  assert.equal(repo.getThought(rs, t.id + sfx)?.text, json);
  assert.deepEqual(repo.listThoughtRevisions(rs, t.id + sfx).map((r) => [r.beforeText, r.afterText]), [[id, json]]);
  const back = repo.getObject(rs, o.id + sfx)!;
  assert.deepEqual([back.title, back.content, back.facets, back.record?.question, back.record?.options?.[0].title, back.source?.quote], [id, json, [id], id, id, id]);
  assert.equal(back.source?.noteId, note.id + sfx, 'the pointer beside the words follows the copy');
  const out = repo.getDeliverable(rs, d.id + sfx)!;
  assert.deepEqual([out.title, out.content], [id, id]);
  assert.ok(out.usedContext.length && out.usedContext.every((u) => u.id.endsWith(sfx)));
});

test('A18 · every text column of a space is said to be words or a pointer (a new one is red until it is)', () => {
  const { db, repo } = rich();
  const real: string[] = [], said: string[] = [];
  for (const t of workspaceTables(repo)) {
    for (const c of db.columns(t)) if (c.type === 'TEXT' && c.name !== 'user_id' && c.name !== 'workspace_id') real.push(`${t}.${c.name}`);
    said.push(...[...(WORDS[t] ?? []), ...(POINTS[t] ?? [])].map((c) => `${t}.${c}`));
  }
  assert.deepEqual(said.sort(), real.sort());
  for (const t of [...Object.keys(WORDS), ...Object.keys(POINTS)]) assert.ok(workspaceTables(repo).includes(t), t);
});

test('A19 · the file is one moment: what another server writes while it is read is wholly in it or wholly not', () => {
  const PG = process.env.MABDA_TEST_DATABASE_URL?.trim();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mabda-export-')), schema = `x_${Math.random().toString(36).slice(2, 10)}`;
  // two connections to one database, as while a deploy runs the old and the new server together
  const at = (n: number): SqlDatabase => (PG ? new PostgresDatabase((() => { const u = new URL(PG); u.searchParams.set('application_name', `export_${n}`); return u.toString(); })(), { schema }) : SqliteDatabase.open(path.join(dir, 'm.sqlite')));
  const mine = at(1); migrate(mine); const other = at(2);
  const repo = new Repo(mine), repo2 = new Repo(other), s = { userId: 'u', workspaceId: 'w' };
  repo.saveWorkspace('u', { id: 'w', name: 'فضا', createdAt: NOW.toISOString() } as never);
  const node = repo.listNodes(s)[0].id;
  const prepare = mine.prepare.bind(mine);
  let wrote = false;
  mine.prepare = (sql: string) => {
    if (!wrote && /FROM "context_objects"/.test(sql)) { wrote = true; repo2.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'همان لحظه', content: 'x', nodeId: node }); }
    return prepare(sql);
  };
  const b = exportWorkspace(repo, s, NOW);
  assert.ok(wrote);
  const n = (t: string) => b.tables[t]?.length ?? 0;
  assert.deepEqual([n('context_objects'), n('context_object_versions'), n('context_changes')], [0, 0, 0]);
  mine.close(); other.close();
});
