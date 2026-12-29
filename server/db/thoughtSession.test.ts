/** decisions §۱۸۰: «نشست» is the work on one thought: stored with it, never lost in silence, and no change of the thought */
import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { migrate } from './migrations.ts';
import { Repo } from './repo.ts';
import { findCopies } from './purgeCopies.ts';
import { exportWorkspace, restoreWorkspace } from './workspaceBackup.ts';
import type { ThoughtSession, Workspace } from '../../src/types/index.ts';

const U = 'u';
const ws = (id: string): Workspace => ({ id, name: id, slug: id, description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' });
const fresh = () => {
  const db = new Database(':memory:'); migrate(db); const repo = new Repo(db); repo.saveWorkspace(U, ws('w1'));
  const s = { userId: U, workspaceId: 'w1' }; const nodeId = repo.listNodes(s)[0].id;
  repo.createNote(s, nodeId, '[سؤال] قیمت را بالا ببریم؟');
  const thought = repo.listThoughts(s)[0];
  const item = repo.createObject(s, { nodeId, title: 'قیمت امروز', content: 'ماهی دویست هزار تومان', type: 'Fact', status: 'Confirmed', provenance: 'User Input' });
  return { db, repo, s, nodeId, thought, item };
};

test('migration 44 adds the column and changes no thought', () => {
  const db = new Database(':memory:'); migrate(db, 43);
  assert.deepEqual(migrate(db, 44), [44]);
  assert.ok((db.prepare("SELECT name FROM pragma_table_info('thoughts')").all() as Array<{ name: string }>).some((c) => c.name === 'work_session'));
});

test('a session is kept with its thought, with the version she had, and is no change of the thought', () => {
  const { db, repo, s, thought, item } = fresh();
  const events = () => (db.prepare('SELECT COUNT(*) AS n FROM thought_events').get() as { n: number }).n;
  const before = events();
  const t = repo.saveThoughtSession(s, thought.id, { sources: [{ kind: 'object', id: item.id, version: item.version }], draft: 'شاید ده درصد' }, null);
  assert.deepEqual([t.session?.draft, t.session?.sources], ['شاید ده درصد', [{ kind: 'object', id: item.id, version: item.version }]]);
  assert.equal(t.updatedAt, thought.updatedAt); assert.equal(events(), before);
  repo.updateObject(s, item.id, { content: 'ماهی سیصد هزار تومان' });
  assert.equal(repo.getThought(s, thought.id)!.session!.sources[0].version, item.version, 'the item changed; what she had did not');
  assert.equal(repo.saveThoughtSession(s, thought.id, { sources: [], draft: '' }, t.session!.at).session, undefined, 'nothing in it: there is none');
});

test('a newer session of another tab is not overwritten, and a source that is not there is refused', () => {
  const { repo, s, thought, item } = fresh();
  const first = repo.saveThoughtSession(s, thought.id, { sources: [], draft: 'یک' }, null);
  assert.throws(() => repo.saveThoughtSession(s, thought.id, { sources: [], draft: 'دو' }, null), (e: { code?: string }) => e.code === 'conflict');
  assert.equal(repo.getThought(s, thought.id)!.session!.draft, 'یک');
  const seen = first.session!.at;
  for (const x of [{ kind: 'object', id: 'nope', version: 1 }, { kind: 'object', id: item.id, version: 9 }, { kind: 'thought', id: thought.id }, { kind: 'asset', id: 'nope' }]) assert.throws(() => repo.saveThoughtSession(s, thought.id, { sources: [x] }, seen));
  const other = { userId: 'someone', workspaceId: 'w1' };
  assert.throws(() => repo.saveThoughtSession(other, thought.id, { sources: [], draft: 'x' }, null));
});

test('a thought with work on it is not turned into a note, and a copy of the space points at its own things', () => {
  const { repo, s, thought, item } = fresh();
  repo.saveThoughtSession(s, thought.id, { sources: [{ kind: 'object', id: item.id, version: 1 }], draft: 'متن' }, null);
  assert.throws(() => repo.keepThoughtAsNote(s, thought.id));
  const back = restoreWorkspace(repo, U, JSON.parse(JSON.stringify(exportWorkspace(repo, s))));
  const s2 = { userId: U, workspaceId: back.id };
  const session = repo.listThoughts(s2)[0].session as ThoughtSession;
  assert.equal(session.draft, 'متن');
  assert.equal(session.sources[0].id, repo.listObjects(s2).find((o) => o.title === item.title)!.id);
});

test('erasing an item for good finds its words in the draft too, and does not tick that thought by itself', () => {
  const { repo, s, thought, item } = fresh();
  repo.saveThoughtSession(s, thought.id, { sources: [], draft: 'حالا ماهی دویست هزار تومان می‌گیریم' }, null);
  const found = findCopies(repo, s, repo.getObject(s, item.id)!).thoughts;
  assert.deepEqual(found.map((t) => [t.id, t.sure]), [[thought.id, false]]);
});
