import test from 'node:test';
import assert from 'node:assert/strict';
import type { ContextObject, GeneratedDeliverable, Note, Thought } from '../types';
import { basisOf, emptySession, readSession, requestOf, sourceRows } from './workSession.ts';

const item = (id: string, version = 1, more: Partial<ContextObject> = {}) => ({ id, version, title: `عنوان ${id}`, content: '', nodeId: 'n1', status: 'Confirmed', type: 'Fact', ...more } as ContextObject);
const lists = { objects: [item('a', 3), item('b', 2, { status: 'Superseded', supersededById: 'c' }), item('c'), item('d', 1, { status: 'Archived' }), item('e', 1, { status: 'Proposed' })],
  notes: [{ id: 'n', nodeId: 'n2', content: 'متن یادداشت' } as Note], thoughts: [{ id: 't', nodeId: 'n1', text: 'یک فکر', status: 'open' } as Thought, { id: 'x', nodeId: 'n1', text: 'بسته', status: 'resolved' } as Thought],
  outputs: [{ id: 'o', title: 'یک خروجی' } as GeneratedDeliverable] };

test('a session is read once per source, and anything that is not one is refused', () => {
  assert.deepEqual(readSession({ sources: [{ kind: 'object', id: 'a', version: 2, extra: 1 }, { kind: 'object', id: 'a', version: 3 }, { kind: 'note', id: 'n', version: 9 }], draft: ' ' }),
    { sources: [{ kind: 'object', id: 'a', version: 2 }, { kind: 'note', id: 'n' }] });
  assert.equal(readSession({ sources: [{ kind: 'object', id: 'a' }] }), null, 'an item without its version');
  assert.equal(readSession({ sources: [{ kind: 'file', id: 'a' }] }), null);
  assert.equal(readSession('متن'), null);
  assert.ok(emptySession(null) && emptySession({ sources: [], draft: '  ' }) && !emptySession({ sources: [], draft: 'x' }));
});

test('each source says how it stands today, and the version she had does not move', () => {
  const rows = sourceRows([{ kind: 'object', id: 'a', version: 2 }, { kind: 'object', id: 'a2', version: 1 }, { kind: 'object', id: 'b', version: 2 }, { kind: 'object', id: 'd', version: 1 }, { kind: 'object', id: 'c', version: 1 }, { kind: 'note', id: 'n' }, { kind: 'asset', id: 'gone' }], lists, (t) => t);
  assert.deepEqual(rows.map((r) => [r.state, r.nowVersion]), [['changed', 3], ['gone', undefined], ['replaced', undefined], ['away', undefined], ['same', undefined], ['same', undefined], ['gone', undefined]]);
  assert.equal(rows[0].source.version, 2);
});

test('an output made here says the version she had; a request takes today\'s text and leaves notes and outputs out', () => {
  const sources = [{ kind: 'object', id: 'a', version: 2 }, { kind: 'object', id: 'b', version: 2 }, { kind: 'object', id: 'e', version: 1 }, { kind: 'note', id: 'n' }, { kind: 'thought', id: 't' }, { kind: 'thought', id: 'x' }, { kind: 'asset', id: 'o' }] as const;
  assert.deepEqual(basisOf([...sources], lists.objects, () => 'n1').map((r) => [r.id, r.version]), [['a', 2], ['b', 2], ['e', 1]]);
  assert.deepEqual(requestOf([...sources], lists), { objectIds: ['a', 'c'], thoughtIds: ['t'] }, 'the replaced one goes as what took its place; an unconfirmed one and a closed thought stay');
});
