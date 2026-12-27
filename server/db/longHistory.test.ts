/**
 * A long history hides nothing. The log was read with a silent cap (the OLDEST 5000 rows): from the 5001st change on, a new edit
 * reached neither the list of changes nor «قدیمی» / «به‌روز نیست», whose silence reads as «all is current». A cap on the newest rows would
 * be wrong too: an item's last answer can be older than any number of changes elsewhere.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from './database.ts';
import { Repo } from './repo.ts';
import { needsReview } from '../../src/core/decisionGraph.ts';
import type { GeneratedDeliverable, Workspace } from '../../src/types/index.ts';

const U = 'person_x';
const DAY = 86_400_000;
const at = (ms: number) => new Date(ms).toISOString();

/** `n` edits of an unrelated item, one second apart from `from` */
function busy(repo: Repo, s: { userId: string; workspaceId: string }, objectId: string, n: number, from: number) {
  repo.db.transaction(() => {
    for (let i = 0; i < n; i++) repo.recordChange(s, { objectId, fromVersion: 1, toVersion: 1, kind: 'edited', before: { content: `متن ${i}` }, after: { content: `متن ${i + 1}` }, at: at(from + i * 1000) });
  })();
}

function space() {
  const repo = new Repo(openDatabase(':memory:'));
  repo.saveWorkspace(U, { id: 'w1', name: 'w1', slug: 'w1', description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' } as Workspace);
  const s = { userId: U, workspaceId: 'w1' };
  const node = repo.createNode(s, { label: 'فروشگاه' });
  const make = (title: string) => repo.createObject(s, { type: 'Fact', provenance: 'User Input', status: 'Confirmed', title, content: title, nodeId: node.id });
  const base = make('اجارهٔ مغازه'), rests = make('قیمت فروش'), other = make('ساعت کار');
  repo.setDependencies(s, rests.id, [base.id]);
  // all of it happened long before the busy stretch
  repo.db.prepare('UPDATE context_changes SET at = ?').run(at(Date.now() - 40 * DAY));
  repo.db.prepare('UPDATE context_objects SET created_at = ?').run(at(Date.now() - 40 * DAY));
  return { repo, s, base, rests, other };
}
const reviewed = (repo: Repo, s: { userId: string; workspaceId: string }) => needsReview(repo.listObjects(s), repo.listRelationships(s), repo.state(s).changes);

test('after more than 5000 changes, a new edit is still in the log, still makes what rests on it «قدیمی», and the output «به‌روز نیست»', () => {
  const { repo, s, base, rests, other } = space();
  busy(repo, s, other.id, 5200, Date.now() - 20 * DAY);
  const out = repo.saveDeliverable(s, { id: 'd1', workspaceId: 'w1', title: 'برگهٔ قیمت', content: 'متن', type: 'Document', createdAt: at(Date.now() - DAY), usedContext: [{ id: rests.id, title: rests.title, version: rests.version }] } as unknown as GeneratedDeliverable);
  assert.equal(reviewed(repo, s).size, 0);
  repo.updateObject(s, base.id, { content: 'اجاره دو برابر شد' });
  const log = repo.state(s).changes;
  assert.equal(log.at(-1)?.objectId, base.id, 'the newest change is the last row');
  assert.ok(reviewed(repo, s).has(rests.id), 'what rests on it is asked about');
  assert.deepEqual(repo.computeStale(s).map((x) => x.deliverableId), [out.id]);
});

test('an answer older than 5000 later changes still counts: the item is not asked about again', () => {
  const { repo, s, base, rests, other } = space();
  repo.recordChange(s, { objectId: base.id, fromVersion: 1, toVersion: 2, kind: 'edited', before: { content: 'الف' }, after: { content: 'ب' }, at: at(Date.now() - 30 * DAY) });
  assert.ok(reviewed(repo, s).has(rests.id));
  repo.recordChange(s, { objectId: rests.id, fromVersion: 1, toVersion: 1, kind: 'review_accepted', at: at(Date.now() - 29 * DAY) });
  busy(repo, s, other.id, 5200, Date.now() - 20 * DAY);
  assert.equal(reviewed(repo, s).has(rests.id), false);
  // the change itself, older than all of those, still makes something that never answered it «قدیمی»
  repo.db.prepare("DELETE FROM context_changes WHERE kind = 'review_accepted'").run();
  assert.ok(reviewed(repo, s).has(rests.id));
});
