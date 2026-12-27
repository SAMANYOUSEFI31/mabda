import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { migrate } from './migrations.ts';
import { Repo } from './repo.ts';
import { optionsOf, addOption } from '../../src/core/decisionOptions.ts';
import type { Workspace } from '../../src/types/index.ts';

const U = 'test-user';
const ws = (id: string): Workspace => ({ id, name: id, slug: id, description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' });
const fresh = () => {
  const db = new Database(':memory:');
  migrate(db);
  const repo = new Repo(db);
  repo.saveWorkspace(U, ws('w1'));
  const s = { userId: U, workspaceId: 'w1' };
  const nodeId = repo.listNodes(s)[0]?.id ?? 'business';
  return { repo, s, nodeId };
};

test('«کنار گذاشتن» closes an open thought (kept, with history) and «واگرد» opens it again', () => {
  const { repo, s, nodeId } = fresh();
  const t = repo.insertThought(s, { kind: 'idea', text: 'یک ایدهٔ اشتباهی', nodeId });
  const closed = repo.setAsideThought(s, t.id);
  assert.equal(closed.status, 'resolved');
  assert.equal(closed.resolvedObjectId, undefined);
  assert.equal(repo.listThoughts(s).some((x) => x.id === t.id), false, 'not among the open thoughts');
  const back = repo.reopenThought(s, t.id);
  assert.equal(back.status, 'open');
  const kinds = repo.getThoughtHistory(s, t.id).entries.map((e) => e.kind);
  assert.ok(kinds.includes('set_aside') && kinds.includes('reopened'));
});

test('a refused proposal made from a thought gives the thought back; its «واگرد» closes it again', () => {
  const { repo, s, nodeId } = fresh();
  const t = repo.insertThought(s, { kind: 'idea', text: 'قیمت ماهانه ثابت می‌ماند', nodeId });
  const o = repo.createObject(s, { type: 'Fact', status: 'Proposed', provenance: 'User Input', title: 'قیمت ثابت', content: t.text, nodeId, source: { kind: 'note', thoughtId: t.id, quote: t.text, at: '2026-01-01T00:00:00Z' } });
  assert.equal(repo.getThought(s, t.id)!.status, 'resolved');
  repo.updateObject(s, o.id, { status: 'Archived' });
  assert.equal(repo.getThought(s, t.id)!.status, 'open', 'rejecting the proposal reopens its thought');
  repo.updateObject(s, o.id, { status: 'Proposed' });
  const again = repo.getThought(s, t.id)!;
  assert.equal(again.status, 'resolved');
  assert.equal(again.resolvedObjectId, o.id);
});

test('archiving CONFIRMED knowledge does not reopen the thought it came from', () => {
  const { repo, s, nodeId } = fresh();
  const t = repo.insertThought(s, { kind: 'idea', text: 'یک واقعیت', nodeId });
  const o = repo.createObject(s, { type: 'Fact', status: 'Proposed', provenance: 'User Input', title: 'واقعیت', content: t.text, nodeId, source: { kind: 'note', thoughtId: t.id, quote: t.text, at: '2026-01-01T00:00:00Z' } });
  repo.updateObject(s, o.id, { status: 'Confirmed' });
  repo.updateObject(s, o.id, { status: 'Archived' });
  assert.equal(repo.getThought(s, t.id)!.status, 'resolved');
});

test('a derived open decision gets a line of its own for its options, and adding options keeps the same thought', () => {
  const { repo, s, nodeId } = fresh();
  const parent = repo.insertThought(s, { kind: 'idea', text: 'شاید دفتر را عوض کنیم', nodeId });
  const { thought: d } = repo.deriveThought(s, { parentIds: [parent.id], nodeId, kind: 'open_decision', text: 'کدام محله؟' });
  assert.equal(d.sourceNoteId, undefined);
  const { thought, note } = repo.anchorDecisionNote(s, d.id);
  assert.ok(note);
  assert.equal(thought.sourceNoteId, note!.id);
  const content = addOption(addOption(note!.content, thought.sourceLine!, 'ونک', [], []), thought.sourceLine!, 'تجریش', [], []);
  repo.updateNote(s, note!.id, content);
  const open = repo.listThoughts(s).filter((x) => x.kind === 'open_decision');
  assert.equal(open.length, 1, 'no twin thought from the note');
  assert.equal(open[0].id, d.id);
  assert.deepEqual(optionsOf(content, open[0].sourceLine!, [], []).map((o) => o.title), ['ونک', 'تجریش']);
  assert.equal(repo.anchorDecisionNote(s, d.id).note, undefined, 'a second call keeps the line it has');
});

test('reviseThought can move a thought to another section atomically, recording a moved event without a fake text revision', () => {
  const { repo, s, nodeId } = fresh();
  const target = repo.createNode(s, { label: 'بخش مقصد' });
  const t = repo.insertThought(s, { kind: 'idea', text: 'فکر جابه‌جاشونده', nodeId });

  const movedOnly = repo.reviseThought(s, t.id, t.text, { nodeId: target.id });
  assert.equal(movedOnly.thought.nodeId, target.id);
  assert.equal(movedOnly.thought.version ?? 1, 1, 'moving without changing words keeps the same version');
  assert.equal(movedOnly.revisions.length, 0, 'no spurious text revision');

  const hist = repo.getThoughtHistory(s, t.id).entries;
  const moveEv = hist.find((e) => e.kind === 'moved');
  assert.ok(moveEv, 'moved event recorded in history');
  assert.equal(moveEv?.details.beforeNodeId, nodeId);
  assert.equal(moveEv?.details.afterNodeId, target.id);

  assert.throws(() => repo.reviseThought(s, t.id, t.text, { nodeId: 'missing_node' }), /بخش مقصد وجود ندارد/);
  assert.throws(() => repo.reviseThought(s, t.id, t.text, { nodeId: '' }), /بخش مقصد وجود ندارد/);
});

test('§۸۴ free writing: a note line «[فکر] …» is a thought with no kind; it can be given a kind and cleared again; the note text is untouched', () => {
  const { repo, s, nodeId } = fresh();
  const n = repo.createNote(s, nodeId, '[فکر] مشتری گفت قیمت بالاست');
  const t = repo.listThoughts(s).find((x) => x.sourceNoteId === n.id);
  assert.ok(t, 'the line became a thought');
  assert.equal(t!.kind, null);
  assert.equal(t!.text, 'مشتری گفت قیمت بالاست');
  assert.equal(repo.reclassifyThought(s, t!.id, 'idea').kind, 'idea');
  assert.equal(repo.reclassifyThought(s, t!.id, null).kind, null);
  assert.equal(repo.listNotes(s).find((x) => x.id === n.id)!.content, '[فکر] مشتری گفت قیمت بالاست', 'her note is never rewritten');
});

test('the history of a thought says what it became as it stands today: the item by name and status, the section, or nothing once it is gone', () => {
  const { repo, s, nodeId } = fresh();
  const t = repo.insertThought(s, { kind: 'idea', text: 'قیمت ماهانه ثابت می‌ماند', nodeId });
  const o = repo.createObject(s, { type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: 'قیمت ثابت', content: t.text, nodeId, source: { kind: 'note', thoughtId: t.id, quote: t.text, at: 't' } }, undefined, { byHand: true });
  assert.deepEqual(repo.getThoughtHistory(s, t.id).made, { [o.id]: { object: { id: o.id, title: 'قیمت ثابت', status: 'Confirmed' } } });
  repo.updateObject(s, o.id, { title: 'قیمت' }); repo.updateObject(s, o.id, { status: 'Archived' });
  assert.deepEqual(repo.getThoughtHistory(s, t.id).made[o.id], { object: { id: o.id, title: 'قیمت', status: 'Archived' } });
  const n = repo.insertThought(s, { kind: 'idea', text: 'کارگاه', nodeId });
  repo.resolveThought(s, n.id, { nodeId });
  assert.deepEqual(Object.keys(repo.getThoughtHistory(s, n.id).made), [nodeId]);
});

test('a thought\'s path: a whole note brings its earlier texts, a line of a note leaves that note its own; a thought made of several names each, and an erased one is gone', () => {
  const { repo, s, nodeId } = fresh();
  const whole = repo.createNote(s, nodeId, 'متن اول', { asNote: true });
  repo.updateNote(s, whole.id, 'متن دوم');
  const t = repo.noteToThought(s, whole.id).thought;
  const line = repo.createNote(s, nodeId, 'جلسه\nخط دوم', { asNote: true });
  repo.updateNote(s, line.id, 'جلسه\n[ایده] خط دوم');
  const l = repo.listThoughts(s).find((x) => x.sourceNoteId === line.id)!;
  const h = repo.getThoughtHistory(s, t.id), hl = repo.getThoughtHistory(s, l.id);
  assert.ok(h.entries.some((e) => e.kind === 'became_thought') && hl.entries.some((e) => e.kind === 'became_thought'));
  assert.ok(h.noteTexts.some((v) => v.content === 'متن اول'));
  assert.deepEqual(hl.noteTexts, []);
  const id = repo.deriveThought(s, { parentIds: [t.id, l.id], nodeId, kind: 'idea', text: 'هر دو با هم' }).thought.id;
  assert.deepEqual(repo.getThoughtHistory(s, id).parents.map((p) => p.text).sort(), ['خط دوم', 'متن دوم']);
  repo.eraseThoughts(s, [t.id]);
  assert.deepEqual(repo.getThoughtHistory(s, id).parents.map((p) => p.text), ['خط دوم']);
});
