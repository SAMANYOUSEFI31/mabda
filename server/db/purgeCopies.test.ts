import test from 'node:test';
import assert from 'node:assert/strict';
import type { SqlDatabase } from './sql/types.ts';
import { Repo, RepoError } from './repo.ts';
import { openDatabase } from './database.ts';
import { purgeImpact, purgeObject, undoCreate } from './removal.ts';
import { renderAiRequest } from './aiRequests.ts';
import type { GeneratedDeliverable, Workspace } from '../../src/types/index.ts';

/**
 * «حذف دائمی» and the same words in other places (decisions §۱۱۸): the dialog names every place, only the ticked ones lose the words,
 * and the ones that keep them are said. Each test writes the words somewhere else and reads the database after.
 */
const U = 'local';
const WORDS = 'رمز گاوصندوق دفتر زیر گلدان است';
const fresh = () => {
  const db = openDatabase(':memory:'); const repo = new Repo(db);
  repo.saveWorkspace(U, { id: 'w1', name: 'w1', slug: 'w1', description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' } as Workspace);
  const s = { userId: U, workspaceId: 'w1' };
  return { db, repo, s, node: repo.listNodes(s)[0].id };
};
type Ctx = ReturnType<typeof fresh>;
const dump = (db: SqlDatabase) => db.tables().map((t) => JSON.stringify(db.prepare(`SELECT * FROM ${t}`).all())).join('\n');
const make = ({ repo, s, node }: Ctx, title: string, content: string) => repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title, content, nodeId: node });
const output = (id: string, content: string): GeneratedDeliverable => ({ id, workspaceId: 'w1', workstreamId: 'x', deliverableId: 'd', title: id, content, executionMode: 'auto', usedContext: [], rebuildCount: 0, createdAt: '2026-02-01T00:00:00Z' } as unknown as GeneratedDeliverable);
const archived = (c: Ctx) => { const o = make(c, 'جای رمز', WORDS); c.repo.updateObject(c.s, o.id, { status: 'Archived' }); return o; };

test('«واگرد» of «به مبنا» takes back only what it made: earlier texts of a note and of an output that say the same stay', () => {
  const c = fresh(); const { repo, s, node } = c;
  const note = repo.createNote(s, node, `جلسه\n${WORDS}`, { asNote: true });
  repo.updateNote(s, note.id, 'جلسه\nمتن تازه');
  repo.saveDeliverable(s, output('out', `سلام\n${WORDS}`)); repo.saveDeliverable(s, output('out', 'سلام'));
  const o = make(c, 'جای رمز', WORDS);
  undoCreate(repo, s, o.id);
  assert.deepEqual(repo.listTextVersions(s, 'note', note.id).map((v) => v.content), [`جلسه\n${WORDS}`]);
  assert.deepEqual(repo.listTextVersions(s, 'output', 'out').map((v) => v.content), [`سلام\n${WORDS}`]);
});

/** what the dialog ticks from the start */
const ticked = (i: ReturnType<typeof purgeImpact>) => ({ notes: i.copies.notes.filter((n) => n.sure).map((n) => n.id), thoughts: i.copies.thoughts.filter((t) => t.sure).map((t) => t.id), deliverables: i.copies.deliverables.filter((d) => d.sure).map((d) => d.id) });

test('nothing ticked: every other place keeps its words, and the dialog had named each one', () => {
  const c = fresh(); const { db, repo, s, node } = c;
  const note = repo.createNote(s, node, `جلسه\n${WORDS}`, { asNote: true });
  const past = repo.createNote(s, node, `قبلاً\n${WORDS}`, { asNote: true }); repo.updateNote(s, past.id, 'قبلاً');
  repo.saveDeliverable(s, output('امروز', `سلام\n${WORDS}`));
  repo.saveDeliverable(s, output('دیروز', `سلام\n${WORDS}`)); repo.saveDeliverable(s, output('دیروز', 'سلام'));
  const now = make(c, 'مورد زنده', WORDS);
  const was = make(c, 'مورد دیگر', WORDS); repo.updateObject(s, was.id, { content: 'گلدان کنار پنجره بماند' }, { reason: WORDS });
  repo.saveTemplate(s, 'node', 'قالب من', { a: [WORDS] });
  const tables = ['notes', 'text_versions', 'deliverables', 'templates'];
  const others = () => JSON.stringify([...tables.map((t) => db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()), ...['context_object_versions', 'context_changes'].map((t) => db.prepare(`SELECT * FROM ${t} WHERE object_id IN (?, ?) ORDER BY 1, 2`).all(now.id, was.id))]);
  const o = archived(c);
  const before = others();
  const { copies } = purgeImpact(repo, s, o.id);
  assert.deepEqual(copies.notes.map((n) => [n.id, n.lines, n.earlier, n.sure]).sort(), [[note.id, 1, 0, false], [past.id, 0, 1, false]].sort());
  assert.deepEqual(copies.deliverables.map((d) => [d.id, d.now, d.sure]).sort(), [['امروز', true, false], ['دیروز', false, false]].sort());
  assert.deepEqual(copies.items, [{ id: was.id, title: 'مورد دیگر' }]);
  assert.deepEqual(copies.stays, [{ kind: 'item', name: 'مورد زنده' }, { kind: 'template', name: 'قالب من' }]);
  purgeObject(repo, s, o.id);
  assert.equal(others(), before);
});

