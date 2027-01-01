import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { isActiveContext, isSettled, isStale, readStatus, stateOf, storedStatus } from './contextStatus.ts';

test('isActiveContext distinguishes live contexts from archived and superseded ones', () => {
  assert.equal(isActiveContext({ status: 'Confirmed' }), true);
  assert.equal(isActiveContext({ status: 'Proposed' }), true);
  assert.equal(isActiveContext(readStatus('Needs Review')), true);
  assert.equal(isActiveContext({ status: 'Archived' }), false);
  assert.equal(isActiveContext({ status: 'Superseded' }), false);
});

test('«قدیمی» is one question and never takes an item out of the truth (§۱۳۸)', () => {
  const marked = { id: 'm', ...readStatus('Needs Review') }, plain = { id: 'p', ...readStatus('Confirmed') }, idea = { id: 'i', ...readStatus('Proposed') };
  assert.equal(marked.status, 'Confirmed');
  // without the one rule's answer only the hand-made mark is known; with it, that answer decides
  assert.deepEqual([marked, plain, idea].map((o) => isStale(o)), [true, false, false]);
  assert.deepEqual([marked, plain, idea].map((o) => isStale(o, new Set(['p', 'i']))), [false, true, false]);
  assert.deepEqual([marked, plain, idea].map((o) => stateOf(o)), ['Needs Review', 'Confirmed', 'Proposed']);
  assert.deepEqual([marked, plain, idea].map((o) => isSettled(o)), [false, true, false]);
});

test('every stored word comes back as it was written', () => {
  for (const w of ['Confirmed', 'Proposed', 'Needs Review', 'Superseded', 'Archived'] as const) assert.equal(storedStatus(readStatus(w)), w);
  assert.equal(storedStatus({ status: 'Archived', reviewMark: true }), 'Archived', 'the mark belongs to a truth only');
});

test('«is it history?» is answered in one place: no other file compares an item with both words', () => {
  const root = path.resolve(import.meta.dirname, '../..');
  // the two words joined by one test, or together in a list: `x.status === 'Archived' || x.status === 'Superseded'`, `['Superseded', 'Archived']`
  const [first, other] = [String.raw`'(Archived|Superseded)'`, String.raw`(?:Archived|Superseded)'`];
  const both = new RegExp(String.raw`([!=]==) ${first}\s*(?:&&|\|\|)\s*[\w.!?]+ \1 '(?!\2)${other}|\[\s*${first},\s*'(?!\3)${other}\s*\]`);
  const OWN: Record<string, string> = {
    'src/core/contextStatus.ts': 'the owner',
    'server/db/assumptionMove.ts': 'part of a migration: it keeps the rule of its own time',
    'server/db/deadEffect.ts': 'the same',
  };
  const files = ['src', 'server'].flatMap((d) => (fs.readdirSync(path.join(root, d), { recursive: true }) as string[]).map((f) => `${d}/${f.replaceAll('\\', '/')}`)).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
  assert.deepEqual(files.filter((f) => both.test(fs.readFileSync(path.join(root, f), 'utf8'))).sort(), Object.keys(OWN).sort());
  for (const q of ["a.status !== 'Archived' && a.status !== 'Superseded'", "o!.status === 'Superseded' || o!.status === 'Archived'", "['Superseded', 'Archived']"]) assert.ok(both.test(q), q);
});
