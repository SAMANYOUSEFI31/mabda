import test from 'node:test';
import assert from 'node:assert/strict';
import { displayPhone, maskPhone, normalizePhone } from './phone.ts';
import { canonicalPassword, passwordProblem } from './passwordRules.ts';

const e164 = (s: string) => { const r = normalizePhone(s); return r.ok ? r.e164 : r.reason; };

test('every way an Iranian mobile is typed, pasted or autofilled lands on one number', () => {
  for (const s of [
    '09121234567', '9121234567', '+989121234567', '00989121234567', '989121234567',
    '۰۹۱۲۱۲۳۴۵۶۷', '٠٩١٢١٢٣٤٥٦٧', '0912 123 4567', '0912-123-4567', '(0912) 123 4567', '+98 912 123 4567',
    '‎+98 912 123 4567‏', '+98 (0) 912 123 4567', ' 0912 123 45 67 ', '۰۹۱۲ ۱۲۳ ۴۵۶۷',
  ]) assert.equal(e164(s), '+989121234567', s);
});

test('numbers from abroad (relatives) in international form are kept; landlines and junk are refused with a reason', () => {
  assert.equal(e164('+1 415 555 2671'), '+14155552671');
  assert.equal(e164('0049 151 2345 6789'), '+4915123456789');
  assert.equal(e164('02188776655'), 'not_mobile');
  assert.equal(e164('+98 21 8877 6655'), 'not_mobile');
  assert.equal(e164(''), 'empty');
  assert.equal(e164('   '), 'empty');
  assert.equal(e164('0912123'), 'invalid');
  assert.equal(e164('091212345678'), 'invalid');
  assert.equal(e164('abc'), 'invalid');
  assert.equal(e164('4155552671'), 'invalid', 'no country: not guessed');
});

test('shown to its owner whole, to the owner of Mabda masked', () => {
  assert.equal(displayPhone('+989121234567'), '0912 123 4567');
  assert.equal(displayPhone('+14155552671'), '+14155552671');
  assert.equal(maskPhone('+989121234567'), '0912•••4567');
  assert.ok(!maskPhone('+14155552671').includes('555'));
});

test('a new password: length, not a famous one, not the phone number; the same from any keyboard', () => {
  assert.match(passwordProblem('kotah12')!, /دست‌کم/);
  assert.equal(passwordProblem('یک جملهٔ بلند'), undefined, 'Persian and spaces are fine');
  assert.equal(passwordProblem('correct horse'), undefined);
  assert.match(passwordProblem('12345678')!, /حدس/);
  assert.match(passwordProblem('۱۲۳۴۵۶۷۸')!, /حدس/, 'Persian digits are the same famous password');
  assert.match(passwordProblem('PASSWORD')!, /حدس/);
  assert.match(passwordProblem('zzzzzzzzzz')!, /حدس/);
  assert.match(passwordProblem('09121234567', '+989121234567')!, /شمارهٔ موبایل/);
  assert.equal(passwordProblem('rose09121234567garden', '+989121234567'), undefined, 'a number inside words is not the number alone');
  assert.equal(canonicalPassword('رمز۱۲۳علي'), 'رمز123علی');
  assert.equal(canonicalPassword('٣٤٥ك'), '345ک');
});
