import test from 'node:test';
import assert from 'node:assert/strict';
import { Repo } from './repo.ts';
import { openDatabase } from './database.ts';
import { purgeImpact, purgeObject } from './removal.ts';
import { cleanProps, uiLabel } from '../../src/core/activity.ts';
import type { Workspace } from '../../src/types/index.ts';

const U = 'u1';
const ws = (id: string): Workspace => ({ id, name: 'فضا', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } as unknown as Workspace);

/** every row of every table as text: what a person who opened the database file would read */
// `tables()` works on both engines (SQLite here, Postgres in CI): the same check on each
const everything = (repo: Repo) => repo.db.tables()
  .map((t) => `${t}\n${JSON.stringify(repo.db.prepare(`SELECT * FROM "${t}"`).all())}`).join('\n');

test('erased for good: a card number written in a truth, its edit, a note line and a thought leaves no trace in any table, in either digit script', () => {
  const db = openDatabase(':memory:'); const repo = new Repo(db); repo.saveWorkspace(U, ws('w1'));
  const s = { userId: U, workspaceId: 'w1' };
  const node = repo.listNodes(s)[0].id;
  const CARD = '۶۰۳۷-۹۹۷۱-۲۳۴۵-۶۷۸۹';
  const o = repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'شمارهٔ کارت اشتباهی', content: `شمارهٔ کارت من ${CARD} است.`, nodeId: node });
  repo.updateObject(s, o.id, { content: `شمارهٔ کارت من ${CARD} است (ویرایش).` }, { reason: 'اصلاح ۶۰۳۷-۹۹۷۱' } as never);
  repo.createNote(s, node, 'یادداشت\nکارت 6037-9971-2345-6789 را اشتباهی نوشتم\nخط بی‌خطر');
  repo.updateObject(s, o.id, { status: 'Archived' });
  const impact = purgeImpact(repo, s, o.id);
  purgeObject(repo, s, o.id, { notes: impact.copies.notes.map((n) => n.id), thoughts: impact.copies.thoughts.map((t) => t.id) });
  const all = everything(repo);
  for (const needle of ['6037-9971', '۶۰۳۷-۹۹۷۱', 'شمارهٔ کارت اشتباهی', 'است (ویرایش)']) assert.ok(!all.includes(needle), `no trace of «${needle}»`);
  assert.ok(all.includes('خط بی‌خطر'), 'the rest of the note stays');
});

test('the activity record rejects personal dialog titles and only keeps fixed dialog keys; historical labels stay scrubbed', () => {
  assert.equal(cleanProps({ title: 'حذف دائمی «شمارهٔ کارت ۶۰۳۷»' }), undefined);
  assert.deepEqual(cleanProps({ dialogKey: 'truth', title: 'حذف دائمی «شمارهٔ کارت ۶۰۳۷»' }), { dialogKey: 'truth' });
  assert.equal(uiLabel('حذف دائمی «شمارهٔ کارت ۶۰۳۷»'), 'حذف دائمی …');
  assert.equal(uiLabel('سند: برنامهٔ مالی'), 'سند');
  assert.equal(uiLabel('گفتگوی متمرکز، برنامهٔ مالی'), 'گفتگوی متمرکز');
});
