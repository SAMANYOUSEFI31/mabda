import test from 'node:test';
import assert from 'node:assert/strict';
import { nameLength, namedText } from './namedIn';

const has = (text: string, name: string) => namedText(text).has(name);

test('a name is its whole words, next to each other, in order', () => {
  assert.ok(has('نظافت راه پله را بدهیم به یک نفر', 'نظافت راه‌پله'), 'a half-space and a space are the same');
  assert.ok(has('هزینه‌ی ارسال بالا رفته', 'هزینهٔ ارسال'));
  assert.ok(has('Rate Limit را دو برابر کنیم', 'rate limit'));
  assert.ok(!has('هزینهٔ بسته و ارسال', 'هزینهٔ ارسال'));
  assert.ok(!has('ارسال هزینه دارد', 'هزینهٔ ارسال'));
  assert.ok(!has('رفتیم شهر، کتاب خریدیم', 'شهر کتاب'), 'punctuation ends a name');
  assert.ok(!has('هر چه', ''));
});

test('never inside a compound; an ending after a half-space is the same word', () => {
  assert.ok(!has('قیمت‌گذاری سخت است', 'قیمت'));
  assert.ok(!has('پیش‌فروش تمام شد', 'فروش'));
  assert.ok(!has('مالیات خانه', 'مالی'));
  assert.ok(has('مشتری‌ها می‌پرسند', 'مشتری'));
  assert.ok(has('با مشتری حرف بزن', 'مشتری‌ها'));
  assert.ok(has('جلسه‌هایمان طولانی است', 'جلسه‌ها'));
});

test('length counts words, for the longer of two names', () => {
  assert.equal(nameLength('سلامت'), 1);
  assert.equal(nameLength('راه‌پله'), 2);
  assert.equal(nameLength('مهمان‌ها'), 1);
});
