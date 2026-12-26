import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { LABELS_PER_ITEM, addLabel, labelsOf } from './labels';

test('a word already used keeps its spelling, so one theme is never split in two', () => {
  assert.deepEqual(addLabel([], 'پائیز ', ['پاییز']), ['پاییز']);
  assert.deepEqual(addLabel(['پاییز'], 'پاييز'), ['پاییز'], 'and is not added twice');
  assert.deepEqual(addLabel([], '  عید   نوروز '), ['عید نوروز']);
  assert.deepEqual(addLabel(['الف'], '   '), ['الف']);
  const full = Array.from({ length: LABELS_PER_ITEM }, (_, i) => `ب${i}`);
  assert.deepEqual(addLabel(full, 'یکی دیگر'), full);
});

test('the space has one list of labels, whatever carries them', () => {
  assert.deepEqual(labelsOf([{ facets: ['سفر'] }], [{ facets: ['هدیه', 'سفر'] }, {}]), ['سفر', 'هدیه']);
});

test('one thing, one name (decisions §۱۰۴): the screens say «برچسب», and use the word for nothing else', () => {
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : /\.tsx$/.test(e.name) && !/\.test\./.test(e.name) ? [path.join(dir, e.name)] : []));
  for (const file of [...walk('src/components'), ...walk('src/app')]) {
    const text = readFileSync(file, 'utf8');
    assert.ok(!/بُعد/.test(text), `${file}: the old name of a label`);
    assert.ok(!/برچسب «(?:تأییدنشده|فرض)»/.test(text), `${file}: a mark («نشان») is not a label`);
  }
});
