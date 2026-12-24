import test from 'node:test';
import assert from 'node:assert/strict';
import { OLDER_KIND, defaultReach, hasReachChoice, isBinding, isChoice, isKnownKind, isRecordOfEvent, kindIndefinite, kindWord } from './kinds';

test('one name per kind; a kind this build does not know reads «مورد», never undefined (§۸۵, architecture §۱۲)', () => {
  assert.equal(kindWord('Constraint'), 'خط قرمز');
  assert.equal(kindWord('Principle'), 'اصل');
  assert.equal(kindWord('Observation'), 'مشاهده');
  assert.equal(kindWord('Goal'), 'مورد', 'a kind a newer build may add');
  assert.equal(kindWord(undefined), 'مورد');
  assert.equal(kindIndefinite('Fact'), 'واقعیتی');
  assert.equal(kindIndefinite('Observation'), 'مشاهده‌ای');
  assert.equal(kindIndefinite('Goal'), 'موردی');
  assert.equal(isKnownKind('toString'), false, 'no prototype key is a kind');
});

test('how each kind behaves (decisions.md §۸۳): a principle guides everywhere by default and can be set aside; an observation records a day', () => {
  assert.equal(defaultReach('Principle'), 'global');
  assert.equal(defaultReach('Constraint'), 'global');
  assert.equal(defaultReach('Decision'), 'position');
  assert.equal(defaultReach('Observation'), 'position');
  assert.deepEqual(['Fact', 'Observation', 'Decision', 'Principle', 'Constraint'].filter(isChoice), ['Decision', 'Principle']);
  assert.deepEqual(['Fact', 'Observation', 'Decision', 'Principle', 'Constraint'].filter(isBinding), ['Decision', 'Principle', 'Constraint']);
  assert.deepEqual(['Fact', 'Observation', 'Decision', 'Principle', 'Constraint'].filter(hasReachChoice), ['Principle', 'Constraint']);
  assert.deepEqual(['Fact', 'Observation', 'Decision', 'Principle', 'Constraint'].filter(isRecordOfEvent), ['Observation']);
  // an older build reads each newer kind as the nearest one it knows
  assert.deepEqual(OLDER_KIND, { Observation: 'Fact', Principle: 'Decision' });
});
