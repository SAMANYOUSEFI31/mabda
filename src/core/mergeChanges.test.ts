import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeChanges } from './mergeChanges.ts';

const ch = (id: string, objectId: string, at: string) => ({ id, objectId, at }) as never;

test('ثبت تغییرهای یک دانش، تازه از سرور، جای نسخهٔ قدیمی‌اش می‌نشیند و ترتیب زمانی می‌ماند', () => {
  const all = [ch('a1', 'a', '2026-01-01'), ch('b1', 'b', '2026-01-02')];
  const out = mergeChanges(all, 'a', [ch('a1', 'a', '2026-01-01'), ch('a2', 'a', '2026-01-03')]);
  assert.deepEqual(out.map((c: { id: string }) => c.id), ['a1', 'b1', 'a2']);
  assert.equal(mergeChanges(all, 'a', undefined), all, 'an older server: nothing changes');
});
