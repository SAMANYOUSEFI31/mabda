import test from 'node:test';
import assert from 'node:assert/strict';
import { placeError } from './formErrors.ts';

test('a refusal lands on its field only when that field is on screen; otherwise under the form, never nowhere', () => {
  assert.deepEqual(placeError('code', 'این کد درست نیست.', ['phone', 'password', 'code']), { code: 'این کد درست نیست.' });
  assert.deepEqual(placeError('code', 'این کد درست نیست.', ['phone', 'password']), { form: 'این کد درست نیست.' });
  assert.deepEqual(placeError(undefined, 'خطا', ['phone']), { form: 'خطا' });
});
