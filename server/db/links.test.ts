import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from './database.ts';
import { Repo } from './repo.ts';
import { removeNode } from './removal.ts';
import { LINKS, NOT_LINKS, deadLinks } from './links.ts';

// whose a row is, not what it is linked to: every table has them, and userScope.test.ts guards them
const OWNER = new Set(['user_id', 'workspace_id']);

test('every column that names another record is a known link, or says why it is not one', () => {
  const db = openDatabase(':memory:');
  const known = new Set([...LINKS.map((l) => `${l.table}.${l.column}`), ...Object.keys(NOT_LINKS)]);
  const columns = db.tables().flatMap((t) => db.columns(t).filter((c) => /_id$/.test(c.name) && !OWNER.has(c.name)).map((c) => `${t}.${c.name}`));
  assert.deepEqual(columns.filter((c) => !known.has(c)), [], 'a new link: add it to server/db/links.ts');
  assert.deepEqual([...known].filter((c) => !columns.includes(c)), [], 'a link that is gone');
});

test('a link to nothing is seen; one that may lead nowhere is not', () => {
  const db = openDatabase(':memory:');
  assert.deepEqual(deadLinks(db), []);
  const at = new Date().toISOString();
  const thought = (id: string, state: string | null) => db.prepare("INSERT INTO thoughts (id,user_id,workspace_id,node_id,kind,text,status,source_note_id,source_state,created_at,updated_at) VALUES (?,'u','w','','idea','x','open','gone',?,?,?)").run(id, state, at, at);
  thought('t1', 'note_deleted');
  assert.deepEqual(deadLinks(db), []);
  thought('t2', null);
  assert.deepEqual(deadLinks(db), ['thoughts.source_note_id: 1']);
});

test('an item that comes back after its section is gone gets a section that stands, and its history says where it was', () => {
  const s = { userId: 'u', workspaceId: 'w' };
  const at = new Date().toISOString();
  for (const past of ['Archived', 'Superseded'] as const) {
    const repo = new Repo(openDatabase(':memory:'));
    repo.saveWorkspace('u', { id: 'w', name: 'فضا', createdAt: at, updatedAt: at } as never);
    const shop = repo.createNode(s, { label: 'فروش' } as never).id;
    const wholesale = repo.createNode(s, { label: 'عمده', parentId: shop } as never).id;
    const item = repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'ساعت کار', content: '۹ تا ۵', nodeId: wholesale } as never).id;
    if (past === 'Archived') repo.updateObject(s, item, { status: 'Archived' });
    else repo.supersedeObject(s, item, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'ساعت کار', content: '۹ تا ۶', nodeId: shop } as never);
    removeNode(repo, s, wholesale, { mode: 'archive' });
    // «واگرد» of an old message writes the status itself; the archive's own «برگردان» already asked for a section
    const { object } = repo.updateObject(s, item, { status: 'Proposed' });
    assert.equal(object.nodeId, shop, `${past}: the section above the one that is gone`);
    const last = repo.listChanges(s, { objectId: item }).at(-1)!;
    assert.deepEqual([last.before?.nodeId, last.after?.nodeId], [wholesale, shop]);
    assert.deepEqual(deadLinks(repo.db), []);
  }
});
