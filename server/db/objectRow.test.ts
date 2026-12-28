/** What always goes with a write of an item's row, whoever writes it (decisions §۱۳۹). The one place itself: scripts/writers.test.ts. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { openDatabase } from './database.ts';
import { changeObject } from './objectRow.ts';
import { keepOne, undoKeep } from './removal.ts';
import { Repo } from './repo.ts';

const s = { userId: 'local', workspaceId: 'w1' };
function space() {
  const repo = new Repo(openDatabase(':memory:'));
  repo.saveWorkspace(s.userId, { id: 'w1', name: 'w', slug: 'w', description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' } as never);
  const node = repo.listNodes(s)[0].id;
  const add = (title: string, extra: Record<string, unknown> = {}) => repo.createObject(s, { type: 'Decision', status: 'Confirmed', provenance: 'User Input', title, content: title, nodeId: node, ...extra } as never);
  return { repo, node, add };
}

test('«واگرد» of keeping a proposal says that the red line it set aside holds again', () => {
  const { repo, node, add } = space();
  const wholesale = repo.createNode(s, { parentId: node, label: 'عمده' });
  const rule = add('بدون تخفیف', { type: 'Constraint' });
  const waiting = add('عمده ۱۰٪ تخفیف دارد', { status: 'Proposed', nodeId: wholesale.id });
  const other = add('عمده تخفیف ندارد', { nodeId: wholesale.id });
  repo.setOverride(s, waiting.id, rule.id, { reason: 'قرارداد عمده' });
  const said = () => repo.listChanges(s, { objectId: waiting.id }).filter((c) => c.after?.overrides).map((c) => (c.after!.overrides as string[]).length);
  const kept = keepOne(repo, s, waiting, other, waiting.id, { actor: 'user', reason: 'انتخاب' }) as { undoId?: string };
  assert.deepEqual(said(), [1], 'its approval sets the red line aside, and the log says so');
  const at = new Date().toISOString();
  repo.saveDeliverable(s, { id: 'd1', workspaceId: 'w1', workstreamId: 'external', deliverableId: 'd1', title: 'فهرست قیمت', content: 'x', executionMode: 'auto', usedContext: [{ id: rule.id, version: 1 }], rebuildCount: 0, createdAt: at } as never);
  while (new Date().toISOString() <= at) { /* the undo is a later moment than the output */ }
  undoKeep(repo, s, kept.undoId!);
  assert.equal(repo.getObject(s, waiting.id)!.status, 'Proposed');
  assert.deepEqual(said(), [1, 0], 'a proposal sets nothing aside');
  assert.deepEqual(repo.computeStale(s).map((x) => [x.deliverableId, x.reasons[0].kind]), [['d1', 'scope_changed']], 'an output made meanwhile with that red line asks for a look');
});

test('a new version keeps its text, and a change that says nothing says why', () => {
  const { repo, add } = space();
  const o = add('ساعت کار: ۹ تا ۵');
  changeObject(repo, s, o.id, { content: '۹ تا ۶', version: 2, updatedAt: '2026-02-01T00:00:00Z' }, { fromVersion: 1, toVersion: 2, kind: 'edited', after: { content: '۹ تا ۶' } });
  assert.deepEqual(repo.listVersions(s, o.id).map((v) => [v.version, v.content]), [[2, '۹ تا ۶'], [1, 'ساعت کار: ۹ تا ۵']]);
  const lines = repo.listChanges(s, { objectId: o.id }).length;
  changeObject(repo, s, o.id, { draft: null }, { quiet: 'a test' });
  assert.equal(repo.listChanges(s, { objectId: o.id }).length, lines);
  // @ts-expect-error a write without a word about its history is not typed
  assert.throws(() => changeObject(repo, s, o.id, { title: 'x' }));
  assert.equal(repo.getObject(s, o.id)!.title, 'ساعت کار: ۹ تا ۵', 'and stores nothing');
});
