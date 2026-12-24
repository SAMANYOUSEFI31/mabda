/** «بخش‌های دیگر» (decisions §۸۷) in storage: one item, one home, other places beside it. An older build's write keeps them, a
 *  removed section leaves them with a Change and comes back with «برگرداندن», and a backup carries them to the restored space. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Repo } from './repo.ts';
import { openDatabase } from './database.ts';
import { removeNode, undoRemoval } from './removal.ts';
import { exportWorkspace, restoreWorkspace } from './workspaceBackup.ts';
import type { Workspace } from '../../src/types/index.ts';

const U = 'local';
const ws = (id: string): Workspace => ({ id, name: id, slug: id, description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' } as Workspace);
function fresh() {
  const repo = new Repo(openDatabase(':memory:'));
  repo.saveWorkspace(U, ws('w1'));
  const s = { userId: U, workspaceId: 'w1' };
  const root = repo.listNodes(s)[0].id;
  const sales = repo.createNode(s, { parentId: root, label: 'فروش' });
  const mkt = repo.createNode(s, { parentId: root, label: 'بازاریابی' });
  const o = repo.createObject(s, { type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: 'قیمت پایه', content: 'قیمت پایه ۵۰۰ هزار تومان است', nodeId: sales.id });
  return { repo, s, root, sales, mkt, o };
}

test('set, kept by a write that does not mention it, cleaned of the home and of unknown sections, cleared by []', () => {
  const { repo, s, sales, mkt, o } = fresh();
  const set = repo.updateObject(s, o.id, { alsoIn: [mkt.id, mkt.id, sales.id, 'nope'] }).object;
  assert.deepEqual(set.alsoIn, [mkt.id], 'one place, never the home, never a section that is not in this space');
  assert.equal(set.version, o.version, 'a place is not a new version of the text');
  // an older open tab sends its fields without «alsoIn»: the stored places stay
  assert.deepEqual(repo.updateObject(s, o.id, { title: 'قیمت پایهٔ تازه' }).object.alsoIn, [mkt.id]);
  // moving the home to the other place: it is the home now, not an «also» as well
  assert.equal(repo.updateObject(s, o.id, { nodeId: mkt.id }).object.alsoIn, undefined);
  repo.updateObject(s, o.id, { nodeId: sales.id, alsoIn: [mkt.id] });
  assert.equal(repo.updateObject(s, o.id, { alsoIn: [] }).object.alsoIn, undefined);
  // every change of place is in the item's history
  assert.ok(repo.listChanges(s, { objectId: o.id }).some((c) => 'alsoIn' in (c.after ?? {})));
});

test('removing the other section takes it off the item, with a Change; «برگرداندن» brings it back', () => {
  const { repo, s, root, mkt, o } = fresh();
  repo.updateObject(s, o.id, { alsoIn: [mkt.id] });
  const r = removeNode(repo, s, mkt.id, { transferTo: root });
  assert.equal(repo.getObjectAny(s, o.id)?.alsoIn, undefined, 'never moved to the target: that would be a claim she did not make');
  assert.ok(repo.listChanges(s, { objectId: o.id }).some((c) => c.reason?.includes('بازاریابی')));
  undoRemoval(repo, s, r.removal.id);
  assert.deepEqual(repo.getObjectAny(s, o.id)?.alsoIn, [mkt.id]);
});

test('a backup carries the places, with the new ids of the restored space; a backup from before has none', () => {
  const { repo, s, mkt, o } = fresh();
  repo.updateObject(s, o.id, { alsoIn: [mkt.id] });
  const b = exportWorkspace(repo, s);
  const back = restoreWorkspace(repo, U, b);
  const s2 = { userId: U, workspaceId: back.id };
  const copy = repo.listObjects(s2).find((x) => x.title === o.title)!;
  const mkt2 = repo.listNodes(s2).find((n) => n.label === 'بازاریابی')!;
  assert.deepEqual(copy.alsoIn, [mkt2.id]);
  const old = JSON.parse(JSON.stringify(b));
  for (const r of old.tables.context_objects) delete r.also_in;
  const s3 = { userId: U, workspaceId: restoreWorkspace(repo, U, old).id };
  assert.equal(repo.listObjects(s3).find((x) => x.title === o.title)?.alsoIn, undefined);
});

test('«پیش‌نویس بماند» keeps only new text aside: other sections alone make no draft; with new text, the text waits and the sections apply', () => {
  const { repo, s, mkt, o } = fresh();
  const only = repo.updateObject(s, o.id, { title: o.title, content: o.content, alsoIn: [mkt.id], asDraft: true }).object;
  assert.deepEqual(only.alsoIn, [mkt.id], 'the place applies now');
  assert.equal(only.draft, undefined, 'no draft: nothing in the text changed');
  assert.equal(only.version, o.version);
  repo.updateObject(s, o.id, { alsoIn: [] });
  const both = repo.updateObject(s, o.id, { title: o.title, content: 'قیمت پایه ۶۰۰ هزار تومان است', alsoIn: [mkt.id], asDraft: true }).object;
  assert.deepEqual(both.alsoIn, [mkt.id], 'the place applies now');
  assert.equal(both.content, o.content, 'the approved text is still the truth');
  assert.equal(both.draft?.content, 'قیمت پایه ۶۰۰ هزار تومان است', 'the new text waits as a draft');
});
