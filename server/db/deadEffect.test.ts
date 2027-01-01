/**
 * Data written between migration 45 and 46, when a removal left the effect of an item on the section that was gone (decisions §۱۹۵).
 * The old shape is made from a removal of today by taking back exactly what it does now and did not do then.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { openDatabase } from './database.ts';
import { EFFECT_FOLLOWS_AT, moveDeadEffects } from './deadEffect.ts';
import { deadLinks } from './links.ts';
import { dismissRemoval, removeNode, restoreObject, undoRemoval } from './removal.ts';
import { Repo } from './repo.ts';
import { exportWorkspace, restoreWorkspace } from './workspaceBackup.ts';

const s = { userId: 'local', workspaceId: 'w1' };

function old(mode: 'move' | 'archive', then?: (repo: Repo, at: { C: string; D: string }) => void) {
  const repo = new Repo(openDatabase(':memory:'));
  repo.saveWorkspace(s.userId, { id: 'w1', name: 'w', slug: 'w', description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' } as never);
  const section = (label: string) => repo.createNode(s, { label }).id;
  const A = section('A'), B = section('B'), C = section('C'), D = section('D');
  const add = (title: string, nodeId: string, effectNodeIds: string[]) => repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title, content: `متن ${title}`, nodeId, reach: 'position', effectNodeIds } as never).id;
  const ids = { own: add('own', A, [A]), far: add('far', B, [A]), two: add('two', B, [A, D]), safe: add('safe', B, [D]) };
  const before = Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, repo.getObjectAny(s, id)!.effectNodeIds!]));
  const { removal } = removeNode(repo, s, A, { mode, transferTo: C });
  if (mode === 'archive') restoreObject(repo, s, ids.own, C);
  then?.(repo, { C, D });
  for (const [k, id] of Object.entries(ids)) repo.db.prepare('UPDATE context_objects SET effect_nodes = ? WHERE id = ?').run(JSON.stringify(before[k]), id);
  const payload = () => JSON.parse((repo.db.prepare('SELECT payload FROM removal_batches WHERE id = ?').get(removal.id) as { payload: string }).payload) as Record<string, unknown>;
  const { effect: _now, ...was } = payload();
  repo.db.prepare('UPDATE removal_batches SET payload = ? WHERE id = ?').run(JSON.stringify(was), removal.id);
  const effect = () => Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, repo.getObjectAny(s, id)!.effectNodeIds]));
  const words = () => repo.db.prepare('SELECT id, title, content, version, node_id, updated_at FROM context_objects ORDER BY id').all();
  return { repo, removal, A, B, C, D, ids, before, effect, words };
}

test('an effect left behind goes where its removal took the content; no text, version or section changes, each item says it, and a second run finds nothing', () => {
  const w = old('move'), words = w.words();
  assert.deepEqual(deadLinks(w.repo.db), ['context_objects.effect_nodes: 3']);
  assert.equal(moveDeadEffects(w.repo.db), 3);
  assert.deepEqual(w.effect(), { own: [w.C], far: [w.C], two: [w.C, w.D], safe: [w.D] });
  assert.deepEqual([w.words(), deadLinks(w.repo.db), moveDeadEffects(w.repo.db)], [words, [], 0]);
  const said = w.repo.listChanges(s, { objectId: w.ids.far }).filter((c) => c.actor === 'system');
  assert.deepEqual(said.map((c) => [c.before, c.after]), [[{ effectNodeIds: [w.A] }, { effectNodeIds: [w.C] }]], 'where it pointed is kept, so it can be told and taken back');
  undoRemoval(w.repo, s, w.removal.id);
  assert.deepEqual(w.effect(), w.before, 'the removal can still be brought back, whole');
});

test('from an archived branch: what was kept elsewhere only leaves it, what has come back applies where it is', () => {
  const w = old('archive');
  moveDeadEffects(w.repo.db);
  assert.deepEqual(w.effect(), { own: [w.C], far: [], two: [w.D], safe: [w.D] });
});

test('a cleared record says nothing of where the content went: the effect leaves the gone section and is not guessed', () => {
  const w = old('move');
  dismissRemoval(w.repo, s, w.removal.id);
  moveDeadEffects(w.repo.db);
  assert.deepEqual(w.effect(), { own: [], far: [], two: [w.D], safe: [w.D] });
});

test('two removals, one after the other: the effect follows both', () => {
  const w = old('move', (repo, { C, D }) => { removeNode(repo, s, C, { transferTo: D }); });
  moveDeadEffects(w.repo.db);
  assert.deepEqual(w.effect(), { own: [w.D], far: [w.D], two: [w.D], safe: [w.D] });
});

test('a backup from before is put right as it comes in', () => {
  const w = old('move');
  const b = { ...exportWorkspace(w.repo, s), schemaVersion: EFFECT_FOLLOWS_AT - 1 };
  const into = new Repo(openDatabase(':memory:'));
  const s2 = { ...s, workspaceId: restoreWorkspace(into, s.userId, b).id };
  const label = new Map(into.listNodes(s2).map((n) => [n.id, n.label]));
  assert.deepEqual(Object.fromEntries(into.listObjects(s2).map((o) => [o.title, o.effectNodeIds?.map((id) => label.get(id))])), { own: ['C'], far: ['C'], two: ['C', 'D'], safe: ['D'] });
});
