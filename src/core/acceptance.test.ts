import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptanceSentence, outputsUsing } from './acceptance';
import type { GeneratedDeliverable } from '../types';

test('outputsUsing counts outputs built from any version; the closing sentence only when one uses it', () => {
  const dels = [{ usedContext: [{ id: 'A', version: 1 }] }, { usedContext: [{ id: 'A', version: 2 }, { id: 'B', version: 1 }] }, { usedContext: [] }] as unknown as GeneratedDeliverable[];
  assert.equal(outputsUsing('A', dels), 2);
  assert.equal(outputsUsing('Z', dels), 0);
  assert.equal(acceptanceSentence('قیمت', 2, (n) => `«${n}»`), 'چون «قیمت» را تأیید کردی، «2» خروجی تو از آن استفاده می‌کنند.');
  assert.equal(acceptanceSentence('قیمت', 0, String), '');
});
