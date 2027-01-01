import { wouldAsk } from '../../src/core/decisionGraph.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { migrate, currentVersion, LATEST_VERSION, MIGRATIONS } from './migrations.ts';
import { Repo, RepoError } from './repo.ts';
import { planNodeRemoval, purgeImpact, purgeObject, removeNode, undoRemoval } from './removal.ts';
import { importLegacy, seedPayload } from './legacy.ts';
import { applyDemo } from './demo.ts';
import { treeOrder } from '../../src/core/nodeTree.ts';
import { effectiveObjects } from '../../src/core/effectiveContext.ts';
import { computeStaleAssets } from '../../src/core/impactEngine.ts';
import type { GeneratedDeliverable, Workspace } from '../../src/types/index.ts';
import { LIMITS } from '../../src/core/limits.ts';
import { openDatabase } from './database.ts';

const U = 'local';
const ws = (id: string): Workspace => ({ id, name: id, slug: id, description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' });
const fresh = () => { const db = openDatabase(':memory:'); const repo = new Repo(db); repo.saveWorkspace(U, ws('w1')); return { db, repo, s: { userId: U, workspaceId: 'w1' } }; };
const del = (id: string, used: Array<[string, number]>): GeneratedDeliverable => ({
  id, workspaceId: 'w1', workstreamId: 'x', deliverableId: 'd', title: `دارایی ${id}`, content: 'm', executionMode: 'auto', usedContext: used.map(([i, version]) => ({ id: i, version })), rebuildCount: 0, createdAt: '2026-02-01T00:00:00Z',
});

test('migrations apply in order, are idempotent, and keep existing rows (v1 → latest)', () => {
  const db = new Database(':memory:');
  assert.deepEqual(migrate(db, 1), [1]);
  assert.equal(currentVersion(db), 1);
  // data written under schema v1 (no version column yet)
  db.prepare('INSERT INTO workspaces (id,user_id,workspace_id,data,created_at) VALUES (?,?,?,?,?)').run('w1', U, 'w1', JSON.stringify(ws('w1')), 'x');
  db.prepare('INSERT INTO context_objects (id,user_id,workspace_id,type,status,provenance,title,content,node_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run('c1', U, 'w1', 'Fact', 'Confirmed', 'User Input', 'عنوان', 'متن', 'business', 't', 't');
  assert.deepEqual(migrate(db), MIGRATIONS.slice(1).map((m) => m.version));
  assert.equal(currentVersion(db), LATEST_VERSION);
  assert.deepEqual(migrate(db), [], 'second run is a no-op');
  const repo = new Repo(db);
  const o = repo.getObject({ userId: U, workspaceId: 'w1' }, 'c1')!;
  assert.equal(o.version, 1, 'pre-existing rows get version 1');
  assert.equal(repo.listVersions({ userId: U, workspaceId: 'w1' }, 'c1').length, 1, 'and a version-1 snapshot');
  for (const t of ['notes', 'files', 'file_chunks', 'file_usage', 'context_object_versions']) {
    assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(t), `${t} exists`);
  }
});

test('Thought backfill preserves notes, stable legacy identity, classification and resolved state, and is idempotent', () => {
  const db = new Database(':memory:');
  migrate(db, 20);
  const notes = [
    { id: 'plain', content: 'یادداشت معمولی بدون فکر' },
    { id: 'duplicates', content: '[ایده] قیمت اشتراک\n[ایده] قیمت اشتراک\n[سؤال] مشتری چه می‌خواهد؟\n[ایده] آیا همین پیشنهاد؟' },
    { id: 'edited', content: '[ایده] قیمت اشتراک ۴۹۰ باشد' },
    { id: 'question', content: 'آیا مشتری حاضر است پول بدهد؟' },
    { id: 'normalized', content: '[ایده] بسته ی ویژه' },
  ];
  const insertNote = db.prepare('INSERT INTO notes (id,user_id,workspace_id,node_id,content,created_at,updated_at) VALUES (?,?,?,?,?,?,?)');
  for (const n of notes) insertNote.run(n.id, U, 'w1', 'business', n.content, '2026-01-01', '2026-01-02');
  const insertObject = db.prepare(`INSERT INTO context_objects
    (id,user_id,workspace_id,type,status,provenance,title,content,node_id,created_at,updated_at,source)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  const source = (noteId: string, lineKey: string, quote: string) => JSON.stringify({ kind: 'note', noteId, lineKey, quote });
  insertObject.run('converted-edited', U, 'w1', 'Fact', 'Proposed', 'User Input', 'قیمت اشتراک', 'قیمت اشتراک ۴۰۰ باشد', 'business', 't', 't',
    source('edited', 'legacy-key', 'قیمت اشتراک ۴۰۰ باشد'));
  insertObject.run('converted-normalized', U, 'w1', 'Fact', 'Proposed', 'User Input', 'بسته', 'بسته‌ی ویژه', 'business', 't', 't',
    source('normalized', 'legacy-key', 'بسته‌ی ویژه'));

  assert.deepEqual(migrate(db), [21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46]);
  const repo = new Repo(db);
  const s = { userId: U, workspaceId: 'w1' };
  const thoughts = repo.listThoughts(s, { includeResolved: true });
  assert.equal(thoughts.filter((t) => t.sourceNoteId === 'plain').length, 0, 'ordinary notes remain Material only');
  assert.equal(thoughts.filter((t) => t.sourceNoteId === 'duplicates' && t.text === 'قیمت اشتراک').length, 2, 'similar repeated lines remain distinct');
  assert.deepEqual(thoughts.filter((t) => t.sourceNoteId === 'duplicates').map((t) => t.kind), ['idea', 'idea', 'question', 'idea'], 'an explicit marker wins over an inferred question mark');
  const edited = thoughts.find((t) => t.sourceNoteId === 'edited')!;
  assert.deepEqual([edited.text, edited.status, edited.resolvedObjectId], ['قیمت اشتراک ۴۹۰ باشد', 'resolved', 'converted-edited']);
  assert.equal(thoughts.find((t) => t.sourceNoteId === 'question')?.kind, 'question', 'terminal Persian question mark is inferred');
  assert.equal(thoughts.find((t) => t.sourceNoteId === 'normalized')?.status, 'resolved', 'Persian hamza and spacing normalization match source quotes');
  for (const n of notes) assert.equal(repo.getNote(s, n.id)?.content, n.content, 'migration leaves original note text intact');
  assert.deepEqual(migrate(db), [], 're-running startup migration does not duplicate Thoughts');
  assert.equal(repo.listThoughts(s, { includeResolved: true }).length, thoughts.length);
  db.close();
});

test('MCP token shutdown revokes active tokens once and preserves historical token records', () => {
  const db = new Database(':memory:');
  migrate(db, 21);
  db.prepare('INSERT INTO mcp_tokens (id,user_id,workspace_id,label,token_hash,last4,created_at,revoked_at) VALUES (?,?,?,?,?,?,?,?)')
    .run('legacy-active', U, 'w1', 'old client', 'hash-active', '1234', 'created', null);
  db.prepare('INSERT INTO mcp_tokens (id,user_id,workspace_id,label,token_hash,last4,created_at,revoked_at) VALUES (?,?,?,?,?,?,?,?)')
    .run('legacy-revoked', U, 'w1', 'revoked client', 'hash-revoked', '5678', 'created', 'already-revoked');
  assert.deepEqual(migrate(db), [22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46]);
  const rows = db.prepare('SELECT id,label,token_hash,last4,created_at,revoked_at FROM mcp_tokens ORDER BY id').all();
  assert.deepEqual(rows.map((r: any) => [r.id, r.label, r.token_hash, r.last4, r.created_at]), [
    ['legacy-active', 'old client', 'hash-active', '1234', 'created'],
    ['legacy-revoked', 'revoked client', 'hash-revoked', '5678', 'created'],
  ]);
  assert.ok((rows[0] as { revoked_at: string }).revoked_at);
  assert.equal((rows[1] as { revoked_at: string }).revoked_at, 'already-revoked');
  assert.deepEqual(migrate(db), []);
  db.close();
});

test('every table carries user_id and workspace_id', () => {
  const { db } = fresh();
  // usage_events is per install and holds only a feature key, a number and a time: it has no workspace (and no data of one).
  // accounts / auth_sessions are sign-in, not content (their column is account_id on purpose: no content sweep touches them);
  // client_errors belongs to a person (user_id) but to no workspace. activity_events (the test record) belongs to a person and
  // names its workspace as space_id on purpose: deleting a workspace keeps the record that it existed (migration 30).
  // auth_codes (one-time SMS codes, migration 35) are sign-in too: keyed by a phone number, before any account exists.
  // done_acts holds random keys of finished acts (migration 43), nothing of what they were about.
  const tables = db.tables().filter((t) => !['schema_migrations', 'kv', 'usage_events', 'accounts', 'auth_sessions', 'auth_codes', 'client_errors', 'activity_events', 'done_acts'].includes(t));
  for (const t of tables) {
    const cols = db.columns(t).map((c) => c.name);
    assert.ok(cols.includes('user_id') && cols.includes('workspace_id'), `${t} lacks user_id/workspace_id`);
  }
});

test('a new workspace gets the 5 nodes of the default start (ordinary, unlocked); data of another user/workspace is invisible', () => {
  const { repo, s } = fresh();
  assert.deepEqual(treeOrder(repo.listNodes(s)), ['business', 'brand', 'content', 'product', 'offer'], 'the starting tree, in tree order');
  assert.equal(repo.listNodes(s).length, 5, 'the starting tree is back'); assert.ok(repo.listNodes(s).every((n) => !('isSystem' in n)), 'no node is locked');
  repo.saveWorkspace(U, ws('w2'));
  const o = repo.createObject(s, { type: 'Fact', provenance: 'User Input', title: 'الف', content: 'ب', nodeId: 'business' });
  assert.equal(repo.listObjects({ userId: U, workspaceId: 'w2' }).length, 0);
  assert.equal(repo.listObjects({ userId: 'someone-else', workspaceId: 'w1' }).length, 0);
  assert.equal(repo.getObject({ userId: U, workspaceId: 'w2' }, o.id), undefined);
});

test('nodes: nothing is locked — rename, move, create, delete (empty or with transfer); the last root stays', () => {
  const { repo, s } = fresh();
  assert.equal(repo.updateNode(s, 'brand', { label: 'هویت برند' }).label, 'هویت برند');
  repo.moveNode(s, 'brand', 'offer'); // a node of the default start moves like any other
  repo.moveNode(s, 'brand', 'business');
  assert.throws(() => repo.deleteNode(s, 'brand'), RepoError, 'brand has a child node: it needs a place to go');
  assert.throws(() => repo.deleteNode(s, 'business', 'brand'), (e) => e instanceof RepoError && /آخرین بخش اصلی/.test(e.message), 'the last root is never deleted: knowledge must live somewhere');
  const a = repo.createNode(s, { parentId: 'content', label: 'کمپین' });
  const b = repo.createNode(s, { parentId: a.id, label: 'اینستاگرام' });
  assert.throws(() => repo.moveNode(s, a.id, b.id), RepoError);
  repo.moveNode(s, a.id, 'offer');
  assert.equal(repo.listNodes(s).find((n) => n.id === a.id)!.parentId, 'offer');
  // not empty → refuse; then transfer
  const o = repo.createObject(s, { type: 'Fact', provenance: 'User Input', title: 'x', content: 'y', nodeId: b.id });
  repo.createNote(s, b.id, 'یادداشت');
  assert.throws(() => repo.deleteNode(s, b.id), RepoError);
  repo.deleteNode(s, b.id, 'brand');
  assert.equal(repo.getObject(s, o.id)!.nodeId, 'brand');
  assert.equal(repo.listNotes(s)[0].nodeId, 'brand');
  assert.ok(!repo.listNodes(s).some((n) => n.id === b.id));
  // a node with children: children move to the target
  const c = repo.createNode(s, { parentId: a.id, label: 'زیر' });
  repo.deleteNode(s, a.id, 'product');
  assert.equal(repo.listNodes(s).find((n) => n.id === c.id)!.parentId, 'product');
  // empty leaf deletes without transfer
  repo.deleteNode(s, c.id);
  assert.ok(!repo.listNodes(s).some((n) => n.id === c.id));
});

test('node removal moves derived Thoughts and undo restores their original nodes in both modes', () => {
  const { repo, s } = fresh();
  const sourceNote = repo.createNote(s, 'business', '[ایده] بررسی قیمت');
  const source = repo.listThoughts(s).find((t) => t.sourceNoteId === sourceNote.id)!;
  const moveNode = repo.createNode(s, { parentId: 'business', label: 'فکر مشتق‌شده برای انتقال' });
  const movedThought = repo.deriveThought(s, { parentIds: [source.id], nodeId: moveNode.id, kind: 'question', text: 'آیا قیمت مانع خرید است؟' }).thought;
  const movePlan = planNodeRemoval(repo, s, moveNode.id, { mode: 'move', transferTo: 'brand' });
  assert.equal(movePlan.counts.thoughts, 1, 'a Thought-only node is not treated as empty');
  assert.equal(movePlan.counts.notes, 0);
  const moved = removeNode(repo, s, moveNode.id, { mode: 'move', transferTo: 'brand' });
  assert.equal(repo.getThought(s, movedThought.id)?.nodeId, 'brand');
  undoRemoval(repo, s, moved.removal.id);
  assert.equal(repo.getThought(s, movedThought.id)?.nodeId, moveNode.id);

  const archiveNode = repo.createNode(s, { parentId: 'business', label: 'فکر مشتق‌شده برای بایگانی' });
  const archivedThought = repo.deriveThought(s, { parentIds: [source.id], nodeId: archiveNode.id, kind: 'idea', text: 'آزمودن پیشنهاد دیگر' }).thought;
  const archivePlan = planNodeRemoval(repo, s, archiveNode.id, { mode: 'archive', transferTo: 'brand' });
  assert.equal(archivePlan.counts.thoughts, 1, 'archive plans include Thoughts across the removed branch');
  const archived = removeNode(repo, s, archiveNode.id, { mode: 'archive', transferTo: 'brand' });
  assert.equal(repo.getThought(s, archivedThought.id)?.nodeId, 'brand');
  undoRemoval(repo, s, archived.removal.id);
  assert.equal(repo.getThought(s, archivedThought.id)?.nodeId, archiveNode.id);
});

test('versions: edits of title/content/type bump the version; status and node moves do not; history is kept', () => {
  const { repo, s } = fresh();
  const o = repo.createObject(s, { type: 'Decision', provenance: 'User Input', title: 'مخاطب اصلی', content: 'فریلنسرها', nodeId: 'business' });
  assert.equal(o.version, 1);
  const v2 = repo.updateObject(s, o.id, { content: 'فریلنسرهای ارشد' }).object;
  assert.equal(v2.version, 2);
  assert.equal(repo.updateObject(s, o.id, { status: 'Needs Review' }).object.version, 2);
  assert.equal(repo.updateObject(s, o.id, { nodeId: 'brand' }).object.version, 2);
  assert.equal(repo.updateObject(s, o.id, { content: 'فریلنسرهای ارشد' }).object.version, 2, 'identical content: no bump');
  assert.equal(repo.updateObject(s, o.id, { title: 'مخاطب هدف' }).object.version, 3);
  assert.deepEqual(repo.listVersions(s, o.id).map((v) => [v.version, v.content]), [[3, 'فریلنسرهای ارشد'], [2, 'فریلنسرهای ارشد'], [1, 'فریلنسرها']]);
});

test('supersede: new object continues the version, relationship supersedes, old one stays (never deleted)', () => {
  const { repo, s } = fresh();
  const o = repo.createObject(s, { type: 'Decision', provenance: 'User Input', title: 'مخاطب', content: 'الف', nodeId: 'business' });
  repo.updateObject(s, o.id, { content: 'ب' }); // v2
  const r = repo.supersedeObject(s, o.id, { type: 'Decision', provenance: 'User Input', title: 'مخاطب', content: 'ج', nodeId: 'business' });
  assert.equal(r.object.version, 3);
  assert.equal(r.previous.status, 'Superseded');
  assert.equal(r.previous.supersededById, r.object.id);
  const rel = repo.listRelationships(s).find((x) => x.type === 'supersedes')!;
  assert.deepEqual([rel.sourceId, rel.targetId], [r.object.id, o.id]);
  assert.throws(() => repo.supersedeObject(s, o.id, { type: 'Fact', provenance: 'User Input', title: 'x', content: 'y', nodeId: 'business' }), RepoError);
  assert.equal(repo.listObjects(s).length, 2);
});

test('impact: changing an object reports the assets that become stale, with the reason; unrelated assets are untouched', () => {
  const { repo, s } = fresh();
  const aud = repo.createObject(s, { type: 'Decision', provenance: 'User Input', title: 'مخاطب اصلی', content: 'الف', nodeId: 'business' });
  const price = repo.createObject(s, { type: 'Constraint', provenance: 'User Input', title: 'قیمت', content: 'ب', nodeId: 'offer' });
  repo.saveDeliverable(s, del('a1', [[aud.id, 1], [price.id, 1]]));
  repo.saveDeliverable(s, del('a2', [[price.id, 1]]));
  repo.saveDeliverable(s, del('a3', []));
  const r = repo.updateObject(s, aud.id, { content: 'ب' });
  assert.equal(r.impact.count, 1);
  assert.equal(r.impact.assets[0].id, 'a1');
  assert.equal(r.impact.assets[0].reasons[0], '«مخاطب اصلی» از نسخهٔ ۱ به ۲ تغییر کرد.');
  // second edit of the same object: a1 is already stale → signature changes (v3) so it is reported again
  assert.equal(repo.updateObject(s, aud.id, { content: 'ج' }).impact.count, 1);
  // status-only change affects nobody
  assert.equal(repo.updateObject(s, aud.id, { status: 'Needs Review' }).impact.count, 0);
  const sup = repo.supersedeObject(s, price.id, { type: 'Constraint', provenance: 'User Input', title: 'قیمت', content: 'د', nodeId: 'offer' });
  assert.equal(sup.impact.count, 2);
  const state = repo.state(s);
  assert.deepEqual(state.stale.map((x) => x.deliverableId).sort(), ['a1', 'a2']);
  assert.deepEqual(computeStaleAssets(state.deliverables, state.objects).map((x) => x.deliverableId).sort(), ['a1', 'a2']);
});

test('impact: a change says which items rest on it and need a look, the same ones before it is made; what waits for their answer is not counted (§۱۲۳)', () => {
  const { repo, s } = fresh();
  const mk = (title: string, status: 'Confirmed' | 'Proposed' = 'Confirmed') => repo.createObject(s, { type: 'Decision', status, provenance: 'User Input', title, content: 'الف', nodeId: 'business' });
  const aud = mk('مخاطب'), channel = mk('کانال'), budget = mk('بودجه'), other = mk('نام');
  repo.setDependencies(s, channel.id, [aud.id]); repo.setDependencies(s, budget.id, [channel.id]);
  // every write in this test is within one millisecond; the engine compares days and hours, so the past is set apart
  repo.db.prepare("UPDATE context_changes SET at = '2026-01-01T00:00:00.000Z' WHERE workspace_id = ?").run(s.workspaceId);
  const ahead = (id: string) => wouldAsk(id, repo.listObjects(s), repo.listRelationships(s), repo.listChanges(s));
  assert.deepEqual(ahead(aud.id), [channel.id]); assert.deepEqual(ahead(other.id), []);
  assert.deepEqual(repo.updateObject(s, other.id, { content: 'ب' }).impact.items, []);
  assert.deepEqual(repo.updateObject(s, aud.id, { content: 'ب' }).impact.items, [{ id: channel.id, title: 'کانال' }]);
  assert.deepEqual(repo.updateObject(s, aud.id, { nodeId: 'offer' }).impact.items, [], 'a move changes no text');
  const past = (at: string) => repo.db.prepare('UPDATE context_changes SET at = ? WHERE workspace_id = ? AND at > ?').run(at, s.workspaceId, at);
  past('2026-01-02T00:00:00.000Z');
  assert.deepEqual(ahead(aud.id), [], 'already «قدیمی»: a second change does not make it so');
  assert.deepEqual(repo.updateObject(s, aud.id, { content: 'پ' }).impact.items, []);
  past('2026-01-03T00:00:00.000Z');
  repo.acceptReview(s, channel.id); past('2026-01-04T00:00:00.000Z');
  assert.deepEqual(ahead(aud.id), [channel.id], 'answered: the next change is news again');
  const by = mk('مخاطب تازه', 'Proposed');
  assert.deepEqual(repo.supersedeBy(s, aud.id, by.id).impact.items.map((x) => x.title), ['کانال'], 'the same for a suggestion that takes its place');
});

test('an object cannot be saved without provenance or into a missing node', () => {
  const { repo, s } = fresh();
  assert.throws(() => repo.createObject(s, { type: 'Fact', provenance: '' as never, title: 'x', content: 'y', nodeId: 'business' }), RepoError);
  assert.throws(() => repo.createObject(s, { type: 'Fact', provenance: 'User Input', title: 'x', content: 'y', nodeId: 'ghost' }), RepoError);
});

test('legacy import is one-time, keeps ids, converts usedContextIds → usedContext, and seeds on first run', () => {
  const db = openDatabase(':memory:'); const repo = new Repo(db);
  const payload = seedPayload();
  const first = importLegacy(repo, U, payload);
  assert.ok(!('skipped' in first) && first.workspaces === 2 && first.objects >= 8);
  assert.deepEqual(importLegacy(repo, U, payload), { skipped: true });
  assert.equal(repo.listWorkspaces(U).length, 2);
  const legacyDel = { ...payload.deliverables![0], usedContext: undefined, usedContextIds: ['ctx_domain', 'ctx_audience'] } as never;
  const db2 = openDatabase(':memory:'); const repo2 = new Repo(db2);
  importLegacy(repo2, U, { ...payload, deliverables: [legacyDel] });
  assert.deepEqual(repo2.listDeliverables({ userId: U, workspaceId: 'ws_studio' })[0].usedContext, [{ id: 'ctx_domain', version: 1 }, { id: 'ctx_audience', version: 1 }]);
  assert.equal(repo2.state({ userId: U, workspaceId: 'ws_studio' }).stale.length, 0, 'imported assets are not falsely stale');
});

test('file usage counters are per workspace and month', () => {
  const { repo, s } = fresh();
  assert.equal(repo.fileUsage(s, '2026-10'), 0);
  assert.equal(repo.addFileUsage(s, '2026-10', 1000), 1000);
  assert.equal(repo.addFileUsage(s, '2026-10', 500), 1500);
  assert.equal(repo.fileUsage(s, '2026-11'), 0);
});

test('fair-use limits: workspaces and active objects are enforced (archived/superseded do not count); the message offers archiving, never a plan', () => {
  const { repo } = fresh();
  for (let i = 2; i <= LIMITS.workspaces; i++) repo.saveWorkspace(U, ws(`w${i}`));
  assert.throws(() => repo.saveWorkspace(U, ws('wx')), (e) => e instanceof RepoError && e.code === 'forbidden' && /بایگانی/.test(e.message) && !/پلن/.test(e.message));
  repo.saveWorkspace(U, { ...ws('w3'), name: 'renamed' }); // updating is fine
  const st = { userId: U, workspaceId: 'w2' };
  assert.equal(repo.objectSlots(st), LIMITS.maxObjects);
  const input = { type: 'Fact' as const, provenance: 'User Input' as const, title: 't', content: 'c', nodeId: 'business' };
  const ins = repo.db.prepare('INSERT INTO context_objects (id,user_id,workspace_id,type,status,provenance,title,content,node_id,created_at,updated_at,version) VALUES (?,?,?,?,?,?,?,?,?,?,?,1)');
  repo.db.transaction(() => { for (let i = 0; i < LIMITS.maxObjects; i++) ins.run(`o${i}`, U, 'w2', 'Fact', 'Confirmed', 'User Input', 't', 'c', 'business', 't', 't'); })();
  assert.equal(repo.objectSlots(st), 0);
  assert.throws(() => repo.createObject(st, input), (e) => e instanceof RepoError && e.code === 'forbidden' && /بایگانی/.test(e.message) && !/پلن|ارتقا/.test(e.message));
  repo.updateObject(st, 'o0', { status: 'Archived' });
  assert.equal(repo.objectSlots(st), 1, 'archiving frees a slot');
  assert.doesNotThrow(() => repo.createObject(st, input));
});

test('fields of the removed subscription model are never stored, whatever a client sends', () => {
  const { repo } = fresh();
  const saved = repo.saveWorkspace(U, { ...ws('w1'), planId: 'max', creditsRemaining: 999 } as unknown as Workspace);
  assert.equal('planId' in saved, false);
  assert.equal('creditsRemaining' in repo.getWorkspace(U, 'w1')!, false);
});

test('slotKey: stored, patchable, inherited by the superseding object; migration 6 is forward-only and keeps old rows', () => {
  const { repo, s } = fresh();
  const o = repo.createObject(s, { type: 'Decision', provenance: 'User Input', title: 'مخاطب', content: 'الف', nodeId: 'business', slotKey: ' target_audience ' });
  assert.equal(o.slotKey, 'target_audience');
  assert.equal(repo.getObject(s, o.id)!.slotKey, 'target_audience');
  const n = repo.supersedeObject(s, o.id, { type: 'Decision', provenance: 'User Input', title: 'مخاطب جدید', content: 'ب', nodeId: 'business' });
  assert.equal(n.object.slotKey, 'target_audience', 'the replacement keeps filling the slot');
  assert.equal(repo.updateObject(s, n.object.id, { slotKey: 'core_problem' }).object.slotKey, 'core_problem');
  assert.equal(repo.updateObject(s, n.object.id, { slotKey: null as never }).object.slotKey, undefined, 'null clears the slot');
  assert.equal(repo.updateObject(s, n.object.id, { slotKey: 'x' }).object.version, n.object.version, 'a slot change is not a content edit');
  // old database (v5) with data → migrate → rows survive, slot empty
  const db = new Database(':memory:');
  migrate(db, 5);
  db.prepare('INSERT INTO workspaces (id,user_id,workspace_id,data,created_at) VALUES (?,?,?,?,?)').run('w1', U, 'w1', JSON.stringify(ws('w1')), 'x');
  db.prepare('INSERT INTO context_objects (id,user_id,workspace_id,type,status,provenance,title,content,node_id,created_at,updated_at,version) VALUES (?,?,?,?,?,?,?,?,?,?,?,1)').run('c1', U, 'w1', 'Fact', 'Confirmed', 'User Input', 'عنوان', 'متن', 'business', 't', 't');
  assert.deepEqual(migrate(db, 6), [6]);
  assert.equal(new Repo(db).getObject({ userId: U, workspaceId: 'w1' }, 'c1')!.slotKey, undefined);
});

test('migration 8: old Asset objects become Fact (provenance, version, history kept); Asset is rejected as a type from now on', () => {
  const db = new Database(':memory:');
  migrate(db, 7);
  db.prepare('INSERT INTO workspaces (id,user_id,workspace_id,data,created_at) VALUES (?,?,?,?,?)').run('w1', U, 'w1', JSON.stringify(ws('w1')), 'x');
  db.prepare('INSERT INTO context_objects (id,user_id,workspace_id,type,status,provenance,title,content,node_id,created_at,updated_at,version) VALUES (?,?,?,?,?,?,?,?,?,?,?,3)').run('a1', U, 'w1', 'Asset', 'Confirmed', 'Asset Derived', 'دارایی: پروفایل', 'متن', 'brand', 't', 't');
  db.prepare('INSERT INTO context_object_versions (object_id,version,user_id,workspace_id,type,title,content,created_at) VALUES (?,?,?,?,?,?,?,?)').run('a1', 3, U, 'w1', 'Asset', 'دارایی: پروفایل', 'متن', 't');
  assert.deepEqual(migrate(db, 8), [8]);
  const repo = new Repo(db);
  const s = { userId: U, workspaceId: 'w1' };
  const o = repo.getObject(s, 'a1')!;
  assert.deepEqual([o.type, o.provenance, o.version, o.status], ['Fact', 'Asset Derived', 3, 'Confirmed']);
  assert.equal(repo.listVersions(s, 'a1')[0].type, 'Fact');
  assert.throws(() => repo.createObject(s, { type: 'Asset' as never, provenance: 'User Input', title: 'x', content: 'y', nodeId: 'business' }), RepoError);
  assert.throws(() => repo.updateObject(s, 'a1', { type: 'Asset' as never }), RepoError);
});

test('every mutation path writes a Change in its transaction: created / edited / status / moved / superseded / resolved / review; actor follows the source', () => {
  const { repo, s } = fresh();
  const kinds = (id: string) => repo.listChanges(s, { objectId: id }).map((c) => c.kind);
  const a = repo.createObject(s, { type: 'Decision', provenance: 'User Input', title: 'قیمت', content: 'پنج', nodeId: 'business' });
  assert.deepEqual(kinds(a.id), ['created']);
  const p = repo.createObject(s, { type: 'Fact', status: 'Proposed', provenance: 'Imported', title: 'پیشنهاد', content: 'x', nodeId: 'business', source: { kind: 'paste', label: 'Claude', at: 't' } });
  const first = repo.listChanges(s, { objectId: p.id })[0];
  assert.deepEqual([first.actor, first.actorLabel, first.kind], ['import', 'Claude', 'imported']);
  const imp = repo.createObject(s, { type: 'Fact', status: 'Proposed', provenance: 'Imported', title: 'حافظه', content: 'x', nodeId: 'business', source: { kind: 'paste', label: 'حافظهٔ ChatGPT', at: 't' } });
  assert.deepEqual(kinds(imp.id), ['imported']);
  assert.throws(() => repo.createObject(s, { type: 'Fact', status: 'Proposed', provenance: 'Imported', title: 'retired', content: 'x', nodeId: 'business', source: { kind: 'mcp', label: 'legacy', at: 't' } }), RepoError);

  repo.updateObject(s, a.id, { content: 'شش' });
  const edit = repo.listChanges(s, { objectId: a.id }).at(-1)!;
  assert.deepEqual([edit.kind, edit.fromVersion, edit.toVersion, edit.before, edit.after], ['edited', 1, 2, { content: 'پنج' }, { content: 'شش' }], 'only the changed field, with versions');
  repo.updateObject(s, a.id, { title: 'قیمت' });
  assert.equal(repo.listChanges(s, { objectId: a.id }).length, 2, 'a no-op patch writes nothing');

  repo.updateObject(s, p.id, { status: 'Confirmed' });
  repo.updateObject(s, imp.id, { status: 'Archived' });
  assert.equal(repo.listChanges(s, { objectId: p.id }).at(-1)!.kind, 'proposal_accepted');
  assert.equal(repo.listChanges(s, { objectId: imp.id }).at(-1)!.kind, 'proposal_rejected');
  repo.updateObject(s, a.id, { status: 'Needs Review', nodeId: 'offer' });
  assert.deepEqual(kinds(a.id).slice(-2), ['status_changed', 'edited'], 'status and move are two separate records');

  const sup = repo.supersedeObject(s, a.id, { type: 'Decision', provenance: 'User Input', title: 'قیمت', content: 'هفت', nodeId: 'business' }, { reason: 'بودجه عوض شد' });
  assert.equal(kinds(a.id).at(-1), 'superseded');
  assert.equal(repo.listChanges(s, { objectId: a.id }).at(-1)!.reason, 'بودجه عوض شد');
  assert.equal(sup.object.content, 'هفت', 'the reason never enters the object text');
  assert.equal(repo.listChanges(s, { objectId: sup.object.id })[0].reason, undefined);

  const b = repo.createObject(s, { type: 'Decision', provenance: 'User Input', title: 'قیمت دیگر', content: 'هشت', nodeId: 'business' });
  repo.supersedeBy(s, b.id, sup.object.id);
  assert.equal(kinds(b.id).at(-1), 'contradiction_resolved');

  const r = repo.acceptReview(s, sup.object.id);
  assert.deepEqual([r.kind, r.actor, r.fromVersion, r.toVersion], ['review_accepted', 'user', sup.object.version, sup.object.version]);
  assert.throws(() => repo.acceptReview(s, 'nope'), RepoError);
  assert.ok(repo.listChanges(s, { since: '2999-01-01T00:00:00Z' }).length === 0, 'since filter');
});

test('migration 9: change log rebuilt from versions; the reason glued to the text moves to the Change (and the text is clean everywhere)', () => {
  const db = new Database(':memory:');
  migrate(db, 8);
  const ins = (id: string, version: number, content: string, status = 'Confirmed') => db.prepare('INSERT INTO context_objects (id,user_id,workspace_id,type,status,provenance,title,content,node_id,created_at,updated_at,version) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(id, U, 'w1', 'Decision', status, 'User Input', 'قیمت', content, 'business', '2026-01-02T00:00:00Z', '2026-01-02T00:00:00Z', version);
  db.prepare('INSERT INTO workspaces (id,user_id,workspace_id,data,created_at) VALUES (?,?,?,?,?)').run('w1', U, 'w1', JSON.stringify(ws('w1')), 'x');
  const snap = (id: string, v: number, content: string, at: string) => db.prepare('INSERT OR REPLACE INTO context_object_versions (object_id,version,user_id,workspace_id,type,title,content,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id, v, U, 'w1', 'Decision', 'قیمت', content, at);
  ins('old', 2, 'پنج', 'Superseded'); snap('old', 1, 'چهار', '2026-01-01T00:00:00Z'); snap('old', 2, 'پنج', '2026-01-02T00:00:00Z');
  ins('new', 3, 'شش\n\n[دلیل جایگزینی: بودجه [سالانه]\nکم شد]'); snap('new', 3, 'شش\n\n[دلیل جایگزینی: بودجه [سالانه]\nکم شد]', '2026-01-03T00:00:00Z');
  db.prepare("INSERT INTO context_relationships (id,user_id,workspace_id,source_id,target_id,type,created_at) VALUES ('r1',?,?,?,?,'supersedes','2026-01-03T00:00:00Z')").run(U, 'w1', 'new', 'old');
  ins('plain', 1, 'متن [دلیل جایگزینی: در وسط] ادامه'); snap('plain', 1, 'متن [دلیل جایگزینی: در وسط] ادامه', '2026-01-04T00:00:00Z');
  ins('arch', 1, 'x', 'Archived'); snap('arch', 1, 'x', '2026-01-01T00:00:00Z');

  assert.deepEqual(migrate(db, 9), [9]);
  const repo = new Repo(db); const s = { userId: U, workspaceId: 'w1' };
  assert.equal(repo.getObject(s, 'new')!.content, 'شش', 'object text is clean');
  assert.equal(repo.listVersions(s, 'new')[0].content, 'شش', 'and so is its history');
  assert.equal(repo.getObject(s, 'plain')!.content, 'متن [دلیل جایگزینی: در وسط] ادامه', 'a bracket in the middle is not a reason');
  const old = repo.listChanges(s, { objectId: 'old' });
  assert.deepEqual(old.map((c) => c.kind), ['created', 'edited', 'superseded']);
  assert.deepEqual([old[1].fromVersion, old[1].toVersion, old[1].before, old[1].after], [1, 2, { content: 'چهار' }, { content: 'پنج' }]);
  assert.equal(old[2].reason, 'بودجه [سالانه]\nکم شد');
  assert.deepEqual([old[2].fromVersion, old[2].toVersion], [2, 3]);
  assert.deepEqual(repo.listChanges(s, { objectId: 'new' }).map((c) => [c.kind, c.reason]), [['created', undefined]], 'the reason sits on the replaced object, not twice');
  assert.deepEqual(repo.listChanges(s, { objectId: 'arch' }).map((c) => c.kind), ['created', 'archived']);
  assert.ok(repo.listChanges(s).every((c) => c.actor === 'system'));
});

test('depends_on: set/validated through the repo, carried over on supersede, and an edited dependency makes the dependent\'s asset stale until reviewed', () => {
  const { repo, s } = fresh();
  const mk = (title: string) => repo.createObject(s, { type: 'Decision', provenance: 'User Input', title, content: title, nodeId: 'business' });
  const budget = mk('بودجه'); const channel = mk('کانال');
  assert.throws(() => repo.setDependencies(s, channel.id, [channel.id]), RepoError, 'no self-dependency');
  assert.throws(() => repo.setDependencies(s, channel.id, ['ghost']), RepoError);
  const r = repo.setDependencies(s, channel.id, [budget.id]);
  assert.deepEqual(r.relationships.filter((x) => x.type === 'depends_on').map((x) => [x.sourceId, x.targetId]), [[channel.id, budget.id]]);
  assert.equal(repo.setDependencies(s, channel.id, [budget.id]).change, undefined, 'same set = no record');
  repo.setDependencies(s, budget.id, [channel.id]); // a cycle is allowed
  repo.setDependencies(s, budget.id, []);

  const del = { id: 'a1', workspaceId: 'w1', workstreamId: 'x', deliverableId: 'd', title: 'برنامه کانال', content: 'm', executionMode: 'auto', usedContext: [{ id: channel.id, version: 1 }], rebuildCount: 0, createdAt: new Date(Date.now() - 60_000).toISOString() } as unknown as GeneratedDeliverable;
  repo.saveDeliverable(s, del);
  assert.deepEqual(repo.computeStale(s).map((x) => x.deliverableId), [], 'fresh');
  const edited = repo.updateObject(s, budget.id, { content: 'بودجهٔ تازه' });
  assert.deepEqual(edited.impact.assets.map((a) => a.id), ['a1'], 'the toast counts the dependency-driven asset too');
  const st = repo.computeStale(s);
  assert.equal(st[0].reasons[0].kind, 'dependency_changed');
  repo.acceptReview(s, channel.id);
  assert.deepEqual(repo.computeStale(s), [], 'review accepted → fresh without any rebuild');

  // superseding the dependency: the dependent follows the replacement, and is flagged
  const sup = repo.supersedeObject(s, budget.id, { type: 'Decision', provenance: 'User Input', title: 'بودجه', content: 'سوم', nodeId: 'business' }, { reason: 'تغییر' });
  assert.ok(repo.dependenciesOf(s, channel.id).includes(sup.object.id), 'the dependent now also rests on the replacement');
  assert.equal(repo.computeStale(s)[0].reasons.some((x) => x.kind === 'dependency_changed'), true);
});

test('showcase workspace: decided by the server only, never counted (workspace allowance, object cap, admin usage); reset deletes all its data and nothing else', () => {
  const db = openDatabase(':memory:');
  const repo = new Repo(db);
  repo.saveWorkspace(U, ws('w1'));
  const demo = applyDemo(repo, U, new Date('2026-03-10T08:00:00Z'));
  assert.equal(demo.isDemo, true);
  // a client cannot claim the flag on a normal workspace, nor drop it from the showcase one
  assert.equal(repo.saveWorkspace(U, { ...ws('w2'), isDemo: true } as Workspace).isDemo, undefined);
  assert.equal(repo.saveWorkspace(U, { ...demo, isDemo: false }).isDemo, true);
  assert.equal(repo.getWorkspace(U, 'w2')!.isDemo, undefined);
  // workstream library: only real library ids survive; the showcase has none of the built-ins; absent = unchanged behaviour
  assert.deepEqual(repo.getWorkspace(U, 'ws_demo')!.enabledSpecIds, []);
  assert.deepEqual(repo.saveWorkspace(U, { ...ws('w2'), enabledSpecIds: ['freelance_profile', 'nope', 'freelance_profile'] }).enabledSpecIds, ['freelance_profile']);
  assert.equal(repo.saveWorkspace(U, { ...ws('w2') }).enabledSpecIds, undefined);
  // the limit only counts real workspaces: fill it next to the showcase, then one more is refused
  for (let i = 3; i <= LIMITS.workspaces; i++) repo.saveWorkspace(U, ws(`w${i}`));
  assert.throws(() => repo.saveWorkspace(U, ws('wx')), RepoError);
  // no object cap, never in the admin usage
  const s = { userId: U, workspaceId: demo.id };
  assert.ok(repo.objectSlots(s) > 100_000);
  repo.addLedger(s, { id: 'l1', workspaceId: demo.id, timestamp: '2026-03-10T09:00:00.000Z', byok: false, estimatedAiCostUsd: 1 } as never);
  assert.ok(!repo.ledgerByWorkspaceForMonth('2026-03').some((r) => r.workspaceId === demo.id));
  // reset: all of the showcase workspace's data goes (and the system nodes come back); other workspaces are untouched
  const other = { userId: U, workspaceId: 'w1' };
  repo.createObject(other, { type: 'Fact', provenance: 'User Input', title: 'x', content: 'y', nodeId: 'business' });
  repo.createObject(s, { type: 'Fact', provenance: 'User Input', title: 'x', content: 'y', nodeId: 'business' });
  repo.createNote(s, 'business', 'n');
  applyDemo(repo, U, new Date('2026-03-10T08:00:00Z'));
  assert.equal(repo.listObjects(other).length, 1);
  assert.ok(!repo.listNotes(s).some((n) => n.content === 'n'), 'the stray note is gone; the showcase notes are back');
  assert.ok(!repo.listObjects(s).some((o) => o.title === 'x'));
  assert.equal(repo.listLedger(s).length, 0);
  assert.ok(['business', 'brand', 'product', 'offer', 'content'].every((id) => repo.listNodes(s).some((n) => n.id === id)), 'the showcase keeps the default start as its base');
});

test('reach / validUntil: migration 11 leaves old rows untouched (type default), values are validated, an edit is a Change and bumps the version', () => {
  const db = new Database(':memory:');
  migrate(db, 10);
  new Repo(db).saveWorkspace(U, ws('w1'));
  db.prepare("INSERT INTO context_objects (id,user_id,workspace_id,type,status,provenance,title,content,node_id,created_at,updated_at,version) VALUES ('c_old',?,?,'Constraint','Confirmed','User Input','خط قرمز قدیمی','x','business','2026-01-01','2026-01-01',1)").run(U, 'w1');
  assert.deepEqual(migrate(db).filter((v) => v === 11), [11]);
  const repo = new Repo(db);
  const s = { userId: U, workspaceId: 'w1' };
  const old = repo.getObject(s, 'c_old')!;
  assert.equal(old.reach, undefined, 'old data has no stored reach → the type default (global for a Constraint)');
  assert.equal(old.validUntil, undefined);
  const c = repo.createObject(s, { type: 'Constraint', provenance: 'User Input', title: 'خط قرمز بخش', content: 'y', nodeId: 'brand', reach: 'position', validUntil: '2026-12-01' });
  assert.deepEqual([c.reach, c.validUntil], ['position', '2026-12-01']);
  assert.equal(repo.createObject(s, { type: 'Fact', provenance: 'User Input', title: 'ت', content: 'z', nodeId: 'brand', reach: 'nonsense' as never, validUntil: 'tomorrow' }).reach, undefined, 'invalid values are dropped');
  const e = repo.updateObject(s, c.id, { reach: 'global' }, { reason: 'برای همه' }).object;
  assert.deepEqual([e.reach, e.version], ['global', 2]);
  const ch = repo.listChanges(s).filter((x) => x.objectId === c.id).at(-1)!;
  assert.deepEqual([ch.kind, ch.after?.reach, ch.before?.reach], ['edited', 'global', 'position']);
  assert.equal(repo.updateObject(s, c.id, { validUntil: null as never }).object.validUntil, undefined, 'null clears the end date');
  assert.equal(repo.updateObject(s, c.id, { title: 'عنوان تازه' }).object.reach, 'global', 'an unrelated edit keeps the scope');
});

test('«معتبر تا» passing makes an output built on the item stale with its own reason; more time takes it away, on the real change log', () => {
  const { repo, s } = fresh();
  const c = repo.createObject(s, { type: 'Fact', provenance: 'User Input', title: 'قیمت تابستان', content: 'y', nodeId: 'brand', validUntil: '2020-01-01' });
  repo.saveDeliverable(s, del('out', [[c.id, c.version]]));
  assert.deepEqual(repo.computeStale(s).map((x) => x.reasons.map((r) => r.kind)), [['expired']]);
  repo.updateObject(s, c.id, { validUntil: '2999-01-01' });
  assert.deepEqual(repo.computeStale(s), [], 'the text it was built on never changed');
  repo.updateObject(s, c.id, { content: 'z' });
  assert.deepEqual(repo.computeStale(s).map((x) => x.reasons.map((r) => r.kind)), [['version_changed']]);
});

test('position overrides: child-node → ancestor-node, a recorded reason, live objects; removal is a Change too', () => {
  const { repo, s } = fresh();
  const parent = repo.createNode(s, { parentId: 'business', label: 'والد' });
  const child = repo.createNode(s, { parentId: parent.id, label: 'فرزند' });
  const sib = repo.createNode(s, { parentId: parent.id, label: 'هم‌سطح' });
  const mk = (nodeId: string, title: string) => repo.createObject(s, { type: 'Decision', provenance: 'User Input', title, content: title, nodeId });
  const rule = mk(parent.id, 'قاعدهٔ والد'), exc = mk(child.id, 'استثنا'), other = mk(sib.id, 'دیگر');
  assert.throws(() => repo.setOverride(s, exc.id, rule.id, {}), (e) => e instanceof RepoError && /دلیل/.test(e.message), 'a reason is required');
  assert.throws(() => repo.setOverride(s, rule.id, exc.id, { reason: 'x' }), RepoError, 'the wrong way round');
  assert.throws(() => repo.setOverride(s, other.id, exc.id, { reason: 'x' }), RepoError, 'siblings');
  assert.throws(() => repo.setOverride(s, exc.id, exc.id, { reason: 'x' }), RepoError, 'itself');
  const r = repo.setOverride(s, exc.id, rule.id, { reason: 'این شاخه جدا کار می‌کند' });
  assert.ok(r.relationships.some((x) => x.type === 'overrides' && x.sourceId === exc.id && x.targetId === rule.id));
  assert.equal(r.change?.reason, 'این شاخه جدا کار می‌کند');
  assert.deepEqual(r.change?.after, { overrides: [rule.id] });
  assert.equal(repo.setOverride(s, exc.id, rule.id, { reason: 'دوباره' }).relationships.filter((x) => x.type === 'overrides').length, 1, 'idempotent');
  repo.removeOverride(s, exc.id, rule.id, { reason: 'برگشت' });
  assert.ok(!repo.listRelationships(s).some((x) => x.type === 'overrides'));
  assert.deepEqual(repo.listChanges(s, { objectId: exc.id }).filter((c) => c.after && 'overrides' in c.after).map((c) => c.after!.overrides), [[rule.id], []]);
});

test('decision record (migration 12 leaves old rows alone); an object is never an assumption any more: asking for one is refused with the way to «فکر» (decisions §۵۸)', () => {
  const db = new Database(':memory:');
  migrate(db, 11);
  new Repo(db).saveWorkspace(U, ws('w1'));
  db.prepare("INSERT INTO context_objects (id,user_id,workspace_id,type,status,provenance,title,content,node_id,created_at,updated_at,version) VALUES ('old',?,?,'Fact','Confirmed','User Input','قدیمی','x','business','2026-01-01','2026-01-01',1)").run(U, 'w1');
  assert.deepEqual(migrate(db).filter((v) => v === 12), [12]);
  const repo = new Repo(db);
  const s = { userId: U, workspaceId: 'w1' };
  const old = repo.getObject(s, 'old')!;
  assert.deepEqual([old.assumption, old.reviewBy, old.record], [undefined, undefined, undefined]);
  assert.throws(() => repo.createObject(s, { type: 'Fact', status: 'Proposed', provenance: 'User Input', title: 'فرض', content: 'پیام‌رسان بهتر است', nodeId: 'business', assumption: true, reviewBy: '2026-09-01' }), /«فکر»/);
  assert.throws(() => repo.updateObject(s, 'old', { assumption: true }), /«فکر»/);
  assert.throws(() => repo.supersedeObject(s, 'old', { type: 'Fact', provenance: 'User Input', title: 'ف', content: 'y', nodeId: 'business', assumption: true }), /«فکر»/);
  assert.equal(repo.listObjects(s).length, 1, 'nothing was written');
  const kept = repo.createObject(s, { type: 'Fact', provenance: 'User Input', title: 'ف۲', content: 'x', nodeId: 'business', reviewBy: '2026-09-01' } as never);
  assert.deepEqual([kept.assumption, kept.reviewBy], [undefined, undefined], 'a review date alone is dropped: a fact has none');
  assert.equal(repo.updateObject(s, kept.id, { assumption: false }).object.version, 1, '«not an assumption» from an old client changes nothing');
  const d = repo.createObject(s, { type: 'Decision', provenance: 'User Input', title: 'قیمت', content: 'ماهانه', nodeId: 'business', record: { question: 'چه قیمتی؟', options: [{ title: 'سالانه', rejectedReason: 'نقدینگی' }, { title: '' }, { title: 'رایگان' }], expectation: 'فروش بیشتر', reviewOn: '2026-10-01' } });
  assert.deepEqual(d.record?.options, [{ title: 'سالانه', rejectedReason: 'نقدینگی' }, { title: 'رایگان' }]);
  assert.equal(repo.createObject(s, { type: 'Fact', provenance: 'User Input', title: 'ف', content: 'x', nodeId: 'business', record: { question: 'x' } } as never).record, undefined, 'a Fact has no record');
  const e2 = repo.updateObject(s, d.id, { record: { question: 'چه قیمتی؟', reviewOn: '2026-11-01' } }).object;
  assert.deepEqual([e2.record?.options, e2.version], [undefined, 2]);
});

test('outcome_noted: a due decision\'s answer is a Change (decisions only, text required); a note\'s ## sections become child nodes with a Change each and the note stays', () => {
  const { repo, s } = fresh();
  const dec = repo.createObject(s, { type: 'Decision', provenance: 'User Input', title: 'تصمیم', content: 'x', nodeId: 'business' });
  const fact = repo.createObject(s, { type: 'Fact', provenance: 'User Input', title: 'ف', content: 'x', nodeId: 'business' });
  assert.throws(() => repo.noteOutcome(s, fact.id, 'نتیجه'), RepoError);
  assert.throws(() => repo.noteOutcome(s, dec.id, '  '), RepoError);
  const c = repo.noteOutcome(s, dec.id, 'فروش ۲۰٪ بیشتر شد', { actor: 'user' });
  assert.deepEqual([c.kind, c.reason], ['outcome_noted', 'فروش ۲۰٪ بیشتر شد']);
  assert.equal(repo.getObject(s, dec.id)!.version, 1, 'a note about the outcome does not change the decision');
  const note = repo.createNote(s, 'business', 'مقدمه\n## قیمت\nمتن یک\n## ارسال\nمتن دو');
  assert.throws(() => repo.nodesFromNote(s, note.id, [{ title: 'فقط یکی', body: '' }]), RepoError);
  const nodes = repo.nodesFromNote(s, note.id, [{ title: 'قیمت', body: 'متن یک' }, { title: 'ارسال', body: 'متن دو' }]);
  assert.deepEqual(nodes.map((n) => [n.label, n.parentId]), [['قیمت', 'business'], ['ارسال', 'business']]);
  assert.equal(repo.getNote(s, note.id)!.content, 'مقدمه\n## قیمت\nمتن یک\n## ارسال\nمتن دو', 'the original text stays');
  assert.deepEqual(repo.listNotes(s).filter((n) => nodes.some((x) => x.id === n.nodeId)).map((n) => n.content).sort(), ['متن دو', 'متن یک']);
  assert.equal(repo.listChanges(s).filter((x) => x.kind === 'node_from_note').length, 0, 'node records are not in the object feed');
  assert.equal(repo.listChanges(s, { includeNodes: true }).filter((x) => x.kind === 'node_from_note').length, 2);
});

// ── metrics («شاخص‌ها»): recorded results, never Context objects ───────────────────────────────────────────────
test('migration 14: metrics and measurements exist, carry user_id / workspace_id, and old data is untouched', () => {
  const db = new Database(':memory:');
  migrate(db, 13);
  db.prepare('INSERT INTO workspaces (id,user_id,workspace_id,data,created_at) VALUES (?,?,?,?,?)').run('w1', U, 'w1', JSON.stringify(ws('w1')), 'x');
  assert.deepEqual(migrate(db, 14), [14]);
  for (const t of ['metrics', 'measurements']) {
    const cols = (db.prepare(`PRAGMA table_info(${t})`).all() as Array<{ name: string }>).map((c) => c.name);
    assert.ok(cols.includes('user_id') && cols.includes('workspace_id'), `${t} is tenant-scoped`);
  }
  assert.equal(new Repo(db).listMetrics({ userId: U, workspaceId: 'w1' }).length, 0);
});

test('a reason is kept only for an edit of CONFIRMED knowledge; a draft edit carries none; the history groups drafts and ends them with the approval', async () => {
  const { repo, s } = fresh();
  const { versionHistory } = await import('../../src/core/versionHistory.ts');
  const o = repo.createObject(s, { type: 'Fact', status: 'Proposed', provenance: 'AI Suggested', title: 'قیمت', content: 'سی', nodeId: 'business' }, { actor: 'user' });
  repo.updateObject(s, o.id, { content: 'چهل' }, { actor: 'user', reason: 'دلیل-پیش‌نویس' });
  repo.updateObject(s, o.id, { content: 'پنجاه' }, { actor: 'user', reason: 'دلیل-دوم' });
  repo.updateObject(s, o.id, { status: 'Confirmed' }, { actor: 'user', reason: 'تأیید با دلیل' });
  repo.updateObject(s, o.id, { content: 'شصت' }, { actor: 'user', reason: 'قیمت بالا رفت' });
  const list = repo.listChanges(s, { objectId: o.id });
  assert.ok(!list.some((c) => c.reason === 'دلیل-پیش‌نویس' || c.reason === 'دلیل-دوم'), 'draft edits record no reason');
  assert.ok(list.some((c) => c.kind === 'proposal_accepted' && c.reason === 'تأیید با دلیل'), 'approving may carry a reason');
  assert.ok(list.some((c) => c.kind === 'edited' && c.reason === 'قیمت بالا رفت'), 'a confirmed edit keeps its reason');
  const h = versionHistory(list);
  assert.deepEqual(h.entries.map((e) => e.type), ['drafts', 'milestone', 'milestone']);
  assert.equal((h.entries[0] as any).count, 3);
  assert.equal(h.lastApproval?.version, 4);
  assert.equal(repo.getObject(s, o.id)!.version, 4, 'the version counter is the same as before');
});

test('migration 15: a saved pack may be a saved «درخواست برای AI» (kind + template); old packs stay plain', () => {
  const db = new Database(':memory:');
  migrate(db, 14);
  db.prepare('INSERT INTO workspaces (id,user_id,workspace_id,data,created_at) VALUES (?,?,?,?,?)').run('w1', U, 'w1', JSON.stringify(ws('w1')), 'x');
  db.prepare("INSERT INTO saved_packs (id,user_id,workspace_id,name,selection,instruction,created_at,updated_at) VALUES ('pk_old',?,?,?,?,?,?,?)").run(U, 'w1', 'قدیمی', JSON.stringify({ nodeIds: [], facets: [], statuses: [], includeAssumptions: true }), '', 'x', 'x');
  assert.deepEqual(migrate(db, 15), [15]);
  const repo = new Repo(db);
  const s = { userId: U, workspaceId: 'w1' };
  assert.equal(repo.getSavedPack(s, 'pk_old')!.kind, undefined);
  const q = repo.saveSavedPack(s, { name: 'ممیزی', kind: 'audit', template: ' طرح را بسنج ', selection: {} });
  assert.deepEqual([q.kind, q.template], ['audit', 'طرح را بسنج']);
  assert.equal(repo.saveSavedPack(s, { id: q.id, name: 'ممیزی', kind: 'zzz', template: 'x', selection: {} }).kind, undefined, 'an unknown kind makes it a plain pack');
});

test('migration 16 + usage counters: a catalog key is counted, anything else is refused, and nothing but key / number / time is stored', () => {
  const db = new Database(':memory:');
  migrate(db, 15);
  assert.deepEqual(migrate(db, 16), [16]);
  const repo = new Repo(db);
  repo.bumpUsage(U, 'view.home'); repo.bumpUsage(U, 'view.home'); repo.bumpUsage(U, 'dialog.record');
  const rows = repo.listUsage(U);
  assert.deepEqual(rows.map((r) => [r.feature, r.count]), [['view.home', 2], ['dialog.record', 1]]);
  for (const bad of ['قیمت اشتراک', 'dm_price2', 'view.nope', '', undefined, { a: 1 }]) assert.throws(() => repo.bumpUsage(U, bad), RepoError, String(bad));
  const cols = (db.prepare('PRAGMA table_info(usage_events)').all() as Array<{ name: string }>).map((c) => c.name);
  assert.deepEqual(cols.sort(), ['count', 'feature', 'last_at', 'user_id'], 'no column could hold user text');
  assert.deepEqual(repo.listUsage('someone-else'), []);
});

test('a metric and its numbers: every write leaves a Change; metric changes stay out of the Context change list', () => {
  const { repo, s } = fresh();
  const m = repo.createMetric(s, { name: ' سفارش   هفتگی ', unit: 'سفارش', direction: 'up', target: 120 });
  assert.deepEqual([m.name, m.unit, m.direction, m.target], ['سفارش هفتگی', 'سفارش', 'up', 120]);
  assert.throws(() => repo.createMetric(s, { name: 'سفارش هفتگی', direction: 'up' }), RepoError, 'duplicate name');
  assert.throws(() => repo.createMetric(s, { name: 'x', direction: 'sideways' }), RepoError);
  assert.throws(() => repo.createMetric(s, { name: '', direction: 'up' }), RepoError);
  const a = repo.addMeasurement(s, { metricId: m.id, value: 100, at: '2026-03-01', note: ' خوب ' });
  assert.deepEqual([a.status, a.source, a.note], ['Confirmed', 'manual', 'خوب']);
  assert.throws(() => repo.addMeasurement(s, { metricId: m.id, value: Number.NaN }), RepoError);
  assert.throws(() => repo.addMeasurement(s, { metricId: m.id, value: 1, at: '2026-02-30' }), RepoError);
  assert.throws(() => repo.addMeasurement(s, { metricId: 'nope', value: 1 }), RepoError);
  repo.updateMetric(s, m.id, { target: 130 });
  repo.removeMeasurement(s, a.id);
  // «واگرد»: the same row comes back (id, date, note, source)
  const back = repo.restoreMeasurement(s, { ...a });
  assert.deepEqual([back.id, back.value, back.at, back.note, back.source, back.status], [a.id, 100, '2026-03-01', 'خوب', 'manual', 'Confirmed']);
  assert.equal(repo.restoreMeasurement(s, { ...a }).id, a.id, 'a second undo does not duplicate it');
  repo.removeMeasurement(s, a.id);
  repo.archiveMetric(s, m.id);
  assert.throws(() => repo.addMeasurement(s, { metricId: m.id, value: 1 }), RepoError, 'an archived metric takes no new numbers');
  const kinds = repo.listChanges(s, { objectId: `metric:${m.id}`, includeNodes: true }).map((c) => c.kind);
  assert.deepEqual(kinds, ['metric_created', 'measurement_added', 'metric_edited', 'measurement_removed', 'measurement_added', 'measurement_removed', 'metric_archived']);
  assert.deepEqual(repo.listChanges(s), [], 'the Context change list (digest, weekly review) does not see metric changes');
  assert.equal(repo.listMetrics(s).length, 1, 'archived, not deleted');
});

test('«پایش» on a truth: a metric points at its object, one live monitor per truth; a number made earlier is linked with its history; migration 32 adds two empty columns and moves nothing', () => {
  const { repo, s } = fresh();
  const fact = repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'وزن من', content: 'وزن صبح، ناشتا.', nodeId: repo.listNodes(s)[0].id });
  const m = repo.createMetric(s, { objectId: fact.id, unit: 'کیلو', direction: 'down', target: 70, cadence: 'week' });
  assert.deepEqual([m.name, m.objectId, m.cadence], ['وزن من', fact.id, 'week'], 'the name comes from the truth');
  assert.throws(() => repo.createMetric(s, { objectId: fact.id, direction: 'up' }), RepoError, 'one live monitor per truth');
  assert.throws(() => repo.createMetric(s, { objectId: 'nope', direction: 'up' }), RepoError, 'an object of this workspace');
  assert.throws(() => repo.createMetric(s, { objectId: fact.id, direction: 'up', cadence: 'day' }), RepoError, 'weekly or monthly only');
  // two truths with the same title in two places can both be monitored (a monitor is known by its truth, not its name)
  const twin = repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'وزن من', content: 'وزن عصر.', nodeId: repo.listNodes(s)[0].id });
  assert.equal(repo.createMetric(s, { objectId: twin.id, direction: 'down' }).objectId, twin.id);
  // a number made before monitoring moved onto truths keeps every value when she links it
  const old = repo.createMetric(s, { name: 'پس‌انداز', unit: 'میلیون', direction: 'up' });
  repo.addMeasurement(s, { metricId: old.id, value: 10, at: '2026-03-01' });
  repo.addMeasurement(s, { metricId: old.id, value: 12, at: '2026-04-01' });
  const saving = repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'پس‌انداز ماهانه', content: 'آنچه آخر هر ماه کنار می‌گذارم.', nodeId: repo.listNodes(s)[0].id });
  const linked = repo.updateMetric(s, old.id, { objectId: saving.id, cadence: 'month' });
  assert.deepEqual([linked.objectId, linked.cadence, linked.name], [saving.id, 'month', 'پس‌انداز']);
  assert.equal(repo.listMeasurements(s, { metricId: old.id }).length, 2, 'its history came with it');
  const edit = repo.listChanges(s, { objectId: `metric:${old.id}`, includeNodes: true }).at(-1)!;
  assert.deepEqual([edit.kind, edit.after?.objectId, edit.after?.cadence], ['metric_edited', saving.id, 'month']);
  repo.archiveMetric(s, m.id);
  assert.throws(() => repo.updateMetric(s, m.id, { cadence: 'month' }), RepoError, 'a stopped monitor is not edited');
  // «واگرد» of «قطع پایش»: the same monitor back on its truth while the truth has no other
  const twinM = repo.listMetrics(s).find((x) => x.objectId === twin.id)!;
  repo.archiveMetric(s, twinM.id);
  const backM = repo.restoreMetric(s, twinM.id);
  assert.deepEqual([!!backM.archived, backM.objectId, backM.cadence], [false, twin.id, twinM.cadence]);
  assert.equal(repo.listChanges(s, { objectId: `metric:${twinM.id}`, includeNodes: true }).at(-1)!.kind, 'metric_restored');
  assert.equal(repo.createMetric(s, { objectId: fact.id, direction: 'down' }).objectId, fact.id, 'after «قطع پایش» the truth can be monitored again');
  // the truth got a new monitor meanwhile: the old one comes back unlinked («وصل کردن»), never a second monitor on one truth
  const late = repo.restoreMetric(s, m.id);
  assert.deepEqual([!!late.archived, late.objectId ?? null], [false, null]);
  assert.equal(repo.listMetrics(s).filter((x) => !x.archived && x.objectId === fact.id).length, 1);
  const cols = repo.db.columns('metrics').map((c) => c.name);
  assert.ok(cols.includes('object_id') && cols.includes('cadence'));
});

test('«پایش» follows its truth: «جایگزین کن» carries the monitor with every number; a new number makes only the output that carried it stale; erasing the truth for good erases the monitor, its numbers and every trace of its name', () => {
  const { repo, s } = fresh();
  const node = repo.listNodes(s)[0].id;
  const fact = repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'صندوق محرمانه', content: 'حساب جدا.', nodeId: node });
  const m = repo.createMetric(s, { objectId: fact.id, unit: 'میلیون تومان', direction: 'up', cadence: 'month' });
  const first = repo.addMeasurement(s, { metricId: m.id, value: 45, at: '2026-09-01' });
  // replaced: the monitor, its numbers and its cadence go to the new truth (no reminder is lost, nothing waits in «وصل کردن»)
  const { object: next } = repo.supersedeObject(s, fact.id, { type: 'Fact', provenance: 'User Input', title: 'صندوق محرمانهٔ تازه', content: 'حساب جدا در بانک دیگر.', nodeId: node });
  const moved = repo.getMetric(s, m.id)!;
  assert.deepEqual([moved.objectId, moved.cadence, moved.name], [next.id, 'month', 'صندوق محرمانهٔ تازه']);
  assert.equal(repo.listMeasurements(s, { metricId: m.id }).length, 1);
  // replaced by a truth that cannot carry a monitor (a decision): left unlinked, for «وصل کردن», never lost
  const other = repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'وزن', content: 'صبح.', nodeId: node });
  const w = repo.createMetric(s, { objectId: other.id, unit: 'کیلو', direction: 'down' });
  repo.supersedeObject(s, other.id, { type: 'Decision', provenance: 'User Input', title: 'وزن را کم می‌کنم', content: 'تا بهار.', nodeId: node });
  assert.equal(repo.getMetric(s, w.id)!.objectId, undefined);
  // two outputs: one carried the number (on its truth's lineage), one did not
  const base = { workspaceId: s.workspaceId, workstreamId: 'x', deliverableId: 'd', content: 'm', executionMode: 'auto', rebuildCount: 0, createdAt: new Date().toISOString() };
  repo.saveDeliverable(s, { ...base, id: 'carried', title: 'گزارش', usedContext: [{ id: next.id, version: next.version, number: { metricId: m.id, measurementId: first.id, value: 45, at: first.at } }] } as unknown as GeneratedDeliverable);
  repo.saveDeliverable(s, { ...base, id: 'plain', title: 'نامه', usedContext: [{ id: next.id, version: next.version }] } as unknown as GeneratedDeliverable);
  assert.deepEqual(repo.computeStale(s), []);
  repo.addMeasurement(s, { metricId: m.id, value: 58, at: '2026-10-01' });
  const stale = repo.computeStale(s);
  assert.deepEqual(stale.map((x) => x.deliverableId), ['carried']);
  assert.equal(stale[0].reasons[0].message, 'عدد «صندوق محرمانهٔ تازه» از ۴۵ میلیون تومان به ۵۸ میلیون تومان رسید.');
  // the REPLACED truth erased for good: the monitor that moved on keeps its numbers, but no longer says the old title anywhere
  purgeObject(repo, s, fact.id);
  assert.equal(repo.listMeasurements(s, { metricId: m.id }).length, 2);
  assert.ok(!JSON.stringify(repo.db.prepare('SELECT * FROM context_changes').all()).includes('"صندوق محرمانه"'));
  // erased for good (from the archive): the monitor, its numbers and its Change rows go; no table keeps the title
  repo.updateObject(s, next.id, { status: 'Archived' });
  assert.deepEqual(purgeImpact(repo, s, next.id).monitor, { numbers: 2 });
  purgeObject(repo, s, next.id);
  assert.equal(repo.getMetric(s, m.id), undefined);
  assert.equal(repo.listMeasurements(s, { metricId: m.id }).length, 0);
  assert.equal(repo.listChanges(s, { objectId: `metric:${m.id}`, includeNodes: true }).length, 0);
  for (const t of ['metrics', 'measurements', 'context_changes']) {
    const rows = repo.db.prepare(`SELECT * FROM "${t}"`).all();
    assert.ok(!JSON.stringify(rows).includes('صندوق محرمانهٔ تازه'), `${t} keeps no trace of the title`);
  }
});

test('erasing a truth for good touches only what is linked to it by id: a free number with the same name and a same-named truth\'s monitor stay whole', () => {
  const { repo, s } = fresh();
  const node = repo.listNodes(s)[0].id;
  // a free number named «وزن» and an unrelated truth named «وزن»
  const free = repo.createMetric(s, { name: 'وزن', unit: 'کیلو', direction: 'down' });
  repo.addMeasurement(s, { metricId: free.id, value: 80, at: '2026-09-01' });
  const weight = repo.createObject(s, { type: 'Fact', status: 'Archived', provenance: 'User Input', title: 'وزن', content: 'صبح.', nodeId: node });
  // two truths named «خواب», both monitored
  const a = repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'خواب', content: 'شب.', nodeId: node });
  const b = repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'خواب', content: 'ظهر.', nodeId: node });
  const ma = repo.createMetric(s, { objectId: a.id, unit: 'ساعت', direction: 'up' });
  const mb = repo.createMetric(s, { objectId: b.id, unit: 'ساعت', direction: 'up' });
  repo.addMeasurement(s, { metricId: ma.id, value: 6, at: '2026-09-01' });
  repo.addMeasurement(s, { metricId: mb.id, value: 1, at: '2026-09-01' });
  const historyOf = (id: string) => JSON.stringify(repo.listChanges(s, { objectId: `metric:${id}`, includeNodes: true }).map((c) => [c.kind, c.before, c.after]));
  const freeBefore = historyOf(free.id), bBefore = historyOf(mb.id);
  purgeObject(repo, s, weight.id);
  assert.equal(repo.getMetric(s, free.id)!.name, 'وزن', 'a free number that only shares the name keeps it');
  assert.equal(historyOf(free.id), freeBefore);
  assert.equal(repo.listMeasurements(s, { metricId: free.id }).length, 1);
  repo.updateObject(s, a.id, { status: 'Archived' });
  purgeObject(repo, s, a.id);
  assert.equal(repo.getMetric(s, ma.id), undefined);
  const kept = repo.getMetric(s, mb.id)!;
  assert.deepEqual([kept.name, kept.objectId], ['خواب', b.id], 'the other «خواب» keeps its monitor');
  assert.equal(historyOf(mb.id), bBefore, 'and its history is not marked erased');
  assert.equal(repo.listMeasurements(s, { metricId: mb.id }).length, 1);
});

test('a stored legacy MCP measurement remains Proposed until the user confirms it; new writes reject the retired source', () => {
  const { repo, s } = fresh();
  const m = repo.createMetric(s, { name: 'ماندگاری', unit: '٪', direction: 'up' });
  const id = 'legacy_mcp_measurement';
  repo.db.prepare('INSERT INTO measurements (id,user_id,workspace_id,metric_id,value,at,source,status,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(id, s.userId, s.workspaceId, m.id, 70, '2026-03-02', 'mcp', 'Proposed', '2026-03-02T09:00:00.000Z');
  repo.recordChange(s, { objectId: `metric:${m.id}`, fromVersion: 1, toVersion: 1, kind: 'measurement_proposed', meta: { actor: 'mcp', label: 'Claude' }, after: { measurementId: id, value: 70, at: '2026-03-02', source: 'mcp' } });
  const p = repo.getMeasurement(s, id)!;
  assert.equal(p.status, 'Proposed');
  assert.throws(() => repo.addMeasurement(s, { metricId: m.id, value: 70, at: '2026-03-02', source: 'mcp' as never }), RepoError);
  assert.equal(repo.listMeasurements(s, { status: 'Confirmed' }).length, 0);
  const prop = repo.listChanges(s, { objectId: `metric:${m.id}`, includeNodes: true }).at(-1)!;
  assert.deepEqual([prop.kind, prop.actor, prop.actorLabel], ['measurement_proposed', 'mcp', 'Claude']);
  repo.confirmMeasurement(s, p.id);
  assert.equal(repo.getMeasurement(s, p.id)!.status, 'Confirmed');
  assert.equal(repo.listChanges(s, { objectId: `metric:${m.id}`, includeNodes: true }).at(-1)!.kind, 'measurement_added');
});

test('pasted CSV is all-or-nothing per line set: good lines are stored, bad lines are returned; reset clears metrics', () => {
  const { repo, s } = fresh();
  repo.createMetric(s, { name: 'سفارش', direction: 'up' });
  const r = repo.addMeasurementsCsv(s, 'سفارش, ۱۰, 2026-03-01\nسفارش, 12, 2026-03-08\nجز ناشناخته, 3\nسفارش, abc');
  assert.equal(r.added.length, 2);
  assert.deepEqual(r.errors.map((e) => e.reason), ['unknown_metric', 'bad_value']);
  assert.ok(r.added.every((x) => x.source === 'csv' && x.status === 'Confirmed'));
  repo.resetWorkspaceData(s);
  assert.deepEqual([repo.listMetrics(s).length, repo.listMeasurements(s).length], [0, 0]);
});

test('the verdict on an expectation is a Change with the metric and the last number it was read against; the text alone is enough without one', () => {
  const { repo, s } = fresh();
  const m = repo.createMetric(s, { name: 'سفارش', direction: 'up' });
  repo.addMeasurement(s, { metricId: m.id, value: 112, at: '2026-02-28' });
  repo.addMeasurement(s, { metricId: m.id, value: 130, at: '2026-04-01' }); // after the `by` date: not the one it is read against
  const d = repo.createObject(s, { type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: 'کانال', content: 'اینستاگرام', nodeId: 'business', record: { metricExpectation: { metricId: m.id, direction: 'up', targetValue: 110, by: '2026-03-01' } } });
  assert.equal(repo.getObject(s, d.id)!.record?.metricExpectation?.targetValue, 110, 'the expectation is stored with the decision');
  assert.equal(repo.getObject(s, d.id)!.version, 1);
  const c = repo.noteOutcome(s, d.id, '', undefined, 'met');
  assert.equal(c.kind, 'outcome_noted');
  assert.deepEqual([c.after?.verdict, c.after?.metricId, c.after?.value, c.after?.valueAt], ['met', m.id, 112, '2026-02-28']);
  assert.throws(() => repo.noteOutcome(s, d.id, '', undefined), RepoError, 'neither text nor verdict');
  assert.throws(() => repo.noteOutcome(s, d.id, 'x', undefined, 'great' as never), RepoError);
  const plain = repo.noteOutcome(s, d.id, 'یک یادداشت ساده');
  assert.equal(plain.after, undefined, 'a plain note carries no verdict');
  // an invalid expectation (bad date / direction) is dropped, not stored
  const bad = repo.createObject(s, { type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: 'بد', content: 'x', nodeId: 'business', record: { metricExpectation: { metricId: m.id, direction: 'left' as never, by: '2026-13-40' } } });
  assert.equal(repo.getObject(s, bad.id)!.record, undefined);
});

test('migration 18: nodes that were locked (is_system = 1) are ordinary now — and nothing else changes', () => {
  const db = new Database(':memory:');
  migrate(db, 17);
  db.prepare('INSERT INTO workspaces (id,user_id,workspace_id,data,created_at) VALUES (?,?,?,?,?)').run('w1', U, 'w1', JSON.stringify(ws('w1')), 'x');
  db.prepare('INSERT INTO tree_nodes (id,user_id,workspace_id,parent_id,label,description,is_system,ord) VALUES (?,?,?,?,?,?,?,?)').run('business', U, 'w1', null, 'کسب‌وکار', '', 1, 0);
  db.prepare('INSERT INTO tree_nodes (id,user_id,workspace_id,parent_id,label,description,is_system,ord) VALUES (?,?,?,?,?,?,?,?)').run('mine', U, 'w1', 'business', 'بخش من', '', 0, 1);
  db.prepare('INSERT INTO context_objects (id,user_id,workspace_id,type,status,provenance,title,content,node_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run('c1', U, 'w1', 'Fact', 'Confirmed', 'User Input', 'عنوان', 'متن', 'business', 't', 't');
  assert.deepEqual(migrate(db, 18), [18]);
  const repo = new Repo(db);
  const s = { userId: U, workspaceId: 'w1' };
  assert.deepEqual(repo.listNodes(s).map((n) => [n.id, n.label]), [['business', 'کسب‌وکار'], ['mine', 'بخش من']], 'the nodes are intact');
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM tree_nodes WHERE is_system = 1').get() as { n: number }).n, 0);
  assert.equal(repo.listObjects(s)[0].nodeId, 'business', 'the knowledge is untouched');
  // the node that used to be locked now deletes like any other once another root exists
  const root = repo.createNode(s, { label: 'خدمات' });
  migrate(db);
  repo.deleteNode(s, 'business', root.id);
  assert.equal(repo.listObjects(s)[0].nodeId, root.id);
  assert.ok(!repo.listNodes(s).some((n) => n.id === 'business'));
});

test('moving a node: to the top level, between levels and within its siblings — its knowledge, notes and relations go with it, and the move is on record', () => {
  const { repo, s } = fresh();
  const w = repo.createNode(s, { parentId: 'offer', label: 'کارگاه' });
  const k = repo.createNode(s, { parentId: w.id, label: 'جلسه‌ها' });
  const o = repo.createObject(s, { type: 'Decision', provenance: 'User Input', title: 'قیمت کارگاه', content: 'نود', nodeId: k.id });
  const n = repo.createNote(s, w.id, 'یادداشت کارگاه');
  const f = repo.createObject(s, { type: 'Fact', provenance: 'User Input', title: 'دیگری', content: 'x', nodeId: 'product' });
  repo.setDependencies(s, o.id, [f.id]);
  // to the top level
  repo.moveNode(s, w.id, '', undefined, 'کارگاه مستقل شد');
  let nodes = repo.listNodes(s);
  assert.equal(nodes.find((x) => x.id === w.id)!.parentId, undefined, 'a main section now');
  assert.equal(nodes.find((x) => x.id === k.id)!.parentId, w.id, 'its own sub-nodes stay under it');
  assert.equal(repo.getObject(s, o.id)!.nodeId, k.id, 'the knowledge stays where it is — in its node');
  assert.equal(repo.listNotes(s).find((x) => x.id === n.id)!.nodeId, w.id);
  assert.ok(repo.listRelationships(s).some((r) => r.sourceId === o.id && r.targetId === f.id), 'relations are untouched');
  const rec = repo.listChanges(s, { includeNodes: true }).find((c) => c.kind === 'node_moved' && c.objectId === `node:${w.id}`);
  assert.equal(rec?.reason, 'کارگاه مستقل شد');
  // back under a node, then reordered among siblings
  repo.moveNode(s, w.id, 'brand');
  assert.equal(repo.listNodes(s).find((x) => x.id === w.id)!.parentId, 'brand');
  const second = repo.createNode(s, { parentId: 'brand', label: 'دوم' });
  repo.moveNode(s, second.id, 'brand', 0);
  const kids = repo.listNodes(s).filter((x) => x.parentId === 'brand').sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((x) => x.id);
  assert.equal(kids[0], second.id, 'reordered to the first place');
  // never into itself; moving to the same place records nothing new
  assert.throws(() => repo.moveNode(s, w.id, k.id), RepoError);
  const before = repo.listChanges(s, { includeNodes: true }).length;
  repo.moveNode(s, second.id, 'brand', 1);
  assert.equal(repo.listChanges(s, { includeNodes: true }).length, before, 'a pure reorder is not a «moved» record');
});

test('moving a section builds and removes NO relation; the structure is a hint, not a ruling', () => {
  const { repo, s } = fresh();
  const parent = repo.createNode(s, { parentId: 'business', label: 'اشتراک' });
  const child = repo.createNode(s, { parentId: parent.id, label: 'بستهٔ هدیه' });
  const up = repo.createObject(s, { type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: 'قیمت اشتراک', content: 'الف', nodeId: parent.id });
  const low = repo.createObject(s, { type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: 'قیمت بستهٔ هدیه', content: 'ب', nodeId: child.id });
  const other = repo.createObject(s, { type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: 'لحن', content: 'ج', nodeId: 'business' });
  repo.setDependencies(s, low.id, [other.id]); // one relation the user said out loud
  const key = () => repo.listRelationships(s).map((r) => `${r.type}:${r.sourceId}>${r.targetId}`).sort().join('|');
  const before = key();
  assert.ok(before.includes(`depends_on:${low.id}>${other.id}`));
  repo.moveNode(s, child.id, 'business'); // out of «اشتراک»: its inheritance changes, its relations must not
  repo.moveNode(s, parent.id, 'offer');
  repo.moveNode(s, child.id, parent.id);
  assert.equal(key(), before, 'no relation was created, changed or removed by any of the moves');
  assert.ok(!key().includes(up.id), 'the section above got no relation just for being above');
});

test('moving a Note updates its Thoughts without changing Material; a missing section or note is refused', () => {
  const { repo, s } = fresh();
  const a = repo.createNode(s, { parentId: 'business', label: 'اشتراک' });
  const note = repo.createNote(s, 'business', '[ایده] یک فکر');
  const thought = repo.listThoughts(s)[0];
  const moved = repo.moveNoteToNode(s, note.id, a.id);
  assert.equal(moved.nodeId, a.id);
  assert.equal(moved.content, '[ایده] یک فکر');
  assert.equal(repo.listNotes(s).find((n) => n.id === note.id)!.nodeId, a.id);
  assert.equal(repo.getThought(s, thought.id)?.nodeId, a.id);
  assert.throws(() => repo.moveNoteToNode(s, note.id, 'nope'), RepoError);
  assert.throws(() => repo.moveNoteToNode(s, 'nope', a.id), RepoError);
});

test('Note formatting and line shifts preserve anchored Thought identity; an edited line REVISES its Thought instead of duplicating it', () => {
  const { repo, s } = fresh();
  const note = repo.createNote(s, 'offer', '[ایده] قیمت اشتراک');
  const original = repo.listThoughts(s)[0];
  repo.updateNote(s, note.id, `پیش‌گفتار\n${note.content}`);
  const afterShift = repo.listThoughts(s);
  assert.deepEqual(afterShift.map((t) => t.id), [original.id]);
  assert.equal(afterShift[0].sourceLine, 1);
  assert.equal(afterShift[0].text, original.text);
  repo.updateNote(s, note.id, 'پیش‌گفتار\n[ایده] قیمت اشتراک ویژه');
  const afterMaterialEdit = repo.listThoughts(s);
  assert.deepEqual(afterMaterialEdit.map((t) => t.id), [original.id], 'the same Thought, revised — never a twin');
  assert.equal(afterMaterialEdit[0].text, 'قیمت اشتراک ویژه');
  assert.equal(repo.listThoughtRevisions(s, original.id).length, 1);
});

test('walkthrough الف: an idea, a spelling fix, then a changed meaning — one open Thought all the way', () => {
  const { repo, s } = fresh();
  const note = repo.createNote(s, 'offer', '[ایده] کارگاه آنلاین بگذاریم');
  const id = repo.listThoughts(s)[0].id;
  repo.updateNote(s, note.id, '[ایده] کارگاه انلاین بگذاریم'); // spelling
  repo.updateNote(s, note.id, '[ایده] کارگاه آنلاین ماهانه بگذاریم'); // meaning
  const all = repo.listThoughts(s);
  assert.deepEqual(all.map((t) => t.id), [id]);
  assert.equal(all[0].text, 'کارگاه آنلاین ماهانه بگذاریم');
  assert.ok(repo.listThoughtRevisions(s, id).length >= 1);
  // a purely cosmetic change (spaces) records no new revision and makes no twin
  const before = repo.listThoughtRevisions(s, id).length;
  repo.updateNote(s, note.id, '[ایده]   کارگاه آنلاین   ماهانه بگذاریم  ');
  assert.equal(repo.listThoughtRevisions(s, id).length, before);
  assert.equal(repo.listThoughts(s).length, 1);
});

test('a moved line keeps its Thought; a line moved AND edited is a new Thought (the old one stays, «خط حذف شد»); two identical lines stay two', () => {
  const { repo, s } = fresh();
  const note = repo.createNote(s, 'offer', '[ایده] قیمت اشتراک\n[سؤال] ارسال چطور باشد؟');
  const a = repo.listThoughts(s).find((t) => t.kind === 'idea')!;
  const b = repo.listThoughts(s).find((t) => t.kind === 'question')!;
  repo.updateNote(s, note.id, '[سؤال] ارسال چطور باشد؟\nیک خط بی‌نشان\n[ایده] قیمت اشتراک'); // moved only
  assert.deepEqual(repo.listThoughts(s).map((t) => t.id).sort(), [a.id, b.id].sort());
  // moved AND edited: which line it was is not provable from the edit (1405/09/13: a 50% word overlap used to re-point it)
  repo.updateNote(s, note.id, '[ایده] قیمت اشتراک ماهانه\n[سؤال] ارسال چطور باشد؟\nیک خط بی‌نشان');
  const all = repo.listThoughts(s);
  assert.equal(all.length, 3);
  assert.equal(repo.getThought(s, a.id)!.text, 'قیمت اشتراک', 'never changed in silence');
  assert.equal(repo.getThought(s, a.id)!.sourceState, 'line_deleted');
  repo.updateNote(s, note.id, '[ایده] قیمت اشتراک ماهانه\n[سؤال] ارسال چطور باشد؟\n[ایده] کاملاً چیز دیگری دربارهٔ ویدیو');
  assert.equal(repo.listThoughts(s).length, 4, 'a plain line turned into an idea = a new Thought');
  const twin = repo.createNote(s, 'offer', '[ایده] تکراری\n[ایده] تکراری');
  assert.equal(repo.listThoughts(s).filter((t) => t.sourceNoteId === twin.id).length, 2);
});

test('a removed line leaves its Thought OPEN with «خط حذف شد»; writing it back clears the mark; a converted Thought is never touched or duplicated', () => {
  const { repo, s } = fresh();
  const note = repo.createNote(s, 'offer', '[ایده] قیمت اشتراک\n[فرض] مشتری پرداخت می‌کند');
  const idea = repo.listThoughts(s).find((t) => t.kind === 'idea')!;
  const assumption = repo.listThoughts(s).find((t) => t.kind === 'assumption')!;
  repo.updateNote(s, note.id, '[فرض] مشتری پرداخت می‌کند'); // the idea line is deleted
  const gone = repo.getThought(s, idea.id)!;
  assert.equal(gone.status, 'open', 'never closed in silence');
  assert.equal(gone.sourceState, 'line_deleted');
  assert.equal(gone.text, 'قیمت اشتراک', 'never erased in silence');
  assert.ok(repo.getThoughtHistory(s, idea.id).entries.some((e) => e.kind === 'source_line_deleted'));
  repo.updateNote(s, note.id, '[ایده] قیمت اشتراک\n[فرض] مشتری پرداخت می‌کند');
  assert.equal(repo.getThought(s, idea.id)!.sourceState, undefined, 'the line is back: the mark goes');
  assert.equal(repo.listThoughts(s).length, 2);
  // convert the assumption, then edit its line: no change, no twin
  const prop = repo.createObject(s, { type: 'Fact', status: 'Proposed', provenance: 'User Input', title: assumption.text, content: assumption.text, nodeId: assumption.nodeId, source: { kind: 'note', thoughtId: assumption.id, at: '2026-03-01T00:00:00Z' } });
  assert.ok(prop.id);
  assert.equal(repo.getThought(s, assumption.id)!.status, 'resolved');
  repo.updateNote(s, note.id, '[ایده] قیمت اشتراک\n[فرض] مشتری حتماً پرداخت می‌کند');
  const after = repo.listThoughts(s, { includeResolved: true });
  assert.equal(after.length, 2, 'no twin of the converted Thought');
  assert.equal(after.find((t) => t.id === assumption.id)!.text, assumption.text, 'its text is untouched');
});

test('walkthrough ب: deleting a note keeps its open Thoughts («یادداشت حذف شد»); the user may remove them too; converted ones always stay', () => {
  const { repo, s } = fresh();
  const n1 = repo.createNote(s, 'offer', '[ایده] یک\n[سؤال] دو؟');
  assert.equal(repo.listThoughts(s).filter((t) => t.sourceNoteId === n1.id).length, 2);
  const r1 = repo.deleteNote(s, n1.id);
  assert.deepEqual(r1, { keptThoughts: 2, removedThoughts: 0 });
  const kept = repo.listThoughts(s);
  assert.equal(kept.length, 2);
  assert.ok(kept.every((t) => t.sourceState === 'note_deleted' && t.status === 'open'));
  // restore: they re-attach (no duplicate) and the mark goes
  repo.restoreNote(s, n1);
  assert.equal(repo.listThoughts(s).length, 2);
  assert.ok(repo.listThoughts(s).every((t) => !t.sourceState));
  // delete with the thoughts
  const n2 = repo.createNote(s, 'offer', '[ایده] سه\n[فرض] چهار');
  const three = repo.listThoughts(s).find((t) => t.sourceNoteId === n2.id && t.kind === 'idea')!;
  const four = repo.listThoughts(s).find((t) => t.sourceNoteId === n2.id && t.kind === 'assumption')!;
  repo.createObject(s, { type: 'Fact', status: 'Proposed', provenance: 'User Input', title: four.text, content: four.text, nodeId: four.nodeId, source: { kind: 'note', thoughtId: four.id, at: '2026-03-01T00:00:00Z' } });
  const r2 = repo.deleteNote(s, n2.id, { removeThoughts: true });
  assert.deepEqual(r2, { keptThoughts: 0, removedThoughts: 1 });
  assert.equal(repo.getThought(s, three.id), undefined, 'the open one went');
  assert.equal(repo.getThought(s, four.id)!.status, 'resolved', 'the converted one stays');
  for (const tbl of ['thought_revisions', 'thought_events', 'thought_about']) assert.equal((repo.db.prepare(`SELECT COUNT(*) AS n FROM ${tbl} WHERE thought_id = ?`).get(three.id) as { n: number }).n, 0, tbl);
});

test('a multi-line Thought is edited as one: the continuation line is part of the same Thought', () => {
  const { repo, s } = fresh();
  const note = repo.createNote(s, 'offer', '[ایده] کارگاه آنلاین \\\n  هر ماه یک بار');
  const t = repo.listThoughts(s);
  assert.equal(t.length, 1);
  repo.updateNote(s, note.id, '[ایده] کارگاه آنلاین \\\n  هر دو هفته یک بار');
  const after = repo.listThoughts(s);
  assert.deepEqual(after.map((x) => x.id), [t[0].id]);
  assert.match(after[0].text, /هر دو هفته/);
});

test('deleting Note Material keeps its Thought and restoring the Note does not duplicate it', () => {
  const { repo, s } = fresh();
  const note = repo.createNote(s, 'offer', '[سؤال] مشتری چه می‌خواهد؟');
  const thought = repo.listThoughts(s)[0];
  repo.deleteNote(s, note.id);
  assert.equal(repo.getThought(s, thought.id)?.text, thought.text);
  assert.equal(repo.listNotes(s).some((n) => n.id === note.id), false);
  repo.restoreNote(s, note);
  assert.equal(repo.getThought(s, thought.id)?.id, thought.id);
  assert.equal(repo.listThoughts(s).filter((t) => t.sourceNoteId === note.id).length, 1);
});

test('Thought revision, reclassification and derivation follow explicit identity and lineage rules', () => {
  const { repo, s } = fresh();
  const note = repo.createNote(s, 'offer', '[ایده] قیمت اشتراک ۴۰۰ باشد');
  const original = repo.listThoughts(s)[0];
  const presentation = repo.reviseThought(s, original.id, ' قیمت اشتراک ۴۰۰ باشد. ');
  assert.equal(presentation.thought.id, original.id);
  assert.equal(presentation.revisions.length, 0, 'punctuation and whitespace do not create semantic history');
  const semantic = repo.reviseThought(s, original.id, 'قیمت اشتراک ۴۹۰ باشد');
  assert.equal(semantic.thought.id, original.id);
  assert.deepEqual(semantic.revisions.map((r) => [r.beforeText, r.afterText]), [[' قیمت اشتراک ۴۰۰ باشد. ', 'قیمت اشتراک ۴۹۰ باشد']]);
  const reclassified = repo.reclassifyThought(s, original.id, 'question');
  assert.equal(reclassified.id, original.id);
  assert.equal(reclassified.kind, 'question');
  assert.equal(repo.listThoughtRevisions(s, original.id).length, 1, 'reclassification does not create text history');

  const otherNote = repo.createNote(s, 'offer', '[سؤال] مشتری چه می‌خواهد؟');
  const other = repo.listThoughts(s).find((t) => t.sourceNoteId === otherNote.id)!;
  const child = repo.deriveThought(s, { parentIds: [original.id, other.id, original.id], nodeId: 'offer', kind: 'idea', text: 'ترکیب دو مشاهده' });
  assert.notEqual(child.thought.id, original.id);
  assert.deepEqual(child.derivedFrom, [original.id, other.id], 'duplicate parent links are collapsed');
  assert.deepEqual(repo.listThoughtParents(s, child.thought.id).sort(), [original.id, other.id].sort());
  assert.equal(repo.getThought(s, original.id)?.status, 'open', 'derivation never consumes its parents');
  assert.equal(repo.getNote(s, note.id)?.content, '[ایده] قیمت اشتراک ۴۰۰ باشد', 'Thought editing leaves its source Material unchanged');
  const childKnowledge = repo.createObject(s, { type: 'Fact', status: 'Proposed', provenance: 'User Input', title: child.thought.text, content: child.thought.text, nodeId: child.thought.nodeId, source: { kind: 'note', thoughtId: child.thought.id, noteId: 'stale-note-reference', at: 't' } });
  assert.deepEqual([childKnowledge.source?.kind, childKnowledge.source?.thoughtId, childKnowledge.source?.noteId], ['user', child.thought.id, undefined], 'directly written Thoughts do not invent a Note source');
});

test('Thought promotion creates only Proposed Knowledge with provenance; user confirmation is a separate action', () => {
  const { repo, s } = fresh();
  const note = repo.createNote(s, 'offer', '[فرض] مشتری پرداخت می‌کند');
  const thought = repo.listThoughts(s)[0];
  const input = {
    type: 'Fact' as const, status: 'Proposed' as const, provenance: 'User Input' as const,
    title: thought.text, content: thought.text, nodeId: thought.nodeId,
    source: { kind: 'note' as const, thoughtId: thought.id, at: '2026-03-01T00:00:00Z' },
  };
  assert.throws(() => repo.createObject(s, { ...input, status: 'Confirmed' }), RepoError, 'a Thought cannot create Truth directly');
  const proposal = repo.createObject(s, input);
  assert.equal(proposal.status, 'Proposed');
  assert.equal(proposal.assumption, undefined, 'a raw assumption suggested to «حقیقت» is a plain fact suggestion (decisions §۵۸)');
  assert.deepEqual([proposal.source?.thoughtId, proposal.source?.noteId, proposal.source?.quote], [thought.id, note.id, thought.text]);
  assert.equal(repo.getThought(s, thought.id)?.status, 'resolved');
  repo.updateObject(s, proposal.id, { status: 'Confirmed' });
  assert.equal(repo.getObject(s, proposal.id)?.status, 'Confirmed', 'Truth authority remains the existing explicit user status change');
  assert.equal(repo.listThoughts(s).some((t) => t.id === thought.id), false, 'resolved Thoughts are not listed as open');
});

test('the text one person keeps is capped across ALL their workspaces, not per workspace; deleting makes room (#63 audit carry-over)', () => {
  const db = openDatabase(':memory:'); const repo = new Repo(db);
  const keep = LIMITS.storedTextPerPerson;
  try {
    for (const id of ['wa', 'wb']) repo.saveWorkspace('p1', { id, name: id, slug: id, description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' } as never);
    const a = { userId: 'p1', workspaceId: 'wa' }, b = { userId: 'p1', workspaceId: 'wb' };
    LIMITS.storedTextPerPerson = 1_000;
    const note = repo.createNote(a, repo.listNodes(a)[0].id, 'x'.repeat(400));
    assert.ok(repo.storedText('p1') >= 400);
    assert.throws(() => repo.createNote(b, repo.listNodes(b)[0].id, 'y'.repeat(400)), /حذف کن/, 'another workspace does not reset the cap');
    repo.updateNote(a, note.id, 'کوتاه'); // shrinking is always allowed
    assert.throws(() => repo.createNote(b, repo.listNodes(b)[0].id, 'y'.repeat(400)), /نسخه‌های قبلی/, 'the longer text is kept as a version, and counts (§۱۱۷)');
    repo.clearTextVersions(a, 'note', note.id);
    assert.doesNotThrow(() => repo.createNote(b, repo.listNodes(b)[0].id, 'y'.repeat(400)));
    // another person is not affected
    repo.saveWorkspace('p2', { id: 'wc', name: 'wc', slug: 'wc', description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' } as never);
    assert.doesNotThrow(() => repo.createNote({ userId: 'p2', workspaceId: 'wc' }, repo.listNodes({ userId: 'p2', workspaceId: 'wc' })[0].id, 'z'.repeat(400)));
  } finally { LIMITS.storedTextPerPerson = keep; }
});

test('«ساخت بخش از این موارد»: a new section, and the picked notes, thoughts and knowledge go into it, each move on record (UX-STR-01)', () => {
  const { repo, s } = fresh();
  const root = repo.listNodes(s)[0].id;
  const note = repo.createNote(s, root, 'سفر شمال\n- [ ] بلیت قطار');
  const k = repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'بودجه', content: 'ده', nodeId: root });
  const r = repo.createNodeFromItems(s, { parentId: root, label: 'سفر', notes: [note.id], objects: [k.id] });
  assert.equal(r.moved, 2);
  assert.equal(repo.listNodes(s).find((n) => n.id === r.node.id)?.parentId, root);
  assert.equal(repo.listNotes(s).find((n) => n.id === note.id)?.nodeId, r.node.id);
  assert.equal(repo.getObject(s, k.id)?.nodeId, r.node.id);
  assert.ok(repo.listChanges(s, { objectId: k.id }).some((c) => /بخش تازهٔ «سفر»/.test(c.reason ?? '')), 'the move of the knowledge is in its history');
  for (const t of repo.listThoughts(s).filter((t) => t.sourceNoteId === note.id)) assert.equal(t.nodeId, r.node.id, 'the note\'s thoughts went with it');
  assert.throws(() => repo.createNodeFromItems(s, { parentId: root, label: 'خالی' }), /دست‌کم یک مورد/);
  assert.equal(repo.listNodes(s).some((n) => n.label === 'خالی'), false, 'nothing is created when nothing is picked');
});

test('a file with no section gets one; an unknown section is refused (NEW-05)', () => {
  const { repo, s } = fresh();
  const f = repo.createFile(s, { name: 'a.txt', mime: 'text/plain', sizeBytes: 3, rawText: 'abc', tokens: 1 });
  assert.equal(f.nodeId, undefined);
  const node = repo.listNodes(s)[0].id;
  assert.equal(repo.moveFile(s, f.id, node).nodeId, node);
  assert.throws(() => repo.moveFile(s, f.id, 'nope'));
});

test('migration 31: untouched examples (first-run spaces, showcase) become «Sample»; one the person wrote over stays hers', () => {
  const db = openDatabase(':memory:');
  const repo = new Repo(db);
  importLegacy(repo, U, seedPayload(U), 'seed');
  applyDemo(repo, U, new Date('2026-11-18T10:00:00Z'));
  const all = () => db.prepare('SELECT id, provenance FROM context_objects').all() as Array<{ id: string; provenance: string }>;
  assert.ok(all().length > 20 && all().every((r) => r.provenance === 'Sample'), 'new builds are stored as Sample');
  // a database from before: the old provenance, one example already rewritten by the person
  db.prepare("UPDATE context_objects SET provenance = 'User Input'").run();
  db.prepare("UPDATE context_objects SET content = 'نوشتهٔ خودم' WHERE id = 'ctx_domain'").run();
  db.prepare('DELETE FROM schema_migrations WHERE version = 31').run();
  assert.deepEqual(migrate(db), [31]);
  const after = new Map(all().map((r) => [r.id, r.provenance]));
  assert.equal(after.get('ctx_domain'), 'User Input');
  assert.equal(after.get('ctx_life_9'), 'Sample');
  assert.ok([...after.values()].filter((p) => p === 'Sample').length >= all().length - 1);
  db.close();
});

test('a new space starts from the template she chose for its kind; examples only when asked, each in its own branch (decisions §۵۹)', () => {
  const db = openDatabase(':memory:'); const repo = new Repo(db);
  const shop = repo.saveWorkspace(U, { ...ws('shop'), purpose: 'work', startTemplate: 'insta_shop', withSamples: true } as Workspace);
  assert.equal(shop.startTemplate, 'insta_shop');
  assert.ok(!('withSamples' in shop) && !('withSamples' in repo.getWorkspace(U, 'shop')!), 'the request flag is never stored');
  const s = { userId: U, workspaceId: 'shop' };
  const nodes = repo.listNodes(s);
  assert.deepEqual(nodes.filter((n) => !n.parentId).map((n) => n.label), ['فروشگاه']);
  const samples = repo.listSampleObjects(s);
  assert.equal(samples.length, 8);
  assert.ok(samples.every((o) => nodes.some((n) => n.id === o.nodeId)));
  assert.equal(samples.find((o) => o.title === 'ارسال')!.nodeId, 'offer', 'lands in «ارسال و پرداخت», not the first root');
  assert.equal(repo.listObjects(s).length, 0, 'examples are never knowledge');
  // no examples unless asked; a template of another kind is not trusted
  repo.saveWorkspace(U, { ...ws('me'), purpose: 'personal', startTemplate: 'services', withSamples: true } as Workspace);
  const me = { userId: U, workspaceId: 'me' };
  assert.equal(repo.getWorkspace(U, 'me')!.startTemplate, 'personal');
  // the examples are personal ones, each in its own section, never the services ones she could not choose
  const meNodes = new Set(repo.listNodes(me).map((n) => n.id));
  assert.equal(repo.listSampleObjects(me).length, 6);
  assert.ok(repo.listSampleObjects(me).every((o) => meNodes.has(o.nodeId) && !/بسته|مشتری/.test(o.title)));
  assert.ok(repo.listNodes(me).some((n) => n.label === 'دربارهٔ من'));
  // the template is set once: a later save cannot swap it
  repo.saveWorkspace(U, { ...repo.getWorkspace(U, 'me')!, startTemplate: 'health' });
  assert.equal(repo.getWorkspace(U, 'me')!.startTemplate, 'personal');
  // «بدون قالب» for a project
  repo.saveWorkspace(U, { ...ws('p'), purpose: 'project', startTemplate: 'blank' });
  assert.deepEqual(repo.listNodes({ userId: U, workspaceId: 'p' }).map((n) => n.label), ['نوشته‌ها']);
});

test('a space stored as «خالی» (purpose empty) reads as «دیگر» and keeps its tree; nothing is rewritten', () => {
  const db = openDatabase(':memory:'); const repo = new Repo(db);
  db.prepare('INSERT INTO workspaces (id, user_id, workspace_id, data, created_at) VALUES (?,?,?,?,?)').run('old', U, 'old', JSON.stringify({ ...ws('old'), purpose: 'empty' }), '2026-01-01T00:00:00Z');
  assert.equal(repo.getWorkspace(U, 'old')!.purpose, 'other');
  assert.equal(repo.listWorkspaces(U)[0].purpose, 'other');
  assert.equal(repo.getWorkspace(U, 'old')!.startTemplate, undefined);
  repo.saveWorkspace(U, { ...repo.getWorkspace(U, 'old')!, name: 'تازه' });
  const saved = JSON.parse((db.prepare('SELECT data FROM workspaces WHERE id = ?').get('old') as { data: string }).data);
  assert.equal(saved.purpose, 'other');
  assert.equal(saved.startTemplate, undefined, 'a space made before templates does not claim one');
});

test('a space gets its own colour when made, keeps it, and she can change it (spaceColor.ts)', () => {
  const { db, repo } = fresh();
  const w2 = repo.saveWorkspace(U, { ...ws('w2'), createdAt: '2026-01-02T00:00:00Z' });
  assert.equal(repo.getWorkspace(U, 'w1')?.color, 1);
  assert.equal(w2.color, 5, 'the second space never shares the first one\'s colour');
  // a later save without a colour keeps the stored one; an unknown value is not a colour
  repo.saveWorkspace(U, { ...ws('w2'), createdAt: '2026-01-02T00:00:00Z', color: 42 });
  assert.equal(repo.getWorkspace(U, 'w2')?.color, 5);
  repo.saveWorkspace(U, { ...ws('w2'), createdAt: '2026-01-02T00:00:00Z', color: 4 });
  assert.equal(repo.getWorkspace(U, 'w2')?.color, 4);
  // a space made before colours gets one on the next read, in the order spaces were made, and keeps it
  db.prepare('INSERT INTO workspaces (id,user_id,workspace_id,data,created_at) VALUES (?,?,?,?,?)').run('old', U, 'old', JSON.stringify(ws('old')), '2026-01-03T00:00:00Z');
  const listed = repo.listWorkspaces(U).find((w) => w.id === 'old');
  assert.equal(listed?.color, 5);
  assert.equal(repo.getWorkspace(U, 'old')?.color, 5, 'stored, so it never moves');
});

test('an exception recorded on a proposal waits: nothing is set aside until its approval; it is written in the log when it is approved, and when that is undone (§۱۲۸)', () => {
  const { repo, s } = fresh();
  const line = repo.createObject(s, { type: 'Constraint', provenance: 'User Input', title: 'بدون تخفیف', content: 'تخفیف نمی‌دهیم.', nodeId: 'business' });
  const by = repo.createObject(s, { type: 'Decision', status: 'Proposed', provenance: 'User Input', title: 'تخفیف عمده', content: 'تخفیف می‌دهیم.', nodeId: 'offer' });
  const holds = () => effectiveObjects('offer', repo.engineObjects(s), repo.listNodes(s), repo.listRelationships(s), Date.now()).some((o) => o.id === line.id);
  assert.equal(repo.setOverride(s, by.id, line.id, { reason: 'عمده فرق دارد' }).change?.reason, 'عمده فرق دارد');
  assert.equal(holds(), true, 'the red line still holds there');
  const said = () => repo.listChanges(s, { objectId: by.id }).filter((c) => c.after && 'overrides' in c.after).map((c) => c.after!.overrides);
  assert.deepEqual(said(), []);
  repo.updateObject(s, by.id, { status: 'Confirmed' });
  assert.deepEqual(said(), [[line.id]]);
  assert.equal(holds(), false);
  repo.updateObject(s, by.id, { status: 'Proposed' });
  assert.equal(holds(), true);
  assert.deepEqual(said(), [[line.id], []]);
  repo.removeOverride(s, by.id, line.id, { reason: 'x' });
  assert.deepEqual(said(), [[line.id], []], 'one that only waited held nowhere: taking it away is no change of where the line applies');
});
