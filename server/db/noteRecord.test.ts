/** decisions §۱۰۶: a thought written in «افزودن» is not a note too, and its kind and its section stay hers */
import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { migrate } from './migrations.ts';
import { Repo } from './repo.ts';
import { purgeImpact, purgeObject, undoCreate } from './removal.ts';
import { exportWorkspace, restoreWorkspace } from './workspaceBackup.ts';
import { ownNotes } from '../../src/core/noteRecord.ts';
import { lineDraft } from '../../src/core/noteDraft.ts';
import { provenanceOf } from '../../src/core/provenance.ts';
import { buildSearchIndex, searchIndex } from '../../src/core/globalSearch.ts';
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
  assert.deepEqual(migrate(db, 41), [41]);
  assert.deepEqual(db.prepare('SELECT * FROM notes ORDER BY id').all(), before.map((r) => ({ ...r, as_thought: null })));
  migrate(db);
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

test('how a thought was closed is read from its history: set aside, made a section, became an item; opened again it says nothing', () => {
  const { repo, s, nodeId } = fresh();
  const make = (text: string) => { const n = repo.createNote(s, nodeId, `[فکر] ${text}`); return repo.listThoughts(s).find((t) => t.sourceNoteId === n.id)!.id; };
  const [aside, section] = [make('الف'), make('ب')];
  const how = (id: string) => { const one = repo.getThought(s, id)!.closedAs; assert.deepEqual(repo.listThoughts(s, { includeResolved: true }).find((t) => t.id === id)!.closedAs, one); return one; };
  repo.setAsideThought(s, aside); repo.resolveThought(s, section, { nodeId });
  assert.deepEqual([how(aside), how(section)], [{ how: 'set_aside' }, { how: 'section', nodeId }]);
  repo.reopenThought(s, aside);
  assert.equal(how(aside), undefined);
});

test('edited after it was written: the first words are in its history, open and closed', () => {
  const { repo, s, nodeId } = fresh();
  repo.createNote(s, nodeId, '[فکر] از دو تأمین‌کننده بخریم');
  const t = repo.listThoughts(s)[0];
  repo.reviseThought(s, t.id, 'فقط از علی بخریم');
  for (const close of [false, true]) {
    if (close) repo.setAsideThought(s, t.id);
    const h = repo.getThoughtHistory(s, t.id).entries;
    assert.equal(h.find((e) => e.kind === 'revision')!.details.beforeText, 'از دو تأمین‌کننده بخریم');
    assert.equal(h.find((e) => e.kind === 'created')!.details.sourceQuote, 'از دو تأمین‌کننده بخریم');
  }
});

test('several lines, only some of them thoughts: the whole text stays a listed note, whatever becomes of its thoughts', () => {
  const f = fresh(); const { repo, s, nodeId } = f;
  const text = 'جلسه با علی\n[ایده] تخفیف پلکانی\nقیمت تا پایان ماه ثابت است\n[سؤال] حمل با کیست؟';
  repo.createNote(s, nodeId, text);
  assert.deepEqual(hers(f), [text]);
  const [a, b] = repo.listThoughts(s);
  repo.setAsideThought(s, a.id); repo.eraseThoughts(s, [b.id]);
  assert.deepEqual(hers(f), [text]);
});

