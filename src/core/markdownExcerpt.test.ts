import test from 'node:test';
import assert from 'node:assert/strict';
import { markdownExcerpt, markdownPlain } from './markdownPlain.ts';
import { noteCardLabel, extract } from './sceneParts.ts';
import { previewLine } from './knowledgeGuess.ts';
import { outputExcerpt } from './outputText.ts';

const TABLE = '| بخش | برنامه | هزینه |\n| --- | :---: | --- |\n| حمل | قطار | ۴ میلیون |\n| جا | هتل | ۹ میلیون |';

test('a table in an excerpt says that it is a table: its rows and its columns, never its cells in a row as if they were a sentence', () => {
  assert.equal(markdownExcerpt(TABLE), 'جدول ۲ ردیفی: بخش، برنامه، هزینه');
  assert.equal(markdownExcerpt(`هزینهٔ **سفر**:\n\n${TABLE}\n\nبلیت تا جمعه.`), 'هزینهٔ سفر:\n\nجدول ۲ ردیفی: بخش، برنامه، هزینه\n\nبلیت تا جمعه.');
});

test('a table with no row yet, one with nameless columns, and one written without the outer bars', () => {
  assert.equal(markdownExcerpt('| بخش | هزینه |\n| --- | --- |'), 'جدول: بخش، هزینه');
  assert.equal(markdownExcerpt('|  |  |\n| --- | --- |\n| الف | ب |'), 'جدول ۱ ردیفی');
  assert.equal(markdownExcerpt('بخش | هزینه\n--- | ---\nحمل | ۴\nجا | ۹'), 'جدول ۲ ردیفی: بخش، هزینه');
});

test('what only looks like a table stays as it is written', () => {
  assert.equal(markdownExcerpt('```\n| a | b |\n| --- | --- |\n```'), markdownPlain('```\n| a | b |\n| --- | --- |\n```'));
  assert.equal(markdownExcerpt('الف | ب\nمتن دیگر'), 'الف | ب\nمتن دیگر');
  assert.equal(markdownExcerpt('متن ساده\n\n---\n\nادامه'), markdownPlain('متن ساده\n\n---\n\nادامه'));
});

test('the search and the parts of an output still read every cell', () => {
  assert.match(markdownPlain(TABLE), /قطار، ۴ میلیون/);
});

test('every place that shows the opening of a text uses it: a canvas card, its title, a thought on Home, and an output\'s row', () => {
  assert.equal(noteCardLabel(TABLE), 'جدول ۲ ردیفی: بخش، برنامه، هزینه');
  assert.equal(extract(`یادداشت\n\n${TABLE}`), 'یادداشت جدول ۲ ردیفی: بخش، برنامه، هزینه');
  assert.equal(outputExcerpt('سفر', `# سفر\n\n${TABLE}`), 'جدول ۲ ردیفی: بخش، برنامه، هزینه');
  assert.equal(previewLine(`هزینهٔ سفر\n${TABLE}`), 'هزینهٔ سفر؛ جدول ۲ ردیفی: بخش، برنامه، هزینه');
});
