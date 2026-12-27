import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitPath, formText, fullPathText, pathForms } from './pathForms';

const texts = (p: string[]) => pathForms(p).map(formText);
/** a line that holds `n` characters */
const fit = (p: string[], n: number) => formText(fitPath(pathForms(p), (f) => formText(f).length <= n));

test('the middle gives way first, then the start; the last name is in every form', () => {
  assert.deepEqual(texts(['a', 'b', 'c', 'd']), ['a › b › c › d', 'a › … › c › d', 'a › … › d', '… › c › d', '… › d', 'd']);
  assert.deepEqual(texts(['a', 'b', 'c']), ['a › b › c', 'a › … › c', '… › b › c', '… › c', 'c']);
  assert.deepEqual(texts(['a', 'b']), ['a › b', '… › b', 'b']);
  assert.deepEqual(texts(['a']), ['a']);
  for (const f of pathForms(['a', 'b', 'c', 'd', 'e', 'f'])) assert.equal(f[f.length - 1], 'f');
});

test('the most complete form that fits is the one shown', () => {
  const p = ['محصول', 'اشتراک ماهانه', 'ارسال', 'بسته‌بندی'];
  assert.equal(fit(p, 100), 'محصول › اشتراک ماهانه › ارسال › بسته‌بندی');
  assert.equal(fit(p, 30), 'محصول › … › ارسال › بسته‌بندی');
  assert.equal(fit(p, 22), 'محصول › … › بسته‌بندی');
  assert.equal(fit(p, 14), '… › بسته‌بندی');
  assert.equal(fit(p, 10), 'بسته‌بندی');
});

test('one name longer than the line is what is left, whole (whoever draws it ends it in «…»)', () => {
  assert.equal(fit(['بخش', 'x'.repeat(80)], 20), 'x'.repeat(80));
  assert.equal(fit(['x'.repeat(80)], 20), 'x'.repeat(80));
});

test('a long first name gives way to the nearest parent', () => {
  assert.equal(fit(['x'.repeat(40), 'b', 'c'], 15), '… › b › c');
});

test('each name of a mixed path is isolated in the plain string', () => {
  assert.equal(fullPathText(['بازاریابی', 'SEO']), '\u2068بازاریابی\u2069 › \u2068SEO\u2069');
});
