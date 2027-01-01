/**
 * A section with everything in it is removed and brought back (decisions §۱۳۹): sub-sections, items in every state, one that also
 * belongs elsewhere, thoughts, and an exception that holds only there. Everything is as it was, and each step is in the histories.
 */
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { effectiveFor, effectPlacesOf, inForce } from '../../src/core/effectiveContext.ts';
import { openDatabase } from './database.ts';
import { planNodeRemoval, removeNode, restoreObject, undoRemoval } from './removal.ts';
import { Repo } from './repo.ts';

const s = { userId: 'local', workspaceId: 'w1' };
const DAY = 86_400_000;
const START = Date.parse('2026-03-01T08:00:00Z');

function space() {
  const repo = new Repo(openDatabase(':memory:'));
  repo.saveWorkspace(s.userId, { id: 'w1', name: 'w', slug: 'w', description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' } as never);
  const top = repo.listNodes(s)[0].id;
  const section = (label: string, parentId: string) => { mock.timers.tick(1000); return repo.createNode(s, { parentId, label }).id; };
  const shop = section('فروشگاه', top), bulk = section('عمده', shop), abroad = section('صادرات', bulk), office = section('دفتر', top);
  const add = (title: string, nodeId: string, extra: Record<string, unknown> = {}) => { mock.timers.tick(1000); return repo.createObject(s, { type: 'Decision', status: 'Confirmed', provenance: 'User Input', title, content: `${title}.`, nodeId, ...extra } as never); };
  const redLine = add('بدون تخفیف', top, { type: 'Constraint' });
  const exception = add('عمده ۱۰٪ تخفیف دارد', bulk);
  repo.setOverride(s, exception.id, redLine.id, { reason: 'قرارداد عمده' });
  add('پیشنهاد ارسال رایگان', shop, { status: 'Proposed' });
  const waitingText = add('ساعت کار ۹ تا ۵', shop, { type: 'Fact' });
  repo.updateObject(s, waitingText.id, { content: 'ساعت کار ۹ تا ۶', asDraft: true } as never, { actor: 'user' });
  const old = add('حداقل سفارش ۵ عدد', bulk);
  repo.supersedeObject(s, old.id, { type: 'Decision', provenance: 'User Input', title: 'حداقل سفارش ۱۰ عدد', content: 'ده.', nodeId: bulk } as never);
  repo.updateObject(s, add('نمایشگاه پاییز', shop).id, { status: 'Archived' }, { actor: 'user' });
  repo.updateObject(s, add('انبار مشترک', shop).id, { alsoIn: [office] } as never, { actor: 'user' });
  repo.updateObject(s, add('قرارداد باربری', office).id, { alsoIn: [shop, abroad] } as never, { actor: 'user' });
  add('گمرک', abroad, { type: 'Fact' });
  mock.timers.tick(1000);
  repo.createNote(s, shop, '[ایده] بسته‌بندی هدیه');
  repo.createNote(s, bulk, '[سؤال] مالیات عمده چقدر است؟');
  repo.createNote(s, abroad, '[فرض] دبی مشتری دارد');
  const thought = (text: string) => repo.listThoughts(s, { includeResolved: true }).find((t) => t.text === text)!;
  repo.createObject(s, { type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: 'بسته‌بندی هدیه', content: 'بسته‌بندی هدیه', nodeId: shop, source: { kind: 'note', thoughtId: thought('بسته‌بندی هدیه').id, at: '2026-03-01T08:00:00Z' } } as never, undefined, { byHand: true });
  return { repo, shop, bulk, abroad, office };
}
type Space = ReturnType<typeof space>;

/** what she sees: everything but the day a row was last touched */
const seen = ({ repo }: Space) => {
  const plain = (rows: object[]) => rows.map((r) => ({ ...r, updatedAt: undefined })).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return { sections: plain(repo.listNodes(s)), items: plain(repo.listObjects(s).map((o) => ({ ...o, alsoIn: o.alsoIn ? [...o.alsoIn].sort() : undefined, effectNodeIds: effectPlacesOf(o) }))), thoughts: plain(repo.listThoughts(s, { includeResolved: true })), notes: plain(repo.listNotes(s)), relations: plain(repo.listRelationships(s)) };
};
/** the lines the removal and its undo added, per item and per thought */
const added = ({ repo }: Space, since: string) => ({
  items: Object.fromEntries(repo.listObjects(s).map((o) => [o.title, repo.listChanges(s, { objectId: o.id }).filter((c) => c.at > since).map((c) => c.kind)]).filter(([, k]) => k.length)),
  thoughts: Object.fromEntries((repo.db.prepare("SELECT t.text, count(*) AS n FROM thought_events e JOIN thoughts t ON t.id = e.thought_id WHERE e.event_kind = 'moved' AND e.at > ? GROUP BY t.text").all(since) as Array<{ text: string; n: number }>).map((r) => [r.text, Number(r.n)])),
});

for (const mode of ['move', 'archive'] as const) {
  test(`a full section removed (${mode}) and brought back: everything is as it was, and each step is in the histories`, () => {
    mock.timers.enable({ apis: ['Date'], now: START });
    try {
      const w = space();
      const before = seen(w), since = new Date().toISOString();
      mock.timers.tick(DAY);
      const { removal } = removeNode(w.repo, s, w.shop, { mode, transferTo: w.office });
      const gone = seen(w);
      assert.ok(!w.repo.listNodes(s).some((n) => n.id === w.shop) && gone.items.length === before.items.length, 'the section is gone, nothing in it is');
      assert.deepEqual(w.repo.listObjects(s).filter((o) => o.alsoIn?.includes(w.shop)), []);
      mock.timers.tick(DAY);
      undoRemoval(w.repo, s, removal.id);
      assert.deepEqual(seen(w), before);
      const two = ['edited', 'edited'], back = ['archived', 'status_changed'];
      const log = added(w, since);
      if (mode === 'move') {
        assert.deepEqual(log.thoughts, { 'بسته‌بندی هدیه': 2 });
        assert.deepEqual(log.items['گمرک'], undefined, 'a sub-section keeps what is in it');
        for (const t of ['ساعت کار ۹ تا ۵', 'انبار مشترک', 'نمایشگاه پاییز', 'قرارداد باربری']) assert.equal(log.items[t]?.length, 2, t);
      } else {
        assert.deepEqual(log.thoughts, { 'بسته‌بندی هدیه': 2, 'مالیات عمده چقدر است؟': 2, 'دبی مشتری دارد': 2 });
        assert.deepEqual([log.items['گمرک'], log.items['قرارداد باربری'], log.items['نمایشگاه پاییز'], log.items['حداقل سفارش ۵ عدد']], [back, two, undefined, undefined]);
      }
    } finally { mock.timers.reset(); }
  });
}

/** what applies where, after: the state itself, not only that an undo brings it back (decisions §۱۹۵) */
function effects() {
  const repo = new Repo(openDatabase(':memory:'));
  repo.saveWorkspace(s.userId, { id: 'w1', name: 'w', slug: 'w', description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' } as never);
  const section = (label: string, parentId?: string) => repo.createNode(s, { label, ...(parentId ? { parentId } : {}) }).id;
  const P = section('P'), A = section('A', P), A1 = section('A1', A), B = section('B'), C = section('C');
  const add = (title: string, nodeId: string, extra: Record<string, unknown> = {}) => repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title, content: title, nodeId, ...extra } as never).id;
  const at = (...effectNodeIds: string[]) => ({ reach: 'position', effectNodeIds });
  const ids = { old: add('old', A), own: add('own', A, at(A)), far: add('far', B, at(A)), two: add('two', B, at(A, C)), deep: add('deep', B, at(A1)), out: add('out', A, at(B)) };
  const names = new Map(repo.listNodes(s).map((n) => [n.id, n.label]));
  /** the sections where each is in force, and the version it has */
  const applies = () => { const nodes = repo.listNodes(s), all = repo.listObjects(s); return Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, nodes.filter((n) => inForce(effectiveFor(n.id, all, nodes, [], '2026-02-01')).some((i) => i.object.id === id)).map((n) => names.get(n.id)!).sort().join(' ')])); };
  return { repo, P, A, A1, B, C, ids, applies };
}

