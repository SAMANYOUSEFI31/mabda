/** What always goes with a write of an item's row, whoever writes it. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { openDatabase } from './database.ts';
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
  undoKeep(repo, s, kept.undoId!);
  assert.equal(repo.getObject(s, waiting.id)!.status, 'Proposed');
  assert.deepEqual(said(), [1, 0], 'a proposal sets nothing aside');
});
