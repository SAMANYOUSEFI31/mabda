import test from 'node:test';
import assert from 'node:assert/strict';
import { brokenRedLines, governingRedLines } from './governingRedLines';
import type { ContextObject, ContextRelationship, TreeNode } from '../types';

const node = (id: string, parentId?: string) => ({ id, workspaceId: 'w', label: id, ...(parentId ? { parentId } : {}) }) as unknown as TreeNode;
const nodes = [node('root'), node('a', 'root'), node('a1', 'a'), node('b', 'root')];
const obj = (id: string, p: Partial<ContextObject> = {}) => ({ id, workspaceId: 'w', type: 'Constraint', status: 'Confirmed', provenance: 'User Input', title: id, content: id, nodeId: 'a', version: 1, createdAt: '2026-01-01', updatedAt: '2026-01-01', reach: 'position', ...p }) as ContextObject;
const NOW = '2026-12-25';
const ids = (places: string[], objects: ContextObject[], rel: ContextRelationship[] = [], except?: string) => governingRedLines(places, objects, nodes, rel, NOW, except).map((i) => i.object.id);

test('red lines where she writes: her section, the sections above and «همه‌جا», nearest first; never a sibling', () => {
  const all = [obj('everywhere', { nodeId: 'b', reach: 'global' }), obj('above'), obj('own', { nodeId: 'a1' }), obj('sibling', { nodeId: 'b' })];
  assert.deepEqual(ids(['a1'], all), ['own', 'above', 'everywhere']);
  assert.deepEqual(ids(['a1', 'b'], all), ['own', 'above', 'everywhere', 'sibling'], '«بخش‌های دیگر» count too, each line once');
});

test('only what is in force: no proposal, archive, expired line or untouched example; one waiting for a second look still holds', () => {
  const all = [obj('proposed', { status: 'Proposed' }), obj('gone', { status: 'Archived' }), obj('expired', { validUntil: '2026-01-02' }), obj('example', { sample: true }), obj('look', { status: 'Confirmed', reviewMark: true }), obj('fact', { type: 'Fact' }), obj('me')];
  assert.deepEqual(ids(['a'], all, [], 'me'), ['look']);
});

test('a line set aside for this section is not shown as governing it', () => {
  const all = [obj('line'), obj('exception', { type: 'Decision', nodeId: 'a1' })];
  const rel = [{ id: 'r', workspaceId: 'w', type: 'overrides', sourceId: 'exception', targetId: 'line' }] as unknown as ContextRelationship[];
  assert.deepEqual(ids(['a1'], all, rel), []);
  assert.deepEqual(ids(['a'], all, rel), ['line']);
});

test('the rule points at a line only when it can prove it; an unread one is still in the list', () => {
  const all = [obj('discount', { title: 'تخفیف', content: 'هرگز تخفیف نمی‌دهیم.' }), obj('permit', { title: 'مجوز', content: 'هرگز بدون مجوز دیوار را جابه‌جا نمی‌کنیم.' })];
  const lines = governingRedLines(['a'], all, nodes, [], NOW);
  const said = (content: string) => brokenRedLines({ type: 'Decision', title: 'تصمیم', content, nodeId: 'a' }, lines).map((x) => x.constraint.id);
  assert.deepEqual(said('تخفیف می‌دهیم.'), ['discount']);
  assert.deepEqual(said('دیوار را همین هفته برمی‌داریم.'), [], 'the rule is silent');
  assert.equal(lines.length, 2, 'and she sees both lines all the same');
});
