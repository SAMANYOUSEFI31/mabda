import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noteLineShape, strongRuns, lineDir } from './noteLine';

test('a heading is its words and its level, without the marks (§۱۳۲)', () => {
  assert.deepEqual(noteLineShape('## جلسهٔ شنبه'), { kind: 'heading', level: 2, text: 'جلسهٔ شنبه' });
  assert.deepEqual(noteLineShape('### Budget ###'), { kind: 'heading', level: 3, text: 'Budget' });
  assert.deepEqual(noteLineShape('#هشتگ'), { kind: 'text', text: '#هشتگ' });
  assert.deepEqual(noteLineShape('## '), { kind: 'text', text: '## ' });
});

test('a list item has its mark apart, with Persian numbers and its depth', () => {
  assert.deepEqual(noteLineShape('- قهوه بخر'), { kind: 'item', marker: '•', depth: 0, dir: 'rtl', text: 'قهوه بخر' });
  assert.deepEqual(noteLineShape('  * زیر آن'), { kind: 'item', marker: '•', depth: 1, dir: 'rtl', text: 'زیر آن' });
  assert.deepEqual(noteLineShape('2) دوم'), { kind: 'item', marker: '۲.', depth: 0, dir: 'rtl', text: 'دوم' });
  assert.deepEqual(noteLineShape('۱۲. دوازدهم'), { kind: 'item', marker: '۱۲.', depth: 0, dir: 'rtl', text: 'دوازدهم' });
});

test('what only looks like a mark stays as she wrote it', () => {
  for (const line of ['-۵ درجه', '- ', '1.5 میلیون', '— خط تیره', 'متن - ساده']) assert.deepEqual(noteLineShape(line), { kind: 'text', text: line });
});

test('pairs of ** are strong words; an unpaired one stays', () => {
  assert.deepEqual(strongRuns('یک **مهم** و ** تنها'), [{ text: 'یک ', strong: false }, { text: 'مهم', strong: true }, { text: ' و ** تنها', strong: false }]);
  assert.deepEqual(strongRuns('2 ** 3 ** 4'), [{ text: '2 ** 3 ** 4', strong: false }]);
});

test('a number is in the script of its own line: Latin in an English line, Persian in a Persian one', () => {
  assert.deepEqual(noteLineShape('2) Send the label file'), { kind: 'item', marker: '2.', depth: 0, dir: 'ltr', text: 'Send the label file' });
  assert.deepEqual(noteLineShape('۳. Call the printer'), { kind: 'item', marker: '3.', depth: 0, dir: 'ltr', text: 'Call the printer' });
  assert.deepEqual(noteLineShape('4. برچسب SEO'), { kind: 'item', marker: '۴.', depth: 0, dir: 'rtl', text: 'برچسب SEO' });
  assert.equal(lineDir('«123» ۴۵'), 'rtl');
});
