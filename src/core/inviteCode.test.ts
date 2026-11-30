import test from 'node:test';
import assert from 'node:assert/strict';
import { inviteCodeFrom } from './inviteCode.ts';

test('لینک دعوتِ چسبانده: همهٔ لینک یا خود کد؛ هر چیز دیگر هیچ', () => {
  assert.equal(inviteCodeFrom('https://mabda.example.ir/#join=Ab3_x-9QkL2mN0pq'), 'Ab3_x-9QkL2mN0pq');
  assert.equal(inviteCodeFrom('  سلام، لینکت: https://m.ir/#join=Ab3_x-9QkL2mN0pq  '), 'Ab3_x-9QkL2mN0pq', 'the link inside a forwarded message');
  assert.equal(inviteCodeFrom('https://m.ir/#join=a%2Bb%3Dcdefgh'), 'a+b=cdefgh');
  assert.equal(inviteCodeFrom('Ab3_x-9QkL2mN0pq'), 'Ab3_x-9QkL2mN0pq', 'the code alone');
  assert.equal(inviteCodeFrom('https://mabda.example.ir/'), undefined, 'a plain address has no code');
  assert.equal(inviteCodeFrom('کد ندارم'), undefined);
  assert.equal(inviteCodeFrom('short'), undefined);
  assert.equal(inviteCodeFrom(''), undefined);
});
