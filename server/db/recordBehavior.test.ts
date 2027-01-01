import assert from 'node:assert/strict';
import test from 'node:test';
import { effectiveObjects } from '../../src/core/effectiveContext.ts';
import { notesInScope, thinkingSpace } from '../../src/core/thinkingSpace.ts';
import { outputFrom } from '../../src/core/draftOutput.ts';
import { forStoring, withVersion } from '../../src/core/outputText.ts';
import { inBranch, outputPlace } from '../../src/core/outputPlace.ts';
import { scopeEffect } from '../../src/core/scopeMove.ts';
import { thoughtItem } from '../../src/core/thinkingMarkers.ts';
import { renderAiRequest } from './aiRequests.ts';
import { openDatabase } from './database.ts';
import { Repo } from './repo.ts';
import { purgeObject } from './removal.ts';
import { exportWorkspace, restoreWorkspace } from './workspaceBackup.ts';

const at = '2026-01-01T00:00:00Z';
function setup(t: { after: (dispose: () => void) => void }) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const repo = new Repo(db);
  const s = { userId: 'local', workspaceId: 'w1' };
  const other = { userId: 'local', workspaceId: 'w2' };
  for (const { userId, workspaceId: id } of [s, other]) repo.saveWorkspace(userId, { id, slug: id, name: id, description: '', todayChatCount: 0, createdAt: at });
  const sales = repo.createNode(s, { label: 'فروش' }).id;
  const retail = repo.createNode(s, { label: 'خرده‌فروشی', parentId: sales }).id;
  const ops = repo.createNode(s, { label: 'عملیات' }).id;
  const external = repo.createNode(other, { label: 'بخش دیگر' }).id;
  return { db, repo, s, other, sales, retail, ops, external };
}

test('unsectioned records survive a new repo read, cannot be branch members via mentions, and can be placed by ID', (t) => {
  const { db, repo, s, other, sales, ops, external } = setup(t);
  const note = repo.createNote(s, '', 'یادداشت تحویل', { asNote: true });
  const backing = repo.createNote(s, '', '[فکر] دربارهٔ @«فروش»');
  const thought = repo.listThoughts(s).find((a) => a.sourceNoteId === backing.id)!;
  const read = new Repo(db), nodes = read.listNodes(s);
  const notes = read.listNotes(s), thoughts = read.listThoughts(s).flatMap((a) => thoughtItem(a) ?? []), objects = read.listObjects(s);
  assert.equal(read.getNote(s, note.id)?.nodeId, '');
  assert.equal(read.getThought(s, thought.id)?.nodeId, '');
  assert.ok(notesInScope(notes, nodes, '').some((a) => a.id === note.id));
  assert.ok(!notesInScope(notes, nodes, sales).some((a) => a.id === note.id));
  assert.deepEqual(thinkingSpace({ objects, notes, nodes, thoughts }, { nodeId: sales }).thoughts, []);
  assert.deepEqual(thinkingSpace({ objects, notes, nodes, thoughts }, { nodeId: '' }).thoughts.map((a) => a.id), [thought.id]);
  assert.throws(() => repo.moveThoughtToNode(s, thought.id, external));
  assert.throws(() => repo.moveNoteToNode(s, note.id, external));
  assert.equal(read.getThought(other, thought.id), undefined);
  assert.equal(read.getNote(other, note.id), undefined);
  assert.equal(repo.moveNoteToNode(s, note.id, sales).id, note.id);
  assert.equal(repo.moveThoughtToNode(s, thought.id, ops).id, thought.id);
  assert.equal(new Repo(db).getNote(s, note.id)?.nodeId, sales);
  assert.equal(new Repo(db).getThought(s, thought.id)?.nodeId, ops);
});

