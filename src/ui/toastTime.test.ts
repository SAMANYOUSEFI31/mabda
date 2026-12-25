import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { TOAST_ACTION_MIN_MS, TOAST_MAX_MS, TOAST_MIN_MS, errorIsOver, textOf, toastDuration } from './toastTime.ts';

test('an error that was read is over with her next step; one just shown, held, or with its own action is not (§۹۸)', () => {
  const t = { intent: 'danger', message: 'ذخیره نشد.', since: 1000 };
  assert.equal(errorIsOver(t, 1000 + TOAST_MIN_MS - 1), false);
  assert.equal(errorIsOver(t, 1000 + TOAST_MIN_MS), true);
  assert.equal(errorIsOver({ ...t, held: true }, 99_999), false);
  assert.equal(errorIsOver({ ...t, action: { label: 'دوباره' } }, 99_999), false);
  assert.equal(errorIsOver({ ...t, intent: 'success' }, 99_999), false, 'only errors: the others have their clock');
});

test('an error never leaves by itself, whatever the caller asks', () => {
  assert.equal(toastDuration({ intent: 'danger', message: 'ذخیره نشد.', duration: 5000 }), 0);
});

test('a short note gets the floor; a long one the time to read it', () => {
  assert.equal(toastDuration({ intent: 'success', message: 'کپی شد.' }), TOAST_MIN_MS);
  const long = 'کپی شد؛ در ابزار دیگر بچسبان و جوابش را با «وارد کردن متن» در «خروجی‌ها» برگردان تا پیشنهادها ساخته شوند.';
  const ms = toastDuration({ intent: 'success', message: long });
  assert.ok(ms > TOAST_MIN_MS && ms === 1500 + long.length * 70, `${ms}`);
});

test('a way back («واگرد») always leaves time to read and decide', () => {
  assert.equal(toastDuration({ intent: 'success', message: 'حذف شد.', action: { label: 'واگرد' } }), TOAST_ACTION_MIN_MS);
  const msg = 'پیشنهاد «برنامهٔ سفر نوروز به شیراز» رد شد؛ فکرش دوباره در «فکر» است.';
  assert.ok(toastDuration({ message: msg, action: {} }) >= 1500 + msg.length * 70 + TOAST_MIN_MS);
});

test("a caller's duration is a floor, not a ceiling; reading time is capped", () => {
  assert.equal(toastDuration({ message: 'کپی شد.', duration: 7000 }), 7000);
  assert.equal(toastDuration({ message: 'کپی شد.', duration: 1000 }), TOAST_MIN_MS);
  assert.equal(toastDuration({ message: 'ا'.repeat(2000) }), TOAST_MAX_MS);
  assert.equal(toastDuration({ message: 'ا'.repeat(2000), duration: 30000 }), 30000);
});

test('the words of a message given as elements are counted', () => {
  assert.equal(textOf(['«', createElement('b', null, 'سفر'), '» ', 3, ' بار']), '«سفر» 3 بار');
});
