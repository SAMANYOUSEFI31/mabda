import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from './database.ts';
import { migrate } from './migrations.ts';
import { Repo } from './repo.ts';
import { deleteDeliverable, purgeImpact, purgeObject, undoCreate } from './removal.ts';
import { tieToOutput, untieFromOutput } from './outputTie.ts';
import { exportWorkspace, restoreWorkspace } from './workspaceBackup.ts';
import type { AddressInfo } from 'node:net';
import { createApp } from '../app.ts';
import { SessionResolver } from '../ai/session.ts';
import { loadModelsConfig } from '../ai/config.ts';
import { AiService } from '../ai/service.ts';
import { MockProvider } from '../ai/testing/mockProvider.ts';
import { withVersion } from '../../src/core/outputText.ts';
import { answerStale } from '../../src/core/impactEngine.ts';
import type { StaleReason } from '../../src/core/impactEngine.ts';
import type { GeneratedDeliverable, Note, Workspace } from '../../src/types/index.ts';

// decisions §۱۱۷: every save that changes a text of hers keeps the one it replaces; bringing one back is a save too
const ws = (id: string): Workspace => ({ id, name: id, slug: id, description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' } as Workspace);
const fresh = () => {
  const repo = new Repo(openDatabase(':memory:')); repo.saveWorkspace('local', ws('w1'));
  const s = { userId: 'local', workspaceId: 'w1' };
  return { repo, s, node: repo.listNodes(s)[0].id };
};
const out = (over: Partial<GeneratedDeliverable> = {}): GeneratedDeliverable => ({
  id: 'd1', workspaceId: 'w1', workstreamId: 'external', deliverableId: 'd1', title: 'تقویم', content: 'متن مهر', executionMode: 'auto', usedContext: [], rebuildCount: 0, createdAt: '2026-01-01T00:00:00.000Z', ...over,
} as GeneratedDeliverable);
const texts = (repo: Repo, s: { userId: string; workspaceId: string }, kind: 'note' | 'output', id: string) => repo.listTextVersions(s, kind, id).map((v) => v.content).sort();

test('two edits of a note in a row lose neither text; bringing one back keeps the text of today; no text is there twice', () => {
  const { repo, s, node } = fresh();
  const n = repo.createNote(s, node, 'الف', { asNote: true });
  assert.equal(n.earlierTexts, undefined);
  repo.updateNote(s, n.id, 'ب'); const third = repo.updateNote(s, n.id, 'پ');
  assert.deepEqual([texts(repo, s, 'note', n.id), third.earlierTexts], [['الف', 'ب'], 2]);
  repo.updateNote(s, n.id, 'الف');
  assert.deepEqual(texts(repo, s, 'note', n.id), ['ب', 'پ'], 'the text of today is not among its earlier ones');
  repo.updateNote(s, n.id, 'پ'); // «واگرد»
  assert.deepEqual(texts(repo, s, 'note', n.id), ['الف', 'ب']);
  assert.equal(repo.listNotes(s)[0].earlierTexts, 2);
});

test('marking a line, moving the note, saving the same words, and the row of a thought make no version', () => {
  const { repo, s, node } = fresh();
  const n = repo.createNote(s, node, 'خط یک\nخط دو', { asNote: true });
  repo.updateNote(s, n.id, 'خط یک\n[ایده] خط دو'); repo.updateNote(s, n.id, 'خط یک\n[ایده] خط دو');
  assert.equal(repo.getNote(s, n.id)?.earlierTexts, undefined);
  const row = repo.createNote(s, node, '[تصمیم باز] از کجا بخریم؟');
  repo.updateNote(s, row.id, '[تصمیم باز] از کجا بخریم؟\n- بازار');
  assert.deepEqual(texts(repo, s, 'note', row.id), []);
});

test('a note deleted and brought back has its versions; one that became a thought and a note again too', () => {
  const { repo, s, node } = fresh();
  const n = repo.createNote(s, node, 'الف', { asNote: true }); repo.updateNote(s, n.id, 'ب');
  const versions = repo.listTextVersions(s, 'note', n.id); const was = repo.getNote(s, n.id)!;
  repo.deleteNote(s, n.id);
  assert.equal((repo.db.prepare('SELECT COUNT(*) AS n FROM text_versions').get() as { n: number }).n, 0, 'gone with it');
  const back = repo.restoreNote(s, { ...was, versions } as Note & { versions: typeof versions });
  assert.deepEqual([back.earlierTexts, texts(repo, s, 'note', n.id)], [1, ['الف']]);
  const { thought } = repo.noteToThought(s, n.id);
  const { note } = repo.keepThoughtAsNote(s, thought.id);
  assert.deepEqual([note.content, texts(repo, s, 'note', note.id)], ['ب', ['الف']]);
});

test('every new text of an output keeps the one before with its basis; a new name does not; the one earlier text of before §۱۱۷ is its first version, unmoved', () => {
  const { repo, s } = fresh();
  repo.saveDeliverable(s, out({ previous: { content: 'متن شهریور', usedContext: [], createdAt: '2025-12-01T00:00:00.000Z' } }));
  assert.deepEqual([repo.getDeliverable(s, 'd1')?.earlierTexts, texts(repo, s, 'output', 'd1')], [1, ['متن شهریور']]);
  repo.saveDeliverable(s, { ...repo.getDeliverable(s, 'd1')!, title: 'نام تازه' });
  repo.saveDeliverable(s, { ...repo.getDeliverable(s, 'd1')!, content: 'متن آبان', usedContext: [{ id: 'x', version: 2 }] });
  repo.saveDeliverable(s, { ...repo.getDeliverable(s, 'd1')!, content: 'متن آذر' });
  assert.deepEqual(texts(repo, s, 'output', 'd1'), ['متن آبان', 'متن شهریور', 'متن مهر'].sort());
  assert.deepEqual(repo.listTextVersions(s, 'output', 'd1').find((v) => v.content === 'متن آبان')?.output?.usedContext, [{ id: 'x', version: 2 }]);
  assert.equal(repo.getDeliverable(s, 'd1')?.previous?.content, 'متن شهریور');
  assert.ok(!String((repo.db.prepare('SELECT data FROM deliverables').get() as { data: string }).data).includes('earlierTexts'), 'a count is never stored');
  // cleared, and «واگرد»
  const gone = repo.clearTextVersions(s, 'output', 'd1');
  assert.deepEqual([gone.length, texts(repo, s, 'output', 'd1'), repo.getDeliverable(s, 'd1')?.content], [3, [], 'متن آذر']);
  repo.putTextVersionsBack(s, 'output', 'd1', gone); repo.putTextVersionsBack(s, 'output', 'd1', gone);
  assert.equal(repo.getDeliverable(s, 'd1')?.earlierTexts, 3, 'twice puts nothing there twice');
  assert.equal(deleteDeliverable(repo, s, 'd1').length, 3);
  assert.equal((repo.db.prepare('SELECT COUNT(*) AS n FROM text_versions').get() as { n: number }).n, 0);
});

test('another person, or another space, sees and clears none of them', () => {
  const { repo, s, node } = fresh();
  const n = repo.createNote(s, node, 'الف', { asNote: true }); repo.updateNote(s, n.id, 'ب');
  repo.saveWorkspace('other', ws('w2')); const o = { userId: 'other', workspaceId: 'w2' };
  assert.deepEqual(repo.listTextVersions(o, 'note', n.id), []);
  repo.clearTextVersions(o, 'note', n.id);
  assert.equal(texts(repo, s, 'note', n.id).length, 1);
  assert.throws(() => repo.putTextVersionsBack(o, 'note', n.id, [{ id: 'x', at: 't', content: 'ج' }]));
  assert.throws(() => repo.listTextVersions(s, 'object', n.id));
});

test('an item erased for good leaves no words in any version: a note\'s and an output\'s lose the line; the rest stays', () => {
  const { repo, s, node } = fresh();
  const secret = 'رمز گاوصندوق هفت هشت نه است';
  const o = repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'رمز', content: secret, nodeId: node });
  const n = repo.createNote(s, node, `جلسهٔ شنبه\n${secret}`, { asNote: true }); repo.updateNote(s, n.id, 'جلسهٔ شنبه، خلاصه');
  repo.saveDeliverable(s, out({ content: `نامه: ${secret}` }));
  repo.saveDeliverable(s, out({ content: 'بی‌خطر', usedContext: [{ id: o.id, version: 1 }] }));
  repo.saveDeliverable(s, out({ content: 'امروز' }));
  repo.updateObject(s, o.id, { status: 'Archived' });
  const { copies } = purgeImpact(repo, s, o.id);
  assert.deepEqual([copies.notes.map((x) => [x.id, x.lines, x.earlier]), copies.deliverables.map((d) => [d.id, d.now, d.earlier])], [[[n.id, 0, 1]], [['d1', false, 1]]], 'named before she confirms');
  purgeObject(repo, s, o.id, { notes: [n.id], deliverables: ['d1'] });
  const all = JSON.stringify(repo.db.prepare('SELECT * FROM text_versions').all());
  assert.ok(!all.includes('گاوصندوق') && !all.includes(o.id));
  assert.deepEqual([texts(repo, s, 'note', n.id), texts(repo, s, 'output', 'd1')], [['جلسهٔ شنبه'], ['بی‌خطر']]);
});

