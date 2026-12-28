/** Whatever takes an item out of use keeps its unapproved draft, and whatever brings the item back brings it back (decisions §۱۴۱). */
import assert from 'node:assert/strict';
import test from 'node:test';
import { openDatabase } from './database.ts';
import { keepOne, purgeObject, removeNode, restoreObject, undoKeep, undoRemoval } from './removal.ts';
import { Repo } from './repo.ts';
import { thinkingSpace } from '../../src/core/thinkingSpace.ts';

const s = { userId: 'local', workspaceId: 'w1' };
const DRAFT = 'ساعت کار ۹ تا ۶، پنج‌شنبه‌ها تا ۱';
function space() {
  const repo = new Repo(openDatabase(':memory:'));
  repo.saveWorkspace(s.userId, { id: 'w1', name: 'w', slug: 'w', description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' } as never);
  const [top, other] = repo.listNodes(s);
  const add = (title: string, extra: Record<string, unknown> = {}) => repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title, content: `${title}.`, nodeId: top.id, ...extra } as never);
  const drafted = (title: string, extra: Record<string, unknown> = {}) => { const o = add(title, extra); repo.updateObject(s, o.id, { title: `${title} تازه`, content: DRAFT, asDraft: true } as never, { actor: 'user', reason: 'فصل عوض شد' }); return repo.getObject(s, o.id)!; };
  return { repo, top, other, add, drafted };
}
const archive = (repo: Repo, id: string) => repo.updateObject(s, id, { status: 'Archived' }, { actor: 'user' });

/** every way out and back: she sees the same item with the same draft, and nothing waits on it meanwhile */
const WAYS: Record<string, (w: ReturnType<typeof space>, id: string) => () => void> = {
  'archive one item': ({ repo }, id) => { archive(repo, id); return () => { restoreObject(repo, s, id); }; },
  'keep the other side of a conflict': ({ repo, add }, id) => { const kept = keepOne(repo, s, repo.getObject(s, id)!, add('ساعت کار ۸ تا ۴'), repo.listObjects(s).find((o) => o.title === 'ساعت کار ۸ تا ۴')!.id, { actor: 'user' }) as { undoId: string }; return () => { undoKeep(repo, s, kept.undoId); }; },
  'archive its section': ({ repo, other }, id) => { const { removal } = removeNode(repo, s, repo.getObject(s, id)!.nodeId, { mode: 'archive', transferTo: other.id }); return () => { undoRemoval(repo, s, removal.id); }; },
};
for (const [name, out] of Object.entries(WAYS)) {
  test(`${name}, then the way back: the draft is exactly as it was`, () => {
    const w = space(); const { repo, top } = w;
    const home = repo.createNode(s, { parentId: top.id, label: 'مغازه' });
    const o = w.drafted('ساعت کار', { nodeId: home.id });
    const back = out(w, o.id);
    const away = repo.getObjectAny(s, o.id)!;
    assert.deepEqual([away.draft, away.heldDraft], [undefined, o.draft]);
    assert.throws(() => repo.approveDraft(s, o.id), /پیش‌نویسی برای تأیید نیست/, 'nothing to approve on an item out of use');
    back();
    const now = repo.getObject(s, o.id)!;
    assert.deepEqual([now.status, now.content, now.version, now.draft, now.heldDraft], ['Confirmed', o.content, o.version, o.draft, undefined]);
  });
}

test('replaced, and its replacement archived: it comes back with its draft', () => {
  const { repo, top, drafted } = space(); const o = drafted('ساعت کار');
  const next = repo.supersedeObject(s, o.id, { type: 'Fact', provenance: 'User Input', title: 'ساعت کار زمستان', content: '۱۰ تا ۴', nodeId: top.id }).object;
  assert.equal(next.draft, undefined);
  archive(repo, next.id); restoreObject(repo, s, o.id);
  assert.deepEqual(repo.getObject(s, o.id)!.draft, o.draft);
});

test('back as an older version of what replaced it: her newer draft there is not written over, and the old one stays with its item', () => {
  const { repo, top, drafted } = space(); const o = drafted('ساعت کار');
  const next = repo.supersedeObject(s, o.id, { type: 'Fact', provenance: 'User Input', title: 'ساعت کار زمستان', content: '۱۰ تا ۴', nodeId: top.id }).object;
  repo.updateObject(s, next.id, { content: '۱۰ تا ۳', asDraft: true } as never, { actor: 'user' });
  assert.throws(() => restoreObject(repo, s, o.id), /پیش‌نویسی منتظر است/);
  assert.deepEqual([repo.getObject(s, next.id)!.draft?.content, repo.getObjectAny(s, o.id)!.heldDraft], ['۱۰ تا ۳', o.draft]);
});

test('back, then approved or rewritten: that newer act ends it, and a second archive brings nothing old back', () => {
  for (const act of ['approve', 'reject', 'write'] as const) {
    const { repo, drafted } = space(); const o = drafted('ساعت کار');
    archive(repo, o.id); restoreObject(repo, s, o.id);
    if (act === 'approve') repo.approveDraft(s, o.id); else if (act === 'reject') repo.rejectDraft(s, o.id); else repo.updateObject(s, o.id, { content: 'هر روز ۸ تا ۸' });
    const text = repo.getObject(s, o.id)!.content;
    archive(repo, o.id); restoreObject(repo, s, o.id);
    assert.deepEqual([repo.getObject(s, o.id)!.draft, repo.getObject(s, o.id)!.content], [undefined, text], act);
  }
});

test('back as a suggestion: one decision waits, the draft can be read, and approving, editing or refusing it loses neither text', () => {
  const back = () => {
    const w = space(); const { repo, top } = w; const o = w.drafted('ساعت کار', { slotKey: 'hours' });
    archive(repo, o.id); w.add('ساعت کار زمستان', { slotKey: 'hours', nodeId: top.id }); restoreObject(repo, s, o.id);
    const waiting = () => thinkingSpace({ objects: repo.listObjects(s), notes: [], thoughts: [], nodes: repo.listNodes(s), relationships: [] } as never, { kinds: ['waiting'] } as never).waiting.filter((x) => x.object.id === o.id).map((x) => x.type);
    return { repo, o, waiting, now: () => repo.getObjectAny(s, o.id)! };
  };
  const a = back();
  assert.deepEqual([a.now().status, a.now().draft, a.now().heldDraft, a.waiting()], ['Proposed', undefined, a.o.draft, ['proposal']]);
  a.repo.updateObject(s, a.o.id, { status: 'Confirmed' }, { actor: 'user' });
  assert.deepEqual([a.now().content, a.now().draft, a.waiting()], [a.o.content, a.o.draft, ['draft']], 'approved: its own text is the truth, the draft asks next');
  const b = back();
  b.repo.updateObject(s, b.o.id, { content: 'هر روز ۸ تا ۸' }); b.repo.updateObject(s, b.o.id, { status: 'Confirmed' }, { actor: 'user' });
  assert.deepEqual([b.now().content, b.now().draft], ['هر روز ۸ تا ۸', b.o.draft]);
  const c = back(); archive(c.repo, c.o.id);
  assert.deepEqual([c.now().heldDraft, c.waiting()], [c.o.draft, []]);
});

test('a permanent delete takes the kept draft with it: no table holds its words', () => {
  const { repo, drafted } = space(); const o = drafted('ساعت کار');
  archive(repo, o.id); purgeObject(repo, s, o.id);
  const all = repo.db.tables().map((t) => JSON.stringify(repo.db.prepare(`SELECT * FROM ${t}`).all())).join('\n');
  assert.ok(!all.includes('پنج‌شنبه‌ها'));
});