test('erased for good with the item it said: its own row goes too, with its first words and options; the thoughts beside it stay', () => {
  const f = fresh(); const { db, repo, s, nodeId } = f;
  repo.createNote(s, nodeId, '[ایده] رمز گاوصندوق ۴۸۲۱\n[ایده] رنگ تازهٔ بسته');
  const d = repo.createNote(s, nodeId, '[تصمیم باز] کدام گاوصندوق؟\n- رمز گاوصندوق ۴۸۲۱\n- دومی');
  const said = repo.listThoughts(s).find((t) => t.text.includes('۴۸۲۱'))!;
  repo.reviseThought(s, said.id, 'چیز دیگری');
  const o = repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'گاوصندوق', content: 'رمز گاوصندوق ۴۸۲۱', nodeId });
  repo.updateObject(s, o.id, { status: 'Archived' });
  const { copies } = purgeImpact(repo, s, o.id);
  const decision = repo.listThoughts(s).find((t) => t.sourceNoteId === d.id)!;
  assert.deepEqual(copies.notes, [], 'a thought is not offered a second time as a note');
  assert.deepEqual(copies.thoughts.map((t) => t.id).sort(), [said.id, decision.id].sort());
  purgeObject(repo, s, o.id, { thoughts: copies.thoughts.map((t) => t.id) });
  assert.deepEqual(hers(f), [], 'nothing comes back to sight as a note');
  assert.deepEqual(repo.listThoughts(s, { includeResolved: true }).map((t) => [t.text, t.sourceState]), [['رنگ تازهٔ بسته', undefined]]);
  assert.ok(!JSON.stringify(repo.db.tables().map((t) => db.prepare(`SELECT * FROM "${t}"`).all())).match(/۴۸۲۱|(?<![\w-])4821(?![\w-])/), 'no trace in any table'); // a random id may hold these digits
});

// ── decisions §۱۱۰: what is a note is what she wrote as a note ──
test('a note stays a note whatever its text looks like, and a «؟» in it is not put on her list', () => {
  const f = fresh(); const { repo, s, nodeId } = f;
  const minutes = 'صورت‌جلسهٔ دیروز\nقیمت بعدی کی می‌آید؟\nسفارش ۲۰ کیلو';
  const n = repo.createNote(s, nodeId, minutes, { asNote: true });
  assert.deepEqual(repo.listThoughts(s, { includeResolved: true }), []);
  repo.updateNote(s, n.id, `${minutes}\nارسال با کیست؟`);
  assert.deepEqual(repo.listThoughts(s), [], 'nor when the note is edited');
  // marked by her, it is a thought; unmarked again, the thought she made stays
  repo.updateNote(s, n.id, minutes.replace('قیمت', '[سؤال] قیمت'));
  assert.deepEqual(repo.listThoughts(s).map((t) => [t.kind, t.text]), [['question', 'قیمت بعدی کی می‌آید؟']]);
  repo.updateNote(s, n.id, minutes);
  assert.equal(repo.listThoughts(s).length, 1);
  repo.createNote(s, nodeId, '[ایده] متنی که با نشانه آغاز می‌شود', { asNote: true });
  assert.equal(hers(f).length, 2);
});

test('questions that were thoughts before §۱۱۰ stay: an old backup, an edit of the note, and the undo of a delete with its thoughts', () => {
  const f = fresh(); const { repo, s, nodeId } = f;
  const content = 'جلسه\nقیمت چند؟';
  repo.importNote(s, { id: 'old', workspaceId: 'w1', nodeId, content, createdAt: '2026-01-02', updatedAt: '2026-01-02' });
  const was = repo.listThoughts(s); assert.deepEqual(was.map((t) => [t.kind, t.inferred]), [['question', true]]);
  repo.updateNote(s, 'old', `${content}\nسطر تازه`);
  assert.deepEqual(repo.listThoughts(s).map((t) => [t.id, t.sourceState]), [[was[0].id, undefined]]);
  const note = repo.getNote(s, 'old')!; const questions = [was[0].sourceLineKey!];
  repo.deleteNote(s, 'old', { removeThoughts: true });
  assert.equal(repo.listThoughts(s).length, 0);
  repo.restoreNote(s, { ...note, questions });
  assert.deepEqual(repo.listThoughts(s).map((t) => t.text), ['قیمت چند؟']);
});

