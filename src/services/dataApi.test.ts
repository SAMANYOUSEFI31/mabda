import test from 'node:test';
import assert from 'node:assert/strict';
import { DataApiError, noRecord } from './dataApi';

test('«no such record» is an answer; a record that could not be read is a failure (§۱۳۶)', () => {
  assert.equal(noRecord(new DataApiError('پیدا نشد', 404, false)), undefined);
  for (const e of [new DataApiError('سرور', 500, true), new DataApiError('ورود', 401, false), new TypeError('network')]) assert.throws(() => noRecord(e), (x) => x === e);
});
