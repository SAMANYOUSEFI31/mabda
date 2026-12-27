import test from 'node:test';
import assert from 'node:assert/strict';
import { bringable, thoughtPath } from './thoughtPath';
import type { ThoughtHistoryEntry } from '../types';

const e = (kind: ThoughtHistoryEntry['kind'], at: string, details: ThoughtHistoryEntry['details'] = {}): ThoughtHistoryEntry => ({ kind, at, actor: 'user', details });
const edit = (at: string, beforeText: string, afterText: string) => e('revision', at, { beforeText, afterText });

test('a thought with one step has one row', () => {
  assert.deepEqual(thoughtPath([e('created', '1')]).map((x) => x.type), ['event']);
});

test('edits in a row are one row that says what they did together; an event between them starts another; newest first', () => {
  const p = thoughtPath([e('created', '1'), edit('2', 'الف', 'ب'), edit('3', 'ب', 'پ'), e('moved', '4'), edit('5', 'پ', 'ت'), e('resolved', '6')]);
  assert.deepEqual(p.map((x) => (x.type === 'edits' ? `edits ${x.from}→${x.to} (${x.entries.map((n) => n.at)})` : x.entry.kind)), ['resolved', 'revision', 'moved', 'edits الف→پ (3,2)', 'created']);
});

test('only a text comes back, and not the one it says today', () => {
  assert.equal(bringable(edit('2', 'الف', 'ب'), 'ب'), 'الف');
  assert.equal(bringable(edit('3', 'ب', 'الف'), 'ب '), undefined);
  assert.equal(bringable(e('moved', '4'), 'ب'), undefined);
});
