import test from 'node:test';
import assert from 'node:assert/strict';
import { isKnownKind, kindIndefinite, kindWord } from './kinds';

test('one name per kind; a kind this build does not know reads «مورد», never undefined (§۸۵, architecture §۱۲)', () => {
  assert.equal(kindWord('Constraint'), 'خط قرمز');
  assert.equal(kindWord('Principle'), 'مورد');
  assert.equal(kindWord(undefined), 'مورد');
  assert.equal(kindIndefinite('Fact'), 'واقعیتی');
  assert.equal(kindIndefinite('Observation'), 'موردی');
  assert.equal(isKnownKind('toString'), false, 'no prototype key is a kind');
});
