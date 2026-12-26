/** decisions §۱۰۶: a thought written in «افزودن» is not a note too, and its kind and its section stay hers */
import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { migrate } from './migrations.ts';
import { Repo } from './repo.ts';
import { exportWorkspace, restoreWorkspace } from './workspaceBackup.ts';
import { ownNotes } from '../../src/core/noteRecord.ts';
import { addOption, optionsOf } from '../../src/core/decisionOptions.ts';
import type { Workspace } from '../../src/types/index.ts';

const U = 'u';
const ws = (id: string): Workspace => ({ id, name: id, slug: id, description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' });
const fresh = () => { const db = new Database(':memory:'); migrate(db); const repo = new Repo(db); repo.saveWorkspace(U, ws('w1')); const s = { userId: U, workspaceId: 'w1' }; return { db, repo, s, nodeId: repo.listNodes(s)[0].id }; };
type Fresh = ReturnType<typeof fresh>;
const hers = ({ repo, s }: Pick<Fresh, 'repo' | 's'>) => ownNotes(repo.listNotes(s), repo.listThoughts(s, { includeResolved: true })).map((n) => n.content);

test('migration 41 adds the column and changes no note; an older row is read by its text', () => {
  const db = new Database(':memory:'); migrate(db, 40);
  const repo = new Repo(db); repo.saveWorkspace(U, ws('w1'));
  const s = { userId: U, workspaceId: 'w1' }; const nodeId = repo.listNodes(s)[0].id;
  const put = (id: string, content: string) => db.prepare('INSERT INTO notes (id, user_id, workspace_id, node_id, content, created_at, updated_at) VALUES (?,?,?,?,?,?,?)').run(id, U, 'w1', nodeId, content, '2026-02-01', '2026-02-01');
  put('n1', '[فکر] خرید از دو جا'); put('n2', 'صورت‌جلسهٔ دوشنبه\n[ایده] تخفیف');
  const before = db.prepare('SELECT * FROM notes ORDER BY id').all() as Array<Record<string, unknown>>;
  assert.deepEqual(migrate(db), [41]);
  assert.deepEqual(db.prepare('SELECT * FROM notes ORDER BY id').all(), before.map((r) => ({ ...r, as_thought: null })));
  for (const n of repo.listNotes(s)) { assert.equal(n.asThought, undefined); repo.syncNoteThoughts(s, n); }
  assert.deepEqual(hers({ repo, s }), ['صورت‌جلسهٔ دوشنبه\n[ایده] تخفیف']);
});

test('the case the user met: written with no kind, then called an idea: one open thought, and no note at any step', () => {
  const f = fresh(); const { repo, s, nodeId } = f;
  repo.createNote(s, nodeId, '[فکر] از دو تأمین‌کننده بخریم');
  assert.deepEqual(hers(f), []);
  const t = repo.listThoughts(s)[0];
  repo.reclassifyThought(s, t.id, 'idea');
  repo.reviseThought(s, t.id, 'از سه تأمین‌کننده بخریم');
  assert.deepEqual(hers(f), []);
  assert.deepEqual(repo.listThoughts(s).map((x) => [x.kind, x.text]), [['idea', 'از سه تأمین‌کننده بخریم']]);
  repo.setAsideThought(s, t.id);
  assert.deepEqual(hers(f), [], 'closing a thought does not turn it into a note');
  repo.eraseThoughts(s, [t.id]);
  assert.equal(hers(f).length, 1, 'with no thought left the row is the only place her words are');
});

test('a note of hers stays a note after its only line is marked, also one from before the field', () => {
  const f = fresh(); const { db, repo, s, nodeId } = f;
  const n = repo.createNote(s, nodeId, 'مشتری گفت قیمت بالاست');
  repo.updateNote(s, n.id, '[ایده] مشتری گفت قیمت بالاست');
  assert.equal(hers(f).length, 1);
  repo.updateNote(s, n.id, 'مشتری گفت قیمت بالاست');
  db.prepare('UPDATE notes SET as_thought = NULL').run();
  repo.updateNote(s, n.id, '[ایده] مشتری گفت قیمت بالاست');
  assert.equal(hers(f).length, 1);
});

test('the kind she gave a thought in «فکر» is never taken back by saving its row again (the first option of a decision did)', () => {
  const { repo, s, nodeId } = fresh();
  const n = repo.createNote(s, nodeId, '[فکر] کدام تأمین‌کننده');
  const t = repo.listThoughts(s)[0];
  repo.reclassifyThought(s, t.id, 'open_decision');
  const nodes = repo.listNodes(s);
  repo.updateNote(s, n.id, addOption(repo.getNote(s, n.id)!.content, 0, 'الف', [], nodes));
  assert.equal(repo.getThought(s, t.id)!.kind, 'open_decision');
  assert.equal(optionsOf(repo.getNote(s, n.id)!.content, 0, [], nodes).length, 1);
  // a mark she changes on the line herself still counts
  repo.updateNote(s, n.id, repo.getNote(s, n.id)!.content.replace('[فکر]', '[ایده]'));
  assert.equal(repo.getThought(s, t.id)!.kind, 'idea');
});

test('a thought moved to another section takes its row along; a note of hers stays where she wrote it', () => {
  const { repo, s, nodeId } = fresh();
  const other = repo.listNodes(s).find((x) => x.id !== nodeId)?.id ?? repo.createNode(s, { label: 'دیگر' } as never).id;
  const a = repo.createNote(s, nodeId, '[فکر] الف'); const b = repo.createNote(s, nodeId, 'متن خام\n[ایده] ب');
  for (const t of repo.listThoughts(s)) repo.reviseThought(s, t.id, t.text, { nodeId: other });
  assert.deepEqual([repo.getNote(s, a.id)!.nodeId, repo.getNote(s, b.id)!.nodeId], [other, nodeId]);
});

test('what a note was written as survives a deleted note brought back, and a backup', () => {
  const f = fresh(); const { repo, s, nodeId } = f;
  const n = repo.createNote(s, nodeId, 'مشتری گفت قیمت بالاست');
  const marked = repo.updateNote(s, n.id, '[ایده] مشتری گفت قیمت بالاست');
  repo.deleteNote(s, n.id); repo.restoreNote(s, marked);
  assert.equal(repo.getNote(s, n.id)!.asThought, false);
  const s2 = { userId: U, workspaceId: restoreWorkspace(repo, U, JSON.parse(JSON.stringify(exportWorkspace(repo, s)))).id };
  assert.equal(repo.listNotes(s2).filter((x) => x.asThought === false).length, 1);
});
