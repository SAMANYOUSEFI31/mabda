/**
 * Every way into a state ends what the state ends (2026-12-02 review). The draft of replaced knowledge, a later move of hers that
 * an undo must not overwrite, a second truth on one slot, and the history of a thought that changed section: each was handled on
 * one path and missed on another, because the rule lived on the path and not on the state.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Repo } from './repo.ts';
import { removeNode, undoRemoval } from './removal.ts';
import type { Workspace } from '../../src/types/index.ts';
import { openDatabase } from './database.ts';

const U = 'local';
const fresh = () => { const db = openDatabase(':memory:'); const repo = new Repo(db); repo.saveWorkspace(U, { id: 'w1', name: 'w1', slug: 'w1', description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' } as Workspace); return { repo, s: { userId: U, workspaceId: 'w1' } }; };
const fact = (repo: Repo, s: { userId: string; workspaceId: string }, nodeId: string, title: string, extra: Record<string, unknown> = {}) =>
  repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title, content: `${title} متن`, nodeId, ...extra });

test('nothing waits on a replaced truth, on any way of replacing (supersede, «نگه داشتن این») and its draft is kept with it (§۱۴۱)', () => {
  const { repo, s } = fresh();
  const node = repo.listNodes(s)[0].id;
  const a = fact(repo, s, node, 'الف');
  repo.updateObject(s, a.id, { content: 'پیش‌نویس الف', asDraft: true } as never, { reason: 'پیش‌نویس' });
  assert.ok(repo.getObject(s, a.id)!.draft);
  repo.supersedeObject(s, a.id, { type: 'Fact', provenance: 'User Input', title: 'الف تازه', content: 'x', nodeId: node }, { actor: 'user', reason: 'تازه' });
  assert.deepEqual([repo.getObjectAny(s, a.id)!.draft, repo.getObjectAny(s, a.id)!.heldDraft?.content], [undefined, 'پیش‌نویس الف']);

  const b = fact(repo, s, node, 'ب'), c = fact(repo, s, node, 'ج');
  repo.updateObject(s, b.id, { content: 'پیش‌نویس ب', asDraft: true } as never, { reason: 'پیش‌نویس' });
  repo.supersedeBy(s, b.id, c.id, { actor: 'user', reason: 'نگه داشتن' });
  assert.deepEqual([repo.getObjectAny(s, b.id)!.draft, repo.getObjectAny(s, b.id)!.heldDraft?.content], [undefined, 'پیش‌نویس ب']);
});

test('undo of a section removal leaves a sub-section where she moved it since (a later move of hers is newer than the undo)', () => {
  const { repo, s } = fresh();
  const root = repo.listNodes(s)[0].id;
  const a = repo.createNode(s, { parentId: root, label: 'الف' });
  const b = repo.createNode(s, { parentId: a.id, label: 'ب' });
  const c = repo.createNode(s, { parentId: b.id, label: 'ج' });
  const other = repo.createNode(s, { parentId: root, label: 'دیگر' });
  const r = removeNode(repo, s, b.id, { transferTo: a.id });
  assert.equal(repo.listNodes(s).find((x) => x.id === c.id)!.parentId, a.id);
  repo.moveNode(s, c.id, other.id);
  undoRemoval(repo, s, r.removal.id);
  assert.equal(repo.listNodes(s).find((x) => x.id === c.id)!.parentId, other.id, 'her later move stands');
});

test('undo of an archived branch: knowledge whose slot a newer truth took comes back as a suggestion, never as a second truth', () => {
  const { repo, s } = fresh();
  const root = repo.listNodes(s)[0].id;
  const w = repo.createNode(s, { parentId: root, label: 'قیمت' });
  const old = fact(repo, s, w.id, 'قیمت ماهانه', { slotKey: 'price' });
  const r = removeNode(repo, s, w.id, { mode: 'archive', transferTo: root });
  const newer = fact(repo, s, root, 'قیمت ماهانهٔ تازه', { slotKey: 'price' });
  undoRemoval(repo, s, r.removal.id);
  assert.equal(repo.getObjectAny(s, old.id)!.status, 'Proposed');
  assert.equal(repo.getObject(s, newer.id)!.status, 'Confirmed');
});

test('a thought that changes section with its section (removed, archived, or the removal undone) has the move in its history', () => {
  const { repo, s } = fresh();
  const root = repo.listNodes(s)[0].id;
  const w = repo.createNode(s, { parentId: root, label: 'کارگاه' });
  const t = repo.insertThought(s, { nodeId: w.id, kind: 'idea', text: 'یک فکر' });
  const moves = () => (repo.db.prepare("SELECT before_value AS b, after_value AS a FROM thought_events WHERE thought_id = ? AND event_kind = 'moved' ORDER BY at, rowid").all(t.id) as Array<{ b: string; a: string }>).map((e) => [e.b, e.a]);
  const r = removeNode(repo, s, w.id, { mode: 'archive', transferTo: root });
  assert.deepEqual(moves(), [[w.id, root]]);
  undoRemoval(repo, s, r.removal.id);
  assert.deepEqual(moves(), [[w.id, root], [root, w.id]]);
});
