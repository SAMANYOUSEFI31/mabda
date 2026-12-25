import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from './db/database.ts';
import { Repo } from './db/repo.ts';
import { cardExtractThen, countCutNotes } from './cutNotes.ts';

const long = Array.from({ length: 90 }, (_, i) => `واژهٔ${i}`).join(' ');

test('the count finds notes with the exact trace, says how many have the whole text in a thought, and gives numbers only (§۹۴)', () => {
  const db = openDatabase(':memory:'); const repo = new Repo(db); const s = { userId: 'u', workspaceId: 'w' };
  repo.saveWorkspace('u', { id: 'w', name: 'w', createdAt: '2026-12-01T00:00:00Z' } as never);
  const node = repo.createNode(s, { label: 'بخش' }).id;
  const cut = (text: string) => { const n = repo.createNote(s, node, text); repo.updateNote(s, n.id, cardExtractThen(text)); };
  cut(long);                      // plain prose: in no table
  cut(`[فرض] ${long}`);           // the thought keeps its text
  cut(`[فکر] ${long}`);           // the thought was cut too: its history has it
  repo.createNote(s, node, long); // whole
  repo.createNote(s, node, 'یادداشت کوتاهی که خودش با … تمام می‌شود…');
  const before = JSON.stringify(repo.listNotes(s));
  assert.deepEqual(countCutNotes(db), { cut: 3, inThoughts: 2 });
  assert.equal(JSON.stringify(repo.listNotes(s)), before, 'nothing was written');
  db.close();
});