test('«نگه داشتن به‌عنوان یادداشت»: the words and the day go to a note, the thought closes saying so, and both ways back work', () => {
  const f = fresh(); const { repo, s, nodeId } = f;
  repo.createNote(s, nodeId, '[فکر] مشتری گفت\\\nقیمت بالاست');
  const t = repo.listThoughts(s)[0];
  const r = repo.keepThoughtAsNote(s, t.id);
  assert.equal(r.note.id, t.id, 'the kind changes, not the record');
  assert.deepEqual(hers(f), ['مشتری گفت\nقیمت بالاست']);
  assert.equal(r.note.createdAt, t.createdAt);
  assert.deepEqual(r.thought.closedAs, { how: 'note' });
  assert.deepEqual(repo.listThoughts(s), []);
  assert.throws(() => repo.keepThoughtAsNote(s, t.id), /بسته/);
  repo.reopenThought(s, t.id);
  assert.deepEqual([hers(f), repo.listThoughts(s).map((x) => x.id)], [[], [t.id]]);
  assert.throws(() => repo.deleteNote(s, r.note.id), /اکنون فکر است/, 'a stale tab cannot delete the converted record');
  // a kind (often read from a «؟») does not stand in the way, and is back with the thought
  repo.reclassifyThought(s, t.id, 'question');
  repo.keepThoughtAsNote(s, t.id);
  assert.equal(repo.reopenThought(s, t.id).kind, 'question');
  // what a note has no place for does
  repo.reviseThought(s, t.id, t.text, { facets: ['نوروز'] });
  assert.throws(() => repo.keepThoughtAsNote(s, t.id), /برچسب/);
  repo.createNote(s, nodeId, '[تصمیم باز] کدام؟\n- اول\n- دوم');
  assert.throws(() => repo.keepThoughtAsNote(s, repo.listThoughts(s).find((x) => x.kind === 'open_decision')!.id), /گزینه/);
  repo.createNote(s, nodeId, '[فرض] مشتری می‌ماند');
  const a = repo.listThoughts(s).find((x) => x.kind === 'assumption')!; repo.setAssumptionWork(s, a.id, { working: true });
  assert.throws(() => repo.keepThoughtAsNote(s, a.id), /بازبینی/);
  // nor does one another decision waits on (§۱۱۴): closing it as a note would leave that decision waiting on nothing
  repo.createNote(s, nodeId, '[تصمیم باز] کجا؟'); repo.createNote(s, nodeId, '[تصمیم باز] چه روزی؟');
  const open = (x: string) => repo.listThoughts(s).find((y) => y.text === x)!.id;
  repo.setDependencies(s, open('چه روزی؟'), [open('کجا؟')]);
  for (const x of ['چه روزی؟', 'کجا؟']) assert.throws(() => repo.keepThoughtAsNote(s, open(x)), /وابستگی/);
  repo.createNote(s, nodeId, '[فکر] نشست دارد');
  const held = repo.listThoughts(s).find((x) => x.text === 'نشست دارد')!;
  repo.saveThoughtSession(s, held.id, { sources: [], draft: 'پیش‌نویس نشست' }, null);
  assert.throws(() => repo.keepThoughtAsNote(s, held.id), /نشست/);
  assert.equal(repo.getThought(s, held.id)?.text, 'نشست دارد');
  assert.equal(repo.getThought(s, held.id)?.session?.draft, 'پیش‌نویس نشست');
  assert.equal(repo.listThoughts(s).some((x) => x.id === held.id), true);
});

test('«تبدیل به فکر»: the whole note is one open thought with her exact words, no note is left beside it, and «واگرد» brings it back as it was', () => {
  const f = fresh(); const { repo, s, nodeId } = f;
  const text = 'شاید از دو جا بخریم\n\n\n  - یکی نزدیک\n  - یکی ارزان؟';
  const n = repo.createNote(s, nodeId, text, { asNote: true }); repo.saveCanvasItem(s, 'free', `note:${n.id}`, { x: 5, y: 6 });
  const r = repo.noteToThought(s, n.id);
  assert.equal(r.thought.id, n.id);
  assert.deepEqual([r.thought.text, r.thought.kind, r.thought.status, r.thought.createdAt], [text, null, 'open', n.createdAt]);
  assert.deepEqual([hers(f), repo.listThoughts(s).length], [[], 1]);
  assert.deepEqual(repo.undoNoteToThought(s, n, r.thought.id), n);
  assert.deepEqual([hers(f), repo.listThoughts(s, { includeResolved: true }), repo.notePosition(s, n.id)], [[text], [], { x: 5, y: 6 }]);
  // work done on the thought since is not thrown away by a late «واگرد»
  const again = repo.noteToThought(s, n.id); repo.reviseThought(s, again.thought.id, 'از سه جا بخریم');
  assert.throws(() => repo.undoNoteToThought(s, n, again.thought.id), /عوض شده/);
  assert.equal(repo.listThoughts(s)[0].text, 'از سه جا بخریم');
});

