import test from 'node:test';
import assert from 'node:assert/strict';
import { cutQuoted, scrubMessage, scrubPath, scrubStack } from './scrub.ts';

test('a fault keeps the program\'s words and drops the person\'s', () => {
  const said: Array<[message: string, kept: string]> = [
    ['Cannot read properties of undefined (reading \'title\')', 'Cannot read properties of undefined (reading … )'],
    ['Unexpected token \'h\', "hello wor"... is not valid JSON', 'Unexpected token … , … ... is not valid JSON'],
    ['خطای ذخیره: قیمت ۲۰', '… : …'],
    ['fetch failed', 'fetch failed'],
    ['couldn\'t load', 'couldn\'t load'],
    // a quote inside the quote, an apostrophe before it, a quote the library cut short: her words used to pass
    ['bad value "she said "my secret" today" here', 'bad value … here'],
    ['couldn\'t parse \'my secret\'', 'couldn…'],
    ['bad value "my secret tex', 'bad value …'],
    ['bad value \'my secret tex', 'bad value …'],
  ];
  for (const [message, kept] of said) assert.equal(scrubMessage(message), kept, message);
  assert.equal(scrubMessage({ secret: 1 }), '');
  assert.equal(scrubMessage('a'.repeat(500)).length, 240);
});

test('a stack keeps where in the code, and nothing of the message that heads it', () => {
  const message = 'bad input: write to me@home.ir\nat home I said\nmy secret';
  const stack = `Error: ${message}\n    at save (https://x.ir/assets/app-1.js?q=secret:10:20)\nload@https://x.ir/assets/app-1.js:3:4\n    at div`;
  assert.equal(scrubStack(stack, message), 'at save (https://x.ir/assets/app-1.js:10:20)\nload@https://x.ir/assets/app-1.js:3:4\nat div');
  assert.equal(scrubStack('Error: x', 'x'), undefined);
  assert.equal(scrubStack(undefined), undefined);
});

test('a page path has no query and no hash', () => {
  assert.equal(scrubPath('/w/1?q=secret#join=code'), '/w/1');
  assert.equal(scrubPath('https://x.ir/'), undefined);
});

test('the app\'s own label without the item it names', () => {
  assert.equal(cutQuoted('حذف «پروژهٔ «مخفی» من» از فهرست'), 'حذف … از فهرست');
  assert.equal(cutQuoted('ذخیره'), 'ذخیره');
});
