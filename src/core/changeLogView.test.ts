import test from 'node:test';
import assert from 'node:assert/strict';
import type { ContextChange } from '../types';
import { LogView, withRows } from './changeLogView';

const row = (id: string, at: string, workspaceId = 'w') => ({ id, workspaceId, objectId: 'o', fromVersion: 1, toVersion: 1, kind: 'edited', actor: 'user', at }) as ContextChange;
const ids = (l: ContextChange[]) => l.map((c) => c.id).join('');
const a = row('a', '1'), b = row('b', '2'), c = row('c', '3');

test('the same rows twice, or in the other order, are the same log', () => {
  assert.equal(ids(withRows(withRows([a], [c]), [b])), 'abc');
  const log = [a, b];
  assert.equal(withRows(log, [b]), log, 'nothing new: the same array');
});

test('a reading asked for before an act does not take the act’s row off the page', () => {
  const v = new LogView();
  v.read(v.asking('w'), [a]);
  const early = v.asking('w');
  v.add('w', [b]);
  assert.equal(ids(v.read(early, [a])), 'ab');
  assert.equal(ids(v.read(v.asking('w'), [a, b])), 'ab');
});

test('two readings that come in the wrong order: the older one is dropped, even when the newer one has fewer rows (an erase)', () => {
  const v = new LogView();
  const first = v.asking('w'), second = v.asking('w');
  assert.equal(ids(v.read(second, [b])), 'b');
  assert.equal(ids(v.read(first, [a, b])), 'b');
});

test('a change made on another device before her edit here takes its own place at the next reading', () => {
  const v = new LogView();
  v.read(v.asking('w'), [a]);
  v.add('w', [c]); // b happened elsewhere, before c
  assert.equal(ids(v.now), 'ac');
  assert.equal(ids(v.read(v.asking('w'), [a, b, c])), 'abc');
});

test('a row erased for good does not come back from what was kept beside the reading', () => {
  const v = new LogView();
  v.read(v.asking('w'), [a]);
  v.add('w', [b]);
  assert.equal(ids(v.read(v.asking('w'), [a])), 'a');
});

test('each space has its own log; an act of the space she is going to is kept for its reading', () => {
  const v = new LogView();
  v.read(v.asking('w'), [a]);
  const x = row('x', '1', 'x'), y = row('y', '2', 'x');
  const asked = v.asking('x');
  v.add('x', [y]);
  assert.equal(ids(v.now), 'a');
  assert.equal(ids(v.read(asked, [x])), 'xy');
  assert.equal(ids(v.read(v.asking('w'), [a, b])), 'ab');
});

test('any order of acts and readings ends in the newest log', () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let round = 0; round < 500; round++) {
    const v = new LogView();
    v.read(v.asking('w'), []);
    const server: ContextChange[] = [];
    const flying: Array<() => void> = [];
    for (let i = 0; i < 12; i++) {
      if (rnd(3)) { const r = row(`r${i}`, String(i).padStart(2, '0')); server.push(r); flying.push(() => v.add('w', [r])); }
      else { const asked = v.asking('w'), seen = [...server]; flying.push(() => v.read(asked, seen)); }
      while (flying.length && rnd(2)) flying.splice(rnd(flying.length), 1)[0]();
    }
    while (flying.length) flying.splice(rnd(flying.length), 1)[0]();
    assert.equal(ids(v.now), ids(server));
  }
});