test('«تبدیل به فکر» and back: a thought kept as a note returns with its kind; a note one line of which is a thought is not one thought', () => {
  const f = fresh(); const { repo, s, nodeId } = f;
  repo.createNote(s, nodeId, '[سؤال] ارسال با کیست؟');
  const id = repo.listThoughts(s)[0].id;
  const { note } = repo.keepThoughtAsNote(s, id);
  const answer = repo.noteToThought(s, note.id);
  assert.equal(answer.thought.kind, 'question');
  assert.equal(answer.thought.id, id);
  assert.deepEqual(hers(f), []);
  const minutes = repo.createNote(s, nodeId, 'جلسه\n[ایده] تخفیف پلکانی', { asNote: true });
  assert.throws(() => repo.noteToThought(s, minutes.id), /خودش فکر است/);
  assert.equal(repo.getNote(s, minutes.id)!.content, minutes.content);
});

test('correcting a derived thought keeps its source and brings its own older note text through both conversions', () => {
  const f = fresh(); const { repo, s, nodeId } = f;
  const noteSource = repo.createNote(s, nodeId, 'جلسه\nمتن نخست', { asNote: true });
  const source = repo.updateNote(s, noteSource.id, 'جلسه\n[ایده] متن نخست');
  const thought = repo.listThoughts(s).find((a) => a.sourceNoteId === source.id)!;
  assert.equal(thought.nodeId, '', 'the source note is in a section; the new thought has not been placed');
  const note = repo.keepThoughtAsNote(s, thought.id).note;
  repo.updateNote(s, note.id, 'متن بازبینی‌شده');
  const was = repo.getNote(s, note.id)!;
  const findRecord = () => searchIndex(buildSearchIndex({ objects: [], nodes: repo.listNodes(s), notes: repo.listNotes(s), thoughts: repo.listThoughts(s, { includeResolved: true }) }), 'بازبینی‌شده', { commands: [] });
  assert.deepEqual([findRecord().note.map((r) => r.id), findRecord().thought], [[thought.id], []]);
  const opened = repo.noteToThought(s, note.id).thought;
  assert.equal(opened.id, thought.id);
  assert.equal(opened.sourceNoteId, source.id);
  assert.equal(opened.text, 'متن بازبینی‌شده');
  assert.equal(repo.getNote(s, source.id)?.content, source.content);
  assert.deepEqual(hers(f), [source.content]);
  assert.deepEqual([findRecord().note, findRecord().thought.map((r) => r.id)], [[], [thought.id]]);
  assert.deepEqual(repo.getThoughtHistory(s, thought.id).noteTexts.map((v) => v.content), ['متن نخست']);
  const restored = repo.undoNoteToThought(s, was, thought.id, opened.updatedAt);
  assert.equal(restored.id, thought.id);
  assert.equal(repo.getThought(s, thought.id)?.status, 'resolved');
  assert.deepEqual(new Set(hers(f)), new Set([source.content, 'متن بازبینی‌شده']));
});