test('ticked: another item loses the words from its past only, and its text of today, its versions\' numbers and its other lines stay', () => {
  const c = fresh(); const { db, repo, s, node } = c;
  repo.createNote(s, node, `[ایده] ${WORDS}`);
  const thought = repo.listThoughts(s)[0];
  const was = repo.createObject(s, { type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: 'جای گلدان', content: `${WORDS}\nپنجره را ببند`, nodeId: node, source: { kind: 'note', thoughtId: thought.id, quote: WORDS, at: 't' } }, undefined, { byHand: true });
  repo.updateObject(s, was.id, { content: 'گلدان کنار پنجره بماند' }, { reason: WORDS });
  const o = archived(c);
  const { copies } = purgeImpact(repo, s, o.id);
  assert.deepEqual(copies.thoughts.map((t) => [t.id, t.sure, t.origin]), [[thought.id, false, 'جای گلدان']], 'where a living item came from is not ticked');
  assert.deepEqual(copies.items.map((x) => x.id), [was.id]);
  purgeObject(repo, s, o.id, { items: [was.id], thoughts: [thought.id] });
  assert.ok(!dump(db).includes('گاوصندوق'));
  assert.deepEqual(repo.listVersions(s, was.id).map((v) => [v.version, v.content]), [[2, 'گلدان کنار پنجره بماند'], [1, 'پنجره را ببند']]);
  assert.equal(repo.getObject(s, was.id)?.source?.thoughtId, undefined);
});

test('an item that says it today is never cleaned, even when it is asked for', () => {
  const c = fresh(); const { repo, s } = c;
  const now = make(c, 'مورد زنده', WORDS); repo.updateObject(s, now.id, { content: `${WORDS}\nو کلید پیش علی` });
  const o = archived(c);
  purgeObject(repo, s, o.id, { items: [now.id] });
  assert.deepEqual(repo.listVersions(s, now.id).map((v) => v.content), [`${WORDS}\nو کلید پیش علی`, WORDS]);
});

test('a name inside a longer sentence is that sentence\'s own word: offered, never ticked; a thought with more to say is not ticked either', () => {
  const c = fresh(); const { repo, s, node } = c;
  const n = repo.createNote(s, node, 'مخاطب اصلی را باید با علی چک کنم', { asNote: true });
  repo.createNote(s, node, '[سؤال] مخاطب اصلی را عوض کنیم؟');
  const other = make(c, 'پیام', 'برای مخاطب اصلی ساده بنویس');
  const o = make(c, 'مخاطب اصلی', 'صاحبان کافه‌های کوچک تهران'); repo.updateObject(s, o.id, { status: 'Archived' });
  const i = purgeImpact(repo, s, o.id);
  assert.deepEqual([i.copies.notes.map((x) => x.id), i.copies.thoughts.length], [[n.id], 1]);
  assert.deepEqual(ticked(i), { notes: [], thoughts: [], deliverables: [] });
  assert.deepEqual([i.copies.items, i.copies.stays], [[], []], `«${other.title}» only uses the name`);
});

test('words the item said in an earlier version, or in its draft, are looked for too', () => {
  const c = fresh(); const { db, repo, s, node } = c;
  const o = make(c, 'جای رمز', WORDS); repo.updateObject(s, o.id, { content: 'متن بعدی این مورد' }); repo.updateObject(s, o.id, { content: 'پیش‌نویس تازهٔ همین مورد', asDraft: true } as never);
  const a = repo.createNote(s, node, `الف\n${WORDS}`, { asNote: true }), b = repo.createNote(s, node, 'ب\nپیش‌نویس تازهٔ همین مورد', { asNote: true });
  repo.updateObject(s, o.id, { status: 'Archived' });
  const i = purgeImpact(repo, s, o.id);
  assert.ok(i.copies.notes.some((n) => n.id === a.id));
  purgeObject(repo, s, o.id, { notes: [a.id] });
  assert.ok(!dump(db).includes('گاوصندوق'));
  assert.ok(i.copies.notes.some((n) => n.id === b.id), 'the draft is still with the item, so its words are looked for');
  assert.ok(repo.getNote(s, b.id), 'she did not tick it');
  assert.equal(repo.getObjectAny(s, o.id), undefined);
});

test('a place nobody listed is still found: any table of the space whose text says it is named as staying', () => {
  const c = fresh(); const { repo, s, node } = c;
  repo.updateNode(s, node, { description: WORDS } as never);
  const o = archived(c);
  assert.deepEqual(purgeImpact(repo, s, o.id).copies.stays.map((x) => x.kind), ['section']);
});

