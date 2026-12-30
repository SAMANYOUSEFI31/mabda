import test from 'node:test';
import assert from 'node:assert/strict';
import { ADD_KINDS, defaultAddKind, resumes, setPendingDocText, pendingDocText, clearPendingDocText } from './addRequest';

test('§۱۷۸ «افزودن»: the kinds in the order of their places, and the global entry opens on the kind of the list in front of her', () => {
  assert.deepEqual(ADD_KINDS.map((k) => k.label), ['یادداشت', 'فکر', 'مبنا', 'خروجی']);
  assert.deepEqual(['notes', 'thinking', 'context', 'assets'].map(defaultAddKind), ['note', 'thought', 'truth', 'output'], 'a destination');
  assert.deepEqual(['notes', 'thoughts', 'basis', 'outputs'].map(defaultAddKind), ['note', 'thought', 'truth', 'output'], 'a list of a section');
  for (const page of ['home', 'summary', 'workstreams', undefined]) assert.equal(defaultAddKind(page), 'thought');
});

test('§۱۸۵ which kept words «افزودن» goes on with: a list its own kind, a place that names itself its own place, Home whatever was last', () => {
  assert.deepEqual(resumes({}, 'home'), {});
  assert.deepEqual(resumes({}, 'summary'), {});
  assert.deepEqual(resumes({}, 'notes'), { kinds: ['note'] });
  assert.deepEqual(resumes({}, 'thinking'), { kinds: ['thought'] });
  assert.deepEqual(resumes({}, 'outputs'), { kinds: ['output'] });
  assert.deepEqual(resumes({ kind: 'truth', nodeId: 'n1' }, 'home'), { kinds: ['truth'], nodeId: 'n1' });
  // words that come with the ask, a new one asked for, and a whole file never open an old one
  for (const r of [{ text: 'الف' }, { fresh: true }, { kind: 'file' as const }]) assert.equal(resumes(r, 'home'), null);
});

test('pendingDocText hands a long document from «افزودن» to «سند به یادداشت‌ها» and clears cleanly', () => {
  setPendingDocText('متن سند بلند');
  assert.equal(pendingDocText(), 'متن سند بلند');
  clearPendingDocText();
  assert.equal(pendingDocText(), '');
});