test('a line went to «مبنا», then its note became a thought: both «واگرد»s, in either order, bring everything back, and the item keeps its source', () => {
  for (const order of ['thought first', 'item first'] as const) {
    const f = fresh(); const { repo, s, nodeId } = f;
    const line = 'شمارهٔ دفتر ۲۲۳۳ است'; const text = `سلام\n${line}\nکلید جمعه`;
    const n = repo.createNote(s, nodeId, text, { asNote: true });
    const draft = lineDraft(n, line);
    const item = repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: draft.title, content: draft.content, nodeId, source: draft.source });
    const r = repo.noteToThought(s, n.id);
    const from = () => provenanceOf({ objectId: item.id, objects: repo.listObjects(s), relationships: [], notes: repo.listNotes(s), deliverables: [] }).links[0];
    assert.deepEqual([from().text, from().target], [`از فکری آمد: «${line}»`, { type: 'note', noteId: n.id, nodeId }], order);
    const undoItem = () => { undoCreate(repo, s, item.id); };
    const undoThought = () => { assert.deepEqual(repo.undoNoteToThought(s, n, r.thought.id), n, order); };
    if (order === 'thought first') { undoThought(); assert.equal(from().text, `از یک یادداشت آمد: «${line}»`); undoItem(); } else { undoItem(); assert.equal(repo.listThoughts(s)[0].text, text); undoThought(); }
    assert.deepEqual([hers(f), repo.listNotes(s), repo.listThoughts(s, { includeResolved: true }), repo.listObjects(s)], [[text], [n], [], []], order);
  }
});

test('the journey is recorded: the day a note, or a line of it, became a thought, and a kind changed by the line\'s mark; an import records neither', () => {
  const f = fresh(); const { db, repo, s, nodeId } = f;
  const events = (id: string) => (db.prepare("SELECT event_kind AS k, before_value AS b, after_value AS a, at FROM thought_events WHERE thought_id = ? AND event_kind != 'created' ORDER BY rowid").all(id) as Array<{ k: string; b: string | null; a: string | null; at: string }>);
  const old = (n: { id: string }) => db.prepare("UPDATE notes SET created_at = '2026-01-05T00:00:00.000Z' WHERE id = ?").run(n.id);
  // the whole note: the thought carries the note's day, the event the real one; undo is still exact, and its history shows both days
  const whole = repo.createNote(s, nodeId, 'از دو جا بخریم', { asNote: true }); old(whole);
  const w = repo.noteToThought(s, whole.id).thought;
  assert.equal(w.createdAt, '2026-01-05T00:00:00.000Z');
  assert.deepEqual(events(w.id).map((e) => [e.k, e.a, e.at > '2026-01-06']), [['became_thought', whole.id, true]]);
  assert.deepEqual(repo.getThoughtHistory(s, w.id).entries.map((e) => e.kind), ['created', 'became_thought']);
  // one line of a note, then another kind on the same line, then an edit of another line
  const m = repo.createNote(s, nodeId, 'صورت‌جلسه\nتخفیف بدهیم', { asNote: true }); old(m);
  repo.updateNote(s, m.id, 'صورت‌جلسه\n[ایده] تخفیف بدهیم');
  const line = repo.listThoughts(s).find((t) => t.sourceNoteId === m.id)!;
  repo.updateNote(s, m.id, 'صورت‌جلسه\n[سؤال] تخفیف بدهیم'); repo.updateNote(s, m.id, 'صورت‌جلسهٔ شنبه\n[سؤال] تخفیف بدهیم');
  assert.equal(repo.getThought(s, line.id)?.kind, 'question');
  assert.deepEqual(events(line.id).map((e) => [e.k, e.b, e.a]), [['became_thought', null, m.id], ['reclassified', 'idea', 'question']]);
  assert.deepEqual(repo.getThoughtHistory(s, line.id).entries.map((e) => e.kind), ['created', 'became_thought', 'reclassification']);
  // a thought written as one was never a note
  repo.createNote(s, nodeId, '[ایده] کارت هدیه'); const born = repo.listThoughts(s).find((t) => t.text === 'کارت هدیه')!;
  assert.deepEqual(events(born.id), []);
  // a backup carries them, pointing at the restored note; an erased thought leaves none
  const back = restoreWorkspace(repo, U, JSON.parse(JSON.stringify(exportWorkspace(repo, s))));
  const bs = { userId: U, workspaceId: back.id }; const twin = repo.listThoughts(bs).find((t) => t.text === 'تخفیف بدهیم')!;
  assert.deepEqual(events(twin.id).map((e) => [e.k, e.a]), [['became_thought', twin.sourceNoteId], ['reclassified', 'question']]);
  repo.eraseThoughts(s, [line.id]);
  assert.deepEqual(events(line.id), []);
});
