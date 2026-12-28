import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** a read that failed is not «there is none» (§۱۳۴): it is said, with a way to ask again, or what was known stays */
test('no failed read is turned into an empty list or a zero', () => {
  const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [join(d, e.name)] : []));
  const EMPTY = /\.catch\(\s*\(?\w*\)?\s*=>\s*(\w+\(\s*(\[\]|0|\{\}|'')\s*\)|\[\]|0|'')\s*\)/;
  assert.match('load().catch(() => setRows([]))', EMPTY); assert.match('load().catch(() => [])', EMPTY);
  assert.deepEqual(files('src').flatMap((f) => readFileSync(f, 'utf8').split('\n').flatMap((l, i) => (EMPTY.test(l) ? [`${f}:${i + 1}`] : []))), []);
});
