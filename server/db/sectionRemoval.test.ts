/**
 * A section with everything in it is removed and brought back (decisions §۱۳۹): sub-sections, items in every state, one that also
 * belongs elsewhere, thoughts, and an exception that holds only there. Everything is as it was, and each step is in the histories.
 */
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { openDatabase } from './database.ts';
import { removeNode, undoRemoval } from './removal.ts';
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
  return { sections: plain(repo.listNodes(s)), items: plain(repo.listObjects(s).map((o) => (o.alsoIn ? { ...o, alsoIn: [...o.alsoIn].sort() } : o))), thoughts: plain(repo.listThoughts(s, { includeResolved: true })), notes: plain(repo.listNotes(s)), relations: plain(repo.listRelationships(s)) };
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
      // archiving an item ends the draft waiting on it (server/db/repo/objects.ts, `endsDraft`), so the undo of «archive» has none to bring back
      const kept = mode === 'archive' ? { ...before, items: before.items.map((o) => ({ ...o, draft: undefined })) } : before;
      assert.deepEqual(JSON.parse(JSON.stringify(seen(w))), JSON.parse(JSON.stringify(kept)));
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
