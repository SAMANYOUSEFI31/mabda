import { test } from 'node:test';
import assert from 'node:assert/strict';
import { joinNames, saidText } from './said';

test('names are joined one way: «الف»، «ب» و «ج»; a sentence keeps every name in plain text', () => {
  assert.equal(joinNames(['الف']), '«الف»');
  assert.equal(joinNames(['الف', 'ب']), '«الف» و «ب»');
  assert.equal(joinNames(['الف', 'ب', 'ج']), '«الف»، «ب» و «ج»');
  assert.equal(saidText(['به ', { names: ['الف', 'ب', 'ج', 'د', 'ه'] }, ' نمی‌رسد.']), 'به «الف»، «ب»، «ج»، «د» و «ه» نمی‌رسد.');
});
