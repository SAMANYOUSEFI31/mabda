import test from 'node:test';
import assert from 'node:assert/strict';
import { groupLines } from './batchLines.ts';

test('a pasted Markdown table is one item: its rows (and the |---| line) never become items', () => {
  const g = groupLines('خرید هفته\n| کالا | قیمت |\n|---|---|\n| شیر | ۵۰ |\n| نان | ۱۰ |\n\nتماس با سارا');
  assert.equal(g.length, 3);
  assert.equal(g[1].first, '| کالا | قیمت |');
  assert.deepEqual(g[1].rest.map((r) => r.text), ['|---|---|', '| شیر | ۵۰ |', '| نان | ۱۰ |']);
  assert.equal(g[2].first, 'تماس با سارا');
  // a line with one pipe is not a table
  assert.equal(groupLines('الف | ب\nج | د').length, 2);
});