test('the copy she chose to clean makes no new version of the words she erased', () => {
  const { repo, s, node } = fresh();
  const secret = 'رمز گاوصندوق هفت هشت نه است';
  const o = repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'رمز', content: secret, nodeId: node });
  const n = repo.createNote(s, node, `جلسه\n${secret}`, { asNote: true });
  repo.updateObject(s, o.id, { status: 'Archived' });
  purgeObject(repo, s, o.id, { notes: [n.id] });
  assert.deepEqual([repo.getNote(s, n.id)?.content, texts(repo, s, 'note', n.id)], ['جلسه', []]);
});

test('a backup carries the versions, resting on the restored things; one from before §۱۱۷ comes back whole without them', () => {
  const { repo, s, node } = fresh();
  const o = repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'قیمت', content: 'صد', nodeId: node });
  const n = repo.createNote(s, node, 'الف', { asNote: true }); repo.updateNote(s, n.id, 'ب');
  repo.saveDeliverable(s, out({ usedContext: [{ id: o.id, version: 1 }], previous: { content: 'متن شهریور', usedContext: [], createdAt: 't' } })); repo.saveDeliverable(s, { ...repo.getDeliverable(s, 'd1')!, content: 'متن آبان' });
  const file = JSON.parse(JSON.stringify(exportWorkspace(repo, s)));
  const r = { userId: 'local', workspaceId: restoreWorkspace(repo, 'local', file).id };
  const note = repo.listNotes(r)[0], del = repo.listDeliverables(r)[0];
  assert.deepEqual([texts(repo, r, 'note', note.id), texts(repo, r, 'output', del.id)], [['الف'], ['متن شهریور', 'متن مهر'].sort()]);
  assert.equal(repo.listTextVersions(r, 'output', del.id).find((v) => v.content === 'متن مهر')?.output?.usedContext[0].id, repo.listObjects(r)[0].id);
  const old = { ...file, schemaVersion: 41, tables: { ...file.tables } }; delete old.tables.text_versions;
  const q = { userId: 'local', workspaceId: restoreWorkspace(repo, 'local', old).id };
  assert.deepEqual([repo.listNotes(q)[0].content, texts(repo, q, 'output', repo.listDeliverables(q)[0].id)], ['ب', ['متن شهریور']]);
});