test('ticked from the start: only where the item came from, or what was made from it, and only when nothing else goes; the same words elsewhere are hers to tick', () => {
  const c = fresh(); const { repo, s, node } = c;
  repo.createNote(s, node, `[ایده] ${WORDS}`);
  const [from] = repo.listThoughts(s);
  const o = repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'جای رمز', content: WORDS, nodeId: node, source: { kind: 'note', thoughtId: from.id, quote: WORDS, at: 't' } }, undefined, { byHand: true });
  repo.createNote(s, node, `[ایده] ${WORDS}`); repo.createNote(s, node, WORDS, { asNote: true });
  const made = { ...output('از آن', `سلام\n${WORDS}`), usedContext: [{ id: o.id, version: 1 }] };
  repo.saveDeliverable(s, made); repo.saveDeliverable(s, { ...made, content: 'سلام' });
  repo.saveDeliverable(s, output('جدا', WORDS)); repo.saveDeliverable(s, output('جدا', 'سلام'));
  repo.updateObject(s, o.id, { status: 'Archived' });
  const i = purgeImpact(repo, s, o.id);
  assert.deepEqual([i.copies.thoughts.length, i.copies.notes.length, i.copies.deliverables.length], [2, 1, 2], 'all are named');
  assert.deepEqual(ticked(i), { notes: [], thoughts: [from.id], deliverables: ['از آن'] });
});

test('something changed after she looked: the last press erases nothing at all, and a fresh look does it', () => {
  const others: Array<[string, (c: ReturnType<typeof fresh>, note: string) => void]> = [
    ['a new copy', ({ repo, s, node }) => { repo.createNote(s, node, `تازه\n${WORDS}`, { asNote: true }); }],
    ['a line in a place she ticked', ({ repo, s }, note) => { repo.updateNote(s, note, `جلسه\n${WORDS}\n${WORDS} و دومی زیر میز`); }],
    ['an item that says it', (c) => { make(c, 'دیگر', WORDS); }],
  ];
  for (const [name, change] of others) {
    const c = fresh(); const { db, repo, s, node } = c;
    const note = repo.createNote(s, node, `جلسه\n${WORDS}`, { asNote: true });
    const o = archived(c);
    const { seen } = purgeImpact(repo, s, o.id);
    change(c, note.id);
    const before = dump(db);
    assert.throws(() => purgeObject(repo, s, o.id, { notes: [note.id] }, { seen }), (e: unknown) => e instanceof RepoError && e.code === 'conflict', name);
    assert.equal(dump(db), before, name);
    purgeObject(repo, s, o.id, { notes: [note.id] }, { seen: purgeImpact(repo, s, o.id).seen });
    assert.equal(repo.getNote(s, note.id)?.content, 'جلسه');
  }
  const c = fresh(); const o = archived(c);
  purgeObject(c.repo, c.s, o.id, {}, { seen: purgeImpact(c.repo, c.s, o.id).seen });
  assert.equal(c.repo.getObjectAny(c.s, o.id), undefined, 'nothing changed: it goes');
});

test('an answered question: erasing the answer leaves no word of it; erasing the question takes it from the answer and from every request (§۱۷۲)', () => {
  const c = fresh(); const { db, repo, s, node } = c;
  const ask = () => repo.insertThought(s, { nodeId: node, kind: 'question', text: 'رمز گاوصندوق دفتر کجاست؟' });
  const first = ask();
  const answer = repo.toBasis(s, { thoughtId: first.id }, 'Fact', { form: { content: WORDS } });
  repo.updateObject(s, answer.id, { content: 'رمز گاوصندوق دست علی است' }, { reason: 'جا عوض شد' });
  assert.match(renderAiRequest(repo, s, { kind: 'question', request: 'کجاست؟' }, new Date()).markdown, /دست علی است\nجوابِ این سؤال: رمز گاوصندوق دفتر کجاست؟/, 'edited, it still answers the same question');
  const shown = make(c, 'سؤال قدیم', 'رمز گاوصندوق دفتر کجاست؟'); repo.updateObject(s, shown.id, { status: 'Archived' });
  const { copies } = purgeImpact(repo, s, shown.id);
  assert.deepEqual(copies.thoughts.map((t) => t.id), [first.id]);
  purgeObject(repo, s, shown.id, { thoughts: [first.id] });
  assert.ok(!dump(db).includes('دفتر کجاست'), 'the question is nowhere');
  assert.ok(!renderAiRequest(repo, s, { kind: 'question', request: 'چیست؟' }, new Date()).markdown.includes('جوابِ این سؤال'));

  const second = ask(); const other = repo.toBasis(s, { thoughtId: second.id }, 'Fact', { form: { content: 'رمز را سارا دارد' } });
  repo.updateObject(s, other.id, { status: 'Archived' }); purgeObject(repo, s, other.id);
  assert.ok(!dump(db).includes('سارا'));
  assert.deepEqual([repo.getThought(s, second.id)?.resolvedObjectId, repo.getThought(s, second.id)?.resolvedRemoved], [undefined, true]);
});
