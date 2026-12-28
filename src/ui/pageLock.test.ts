import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lockScroll, holdInert } from './pageLock';

const doc = () => ({ body: { style: { overflow: '' }, children: [] as Element[] } });

test('nested lock released parent-first leaves the page scrollable', () => {
  const d = doc();
  const parent = lockScroll(d);
  const child = lockScroll(d);
  parent(); assert.equal(d.body.style.overflow, 'hidden');
  child(); assert.equal(d.body.style.overflow, '');
});

test('nested lock released child-first and double release are safe', () => {
  const d = doc();
  const a = lockScroll(d); const b = lockScroll(d);
  b(); b(); assert.equal(d.body.style.overflow, 'hidden');
  a(); assert.equal(d.body.style.overflow, '');
});

test('inert stays until the last holder releases, in any order', () => {
  const attrs = new Set<string>();
  const el = { setAttribute: (k: string) => attrs.add(k), removeAttribute: (k: string) => attrs.delete(k), hasAttribute: (k: string) => attrs.has(k) } as unknown as Element;
  const a = holdInert([el]); const b = holdInert([el]);
  a(); assert.ok(attrs.has('inert'));
  b(); assert.ok(!attrs.has('inert'));
});

test('what was inert before a dialog opened stays inert after it closes (the copy that plays the last dialog\'s exit)', () => {
  const attrs = new Set(['inert']);
  const el = { setAttribute: (k: string) => attrs.add(k), removeAttribute: (k: string) => attrs.delete(k), hasAttribute: (k: string) => attrs.has(k) } as unknown as Element;
  const a = holdInert([el]); const b = holdInert([el]);
  a(); b(); assert.ok(attrs.has('inert'));
});