test('one output belongs to its selected sections, and placement editing keeps the used version and output history', (t) => {
  const { db, repo, s, other, sales, retail, ops, external } = setup(t);
  const basis = repo.createObject(s, { type: 'Fact', title: 'زمان تحویل', content: 'دوشنبه', nodeId: ops, provenance: 'User Input' });
  const ref = { id: basis.id, version: basis.version };
  const draft = outputFrom({ id: 'delivery', wid: s.workspaceId, title: 'برنامهٔ تحویل', content: 'نسخهٔ اول برنامه', nodeIds: [sales, ops], basis: [ref], at });
  const nodes = repo.listNodes(s);
  const placement = (d: typeof draft) => outputPlace(d, [basis], nodes);
  const saved = repo.saveDeliverable(s, draft);
  assert.ok(inBranch(placement(saved), nodes, sales) && inBranch(placement(saved), nodes, ops));
  assert.ok(!inBranch(placement(saved), nodes, retail));
  assert.throws(() => repo.saveDeliverable(s, { ...saved, nodeIds: [external] }));
  repo.saveDeliverable(s, { ...saved, content: 'نسخهٔ دوم برنامه' });
  const current = repo.getDeliverable(s, saved.id)!;
  repo.saveDeliverable(s, { ...current, nodeIds: [sales] });
  const read = new Repo(db), one = read.getDeliverable(s, saved.id)!;
  assert.deepEqual(placement(one).nodeIds, [sales]);
  assert.deepEqual(one.usedContext, [ref]);
  assert.equal(read.listTextVersions(s, 'output', one.id)[0].content, saved.content);
  assert.equal(read.getDeliverable(other, one.id), undefined);
  repo.saveDeliverable(s, { ...one, nodeIds: [] });
  assert.equal(read.getDeliverable(s, one.id)?.content, one.content);
  assert.equal(placement(read.getDeliverable(s, one.id)!).kind, 'none');
});

test('basis storage is independent of scope; a sectionless proposal requires both choices and keeps its identity', (t) => {
  const { db, repo, s, other, sales, retail, ops, external } = setup(t);
  const p = repo.createObject(s, { type: 'Principle', status: 'Proposed', title: 'قاعدهٔ تحویل', content: 'به‌موقع تحویل بده', nodeId: '', provenance: 'User Input' });
  const read = new Repo(db), nodes = read.listNodes(s);
  const applies = (id: string) => effectiveObjects(id, read.listObjects(s), nodes, [], at).some((a) => a.id === p.id);
  assert.equal(read.getObject(s, p.id)?.nodeId, '');
  assert.deepEqual([sales, retail, ops].map(applies), [false, false, false]);
  assert.throws(() => repo.updateObject(s, p.id, { status: 'Confirmed', reach: 'global' }), /بخش نگهداری/);
  assert.throws(() => repo.updateObject(s, p.id, { status: 'Confirmed', nodeId: sales }), /دامنهٔ اثر/);
  assert.throws(() => repo.updateObject(s, p.id, { status: 'Needs Review', nodeId: sales }), /دامنهٔ اثر/);
  assert.throws(() => repo.updateObject(s, p.id, { status: 'Confirmed', nodeId: sales, reach: 'position', effectNodeIds: [external] }));
  assert.equal(read.getObject(other, p.id), undefined);
  const accepted = repo.updateObject(s, p.id, { status: 'Confirmed', nodeId: sales, reach: 'position', effectNodeIds: [ops] }).object;
  assert.equal(accepted.id, p.id);
  assert.deepEqual([sales, retail, ops].map(applies), [false, false, true]);
  const moved = repo.updateObject(s, p.id, { nodeId: retail, alsoIn: [sales] }).object;
  assert.equal(moved.version, accepted.version);
  assert.deepEqual([sales, retail, ops].map(applies), [false, false, true]);
  const preview = scopeEffect(nodes, [], read.listObjects(s), moved, { kind: 'node', nodeId: sales }, at);
  assert.deepEqual([new Set(preview.gained), preview.lost], [new Set(['فروش', 'خرده‌فروشی']), ['عملیات']]);
  const updated = repo.updateObject(s, p.id, { effectNodeIds: [sales] }).object;
  assert.equal(updated.nodeId, retail);
  assert.deepEqual([sales, retail, ops].map(applies), [true, true, false]);
  repo.updateObject(s, p.id, { content: 'متن بعدی', asDraft: true });
  assert.equal(read.getObject(s, p.id)?.content, p.content);
  const copy = restoreWorkspace(repo, s.userId, exportWorkspace(repo, s));
  const copyScope = { userId: s.userId, workspaceId: copy.id };
  assert.deepEqual(read.listObjects(copyScope).find((a) => a.title === p.title)?.effectNodeIds, [read.listNodes(copyScope).find((q) => q.label === 'فروش')?.id]);
});

