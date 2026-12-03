import test from 'node:test';
import assert from 'node:assert/strict';
import { lineOrigins } from './noteEdits';

const pairs = (a: string, b: string) => [...lineOrigins(a, b)].sort((x, y) => x[0] - y[0]);

test('a line replaced between unchanged neighbours is an in-place edit; a move, an insert and a 2→1 hunk are not', () => {
  assert.deepEqual(pairs('الف\nب\nج', 'الف\nب۲\nج'), [[0, 0], [1, 1], [2, 2]]);
  assert.deepEqual(pairs('الف\nب', 'پیش\nالف\nب'), [[1, 0], [2, 1]], 'an inserted line is new; the others kept');
  assert.deepEqual(pairs('ایده\nسؤال', 'سؤال\nخط\nایدهٔ دیگر'), [[0, 1]], 'moved and edited: not one line edited in place');
  assert.deepEqual(pairs('الف\nب\nج\nد', 'الف\nیک\nد'), [[0, 0], [2, 3]], 'two lines became one: which one was edited is not known');
  assert.deepEqual(pairs('الف\nب\nج\nد', 'الف\nب۲\nج۲\nد'), [[0, 0], [1, 1], [2, 2], [3, 3]], 'two by two, in order');
  assert.deepEqual(pairs('یک', 'دو'), [[0, 0]]);
});
