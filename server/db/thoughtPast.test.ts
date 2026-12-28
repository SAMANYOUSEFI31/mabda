/**
 * A thought's history says what was done here (decisions §۱۶۳): a thought that moved with its section says why, in the words its item
 * neighbours use, and a line added to an old note today has today's day.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Thought } from '../../src/types/index.ts';
import { openDatabase } from './database.ts';
import { removeNode, undoRemoval } from './removal.ts';
import { Repo } from './repo.ts';
import { exportWorkspace, restoreWorkspace } from './workspaceBackup.ts';

const s = { userId: 'local', workspaceId: 'w1' };
const fresh = () => {
  const repo = new Repo(openDatabase(':memory:'));
  repo.saveWorkspace(s.userId, { id: 'w1', name: 'w', slug: 'w', description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' } as never);
  return { repo, top: repo.listNodes(s).find((n) => !n.parentId)!.id };
};
const history = (repo: Repo, t: Thought) => repo.getThoughtHistory(s, t.id).entries;
const called = (repo: Repo, text: string) => repo.listThoughts(s, { includeResolved: true }).find((t) => t.text === text)!;

test('a line of a note: one that stood there keeps the note\'s day and the day it became a thought; one added now has only today', () => {
  const { repo, top } = fresh();
  const note = repo.createNote(s, top, 'جمله‌ای که بود\nجملهٔ دوم', { asNote: true });
  repo.db.prepare('UPDATE notes SET created_at = ? WHERE id = ?').run('2026-01-05T00:00:00.000Z', note.id);
  repo.updateNote(s, note.id, '[ایده] جمله‌ای که بود\nجملهٔ دوم\n[ایده] همین حالا نوشتم');
  const stood = called(repo, 'جمله‌ای که بود'), added = called(repo, 'همین حالا نوشتم');
  assert.deepEqual([stood.createdAt.slice(0, 10), history(repo, stood).map((e) => e.kind)], ['2026-01-05', ['created', 'became_thought']]);
  assert.deepEqual([added.createdAt > '2026-01-06', history(repo, added).map((e) => e.kind)], [true, ['created']]);
  // a line only moved and marked is no new line: nothing says it was added today
  repo.updateNote(s, note.id, '[ایده] جملهٔ دوم\n[ایده] جمله‌ای که بود\n[ایده] همین حالا نوشتم');
  assert.equal(called(repo, 'جملهٔ دوم').createdAt.slice(0, 10), '2026-01-05');
});

test('a section removed and brought back: the thought gives the reason the item gives; a move of hers gives none', () => {
  for (const mode of ['move', 'archive'] as const) {
    const { repo, top } = fresh();
    const from = repo.createNode(s, { parentId: top, label: 'کارگاه' }).id, to = repo.createNode(s, { parentId: top, label: 'دفتر' }).id;
    const t = repo.insertThought(s, { nodeId: from, kind: 'idea', text: 'یک فکر' });
    const o = repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'یک واقعیت', content: 'متن', nodeId: from } as never);
    const reasons = () => history(repo, t).filter((e) => e.kind === 'moved').map((e) => e.details.reason);
    const { removal } = removeNode(repo, s, from, { mode, transferTo: to });
    undoRemoval(repo, s, removal.id);
    const [gone, back] = reasons();
    if (mode === 'move') {
      const said = repo.listChanges(s, { objectId: o.id }).sort((a, b) => a.at.localeCompare(b.at)).map((c) => c.reason).filter(Boolean);
      assert.deepEqual([gone!.replace('این فکر', 'این دانش'), back], said);
    } else assert.equal(gone, 'بخش «کارگاه» با زیربخش‌هایش بایگانی شد؛ این فکر به «دفتر» رفت');
    repo.reviseThought(s, t.id, t.text, { nodeId: to });
    assert.equal(reasons().length, 3);
    assert.equal(reasons()[2], undefined, 'her own move needs no reason');
  }
});

test('a backup and its restore keep why a thought moved; an erase leaves nothing of it', () => {
  const { repo, top } = fresh();
  const from = repo.createNode(s, { parentId: top, label: 'کارگاه' }).id;
  const t = repo.insertThought(s, { nodeId: from, kind: 'idea', text: 'یک فکر' });
  removeNode(repo, s, from, { mode: 'move', transferTo: top });
  const copy = restoreWorkspace(repo, s.userId, JSON.parse(JSON.stringify(exportWorkspace(repo, s, new Date()))));
  const there = { ...s, workspaceId: copy.id };
  const twin = repo.listThoughts(there).find((x) => x.text === 'یک فکر')!;
  assert.match(repo.getThoughtHistory(there, twin.id).entries.find((e) => e.kind === 'moved')!.details.reason ?? '', /«کارگاه» حذف شد؛ این فکر به/);
  repo.eraseThoughts(s, [t.id]);
  assert.equal((repo.db.prepare('SELECT count(*) AS n FROM thought_events WHERE thought_id = ?').get(t.id) as { n: number }).n, 0);
});