test('output replay reads only the authorized version held in storage; permanent deletion retains no basis text or ID', (t) => {
  const { db, repo, s, other, sales } = setup(t);
  const p = repo.createObject(s, { type: 'Fact', title: 'عنوان قدیمی', content: 'متن قدیمی', nodeId: sales, provenance: 'User Input' });
  const d = repo.saveDeliverable(s, outputFrom({ id: 'delivery', wid: s.workspaceId, title: 'برنامه', content: 'متن خود برنامه', nodeIds: [sales], basis: [{ id: p.id, version: p.version }], at }));
  const earlier = repo.saveDeliverable(s, { ...d, id: 'another', editedAt: at });
  repo.saveDeliverable(s, { ...earlier, content: 'متن تازهٔ برنامه', usedContext: [], editedAt: undefined });
  repo.updateObject(s, p.id, { title: 'عنوان جدید', content: 'متن جدید' });
  repo.updateObject(s, p.id, { status: 'Archived' });
  const read = new Repo(db);
  assert.deepEqual(read.outputBasisVersions(s, d), [{ id: p.id, version: p.version, title: p.title, content: p.content }]);
  assert.deepEqual(read.outputBasisVersions(other, d), []);
  assert.deepEqual(read.outputBasisVersions(s, { ...d, usedContext: [{ id: p.id, version: 987 }] }), []);
  purgeObject(repo, s, p.id);
  const after = read.getDeliverable(s, d.id)!;
  assert.equal(after.removedSources, 1);
  assert.deepEqual(after.usedContext, []);
  assert.deepEqual(read.outputBasisVersions(s, d), []);
  assert.deepEqual(read.listVersions(s, p.id), []);
  assert.ok(!JSON.stringify(after).includes(p.id));
  assert.equal(after.content, d.content);
  const current = read.getDeliverable(s, earlier.id)!;
  const versions = read.listTextVersions(s, 'output', current.id);
  assert.equal(current.removedSources, undefined, 'the current text never rested on the erased item');
  assert.equal(versions[0].output?.removedSources, 1);
  assert.deepEqual(versions[0].output?.usedContext, []);
  assert.ok(!JSON.stringify(versions).includes(p.id));
  assert.equal(forStoring(withVersion(current, versions[0]), current, versions).removedSources, 1);
  assert.equal(forStoring({ ...current, removedSources: 9 }, current).removedSources, undefined, 'a client cannot claim a deletion');
});

test('the text she copies for another tool rests on the effect, not on where an item is kept: a move of storage changes none of it, a change of effect does', (t) => {
  const { repo, s, sales, retail, ops } = setup(t);
  const rule = repo.createObject(s, { type: 'Constraint', status: 'Confirmed', provenance: 'User Input', title: 'بدون تخفیف', content: 'هیچ تخفیفی نمی‌دهیم.', nodeId: sales, reach: 'position', effectNodeIds: [sales] });
  const old = repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'هزینهٔ ارسال', content: 'ارسال چهل هزار تومان است.', nodeId: sales });
  const text = (id: string) => renderAiRequest(repo, s, { kind: 'decision', request: 'برنامهٔ ماه بعد', scopeNodeIds: [id] }, new Date('2026-02-01T00:00:00Z')).markdown.replace(/id="[^"]*"/g, '');
  const says = (id: string) => [rule, old].map((o) => text(id).includes(o.content));
  const before = [sales, retail, ops].map(says);
  assert.deepEqual(before, [[true, true], [true, true], [false, false]]);
  for (const o of [rule, old]) repo.updateObject(s, o.id, { nodeId: ops });
  assert.deepEqual([sales, retail, ops].map(says), before, 'kept elsewhere, the same words go in the same requests');
  for (const o of [rule, old]) repo.updateObject(s, o.id, { reach: 'position', effectNodeIds: [ops] });
  assert.deepEqual([sales, retail, ops].map(says), [[false, false], [false, false], [true, true]]);
});

test('an item from before effect was its own choice keeps its meaning through an edit, a read and a backup; an effect in several branches is not lost by an edit of something else', (t) => {
  const { db, repo, s, sales, retail, ops } = setup(t);
  const make = (title: string, extra: object) => repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title, content: title, nodeId: sales, ...extra } as never).id;
  const old = make('قدیمی', {}), many = make('چندشاخه', { reach: 'position', effectNodeIds: [retail, ops] });
  const labels = (r: Repo, scope: typeof s) => { const nodes = r.listNodes(scope), all = r.listObjects(scope); return Object.fromEntries(all.map((o) => [o.title, [o.effectNodeIds === undefined, nodes.filter((n) => effectiveObjects(n.id, all, nodes, [], at).some((x) => x.id === o.id)).map((n) => n.label).sort()]])); };
  const before = labels(repo, s);
  assert.deepEqual(before, { قدیمی: [true, ['خرده‌فروشی', 'فروش']], چندشاخه: [false, ['خرده‌فروشی', 'عملیات']] });
  for (const id of [old, many]) { repo.updateObject(s, id, { content: 'متن تازه' }); repo.updateObject(s, id, { facets: ['برچسب'] }); }
  assert.deepEqual(labels(new Repo(db), s), before);
  assert.deepEqual(labels(repo, { ...s, workspaceId: restoreWorkspace(repo, s.userId, exportWorkspace(repo, s)).id }), before);
});
