/** CORE-09 and CORE-10: replacing knowledge keeps its exceptions, and history cannot be replaced again. */
import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { migrate } from './migrations.ts';
import { Repo } from './repo.ts';
import type { Workspace } from '../../src/types/index.ts';
import { openDatabase } from './database.ts';
import { archivedObjects, restoreObject } from './removal.ts';
import { basisChanges } from '../../src/core/changeLog.ts';
import { exportWorkspace, restoreWorkspace } from './workspaceBackup.ts';

const U = 'person_x';
function fresh() {
  const db = openDatabase(':memory:');
  const repo = new Repo(db);
  repo.saveWorkspace(U, { id: 'w1', name: 'w1', slug: 'w1', description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' } as Workspace);
  const s = { userId: U, workspaceId: 'w1' };
  const top = repo.createNode(s, { label: 'فروشگاه' });
  const sub = repo.createNode(s, { parentId: top.id, label: 'مشتری ویژه' });
  return { repo, s, top, sub };
}

test('CORE-09: replacing a red line keeps the exception of the sub-section (before: the red line came back there)', () => {
  const { repo, s, top, sub } = fresh();
  const red = repo.createObject(s, { type: 'Constraint', provenance: 'User Input', title: 'بدون تخفیف', content: 'تخفیف نداریم', nodeId: top.id, reach: 'position' });
  const vip = repo.createObject(s, { type: 'Decision', provenance: 'User Input', title: 'ویژه', content: 'برای مشتری ویژه تخفیف داریم', nodeId: sub.id });
  repo.setOverride(s, vip.id, red.id, { actor: 'user', reason: 'مشتری ویژه قاعدهٔ خودش را دارد' });
  const { object: red2 } = repo.supersedeObject(s, red.id, { type: 'Constraint', provenance: 'User Input', title: 'بدون تخفیف', content: 'هیچ تخفیفی نداریم', nodeId: top.id, reach: 'position' });
  assert.deepEqual(repo.overridesOf(s, vip.id).sort(), [red.id, red2.id].sort());
  // the excepting item replaced: its exception follows it too
  const { object: vip2 } = repo.supersedeObject(s, vip.id, { type: 'Decision', provenance: 'User Input', title: 'ویژه', content: 'برای مشتری ویژه ۱۰٪', nodeId: sub.id });
  assert.ok(repo.overridesOf(s, vip2.id).includes(red2.id));
  // moved to the top section, the exception would no longer make sense: it is not invented
  const { object: vip3 } = repo.supersedeObject(s, vip2.id, { type: 'Decision', provenance: 'User Input', title: 'ویژه', content: 'x', nodeId: top.id });
  assert.deepEqual(repo.overridesOf(s, vip3.id), []);
});

test('CORE-10: an archived or already replaced item cannot be replaced (before: an archived item could be)', () => {
  const { repo, s, top } = fresh();
  const a = repo.createObject(s, { type: 'Fact', provenance: 'User Input', title: 'الف', content: 'الف', nodeId: top.id });
  const b = repo.createObject(s, { type: 'Fact', provenance: 'User Input', title: 'ب', content: 'ب', nodeId: top.id });
  const c = repo.createObject(s, { type: 'Fact', provenance: 'User Input', title: 'ج', content: 'ج', nodeId: top.id });
  repo.updateObject(s, a.id, { status: 'Archived' });
  assert.throws(() => repo.supersedeObject(s, a.id, { type: 'Fact', provenance: 'User Input', title: 'x', content: 'x', nodeId: top.id }), /بایگانی/);
  assert.throws(() => repo.supersedeBy(s, a.id, b.id), /بایگانی/);
  assert.throws(() => repo.supersedeBy(s, b.id, a.id), /بایگانی/, 'an archived item cannot win either');
  repo.supersedeBy(s, b.id, c.id);
  assert.throws(() => repo.supersedeBy(s, b.id, c.id), /جایگزین/, 'a second replacement would rewrite who replaced it');
  assert.equal(repo.getObject(s, b.id)!.supersededById, c.id);
});

test('1B-4.2: a replacement keeps what the form said beyond the text (examples, reach, dimensions) and can remove them', () => {
  const { repo, s, top } = fresh();
  const red = repo.createObject(s, { type: 'Constraint', provenance: 'User Input', title: 'بدون تخفیف', content: 'تخفیف نداریم', nodeId: top.id, reach: 'global', facets: ['قیمت'], examples: [{ kind: 'good', text: 'هدیه' }] } as never);
  const { object: red2 } = repo.supersedeObject(s, red.id, { type: 'Constraint', provenance: 'User Input', title: 'بدون تخفیف', content: 'هیچ تخفیفی نداریم', nodeId: top.id, reach: 'position', facets: ['قیمت', 'فروش'], examples: [{ kind: 'bad', text: 'کد تخفیف' }] } as never);
  assert.equal(red2.reach, 'position');
  assert.deepEqual(red2.facets, ['قیمت', 'فروش'], 'before: the dimensions were dropped on every replacement');
  assert.deepEqual(red2.examples?.map((e) => e.text), ['کد تخفیف'], 'before: the old examples came back');
  // not sent: the old ones stay (the server never invents an empty version); sent empty: removed
  const { object: red3 } = repo.supersedeObject(s, red2.id, { type: 'Constraint', provenance: 'User Input', title: 'بدون تخفیف', content: 'باز هم', nodeId: top.id });
  assert.deepEqual(red3.facets, ['قیمت', 'فروش']);
  const { object: red4 } = repo.supersedeObject(s, red3.id, { type: 'Constraint', provenance: 'User Input', title: 'بدون تخفیف', content: 'آخر', nodeId: top.id, facets: [], examples: [] } as never);
  assert.equal(red4.facets, undefined);
  assert.equal(red4.examples, undefined);
});

test('§۱۱۴: «تغییرهای مبنا» read from the real log: what left the basis still says so; a refused suggestion is not in it, but is kept in «بایگانی» with its reason', () => {
  const { repo, s, top } = fresh();
  const mk = (title: string, status: 'Confirmed' | 'Proposed') => repo.createObject(s, { type: 'Fact', provenance: 'User Input', title, content: title, nodeId: top.id, status });
  const [archived, replaced, flagged, lost, winner] = ['بایگانی', 'جایگزین', 'علامت', 'بازنده', 'برنده'].map((t) => mk(t, 'Confirmed'));
  const [refused, taken] = ['رد', 'قبول'].map((t) => mk(t, 'Proposed'));
  repo.updateObject(s, archived.id, { status: 'Archived' });
  const next = repo.supersedeObject(s, replaced.id, { type: 'Fact', provenance: 'User Input', title: 'جایگزین', content: 'تازه', nodeId: top.id }).object;
  repo.updateObject(s, flagged.id, { status: 'Needs Review' }); repo.updateObject(s, flagged.id, { status: 'Archived' });
  repo.supersedeBy(s, lost.id, winner.id);
  repo.updateObject(s, refused.id, { content: 'رد ۲' }); repo.updateObject(s, refused.id, { status: 'Archived' }, { reason: 'درست نبود' });
  // approved and corrected in one step
  repo.updateObject(s, taken.id, { status: 'Confirmed', content: 'قبول ۲' });
  const kinds = (id: string) => basisChanges(repo.listChanges(s), repo.listObjects(s)).filter((c) => c.objectId === id).map((c) => c.kind);
  assert.deepEqual(kinds(archived.id), ['archived', 'created']);
  assert.deepEqual(kinds(replaced.id), ['superseded', 'created']);
  assert.deepEqual(kinds(next.id), ['created']);
  assert.deepEqual(kinds(flagged.id), ['archived', 'status_changed', 'created']);
  assert.deepEqual(kinds(lost.id), ['contradiction_resolved', 'created']);
  assert.ok(kinds(taken.id).includes('proposal_accepted') && !kinds(taken.id).includes('created'));
  assert.deepEqual(kinds(refused.id), []);
  assert.ok(archivedObjects(repo, s).some((o) => o.id === refused.id), 'found in «بایگانی»');
  const last = repo.listChanges(s, { objectId: refused.id }).at(-1)!;
  assert.deepEqual([last.kind, last.reason], ['proposal_rejected', 'درست نبود']);
  // brought back it waits again, and is in the list only when it is approved
  restoreObject(repo, s, refused.id); assert.deepEqual(kinds(refused.id), []);
  repo.updateObject(s, refused.id, { status: 'Confirmed' }); assert.deepEqual(kinds(refused.id), ['proposal_accepted']);
});

test('§۱۳۸: a row that still says «Needs Review» is read as truth with a mark; its word stays in the row, the history and a backup until she answers', () => {
  const { repo, s, top } = fresh();
  const word = (id: string, sc = s) => (repo.db.prepare('SELECT status FROM context_objects WHERE id = ? AND workspace_id = ?').get(id, sc.workspaceId) as { status: string }).status;
  const o = repo.createObject(s, { type: 'Fact', provenance: 'User Input', title: 'قیمت', content: 'ده', nodeId: top.id });
  repo.db.prepare("UPDATE context_objects SET status = 'Needs Review' WHERE id = ?").run(o.id); // as older data has it
  const read = repo.getObject(s, o.id)!;
  assert.deepEqual([read.status, read.reviewMark], ['Confirmed', true]);
  // another edit neither answers the question nor writes a status record
  repo.updateObject(s, o.id, { facets: ['مالی'] });
  assert.equal(word(o.id), 'Needs Review');
  assert.ok(!repo.listChanges(s, { objectId: o.id }).some((c) => c.kind === 'status_changed'));
  // a new wording of a truth waits as a draft: the text in force is not replaced without her approval
  const edited = repo.updateObject(s, o.id, { content: 'یازده', asDraft: true }).object;
  assert.deepEqual([edited.content, edited.draft?.content], ['ده', 'یازده']);
  // an older backup, and one made now, bring the same item back
  const copy = restoreWorkspace(repo, s.userId, exportWorkspace(repo, s));
  const back = repo.listObjects({ userId: s.userId, workspaceId: copy.id }).find((x) => x.title === 'قیمت')!;
  assert.deepEqual([back.status, back.reviewMark], ['Confirmed', true]);
  // archived and brought back, it is what it was
  repo.updateObject(s, o.id, { status: 'Archived' });
  assert.equal(repo.listChanges(s, { objectId: o.id }).at(-1)!.before!.status, 'Needs Review', 'the history keeps the word it always kept');
  restoreObject(repo, s, o.id);
  assert.equal(repo.getObject(s, o.id)!.reviewMark, true);
  // «هنوز درست است»
  repo.acceptReview(s, o.id);
  assert.equal(word(o.id), 'Confirmed');
  assert.equal(repo.getObject(s, o.id)!.reviewMark, undefined);
  // an older open copy may still send the word
  assert.equal(repo.updateObject(s, o.id, { status: 'Needs Review' }).object.reviewMark, true);
  assert.equal(word(o.id), 'Needs Review');
});