test('a section removed and its content moved: every item applies where the content went, in one line of its history and with no new version', () => {
  const w = effects();
  const plan = planNodeRemoval(w.repo, s, w.A, { transferTo: w.C });
  const { removal } = removeNode(w.repo, s, w.A, { transferTo: w.C });
  assert.deepEqual(w.applies(), { old: 'A1 C', own: 'A1 C', far: 'A1 C', two: 'A1 C', deep: 'A1', out: 'B' });
  for (const m of plan.effect.moves) assert.deepEqual(w.repo.getObjectAny(s, m.id)?.effectNodeIds, m.to, 'what the dialog said is what was done');
  assert.ok(w.repo.listObjects(s).every((o) => o.version === 1), 'no output and no dependent is asked to look again at words that did not change');
  for (const id of [w.ids.own, w.ids.far]) assert.deepEqual(w.repo.listChanges(s, { objectId: id }).map((c) => [c.kind, c.reason, c.after?.effectNodeIds]).slice(1), [['edited', 'بخش «A» حذف شد', [w.C]]]);
  w.repo.updateObject(s, w.ids.far, { content: 'دوباره', effectNodeIds: w.repo.getObjectAny(s, w.ids.far)!.effectNodeIds }); // the form sends the sections it read
  undoRemoval(w.repo, s, removal.id);
  assert.deepEqual(w.applies(), { old: 'A A1', own: 'A A1', far: 'A A1', two: 'A A1 C', deep: 'A1', out: 'B' });
});

