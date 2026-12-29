import test from 'node:test';
import assert from 'node:assert/strict';
import { addressOf, misfitOf, type Answered, type Sent } from './contract';

test('the address of a request is its name with what it names filled in, so an id cannot become another address', () => {
  assert.deepEqual(addressOf('PATCH /workspaces/:wid/notes/:id', { wid: 'ws 1', id: 'a/b?c' }), { method: 'PATCH', path: '/workspaces/ws%201/notes/a%2Fb%3Fc' });
});

test('a `null` that says nothing is read as not said, and one that means «none» stays (§۱۵۶)', () => {
  const sent: Record<string, unknown> = { title: 'نام', nodeId: null, asDraft: null, validUntil: null };
  assert.equal(misfitOf('PATCH /workspaces/:wid/objects/:id', sent), undefined);
  assert.deepEqual(sent, { title: 'نام', validUntil: null });
});

test('what does not fit names its place; a field no row names is let through, so a page of another build is not turned away', () => {
  const name = 'POST /workspaces/:wid/objects/arrange';
  assert.equal(misfitOf(name, { items: [{ id: 'a', facets: null }] }), undefined);
  assert.equal(misfitOf(name, { items: [{ id: 'a' }, { id: 7 }] }), 'items[1].id');
  assert.equal(misfitOf(name, { items: 'a' }), 'items');
  assert.equal(misfitOf(name, { items: [], somethingNewer: 1 }), undefined);
  assert.equal(misfitOf(name, JSON.parse('{"__proto__":{"items":[]}}')), 'items', 'only what was really sent counts');
});

/** never run: each marked line must NOT compile (`bun run typecheck` fails when one of them does) */
export const mistakes = (answer: Answered<'POST /workspaces/:wid/notes'>): unknown[] => {
  // @ts-expect-error a field that was renamed on one side only
  const renamed: Sent<'POST /workspaces/:wid/notes'> = { nodeId: 'n', text: 'x' };
  // @ts-expect-error a needed field left out
  const missing: Sent<'PATCH /workspaces/:wid/notes/:id'> = {};
  // @ts-expect-error an answer that does not hold this
  const read = answer.thought;
  // @ts-expect-error an address that does not name everything
  const address = addressOf('PATCH /workspaces/:wid/notes/:id', { wid: 'w' });
  // @ts-expect-error a request no route answers
  const nowhere = addressOf('POST /workspaces/:wid/nots', { wid: 'w' });
  return [renamed, missing, read, address, nowhere];
};
