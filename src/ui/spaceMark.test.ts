import test from 'node:test';
import assert from 'node:assert/strict';
import { spaceInitial } from './mabda';

test('spaceInitial: the first letter, never a quote, bracket or dash in front of it', () => {
  assert.equal(spaceInitial('مالی'), 'م');
  assert.equal(spaceInitial('«خانه» ما'), 'خ');
  assert.equal(spaceInitial('(کار) من'), 'ک');
  assert.equal(spaceInitial('— سفر'), 'س');
  assert.equal(spaceInitial('۲۰۲۶ برنامه'), '۲');
  assert.equal(spaceInitial('Mabda'), 'M');
  assert.equal(spaceInitial('🏠 خانه'), '🏠');
  assert.equal(spaceInitial('«»'), '«', 'marks only: the first one');
  assert.equal(spaceInitial('  '), '؟');
});