test('an effect she chose after the removal is newer than its undo', () => {
  const w = effects();
  const { removal } = removeNode(w.repo, s, w.A, { transferTo: w.C });
  w.repo.updateObject(s, w.ids.far, { effectNodeIds: [w.B] });
  undoRemoval(w.repo, s, removal.id);
  assert.equal(w.applies().far, 'B');
});

test('a branch archived: what is kept elsewhere only leaves it, and what was archived applies in the section it comes back to', () => {
  const w = effects();
  const { removal } = removeNode(w.repo, s, w.A, { mode: 'archive' });
  assert.deepEqual(w.applies(), { old: '', own: '', far: '', two: 'C', deep: '', out: '' });
  for (const id of [w.ids.old, w.ids.own]) { restoreObject(w.repo, s, id); assert.ok(w.repo.listChanges(s, { objectId: id }).some((c) => (c.after?.effectNodeIds as string[] | undefined)?.[0] === w.P), 'and its history says so'); }
  restoreObject(w.repo, s, w.ids.out, w.C);
  assert.deepEqual(w.applies(), { old: 'P', own: 'P', far: '', two: 'C', deep: '', out: 'B' });
  undoRemoval(w.repo, s, removal.id);
  assert.deepEqual([w.applies().far, w.applies().two, w.applies().deep], ['A A1', 'A A1 C', 'A1']);
});

test('an empty section removed: an item that applied only there applies nowhere, and comes back with the undo', () => {
  const w = effects();
  assert.equal(removeNode(w.repo, s, w.A1, {}).plan.effect.sentences[0], 'واقعیت «deep» می‌ماند، ولی دیگر در هیچ بخشی اثر ندارد.');
  assert.equal(w.applies().deep, '');
});

test('a section with only an example in it: the example is not left in a section that is gone', () => {
  const w = effects();
  w.repo.createSample(s, { type: 'Fact', title: 'نمونه', content: 'نمونه', nodeId: w.A1 } as never);
  const home = () => w.repo.listSampleObjects(s).map((o) => o.nodeId);
  const { removal } = removeNode(w.repo, s, w.A1, {});
  assert.deepEqual(home(), [w.A]);
  undoRemoval(w.repo, s, removal.id);
  assert.deepEqual(home(), [w.A1]);
});
