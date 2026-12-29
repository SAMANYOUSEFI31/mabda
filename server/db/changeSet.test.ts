import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from './database.ts';
import { Repo } from './repo.ts';
import { KINDS, nothingYet, ROW_OF, spaceChanged, WHOLES } from './changeSet.ts';
import { newJournal } from './repo/changes.ts';

const S = { userId: 'local', workspaceId: 'w' };

test('each list names every table it is read from, so no write to one of them goes unsaid (§۱۵۵)', () => {
  const db = openDatabase(':memory:');
  const seen = new Set<string>();
  const names = db.tables();
  const listening = new Proxy(db, { get: (of, k) => {
    if (k === 'prepare') return (sql: string) => { for (const m of sql.matchAll(/\b(?:FROM|JOIN)\s+"?(\w+)/gi)) if (names.includes(m[1])) seen.add(m[1]); return of.prepare(sql); };
    const v = Reflect.get(of, k, of) as unknown; return typeof v === 'function' ? v.bind(of) : v;
  } });
  const repo = new Repo(listening);
  repo.saveWorkspace(S.userId, { id: 'w', name: 'آزمون', createdAt: '2026-12-28T00:00:00Z' } as never);
  const node = repo.listNodes(S)[0].id;
  // one row of each, so that a reading that asks again for each row does so
  repo.createNote(S, node, '[ایده] یک فکر');
  repo.createFile(S, { name: 'a.txt', mime: 'text/plain', sizeBytes: 1, rawText: 'x', tokens: 1 });
  repo.saveDeliverable(S, { id: 'd', workspaceId: 'w', specId: 'custom', deliverableId: 'x', title: 'خ', content: 'متن', sourcePackId: 'p', usedContext: [], createdAt: '2026-12-28T00:00:00Z' } as never);
  for (const [k, kind] of Object.entries({ ...KINDS, ...WHOLES }) as Array<[string, { tables: object; read: (r: Repo, s: typeof S) => unknown }]>) {
    seen.clear(); kind.read(repo, S);
    assert.deepEqual([...seen].sort(), Object.keys(kind.tables).sort(), k);
  }
  db.close();
});
test('a write that no code says is told all the same, and only its own rows are read, however large the space is (§۱۵۵)', () => {
  const db = openDatabase(':memory:'), repo = new Repo(db);
  repo.saveWorkspace(S.userId, { id: 'w', name: 'آزمون', createdAt: '2026-12-28T00:00:00Z' } as never);
  const node = repo.listNodes(S)[0].id;
  const notes = Array.from({ length: 30 }, (_, i) => repo.createNote(S, node, `یادداشت ${i}`));
  repo.journal = { ...newJournal(), touched: { ...nothingYet(S), check: undefined } };
  repo.db.prepare('UPDATE notes SET content = ? WHERE id = ?').run('تازه', notes[3].id);
  repo.db.prepare('DELETE FROM notes WHERE id = ?').run(notes[4].id);
  const said = spaceChanged(repo, repo.journal.touched!)!;
  repo.journal = undefined;
  assert.deepEqual(Object.keys(said.kinds), ['notes']);
  assert.deepEqual(said.kinds.notes, { rows: [{ ...repo.getNote(S, notes[3].id)! }], gone: [notes[4].id] });
  db.close();
});
test('in test runs an act that changes a row without its write being noted fails; so does a row that is renamed in place', () => {
  const db = openDatabase(':memory:'), repo = new Repo(db);
  repo.saveWorkspace(S.userId, { id: 'w', name: 'آزمون', createdAt: '2026-12-28T00:00:00Z' } as never);
  const n = repo.createNote(S, repo.listNodes(S)[0].id, 'یک');
  const t = { ...nothingYet(S), check: new Map() };
  repo.journal = { ...newJournal(), touched: t };
  repo.db.prepare('UPDATE notes SET content = ? WHERE id = ?').run('دو', n.id);
  db.prepare("UPDATE notes SET node_id = 'elsewhere' WHERE id = ?").run(n.id);
  t.rows.clear();
  assert.throws(() => spaceChanged(repo, t), /did not say it/);
  repo.journal = undefined;
  assert.throws(() => repo.db.prepare('UPDATE notes SET id = ? WHERE id = ?'), /not changed in place/);
  db.close();
});

/** what the database itself does to other rows when one is erased or written: no statement of ours says it, so no `RETURNING` does */
const byItself = (db: ReturnType<typeof openDatabase>): Array<{ table: string; what: string }> => {
  if (db.dialect === 'postgres') return db.prepare(`SELECT tc.table_name AS "table", 'cascade' AS what FROM information_schema.referential_constraints rc JOIN information_schema.table_constraints tc ON tc.constraint_name = rc.constraint_name AND tc.constraint_schema = rc.constraint_schema WHERE rc.constraint_schema = current_schema() AND (rc.delete_rule <> 'NO ACTION' OR rc.update_rule <> 'NO ACTION')
    UNION SELECT event_object_table AS "table", 'trigger' AS what FROM information_schema.triggers WHERE trigger_schema = current_schema()`).all() as Array<{ table: string; what: string }>;
  const cascades = db.tables().filter((t) => (db.prepare(`SELECT on_delete AS d, on_update AS u FROM pragma_foreign_key_list('${t}')`).all() as Array<{ d: string; u: string }>).some((r) => r.d !== 'NO ACTION' || r.u !== 'NO ACTION'));
  return [...cascades.map((table) => ({ table, what: 'cascade' })), ...(db.prepare("SELECT tbl_name AS \"table\", 'trigger' AS what FROM sqlite_master WHERE type = 'trigger'").all() as Array<{ table: string; what: string }>)];
};
test('the database changes no row of the page by itself: a table erased along with another is not on the page, and a trigger writes to none (§۱۵۵)', () => {
  const db = openDatabase(':memory:');
  const own = byItself(db);
  assert.ok(own.some((x) => x.what === 'cascade') && own.some((x) => x.what === 'trigger'), 'the question finds the ones there are');
  assert.deepEqual(own.filter((x) => x.what === 'cascade' && x.table in ROW_OF).map((x) => x.table), [], 'an erased row takes these along unsaid: erase them by their own statement instead');
  // a trigger may stand ON a table of the page; what it writes to must not be one. It is asked by doing: each stands after an erase
  const repo = new Repo(db);
  repo.saveWorkspace(S.userId, { id: 'w', name: 'آزمون', createdAt: '2026-12-28T00:00:00Z' } as never);
  const bodies = db.dialect === 'postgres' ? db.prepare("SELECT p.prosrc AS sql FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid JOIN pg_namespace n ON n.oid = p.pronamespace WHERE NOT t.tgisinternal AND n.nspname = current_schema()").all() : db.prepare("SELECT substr(sql, instr(sql, 'BEGIN')) AS sql FROM sqlite_master WHERE type = 'trigger'").all();
  assert.ok(bodies.length > 0);
  for (const { sql } of bodies as Array<{ sql: string }>) for (const m of sql.matchAll(/\b(?:INTO|UPDATE|FROM)\s+"?(\w+)/gi)) assert.ok(!(m[1].toLowerCase() in ROW_OF), `a trigger writes to ${m[1]}`);
  db.close();
});
test('a statement that finds no row, or finds the row as it already is, says nothing that is not so (§۱۵۵)', () => {
  const db = openDatabase(':memory:'), repo = new Repo(db);
  repo.saveWorkspace(S.userId, { id: 'w', name: 'آزمون', createdAt: '2026-12-28T00:00:00Z' } as never);
  const n = repo.createNote(S, repo.listNodes(S)[0].id, 'یک');
  const act = (sql: string, ...p: unknown[]) => { repo.journal = { ...newJournal(), touched: nothingYet(S) }; const r = repo.db.prepare(sql).run(...p); const said = spaceChanged(repo, repo.journal.touched!)!; repo.journal = undefined; return [r.changes, said.kinds]; };
  assert.deepEqual(act('UPDATE notes SET content = ? WHERE id = ?', 'دو', 'no such note'), [0, {}]);
  assert.deepEqual(act('DELETE FROM notes WHERE id = ?', 'no such note'), [0, {}]);
  assert.deepEqual(act('INSERT INTO notes (id, workspace_id, user_id, node_id, content, created_at, updated_at) SELECT id, workspace_id, user_id, node_id, content, created_at, updated_at FROM notes WHERE id = ? ON CONFLICT (id) DO NOTHING', n.id), [0, {}]);
  assert.deepEqual(act('UPDATE notes SET content = content WHERE id = ?', n.id), [1, { notes: { rows: [repo.getNote(S, n.id)] } }]);
  db.close();
});