test('the migration only adds an empty table: a database of before it keeps every row byte for byte', () => {
  const db = openDatabase(':memory:'); const repo = new Repo(db); repo.saveWorkspace('local', ws('w1'));
  const s = { userId: 'local', workspaceId: 'w1' };
  repo.createNote(s, repo.listNodes(s)[0].id, 'الف', { asNote: true });
  repo.saveDeliverable(s, out({ previous: { content: 'متن شهریور', usedContext: [], createdAt: 't' } }));
  db.exec('DROP TABLE text_versions'); db.exec('DELETE FROM schema_migrations WHERE version = 42');
  const all = () => JSON.stringify(db.tables().filter((t) => t !== 'schema_migrations' && t !== 'text_versions').map((t) => [t, db.prepare(`SELECT * FROM ${t}`).all()]));
  const before = all();
  assert.deepEqual(migrate(db), [42]);
  assert.equal(all(), before);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM text_versions').get() as { n: number }).n, 0);
});

test('through the real routes: an older text brought back is judged by what IT was made from, with the answers given about it; «واگرد» brings the newer one back as it was', async () => {
  const db = openDatabase(':memory:');
  const cfg = loadModelsConfig();
  const sessions = new SessionResolver({ managedEnabled: false, cfg, factory: () => new MockProvider(() => ({ blocks: [] })) });
  const server = createApp(db, { sessions, service: new AiService({ sessions, cfg }) }).app.listen(0);
  try {
    const repo = new Repo(db); repo.saveWorkspace('local', ws('w1'));
    const s = { userId: 'local', workspaceId: 'w1' };
    const price = repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'قیمت', content: 'صد تومان', nodeId: repo.listNodes(s)[0].id });
    let now = repo.saveDeliverable(s, out({ content: 'متن با صد تومان', usedContext: [{ id: price.id, version: price.version }], createdAt: new Date().toISOString() }));
    const put = async (d: GeneratedDeliverable): Promise<string[]> => {
      const r = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/workspaces/w1/deliverables/d1`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-mabda-user': 'local' }, body: JSON.stringify({ ...d, expectedUpdatedAt: now.updatedAt ?? now.createdAt }) });
      const j = await r.json() as { deliverable: GeneratedDeliverable; stale: Array<{ reasons: StaleReason[] }> };
      assert.equal(r.status, 200); now = j.deliverable;
      return j.stale.flatMap((x) => x.reasons).map((x) => `${x.objectId === price.id ? 'قیمت' : x.objectId}@${x.currentVersion}`);
    };
    const back = (content: string) => put(withVersion(now, repo.listTextVersions(s, 'output', 'd1').find((v) => v.content === content)!));
    const raised = repo.updateObject(s, price.id, { content: 'صد و بیست تومان' }).object;
    const v = raised.version; assert.ok(v > price.version);
    // the answer brought back by «درخواست دوباره» was made from today's price
    assert.deepEqual(await put({ ...now, content: 'متن با صد و بیست تومان', usedContext: [{ id: price.id, version: v }], rebuildCount: 1, source: { ...now.source, at: new Date().toISOString() } as GeneratedDeliverable['source'] }), []);
    assert.deepEqual(await back('متن با صد تومان'), [`قیمت@${v}`], 'the older text says it is not up to date');
    assert.deepEqual(await back('متن با صد و بیست تومان'), [], '«واگرد»: the newer text rests on the newer price again');
    // answered «هنوز درست است» on the older text: the answer is about that text, goes away with it and comes back with it
    assert.equal((await back('متن با صد تومان')).length, 1);
    assert.deepEqual(await put(answerStale(now, repo.computeStale(s).flatMap((x) => x.reasons))), []);
    await back('متن با صد و بیست تومان');
    assert.equal(now.stillRight, undefined);
    assert.deepEqual(await back('متن با صد تومان'), [], 'she is not asked again about the same change');
    const again = repo.updateObject(s, price.id, { content: 'صد و پنجاه تومان' }).object;
    await back('متن با صد و بیست تومان');
    assert.deepEqual(await back('متن با صد تومان'), [`قیمت@${again.version}`], 'a later change is never hidden by the old answer');
  } finally { server.close(); }
});

test('an item taken out of an output stays with the text it came from (§۱۱۶): taking it makes no version, the text keeps the tie as a version, and undoing it clears the tie there too', () => {
  const { repo, s, node } = fresh();
  repo.saveDeliverable(s, out());
  const item = repo.createObject(s, { type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: 'سه‌شنبه‌ها', content: 'سه‌شنبه‌ها منتشر می‌کنیم', nodeId: node, source: { kind: 'asset', outputId: 'd1', at: '2026-01-02T00:00:00.000Z' } });
  tieToOutput(repo, s, item);
  assert.deepEqual([repo.getDeliverable(s, 'd1')?.usedContext.map((u) => u.id), texts(repo, s, 'output', 'd1')], [[item.id], []]);
  repo.saveDeliverable(s, { ...repo.getDeliverable(s, 'd1')!, content: 'متن آبان', usedContext: [] });
  assert.ok(repo.listTextVersions(s, 'output', 'd1')[0].output?.usedContext[0].takenAt);
  untieFromOutput(repo, s, item);
  assert.deepEqual([repo.listTextVersions(s, 'output', 'd1')[0].output?.usedContext, texts(repo, s, 'output', 'd1')], [[], ['متن مهر']]);
});

test('«واگرد» of a newly made item takes no words out of any version: the note and the output keep what they said, only the tie goes', () => {
  const { repo, s, node } = fresh();
  const said = 'هر سه‌شنبه منتشر می‌کنیم';
  const n = repo.createNote(s, node, `جلسه\n${said}`, { asNote: true }); repo.updateNote(s, n.id, 'جلسه');
  repo.saveDeliverable(s, out({ content: `برنامه: ${said}` })); repo.saveDeliverable(s, { ...repo.getDeliverable(s, 'd1')!, content: 'برنامهٔ تازه' });
  const item = repo.createObject(s, { type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: said, content: said, nodeId: node });
  undoCreate(repo, s, item.id);
  assert.equal(repo.getObjectAny(s, item.id), undefined);
  assert.deepEqual([texts(repo, s, 'note', n.id), texts(repo, s, 'output', 'd1')], [[`جلسه\n${said}`], [`برنامه: ${said}`]]);
});

test('the day of a new text is the server\'s: made right after a change by a page whose clock is behind, it is not called old (§۱۵۸)', async () => {
  const db = openDatabase(':memory:');
  const cfg = loadModelsConfig();
  const sessions = new SessionResolver({ managedEnabled: false, cfg, factory: () => new MockProvider(() => ({ blocks: [] })) });
  const server = createApp(db, { sessions, service: new AiService({ sessions, cfg }) }).app.listen(0);
  try {
    const repo = new Repo(db); repo.saveWorkspace('local', ws('w1'));
    const s = { userId: 'local', workspaceId: 'w1' }, nodeId = repo.listNodes(s)[0].id;
    const made = (type: 'Fact' | 'Decision', title: string) => repo.createObject(s, { type, status: 'Confirmed', provenance: 'User Input', title, content: title, nodeId });
    const price = made('Fact', 'قیمت'), offer = made('Decision', 'پیشنهاد');
    repo.setDependencies(s, offer.id, [price.id]);
    const call = async (method: string, path: string, body?: unknown) => (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/workspaces/w1${path}`, { method, headers: { 'content-type': 'application/json', 'x-mabda-user': 'local' }, body: body === undefined ? undefined : JSON.stringify(body) })).json() as Promise<any>;
    const behind = () => new Date(Date.now() - 1500).toISOString();
    repo.updateObject(s, price.id, { content: 'قیمت تازه' });
    const first = (await call('PUT', '/deliverables/d1', out({ usedContext: [{ id: offer.id, version: offer.version }], createdAt: behind(), source: { kind: 'paste', at: behind() } }))).deliverable as GeneratedDeliverable;
    assert.deepEqual(repo.computeStale(s), [], 'a new output');
    repo.updateObject(s, price.id, { content: 'قیمت تازه‌تر' });
    assert.equal(repo.computeStale(s).length, 1, 'a change after it is said');
    await call('PUT', '/deliverables/d1', { ...first, content: 'متن دیگر', rebuildCount: 1, source: { kind: 'paste', at: behind() }, expectedUpdatedAt: first.updatedAt });
    assert.deepEqual(repo.computeStale(s), [], 'another text on it');
    // «واگرد» of a delete: its days are its own
    const stood = repo.getDeliverable(s, 'd1')!;
    const { versions } = await call('DELETE', '/deliverables/d1');
    const again = (await call('PUT', '/deliverables/d1', { ...stood, versions })).deliverable as GeneratedDeliverable;
    assert.deepEqual([again.createdAt, again.source], [stood.createdAt, stood.source]);
  } finally { server.close(); db.close(); }
});
